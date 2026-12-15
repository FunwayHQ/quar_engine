/**
 * QUAR's hands module (`quar-hands.js`): hands in the camera's picture,
 * found by Google's MediaPipe and placed in the session's world, for things
 * worn on a hand, held in it or thrown from it, drawn with Three.js or
 * A-Frame. It rides on a session: the AR session (the back camera) or the
 * face session (the front camera, with or without faces).
 *
 * An optional module: it is not part of the engine or of `quar-sdk.js`, and
 * nothing of it loads until a page sets hands up. MediaPipe's runtime and
 * its hand model come from wherever the page hosts them (the site hosts
 * MediaPipe 0.10.35 and the model, and the page names them). The camera's
 * picture is looked at in the page and goes nowhere.
 */

export { Hands, MOST_HANDS, opennessOf } from './Hands';
export type { Hand, HandAttachment, HandsCamera, HandsDetails, HandsFrame, HandsLoading, HandsOptions } from './types';
export { ArmFollower, FOREARM_RADII, findForearm, forearmLines, linesAlong, locateForearm, measureForearm, skinColour, straightArm } from './forearm';
export type { ArmAxis, ArmLine, Forearm, ForearmFound, ForearmLine, ForearmReading, ForearmWidth, PictureLine, Pixels } from './forearm';
export { HandOccluder } from './occluder';
export type { HandOccluderOptions } from './occluder';
export { FINGERTIPS, HAND_JOINT_NAMES, HAND_POINTS, HAND_SIZE, handAxes, handInCamera, handInWorld, handSize, PALM_SHAPE, palmLength, palmMiddle, pointsApart, quaternionFromAxes, turn } from './geometry';
export type { HandInCamera, HandJointName, HandModelPoint, HandSide, Lens, Quat, Vec3 } from './geometry';
export { loadHandLandmarker } from './landmarker';
export type { HandCategory, HandLandmarker, HandLandmarkerFactory, HandLandmarkerOptions, HandModelResult } from './landmarker';
export { fetchBytes, hasWasmSimd, hasWebGL2, lengthToRead } from '../mediapipe';
export type { BytesProgress, MediaPipeFiles, ModelDelegate, ModelLoading } from '../mediapipe';
export { aframeHands, HANDS_AFRAME_COMPONENTS, registerHandsAFrame } from './aframe';
export type { AFrameHandsOptions } from './aframe';
export type { ARCameraFrame } from '../../session/types';
export { ARSessionError } from '../../session/errors';
