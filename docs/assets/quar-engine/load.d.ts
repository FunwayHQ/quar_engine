import type * as Engine from './engine/quar_engine.js';

/** QUAR's engine, loaded once: what the AR session's `engine` option takes. */
export declare function loadEngine(): Promise<typeof Engine>;

/** A new worker for the engine's tracker: what the AR session's `engineWorker` option takes. */
export declare function engineWorker(): Worker;
