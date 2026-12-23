/**
 * QUAR's engine, loaded once (`quar-engine/load`), and its tracker's worker:
 * what the AR session's `engine` and `engineWorker` options take,
 *
 *   ARSession.create({ engine: loadEngine, engineWorker, ... })
 *   createAR({ engine: loadEngine, engineWorker })
 *
 * The engine's WebAssembly is found beside its glue
 * (`engine/quar_engine_bg.wasm`), and the worker's script beside this one
 * (`worker.js`), each by `new URL(..., import.meta.url)`, which bundlers
 * (Vite, webpack, Parcel, esbuild with a plugin) see and copy with the page.
 * With Vite, leave `quar-engine` out of `optimizeDeps`: a dependency it
 * bundles beforehand loses the files beside it.
 */
import init, * as engine from './engine/quar_engine.js';

let loading = null;

/** The engine, loaded once (the same promise every time). */
export function loadEngine() {
  if (!loading) {
    loading = init().then(() => engine);
    // A failed load (the network gone for a moment) is tried again with the next start.
    loading.catch(() => { loading = null; });
  }
  return loading;
}

/**
 * A new worker for the engine's tracker, so that a slow phone's page stays
 * free to be handed the motion sensors' readings (the session makes it where
 * a worker can run the tracker: on Chromium's browsers).
 */
export function engineWorker() {
  return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
}
