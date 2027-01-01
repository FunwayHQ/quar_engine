/**
 * The AR session, and the parts of the engine's path it is built from.
 *
 * This is also what the site's demos load (`docs/assets/quar-sdk.js`, built
 * by `npm run build:site`): an ES module that needs nothing else, since
 * Three.js is handed to it by the page and the engine is loaded by the page.
 */

export { ARSession, ROOM_EMPTY_AFTER_MS, preferenceFromAddress, threadFromAddress } from './ARSession';
export { ARSessionError } from './errors';
export { AFRAME_COMPONENTS, aframeSession, registerAFrame } from './aframe';
export type { AFrameEntity, AFrameLike, AFrameScene, AFrameSessionOptions } from './aframe';
export { SurfaceOutlines } from './SurfaceOutlines';
export { PointerRay } from './PointerRay';
export { ROOM_OCCLUDER_ORDER, RoomOccluder } from './RoomOccluder';
export type { RoomOccluderOptions, RoomSource } from './RoomOccluder';
export { KEPT_KEY_PREFIX, MOST_KEPT } from './keep';
export { FOLLOW_AFTER_DEG, XRPanel } from './panel/XRPanel';
export type { PanelSession, XRPanelOptions } from './panel/XRPanel';
export { activate, choose, nameOf, readPanel, shown, signatureOf, slideEnd, slideTo, wordsOf } from './panel/read';
export type { PanelButton, PanelItem, PanelOption } from './panel/read';
export { PANEL_PX_PER_M, PANEL_WIDTH, cut, layOut, sameTarget, shareAlong, targetAt, wrap } from './panel/layout';
export type { LayOutOptions, Measure, PanelBox, PanelDraw, PanelLayout, PanelTarget } from './panel/layout';
export {
  GESTURE_QUIET_MS,
  GRAB_MARGIN_DEG,
  GRAB_MARGIN_PX,
  Gestures,
  PINCH_DEAD,
  SIZE_CATCH,
  SIZE_LEAST,
  SIZE_MOST,
  TAP_MS,
  TAP_PX,
  TWIST_DEAD_DEG,
  between,
  isTap,
  sizedShare,
  turnBetween,
} from './gestures';
export { isThePages } from './thePages';
export type { GestureChange, GestureKind, GestureOptions, GestureSession, GestureSizeFrom, ThingBox } from './gestures';
// A press a page takes for itself (a swipe that throws), which the desktop
// preview's controls then leave alone, as they do the gestures helper's.
export { eventTaken, takeEvent } from './gate';
export { lineOfSight, seenAt } from './sight';
export type { ARSightLine, SeeingCamera } from './sight';
export {
  Coaching,
  COACHING_GONE_AFTER_MS,
  COACHING_SETTLE_MS,
  COACHING_SHOWN_AT_LEAST_MS,
  COACHING_WORDS,
  HEADSET_COACHING_WORDS,
  SettledAdvice,
  adviceFor,
  coachingState,
  slowDownAdvice,
} from './coaching';
export { FRAME_RATE_SMOOTHING_MS, FrameRate, TOO_FAST_DEG_PER_FRAME, TOO_FAST_DEG_PER_S, TURN_HELD_MS, TurnMeter, tooFastFor } from './turning';
export { SizeGauge, sizeExactness } from './SizeGauge';
export type { GaugedSession, SizeGaugeOptions, SizeGaugeState } from './SizeGauge';
export type { CoachedSession, CoachingAdvice, CoachingOptions, CoachingState, CoachingTopic, SlowDownOptions } from './coaching';
export { PHOTO_LONGEST, VIDEO_FRAME_RATE, VIDEO_LONGEST, VIDEO_TYPES, canRecord, videoTypeFor } from './capture';
export type { SurfaceColours } from './SurfaceOutlines';
export type { PointerRayOptions, PointerSource } from './PointerRay';
export type {
  ARBackendName,
  ARCameraFrame,
  ARCameraPicture,
  ARCapabilities,
  ARFrame,
  ARHit,
  ARBox,
  ARKeptThing,
  ARLight,
  ARMesh,
  ARLoop,
  ARPhotoOptions,
  ARPointer,
  ARPressTaker,
  ARPreference,
  ARRecording,
  ARRecordingOptions,
  ARScaleFrom,
  ARSessionOptions,
  ARSurface,
  ARTrackingState,
  EngineDetails,
  EngineModule,
  EngineSource,
  EngineThread,
  Holdable,
} from './types';
export { Levelling, flipYZ, flipYZQuat, outsideOutline, wallAxes } from './world';
export { intrinsicsFrom, pictureSizeFor, turnedOver } from './picture';
export { PICTURE_WAY_PROBE_EVERY, PictureWay, TargetAnchor } from './targets';
export type { PictureLook, PictureWayState, TargetSighting } from './targets';
export {
  CHECK_LEAST_OPENING,
  CHECK_LEAST_SIGHTINGS,
  CHECK_MOST_SIGHTINGS,
  DistanceCheck,
  diagonalsMeet,
  seenCode,
  whereLinesMeet,
} from './distanceCheck';
export type { DistanceMeasure, PictureSeenFrom, QrReading, SeenCode } from './distanceCheck';
export { webxrSupported } from './webxr/WebXRBackend';
export { vrInsteadOfAR, vrSupported, webKitAgent } from './vr/VRBackend';
export { furnishMadeUpRoom } from './preview/furnished';
export type { MadeUpRoomPainter, MadeUpRoomSource } from './preview/furnished';
export { WAY_UP_KEY, shiftBetween, shiftFromTurn } from './webxr/wayUp';

// The engine's path, for pages that drive the engine themselves.
export { EngineAnchors } from './engine/anchors';
export type { AnchorTracker } from './engine/anchors';
export { surfacesInWorld, landingInWorld } from './engine/EngineBackend';
export { cameraErrorMessage, frameTime, onVideoFrame, onVideoResize, startCamera, stopCamera, watchCamera } from './engine/camera';
export { CameraBackdrop, backdropFromAddress } from './engine/backdrop';
export type { BackdropMode, BackdropSource } from './engine/backdrop';
export type { CameraOptions, VideoFrameInfo } from './engine/camera';
export { FrameGrabber, coverRect, processingSize } from './engine/frames';
export type { FrameWay } from './engine/frames';
export {
  currentMotionWatcher,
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
  lensMayBeOff,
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
