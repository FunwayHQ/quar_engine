/**
 * Compile-time check that this SDK's idea of the engine matches the engine.
 *
 * `docs/pkg/quar_engine.d.ts` is written by wasm-bindgen whenever the engine
 * is built. If the engine's interface changes in a way a wrapper here does
 * not expect, `npm run typecheck` fails in this file until the wrapper is
 * brought in line.
 *
 * This is here because the SDK once wrapped twenty calls the engine no
 * longer had, with every test passing against hand-written stand-ins.
 * Nothing in this file exists at run time, and nothing imports it.
 */

import type {
  Tracker6DoFHandle,
  PlaneDetectorHandle,
  LightingEstimatorHandle,
} from '../../../docs/pkg/quar_engine';
import type { WasmTracker6DoF } from '../ar/Tracker6DoF';
import type { WasmPlaneDetector } from '../ar/HitTesting';
import type {
  WasmLightingEstimatorHandle,
  WasmLightingEstimatorClass,
} from '../lighting/LightingEstimator';

/** `true` if a value of type `Real` can be used where `Wanted` is asked for. */
type Satisfies<Real, Wanted> = Real extends Wanted ? true : false;

/** Compiles only for `true`. */
type Assert<T extends true> = T;

/** The engine's tracker handle has everything `Tracker6DoF` calls on it. */
export type TrackerHandleMatches = Assert<Satisfies<Tracker6DoFHandle, WasmTracker6DoF>>;

/** The engine's plane detector has everything `HitTester` calls on it. */
export type PlaneDetectorMatches = Assert<Satisfies<PlaneDetectorHandle, WasmPlaneDetector>>;

/** The engine's lighting estimator has everything `LightingEstimator` calls on it. */
export type LightingHandleMatches = Assert<
  Satisfies<LightingEstimatorHandle, WasmLightingEstimatorHandle>
>;
export type LightingClassMatches = Assert<
  Satisfies<typeof LightingEstimatorHandle, WasmLightingEstimatorClass>
>;
