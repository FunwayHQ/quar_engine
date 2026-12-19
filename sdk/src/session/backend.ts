/**
 * What the session asks of a back end, and what a back end tells the
 * session. Internal: apps use `ARSession`.
 */

import type { Object3D } from 'three';
import type {
  ARBackendName,
  ARCameraFrame,
  ARCameraPicture,
  ARCapabilities,
  ARHit,
  ARLight,
  ARPointer,
  ARScaleFrom,
  ARSurface,
  ARTrackingState,
  EngineDetails,
} from './types';
import type { Vec3 } from './world';

/** What a back end tells the session. */
export interface BackendHost {
  /** The world has started afresh: what was placed means nothing in it now. */
  reset(): void;
  /** The world has been made `factor` times larger about its origin (the engine put it in metres). */
  rescaled(factor: number): void;
  /** The session has ended by itself (the person left the browser's AR view). */
  ended(): void;
  /** A tap on the AR view where the page has no control (WebXR's "select"). */
  select(): void;
  /**
   * A press begins along a pointer's ray (WebXR's "selectstart"): true where
   * something drawn in the view takes it (`ARSession.takePresses`), and its
   * select is then not the page's.
   */
  pressStart(ray: ARPointer): boolean;
  /** A press that was taken has ended (WebXR's "selectend"). */
  pressEnd(id: number, ray: ARPointer | null, completed: boolean): void;
  /** Something went wrong that stops the session. */
  error(err: unknown): void;
}

export interface Backend {
  readonly name: ARBackendName;
  /** 'metres', or 'assumed' (the engine, until it has measured distances). */
  readonly units: 'metres' | 'assumed';
  /** What the world's size goes by (see `ARSession.scaleFrom`). */
  readonly scaleFrom: ARScaleFrom;
  /**
   * How high the phone was held above the floor when the session started,
   * in metres, to size the world by until distances are measured (the
   * engine; see `ARSessionOptions.phoneHeight`); null: not told.
   */
  setPhoneHeight(metres: number | null): void;
  /** What it can do; known for certain only once started. */
  readonly can: ARCapabilities;
  readonly tracking: ARTrackingState;
  /** Whether the world's up is known from gravity (always on WebXR; on the engine once the orientation sensor has spoken). */
  readonly levelled: boolean;
  /** Whether a frame can be drawn: started, and with a pose to draw it from. */
  readonly ready: boolean;

  start(): Promise<void>;
  /** Stop, and let go of the camera and everything else held. */
  end(): Promise<void>;
  /**
   * Called once per frame drawn, before the page's callbacks. On WebXR
   * `xrFrame` is the browser's frame. Returns whether the pose is new
   * since the last call.
   */
  update(time: number, xrFrame: XRFrame | null): boolean;
  /** Called once the frame has been drawn. */
  afterFrame(): void;

  hitTest(x: number, y: number): ARHit | null;
  /**
   * What the line of sight the person aims with lands on: the middle of the
   * screen on a phone; on a headset the ray of the controller or hand that
   * last acted (`pointer`), the middle of the view where there is none.
   */
  aim(): ARHit | null;
  /** The controller or hand the person aims with, or null (a phone; a headset without one). */
  pointer(): ARPointer | null;
  /** Every controller and hand that points, and every look-and-pinch going on, this frame. */
  pointers(): ARPointer[];
  surfaces(): ARSurface[];
  up(): Vec3;
  hold(object: Object3D): boolean;
  release(object: Object3D): void;
  releaseAll(): void;
  holds(object: Object3D): boolean;
  /** Everything held. */
  heldObjects(): Object3D[];
  located(object: Object3D): boolean;
  light(): ARLight | null;
  details(): EngineDetails | null;
  /**
   * How fast the phone has turned over the last fifth of a second, in
   * degrees a second, or null where that is not known (`TurnMeter.held`).
   */
  turnRate(now: number): number | null;
  /**
   * How many frames a second the tracker keeps up with lately
   * (`FrameRate`), where that limits how fast the phone may turn (the
   * engine); null elsewhere, and until it is known.
   */
  trackingRate(): number | null;
  /**
   * The camera's picture of the frame being drawn, or null where there is
   * none to hand over (not asked for, not granted, or no new picture).
   */
  cameraPicture(): ARCameraPicture | null;
  /**
   * The camera's new frame, for a module that looks at it, in the frame
   * being drawn: null where there is none (no new camera frame since the
   * last frame drawn, no picture to be had, or not yet known which way up).
   */
  cameraFrame(): ARCameraFrame | null;
  /**
   * Called right after a frame was drawn, for a photo or a recording: put
   * the camera's picture with the scene drawn over it into `canvas`, as the
   * person sees them, sizing it (its longer side `longest` at most). False
   * where there is nothing to put together (not started, no picture yet,
   * or none granted).
   */
  compose(canvas: HTMLCanvasElement, longest: number): boolean;
}
