/**
 * Hands, found by Google's MediaPipe in the camera's picture of a session
 * (the AR session's back camera, or the face session's front camera), and
 * placed in that session's world.
 *
 * The hands ride on the session: every frame drawn in which a new camera
 * frame came, the model looks at it (on the page, before the scene is
 * drawn), and each hand's 21 points are put on their lines of sight at the
 * distance an average hand would be (see `geometry.ts`). What is drawn on a
 * hand therefore lies over the picture of it; its distance and size are
 * those of an average hand. From look to look a hand is kept to the way
 * its picture was read and its pose is steadied (see `steady.ts`). Its
 * forearm is measured in the picture once, so that what goes round it can
 * be made as wide as the arm seen (see `forearm.ts`). A hand lost while its
 * arm is still in view (the phone brought close to the wrist) can be kept
 * where it was, with what is worn on it (see `kept.ts`).
 *
 * @example
 * ```ts
 * const hands = await Hands.create({ session, mediapipe, model });
 * hands.attach(watch, { hand: 'left', at: 'wrist' });
 * hands.onFrame(({ hands: found }) => {
 *   for (const hand of found) if (hand.pinch < 0.02) sparkle(hand.joints);
 * });
 * ```
 */

import type { Object3D } from 'three';
import { ARSessionError } from '../../session/errors';
import type { ARCameraFrame } from '../../session/types';
import { ModelLoad, type ModelLoading } from '../mediapipe';
import { Callbacks, LastSecond } from '../util';
import { ArmFollower, armInHand, ForearmGauge, ForearmPicture, forearmFrom, forearmInFrame, measureEvery } from './forearm';
import { HAND_JOINT_NAMES, HAND_POINTS, handInWorld, handPlacements, palmMiddle, pointsApart, type HandModelPoint, type HandSide, type Vec3 } from './geometry';
import { armLook, KeptHand, LEAST_SEEN, LOOK_EVERY_MS, LOOK_FRESH_MS, placesSeen, type ArmLook } from './kept';
import { loadHandLandmarker, type HandLandmarker, type HandLandmarkerFactory, type HandModelResult } from './landmarker';
import { cameraToWorld, HandFollower, inverse, multiply } from './steady';
import type { Hand, HandAttachment, HandsCamera, HandsDetails, HandsFrame, HandsOptions } from './types';

/** Hands lost are kept while `keptHand` has been asked for this lately (milliseconds), or something attached asks to stay. */
const KEEP_ASKED_MS = 1000;

/** The most hands followed. */
export const MOST_HANDS = 2;

/**
 * The model looks for no more than two thirds of the page's time: what is
 * left draws, and hands the page the motion sensors' readings. A look that
 * takes 20 ms still has every frame of a camera that gives 30 a second.
 */
const BUSY_SHARE = 1.5;

/** Hands are let go when no camera frame has come for this long (the session ended, or the camera stalled)... */
const STALE_MS = 500;
/**
 * ...but a hand kept for something that stays (`keptHand`) only after this
 * long: until frames come back there is nothing to say that its arm has
 * gone, and a page slowed down to two or three frames a second let the
 * watch go while the arm was still in view (the site's test with two such
 * tests at once, MediaPipe on the processor in both: frames came 0.6 to
 * 0.7 s apart).
 */
const KEPT_WITHOUT_FRAMES_MS = 2000;

/** A hand found again is one whose palm is within this share of the picture of where a hand was a look ago. */
const SAME_HAND = 0.2;

/**
 * Which hand a followed hand is (the left or the right) is the model's word
 * weighed over about this long: the model's word can turn for half a second
 * while a hand turns over, and a left hand's palm then passes for a right
 * hand's back (on a phone's video of a left hand turning, twice, with scores
 * of 0.52 to 0.81; weighed over a second, the second time came near to
 * turning the hand over). Placed as the other hand, a hand faces the other
 * way. A hand lost is remembered for twice as long.
 */
const SIDE_MEMORY_MS = 1500;

/** A followed hand changes side once the weighed word for the other is this strong (the log-odds of the model's score). */
const SIDE_MARGIN = 0.3;

/** The model's score is taken as at most this sure. */
const SUREST = 0.99;

/** A hand found again within this long of when it was lost goes on from its pose then; one lost for longer is followed afresh (its side and forearm kept). */
const PICKED_UP_MS = 500;

/** The four fingers: knuckle, middle, end and tip. */
const FINGERS: ReadonlyArray<readonly [number, number, number, number]> = [
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];

/** Straightness of a finger (from knuckle to tip, over the length of its bones) taken as curled, and as stretched out. */
const CURLED = 0.5;
const STRETCHED = 0.92;

/**
 * A speed-adaptive low-pass for the points ("1 euro", Casiez and others,
 * 2012), each point's cutoff raised by how fast it moves. The points but the
 * wrist are given it, each at the depth the steadied pose gives it: the
 * wrist, and the hand's turn, are steadied (`HandFollower`).
 */
class PointFilter {
  private values: Float64Array | null = null;
  private speeds: Float64Array | null = null;
  private time = 0;

  constructor(
    private readonly leastCutoff: number,
    private readonly beta: number
  ) {}

  filter(points: Float64Array, timeMs: number): Float64Array {
    if (!this.values || !this.speeds || this.values.length !== points.length) {
      this.values = points.slice();
      this.speeds = new Float64Array(points.length / 3);
      this.time = timeMs;
      return this.values.slice();
    }
    const dt = Math.max(0.001, (timeMs - this.time) / 1000);
    this.time = timeMs;
    const values = this.values;
    const speeds = this.speeds;
    const speedShare = share(dt, 1);
    for (let j = 0; j < speeds.length; j += 1) {
      const i = j * 3;
      const speed = Math.hypot(points[i] - values[i], points[i + 1] - values[i + 1], points[i + 2] - values[i + 2]) / dt;
      speeds[j] += speedShare * (speed - speeds[j]);
      const a = share(dt, this.leastCutoff + this.beta * speeds[j]);
      for (let k = i; k < i + 3; k += 1) values[k] += a * (points[k] - values[k]);
    }
    return values.slice();
  }
}

/** How much of a new value a low-pass with this cutoff (Hz) takes after `dt` seconds. */
function share(dt: number, cutoff: number): number {
  return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
}

/** A hand as it is being followed. */
interface Followed {
  hand: Hand;
  /** Where its palm was seen, 0 to 1 across and down. */
  seen: [number, number];
  filter: PointFilter | null;
  /** The model's word that it is a left hand rather than a right, weighed over the last second or so: the log-odds of its scores, positive for left. */
  leftness: number;
  /** When it was last looked at (the look's time, milliseconds). */
  time: number;
  /** Its forearm, measured and then set. */
  gauge: ForearmGauge;
  /** Where its forearm runs, followed. */
  arm: ArmFollower;
  /** Its pose, steadied from look to look. */
  follower: HandFollower;
  /** How its arm looked where something worn on it would sit, and when (the page's clock): what it is compared with if it is lost. */
  look: { at: number; colours: ArmLook } | null;
}

/** A hand lost lately: where it was last seen, when, what was known of its side, its forearm and its pose. */
interface Lost {
  seen: [number, number];
  time: number;
  leftness: number;
  side: HandSide;
  gauge: ForearmGauge;
  arm: ArmFollower;
  follower: HandFollower;
}

/** What is kept of a hand when it is lost. */
function lostOf(followed: Followed): Lost {
  return { seen: followed.seen, time: followed.time, leftness: followed.leftness, side: followed.hand.side, gauge: followed.gauge, arm: followed.arm, follower: followed.follower };
}

export class Hands {
  /**
   * Set the hands up on a session, before the tap that starts it: MediaPipe's
   * runtime and the hand model begin to load at once (19 MB the first time,
   * about 11 MB over the wire where the server compresses the WebAssembly;
   * the runtime is shared with the face module). The hands are looked for
   * whenever the session runs, once the model is ready.
   */
  static async create(options: HandsOptions): Promise<Hands> {
    const hands = new Hands(options);
    // A failure is told through `loading`, `onError` and `error`.
    hands.prepare().catch(() => undefined);
    return hands;
  }

  private readonly sessions: readonly HandsCamera[];
  /** The session the last camera frame came from: hands are not followed from one camera to another. */
  private lastSession: HandsCamera | null = null;
  private readonly most: number;
  private readonly smoothing: number;
  private readonly fitArms: boolean;
  private readonly factory: HandLandmarkerFactory;
  private readonly load: ModelLoad<HandLandmarker>;
  private landmarker: HandLandmarker | null = null;
  private coming: Promise<HandLandmarker> | null = null;
  private failure: unknown = null;
  /** While the processor is being tried after the graphics chip failed. */
  private switching = false;
  private closed = false;

  private followed: Followed[] = [];
  private lost: Lost[] = [];
  private found: Hand[] = [];
  /** Hands lost lately, as they were last placed, kept while their arms are still seen there (`keptHand`), by side. */
  private kept: Partial<Record<HandSide, KeptHand>> = {};
  /** When `keptHand` was last asked for (the page's clock). */
  private keepAsked = -Infinity;
  /** Whether each session's world was levelled at the last frame drawn: a world levelled since has turned under what is kept. */
  private readonly levelledBefore = new Map<HandsCamera, boolean>();
  /** What the forearm is read from, and how long the last measure took (milliseconds), to measure less often where it is slow. */
  private readonly armPicture = new ForearmPicture();
  private armMs = 0;
  private nextId = 1;
  private lastLook = -Infinity;
  /** When the last look began (page time), and whether the model has looked at all where it runs now. */
  private lastLookAt = -Infinity;
  private warm = false;
  /** The least time between two looks, in milliseconds, where the page gives one. */
  private readonly every: number | null;
  /** Whether where the model runs was left to the module (`delegate: 'auto'`). */
  private readonly chosen: boolean;
  /** When the last camera frame came (page time), to let go of hands when frames stop. */
  private lastCameraFrame = -Infinity;
  private readonly looks = new LastSecond();
  private readonly attached = new Map<Object3D, { hand: HandSide | 'any'; at: 'wrist' | 'palm' | 'forearm' | number; whenLost: 'hide' | 'stay' }>();
  private readonly frames = new Callbacks<[HandsFrame]>();
  private readonly errors = new Callbacks<[unknown]>();
  private readonly stopFrames: Array<() => void>;

  private constructor(options: HandsOptions) {
    const { mediapipe, model } = options;
    const sessions: readonly HandsCamera[] = Array.isArray(options.session) ? options.session : [options.session as HandsCamera];
    if (!sessions.length || sessions.some((session) => !session || typeof session.cameraFrame !== 'function' || typeof session.onFrame !== 'function')) {
      throw new ARSessionError('Hands need a session to look in: the AR session (the back camera) or a face session (the front camera).');
    }
    if (!mediapipe || !model) throw new ARSessionError('Hands need where MediaPipe (mediapipe) and the hand model (model) are hosted.');
    this.sessions = sessions;
    this.most = Math.max(1, Math.min(MOST_HANDS, Math.round(options.hands ?? MOST_HANDS)));
    this.smoothing = Math.max(0, Math.min(1, options.smoothing ?? 0.5));
    this.fitArms = options.forearm ?? true;
    this.factory = options.landmarker ?? loadHandLandmarker;
    this.chosen = (options.delegate ?? 'auto') === 'auto';
    this.every = typeof options.every === 'number' && options.every >= 0 ? options.every : null;
    this.load = new ModelLoad<HandLandmarker>({
      name: 'hand',
      files: mediapipe,
      model,
      modelSize: options.modelSize,
      delegate: options.delegate ?? 'auto',
      make: (bytes, delegate) => this.factory({ files: mediapipe, model: bytes.model, wasm: bytes.wasm, delegate, hands: this.most }),
    });
    this.stopFrames = sessions.map((session) => session.onFrame(() => this.frame(session)));
    // A world begun afresh: what is kept was placed in the old one.
    for (const session of sessions) {
      if (typeof session.onReset === 'function') this.stopFrames.push(session.onReset(() => (this.kept = {})));
    }
  }

  /** Load MediaPipe and the model (begun by `create`). Rejects with a message for people. */
  prepare(): Promise<void> {
    if (!this.coming) {
      this.coming = this.load.load();
      this.coming.then(
        (landmarker) => {
          if (this.closed) {
            landmarker.close();
            return;
          }
          this.landmarker = landmarker;
          this.load.settle('ready');
        },
        (err) => {
          this.failure = err;
          this.load.settle('failed');
          this.tell(err);
        }
      );
    }
    return this.coming.then(() => undefined);
  }

  /** Whether the model is ready, so that hands are looked for whenever the session runs. */
  get ready(): boolean {
    return this.landmarker !== null;
  }

  /** Why the hands cannot be looked for (a message for people, `ARSessionError`), or null. */
  get error(): unknown {
    return this.failure;
  }

  /** How far MediaPipe's runtime and the hand model have come (see `FaceSession.loading`). */
  get loading(): ModelLoading {
    return this.load.loading;
  }

  /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
  onLoading(callback: (loading: ModelLoading) => void): () => void {
    return this.load.onLoading(callback);
  }

  /** The hands found in the last look, the one followed longest first. */
  get hands(): readonly Hand[] {
    return this.found;
  }

  /** A hand: the left, the right (the likelier one, where the model says two are), or the one followed longest ('any', unless given). */
  hand(which: HandSide | 'any' = 'any'): Hand | null {
    if (which === 'any') return this.found[0] ?? null;
    let best: Hand | null = null;
    for (const hand of this.found) if (hand.side === which && (!best || hand.sideScore > best.sideScore)) best = hand;
    return best;
  }

  /**
   * A hand lost lately, as it was when last placed, kept while the camera's
   * picture still shows its arm where it was: the left, the right, or the
   * one lost last ('any', unless given). The model finds a hand by its palm
   * and fingers, and loses it when they leave the view, as when the phone
   * is brought close to the wrist; its arm is compared with the picture
   * four times a second where something worn on it would sit (see
   * `kept.ts`). Null while that hand is found (`hand`), and once its arm is
   * no longer seen there. Hands are kept only while something is attached
   * with `whenLost: 'stay'`, or while this is asked for (each frame).
   */
  keptHand(which: HandSide | 'any' = 'any'): Hand | null {
    this.keepAsked = performance.now();
    return this.keptOf(which);
  }

  private keptOf(which: HandSide | 'any'): Hand | null {
    if (which !== 'any') return this.kept[which]?.hand ?? null;
    const { left, right } = this.kept;
    if (left && right) return (left.since >= right.since ? left : right).hand;
    return (left ?? right)?.hand ?? null;
  }

  /** Whether lost hands are kept: while something attached asks to stay, or `keptHand` is asked for. */
  private get keeping(): boolean {
    if (performance.now() - this.keepAsked < KEEP_ASKED_MS) return true;
    for (const attachment of this.attached.values()) if (attachment.whenLost === 'stay') return true;
    return false;
  }

  /** What the hands report about themselves, for a readout. */
  get details(): HandsDetails {
    const now = performance.now();
    return {
      delegate: this.landmarker?.delegate ?? null,
      modelMs: this.looks.average(),
      looksPerSecond: this.looks.rate(now),
      found: this.found.length,
    };
  }

  /**
   * Keep `object` on a hand: on its wrist, the middle of its palm or one of
   * its points, turned as the hand is (y along the hand towards the fingers,
   * z out of the palm), in every frame. It is shown while that hand is found
   * and, when the hand is lost, hidden, or with `whenLost: 'stay'` left
   * where it was for as long as the hand is kept (`keptHand`). It must be a
   * child of the scene itself; its children are in the hand's own axes, in
   * metres.
   */
  attach(object: Object3D, { hand = 'any', at = 'palm', whenLost = 'hide' }: HandAttachment = {}): void {
    if (hand !== 'any' && hand !== 'left' && hand !== 'right') throw new ARSessionError(`A hand is 'left', 'right' or 'any', not '${String(hand)}'.`);
    if (whenLost !== 'hide' && whenLost !== 'stay') {
      throw new ARSessionError(`What is attached to a hand is hidden when the hand is lost ('hide') or stays where it was ('stay'), not '${String(whenLost)}'.`);
    }
    let place: 'wrist' | 'palm' | 'forearm' | number;
    if (at === 'wrist' || at === 'palm' || at === 'forearm') place = at;
    else if (typeof at === 'number') {
      if (!(Number.isInteger(at) && at >= 0 && at < HAND_POINTS)) throw new ARSessionError(`A hand has points 0 to ${HAND_POINTS - 1}, not ${at}.`);
      place = at;
    } else {
      place = HAND_JOINT_NAMES.indexOf(at);
      if (place < 0) throw new ARSessionError(`A hand has no point '${String(at)}': it has the wrist, the palm, the forearm and ${HAND_JOINT_NAMES.join(', ')}.`);
    }
    this.attached.set(object, { hand, at: place, whenLost });
    object.visible = false;
    this.follow();
  }

  /** Stop keeping `object` on a hand; it stays where it was. */
  detach(object: Object3D): void {
    this.attached.delete(object);
  }

  /** Whether `object` is kept on a hand. */
  attaches(object: Object3D): boolean {
    return this.attached.has(object);
  }

  /** Called with every frame drawn, once the hands of that frame are known, before the scene is drawn. Returns a function that stops it. */
  onFrame(callback: (frame: HandsFrame) => void): () => void {
    return this.frames.add(callback);
  }

  /** Called when the model cannot be loaded, or fails on a frame. */
  onError(callback: (err: unknown) => void): () => void {
    return this.errors.add(callback);
  }

  /** Stop looking for hands, and let the model go. Whatever is attached stays where it is, hidden. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const stop of this.stopFrames) stop();
    this.landmarker?.close();
    this.landmarker = null;
    this.followed = [];
    this.lost = [];
    this.found = [];
    this.kept = {};
    for (const object of this.attached.keys()) object.visible = false;
    this.attached.clear();
  }

  // ------------------------------------------------------------ each frame

  private frame(session: HandsCamera): void {
    if (this.closed) return;
    const time = performance.now();
    // The world levelled since (the engine, once it knows which way is up): what is kept has turned with it.
    const levelled = session.levelled;
    if (typeof levelled === 'boolean') {
      if (levelled && this.levelledBefore.get(session) === false) this.kept = {};
      this.levelledBefore.set(session, levelled);
    }
    const frame = session.cameraFrame();
    let looked = false;
    if (frame) {
      if (session !== this.lastSession) {
        // Another camera, another world.
        this.lastSession = session;
        this.followed = [];
        this.lost = [];
        this.found = [];
        this.kept = {};
      }
      this.lastCameraFrame = time;
      const landmarker = this.landmarker;
      if (landmarker && !this.switching && this.due(time)) {
        // MediaPipe needs its times to grow from one frame to the next.
        const at = Math.max(frame.time, this.lastLook + 1);
        this.lastLook = at;
        const began = performance.now();
        this.lastLookAt = began;
        let result: HandModelResult | null = null;
        try {
          result = landmarker.detect(frame.image, at);
        } catch (err) {
          this.modelFailed(landmarker, err);
        }
        if (result) {
          // (The first look sets the model up as well: it says nothing of the next.)
          this.looks.note(performance.now(), this.warm ? performance.now() - began : null);
          this.warm = true;
          this.take(result, frame, at, time);
          looked = true;
        }
      }
      this.checkKept(frame, time);
    } else if (time - this.lastCameraFrame > STALE_MS) {
      // No picture to follow the hands in: they are let go, and kept where
      // something asks to stay, as when the model loses them.
      for (const old of this.followed) {
        this.lost.push(lostOf(old));
        this.keep(old, time);
      }
      this.followed = [];
      this.found = [];
      // Nor is a hand kept for long with no picture to look for its arm in.
      if (time - this.lastCameraFrame > KEPT_WITHOUT_FRAMES_MS) this.kept = {};
    }
    this.follow();
    this.frames.callSafely({ time, looked, hands: this.found });
  }

  /** Whether the model may look again: not while it would take more than its share of the page's time. */
  private due(time: number): boolean {
    return time - this.lastLookAt >= (this.every ?? BUSY_SHARE * this.looks.average());
  }

  /** The model failed on a frame: on the graphics chip, chosen here, the processor is tried; otherwise the hands are given up. */
  private modelFailed(landmarker: HandLandmarker, err: unknown): void {
    this.landmarker = null;
    this.looks.clear();
    this.warm = false;
    try {
      landmarker.close();
    } catch {
      // It failed already.
    }
    if (landmarker.delegate === 'gpu' && this.chosen) {
      console.warn('The hand model failed on the graphics chip, so it runs on the processor.', err);
      this.switching = true;
      this.load.make('cpu').then(
        (next) => {
          this.switching = false;
          if (this.closed) next.close();
          else this.landmarker = next;
        },
        (failed) => {
          this.switching = false;
          this.giveUp(failed);
        }
      );
      return;
    }
    this.giveUp(new ARSessionError('The hand model stopped working. Reload the page to try again.', err));
  }

  /** No hand is found from here on: what was on one is let go, and the page is told why. */
  private giveUp(err: unknown): void {
    this.failure = err;
    this.followed = [];
    this.lost = [];
    this.found = [];
    this.kept = {};
    this.load.settle('failed');
    this.tell(err);
  }

  private tell(err: unknown): void {
    if (this.errors.size) this.errors.callSafely(err);
    else console.error(err);
  }

  /** The hands of a look (at `time`, as the model was told; `now` on the page's clock), each followed on from the last look where it can be. */
  private take(result: HandModelResult, frame: ARCameraFrame, time: number, now: number): void {
    const before = this.followed;
    // What the model says of each hand.
    const said: Array<{ landmarks: HandModelPoint[]; world: HandModelPoint[]; side: HandSide; score: number; seen: [number, number] }> = [];
    const count = Math.min(result.landmarks?.length ?? 0, result.worldLandmarks?.length ?? 0, this.most);
    for (let i = 0; i < count; i += 1) {
      const landmarks = result.landmarks[i];
      const world = result.worldLandmarks[i];
      if (!landmarks || !world || landmarks.length < HAND_POINTS || world.length < HAND_POINTS) continue;
      const category = result.handedness?.[i]?.[0];
      const side: HandSide = category && category.categoryName.toLowerCase() === 'left' ? 'left' : 'right';
      said.push({ landmarks, world, side, score: category ? category.score : 0.5, seen: palmSeen(landmarks) });
    }
    // Each is the hand of the last look whose palm was nearest: of the side
    // the model says where one is near enough, otherwise of either side (the
    // model's word on the side can turn while a hand turns over).
    const matches: Array<Followed | null> = said.map(() => null);
    const taken = new Set<Followed>();
    for (const strict of [true, false]) {
      said.forEach((look, i) => {
        if (matches[i]) return;
        let best = Infinity;
        for (const old of before) {
          if (taken.has(old)) continue;
          const apart = Math.hypot(old.seen[0] - look.seen[0], old.seen[1] - look.seen[1]) + (strict && old.hand.side !== look.side ? SAME_HAND / 2 : 0);
          if (apart < SAME_HAND && apart < best) {
            best = apart;
            matches[i] = old;
          }
        }
        const match = matches[i];
        if (match) taken.add(match);
      });
    }
    this.lost = this.lost.filter((lost) => time - lost.time < 2 * SIDE_MEMORY_MS && lost.time <= time);
    for (const old of before) {
      if (taken.has(old)) continue;
      this.lost.push(lostOf(old));
      this.keep(old, now);
    }

    const placed: Followed[] = [];
    said.forEach((look, i) => {
      const { landmarks, world, seen } = look;
      const match = matches[i];
      // Which hand it is: the model's word, weighed with what was said of it (or of a hand lost just there) over the last second or so.
      const score = Math.min(SUREST, Math.max(0.5, look.score));
      const word = Math.log(score / (1 - score)) * (look.side === 'left' ? 1 : -1);
      const lost = match ? null : this.lostNear(seen, time);
      const earlier = match ? { leftness: match.leftness, time: match.time, side: match.hand.side } : lost;
      let leftness = word;
      let side = look.side;
      let sideScore = look.score;
      if (earlier) {
        const fade = Math.exp(-Math.max(0, time - earlier.time) / SIDE_MEMORY_MS);
        leftness = earlier.leftness * fade + word * (1 - fade);
        side = earlier.side === 'left' ? (leftness < -SIDE_MARGIN ? 'right' : 'left') : leftness > SIDE_MARGIN ? 'left' : 'right';
        sideScore = Math.max(0.5, 1 / (1 + Math.exp(side === 'left' ? -leftness : leftness)));
      }
      // Its forearm (its width set once, where it runs followed) and its pose go on from the hand it was, or a hand lost there lately.
      const gauge = match?.gauge ?? lost?.gauge ?? new ForearmGauge();
      const arm = match?.arm ?? lost?.arm ?? new ArmFollower();
      let follower = match?.follower ?? lost?.follower;
      if (!follower) follower = new HandFollower({ smoothing: this.smoothing });
      else if (earlier && (earlier.side !== side || time - earlier.time > PICKED_UP_MS)) follower.reset();
      const placements = handPlacements(landmarks, world, frame, side);
      const steady = placements ? follower.follow(placements, side, frame, Math.sqrt(frame.fx * frame.fy), time) : null;
      if (!steady) {
        // Not placed this time: remembered as lost, so that its side, its forearm and its pose are kept if it is placed again.
        if (match ?? lost) this.lost.push({ seen, time, leftness, side, gauge, arm, follower });
        if (match) this.keep(match, now);
        return;
      }
      const filter = this.smoothing > 0 ? match?.filter ?? new PointFilter(0.4 + (1 - this.smoothing) * 3, 25) : null;
      const points = filter ? filter.filter(steady.points, time) : steady.points.slice();
      // The wrist as steadied: what is worn there stays on it.
      points[0] = steady.points[0];
      points[1] = steady.points[1];
      points[2] = steady.points[2];
      const joints = handInWorld(points, frame);
      const rotation = steady.rotation;
      const wrist: Vec3 = [joints[0], joints[1], joints[2]];
      // Its forearm, looked for in the picture now and then (less often
      // where that is slow): where it runs, and how wide until that is set.
      const every = measureEvery(this.armMs);
      if (this.fitArms && (gauge.due(time, every) || arm.due(time, every))) {
        const began = performance.now();
        const handTurn = multiply(inverse(cameraToWorld(frame.rotation)), rotation);
        const found = forearmInFrame(frame, this.armPicture, steady.points, landmarks, side, handTurn);
        this.armMs = performance.now() - began;
        gauge.note(found ? found.ratio : null, time);
        arm.note(found ? armInHand(found.axis, [steady.points[0], steady.points[1], steady.points[2]], handTurn) : null, time);
      }
      const hand: Hand = {
        id: match ? match.hand.id : this.nextId++,
        side,
        sideScore,
        joints,
        wrist: { position: wrist, rotation },
        palm: { position: palmMiddle(joints), rotation },
        distance: palmMiddle(points)[2],
        openness: opennessOf(world),
        pinch: pointsApart(points, world, 4, 8),
        forearm: forearmFrom(gauge.forearm(), arm.line(time), wrist, rotation),
        landmarks,
        worldLandmarks: world,
      };
      // How its arm looks where something worn on it would sit, now and then: what it is compared with if it is lost.
      let armLooked = match?.look ?? null;
      if (this.keeping && (!armLooked || now - armLooked.at >= LOOK_EVERY_MS)) {
        const colours = armLook(frame, this.armPicture, hand.forearm);
        if (colours && placesSeen(colours) >= LEAST_SEEN) armLooked = { at: now, colours };
      }
      const followed = { hand, seen, filter, leftness, time, gauge, arm, follower, look: armLooked };
      placed.push(match ? Object.assign(match, followed) : followed);
    });
    // The hand followed longest first.
    placed.sort((a, b) => a.hand.id - b.hand.id);
    this.followed = placed;
    this.found = placed.map((followed) => followed.hand);
    // A hand found is no longer kept.
    for (const hand of this.found) delete this.kept[hand.side];
  }

  /** A followed hand lost at `now`: kept as it was, where something asks for that and its arm was looked at lately. */
  private keep(old: Followed, now: number): void {
    const look = old.look;
    if (!this.keeping || !look || now - look.at > LOOK_FRESH_MS || placesSeen(look.colours) < LEAST_SEEN) return;
    this.kept[old.hand.side] = new KeptHand(old.hand, look.colours, now);
  }

  /** Each kept hand's arm compared with `frame` now and then (at `now`, the page's clock): let go once it is no longer seen where it was. */
  private checkKept(frame: ARCameraFrame, now: number): void {
    for (const side of ['left', 'right'] as const) {
      const kept = this.kept[side];
      if (kept && !kept.check(frame, this.armPicture, now)) delete this.kept[side];
    }
  }

  /** The hand lost lately nearest to where a hand is seen now, taken from those lost; null where none is near enough. */
  private lostNear(seen: [number, number], time: number): Lost | null {
    let best: Lost | null = null;
    let nearest = SAME_HAND;
    for (const lost of this.lost) {
      const apart = Math.hypot(lost.seen[0] - seen[0], lost.seen[1] - seen[1]);
      if (apart < nearest && time - lost.time < 2 * SIDE_MEMORY_MS) {
        nearest = apart;
        best = lost;
      }
    }
    if (best) this.lost.splice(this.lost.indexOf(best), 1);
    return best;
  }

  private follow(): void {
    for (const [object, at] of this.attached) {
      const hand = this.hand(at.hand) ?? (at.whenLost === 'stay' ? this.keptOf(at.hand) : null);
      object.visible = Boolean(hand);
      if (!hand) continue;
      if (at.at === 'forearm') {
        object.position.fromArray(hand.forearm.position);
        object.quaternion.fromArray(hand.forearm.rotation);
        continue;
      }
      if (at.at === 'wrist') object.position.fromArray(hand.wrist.position);
      else if (at.at === 'palm') object.position.fromArray(hand.palm.position);
      else object.position.fromArray(hand.joints, at.at * 3);
      object.quaternion.fromArray(hand.palm.rotation);
    }
  }
}

/** Where the palm was seen: the middle of the wrist and the four knuckles, 0 to 1 across and down. */
function palmSeen(landmarks: readonly HandModelPoint[]): [number, number] {
  const palm = [0, 5, 9, 13, 17];
  let x = 0;
  let y = 0;
  for (const i of palm) {
    x += landmarks[i].x / palm.length;
    y += landmarks[i].y / palm.length;
  }
  return [x, y];
}

/** How open a hand is, 0 to 1, from how straight its four fingers are. */
export function opennessOf(world: readonly HandModelPoint[]): number {
  let sum = 0;
  for (const [knuckle, middle, end, tip] of FINGERS) {
    const bones = apart(world[knuckle], world[middle]) + apart(world[middle], world[end]) + apart(world[end], world[tip]);
    const straightness = bones > 1e-6 ? apart(world[knuckle], world[tip]) / bones : 1;
    sum += Math.max(0, Math.min(1, (straightness - CURLED) / (STRETCHED - CURLED)));
  }
  return sum / FINGERS.length;
}

function apart(a: HandModelPoint, b: HandModelPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
