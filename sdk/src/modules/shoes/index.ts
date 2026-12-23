/**
 * QUAR's shoes module (`quar-shoes.js`): the shoes on a person's feet in the
 * camera's picture, found by Google's Objectron and followed in the AR
 * session's world, so that other shoes can be tried on over them. It rides on
 * the AR session (the back camera).
 *
 * An optional module: it is not part of the engine or of `quar-sdk.js`, and
 * nothing of it loads until a page sets the shoes up. Objectron comes from
 * wherever the page hosts it (the site hosts version 0.4.1675468480, and the
 * page names the folder). The camera's picture is looked at in the page and
 * goes nowhere.
 */

export { Shoes } from './Shoes';
export type { ObjectronFiles, Shoe, ShoeLeg, ShoesCamera, ShoesDetails, ShoesFrame, ShoeSide, ShoesOptions, ShoeStep, ShoesWaiting } from './types';
export { WornShoe } from './worn';
export type { LegWay, ShoeOpening, WornShoeOptions } from './worn';
export { loadObjectron, OBJECTRON_FILES } from './detector';
export type { RawShoe, ShoeDetector, ShoeDetectorFactory, ShoeDetectorOptions, ShoeLens } from './detector';
export type { ModelLoading } from '../mediapipe';
export type { ARCameraFrame } from '../../session/types';
export { ARSessionError } from '../../session/errors';
