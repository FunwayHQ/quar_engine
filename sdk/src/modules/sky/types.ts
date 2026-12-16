/**
 * What the sky module reports, and how it is set up.
 */

import type { ARCameraFrame } from '../../session/types';
import type { MediaPipeFiles, ModelDelegate } from '../mediapipe';
import type { SkySegmenterFactory } from './segmenter';

/**
 * A session whose camera the sky is looked for in: the AR session (the back
 * camera, `ARSession`), or anything else with these two members (a face
 * session without faces gives the front camera's).
 */
export interface SkyCamera {
  /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
  onFrame(callback: (frame: unknown) => void): () => void;
  /** The camera's new frame in the frame being drawn, with its lens and where the camera was; null in the others. */
  cameraFrame(): ARCameraFrame | null;
  /** Called when tracking starts afresh and the world with it (the AR session has it). */
  onReset?(callback: () => void): () => void;
  /**
   * Whether the world has been levelled by the phone's sense of gravity (the
   * AR session has it). On the engine the world is turned when it is, by as
   * much as the phone was tilted at the start, and the sky seen before is
   * then let go: it lies in the old world's directions.
   */
  readonly levelled?: boolean;
}

/** How the sky is looked for. */
export interface SkyOptions {
  /** The session (or sessions: one runs at a time) whose camera the sky is looked for in. */
  session: SkyCamera | readonly SkyCamera[];
  /** Where the page hosts MediaPipe's runtime (shared with the face and hands modules). */
  mediapipe: MediaPipeFiles;
  /** Where the page hosts the sky model (`sky_segmenter-8thwall-float16-1.tflite`). */
  model: string;
  /** The model's size in bytes, for telling how far loading has come where the server compresses it: 2,528,624. */
  modelSize?: number;
  /** Where the model runs: 'auto' (the graphics chip where the browser has WebGL 2, else the processor), 'gpu' or 'cpu'. */
  delegate?: 'auto' | ModelDelegate;
  /**
   * How much the mask is steadied from one look to the next, 0 to 1 (0.5
   * unless given): at 0 each look is taken as it is; higher, its edges
   * flicker less and follow what moves in front of the sky later.
   */
  smoothing?: number;
  /**
   * The least time between two looks, in milliseconds. Unless given, the
   * model looks at every new camera frame while it takes little time, and
   * less often where it takes long: never more than a third of the time.
   */
  every?: number;
  /** What makes the segmenter: MediaPipe's, unless a test hands in a stand-in. */
  segmenter?: SkySegmenterFactory;
}

/**
 * The sky as the model saw it in its last look: one value per pixel of the
 * picture it looked at (`width` by `height` of the view: 144 by 256, or 256
 * by 144 for a picture wider than high; rows from the top), steadied from
 * look to look.
 */
export interface SkyLook {
  /** How likely each pixel is to be sky, 0 to 1. */
  sky: Float32Array;
  /** How likely each pixel is to be ground (a road, grass, sand, a floor...), 0 to 1. */
  ground: Float32Array;
  /** The class the model gave each pixel in this look (`SKY_CLASSES` names them). */
  classes: Uint8Array;
  /** How much of the picture is sky: the share of its pixels more likely sky than not. */
  share: number;
  /** When the camera took the picture (milliseconds on the page's clock). */
  time: number;
}

/** What `Sky.onFrame` is told, with every frame drawn. */
export interface SkyFrame {
  /** The frame's time (`performance.now()`). */
  time: number;
  /** Whether the model looked at a new camera frame in this frame. */
  looked: boolean;
  /** How much of the camera's view was sky in the last look, 0 to 1. */
  share: number;
}

/** What the sky reports about itself, for a readout. */
export interface SkyDetails {
  /** Where the model runs, once it does. */
  delegate: ModelDelegate | null;
  /** How long a look takes the model, in milliseconds, averaged over the last second. */
  modelMs: number;
  /** How many camera frames the model looked at in the last second. */
  looksPerSecond: number;
  /** How much of the view was sky in the last look, 0 to 1. */
  share: number;
  /**
   * How the camera's picture was turned for the model, which looks at
   * pictures with the sky at the top: quarter turns anticlockwise (0 to 3),
   * by which way is up in the world.
   */
  turn: number;
}
