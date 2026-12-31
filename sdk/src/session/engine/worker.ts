/**
 * The engine's tracker in a worker: the part that runs there.
 *
 * On a slow phone the engine takes most of every camera frame (55 to 58 ms a
 * frame on a Galaxy A51), and a browser hands a page whose main thread is
 * that busy no sensor readings meanwhile: on the A51 the gyroscope's came 5
 * or 6 times a second, with gaps of up to 380 ms, and the engine could never
 * check it against the picture. In a worker, the tracker leaves the page free
 * to be handed the readings, which it passes on, and to draw.
 *
 * A worker script loads the engine and hands it over:
 *
 * ```js
 * import init, * as engine from './pkg/quar_engine.js';
 * import { serveTracker } from './quar-sdk.js';
 * serveTracker(init().then(() => engine));
 * ```
 *
 * The page's side is `TrackerWorker` (`remote.ts`); the session's engine back
 * end uses it when it is given such a script (`engineWorker`).
 *
 * A frame comes either as RGBA pixels the page has read, or as the camera's
 * own frame (a `VideoFrame`), which is read here (`videoframe.ts`), so that
 * the page does no reading at all.
 *
 * Everything the page asks comes in one queue, in the order it was asked:
 * the sensors' readings given before a frame reach the tracker before the
 * frame, as they do when the tracker runs on the page. While a camera frame
 * is being copied out, what comes after it waits.
 */

import type { Landing, Surface, WasmTracker6DoF } from '../../ar/Tracker6DoF';
import { keepsItsWorld, type EngineModule, type KeptGyroReading } from './tracker';
import { chooseTurn, greyToRgba, pictureFor, planesOf, sameTurn, turnNoted, type FrameLike, type Grey, type Turn } from './videoframe';

/** A sensor's reading, as `push_rotation_rate` and `push_orientation` take it. */
export interface SensorMessage {
  t: number;
  alpha: number;
  beta: number;
  gamma: number;
  angle: number;
}

/** An accelerometer's reading, as `push_acceleration` takes it (NaN where the browser gave none). */
export interface AccelerationMessage {
  t: number;
  x: number;
  y: number;
  z: number;
  gx: number;
  gy: number;
  gz: number;
  angle: number;
}

/** What the page asks of the worker. */
export type ToWorker =
  /** A new tracker for frames of this size: a new world. */
  | { type: 'begin'; generation: number; width: number; height: number; fieldOfView: number; lensWithin: number; gyroReading: KeptGyroReading | null }
  | ({ type: 'motion' } & SensorMessage)
  | ({ type: 'acceleration' } & AccelerationMessage)
  | ({ type: 'orientation' } & SensorMessage)
  /** A frame (RGBA, the buffer handed over), its capture time, and the pixels to hit-test from the pose found. */
  | { type: 'frame'; generation: number; seq: number; data: ArrayBuffer; width: number; height: number; time: number; hits: number[] }
  /**
   * The camera's own frame, handed over, to be read here at `width` x
   * `height`; until the way up it comes is known, with the page's small
   * picture of it to tell that by.
   */
  | { type: 'videoframe'; generation: number; seq: number; frame: FrameLike; thumbnail: Grey | null; width: number; height: number; time: number; hits: number[] }
  /** The camera's frames come turned from here on: which way up is told afresh. */
  | { type: 'turned'; generation: number }
  /**
   * Make the world `factor` times larger about its origin (`set_scale`),
   * between frames, as the page has decided (sized by the phone's height).
   */
  | { type: 'rescale'; generation: number; factor: number }
  /**
   * Keep a place on an anchor; `id` is the page's own number for it, and
   * `scale` the tracker's `get_scale()` as the page last heard it, which
   * the place is given in: the world may have been made larger since.
   */
  | { type: 'place'; generation: number; id: number; x: number; y: number; z: number; scale?: number }
  | { type: 'remove'; generation: number; id: number }
  /** Let the tracker go. */
  | { type: 'end' };

/** Where an anchor is after a frame (`anchor_pose`), under the page's number for it. */
export interface AnchorState {
  id: number;
  position: number[];
  rotation: number[];
  scale: number;
  located: boolean;
}

/** How the measure of metres stands after a frame. */
export interface MetresState {
  /** 'metres' or 'assumed'. */
  units: string;
  /** What the measure waits for (`metres_waiting_for`). */
  waiting: string;
  progress: number;
  /**
   * Every position was multiplied by this with this frame (the world put in
   * metres, or the part of the map the tracker stands on measured again);
   * else 0.
   */
  applied: number;
  /** How many times a part of the map has been measured again (`metres_measured_again`). */
  again: number;
  /**
   * Metres per unit by the accelerometer so far (`metres_per_unit`): NaN
   * until it is known to within a half.
   */
  perUnit: number;
}

/** What the line of sight through a pixel landed on, from the frame's pose. */
export interface HitState {
  x: number;
  y: number;
  landing: Landing | null;
}

/** How the tracker reads the gyroscope, after a frame. */
export interface GyroState {
  status: string;
  waiting: string;
  order: string;
  delay: number;
}

/** What the worker says after each frame. */
export interface FrameResult {
  type: 'result';
  generation: number;
  seq: number;
  pose: { rotation: number[]; translation: number[] } | null;
  /** Up, in the engine's axes, and where that comes from ('assumed', 'sensor', 'told'). */
  up: number[];
  upSource: string;
  points: number;
  mapPoints: number;
  scale: number;
  metres: MetresState;
  /** Milliseconds the engine took over the frame itself. */
  engineMs: number;
  /** Milliseconds reading the camera's frame took here; 0 for pixels the page read. */
  readMs: number;
  /** How the camera's frame was turned to be the right way up; null for pixels the page read. */
  turned: Turn | null;
  gyro: GyroState;
  /** The field of view the frame was tracked with, in degrees, and how far it may be wrong once it was found (`lens_doubt`; NaN until then). */
  fieldOfView: number;
  lensDoubt: number;
  anchors: AnchorState[];
  hits: HitState[];
  /** The surfaces, when any has changed since the last result; else null. */
  surfaces: Surface[] | null;
}

/**
 * A camera frame not given to the tracker: its format cannot be read here
 * ('format'; the page then reads frames itself), or which way up it comes has
 * not been told yet ('turn').
 */
export interface FrameUnread {
  type: 'unread';
  generation: number;
  seq: number;
  reason: 'format' | 'turn';
  message: string;
}

/** What the worker tells the page. */
export type FromWorker = { type: 'ready'; version: string; keepsItsWorld: boolean } | FrameResult | FrameUnread | { type: 'error'; message: string };

/** As much of a worker's global scope as is used here. */
export interface WorkerScope {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: unknown): void;
}

function messageOf(err: unknown): string {
  return err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err);
}

/** A list of surfaces in a word: it changes when any of them does. */
function surfacesSignature(surfaces: Surface[]): string {
  return surfaces.map((surface) => `${surface.id}:${surface.changed}:${surface.floor ? 1 : 0}`).join(',');
}

/**
 * Run the tracker for a page, in a worker. `engine` is the engine's module,
 * initialised, or a promise of it; what is asked before it has loaded waits.
 */
export function serveTracker(engine: EngineModule | Promise<EngineModule>, scope: WorkerScope = self as unknown as WorkerScope): void {
  let loaded: EngineModule | null = null;
  /** The engine did not load: nothing asked will be done. */
  let broken = false;
  let tracker: WasmTracker6DoF | null = null;
  let generation = -1;
  /** The page's number for each anchor, and the engine's. */
  /** The engine's number for each of the page's anchors, and how much larger the world had been made than the page knew when it placed it. */
  const anchors = new Map<number, { engineId: number; larger: number }>();
  let surfacesSent = '';
  /** How this tracker's camera frames are turned, once that is told, and what they noted of it then. */
  let turn: { turn: Turn; noted: Turn; studio: boolean } | null = null;
  /** Kept from frame to frame: the camera's planes, and the grey picture as RGBA. */
  let planesScratch: Uint8Array | null = null;
  let rgbaScratch: Uint8Array | null = null;
  /** What has come and not been done yet: all of it before the engine has loaded, and what comes while a camera frame is read. */
  const waiting: ToWorker[] = [];
  let reading = false;

  const post = (message: FromWorker) => scope.postMessage(message);

  const drop = () => {
    if (tracker) tracker.free?.();
    tracker = null;
    generation = -1;
    anchors.clear();
    surfacesSent = '';
    turn = null;
  };

  type Frame = { generation: number; seq: number; width: number; height: number; time: number; hits: number[] };

  const track = (message: Frame, rgba: Uint8Array, live: WasmTracker6DoF, readMs: number, turnedBy: Turn | null) => {
    const began = performance.now();
    const pose = live.process_frame_at(rgba, message.width, message.height, message.time);
    const engineMs = performance.now() - began;

    const hits: HitState[] = [];
    for (let i = 0; i + 1 < message.hits.length; i += 2) {
      const [x, y] = [message.hits[i], message.hits[i + 1]];
      hits.push({ x, y, landing: live.hit_test(x, y) ?? null });
    }
    const placed: AnchorState[] = [];
    for (const [id, { engineId, larger }] of anchors) {
      const where = live.anchor_pose(engineId);
      if (where) {
        placed.push({
          id,
          position: Array.from(where.position),
          rotation: Array.from(where.rotation),
          scale: (typeof where.scale === 'number' ? where.scale : 1) * larger,
          located: where.located,
        });
      }
    }
    const surfaces = live.surfaces();
    const signature = surfacesSignature(surfaces);
    const changed = signature !== surfacesSent;
    surfacesSent = signature;

    const result: FrameResult = {
      type: 'result',
      generation: message.generation,
      seq: message.seq,
      pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
      up: Array.from(live.get_up()),
      upSource: live.up_source(),
      points: live.tracked_points(),
      mapPoints: live.map_point_count(),
      scale: live.get_scale(),
      metres: {
        units: live.units(),
        waiting: live.metres_waiting_for(),
        progress: live.metres_progress(),
        applied: live.frame_report().metres_applied,
        again: live.metres_measured_again(),
        perUnit: live.metres_per_unit(),
      },
      engineMs,
      readMs,
      turned: turnedBy,
      gyro: {
        status: live.gyro_status(),
        waiting: typeof live.gyro_waiting_for === 'function' ? live.gyro_waiting_for() : '',
        order: live.gyro_axis_order(),
        delay: live.gyro_delay_ms(),
      },
      fieldOfView: live.get_field_of_view(),
      lensDoubt: typeof live.lens_doubt === 'function' ? live.lens_doubt() : NaN,
      anchors: placed,
      hits,
      surfaces: changed ? surfaces : null,
    };
    post(result);
  };

  /** A camera frame: read, turned the right way up, then tracked. The frame is closed whatever happens. */
  const videoFrame = async (message: Extract<ToWorker, { type: 'videoframe' }>, live: WasmTracker6DoF) => {
    const source = message.frame;
    const began = performance.now();
    const unread = (reason: FrameUnread['reason'], text: string) =>
      post({ type: 'unread', generation: message.generation, seq: message.seq, reason, message: text });
    try {
      const noted = turnNoted(source);
      let planes;
      try {
        planes = await planesOf(source, planesScratch);
      } catch (err) {
        unread('format', messageOf(err));
        return;
      }
      planesScratch = planes.data;
      // Which way up: told once per tracker, and again if the frames' own
      // note of it changes.
      if (!turn || !sameTurn(turn.noted, noted)) {
        turn = null;
        if (!message.thumbnail) {
          unread('turn', 'Which way up the camera\'s frames come is not known yet.');
          return;
        }
        const found = chooseTurn(planes, message.thumbnail);
        if (!found.turn) {
          unread('turn', `The camera's frame looks like the page's picture of it at best ${found.likeness.toFixed(2)}, against ${found.next.toFixed(2)} the next way round.`);
          return;
        }
        turn = { turn: found.turn, noted, studio: found.studio };
      }
      const picture = pictureFor(planes, turn.turn, message.width, message.height, turn.studio);
      rgbaScratch = greyToRgba(picture, rgbaScratch);
      track(message, rgbaScratch, live, performance.now() - began, turn.turn);
    } finally {
      source.close();
    }
  };

  /** Do what the page asked; a promise where it goes on after this (a camera frame being read). */
  const handle = (message: ToWorker, engineModule: EngineModule): Promise<void> | void => {
    switch (message.type) {
      case 'begin': {
        drop();
        const made = new engineModule.Tracker6DoFHandle(message.width, message.height);
        made.set_field_of_view(message.fieldOfView);
        if (message.lensWithin > 0 && typeof made.set_finding_the_lens === 'function') made.set_finding_the_lens(message.lensWithin);
        const reading = message.gyroReading;
        if (reading && typeof made.set_gyro_reading === 'function') made.set_gyro_reading(reading.order, reading.delay);
        tracker = made;
        generation = message.generation;
        return;
      }
      case 'turned':
        if (message.generation === generation) turn = null;
        return;
      case 'motion':
        tracker?.push_rotation_rate(message.t, message.alpha, message.beta, message.gamma, message.angle);
        return;
      case 'acceleration':
        tracker?.push_acceleration(message.t, message.x, message.y, message.z, message.gx, message.gy, message.gz, message.angle);
        return;
      case 'orientation':
        tracker?.push_orientation(message.t, message.alpha, message.beta, message.gamma, message.angle);
        return;
      case 'frame':
        // A frame for a tracker that has gone since is not wanted.
        if (tracker && message.generation === generation) track(message, new Uint8Array(message.data), tracker, 0, null);
        return;
      case 'videoframe':
        if (tracker && message.generation === generation) return videoFrame(message, tracker);
        message.frame.close();
        return;
      case 'rescale':
        if (tracker && message.generation === generation) tracker.set_scale(tracker.get_scale() * message.factor);
        return;
      case 'place': {
        if (!tracker || message.generation !== generation) return;
        // The page may have placed it while the frame that resized the world
        // was here: its place, and the size of what stands on it, follow.
        const now = tracker.get_scale();
        const larger = message.scale && message.scale > 0 && now > 0 ? now / message.scale : 1;
        const engineId = tracker.place_anchor(message.x * larger, message.y * larger, message.z * larger);
        if (typeof engineId === 'number') anchors.set(message.id, { engineId, larger });
        return;
      }
      case 'remove': {
        if (!tracker || message.generation !== generation) return;
        const known = anchors.get(message.id);
        if (known) tracker.remove_anchor(known.engineId);
        anchors.delete(message.id);
        return;
      }
      case 'end':
        drop();
        return;
    }
  };

  const failed = (err: unknown) => post({ type: 'error', message: messageOf(err) });

  /** Do what has come, in order, until it is done or a camera frame is being read. */
  const drain = () => {
    while (loaded && !reading && waiting.length > 0) {
      const message = waiting.shift() as ToWorker;
      try {
        const going = handle(message, loaded);
        if (going) {
          reading = true;
          going.catch(failed).finally(() => {
            reading = false;
            drain();
          });
        }
      } catch (err) {
        failed(err);
      }
    }
  };

  scope.onmessage = (event: MessageEvent) => {
    const message = event.data as ToWorker;
    if (broken) {
      if (message.type === 'videoframe') message.frame.close();
      return;
    }
    waiting.push(message);
    drain();
  };

  Promise.resolve(engine).then(
    (module) => {
      loaded = module;
      post({ type: 'ready', version: typeof module.version === 'function' ? module.version() : '', keepsItsWorld: keepsItsWorld(module) });
      drain();
    },
    (err: unknown) => {
      // Nothing asked will be done: the camera's frames are let go.
      broken = true;
      for (const message of waiting.splice(0)) if (message.type === 'videoframe') message.frame.close();
      post({ type: 'error', message: `The tracking engine did not load in the worker (${messageOf(err)}).` });
    }
  );
}
