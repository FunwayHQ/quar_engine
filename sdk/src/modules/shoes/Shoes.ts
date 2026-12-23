/**
 * The shoes on a person's feet, found by Google's Objectron in the camera's
 * picture of a session, and followed in that session's world.
 *
 * It rides on the session: a new camera frame is copied and looked at, in a
 * worker where the page names one, and what was found is put into the world
 * by where the camera was when it took that frame. Between looks a standing
 * shoe stays where it is in the world, however the phone moves.
 *
 * @example
 * ```ts
 * const shoes = await Shoes.create({ session, objectron: { folder: 'assets/vendor/objectron/0.4.1675468480/' }, worker: 'assets/quar-shoes-worker.js' });
 * const left = new WornShoe(THREE, shoes, 'left', { size: [0.1, 0.12, 0.3] });
 * left.object.add(myLeftShoe);
 * scene.add(left.object);
 * ```
 */

import { ARSessionError } from '../../session/errors';
import type { ARCameraFrame, Vec3 } from '../../session/types';
import { after, turned, undone } from '../hands/fit';
import type { ModelLoading } from '../mediapipe';
import { Callbacks, LastSecond } from '../util';
import { loadObjectron, ShoeLoad, type RawShoe, type ShoeDetector, type ShoeLens } from './detector';
import { cutSize } from './eye';
import { Feet } from './feet';
import { legRect, type LegMask, type PictureRect, type ShoeInView } from './leg';
import { placeShoe, rotationFrom, turnOf, type PlacedShoe } from './place';
import type { Shoe, ShoesCamera, ShoesDetails, ShoesFrame, ShoesOptions, ShoeSide, ShoeStep, ShoesWaiting } from './types';

/** The model's picture is no longer than this, in pixels: it looks at 224 by 224 of it. */
const PICTURE = 640;
/** The part of it in which a leg is looked for is this long, in pixels. */
const LEG_PICTURE = 104;
/**
 * The least time from the beginning of one look to that of the next, in looks,
 * while the feet stand and while one moves, in the page and beside it, unless
 * the page says otherwise (`every`). The model takes as long again to forget
 * what it saw (see `Eye`). A slow phone looks at feet that stand this often all
 * the same, in milliseconds.
 */
const PACE = { page: [6, 3], aside: [3.5, 0] } as const;
const AT_LEAST = 400;
/** Where the part of the picture handed to the model lies, from look to look: so much of the room it has off the middle of the feet. What one part misses another finds. */
const SLIDES = [0, -0.45, 0.3, -0.2, 0.5];
/** Once both feet are known it slides by this share of that: far from the shoes, the model finds half as many, and puts a toe up to 6 cm off. */
const NEARBY = 0.35;
/** A box whose middle lies this near the picture's edge, as a share of it, is not believed. */
const EDGE = 0.05;
/** So many looks may fail one after another before the shoes are given up. */
const FAILURES = 3;

/** Where in the view the floor is asked for until one is found: ahead of the feet and between them. */
const FLOOR_AT = [[0.5, 0.5], [0.5, 0.36], [0.28, 0.3], [0.72, 0.3], [0.5, 0.2]] as const;
/** So many landings, near enough level with each other (as a share of how far below the phone they lie), are a floor for now. */
const LANDINGS = 6;
const LEVEL = 0.06;

const SIDES = ['left', 'right'] as const;

type Seen = Pick<ARCameraFrame, 'position' | 'rotation' | 'width' | 'height' | 'fx' | 'fy' | 'cx' | 'cy'>;

export class Shoes {
  /**
   * Set the shoes up on a session, before the tap that starts it: Objectron
   * begins to load at once (22 MB the first time). Shoes are looked for
   * whenever the session runs, once it is ready.
   */
  static async create(options: ShoesOptions): Promise<Shoes> {
    const shoes = new Shoes(options);
    // A failure is told through `loading`, `onError` and `error`.
    shoes.prepare().catch(() => undefined);
    return shoes;
  }

  private readonly sessions: readonly ShoesCamera[];
  private lastSession: ShoesCamera | null = null;
  private readonly every: number | null;
  private readonly legs: boolean;
  private readonly load: ShoeLoad;
  private readonly feet: Feet;
  private detector: ShoeDetector | null = null;
  private coming: Promise<ShoeDetector> | null = null;
  private failure: unknown = null;
  private closed = false;
  /** While a look is under way; what it finds is dropped if the world changed meanwhile. */
  private looking = false;
  private world = 0;
  private failed = 0;
  private lastLookAt = -Infinity;
  private lastSeen: Seen | null = null;
  private fresh = false;
  private found = 0;
  private landings: number[] = [];
  /** How high the floor lay at the last look. */
  private level: number | null = null;
  private slide = 0;
  private readonly looks = new LastSecond();
  private canvas: CanvasRenderingContext2D | null = null;
  private scratch: CanvasRenderingContext2D | null = null;
  private readonly frames = new Callbacks<[ShoesFrame]>();
  private readonly steps = new Callbacks<[ShoeStep]>();
  private readonly errors = new Callbacks<[unknown]>();
  private readonly stops: Array<() => void> = [];
  private now: { left: Shoe; right: Shoe };

  private constructor(options: ShoesOptions) {
    const sessions: readonly ShoesCamera[] = Array.isArray(options.session) ? options.session : [options.session as ShoesCamera];
    if (!sessions.length || sessions.some((session) => !session || typeof session.cameraFrame !== 'function' || typeof session.onFrame !== 'function')) {
      throw new ARSessionError('The shoes need a session to look in: the AR session (the back camera).');
    }
    if (!options.objectron?.folder) throw new ARSessionError('The shoes need where Objectron is hosted (objectron.folder).');
    this.sessions = sessions;
    this.every = typeof options.every === 'number' && options.every >= 0 ? options.every : null;
    this.legs = options.legs !== false;
    this.feet = new Feet(options.usualLength ?? 0.29);
    this.load = new ShoeLoad({ files: options.objectron, confidence: options.confidence ?? 0.15, worker: options.worker, make: options.detector ?? loadObjectron });
    this.now = this.both(0);
    for (const session of sessions) {
      this.stops.push(session.onFrame(() => this.frame(session)));
      if (typeof session.onReset === 'function') this.stops.push(session.onReset(() => this.forget()));
      if (typeof session.onRescale === 'function') {
        this.stops.push(session.onRescale((factor) => {
          this.world += 1;
          this.landings = this.landings.map((y) => y * factor);
          this.feet.resize(factor);
          if (this.level !== null) this.level *= factor;
        }));
      }
    }
  }

  /** Load Objectron (begun by `create`). Rejects with a message for people. */
  prepare(): Promise<void> {
    if (!this.coming) {
      this.coming = this.load.load();
      this.coming.then(
        (detector) => {
          if (this.closed) {
            detector.close();
            return;
          }
          this.detector = detector;
          this.load.settle('ready');
        },
        (err) => {
          this.load.settle('failed');
          this.giveUp(err);
        }
      );
    }
    return this.coming.then(() => undefined);
  }

  /** Whether the model is ready, so that shoes are looked for whenever the session runs. */
  get ready(): boolean {
    return this.detector !== null;
  }

  /** Why shoes cannot be looked for (a message for people, `ARSessionError`), or null. */
  get error(): unknown {
    return this.failure;
  }

  /** How far Objectron has come (see `FaceSession.loading`). */
  get loading(): ModelLoading {
    return this.load.loading;
  }

  /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
  onLoading(callback: (loading: ModelLoading) => void): () => void {
    return this.load.onLoading(callback);
  }

  /** The shoe on the left foot. */
  get left(): Shoe {
    return this.now.left;
  }

  /** The shoe on the right foot. */
  get right(): Shoe {
    return this.now.right;
  }

  /** What there is to wait for before shoes are drawn, for words to the person. */
  get waitingFor(): ShoesWaiting {
    if (!this.detector) return 'model';
    if (this.now.left.visible || this.now.right.visible) return null;
    const session = this.lastSession;
    return session && session.floor === null && this.landings.length < LANDINGS ? 'floor' : 'shoes';
  }

  /** What the shoes report about themselves, for a readout. */
  get details(): ShoesDetails {
    return { modelMs: this.looks.average(), looksPerSecond: this.looks.rate(performance.now()), aside: this.detector?.aside ?? false, found: this.found, length: this.feet.measured };
  }

  /** Called with every frame drawn, once the shoes of that frame are known, before the scene is drawn. Returns a function that stops it. */
  onFrame(callback: (frame: ShoesFrame) => void): () => void {
    return this.frames.add(callback);
  }

  /** Called when a foot is put down after it moved. Returns a function that stops it. */
  onStep(callback: (step: ShoeStep) => void): () => void {
    return this.steps.add(callback);
  }

  /** Called when the model cannot be loaded, or fails on frame after frame. */
  onError(callback: (err: unknown) => void): () => void {
    return this.errors.add(callback);
  }

  /** Forget the shoes seen so far (the world starts afresh, or other feet come). */
  forget(): void {
    this.world += 1;
    this.feet.forget();
    this.landings = [];
    this.level = null;
    this.found = 0;
    this.detector?.reset();
  }

  /** Stop looking for shoes, and let the model go. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const stop of this.stops) stop();
    this.detector?.close();
    this.detector = null;
    this.feet.forget();
  }

  // ------------------------------------------------------------ each frame

  private frame(session: ShoesCamera): void {
    if (this.closed) return;
    const time = performance.now();
    const frame = session.cameraFrame();
    if (frame) {
      if (session !== this.lastSession) {
        // Another camera, another world.
        if (this.lastSession) this.forget();
        this.lastSession = session;
      }
      this.lastSeen = frame;
      const { left, right } = this.now;
      const stand = left.visible && left.resting && right.visible && right.resting;
      const least = this.every ?? Math.min(AT_LEAST, PACE[this.detector?.aside ? 'aside' : 'page'][stand ? 0 : 1] * this.looks.average());
      if (this.detector && !this.looking && time - this.lastLookAt >= least) void this.look(this.detector, frame, session);
    }
    this.now = this.both(time);
    const looked = this.fresh;
    this.fresh = false;
    this.frames.callSafely({ time, looked, ...this.now });
  }

  /** How high the floor lies, or null: the one the session has found, or before that where lines of sight land. */
  private floorOf(session: ShoesCamera, frame: ARCameraFrame): number | null {
    if (session.floor) {
      this.landings = [];
      return session.floor.centre[1];
    }
    if (!session.hitTest) return null;
    for (const [x, y] of FLOOR_AT) {
      const hit = session.hitTest(x, y);
      if (hit && !hit.upright && hit.kind !== 'beyond' && hit.position[1] < frame.position[1]) this.landings.push(hit.position[1]);
    }
    if (this.landings.length > 40) this.landings = this.landings.slice(-40);
    const { length } = this.landings;
    if (length < LANDINGS) return null;
    // A lap or a stool lies higher: the lower ones count.
    const sorted = [...this.landings].sort((a, b) => a - b);
    const [low, mid] = [sorted[Math.floor(length * 0.15)], sorted[Math.floor(length * 0.4)]];
    return mid - low < LEVEL * (frame.position[1] - mid) ? mid : null;
  }

  private both(time: number): { left: Shoe; right: Shoe } {
    const inView = (position: Vec3) => this.inView(position);
    return { left: this.feet.shoe('left', time, inView), right: this.feet.shoe('right', time, inView) };
  }

  /** A place in the space of the camera as it took its last picture. */
  private inCamera(position: Vec3): Vec3 | null {
    const seen = this.lastSeen;
    return seen && turned(undone(turnOf(seen.rotation)), [position[0] - seen.position[0], position[1] - seen.position[1], position[2] - seen.position[2]]);
  }

  /** Whether a place lies well inside the camera's last picture. */
  private inView(position: Vec3): boolean {
    const seen = this.lastSeen;
    const at = this.inCamera(position);
    if (!seen || !at) return false;
    const [x, y, z] = at;
    if (z > -0.05) return false;
    const [u, v] = [(seen.cx + (seen.fx * x) / -z) / seen.width, (seen.cy - (seen.fy * y) / -z) / seen.height];
    return u > 0.08 && u < 0.92 && v > 0.08 && v < 0.92;
  }

  private async look(detector: ShoeDetector, frame: ARCameraFrame, session: ShoesCamera): Promise<void> {
    const began = performance.now();
    this.looking = true;
    this.lastLookAt = began;
    const { world } = this;
    const floor = this.floorOf(session, frame);
    if (floor !== null) {
      // A floor found to lie nearer or farther than was thought: what stands on it is as much smaller or larger, and looks the same from here.
      const height = frame.position[1];
      if (this.level !== null && this.level !== floor && this.level < height && floor < height) this.feet.resize((floor - height) / (this.level - height), frame.position);
      this.level = floor;
    }
    const where = { position: frame.position, rotation: frame.rotation };
    const { time } = frame;
    let raw: RawShoe[];
    let lens: ShoeLens;
    try {
      const { canvas, scale } = this.copy(frame);
      lens = { width: canvas.width, height: canvas.height, fx: frame.fx * scale, fy: frame.fy * scale, cx: frame.cx * scale, cy: frame.cy * scale };
      raw = (await detector.look(canvas, lens, this.cut(lens))).filter((one) => inside(one, lens));
      this.failed = 0;
    } catch (err) {
      this.looking = false;
      if (this.closed) return;
      this.failed += 1;
      if (this.failed >= FAILURES) this.giveUp(err instanceof ARSessionError ? err : new ARSessionError('The shoe model stopped working. Reload the page to try again.', err));
      return;
    }
    try {
      await this.saw(raw, lens, { floor, where, time, world, began }, detector, session);
    } finally {
      this.looking = false;
    }
  }

  /** Take in what a look found, then look for the legs in the same picture. */
  private async saw(
    raw: RawShoe[],
    lens: ShoeLens,
    { floor, where, time, world, began }: { floor: number | null; where: Pick<ARCameraFrame, 'position' | 'rotation'>; time: number; world: number; began: number },
    detector: ShoeDetector,
    session: ShoesCamera
  ): Promise<void> {
    if (this.closed || world !== this.world) return;
    this.found = raw.length;
    // Without a floor nobody knows how far off the feet are, and what is drawn slips as the phone moves: nothing is, yet.
    if (floor === null && session.floor !== undefined) {
      this.looks.note(performance.now(), performance.now() - began);
      return;
    }
    const placed = raw.map((one) => placeShoe(one, where, floor, this.feet.measured, this.feet.usual)).filter((one): one is PlacedShoe => one !== null);
    this.fresh = true;
    const steps = this.feet.take(placed, time);
    const ended = performance.now();
    this.looks.note(ended, ended - began);
    for (const step of steps) this.steps.callSafely(step);
    if (this.legs) await Promise.all(SIDES.map((side) => this.findLeg(side, where, lens, time, detector)));
  }

  /** Which part of the picture the model is to see next: round the feet known, else where feet mostly are, a little elsewhere every time. */
  private cut({ width, height, fx, fy, cx, cy }: ShoeLens): PictureRect {
    const [w, h] = cutSize(width, height);
    const free = [width - w, height - h];
    const { middle } = this.feet;
    let [u, v] = [width / 2, height * 0.6];
    const at = middle && this.inCamera(middle);
    if (at && at[2] < -0.05) [u, v] = [cx + (fx * at[0]) / -at[2], cy - (fy * at[1]) / -at[2]];
    const { left, right } = this.feet.feet;
    const slide = SLIDES[this.slide % SLIDES.length] * (left.place && right.place ? NEARBY : 1);
    this.slide += 1;
    const from = (middle: number, long: number, room: number) => Math.round(Math.max(0, Math.min(room, middle - long / 2 + slide * room)));
    return { x: from(u, w, free[0]), y: from(v, h, free[1]), width: w, height: h };
  }

  /** The leg over a shoe the look at `time` saw, in the picture it was seen in. */
  private async findLeg(side: ShoeSide, camera: Pick<ARCameraFrame, 'position' | 'rotation'>, lens: ShoeLens, time: number, detector: ShoeDetector): Promise<void> {
    const foot = this.feet.feet[side];
    const { place, seen, drawn, width } = foot;
    const { world, level } = this;
    if (!place || seen !== time) return;
    const back = undone(turnOf(camera.rotation));
    const turn = turnOf(rotationFrom(place.up, place.toe));
    const shoe: ShoeInView = {
      position: turned(back, [0, 1, 2].map((i) => place.position[i] - camera.position[i]) as Vec3),
      turn: after(back, turn),
      length: drawn,
      width,
    };
    const rect = legRect(shoe, lens);
    if (!rect) return;
    const k = Math.min(1, LEG_PICTURE / Math.max(rect.width, rect.height));
    const [w, h] = [Math.max(8, Math.round(rect.width * k)), Math.max(8, Math.round(rect.height * k))];
    let found: LegMask;
    try {
      found = await detector.leg(rect, [w, h], shoe, foot.memory);
    } catch (err) {
      // The shoe is drawn with the leg as it was: no reason to stop.
      if (!this.closed) console.warn('QUAR: a leg could not be looked for:', err);
      return;
    }
    if (this.closed || world !== this.world || level !== this.level || !foot.place) return;
    const { width: across, height: down, leg, told, way, memory } = found;
    // The rectangle stands where the ankle is, so that it goes with the leg as the phone moves on.
    const far = -shoe.position[2] - 0.2 * drawn * Math.max(0, turned(shoe.turn, [0, 1, 0])[2]);
    const own = undone(shoe.turn);
    const corner = (x: number, y: number): Vec3 => turned(own, [
      ((rect.x + x * rect.width - lens.cx) / lens.fx) * far - shoe.position[0],
      (-(rect.y + y * rect.height - lens.cy) / lens.fy) * far - shoe.position[1],
      -far - shoe.position[2],
    ]);
    foot.memory = memory;
    foot.leg = { width: across, height: down, mask: leg, corners: [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)], way, told };
  }

  /** The camera's picture on a canvas of its own: the video goes on while the model looks. */
  private copy(frame: ARCameraFrame): { canvas: HTMLCanvasElement; scale: number } {
    const scale = Math.min(1, PICTURE / Math.max(frame.width, frame.height));
    const size: [number, number] = [Math.round(frame.width * scale), Math.round(frame.height * scale)];
    this.canvas = sized(this.canvas, size);
    let source: CanvasImageSource;
    if (typeof ImageData !== 'undefined' && frame.image instanceof ImageData) {
      this.scratch = sized(this.scratch, [frame.image.width, frame.image.height]);
      this.scratch.putImageData(frame.image, 0, 0);
      source = this.scratch.canvas;
    } else {
      source = frame.image as HTMLVideoElement;
    }
    this.canvas.drawImage(source, 0, 0, ...size);
    return { canvas: this.canvas.canvas, scale };
  }

  private giveUp(err: unknown): void {
    this.failure = err;
    this.detector?.close();
    this.detector = null;
    this.feet.forget();
    if (this.errors.size) this.errors.callSafely(err);
    else console.error(err);
  }
}

/** Whether a box's middle lies inside the picture, not at its very edge, where the model takes a hem or a corner for a shoe. */
function inside({ translation }: RawShoe, { width, height, fx, fy, cx, cy }: ShoeLens): boolean {
  const [x, y, z] = Array.from(translation);
  if (!(z < 0)) return false;
  const [u, v] = [(cx + (fx * x) / -z) / width, (cy - (fy * y) / -z) / height];
  return u > EDGE && u < 1 - EDGE && v > EDGE && v < 1 - EDGE;
}

function sized(context: CanvasRenderingContext2D | null, [width, height]: readonly [number, number]): CanvasRenderingContext2D {
  const made = context ?? document.createElement('canvas').getContext('2d');
  if (!made) throw new ARSessionError('This browser gave no canvas to copy the camera\'s picture to.');
  if (made.canvas.width !== width || made.canvas.height !== height) {
    made.canvas.width = width;
    made.canvas.height = height;
  }
  return made;
}

export type { ShoeSide };
