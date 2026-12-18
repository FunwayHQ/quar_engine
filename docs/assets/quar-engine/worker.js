/**
 * The engine's tracker in a worker (`quar-engine/worker`), so that a slow
 * phone's page stays free to be handed the motion sensors' readings. The
 * page makes it with `engineWorker()` from `quar-engine/load`, which a
 * bundler sees and copies with the page.
 */
import { loadEngine } from './load.js';
import { serveTracker } from './dist/quar-sdk.esm.js';

serveTracker(loadEngine());
