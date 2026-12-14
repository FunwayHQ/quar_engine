/**
 * IMU (Inertial Measurement Unit) types and interfaces.
 *
 * @module imu/types
 */

/**
 * 3D vector for acceleration, rotation rate, etc.
 */
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Device orientation in degrees (Euler angles).
 */
export interface Orientation {
  /** Rotation around Z axis (0-360) */
  alpha: number;
  /** Rotation around X axis (-180 to 180) */
  beta: number;
  /** Rotation around Y axis (-90 to 90) */
  gamma: number;
}

/**
 * Which axis each of a `devicemotion` event's rotation rates is about.
 *
 * The standard has `alpha` about the device's Z axis (out of the screen),
 * `beta` about X (to the right) and `gamma` about Y (to the top edge).
 * WebKit (every browser on an iPhone) reports them about X, Y and Z in that
 * order, and gives `accelerationIncludingGravity` the opposite sign. A page
 * cannot tell which it has from the readings alone; the engine's tracker
 * finds out by comparing the gyroscope with the camera
 * (`Tracker6DoF.gyroAxisOrder`).
 */
export type GyroAxisOrder = 'standard' | 'webkit';

/**
 * A gyroscope reading exactly as the browser reported it, which is the
 * form the tracker wants (`Tracker6DoF.pushRotationRate`).
 */
export interface RawRotationRate {
  /** The event's own time stamp in milliseconds (the clock of `performance.now()`) */
  timeMs: number;
  /** Degrees per second, as reported */
  alpha: number;
  /** Degrees per second, as reported */
  beta: number;
  /** Degrees per second, as reported */
  gamma: number;
  /** The screen's angle (0, 90, 180 or 270) when the event arrived */
  screenAngle: number;
}

/**
 * An accelerometer reading exactly as the browser reported it, which is the
 * form the tracker wants (`Tracker6DoF.pushAcceleration`): with these it
 * measures distances and puts its world in metres.
 */
export interface RawAcceleration {
  /** The event's own time stamp in milliseconds (the clock of `performance.now()`) */
  timeMs: number;
  /** `acceleration`, metres per second squared, as reported; NaN where the browser gives none */
  x: number;
  y: number;
  z: number;
  /** `accelerationIncludingGravity`, as reported; NaN where the browser gives none */
  gx: number;
  gy: number;
  gz: number;
  /** The screen's angle (0, 90, 180 or 270) when the event arrived */
  screenAngle: number;
}

/**
 * A reading of the orientation sensor exactly as the browser reported it
 * (`deviceorientation`), which is the form the tracker wants
 * (`Tracker6DoF.pushOrientation`): it learns from these which way is up.
 */
export interface RawOrientation {
  /** The event's own time stamp in milliseconds (the clock of `performance.now()`) */
  timeMs: number;
  /** Degrees, as reported; null where the browser gives none (a device without a compass) */
  alpha: number | null;
  /** Tilt front to back in degrees, as reported */
  beta: number;
  /** Tilt side to side in degrees, as reported */
  gamma: number;
  /** The screen's angle (0, 90, 180 or 270) when the event arrived */
  screenAngle: number;
}

/**
 * Single IMU sensor reading.
 */
export interface IMUReading {
  /**
   * When the reading was taken, in milliseconds on the clock of
   * `performance.now()`: the event's own time stamp where it is one.
   */
  timestamp: number;

  /** Linear acceleration in m/s² (excluding gravity), device axes */
  acceleration: Vector3;

  /** Linear acceleration including gravity in m/s², device axes, in the standard's sign */
  accelerationIncludingGravity: Vector3;

  /**
   * Angular velocity in rad/s about the device's X (right), Y (top edge)
   * and Z (out of the screen) axes, under the axis order the manager was
   * told (`IMUConfig.axisOrder`, `IMUManager.setAxisOrder`).
   */
  rotationRate: Vector3;

  /** The gyroscope as the browser reported it; null if the event had none */
  rawRotationRate: RawRotationRate | null;

  /** Device orientation in degrees (if available) */
  orientation: Orientation | null;

  /** Sampling interval in milliseconds */
  interval: number;
}

/**
 * IMU bias estimates from calibration.
 */
export interface IMUBias {
  /** Gyroscope bias in rad/s */
  gyroscope: Vector3;
  /** Accelerometer bias in m/s² */
  accelerometer: Vector3;
  /** Timestamp when bias was estimated */
  timestamp: number;
}

/**
 * IMU calibration state.
 */
export enum CalibrationState {
  /** Not calibrated */
  Uncalibrated = 'uncalibrated',
  /** Calibration in progress */
  Calibrating = 'calibrating',
  /** Calibration complete */
  Calibrated = 'calibrated',
  /** Calibration failed */
  Failed = 'failed',
}

/**
 * IMU manager configuration.
 */
export interface IMUConfig {
  /** Target sampling rate in Hz (default: 60) */
  sampleRate?: number;
  /** Ring buffer size in samples (default: 120 = 2 seconds @ 60Hz) */
  bufferSize?: number;
  /** Enable low-pass filtering (default: true) */
  enableFiltering?: boolean;
  /** Low-pass filter cutoff frequency in Hz (default: 20) */
  filterCutoff?: number;
  /** Auto-calibrate on start (default: true) */
  autoCalibrate?: boolean;
  /** Calibration duration in ms (default: 2000) */
  calibrationDuration?: number;
  /**
   * Which axis each rotation rate is about (default: 'standard'). Set it to
   * what the tracker found (`Tracker6DoF.gyroAxisOrder`); `ARSession.setIMU`
   * does that by itself.
   */
  axisOrder?: GyroAxisOrder;
}

/**
 * IMU manager state.
 */
export enum IMUState {
  /** Not initialized */
  Uninitialized = 'uninitialized',
  /** Waiting for permission */
  WaitingPermission = 'waiting_permission',
  /** Permission denied */
  PermissionDenied = 'permission_denied',
  /** Running and collecting data */
  Running = 'running',
  /** Paused */
  Paused = 'paused',
  /** Error state */
  Error = 'error',
}

/**
 * Permission state for DeviceMotion API.
 */
export enum PermissionState {
  /** Not requested yet */
  NotRequested = 'not_requested',
  /** Permission granted */
  Granted = 'granted',
  /** Permission denied */
  Denied = 'denied',
  /** Not supported by browser */
  NotSupported = 'not_supported',
}

/**
 * IMU event types.
 */
export interface IMUEvents {
  /** New reading available */
  reading: (reading: IMUReading) => void;
  /** State changed */
  stateChange: (state: IMUState) => void;
  /** Calibration state changed */
  calibration: (state: CalibrationState, bias?: IMUBias) => void;
  /** Error occurred */
  error: (error: Error) => void;
}

/**
 * Check if DeviceMotion API is available.
 */
export function isDeviceMotionSupported(): boolean {
  return typeof DeviceMotionEvent !== 'undefined';
}

/**
 * Check if DeviceMotion requires permission (iOS 13+).
 */
export function requiresPermission(): boolean {
  return (
    typeof DeviceMotionEvent !== 'undefined' &&
    typeof (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> })
      .requestPermission === 'function'
  );
}

/**
 * Create a zero Vector3.
 */
export function zeroVector3(): Vector3 {
  return { x: 0, y: 0, z: 0 };
}

/**
 * Create a zero IMUBias.
 */
export function zeroBias(): IMUBias {
  return {
    gyroscope: zeroVector3(),
    accelerometer: zeroVector3(),
    timestamp: 0,
  };
}

/**
 * Calculate magnitude of a Vector3.
 */
export function magnitude(v: Vector3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

/**
 * Subtract two Vector3s.
 */
export function subtract(a: Vector3, b: Vector3): Vector3 {
  return {
    x: a.x - b.x,
    y: a.y - b.y,
    z: a.z - b.z,
  };
}

/**
 * Add two Vector3s.
 */
export function add(a: Vector3, b: Vector3): Vector3 {
  return {
    x: a.x + b.x,
    y: a.y + b.y,
    z: a.z + b.z,
  };
}

/**
 * Scale a Vector3.
 */
export function scale(v: Vector3, s: number): Vector3 {
  return {
    x: v.x * s,
    y: v.y * s,
    z: v.z * s,
  };
}
