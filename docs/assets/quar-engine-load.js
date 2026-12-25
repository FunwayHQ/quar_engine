/**
 * The site's own `quar-engine/load`, for the React tutorial's finished page
 * as the site serves it (docs/tutorials/try/sticky-notes.html, whose import
 * map names this file): the engine and the tracker's worker that the site
 * hosts. A reader's project has the npm package's own (quar-engine/load.js),
 * which finds both beside itself.
 */
let loading = null;

/** The engine, loaded once (the same promise every time). */
export function loadEngine() {
  if (!loading) {
    loading = import('../pkg/quar_engine.js?v=40267be2c4').then(async (engine) => {
      await engine.default({ module_or_path: new URL('../pkg/quar_engine_bg.wasm?v=c56e26f4ca', import.meta.url) });
      return engine;
    });
    // A failed load (the network gone for a moment) is tried again with the next start.
    loading.catch(() => { loading = null; });
  }
  return loading;
}

/** A new worker for the engine's tracker: the AR session's own. */
export function engineWorker() {
  return new Worker(new URL('./quar-engine-worker.js?v=9c02e52938', import.meta.url), { type: 'module' });
}
