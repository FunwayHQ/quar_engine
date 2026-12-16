/**
 * QUAR's sky module (`quar-sky.js`): the sky in the camera's picture, found
 * by 8th Wall's sky model (MIT) run by Google's MediaPipe, and kept in the
 * session's world, so that a new sky, the Moon or a balloon is drawn where
 * the real sky is, behind roofs and trees. Drawn with Three.js or A-Frame.
 * It rides on the AR session (the back camera).
 *
 * An optional module: it is not part of the engine or of `quar-sdk.js`, and
 * nothing of it loads until a page sets the sky up. MediaPipe's runtime and
 * the sky model come from wherever the page hosts them (the site hosts
 * MediaPipe 0.10.35 and the model, and the page names them). The camera's
 * picture is looked at in the page and goes nowhere.
 */

export { Sky } from './Sky';
export type { SkyCamera, SkyDetails, SkyFrame, SkyLook, SkyOptions } from './types';
export { SKY_GLSL, SkyLayer, SkyMask } from './shader';
export type { SkyLayerOptions, SkyMaskOptions, SkyUniforms } from './shader';
export { GROUND_CLASSES, SKY_CLASSES, SkyView } from './view';
export { MAP_HEIGHT, MAP_WIDTH, SkyMap } from './map';
export { chooseFraming, MODEL_LONG, MODEL_SHORT, MOST_SQUEEZE, uprightTurn } from './picture';
export type { Framing, Turn } from './picture';
export { landscapeModel, loadSkySegmenter, modelPictureSize } from './segmenter';
export type { SkySegmentation, SkySegmenter, SkySegmenterFactory, SkySegmenterOptions } from './segmenter';
export { fetchBytes, hasWasmSimd, hasWebGL2, lengthToRead } from '../mediapipe';
export type { BytesProgress, MediaPipeFiles, ModelDelegate, ModelLoading } from '../mediapipe';
export { aframeSky, aframeSkyMask, registerSkyAFrame, SKY_AFRAME_COMPONENTS } from './aframe';
export type { AFrameSkyOptions } from './aframe';
export type { ARCameraFrame } from '../../session/types';
export { ARSessionError } from '../../session/errors';
