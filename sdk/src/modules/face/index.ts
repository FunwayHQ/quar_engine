/**
 * QUAR's face module (`quar-face.js`): faces in the front camera's picture,
 * found by Google's MediaPipe, for glasses, hats, masks and make-up drawn
 * with Three.js or A-Frame.
 *
 * An optional module: it is not part of the engine or of `quar-sdk.js`, and
 * nothing of it loads until a page makes a face session. MediaPipe's runtime
 * and its face model come from wherever the page hosts them (the site hosts
 * MediaPipe 0.10.35 and the model, and the page names them). The camera's
 * picture is looked at in the page and goes nowhere.
 */

export { FaceSession, MOST_FACES } from './FaceSession';
export type { FaceAttachment } from './FaceSession';
export { FaceMesh, FaceOccluder, HEAD_SHAPE } from './paint';
export type { FaceMeshOptions, FaceOccluderOptions } from './paint';
export type { Face, FaceCapabilities, FaceDetails, FaceFrame, FaceLoading, FaceSessionOptions, FaceState } from './types';
export type { ARPhotoOptions, ARRecording, ARRecordingOptions } from './types';
export { canonicalPoint, canonicalUv, coverCrop, facePoints, MEDIAPIPE_FIELD_OF_VIEW, poseFromMatrix, stageFieldOfView } from './geometry';
export type { PicturePoint, Quat, Vec3 } from './geometry';
export { EYE_TRIANGLES, FACE_PARTS, FACE_POINTS, FACE_POINTS_WITH_IRISES, FACE_TRIANGLES, MOUTH_TRIANGLES } from './canonical';
export { hasWasmSimd, hasWebGL2, loadMediaPipe } from './landmarker';
export type { BytesProgress, FaceDelegate, Landmarker, LandmarkerFactory, LandmarkerOptions, MediaPipeFiles, ModelPoint, ModelResult } from './landmarker';
export { aframeFaceSession, FACE_AFRAME_COMPONENTS, registerFaceAFrame } from './aframe';
export type { AFrameFaceOptions } from './aframe';
export { ARSessionError } from '../../session/errors';
