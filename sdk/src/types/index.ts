/**
 * QUAR SDK Type Definitions
 */

/**
 * 3D pose: the camera's position and orientation in the world, in the
 * engine's axes (X right, Y down, Z forward; the world is the first
 * frame's camera). Positions are in units of the scene distance, not
 * metres: one camera cannot measure distance.
 */
export interface Pose3D {
  /** X position */
  x: number;
  /** Y position */
  y: number;
  /** Z position */
  z: number;
  /** Quaternion X component */
  qx: number;
  /** Quaternion Y component */
  qy: number;
  /** Quaternion Z component */
  qz: number;
  /** Quaternion W component */
  qw: number;
}

/**
 * Pose data from WASM tracker.
 * Matches the Rust Pose3D struct serialization.
 */
export interface TrackerPose {
  /** Rotation as quaternion [x, y, z, w] */
  rotation: [number, number, number, number];
  /** Translation [x, y, z] */
  translation: [number, number, number];
}

/**
 * Convert TrackerPose to Pose3D.
 */
export function trackerPoseToPose3D(pose: TrackerPose): Pose3D {
  return {
    x: pose.translation[0],
    y: pose.translation[1],
    z: pose.translation[2],
    qx: pose.rotation[0],
    qy: pose.rotation[1],
    qz: pose.rotation[2],
    qw: pose.rotation[3],
  };
}

/**
 * Browser compatibility check result.
 */
export interface CompatibilityResult {
  /** Camera API available */
  camera: boolean;
  /** IMU sensors available */
  imu: boolean;
  /** SharedArrayBuffer available */
  sharedBuffer: boolean;
  /** WebAssembly available */
  wasm: boolean;
  /** Web Workers available */
  worker: boolean;
  /** What the engine cannot do without is there: the camera and WebAssembly */
  supported: boolean;
}
