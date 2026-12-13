/**
 * The AR session, and the parts of the engine's path it is built from.
 *
 * This is also what the site's demos load (`docs/assets/quar-sdk.js`, built
 * by `npm run build:site`): an ES module that needs nothing else, since
 * Three.js is handed to it by the page and the engine is loaded by the page.
 */

export { ARSession, preferenceFromAddress, threadFromAddress } from './ARSession';
export { ARSessionError } from './errors';
export { SurfaceOutlines } from './SurfaceOutlines';
export type { SurfaceColours } from './SurfaceOutlines';
export type {
  ARBackendName,
  ARCameraPicture,
  ARCapabilities,
  ARFrame,
  ARHit,
  ARLight,
  ARPreference,
  ARSessionOptions,
  ARSurface,
  ARTrackingState,
  EngineDetails,
  EngineModule,
  EngineSource,
  EngineThread,
  Holdable,
} from './types';
export { Levelling, flipYZ, flipYZQuat, wallAxes } from './world';
export { intrinsicsFrom, pictureSizeFor, turnedOver } from './picture';
export { webxrSupported } from './webxr/WebXRBackend';

// The engine's path, for pages that drive the engine themselves.
export { EngineAnchors } from './engine/anchors';
export type { AnchorTracker } from './engine/anchors';
export { surfacesInWorld, landingInWorld } from './engine/EngineBackend';
export { cameraErrorMessage, frameTime, onVideoFrame, onVideoResize, startCamera, stopCamera } from './engine/camera';
export type { CameraOptions, VideoFrameInfo } from './engine/camera';
export { FrameGrabber, coverRect, processingSize } from './engine/frames';
export type { FrameWay } from './engine/frames';
export {
  gyroLabel,
  orientationReading,
  requestSensorAccess,
  rotationReading,
  screenAngle,
  watchMotion,
  watchOrientation,
} from './engine/sensors';
export type { MotionWatcher, OrientationWatcher, SensorReading } from './engine/sensors';
export {
  DEFAULT_FIELD_OF_VIEW,
  FIELD_OF_VIEW_KEY,
  cameraFieldOfView,
  engineFocal,
  gyroReadingGiven,
  newTracker,
  noteGyroReading,
  rememberedGyroReading,
  setCameraFieldOfView,
  trackFrame,
  unfeedTracker,
} from './engine/tracker';
export type { KeptGyroReading, RgbaFrame } from './engine/tracker';
// The tracker in a worker: the worker's side, and the page's.
export { serveTracker } from './engine/worker';
export type { FrameResult, FromWorker, ToWorker, WorkerScope } from './engine/worker';
export { TrackerWorker } from './engine/remote';
