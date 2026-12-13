/**
 * QUAR SDK: AR on the web, written once.
 *
 * `ARSession` runs on the QUAR engine (this project's Rust core, given the
 * camera and the motion sensors: an iPhone, and anywhere the browser has no
 * AR of its own) or on the browser's own AR (WebXR: Chrome and Samsung
 * Internet on Android phones with Google's ARCore), and reports one world,
 * the same surfaces, hit tests and anchors on both. Below it are the
 * engine's own wrappers: the tracker, the motion sensors, light estimation
 * and the worker.
 * @packageDocumentation
 */

import type { CompatibilityResult } from './types';

// The AR session, and the engine's path it is built from
export * from './session';

// Shared types
export * from './types';

// The tracker in a worker
export * from './worker';

// Frame timing and adaptive quality
export * from './performance';

// The motion sensors
export * from './imu';

// The engine's 6DoF tracker
export * from './ar';

// A readout for development
export * from './debug';

// Light estimation
export * from './lighting';

// Coordinate conversions (as a namespace: some names are common ones)
export * as CoordinateUtils from './utils';

// Keeping the gyroscope's reading from one visit to the next
export { GYRO_READING_KEY, loadGyroReading, saveGyroReading, forgetGyroReading } from './utils/GyroMemory';

/**
 * What this browser offers the engine: the camera, the motion sensors,
 * WebAssembly, workers and shared memory. Whether the browser has AR of its
 * own is a question for `ARSession.supportsWebXR()`, which has to ask the
 * browser and so answers later.
 */
export function checkCompatibility(): CompatibilityResult {
  const camera = !!(navigator.mediaDevices?.getUserMedia);
  const imu = 'DeviceMotionEvent' in window;
  const sharedBuffer = typeof SharedArrayBuffer !== 'undefined';
  const wasm = typeof WebAssembly !== 'undefined';
  const worker = typeof Worker !== 'undefined';

  return {
    camera,
    imu,
    sharedBuffer,
    wasm,
    worker,
    // Workers and the motion sensor are used where they are there (the
    // worker pipeline, the gyroscope) but the engine runs without either.
    supported: camera && wasm,
  };
}
