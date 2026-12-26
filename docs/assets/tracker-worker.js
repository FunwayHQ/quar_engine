/**
 * Runs the 6DoF tracker off the page's main thread.
 *
 * Messages in:
 *   { type: 'init', width, height, fieldOfView, gyroReading }  create a tracker
 *       for frames of this size; `gyroReading` is how this device's
 *       gyroscope was read before (`rememberedGyroReading` in quar-demo.js),
 *       or null
 *   { type: 'frame', buffer, width, height, time }  one RGBA frame; `buffer` is
 *       transferred. `time` is when the camera captured it (page clock, ms);
 *       leave it out and the gyroscope is not used.
 *   { type: 'motion', time, alpha, beta, gamma, angle }  one gyroscope reading,
 *       exactly as `rotationReading` in quar-demo.js gives it
 * Messages out:
 *   { type: 'ready' }
 *   { type: 'result', pose, points, ms, gyro }  pose is null until tracking
 *       starts; gyro is 'none' | 'checking' | 'used' | 'rejected'
 *   { type: 'error', message }
 */
import init, { Tracker6DoFHandle } from '../pkg/quar_engine.js?v=8ff41ef64e';

let tracker = null;
const engineReady = init({ module_or_path: new URL('../pkg/quar_engine_bg.wasm?v=fba87de763', import.meta.url) });

self.onmessage = async (event) => {
  const message = event.data;
  try {
    await engineReady;

    if (message.type === 'init') {
      if (tracker) tracker.free();
      tracker = new Tracker6DoFHandle(message.width, message.height);
      if (message.fieldOfView) tracker.set_field_of_view(message.fieldOfView);
      if (message.gyroReading) tracker.set_gyro_reading(message.gyroReading.order, message.gyroReading.delay);
      self.postMessage({ type: 'ready' });
      return;
    }

    if (message.type === 'motion' && tracker) {
      tracker.push_rotation_rate(message.time, message.alpha, message.beta, message.gamma, message.angle);
      return;
    }

    if (message.type === 'frame' && tracker) {
      const began = performance.now();
      const pixels = new Uint8Array(message.buffer);
      const pose = typeof message.time === 'number'
        ? tracker.process_frame_at(pixels, message.width, message.height, message.time)
        : tracker.process_frame(pixels, message.width, message.height);
      self.postMessage({
        type: 'result',
        pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
        points: tracker.tracked_points(),
        ms: performance.now() - began,
        gyro: tracker.gyro_status(),
      });
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
