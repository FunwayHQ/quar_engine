/**
 * The sky, found by 8th Wall's sky model (run by Google's MediaPipe) in the
 * camera's picture of a session, and kept in that session's world.
 *
 * The sky rides on the session: every frame drawn in which a new camera
 * frame came, the model looks at it (on the page, before the scene is
 * drawn) unless it looked a moment ago, turned so that the sky is at the top
 * whichever way the phone is held. What it saw is steadied from look to look
 * (`view.ts`) and written into a map of the world's directions (`map.ts`),
 * which says where the sky is beyond the edge of the last look. `SkyMask`
 * (`shader.ts`) hands both to Three.js, so that a new sky, or anything far
 * off, is drawn only where the real sky is, behind roofs and trees.
 *
 * @example
 * ```ts
 * const sky = await Sky.create({ session, mediapipe, model });
 * const mask = new SkyMask(THREE, sky);
 * scene.add(new SkyLayer(THREE, mask, { fragment: NIGHT }).object);
 * mask.apply(balloon.material);
 * ```
 */

import { ARSessionError } from '../../session/errors';
import type { ARCameraFrame } from '../../session/types';
import { ModelLoad, type ModelDelegate, type ModelLoading } from '../mediapipe';
import { Callbacks, LastSecond } from '../util';
import { SkyMap } from './map';
import { chooseFraming, drawForModel, matrixOf, uprightTurn, wantsLandscape, type Turn } from './picture';
import { landscapeModel, loadSkySegmenter, type SkySegmenter, type SkySegmenterFactory } from './segmenter';
import type { SkyCamera, SkyDetails, SkyFrame, SkyOptions } from './types';
import { SkyView } from './view';

/** The view is let go when no camera frame has come for this long (the session ended, or the camera stalled). */
const STALE_MS = 500;

/** The model looks at no more than a third of the frames' time, unless the page says otherwise (`every`). */
const BUSY_SHARE = 3;

export class Sky {
  /**
   * Set the sky up on a session, before the tap that starts it: MediaPipe's
   * runtime and the sky model begin to load at once (14 MB the first time,
   * about 6 MB over the wire where the server compresses the WebAssembly;
   * the runtime is shared with the face and hands modules). The sky is
   * looked for whenever the session runs, once the model is ready.
   */
  static async create(options: SkyOptions): Promise<Sky> {
    const sky = new Sky(options);
    // A failure is told through `loading`, `onError` and `error`.
    sky.prepare().catch(() => undefined);
    return sky;
  }

  /** The sky as the last look saw it, steadied. */
  readonly view = new SkyView();
  /** Where the sky has been seen, all round. */
  readonly map = new SkyMap();

  private readonly sessions: readonly SkyCamera[];
  private lastSession: SkyCamera | null = null;
  /** Whether each session's world was levelled at the last frame drawn. */
  private readonly levelledBefore = new Map<SkyCamera, boolean>();
  private readonly smoothing: number;
  private readonly every: number | null;
  private readonly factory: SkySegmenterFactory;
  private readonly load: ModelLoad<SkySegmenter>;
  private readonly files: SkyOptions['mediapipe'];
  /** The model's bytes as fetched, for the copy laid out for landscape. */
  private modelBytes: Uint8Array | null = null;
  private portrait: SkySegmenter | null = null;
  /** The model laid out for landscape pictures, made the first time one is wanted. */
  private wide: SkySegmenter | null = null;
  private wideComing = false;
  private coming: Promise<SkySegmenter> | null = null;
  private failure: unknown = null;
  /** While the processor is being tried after the graphics chip failed. */
  private switching = false;
  private closed = false;

  private turn: Turn = 0;
  private lastLook = -Infinity;
  /** When the last look began (page time). */
  private lastLookAt = -Infinity;
  /** Whether the model has looked at all where it runs now. */
  private warm = false;
  /** Whether where the model runs was left to the module (`delegate: 'auto'`). */
  private readonly chosen: boolean;
  /** When the last camera frame came (page time), to let go of the view when frames stop. */
  private lastCameraFrame = -Infinity;
  private readonly looks = new LastSecond();
  private readonly canvases = new Map<string, CanvasRenderingContext2D>();
  private scratch: CanvasRenderingContext2D | null = null;
  private readonly frames = new Callbacks<[SkyFrame]>();
  private readonly errors = new Callbacks<[unknown]>();
  private readonly stops: Array<() => void>;

  private constructor(options: SkyOptions) {
    const { mediapipe, model } = options;
    const sessions: readonly SkyCamera[] = Array.isArray(options.session) ? options.session : [options.session as SkyCamera];
    if (!sessions.length || sessions.some((session) => !session || typeof session.cameraFrame !== 'function' || typeof session.onFrame !== 'function')) {
      throw new ARSessionError('The sky needs a session to look in: the AR session (the back camera).');
    }
    if (!mediapipe || !model) throw new ARSessionError('The sky needs where MediaPipe (mediapipe) and the sky model (model) are hosted.');
    this.sessions = sessions;
    this.files = mediapipe;
    this.smoothing = Math.max(0, Math.min(1, options.smoothing ?? 0.5));
    this.every = typeof options.every === 'number' && options.every >= 0 ? options.every : null;
    this.factory = options.segmenter ?? loadSkySegmenter;
    this.chosen = (options.delegate ?? 'auto') === 'auto';
    this.load = new ModelLoad<SkySegmenter>({
      name: 'sky',
      files: mediapipe,
      model,
      modelSize: options.modelSize,
      delegate: options.delegate ?? 'auto',
      make: (bytes, delegate) => {
        this.modelBytes = bytes.model;
        return this.factory({ files: mediapipe, model: bytes.model, wasm: bytes.wasm, delegate });
      },
    });
    this.stops = sessions.map((session) => session.onFrame(() => this.frame(session)));
    for (const session of sessions) {
      if (typeof session.onReset === 'function') this.stops.push(session.onReset(() => this.forget()));
    }
  }

  /** Load MediaPipe and the model (begun by `create`). Rejects with a message for people. */
  prepare(): Promise<void> {
    if (!this.coming) {
      this.coming = this.load.load();
      this.coming.then(
        (segmenter) => {
          if (this.closed) {
            segmenter.close();
            return;
          }
          this.portrait = segmenter;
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

  /** Whether the model is ready, so that the sky is looked for whenever the session runs. */
  get ready(): boolean {
    return this.portrait !== null;
  }

  /** Why the sky cannot be looked for (a message for people, `ARSessionError`), or null. */
  get error(): unknown {
    return this.failure;
  }

  /** How far MediaPipe's runtime and the sky model have come (see `FaceSession.loading`). */
  get loading(): ModelLoading {
    return this.load.loading;
  }

  /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
  onLoading(callback: (loading: ModelLoading) => void): () => void {
    return this.load.onLoading(callback);
  }

  /** How much of the camera's view was sky in the last look, 0 to 1. */
  get share(): number {
    return this.view.share;
  }

  /**
   * How likely a direction in the world is sky (any length): as the last look
   * saw it, or where it did not see it, as the map remembers it; null where
   * neither knows.
   */
  skyAt(direction: readonly [number, number, number]): number | null {
    return this.view.skyAlong(direction) ?? this.map.skyAt(direction);
  }

  /** What the sky reports about itself, for a readout. */
  get details(): SkyDetails {
    const now = performance.now();
    return {
      delegate: this.portrait?.delegate ?? null,
      modelMs: this.looks.average(),
      looksPerSecond: this.looks.rate(now),
      share: this.view.share,
      turn: this.view.framing?.turn ?? this.turn,
    };
  }

  /** Called with every frame drawn, once the sky of that frame is known, before the scene is drawn. Returns a function that stops it. */
  onFrame(callback: (frame: SkyFrame) => void): () => void {
    return this.frames.add(callback);
  }

  /** Called when the model cannot be loaded, or fails on a frame. */
  onError(callback: (err: unknown) => void): () => void {
    return this.errors.add(callback);
  }

  /** Forget the sky seen so far (the world starts afresh, or another camera runs). */
  forget(): void {
    this.view.forget();
    this.map.forget();
  }

  /** Stop looking for the sky, and let the model go. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const stop of this.stops) stop();
    this.portrait?.close();
    this.wide?.close();
    this.portrait = null;
    this.wide = null;
    this.forget();
  }

  // ------------------------------------------------------------ each frame

  private frame(session: SkyCamera): void {
    if (this.closed) return;
    const time = performance.now();
    // The world levelled since the sky was seen has turned under it (on the
    // engine, by as much as the phone was tilted at the start): what was
    // seen lies in the old world's directions. On a slow machine no look
    // came between the turn and a reading, and the sky 40 degrees up ahead
    // was read where the old world had it, out of the view (CI, 2026-12-16).
    const levelled = session.levelled;
    if (typeof levelled === 'boolean') {
      if (levelled && this.levelledBefore.get(session) === false) this.forget();
      this.levelledBefore.set(session, levelled);
    }
    const frame = session.cameraFrame();
    let looked = false;
    if (frame) {
      if (session !== this.lastSession) {
        // Another camera, another world.
        this.lastSession = session;
        this.forget();
      }
      this.lastCameraFrame = time;
      if (this.portrait && !this.switching && this.due(time)) looked = this.look(frame);
    } else if (this.view.framing && time - this.lastCameraFrame > STALE_MS) {
      this.view.forget();
    }
    this.frames.callSafely({ time, looked, share: this.view.share });
  }

  /** Whether the model may look again: not while it would take more than its share of the time. */
  private due(time: number): boolean {
    const least = this.every ?? BUSY_SHARE * this.looks.average();
    return time - this.lastLookAt >= least;
  }

  /** Look at a camera frame. */
  private look(frame: ARCameraFrame): boolean {
    const rotation = matrixOf(frame.rotation);
    this.turn = uprightTurn(rotation, this.turn);
    const wide = wantsLandscape(frame, this.turn);
    if (wide && !this.wide && !this.wideComing) this.makeWide();
    const segmenter = wide && this.wide ? this.wide : this.portrait;
    if (!segmenter) return false;
    const framing = chooseFraming(frame, rotation, this.turn, wide && this.wide !== null);
    if (framing.modelWidth !== segmenter.size[0] || framing.modelHeight !== segmenter.size[1]) return false;
    const began = performance.now();
    this.lastLookAt = began;
    // MediaPipe needs its times to grow from one frame to the next.
    const at = Math.max(frame.time, this.lastLook + 1);
    this.lastLook = at;
    let context: CanvasRenderingContext2D;
    try {
      context = this.canvas(framing.modelWidth, framing.modelHeight);
      drawForModel(context, frame.image, framing, () => this.scratchCanvas());
    } catch (err) {
      // It would fail the same way on every frame.
      this.giveUp(err instanceof ARSessionError ? err : new ARSessionError('The camera\'s picture could not be drawn for the sky model.', err));
      return false;
    }
    let result;
    try {
      result = segmenter.segment(context.canvas, at);
    } catch (err) {
      this.modelFailed(segmenter, err);
      return false;
    }
    // (The first look sets the model up as well: counted, it kept the next
    // one waiting for three times as long.)
    this.looks.note(performance.now(), this.warm ? performance.now() - began : null);
    this.warm = true;
    if (result.width !== framing.modelWidth || result.height !== framing.modelHeight) return false;
    this.view.take({ sky: result.sky, classes: result.classes, framing, time: frame.time }, this.smoothing);
    this.map.take(this.view);
    return true;
  }

  /** Make the model laid out for landscape pictures, where it runs now. */
  private makeWide(): void {
    const bytes = this.modelBytes;
    const delegate = this.portrait?.delegate;
    if (!bytes || !delegate) return;
    this.wideComing = true;
    let model: Uint8Array;
    try {
      model = landscapeModel(bytes);
    } catch (err) {
      // The portrait model then looks at the middle of wide pictures, for good.
      console.warn('The sky model could not be laid out for landscape pictures: it looks at their middle instead.', err);
      return;
    }
    this.factory({ files: this.files, model, delegate }).then(
      (segmenter) => {
        if (this.closed) segmenter.close();
        else this.wide = segmenter;
      },
      (err) => console.warn('The sky model laid out for landscape pictures did not start: it looks at their middle instead.', err)
    );
  }

  /** The model failed on a frame: on the graphics chip, chosen here, the processor is tried; otherwise the sky is given up. */
  private modelFailed(segmenter: SkySegmenter, err: unknown): void {
    const delegate: ModelDelegate = segmenter.delegate;
    for (const model of [this.portrait, this.wide]) {
      try {
        model?.close();
      } catch {
        // It failed already.
      }
    }
    this.portrait = null;
    this.wide = null;
    this.wideComing = false;
    this.looks.clear();
    this.warm = false;
    if (delegate === 'gpu' && this.chosen) {
      console.warn('The sky model failed on the graphics chip, so it runs on the processor.', err);
      this.switching = true;
      this.load.make('cpu').then(
        (next) => {
          this.switching = false;
          if (this.closed) next.close();
          else this.portrait = next;
        },
        (failed) => {
          this.switching = false;
          this.giveUp(failed);
        }
      );
      return;
    }
    this.giveUp(new ARSessionError('The sky model stopped working. Reload the page to try again.', err));
  }

  /** Stop looking for the sky, saying why. */
  private giveUp(err: unknown): void {
    for (const model of [this.portrait, this.wide]) {
      try {
        model?.close();
      } catch {
        // It failed already.
      }
    }
    this.portrait = null;
    this.wide = null;
    this.failure = err;
    this.load.settle('failed');
    this.tell(err);
  }

  private tell(err: unknown): void {
    if (this.errors.size) this.errors.callSafely(err);
    else console.error(err);
  }

  /** A canvas of the model's picture's size. */
  private canvas(width: number, height: number): CanvasRenderingContext2D {
    const key = `${width}x${height}`;
    let context = this.canvases.get(key);
    if (!context) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const made = canvas.getContext('2d');
      if (!made) throw new ARSessionError('This browser cannot draw the camera\'s picture for the sky model.');
      context = made;
      this.canvases.set(key, context);
    }
    return context;
  }

  /** A canvas the size of a frame, for one given as `ImageData`. */
  private scratchCanvas(): CanvasRenderingContext2D {
    if (!this.scratch) {
      const made = document.createElement('canvas').getContext('2d');
      if (!made) throw new ARSessionError('This browser cannot draw the camera\'s picture for the sky model.');
      this.scratch = made;
    }
    return this.scratch;
  }
}
