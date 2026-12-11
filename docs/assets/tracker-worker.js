/**
 * Runs the 6DoF tracker off the page's main thread.
 *
 * Messages in:
 *   { type: 'init', width, height, fieldOfView }  create a tracker for frames of this size
 *   { type: 'frame', buffer, width, height }  one RGBA frame; `buffer` is transferred
 * Messages out:
 *   { type: 'ready' }
 *   { type: 'result', pose, points, ms }      pose is null until tracking starts
 *   { type: 'error', message }
 */
import init, { Tracker6DoFHandle } from '../pkg/quar_engine.js?v=17add6dfca';

let tracker = null;
const engineReady = init({ module_or_path: new URL('../pkg/quar_engine_bg.wasm?v=17add6dfca', import.meta.url) });

self.onmessage = async (event) => {
  const message = event.data;
  try {
    await engineReady;

    if (message.type === 'init') {
      if (tracker) tracker.free();
      tracker = new Tracker6DoFHandle(message.width, message.height);
      if (message.fieldOfView) tracker.set_field_of_view(message.fieldOfView);
      self.postMessage({ type: 'ready' });
      return;
    }

    if (message.type === 'frame' && tracker) {
      const began = performance.now();
      const pose = tracker.process_frame(new Uint8Array(message.buffer), message.width, message.height);
      self.postMessage({
        type: 'result',
        pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
        points: tracker.tracked_points(),
        ms: performance.now() - began,
      });
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
