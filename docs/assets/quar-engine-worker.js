/**
 * The engine's tracker in a worker, for the AR session's engine back end
 * (`engineWorker` in its options; the demos give it in `prepareSession`).
 * On a slow phone the engine takes most of every frame, and a page that busy
 * is handed next to no motion sensor readings: here the tracker leaves the
 * page free. What the worker does is the SDK's (`serveTracker`, built into
 * quar-sdk.js); this file only says where the engine is.
 */
import init, * as engine from '../pkg/quar_engine.js?v=fc6eda3824';
import { serveTracker } from './quar-sdk.js?v=fc6eda3824';

serveTracker(init({ module_or_path: new URL('../pkg/quar_engine_bg.wasm?v=fc6eda3824', import.meta.url) }).then(() => engine));
