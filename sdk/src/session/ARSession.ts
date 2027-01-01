/**
 * One AR session, written once, run by whichever back end the phone has.
 *
 * - **The engine** (this project's Rust core): the camera through
 *   `getUserMedia`, the picture behind the page's canvas, the phone's pose
 *   worked out from the picture and the motion sensors. Runs on an iPhone,
 *   and anywhere else with a camera.
 * - **WebXR** (the browser's own AR, `immersive-ar`): Chrome and Samsung
 *   Internet on an Android phone with Google's ARCore, and headset browsers.
 *   The browser shows the picture and knows where the phone is, in metres.
 *
 * Both describe one world (Y up, the origin where the phone was when the
 * session started, -Z the way it faced then), and the session owns the
 * frame loop and the drawing, because the browser's AR insists on that.
 *
 * @example
 * ```typescript
 * const session = await ARSession.create({ renderer, scene, camera, stage, engine: loadEngine });
 * session.onFrame(() => {
 *   const hit = session.hitTest(); // the middle of the screen
 *   reticle.visible = Boolean(hit);
 *   if (hit) reticle.position.fromArray(hit.position);
 * });
 * button.onclick = () => session.start(); // from a tap
 * ```
 */

import type { Object3D } from 'three';
import type { Backend, BackendHost } from './backend';
import type {
  ARBackendName,
  ARCameraFrame,
  ARCameraPicture,
  ARCapabilities,
  ARFrame,
  ARHit,
  ARKeptThing,
  ARLight,
  ARMesh,
  ARPhotoOptions,
  ARPointer,
  ARPreference,
  ARPressTaker,
  ARRecording,
  ARRecordingOptions,
  ARScaleFrom,
  ARSessionOptions,
  ARSurface,
  ARTrackingState,
  EngineDetails,
  EngineThread,
} from './types';
import type { Vec3 } from './world';
import { SessionCapture } from './capture';
import { ARSessionError } from './errors';
import { selectGate } from './gate';
import { KEPT_KEY_PREFIX, Keeper } from './keep';
import { lineOfSight, seenAt, type ARSightLine } from './sight';
import { EngineBackend } from './engine/EngineBackend';
import { heightOf } from './engine/height';
import { VRBackend, vrInsteadOfAR, vrSupported } from './vr/VRBackend';
import { WebXRBackend, webxrSupported } from './webxr/WebXRBackend';
import { PreviewBackend } from './preview/PreviewBackend';

type Listener<T extends unknown[]> = (...args: T) => void;

/** How long a headset is given to report its room before it is taken to have none set up (`roomEmpty`). */
export const ROOM_EMPTY_AFTER_MS = 4000;

/** A set of callbacks; `add` returns the function that removes one again. */
class Callbacks<T extends unknown[]> {
  private readonly list = new Set<Listener<T>>();

  add(callback: Listener<T>): () => void {
    this.list.add(callback);
    return () => {
      this.list.delete(callback);
    };
  }

  call(...args: T): void {
    for (const callback of [...this.list]) callback(...args);
  }

  get size(): number {
    return this.list.size;
  }
}

/** The back end to prefer, from a page's address: `?tracking=engine`, `?tracking=webxr`, `?tracking=preview` or `?tracking=vr`. */
export function preferenceFromAddress(search = typeof location !== 'undefined' ? location.search : ''): ARPreference {
  const asked = new URLSearchParams(search).get('tracking');
  return asked === 'engine' || asked === 'webxr' || asked === 'preview' || asked === 'vr' ? asked : 'auto';
}

/** Where the engine's tracker is to run, from a page's address: `?thread=page` or `?thread=worker`. */
export function threadFromAddress(search = typeof location !== 'undefined' ? location.search : ''): EngineThread {
  const asked = new URLSearchParams(search).get('thread');
  return asked === 'page' || asked === 'worker' ? asked : 'auto';
}

export class ARSession {
  private backendInUse: Backend;
  private readonly host: BackendHost;
  private readonly frames = new Callbacks<[ARFrame]>();
  private readonly ends = new Callbacks<[]>();
  private readonly resets = new Callbacks<[]>();
  private readonly rescales = new Callbacks<[number]>();
  private readonly selects = new Callbacks<[]>();
  private readonly errors = new Callbacks<[unknown]>();
  /** What is drawn in the view and takes presses (`takePresses`), the latest first. */
  private takers: ARPressTaker[] = [];
  /** Presses taken, by the pointer's number, and what took each. */
  private readonly pressing = new Map<number, ARPressTaker>();
  /** Where the pointer last aimed in the room, kept while it is on a panel. */
  private aimBeforePanel: ARHit | null = null;
  private isRunning = false;
  private starting = false;
  /** The start under way, for whoever asks to end it, or asks for another. */
  private startUnderWay: Promise<void> | null = null;
  /** Why the start under way is not to go on: ended by the page or the person, or failed, before it was done. */
  private stopped: { err: unknown } | null = null;
  /** Counts the starts: what one end still has to do is not done to the start after it. */
  private run = 0;
  private lastTime: number | null = null;
  /** Whether the frame being drawn is one the session took part in (`beforeDraw` said so). */
  private drawing = false;
  private readonly capture = new SessionCapture();
  /** How high the phone was held above the floor at the start, in metres, where the page has said (`phoneHeight`). */
  private height: number | null;
  /** When the session last started (`performance.now()`). */
  private startedAt = -Infinity;
  private readonly keeper = new Keeper(
    () => this.backendInUse,
    () => KEPT_KEY_PREFIX + (this.options.keepAs ?? (typeof location !== 'undefined' ? location.pathname : ''))
  );

  /**
   * Whether this browser has AR of its own (`immersive-ar`). Ask before the
   * tap, to say on the start button what will run.
   */
  static supportsWebXR(): Promise<boolean> {
    return webxrSupported();
  }

  /**
   * Whether this browser has a VR view (`immersive-vr`), where the made-up
   * room can be shown all round (`prefer: 'vr'`).
   */
  static supportsVR(): Promise<boolean> {
    return vrSupported();
  }

  /**
   * A session on the back end the phone offers (`prefer`, 'auto' unless
   * given: WebXR where the browser has AR of its own; the made-up room in
   * VR where a WebKit browser has VR and no AR, as Apple Vision Pro's
   * Safari has; the engine elsewhere). Nothing starts until `start()`.
   */
  static async create(options: ARSessionOptions): Promise<ARSession> {
    const prefer = options.prefer ?? 'auto';
    if (prefer === 'preview') return new ARSession(options, 'preview');
    if (prefer === 'vr') {
      if (await vrSupported()) return new ARSession(options, 'vr');
      console.warn('[QUAR] VR was asked for, but this browser has no VR view: the made-up room runs on the page instead.');
      return new ARSession(options, 'preview');
    }
    let backend: ARBackendName = 'engine';
    if (prefer !== 'engine' && (await webxrSupported())) backend = 'webxr';
    // (Not for a page that cannot do without the camera's picture: a VR view has none.)
    else if (prefer === 'auto' && options.cameraPicture !== 'needed' && (await vrInsteadOfAR())) backend = 'vr';
    if (prefer === 'webxr' && backend !== 'webxr') {
      console.warn('[QUAR] WebXR was asked for, but this browser has no AR of its own: the engine runs instead.');
    }
    return new ARSession(options, backend);
  }

  private constructor(private readonly options: ARSessionOptions, backend: ARBackendName) {
    this.height = heightOf(options.phoneHeight);
    this.host = {
      reset: () => {
        this.aimBeforePanel = null;
        this.resets.call();
      },
      rescaled: (factor) => this.rescales.call(factor),
      ended: () => {
        if (this.starting) this.stopStarting(new ARSessionError('The AR view was closed before it had started.'));
        else this.stopLoop(true);
      },
      // Not the end of a drag or a pinch (`Gestures`), which the browser's
      // AR also makes a select of.
      select: () => selectGate(this).offer(performance.now(), () => this.selects.call()),
      pressStart: (ray) => this.pressStart(ray),
      pressEnd: (id, ray, completed) => {
        const taker = this.pressing.get(id);
        this.pressing.delete(id);
        taker?.pressEnd(id, ray, completed);
      },
      error: (err) => this.fail(err),
    };
    this.backendInUse = this.makeBackend(backend);
  }

  private makeBackend(name: ARBackendName): Backend {
    let made: Backend;
    if (name === 'preview') made = new PreviewBackend(this.options, this.host);
    else if (name === 'vr') made = new VRBackend(this.options, this.host);
    else made = name === 'webxr' ? new WebXRBackend(this.options, this.host) : new EngineBackend(this.options, this.host);
    // The height as it stands now, where the page has changed it since.
    made.setPhoneHeight(this.height);
    return made;
  }

  /** Which back end runs the session: 'engine', 'webxr', 'preview' or 'vr'. */
  get backend(): ARBackendName {
    return this.backendInUse.name;
  }

  /** The renderer the session draws with (`renderer` in the options). */
  get renderer(): ARSessionOptions['renderer'] {
    return this.options.renderer;
  }

  /** The element the AR view fills (`stage` in the options). */
  get stage(): HTMLElement {
    return this.options.stage;
  }

  /**
   * 'metres' (WebXR; the engine once it has measured distances with the
   * accelerometer, see `onRescale`), or 'assumed' (the engine until then:
   * the tracker's own units, roughly metres).
   */
  get units(): 'metres' | 'assumed' {
    return this.backendInUse.units;
  }

  /**
   * What the world's size goes by. 'metres': it is in metres (the browser's
   * AR, the desktop preview, the engine once it has measured distances).
   * 'height': on the engine, until then, the floor it found and how high the
   * page says the phone was held (`phoneHeight`): roughly metres, as right
   * as that height. 'scene': the engine's own units, in which the typical
   * point of the scene is 1.5 away.
   */
  get scaleFrom(): ARScaleFrom {
    return this.backendInUse.scaleFrom;
  }

  /**
   * How high the phone was held above the floor when the session started,
   * in metres, as the page has said (see `ARSessionOptions.phoneHeight`);
   * null where it has not. Set it while the session runs (when the person
   * says how tall they are, say): on the engine, until distances are
   * measured, the world is then made larger or smaller to match, with the
   * next frame in which a floor is found (`onRescale`). Anything but a
   * positive number leaves the height aside from then on, and the world as
   * it is.
   */
  get phoneHeight(): number | null {
    return this.height;
  }

  set phoneHeight(metres: number | null) {
    this.height = heightOf(metres);
    this.backendInUse.setPhoneHeight(this.height);
  }

  /** What the back end can do. Known for certain once the session has started. */
  get can(): ARCapabilities {
    return this.backendInUse.can;
  }

  get running(): boolean {
    return this.isRunning;
  }

  /** How tracking stands. */
  get tracking(): ARTrackingState {
    return this.isRunning ? this.backendInUse.tracking : 'starting';
  }

  /**
   * Whether the world's up is gravity's: always on WebXR; on the engine once
   * the orientation sensor has been heard from. Until then the world is
   * aligned with the screen as it was at the start.
   */
  get levelled(): boolean {
    return this.backendInUse.levelled;
  }

  /**
   * Start, from a tap: the browser grants AR, the camera and (on an iPhone)
   * the motion sensors only from inside one. On 'auto', if the browser's
   * AR does not start (refused, or not there after all), the engine runs
   * instead: read `backend` afterwards.
   *
   * Resolves once the session runs. Rejects where it does not: refused,
   * failed, or ended meanwhile (`end()`, or the person closing the AR view
   * as it opened); the camera is then let go.
   */
  start(): Promise<void> {
    if (this.isRunning) return Promise.resolve();
    if (this.startUnderWay) return this.startUnderWay;
    // Asked for at once: nothing is awaited before the browser is.
    const under = this.startNow().finally(() => {
      this.startUnderWay = null;
    });
    this.startUnderWay = under;
    return under;
  }

  private async startNow(): Promise<void> {
    this.starting = true;
    this.stopped = null;
    this.run += 1;
    this.lastTime = null;
    const { renderer } = this.options;
    // The loop is set before the browser's AR begins: Three.js then runs it
    // from the browser's own frames. (A page that runs the loop itself has
    // set its own already, and Three.js runs that from them.)
    if (!this.pageLoop) renderer.setAnimationLoop((time: number, frame?: XRFrame) => this.loop(time, frame ?? null));
    try {
      try {
        await this.backendInUse.start();
      } catch (err) {
        const fallback = this.stopped ? null : this.fallbackFrom(this.backendInUse.name);
        if (!fallback) throw err;
        console.warn(
          fallback === 'engine'
            ? '[QUAR] The browser\'s AR did not start; the engine runs instead.'
            : '[QUAR] The browser\'s VR view did not start; the made-up room runs on the page instead.',
          err
        );
        this.backendInUse = this.makeBackend(fallback);
        await this.backendInUse.start();
      }
      const stopped = this.stopped as { err: unknown } | null;
      if (stopped) throw stopped.err;
      this.isRunning = true;
      this.startedAt = performance.now();
    } catch (err) {
      const stopped = this.stopped as { err: unknown } | null;
      // What had started is let go, the camera above all.
      await this.backendInUse.end().catch(() => undefined);
      this.capture.ended();
      if (!this.pageLoop) renderer.setAnimationLoop(null);
      throw stopped ? stopped.err : err;
    } finally {
      this.starting = false;
    }
  }

  /**
   * What runs where `name` did not start: on 'auto', the engine after the
   * browser's AR, the made-up room on the page after its VR view (a page
   * that asked for VR gets the room too); null where nothing does.
   */
  private fallbackFrom(name: ARBackendName): ARBackendName | null {
    const prefer = this.options.prefer ?? 'auto';
    if (name === 'webxr' && prefer === 'auto') return 'engine';
    // (Not for a page that needs the camera's picture: the room on the page has none either.)
    if (name === 'vr' && (prefer === 'auto' || prefer === 'vr') && this.options.cameraPicture !== 'needed') return 'preview';
    return null;
  }

  /** Whether the page runs the frame loop (`loop: 'page'`). */
  private get pageLoop(): boolean {
    return this.options.loop === 'page';
  }

  /** The start under way is not to go on: it is undone as soon as its back end has answered, and `start()` rejects with `err`. */
  private stopStarting(err: unknown): void {
    this.stopped ??= { err };
    this.drawing = false;
  }

  /**
   * Stop: the camera and the browser's AR are let go. `onEnd` callbacks are
   * called. While the session is still starting (the browser may be asking
   * for the camera), it is ended as soon as that has been answered, and
   * `start()` rejects.
   */
  async end(): Promise<void> {
    if (this.starting) {
      this.stopStarting(new ARSessionError('The session was ended before it had started.'));
      await this.startUnderWay?.catch(() => undefined);
      return;
    }
    if (!this.isRunning) return;
    const { run } = this;
    await this.backendInUse.end();
    // (A page may have started it again as it heard of the end.)
    if (this.run === run) this.stopLoop(true);
  }

  private stopLoop(tell: boolean): void {
    const wasRunning = this.isRunning;
    this.isRunning = false;
    this.drawing = false;
    this.aimBeforePanel = null;
    if (!this.pageLoop) this.options.renderer.setAnimationLoop(null);
    this.capture.ended();
    this.keeper.ended();
    if (tell && wasRunning) this.ends.call();
  }

  private fail(err: unknown): void {
    if (this.starting) {
      this.stopStarting(err);
      return;
    }
    this.backendInUse.end().catch(() => undefined);
    this.stopLoop(false);
    if (this.errors.size) this.errors.call(err);
    else console.error(err);
  }

  private loop(time: number, xrFrame: XRFrame | null): void {
    if (this.frameBegins(time, xrFrame)) {
      try {
        this.options.renderer.render(this.options.scene, this.options.camera);
      } catch (err) {
        this.drawing = false;
        this.fail(err);
      }
    }
    this.frameEnds(time);
  }

  /**
   * For a page that runs the frame loop itself (`loop: 'page'`, as A-Frame
   * does): call this every frame before the scene is drawn, with the
   * browser's frame where the browser's AR runs (Three.js hands it to the
   * animation loop; A-Frame keeps it as the scene's `frame`). The camera and
   * what is held are put where they are, and the `onFrame` callbacks are
   * called. Returns whether the session took part in this frame: false
   * before it has started, and until there is a pose to draw from.
   */
  beforeDraw(time: number, xrFrame: XRFrame | null = null): boolean {
    this.mustRunOnPage('beforeDraw');
    return this.frameBegins(time, xrFrame);
  }

  /**
   * For a page that runs the frame loop itself: call this every frame once
   * the scene has been drawn, while the drawing can still be read (A-Frame's
   * `tock`). Photos and recordings are taken from it.
   */
  afterDraw(time: number): void {
    this.mustRunOnPage('afterDraw');
    this.frameEnds(time);
  }

  private mustRunOnPage(what: string): void {
    if (!this.pageLoop) {
      throw new ARSessionError(`${what}() is for a page that runs the frame loop itself (loop: 'page'); this session runs its own.`);
    }
  }

  private frameBegins(time: number, xrFrame: XRFrame | null): boolean {
    this.drawing = false;
    if (this.stopped || (!this.isRunning && !this.starting)) return false;
    const backend = this.backendInUse;
    try {
      const tracked = backend.update(time, xrFrame);
      if (!backend.ready) return false;
      const delta = this.lastTime === null ? 0 : Math.max(0, (time - this.lastTime) / 1000);
      this.lastTime = time;
      this.frames.call({ time, delta, tracked });
      // A callback may have ended the session.
      this.drawing = this.isRunning || this.starting;
      return this.drawing;
    } catch (err) {
      this.fail(err);
      return false;
    }
  }

  private frameEnds(time: number): void {
    const backend = this.backendInUse;
    try {
      // Photos and recordings, while the drawing (and on WebXR the camera's
      // picture) of this frame can still be read.
      if (this.drawing && this.capture.wanted) this.capture.drawn((canvas, longest) => backend.compose(canvas, longest), time);
    } catch (err) {
      this.fail(err);
    } finally {
      this.drawing = false;
      backend.afterFrame();
    }
  }

  /** Call `callback` once per frame drawn, before it is drawn. Returns a function that stops the calls. */
  onFrame(callback: (frame: ARFrame) => void): () => void {
    return this.frames.add(callback);
  }

  /** Call `callback` when the session ends (by `end()`, or the person leaving the browser's AR view). */
  onEnd(callback: () => void): () => void {
    return this.ends.add(callback);
  }

  /**
   * Call `callback` when the world starts afresh (engine: the camera's
   * pictures come in another shape, and not only turned with the phone).
   * What was placed means nothing in the new world, and nothing is held any
   * more.
   */
  onReset(callback: () => void): () => void {
    return this.resets.add(callback);
  }

  /**
   * Call `callback(factor)` when the world is made larger or smaller about
   * its origin: on the engine, when it has measured distances with the
   * accelerometer and puts its world in metres (`units` then reads
   * 'metres'), and again whenever it measures the part of its map the
   * camera is on and finds it has come away from metres (only that part is
   * made larger or smaller then, with the camera: a part of the map seen
   * apart from it, after the picture was lost, keeps its own; and where the
   * camera came onto that part from another without a break, it is made
   * larger about the place where it did, not about the origin, so that the
   * two stay joined). Before that, where the page said how high the phone
   * is held (`phoneHeight`), when the engine has found the floor (the world
   * sized so that it lies that far below where the phone started), when it
   * finds another, and when the page changes the height. The camera,
   * the surfaces and the hit tests are in the new units from that frame on,
   * and what is held is carried along and made `factor` times larger with
   * it, so it keeps its place and size against the scene. Anything else
   * the page keeps in the world's units (a distance, a path, an object not
   * held) should be multiplied by `factor` too. A length is then right; a
   * place on a part made larger about where it joins another (the callback
   * is not told where) is off by `factor - 1` times the distance from the
   * origin to where they join, so hold what has a place. Called before
   * that frame's `onFrame` callbacks.
   */
  onRescale(callback: (factor: number) => void): () => void {
    return this.rescales.add(callback);
  }

  /**
   * Call `callback` for a tap on the AR view where the page has no control
   * (WebXR; a click in the desktop preview). Where the browser does not show
   * the page over its AR view (`can.overlay` false), this is the only way a
   * person can act. A press that `Gestures` made a drag or a pinch of is no
   * tap, though the browser's AR makes a select of it too.
   */
  onSelect(callback: () => void): () => void {
    return this.selects.add(callback);
  }

  /** Call `callback` with what went wrong when an error stops the session. */
  onError(callback: (err: unknown) => void): () => void {
    return this.errors.add(callback);
  }

  /**
   * What a line of sight lands on, or null.
   *
   * With no arguments, the line the person aims with: the middle of the
   * screen on a phone; on a headset, in the browser's AR, the ray of the
   * controller or hand that last acted (the trigger pulled, the fingers
   * pinched), or the middle of the view where there is none (`pointer`).
   *
   * With `x` and `y`, the line through that point of the stage, each from 0
   * to 1 across and down (the other 0.5 where one is left out). On WebXR a
   * point other than the middle is answered from the next frame on, and
   * the browser is asked about eight such points at most at a time (one
   * more every fourth frame; one not asked about for half a second is let
   * go): a point that moves with a finger is answered only where it rests.
   */
  hitTest(x?: number, y?: number): ARHit | null {
    if (!this.isRunning) return null;
    if (x === undefined && y === undefined) {
      const hit = this.backendInUse.aim();
      // While the pointer is on a panel in the view, the aim stays where it
      // last was in the room: the ring stays put, and the panel's Place
      // places there.
      const ray = this.takers.length > 0 ? this.backendInUse.pointer() : null;
      const met = ray ? this.metAlong(ray) : null;
      if (ray && met !== null && (!hit || met < hit.distance)) return this.aimBeforePanel;
      this.aimBeforePanel = hit;
      return hit;
    }
    return this.backendInUse.hitTest(x ?? 0.5, y ?? 0.5);
  }

  /**
   * Every controller and hand that points (a headset's, in the browser's
   * AR), and every look-and-pinch going on: each with its number
   * (`ARPointer.id`). Empty on a phone, on the engine and in the preview.
   */
  pointers(): ARPointer[] {
    return this.isRunning ? this.backendInUse.pointers() : [];
  }

  /**
   * Let something drawn in the view (a panel of the page's controls,
   * `XRPanel`; a thing that `Gestures` drags) take presses: a trigger pulled
   * or a hand pinched along a ray is offered first to what the ray meets
   * nearest, then to the rest (the latest given first), and a press one
   * takes never reaches `onSelect`. Gives a function that stops it.
   */
  takePresses(taker: ARPressTaker): () => void {
    this.takers = [taker, ...this.takers.filter((one) => one !== taker)];
    return () => {
      this.takers = this.takers.filter((one) => one !== taker);
      for (const [id, one] of this.pressing) {
        if (one !== taker) continue;
        this.pressing.delete(id);
        taker.pressEnd(id, null, false);
      }
    };
  }

  /** How far along `ray` the nearest thing that takes presses is met, or null (`ARPressTaker.meets`). */
  metAlong(ray: ARPointer): number | null {
    let nearest: number | null = null;
    for (const taker of this.takers) {
      const along = taker.meets?.(ray) ?? null;
      if (along !== null && (nearest === null || along < nearest)) nearest = along;
    }
    return nearest;
  }

  /**
   * A press is offered first to what its ray meets nearest (a panel in front
   * of a thing placed, and not the thing behind it), then to the rest, the
   * latest given first.
   */
  private pressStart(ray: ARPointer): boolean {
    const offered = this.takers
      .map((taker, order) => ({ taker, order, at: taker.meets?.(ray) ?? null }))
      .sort((a, b) => {
        if (a.at !== null && b.at !== null) return a.at - b.at || a.order - b.order;
        if (a.at !== null) return -1;
        if (b.at !== null) return 1;
        return a.order - b.order;
      });
    for (const { taker } of offered) {
      if (!taker.pressStart(ray)) continue;
      this.pressing.set(ray.id, taker);
      return true;
    }
    return false;
  }

  /**
   * The line of sight through a point of the stage, each from 0 to 1 across
   * and down, in the session's world: from the camera, the way one long.
   * Null before the session runs. Unlike `hitTest`, answered at once on
   * every back end, from where the camera is drawn from in this frame.
   */
  lineOfSight(x: number, y: number): ARSightLine | null {
    return this.isRunning ? lineOfSight(this.options.camera, x, y) : null;
  }

  /**
   * Where a point of the session's world is seen on the stage, each from 0
   * to 1 across and down (beyond that where it is outside the view); null
   * where it is behind the camera, or before the session runs.
   */
  seenAt(position: ArrayLike<number>): [number, number] | null {
    return this.isRunning ? seenAt(this.options.camera, position) : null;
  }

  /**
   * Where the controller or hand the person aims with points, in the
   * session's world: on a headset, in the browser's AR. Null on a phone, and
   * on a headset with neither. Draw it as a ray to where `hitTest()` lands:
   * a headset's browser draws nothing of the kind for the page.
   */
  pointer(): ARPointer | null {
    return this.isRunning ? this.backendInUse.pointer() : null;
  }

  /** The floors, table tops and walls found so far. */
  get surfaces(): ARSurface[] {
    return this.isRunning ? this.backendInUse.surfaces() : [];
  }

  /**
   * Solid things in the room, as the browser's AR knows them
   * (`can.meshes`): on a Meta Quest, each piece of furniture of its room
   * setup as a box with a label, and the room's own mesh. Empty elsewhere.
   * Draw them into the depth only (`RoomOccluder`) and real things hide what
   * stands behind them.
   */
  meshes(): ARMesh[] {
    return this.isRunning ? (this.backendInUse.meshes?.() ?? []) : [];
  }

  /**
   * Whether a headset's room seems not to be set up: the session has run
   * for `ROOM_EMPTY_AFTER_MS` on a headset that reports surfaces or meshes,
   * and it has reported none.
   */
  get roomEmpty(): boolean {
    if (!this.isRunning || !this.can.worldSpace || !(this.can.surfaces || this.can.meshes)) return false;
    if (performance.now() - this.startedAt < ROOM_EMPTY_AFTER_MS) return false;
    return this.surfaces.length === 0 && this.meshes().length === 0;
  }

  /**
   * Ask the browser to set the room up (`can.roomSetup`): a Meta Quest's
   * own room setup, from inside the AR view. Its browser allows this once a
   * session; call it from a press. Whether it was asked.
   */
  setUpRoom(): Promise<boolean> {
    return this.isRunning && this.backendInUse.setUpRoom ? this.backendInUse.setUpRoom() : Promise.resolve(false);
  }

  /**
   * Keep `object`, which must be held, for the person's next visit under
   * `name` (`can.keep`: on a Meta Quest, on its persistent anchors), with
   * `data` (anything JSON can write: its words, its colour, its size). Held
   * again later (moved by the fingers or a controller, placed again), it is
   * kept where it then stands. A Quest keeps eight for a site at most.
   * Resolves to whether it was kept.
   */
  keep(object: Object3D, name: string, data: unknown = null): Promise<boolean> {
    return this.isRunning && this.can.keep ? this.keeper.keep(object, name, data) : Promise.resolve(false);
  }

  /** What is kept for this page, from earlier visits or this one: each thing's name and data. */
  keptThings(): ARKeptThing[] {
    return this.keeper.things();
  }

  /**
   * Stand `object` where the thing kept as `name` stood, held on its
   * anchor: it is put there once the browser finds the anchor in the room
   * (`located`). Resolves to false where the browser no longer keeps it (in
   * another room, or its data cleared).
   */
  bringBack(object: Object3D, name: string): Promise<boolean> {
    return this.isRunning && this.can.keep ? this.keeper.bringBack(object, name) : Promise.resolve(false);
  }

  /** Change what is kept with the thing kept as `name`, without moving it. */
  setKeptData(name: string, data: unknown): boolean {
    return this.keeper.setData(name, data);
  }

  /** Forget the thing kept as `name`, its anchor with it. */
  forget(name: string): Promise<void> {
    return this.keeper.forget(name);
  }

  /** The surface taken for the floor, if one has been found. */
  get floor(): ARSurface | null {
    return this.surfaces.find((surface) => surface.floor) ?? null;
  }

  /** Up, in the session's world: [0, 1, 0] once levelled, as near as the sensor says. */
  get up(): Vec3 {
    return this.backendInUse.up();
  }

  /**
   * How far `position` lies above the floor, along up, in the session's
   * units (metres where `units` is 'metres'): about 0 on the floor, 0.7 or
   * so on a table top. Null until a floor has been found. Until the real
   * floor is in view, the engine may take a table top for it.
   */
  aboveFloor(position: ArrayLike<number>): number | null {
    const floor = this.floor;
    if (!floor) return null;
    const up = this.up;
    const c = floor.centre;
    return (position[0] - c[0]) * up[0] + (position[1] - c[1]) * up[1] + (position[2] - c[2]) * up[2];
  }

  /**
   * Keep `object` where it is now, against the world as the back end puts
   * it right (on the engine's anchors, or the browser's). Its position and
   * turn are taken for its place in the world, so it has to be in the scene
   * itself (or in a group that is at the origin, unturned). Returns whether
   * it is held.
   */
  hold(object: Object3D): boolean {
    const held = this.isRunning ? this.backendInUse.hold(object) : false;
    // Something kept for next time, held again where it now stands.
    if (held) this.keeper.heldAgain(object);
    return held;
  }

  /** Stop keeping `object` in place; it stays where it is. */
  release(object: Object3D): void {
    this.backendInUse.release(object);
  }

  /** Stop keeping anything in place. */
  releaseAll(): void {
    this.backendInUse.releaseAll();
  }

  holds(object: Object3D): boolean {
    return this.backendInUse.holds(object);
  }

  /** Everything held in place. */
  get held(): Object3D[] {
    return this.isRunning ? this.backendInUse.heldObjects() : [];
  }

  /**
   * Whether the back end knows where `object` is against what the camera
   * sees now. On the engine it does not while it stands on a part of its map
   * that it has not tied to the part the object was placed on (after a fast
   * swing that smeared the picture): the object is drawn at a best guess and
   * put right when its surroundings are seen again.
   */
  located(object: Object3D): boolean {
    return this.backendInUse.located(object);
  }

  /** The light in the room, where the back end estimates it (WebXR, where the browser does); else null. */
  get light(): ARLight | null {
    return this.isRunning ? this.backendInUse.light() : null;
  }

  /**
   * How fast the phone has turned over the last fifth of a second, in
   * degrees a second; null where that is not known. On the engine by the
   * gyroscope's readings (else the turn between poses); on WebXR by the
   * turn between the browser's poses; never in the desktop preview. From
   * 3 degrees for each frame the engine's tracker keeps up with a second
   * (`trackingRate`, `tooFastFor`), and on the browser's AR from 90 degrees
   * a second (`TOO_FAST_DEG_PER_S`), the picture moves further than it can
   * be followed, or is smeared too much, and `Coaching` asks the person to
   * slow down.
   */
  get turnRate(): number | null {
    return this.isRunning ? this.backendInUse.turnRate(performance.now()) : null;
  }

  /**
   * On the engine, how many frames a second its tracker keeps up with
   * lately: the frames it has tracked, counted over about a second and a
   * half (`FrameRate`), so that it does not jump from one frame to the next.
   * The fewer, the further the picture moves between two of them, and the
   * slower the phone must turn (`tooFastFor`). Null on the browser's AR and
   * in the desktop preview, and until frames covering a second have been
   * tracked. `details.fps` is the same count over the last half second.
   */
  get trackingRate(): number | null {
    return this.isRunning ? this.backendInUse.trackingRate() : null;
  }

  /** What the engine reports about itself, for a readout; null on WebXR. */
  get details(): EngineDetails | null {
    return this.isRunning ? this.backendInUse.details() : null;
  }

  /**
   * The camera's picture of the frame being drawn, with where the camera was
   * and its focal length and middle in the picture's pixels: what QR codes
   * and pictures are looked for in. Call it from `onFrame`. Null where the
   * page did not ask for pictures (`cameraPicture` in the options), the
   * browser's AR does not hand them over (`can.cameraPicture`), or no new
   * one came with this frame (the engine: one with each camera frame it
   * tracks). On WebXR every frame has one, and reading it costs a few
   * milliseconds: ask for one only as often as it is needed.
   */
  cameraPicture(): ARCameraPicture | null {
    return this.isRunning ? this.backendInUse.cameraPicture() : null;
  }

  /**
   * The camera's new frame, for a module that looks at it (the hands
   * module), with its lens and where the camera was: call it from `onFrame`.
   * On the engine it is the video as it is now, which is what is drawn
   * behind the scene in this frame, once a camera frame has come since the
   * last frame drawn. On the browser's AR it is the camera's picture, read
   * out (where the page asked for pictures and the browser hands them over)
   * once it is known which way up it comes. In the desktop preview, and in
   * the other frames, null.
   */
  cameraFrame(): ARCameraFrame | null {
    return this.isRunning ? this.backendInUse.cameraFrame() : null;
  }

  /**
   * A photo of the AR view: the camera's picture with the scene drawn over
   * it, as the person sees them (the page's own elements left out), taken
   * from the next frame drawn. JPEG unless asked otherwise. Refused where
   * there is none to take (`can.photo`): on WebXR the browser keeps its
   * camera picture to itself unless the page asked for camera access
   * (`capture: true`) and was given it.
   */
  photo(options: ARPhotoOptions = {}): Promise<Blob> {
    if (!this.isRunning) return Promise.reject(new ARSessionError('The AR view has not started: there is nothing to take a photo of.'));
    if (!this.can.photo) return Promise.reject(new ARSessionError(this.noCapture()));
    return this.capture.photo(options);
  }

  /**
   * Start recording the AR view as a video (as `photo`, frame by frame),
   * until `stop()` on what is returned, or the end of the session. One
   * recording at a time. Throws where none can be made (`can.video`).
   */
  record(options: ARRecordingOptions = {}): ARRecording {
    if (!this.isRunning) throw new ARSessionError('The AR view has not started: there is nothing to record.');
    if (!this.can.video) throw new ARSessionError(this.can.photo ? 'This browser cannot record video.' : this.noCapture());
    return this.capture.record(options);
  }

  /** The recording being made, or null. */
  get recording(): ARRecording | null {
    return this.capture.recording;
  }

  private noCapture(): string {
    if (this.backend === 'vr') return 'In VR the view is a made-up room: there is no picture of the real one to take.';
    return this.backend === 'webxr'
      ? this.options.cameraPicture || this.options.capture
        ? 'The browser\'s AR does not hand its camera picture to this page, so a photo would show the scene alone.'
        : 'A photo here needs the browser\'s camera picture, which this page does not ask for (capture).'
      : 'No photo can be taken here.';
  }
}
