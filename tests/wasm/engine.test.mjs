/**
 * Tests of the built WebAssembly package itself, run under Node:
 *
 *   node --test tests/wasm/engine.test.mjs                 (uses docs/pkg)
 *   QUAR_PKG=pkg node --test tests/wasm/engine.test.mjs    (a fresh build elsewhere)
 *
 * The Rust tests exercise the same code compiled natively. These check what
 * is actually shipped: that the binary loads, that it tracks the simulated
 * room the landing page shows, and that a recording replays exactly.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = path.resolve(process.env.QUAR_PKG || path.join(repo, 'docs', 'pkg'));
const load = (file) => import(pathToFileURL(path.join(repo, file)).href);

const engine = await import(pathToFileURL(path.join(pkg, 'quar_engine.js')).href);
await engine.default({ module_or_path: readFileSync(path.join(pkg, 'quar_engine_bg.wasm')) });
const sim = await load('docs/assets/quar-sim.js');
const recording = await load('docs/assets/quar-record.js');
const { replay } = await load('tools/replay.mjs');

const { SIM, truePose, project, intrinsics, quaternionToMatrix, angleBetween, multiply, transpose } = sim;
const CUBE = [0, 0.85, 4.2]; // the cube the landing page draws

test('the engine loads and reports a version', () => {
  assert.match(engine.version(), /^\d+\.\d+\.\d+/);
});

test('settings are validated and reported back', () => {
  const tracker = new engine.Tracker6DoFHandle(640, 480);
  assert.equal(tracker.get_smoothing(), 0.5);
  assert.equal(tracker.get_scale(), 1.5);
  assert.ok(Math.abs(tracker.get_field_of_view() - 70) < 1e-9);

  tracker.set_smoothing(7);
  assert.equal(tracker.get_smoothing(), 1);
  assert.equal(tracker.set_field_of_view(500), false);
  assert.equal(tracker.set_field_of_view(72), true);
  assert.ok(Math.abs(tracker.get_field_of_view() - 72) < 1e-9);
  assert.equal(tracker.set_intrinsics(-1, 500, 320, 240), false);
  tracker.free();
});

test('the simulated room is tracked within bounds', () => {
  const k = intrinsics();
  const simulation = sim.createSimulation(engine.Tracker6DoFHandle);
  const frames = 450; // one loop of the camera path at 30 frames per second
  let drift = 0;
  let worstDrift = 0;
  let rotation = 0;
  let fewestPoints = Infinity;
  for (let i = 0; i < frames; i += 1) {
    const phase = (2 * Math.PI * i) / frames;
    const result = simulation.step(phase, i === 0);
    assert.ok(result.pose, `no pose for frame ${i}`);
    const truth = truePose(phase);
    const estimated = quaternionToMatrix(result.pose.rotation);
    const a = project(k, truth.R, truth.C, CUBE);
    const b = project(k, estimated, result.pose.translation, CUBE);
    const off = Math.hypot(a[0] - b[0], a[1] - b[1]);
    drift += off;
    worstDrift = Math.max(worstDrift, off);
    rotation += angleBetween(truth.R, estimated);
    fewestPoints = Math.min(fewestPoints, result.points);
  }
  // Measured when written: mean 1.8 px, worst 6.8 px, rotation 0.17 degrees, 60 points.
  assert.ok(drift / frames < 4, `mean drift ${(drift / frames).toFixed(1)} px`);
  assert.ok(worstDrift < 14, `worst drift ${worstDrift.toFixed(1)} px`);
  assert.ok(rotation / frames < 0.5, `mean rotation error ${(rotation / frames).toFixed(2)} degrees`);
  assert.ok(fewestPoints >= 40, `only ${fewestPoints} tracked points at one moment`);
});

test('the same frames give the same poses', () => {
  const run = () => {
    const simulation = sim.createSimulation(engine.Tracker6DoFHandle);
    const poses = [];
    for (let i = 0; i < 90; i += 1) poses.push(simulation.step((2 * Math.PI * i) / 450, i === 0).pose);
    return poses;
  };
  assert.deepEqual(run(), run());
});

/** A synthetic session: the simulated room, with a gyroscope that lags by a known time. */
async function syntheticRecording(file, { frames, latency }) {
  const k = intrinsics();
  const renderer = new sim.FrameRenderer(sim.makeRoom(), k);
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW); // the simulated camera's lens
  const settings = { scale: tracker.get_scale(), smoothing: tracker.get_smoothing(), fieldOfView: tracker.get_field_of_view() };
  const period = 8000;
  const phaseAt = (ms) => (2 * Math.PI * ms) / period;

  const grey = [];
  const log = [];
  for (let i = 0; i < frames; i += 1) {
    const captured = 1000 + (i * 1000) / 30;
    const { R, C } = truePose(phaseAt(captured - 1000));
    const rgba = renderer.render(R, C);
    const pose = tracker.process_frame(rgba, SIM.width, SIM.height);
    grey.push(recording.greyFromRgba(rgba));
    log.push({
      at: captured + latency, // the page hears of a frame some time after the camera saw it
      pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
      points: tracker.tracked_points(),
      ms: 1,
    });
  }
  tracker.free();

  // The camera's true turn rate at 100 readings a second, as a phone would
  // report it: in device axes (X right, Y up, Z out of the screen), degrees
  // per second, "alpha" about Z, "beta" about X, "gamma" about Y.
  const rotationVector = (m) => {
    const angle = Math.acos(Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2)));
    if (angle < 1e-12) return [0, 0, 0];
    const s = angle / (2 * Math.sin(angle));
    return [(m[7] - m[5]) * s, (m[2] - m[6]) * s, (m[3] - m[1]) * s];
  };
  const motion = [];
  for (let t = 400; t < 1000 + (frames * 1000) / 30 + 300; t += 10) {
    const a = truePose(phaseAt(t - 5 - 1000)).R;
    const b = truePose(phaseAt(t + 5 - 1000)).R;
    const camera = rotationVector(multiply(transpose(a), b)).map((v) => (v / 0.01) * (180 / Math.PI));
    const device = [camera[0], -camera[1], -camera[2]];
    motion.push([t, t + 2, device[2], device[0], device[1], 0, 0, 0, 0, -9.8, 0, 10]);
  }

  const session = {
    format: recording.RECORDING_FORMAT,
    version: recording.RECORDING_VERSION,
    created: new Date().toISOString(),
    engine: engine.version(),
    processing: { width: SIM.width, height: SIM.height },
    settings,
    camera: null,
    device: { userAgent: 'synthetic' },
    frames: log,
    sensors: {
      motionFields: ['eventTime', 'receivedAt', 'rateAlpha', 'rateBeta', 'rateGamma',
        'accelX', 'accelY', 'accelZ', 'gravityAccelX', 'gravityAccelY', 'gravityAccelZ', 'interval'],
      motion,
      orientationFields: ['eventTime', 'receivedAt', 'alpha', 'beta', 'gamma', 'absolute', 'compassHeading'],
      orientation: [],
      screenFields: ['at', 'angle'],
      screen: [[0, 0]],
    },
  };
  const blob = await recording.packRecording(session, grey);
  writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
}

test('a recording replays exactly, and the gyroscope comparison finds a known delay', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'quar-recording-'));
  const file = path.join(folder, 'synthetic.zip');
  try {
    await syntheticRecording(file, { frames: 150, latency: 60 });
    const lines = [];
    const result = await replay({ file, pkg, smoothing: null, scale: null, fov: null, fovSearch: false, csv: null }, (line) => lines.push(line));
    const report = lines.join('\n');

    assert.ok(result.asRecorded);
    assert.match(report, /Matches the poses recorded on the device exactly/);

    // Frames reach the page 60 ms after the motion they show.
    assert.ok(Math.abs(-result.gyro.lag - 60) <= 20, `delay found as ${-result.gyro.lag} ms`);
    assert.ok(result.gyro.explained > 0.95, `gyroscope explains ${result.gyro.explained}`);
    // Camera X follows device X; camera Y and Z are the device's, reversed.
    const map = result.gyro.map;
    assert.ok(map[0] > 0.8 && map[4] < -0.8 && map[8] < -0.6, `axis map ${map.map((v) => v.toFixed(2))}`);
    assert.ok(Math.abs(result.gyro.ratio - 1) < 0.1, `camera/gyroscope turn ratio ${result.gyro.ratio}`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
