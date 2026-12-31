/**
 * The engine's tracker in a worker: the page's side (the worker's is
 * `serveTracker`, in `worker.ts`).
 *
 * The page hands each camera frame to the worker with its capture time:
 * where the browser can, as the camera's own frame, unread
 * (`trackVideoFrame`, read in the worker), and otherwise as pixels it has read
 * the way that has worked on a phone (`track`: `FrameGrabber`, through the
 * video it shows). The sensors' readings go the same way, in the order they
 * come, so the tracker hears of them as it would on the page. One frame is
 * with the worker at a time: a frame that comes while it is busy is let go,
 * as a frame that comes while the page is busy is.
 *
 * What the session asks of the tracker between frames is answered from what
 * the worker said after the last one: where each anchor is, which way is up,
 * the surfaces, how the gyroscope is read, whether the world is in metres. A hit test is answered for the
 * pixels asked about lately (the middle of the picture, as a rule), from the
 * pose of each frame; a pixel asked about for the first time is answered
 * from the next frame on. An anchor just placed is answered at once, as the
 * engine on the page answers it until its next frame: where it was placed,
 * the world not turned under it nor made larger, located. That stands until
 * the worker's answer for a frame handed over after it lists it (or, where
 * the engine would not take it, leaves it out).
 */

import type { EngineAnchor, Landing, Surface } from '../../ar/Tracker6DoF';
import type { AnchorTracker } from './anchors';
import type { GyroReporter, MotionSink, OrientationSink } from './sensors';
import type { GyroReadingSource, KeptGyroReading, LensSource, RgbaFrame } from './tracker';
import type { Grey } from './videoframe';
import type { FrameResult, FrameUnread, FromWorker, GyroState, MetresState, ToWorker } from './worker';

/** How long the worker may take to load the engine before the page runs the tracker itself. */
const READY_WITHIN_MS = 15000;
/** A pixel asked to be hit-tested is tested with every frame for this long after it was last asked about. */
const HIT_WANTED_MS = 1000;
/** At most this many pixels are hit-tested with each frame. */
const MOST_HITS = 16;

/** What the tracker said about the gyroscope and the lens, read as a tracker's own calls (for `noteGyroReading`, `noteLens` and a readout). */
class GyroNews implements GyroReporter, GyroReadingSource, LensSource {
  lens = { fieldOfView: NaN, doubt: NaN };
  state: GyroState = { status: 'none', waiting: '', order: 'standard', delay: 0 };

  gyro_status(): string {
    return this.state.status;
  }

  gyro_waiting_for(): string {
    return this.state.waiting;
  }

  gyro_axis_order(): string {
    return this.state.order;
  }

  gyro_delay_ms(): number {
    return this.state.delay;
  }

  get_field_of_view(): number {
    return this.lens.fieldOfView;
  }

  lens_doubt(): number {
    return this.lens.doubt;
  }
}

export class TrackerWorker implements AnchorTracker, MotionSink, OrientationSink {
  /**
   * Start a worker from `url` (a script that calls `serveTracker`), or by
   * the function given (which makes it, as a bundler wants to see it made),
   * and wait until it has loaded the engine. Rejects if it cannot, or takes
   * too long.
   */
  static start(url: string | URL | (() => Worker), readyWithinMs = READY_WITHIN_MS): Promise<TrackerWorker> {
    return new Promise((resolve, reject) => {
      let worker: Worker;
      try {
        worker = typeof url === 'function' ? url() : new Worker(url, { type: 'module' });
      } catch (err) {
        reject(err);
        return;
      }
      const give = (err: Error) => {
        clearTimeout(timer);
        worker.terminate();
        reject(err);
      };
      const timer = setTimeout(() => give(new Error('The worker did not load the tracking engine in time.')), readyWithinMs);
      worker.onerror = (event: ErrorEvent) => {
        event.preventDefault();
        give(new Error(event.message || 'The worker did not start.'));
      };
      worker.onmessage = (event: MessageEvent) => {
        const message = event.data as FromWorker;
        if (message.type === 'ready') {
          clearTimeout(timer);
          resolve(new TrackerWorker(worker, message.version, message.keepsItsWorld === true));
        } else if (message.type === 'error') {
          give(new Error(message.message));
        }
      };
    });
  }

  /** A frame is with the worker. */
  busy = false;
  /** What the worker said after the last frame of the present tracker, or null before the first. */
  latest: FrameResult | null = null;
  /** The surfaces as last sent (the worker sends them when they change). */
  surfaces: Surface[] = [];
  /** How the tracker reads the gyroscope; a new one for every tracker, as every tracker has its own. */
  gyro = new GyroNews();
  /** Which way up this tracker's camera frames come has been told in the worker (`trackVideoFrame` needs no picture of the page's any more). */
  turnKnown = false;
  /** Called with what went wrong in the worker. */
  onError: (err: Error) => void = (err) => console.error(err);
  /** Called when the worker could not give a camera frame to the tracker, and why. */
  onUnread: (unread: FrameUnread) => void = () => undefined;

  private generation = 0;
  private seq = 0;
  private done: ((result: FrameResult) => void) | null = null;
  private nextAnchor = 0;
  private readonly anchors = new Map<number, EngineAnchor>();
  /**
   * Anchors the page has placed that no answer of the worker's has listed
   * yet: as the engine gives them until its next frame, and the last frame
   * handed over before each was placed (an answer for a later frame says
   * whether the engine took it).
   */
  private readonly placed = new Map<number, { anchor: EngineAnchor; after: number }>();
  private readonly wanted = new Map<string, { x: number; y: number; asked: number }>();
  private hits = new Map<string, Landing | null>();

  /** The last frame handed over before the frames came turned: its answer does not say which way up the next ones come. */
  private turnedAfter = 0;

  private constructor(private readonly worker: Worker, readonly version: string, readonly keepsItsWorld: boolean) {
    worker.onmessage = (event: MessageEvent) => this.heard(event.data as FromWorker);
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      this.busy = false;
      this.onError(new Error(event.message || 'The tracker\'s worker stopped.'));
    };
  }

  private post(message: ToWorker, transfer: Transferable[] = []): void {
    this.worker.postMessage(message, transfer);
  }

  private heard(message: FromWorker): void {
    if (message.type === 'error') {
      this.busy = false;
      this.onError(new Error(message.message));
      return;
    }
    if (message.type === 'unread') {
      if (message.generation !== this.generation) return;
      this.busy = false;
      this.done = null;
      // The worker asks again which way up the frames come (they said
      // otherwise of themselves, or the last picture did not tell).
      if (message.reason === 'turn') this.turnKnown = false;
      this.onUnread(message);
      return;
    }
    if (message.type !== 'result' || message.generation !== this.generation) return;
    this.busy = false;
    // The world made larger with this frame: what was placed since the last
    // one, and is not in this answer, with it.
    const larger = this.latest && this.latest.scale > 0 && message.scale > 0 ? message.scale / this.latest.scale : 1;
    if (larger !== 1) {
      for (const { anchor } of this.placed.values()) {
        const [x, y, z] = anchor.position as number[];
        anchor.position = [x * larger, y * larger, z * larger];
        anchor.scale = (anchor.scale ?? 1) * larger;
      }
    }
    this.latest = message;
    if (message.turned && message.seq > this.turnedAfter) this.turnKnown = true;
    if (message.surfaces) this.surfaces = message.surfaces;
    this.gyro.state = message.gyro;
    this.gyro.lens = { fieldOfView: message.fieldOfView, doubt: message.lensDoubt };
    this.anchors.clear();
    for (const anchor of message.anchors) {
      this.anchors.set(anchor.id, {
        position: [anchor.position[0], anchor.position[1], anchor.position[2]],
        rotation: [anchor.rotation[0], anchor.rotation[1], anchor.rotation[2], anchor.rotation[3]],
        scale: anchor.scale,
        located: anchor.located,
      });
    }
    // An anchor placed while this frame was on its way is not in its answer:
    // it stands as placed. An answer for a frame handed over after it says
    // what the engine did with it.
    for (const [id, entry] of this.placed) {
      if (this.anchors.has(id) || message.seq > entry.after) this.placed.delete(id);
    }
    this.hits = new Map(message.hits.map((hit) => [`${hit.x},${hit.y}`, hit.landing]));
    const done = this.done;
    this.done = null;
    if (done) done(message);
  }

  /** A new tracker, for frames of this size: a new world. What the old one held is gone. */
  begin(width: number, height: number, fieldOfView: number, lensWithin: number, gyroReading: KeptGyroReading | null): void {
    this.generation += 1;
    this.busy = false;
    this.done = null;
    this.latest = null;
    this.surfaces = [];
    this.gyro = new GyroNews();
    this.turnKnown = false;
    this.anchors.clear();
    this.placed.clear();
    this.hits = new Map();
    this.wanted.clear();
    this.post({ type: 'begin', generation: this.generation, width, height, fieldOfView, lensWithin, gyroReading });
  }

  /**
   * The camera's frames come turned by a quarter from here on, in the other
   * shape (the phone was turned on its side): the same tracker and the same
   * world, where the engine `keepsItsWorld`. Which way up the camera's own
   * frames come has to be told afresh.
   */
  turned(): void {
    this.turnedAfter = this.seq;
    this.turnKnown = false;
    this.hits = new Map();
    this.wanted.clear();
    this.post({ type: 'turned', generation: this.generation });
  }

  /**
   * Hand a frame to the tracker, with its capture time. Its pixels are handed
   * over (the frame's buffer is left empty here). `done` is called with what
   * the worker says about it.
   */
  track(frame: RgbaFrame, time: number, done: (result: FrameResult) => void): void {
    const view = frame.data;
    // The whole buffer is handed over, so it has to be the frame's alone.
    const data = view.byteOffset === 0 && view.byteLength === view.buffer.byteLength ? view.buffer : view.slice().buffer;
    this.busy = true;
    this.done = done;
    this.seq += 1;
    this.post(
      { type: 'frame', generation: this.generation, seq: this.seq, data: data as ArrayBuffer, width: frame.width, height: frame.height, time, hits: this.hitsWanted() },
      [data as ArrayBuffer]
    );
  }

  /**
   * Hand the camera's own frame to the tracker, to be read in the worker at
   * `width` x `height`, with its capture time. The frame goes with it (it is
   * closed here). Until `turnKnown`, `thumbnail` (the page's small picture of
   * the same frame) has to come with it. `done` is called with what the
   * worker says about it; if the worker cannot read it, `onUnread` is.
   * Throws, with the frame closed, where the browser cannot hand it over.
   */
  trackVideoFrame(frame: VideoFrame, width: number, height: number, time: number, thumbnail: Grey | null, done: (result: FrameResult) => void): void {
    this.seq += 1;
    try {
      this.post(
        { type: 'videoframe', generation: this.generation, seq: this.seq, frame, thumbnail, width, height, time, hits: this.hitsWanted() },
        [frame]
      );
    } catch (err) {
      frame.close();
      throw err;
    }
    this.busy = true;
    this.done = done;
  }

  /**
   * Make the tracker's world `factor` times larger about its origin
   * (`set_scale`), before the next frame: the frame posted after this is
   * the first tracked in the new units. Its result does not say so: the
   * page, which asked, knows.
   */
  rescale(factor: number): void {
    if (!(Number.isFinite(factor) && factor > 0)) return;
    this.post({ type: 'rescale', generation: this.generation, factor });
  }

  /** Let the worker go. */
  terminate(): void {
    this.post({ type: 'end' });
    this.worker.terminate();
    this.busy = false;
    this.done = null;
  }

  // ------------------------------------------------- what the last frame said

  /** Up, in the engine's axes, as of the last frame. */
  get up(): number[] {
    return this.latest ? this.latest.up : [0, -1, 0];
  }

  get upSource(): string {
    return this.latest ? this.latest.upSource : 'assumed';
  }

  get mapPoints(): number {
    return this.latest ? this.latest.mapPoints : 0;
  }

  get scale(): number {
    return this.latest ? this.latest.scale : 1.5;
  }

  /** How the measure of metres stood after the last frame. */
  get metres(): MetresState {
    return this.latest ? this.latest.metres : { units: 'assumed', waiting: 'readings', progress: 0, applied: 0, again: 0, perUnit: NaN };
  }

  /**
   * What the line of sight through a pixel of the frames lands on, from the
   * pose of the last frame; null for a pixel not asked about before (it is
   * answered from the next frame on).
   */
  landing(x: number, y: number): Landing | null {
    const point = { x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2, asked: performance.now() };
    const key = `${point.x},${point.y}`;
    this.wanted.delete(key);
    this.wanted.set(key, point);
    return this.hits.get(key) ?? null;
  }

  private hitsWanted(now = performance.now()): number[] {
    for (const [key, point] of this.wanted) {
      if (now - point.asked > HIT_WANTED_MS) this.wanted.delete(key);
    }
    // The ones asked about last are kept (a map keeps the order things were put in).
    while (this.wanted.size > MOST_HITS) this.wanted.delete(this.wanted.keys().next().value as string);
    const points: number[] = [];
    for (const point of this.wanted.values()) points.push(point.x, point.y);
    return points;
  }

  // ----------------------------------------------- the anchors (AnchorTracker)

  place_anchor(x: number, y: number, z: number): number | undefined {
    // The engine refuses a place that is not a number, as it measures it
    // (its length, worked out the same way, must be finite); so does this.
    if (!Number.isFinite(Math.sqrt(x * x + y * y + z * z))) return undefined;
    const id = this.nextAnchor;
    this.nextAnchor += 1;
    this.post({ type: 'place', generation: this.generation, id, x, y, z, scale: this.latest?.scale });
    // Until the worker's answer lists it, as the engine on the page gives an
    // anchor until its next frame: where it was placed, the world neither
    // turned under it nor made larger since, on the part of the map the
    // tracker stands on.
    this.placed.set(id, { anchor: { position: [x, y, z], rotation: [0, 0, 0, 1], scale: 1, located: true }, after: this.seq });
    return id;
  }

  /**
   * Where an anchor is: as the worker said after the last frame, or, for
   * one placed since, where it was placed (as the engine on the page says
   * until its next frame); null for a number not in use.
   */
  anchor_pose(id: number): EngineAnchor | null {
    return this.anchors.get(id) ?? this.placed.get(id)?.anchor ?? null;
  }

  remove_anchor(id: number): boolean {
    this.anchors.delete(id);
    this.placed.delete(id);
    this.post({ type: 'remove', generation: this.generation, id });
    return true;
  }

  // ------------------------------------------- the sensors, passed on as they come

  push_rotation_rate(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void {
    this.post({ type: 'motion', t: timeMs, alpha, beta, gamma, angle: screenAngle });
  }

  push_acceleration(timeMs: number, x: number, y: number, z: number, gx: number, gy: number, gz: number, screenAngle: number): void {
    this.post({ type: 'acceleration', t: timeMs, x, y, z, gx, gy, gz, angle: screenAngle });
  }

  push_orientation(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void {
    this.post({ type: 'orientation', t: timeMs, alpha, beta, gamma, angle: screenAngle });
  }
}
