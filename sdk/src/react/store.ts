/**
 * What the React layer keeps outside React: one AR session, made by `<AR>`
 * inside React Three Fiber's `<Canvas>` from the canvas's own renderer, scene
 * and camera, and started from a tap on a button that may be anywhere on the
 * page. Both sides hold the same store (`createAR`), as `@react-three/xr`'s
 * store is held.
 */

import { ARSession, ARSessionError } from 'quar-engine';
import type { ARFrame, ARHit, ARSessionOptions } from 'quar-engine';
import type { Camera, PerspectiveCamera, Scene, WebGLRenderer } from 'three';

/**
 * The session's options. The renderer, the scene and the camera are the
 * canvas's own, and the loop is React Three Fiber's; the stage is the element
 * given to `store.stage` (a ref), else `stage` here, else the element the
 * `<Canvas>` is in.
 */
export type AROptions = Partial<Omit<ARSessionOptions, 'renderer' | 'scene' | 'camera' | 'loop'>>;

/** How the session stands, for React (`useAR`): it changes only when one of these does. */
export interface ARState {
  /** The session, once made (shortly after the canvas is); null until then. */
  session: ARSession | null;
  /** Whether it is being started. */
  starting: boolean;
  /** Whether it runs: started, and not yet ended. */
  running: boolean;
  /** Why the session could not be made, started or kept running; null while all is well. */
  error: unknown;
  /** Whether a `<Reticle>` lands on something in this frame (where it lands: `store.aim`). */
  aiming: boolean;
}

/** What `<AR>` hands the store: the canvas's renderer, scene and camera. */
export interface CanvasParts {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: Camera;
}

/** A callback of every frame the session takes part in (`useARFrame`). */
export type FrameCallback = (frame: ARFrame, session: ARSession) => void;

const NOTHING: ARState = { session: null, starting: false, running: false, error: null, aiming: false };

/**
 * The store of one AR session for React. Make it once, outside a component
 * (or in `useState(() => createAR(options))`), and hand it to `<AR>` inside
 * the `<Canvas>` and to the hooks anywhere.
 */
export class ARStore {
  private state: ARState = NOTHING;
  private readonly listeners = new Set<() => void>();
  private readonly frames = new Set<FrameCallback>();
  private stageElement: HTMLElement | null = null;
  private madeFrom: CanvasParts | null = null;
  /** Bumped at every `attach`: a session made for an earlier one is let go. */
  private generation = 0;
  private letGo: ReturnType<typeof setTimeout> | null = null;
  private unsubscribe: Array<() => void> = [];
  private drew = false;
  private drawTime = 0;
  /** Where a `<Reticle>` landed in this frame, or null. */
  private aimed: ARHit | null = null;

  constructor(readonly options: AROptions = {}) {}

  /**
   * A ref for the stage: put it on the element that holds the `<Canvas>` and
   * the page's buttons (`<div ref={store.stage}>`). On the engine the
   * camera's picture is put in it, behind the canvas; on the browser's own AR
   * it is shown over the AR view, so the buttons in it keep working. Without
   * it, the element the `<Canvas>` is in serves.
   */
  readonly stage = (element: HTMLElement | null): void => {
    this.stageElement = element;
  };

  /** How the session stands now. */
  getState = (): ARState => this.state;

  /** Be told when the state changes (`useSyncExternalStore`). */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The session, once made. */
  get session(): ARSession | null {
    return this.state.session;
  }

  /** Where a `<Reticle>` lands in this frame, or null (read it when a button is pressed). */
  get aim(): ARHit | null {
    return this.aimed;
  }

  /** The canvas's renderer, scene and camera, once `<AR>` is in it; else null. */
  get parts(): CanvasParts | null {
    return this.madeFrom;
  }

  /**
   * The session, once it is made: for code outside React that wires a
   * button or a panel of its own to it. Rejects if it cannot be made.
   */
  ready(): Promise<ARSession> {
    return new Promise((resolve, reject) => {
      const check = (): boolean => {
        const { session, error } = this.state;
        if (session) resolve(session);
        else if (error) reject(error);
        else return false;
        return true;
      };
      if (check()) return;
      const off = this.subscribe(() => {
        if (check()) off();
      });
    });
  }

  /**
   * Start, from a tap (call it in the click's handler itself: the browser
   * grants AR, the camera and the motion sensors only from inside one, and
   * nothing is awaited before the session asks for them). Errors are kept
   * in the state (`error`) as well as thrown.
   */
  start = (): Promise<void> => {
    const session = this.state.session;
    if (!session) {
      const err = new ARSessionError('The AR session is not ready yet: wait until useAR(store).session is there before starting it.');
      this.set({ error: err });
      return Promise.reject(err);
    }
    if (this.state.running || this.state.starting) return Promise.resolve();
    // Asked for at once: nothing before it in this task.
    const started = session.start();
    this.set({ starting: true, error: null });
    return started.then(
      () => {
        if (this.state.session === session) this.set({ starting: false, running: session.running });
      },
      (err: unknown) => {
        // (Let go of meanwhile: another session's state is not touched.)
        if (this.state.session === session) this.set({ starting: false, running: false, error: err });
        throw err;
      },
    );
  };

  /** Stop: the camera and the browser's AR are let go. */
  end = async (): Promise<void> => {
    await this.state.session?.end();
  };

  /** Call `callback` in every frame the session takes part in, before the scene is drawn. */
  onFrame(callback: FrameCallback): () => void {
    this.frames.add(callback);
    return () => this.frames.delete(callback);
  }

  /** For `<Reticle>`: where it landed in this frame. */
  noteAim(hit: ARHit | null): void {
    this.aimed = hit;
    if (this.state.aiming !== Boolean(hit)) this.set({ aiming: Boolean(hit) });
  }

  /**
   * For `<AR>`: the canvas's parts, as they are now. The session is made
   * from them (once: React's Strict Mode mounts, unmounts and mounts again,
   * and the same canvas keeps the same session). Returns what lets it go.
   */
  attach(parts: CanvasParts): () => void {
    if (this.letGo !== null && this.madeFrom && sameParts(this.madeFrom, parts)) {
      clearTimeout(this.letGo);
      this.letGo = null;
      return () => this.detach();
    }
    this.dispose();
    this.madeFrom = parts;
    const generation = ++this.generation;
    const stage = this.stageElement ?? this.options.stage ?? stageOf(parts.renderer);
    if (!stage) {
      this.set({ error: new ARSessionError('There is no stage for the AR view: put store.stage on the element that holds the <Canvas>.') });
      return () => this.detach();
    }
    ARSession.create({
      ...this.options,
      renderer: parts.renderer,
      scene: parts.scene,
      camera: parts.camera as PerspectiveCamera,
      stage,
      loop: 'page',
    }).then(
      (session) => {
        if (generation !== this.generation) return;
        this.unsubscribe = [
          session.onFrame((frame) => {
            for (const callback of this.frames) callback(frame, session);
          }),
          session.onEnd(() => this.set({ running: false, starting: false })),
          session.onError((err) => this.set({ running: false, starting: false, error: err })),
          session.onReset(() => this.noteAim(null)),
        ];
        this.set({ session, error: null });
      },
      (err: unknown) => {
        if (generation === this.generation) this.set({ error: err });
      },
    );
    return () => this.detach();
  }

  /**
   * For `<AR>`: before the scene is drawn, with the browser's frame where its
   * AR runs. Returns whether to draw: always while the session does not run
   * (the canvas is React Three Fiber's as usual), and while it runs only in
   * the frames it takes part in (with a pose to draw from).
   */
  beforeDraw(xrFrame: XRFrame | null): boolean {
    const session = this.state.session;
    this.drew = false;
    // Started by anyone (a button of the page's own that calls
    // session.start()), not only by `store.start`.
    if (session && session.running !== this.state.running && !this.state.starting) this.set({ running: session.running });
    if (!session || !session.running) return true;
    this.drawTime = performance.now();
    this.drew = true;
    return session.beforeDraw(this.drawTime, xrFrame);
  }

  /** For `<AR>`: once the scene has been drawn (photos and recordings are taken from it). */
  afterDraw(): void {
    if (!this.drew) return;
    this.drew = false;
    this.state.session?.afterDraw(this.drawTime);
  }

  private detach(): void {
    // Let go a moment later, unless the same canvas comes back at once
    // (Strict Mode's second mount).
    if (this.letGo !== null) clearTimeout(this.letGo);
    this.letGo = setTimeout(() => {
      this.letGo = null;
      this.dispose();
    }, 0);
  }

  private dispose(): void {
    // Whatever was to be let go of is let go of now: a timer left running
    // would take the next session with it.
    if (this.letGo !== null) clearTimeout(this.letGo);
    this.letGo = null;
    this.generation += 1;
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    const session = this.state.session;
    this.madeFrom = null;
    this.aimed = null;
    if (session) session.end().catch(() => undefined);
    if (this.state !== NOTHING) this.set({ ...NOTHING });
  }

  private set(change: Partial<ARState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}

/** Make the store of an AR session (once: not in a component's body, or in `useState`). */
export function createAR(options: AROptions = {}): ARStore {
  return new ARStore(options);
}

function sameParts(a: CanvasParts, b: CanvasParts): boolean {
  return a.renderer === b.renderer && a.scene === b.scene && a.camera === b.camera;
}

/**
 * The element the `<Canvas>` is in: React Three Fiber puts its canvas in a
 * div of its own, in another, in the element the `<Canvas>` is given.
 */
function stageOf(renderer: WebGLRenderer): HTMLElement | null {
  return renderer.domElement.parentElement?.parentElement?.parentElement ?? null;
}
