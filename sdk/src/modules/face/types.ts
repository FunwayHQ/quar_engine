/**
 * What the face session reports, and how it is made.
 */

import type * as ThreeModule from 'three';
import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { ARPhotoOptions, ARRecording, ARRecordingOptions } from '../../session/types';
import type { Quat, Vec3 } from './geometry';
import type { FaceDelegate, LandmarkerFactory, MediaPipeFiles } from './landmarker';

export type { ARPhotoOptions, ARRecording, ARRecordingOptions };

/**
 * A face found in the camera's picture, in the session's world: metres, the
 * camera at the origin looking down -Z, Y up, X to the right of the picture
 * as the camera takes it.
 *
 * Sizes and distances are those of an average face: MediaPipe fits its mean
 * face to what it sees, so a large face is taken to be nearer than it is,
 * and a small one further off. What is drawn lines up with the picture all
 * the same.
 */
export interface Face {
  /** Which face, in the order the model gives them in this frame. */
  index: number;
  /**
   * Where the face is: the origin of MediaPipe's mean face, inside the head
   * about level with the tip of the nose and some 7.6 cm behind it.
   */
  position: Vec3;
  /**
   * How it is turned, as [x, y, z, w]: from the face's own axes (x towards
   * the face's left, y up, z out of the face) to the world's.
   */
  rotation: Quat;
  /** The same pose as a 4x4 matrix in metres, by columns (Three.js's `Matrix4.fromArray` takes it). */
  matrix: Float32Array;
  /**
   * The face's 478 points in the world, x, y and z of each in turn: 468 over
   * the face (MediaPipe's numbering) and 10 round the irises (468 to 472 the
   * right one, 473 to 477 the left, the middle first). Each lies on the line
   * of sight through where the model saw it, as deep as an average face.
   */
  points: Float32Array;
  /** The points as the model gave them: x and y across and down the camera's frame (0 to 1), z its depth on x's scale. */
  landmarks: Float32Array;
  /**
   * How much of each expression the face shows, 0 to 1, by MediaPipe's names
   * (`jawOpen`, `mouthSmileLeft`, `browInnerUp`, `eyeBlinkRight`, ... 52 in
   * all, and `_neutral`). Left and right are the face's own. Empty where the
   * session was made with `expressions: false`.
   */
  expressions: Record<string, number>;
}

/** Where a face session stands. */
export type FaceState =
  /** Not started, or ended. */
  | 'idle'
  /** The camera runs; MediaPipe or its model is still on its way. */
  | 'loading'
  /** Looking: no face in this frame. */
  | 'searching'
  /** A face, or more, in this frame. */
  | 'found';

/** What is handed to `onFrame` with every frame drawn. */
export interface FaceFrame {
  /** The time of the frame, on the page's clock (ms). */
  time: number;
  /** Since the frame before, in ms. */
  delta: number;
  /** Whether the faces are new in this frame (a camera frame was looked at); otherwise they are the last ones. */
  detected: boolean;
  /** The faces found in the camera's latest frame looked at. */
  faces: readonly Face[];
}

/** How the model is doing, for a page's readout. */
export interface FaceDetails {
  /** Where the model runs: on the graphics chip ('gpu') or the processor ('cpu'); null while it loads. */
  delegate: FaceDelegate | null;
  /** How long the model took for a frame, on average over the last second, in ms. */
  modelMs: number;
  /** Camera frames the model looked at, a second. */
  fps: number;
  /** Camera frames that came, a second. */
  cameraFps: number;
  /** The camera's frame, in pixels; null before it comes. */
  frame: { width: number; height: number } | null;
}

/**
 * How far MediaPipe's runtime and the face model have come (`FaceSession.loading`,
 * `onLoading`). They begin to load when the session is made.
 */
export interface FaceLoading {
  /**
   * 'fetching': the runtime's WebAssembly and the model are on their way;
   * 'starting': both are here, and the model is being started;
   * 'ready': it looks at pictures;
   * 'failed': it cannot run here (`start()` says why).
   */
  stage: 'fetching' | 'starting' | 'ready' | 'failed';
  /** Bytes received so far, of the WebAssembly and the model together (15 MB in all at 0.10.35). */
  received: number;
  /**
   * How many bytes they come to, where that is known: given by the page
   * (`MediaPipeFiles.wasmSize`, `modelSize`), or said by a server that does
   * not compress them. Null otherwise.
   */
  total: number | null;
  /** How much of them has come, 0 to 1, where the total is known; null otherwise. 1 from 'starting' on. */
  share: number | null;
}

/** What a face session can do here. */
export interface FaceCapabilities {
  /** Photos (`photo()`). */
  photo: boolean;
  /** Videos (`record()`), where the browser can record. */
  video: boolean;
}

/** How a face session is made (`FaceSession.create`). */
export interface FaceSessionOptions {
  /** The page's Three.js: the session makes the texture the camera's picture is drawn with, and nothing else. */
  THREE: typeof ThreeModule;
  /** The renderer that draws the scene; the session draws the camera's picture behind it. */
  renderer: WebGLRenderer;
  scene: Scene;
  /** The camera the scene is drawn from. The session stands it at the origin and sets its view. */
  camera: PerspectiveCamera;
  /** The element the view fills: the camera's video is put in it, behind the renderer's canvas (the canvas's parent unless given). */
  stage?: HTMLElement | null;
  /** Where the page hosts MediaPipe's runtime (needed unless `faces` is 0). */
  mediapipe?: MediaPipeFiles;
  /** Where the page hosts the face model, `face_landmarker.task` (needed unless `faces` is 0). */
  model?: string;
  /** The model's size in bytes, for `loading` where the server compresses it (as `MediaPipeFiles.wasmSize`). 3,758,596 for `face_landmarker.task`, float16, version 1. */
  modelSize?: number;
  /**
   * How many faces to follow at most (0 to 4; 1 unless given). With 0 no
   * model is loaded or run: the session is the front camera alone, with its
   * mirrored view, photos and videos, for a page that follows only hands
   * (the hands module rides on it).
   */
  faces?: number;
  /**
   * Where the model is to run: 'auto' (the graphics chip where the browser
   * has WebGL 2, else the processor, and the processor if the graphics chip
   * fails), 'gpu' or 'cpu'.
   */
  delegate?: 'auto' | FaceDelegate;
  /** Whether to work out the expressions' weights (true unless given). */
  expressions?: boolean;
  /** Which camera: the front ('user', the default) or the back ('environment'). */
  facing?: 'user' | 'environment';
  /**
   * Whether the view is shown mirrored, as a mirror would show it (true for
   * the front camera unless given). Photos and videos are saved as others
   * see the face, never mirrored.
   */
  mirror?: boolean;
  /** Photos and videos (`photo()`, `record()`); off unless asked for. */
  capture?: boolean;
  /**
   * 'session' (the default): the session runs the frame loop and draws.
   * 'page': the page does, calling `beforeDraw` and `afterDraw` around its
   * own drawing (A-Frame does this through `quar-face`).
   */
  loop?: 'session' | 'page';
  /** What makes the landmarker (MediaPipe's, unless given: for tests). */
  landmarker?: LandmarkerFactory;
}
