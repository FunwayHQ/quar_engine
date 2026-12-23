/**
 * What the hands module reports, and how it is set up.
 */

import type { ARCameraFrame } from '../../session/types';
import type { MediaPipeFiles, ModelDelegate, ModelLoading } from '../mediapipe';
import type { Forearm } from './forearm';
import type { HandJointName, HandModelPoint, HandSide, Quat, Vec3 } from './geometry';
import type { HandLandmarkerFactory } from './landmarker';

/**
 * A session whose camera the hands are looked for in: the AR session (the
 * back camera, `ARSession`) or the face session (the front camera,
 * `FaceSession`, which can run without faces: `faces: 0`). Anything with
 * these two members will do.
 */
export interface HandsCamera {
  /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
  onFrame(callback: (frame: unknown) => void): () => void;
  /** The camera's new frame in the frame being drawn, with its lens and where the camera was; null in the others. */
  cameraFrame(): ARCameraFrame | null;
  /** Called when the session's world begins afresh (the AR session has it): hands kept after they were lost are let go. */
  onReset?(callback: () => void): () => void;
  /** Whether the world has been levelled by the phone's sense of gravity (the AR session has it): hands kept from before are let go when it is. */
  readonly levelled?: boolean;
}

/** A hand found in the camera's picture. */
export interface Hand {
  /**
   * A number that stays with the hand while it is followed from frame to
   * frame (a hand lost and found again gets a new one).
   */
  id: number;
  /**
   * Which hand it is: the person's own left or right, as the model tells,
   * its word weighed over the last second or so while the hand is followed
   * (the model's word can turn for a moment while a hand turns over).
   */
  side: HandSide;
  /** How sure the model is of `side`, 0.5 to 1 (its score in a hand's first look; then its scores weighed as `side` is). */
  sideScore: number;
  /**
   * The 21 points of the hand in the session's world, x, y and z of each in
   * turn (`HAND_JOINT_NAMES` gives their order: the wrist, then each finger
   * from its base to its tip). In metres from the camera, as for an average
   * hand (`HAND_SIZE`).
   */
  joints: Float32Array;
  /**
   * The wrist, and the hand's own axes there, as a quaternion [x, y, z, w]
   * from them to the world's: y along the hand towards the middle finger, z
   * out of the palm, x across (towards the thumb on a right hand, the little
   * finger on a left one).
   */
  wrist: { position: Vec3; rotation: Quat };
  /** The middle of the palm (of the wrist and the four knuckles), with the same axes. */
  palm: { position: Vec3; rotation: Quat };
  /** How far the middle of the palm is from the camera, along its line of sight, in metres, as for an average hand. */
  distance: number;
  /** How open the hand is: 0 a fist, 1 every finger stretched out. */
  openness: number;
  /** How far apart the tips of the thumb and the index finger are, in metres, as on an average hand. */
  pinch: number;
  /**
   * The forearm, at the hand's distance as placed. How wide: as the arm seen
   * in the picture behind the wrist, once it has been measured (`measured`),
   * otherwise an average arm's (`FOREARM_RADII`). Its width is measured once
   * and then stays as it is while the hand is followed (and when it is found
   * again where it was lost, within three seconds), and it is kept between
   * 0.8 and 1.25 times an average arm's width. Where it runs: as seen in the
   * picture lately (`seen`), followed as the wrist bends, otherwise straight
   * on from the hand. Make what goes round the wrist (a strap, a bracelet)
   * round it, on `position` and `rotation` (or attach it `at: 'forearm'`): as
   * many times wider as `radii[0]` is than `FOREARM_RADII[0]`. A watch's case
   * stays its own size.
   */
  forearm: Forearm;
  /** Where the model saw each point: 0 to 1 across and down the picture it looked at. */
  landmarks: readonly HandModelPoint[];
  /** The points as the model gives them: metres, about the hand's middle, in the camera's axes (x right, y down, z away). */
  worldLandmarks: readonly HandModelPoint[];
}

/** What `onFrame` callbacks are given. */
export interface HandsFrame {
  /** The frame's time, in milliseconds (the page's clock). */
  time: number;
  /** Whether the hands were looked for in this frame (a new camera frame came); otherwise they are those of the last look. */
  looked: boolean;
  /** The hands found, at most `hands` of them. */
  hands: readonly Hand[];
}

/** What the hands report about themselves, for a readout. */
export interface HandsDetails {
  /** Where the model runs: 'gpu' (the graphics chip), 'cpu', or null before it has started. */
  delegate: ModelDelegate | null;
  /** The model's time a frame, in milliseconds (averaged over the last second). */
  modelMs: number;
  /** Camera frames looked at in the last second. */
  looksPerSecond: number;
  /** How many hands were found in the last look. */
  found: number;
}

/** How the hands are set up (`Hands.create`). */
export interface HandsOptions {
  /**
   * The session whose camera they are looked for in (see `HandsCamera`), or
   * several, for a page that offers both cameras: the hands are looked for
   * in whichever of them runs.
   */
  session: HandsCamera | readonly HandsCamera[];
  /** Where the page hosts MediaPipe's runtime. */
  mediapipe: MediaPipeFiles;
  /** Where the page hosts the hand model (`hand_landmarker.task`). */
  model: string;
  /**
   * The model's size in bytes, where the server compresses it (see
   * `MediaPipeFiles.wasmSize`). 7,819,105 for MediaPipe's float16 model 1.
   */
  modelSize?: number;
  /** How many hands to follow at most (1 or 2; 2 unless given). */
  hands?: number;
  /** Where the model runs: 'auto' (the graphics chip where the browser has WebGL 2, else the processor, and the processor if the graphics chip fails), 'gpu' or 'cpu'. */
  delegate?: 'auto' | ModelDelegate;
  /**
   * The least time between two looks, in milliseconds. Unless given, the
   * model looks at every new camera frame while it takes little time, and
   * less often where it takes long: never more than two thirds of the time.
   */
  every?: number;
  /**
   * How much a hand is steadied from look to look, 0 to 1 (0.5 unless
   * given): its wrist and its turn by a Kalman filter that trusts where the
   * wrist is seen across the picture far more than how far off it is and
   * how it is tilted, and most while the hand is still; its other points by
   * a speed-adaptive low-pass ("1 euro"). 0 gives each look as it is placed.
   * Whatever it is, a hand is kept to the reading of its picture it has been
   * placed by (see `steady.ts`).
   */
  smoothing?: number;
  /**
   * Whether each hand's forearm is measured in the camera's picture (`Hand.forearm`;
   * true unless given). It reads a small part of the picture about five
   * times a second for each hand, less often where that is slow, until the
   * width is set.
   */
  forearm?: boolean;
  /** Instead of MediaPipe's landmarker (tests). */
  landmarker?: HandLandmarkerFactory;
}

/** Where a thing attached to a hand goes (`attach`). */
export interface HandAttachment {
  /** Which hand: 'left', 'right', or 'any' (the first found; unless given). */
  hand?: HandSide | 'any';
  /**
   * Where on it: 'wrist', 'palm' (unless given), 'forearm' (where the arm's
   * middle line passes the wrist, turned as the arm runs: see
   * `Hand.forearm`), or one of its 21 points (by name or number).
   */
  at?: 'wrist' | 'palm' | 'forearm' | HandJointName | number;
  /**
   * When the hand is lost: 'hide' it (unless given), or 'stay' where it was
   * for as long as the hand is kept, while the camera's picture still shows
   * its arm there (see `Hands.keptHand`). For what is worn on the wrist,
   * which a person brings the phone close to look at: the fingers then
   * leave the view, and the model loses the hand.
   */
  whenLost?: 'hide' | 'stay';
}

export type { Forearm, HandJointName, HandModelPoint, HandSide, ModelLoading as HandsLoading };
