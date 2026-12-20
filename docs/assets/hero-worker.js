/**
 * Runs the landing page's simulation off the main thread, so that scrolling
 * the page stays smooth while the engine works.
 *
 * In:  { type: 'step', phase, restart }
 * Out: { type: 'ready' } once, then { type: 'result', pose, points, ms } per step,
 *      or { type: 'error', message }.
 */
import init, { Tracker6DoFHandle } from '../pkg/quar_engine.js?v=25061707a2';
import { createSimulation } from './quar-sim.js?v=25061707a2';

const describe = (err) => String((err && err.message) || err);

let simulation = null;
const ready = init({ module_or_path: new URL('../pkg/quar_engine_bg.wasm?v=25061707a2', import.meta.url) }).then(() => {
  simulation = createSimulation(Tracker6DoFHandle);
});

ready.then(
  () => self.postMessage({ type: 'ready' }),
  (err) => self.postMessage({ type: 'error', message: describe(err) }),
);

self.onmessage = async (event) => {
  const message = event.data;
  if (message.type !== 'step') return;
  try {
    await ready;
    self.postMessage({ type: 'result', ...simulation.step(message.phase, message.restart) });
  } catch (err) {
    self.postMessage({ type: 'error', message: describe(err) });
  }
};
