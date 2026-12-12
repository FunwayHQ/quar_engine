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
  assert.equal(tracker.get_smoothing(), 0); // off unless asked for
  assert.equal(tracker.get_scale(), 1.5);
  assert.ok(Math.abs(tracker.get_field_of_view() - 70) < 1e-9);
  assert.equal(tracker.gyro_status(), 'none');
  assert.equal(tracker.gyro_axis_order(), '');
  assert.ok(Number.isNaN(tracker.gyro_delay_ms()));
  assert.equal(tracker.frame_report().mode, 'first');

  tracker.set_smoothing(7);
  assert.equal(tracker.get_smoothing(), 1);
  assert.equal(tracker.set_field_of_view(500), false);
  assert.equal(tracker.set_field_of_view(72), true);
  assert.ok(Math.abs(tracker.get_field_of_view() - 72) < 1e-9);
  assert.equal(tracker.set_intrinsics(-1, 500, 320, 240), false);
  // A remembered gyroscope reading has to be one the engine could have found.
  assert.equal(tracker.set_gyro_reading('sideways', 40), false);
  assert.equal(tracker.set_gyro_reading('webkit', 900), false);
  assert.equal(tracker.set_gyro_reading('webkit', Number.NaN), false);
  assert.equal(tracker.set_gyro_reading('webkit', 40), true);
  assert.equal(tracker.gyro_status(), 'none'); // nothing to read yet
  assert.equal(tracker.get_settled_map_points().length, 0);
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

test('drift does not build up over repeated rounds of the room', () => {
  // Three rounds of the same path without a restart, as the landing page
  // runs it. The map made on the first round has to hold on the third.
  const k = intrinsics();
  const simulation = sim.createSimulation(engine.Tracker6DoFHandle);
  const frames = 450;
  const rounds = [];
  for (let round = 0; round < 3; round += 1) {
    let drift = 0;
    let rotation = 0;
    for (let i = 0; i < frames; i += 1) {
      const phase = (2 * Math.PI * i) / frames;
      const result = simulation.step(phase, round === 0 && i === 0);
      const truth = truePose(phase);
      const estimated = quaternionToMatrix(result.pose.rotation);
      const a = project(k, truth.R, truth.C, CUBE);
      const b = project(k, estimated, result.pose.translation, CUBE);
      drift += Math.hypot(a[0] - b[0], a[1] - b[1]);
      rotation += angleBetween(truth.R, estimated);
    }
    rounds.push({ drift: drift / frames, rotation: rotation / frames });
  }
  // Measured when written: about 2.5, 2.7 and 2.9 px, and 0.19, 0.24 and
  // 0.22 degrees. (Before the map, the third round was at 8.0 px and 1.7
  // degrees, and the sixth at 12.4 px.)
  const [first, , third] = rounds;
  assert.ok(third.drift < 4, `third round: ${third.drift.toFixed(1)} px`);
  assert.ok(third.drift < first.drift + 1.5, `drift grew from ${first.drift.toFixed(1)} to ${third.drift.toFixed(1)} px`);
  assert.ok(third.rotation < 0.6, `third round: ${third.rotation.toFixed(2)} degrees`);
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

test('a QR code is found, read and located', () => {
  // Codes written by an independent encoder (see tests/qr_ground_truth.rs),
  // drawn here facing the camera, 8 pixels to a module, on a grey wall.
  const lines = readFileSync(path.join(repo, 'tests', 'data', 'qr_codes.txt'), 'utf8').split('\n');
  const codes = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].startsWith('code ')) continue;
    const rows = [];
    for (let k = i + 2; lines[k] !== 'end'; k += 1) rows.push(lines[k]);
    codes.push({ header: lines[i], text: lines[i + 1].slice('text '.length), rows });
  }
  assert.ok(codes.length >= 40);

  const [width, height, module] = [640, 480, 8];
  const detector = new engine.QrDetectorHandle();
  detector.set_intrinsics(600, 600, width / 2, height / 2);
  detector.set_qr_size(0.1);
  let beyondAscii = 0;
  for (const code of codes.filter((c, index) => index % 5 === 0)) {
    const n = code.rows.length;
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    const [left, top] = [Math.round((width - n * module) / 2), Math.round((height - n * module) / 2)];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const [u, v] = [Math.floor((x - left) / module), Math.floor((y - top) / module)];
        const inside = u >= 0 && v >= 0 && u < n && v < n;
        const margin = u >= -4 && v >= -4 && u < n + 4 && v < n + 4;
        const grey = inside ? (code.rows[v][u] === '1' ? 20 : 240) : (margin ? 240 : 128);
        rgba.fill(grey, (y * width + x) * 4, (y * width + x) * 4 + 3);
      }
    }
    const found = detector.detect(rgba, width, height);
    assert.equal(found.length, 1, code.header);
    const qr = found[0];
    assert.equal(qr.decoded, true, code.header);
    assert.equal(qr.text, code.text);
    assert.match(code.header, new RegExp(`level=${qr.level} `));
    assert.equal(17 + 4 * qr.estimated_version, n);
    assert.equal(qr.tilt_measured, true);
    // Facing the camera, in the middle of the picture, n * 8 pixels across:
    // a 10 cm code seen through a 600 pixel focal length.
    assert.ok(Math.abs(qr.size_pixels - n * module) < 1, `${qr.size_pixels} px across`);
    assert.ok(Math.abs(qr.pose_tz - (0.1 * 600) / (n * module)) < 0.005, `${qr.pose_tz} m away`);
    assert.ok(Math.abs(qr.pose_qw) > 0.999, 'not turned');
    if (/[^\x00-\x7f]/.test(qr.text)) beyondAscii += 1;
  }
  assert.ok(beyondAscii > 0, 'no text beyond ASCII among the codes tried');

  // Nothing but the wall.
  const wall = new Uint8ClampedArray(width * height * 4).fill(128);
  assert.equal(detector.detect(wall, width, height).length, 0);
  detector.free();
});

/** Rotation vector (axis times angle) of a row-major rotation matrix. */
function rotationVector(m) {
  const angle = Math.acos(Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2)));
  if (angle < 1e-12) return [0, 0, 0];
  const s = angle / (2 * Math.sin(angle));
  return [(m[7] - m[5]) * s, (m[2] - m[6]) * s, (m[3] - m[1]) * s];
}

const PERIOD = 8000; // the simulated camera goes round its path in this many ms
const phaseAt = (ms) => (2 * Math.PI * ms) / PERIOD;

/**
 * What a phone's gyroscope would report at time `t` (ms) for the simulated
 * camera: degrees per second about the device's axes (X right, Y up, Z out
 * of the screen), named as the standard has it ("alpha" about Z, "beta"
 * about X, "gamma" about Y) or as WebKit has it (alpha, beta, gamma about
 * X, Y, Z).
 */
function gyroscopeAt(t, order) {
  const a = truePose(phaseAt(t - 5)).R;
  const b = truePose(phaseAt(t + 5)).R;
  const camera = rotationVector(multiply(transpose(a), b)).map((v) => (v / 0.01) * (180 / Math.PI));
  const device = [camera[0], -camera[1], -camera[2]];
  return order === 'webkit' ? device : [device[2], device[0], device[1]];
}

/**
 * Run the simulated room past a tracker for `frames` frames, with a
 * gyroscope that names its axes in `order` and frames stamped `delay` ms
 * after the motion they show. `remembered` is what the page hands the
 * tracker before the first reading, if it remembers anything.
 */
function gyroscopeSession({ order, delay, frames, remembered = null, every = 10 }) {
  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  if (remembered) assert.equal(tracker.set_gyro_reading(remembered.order, remembered.delay), true);
  const statuses = [];
  const errors = [];
  let nextReading = -300;
  for (let i = 0; i < frames; i += 1) {
    const shown = (i * 1000) / 30; // the moment the frame shows
    const stamped = shown + delay; // the time it is stamped with
    for (; nextReading <= stamped; nextReading += every) {
      const [alpha, beta, gamma] = gyroscopeAt(nextReading, order);
      tracker.push_rotation_rate(nextReading, alpha, beta, gamma, 0);
    }
    const { R, C } = truePose(phaseAt(shown));
    const pose = tracker.process_frame_at(renderer.render(R, C), SIM.width, SIM.height, stamped);
    statuses.push(tracker.gyro_status());
    errors.push(angleBetween(R, quaternionToMatrix(pose.rotation)));
  }
  return { tracker, statuses, errors, rotation: errors.reduce((sum, e) => sum + e, 0) };
}

test('the gyroscope is checked against the picture, then used', () => {
  for (const [order, delay] of [['webkit', 30], ['standard', 70]]) {
    const frames = 150;
    const { tracker, statuses, rotation } = gyroscopeSession({ order, delay, frames });
    assert.equal(statuses[0], 'checking');
    assert.equal(tracker.gyro_status(), 'used', `${order}: ${tracker.gyro_status()}, agreement ${tracker.gyro_agreement()}`);
    // A verdict takes ten frames' worth of turning at the very least.
    assert.ok(statuses.indexOf('used') >= 10, 'believed before it could have been checked');
    assert.ok(statuses.indexOf('used') <= 60, `believed only at frame ${statuses.indexOf('used')}`);
    assert.equal(tracker.gyro_axis_order(), order);
    // To within 10 ms here, where the camera turns slowly and travels as it
    // turns; the Rust tests pin the delay down to 3 ms on brisker motion.
    assert.ok(Math.abs(tracker.gyro_delay_ms() - delay) < 10, `${order}: delay found as ${tracker.gyro_delay_ms()} ms`);
    assert.ok(tracker.gyro_agreement() > 0.9);
    assert.ok(rotation / frames < 0.5, `mean rotation error ${(rotation / frames).toFixed(2)} degrees`);
    const report = tracker.frame_report();
    assert.ok(['turned', 'travelled'].includes(report.mode), report.mode);
    assert.equal(report.gyro_used, true);
    tracker.free();
  }
});

test('the gyroscope check says what it is waiting for', () => {
  // Readings a hundred times a second: frames are weighed, the gyroscope
  // comes into use, and nothing is waited for.
  const fine = gyroscopeSession({ order: 'standard', delay: 40, frames: 60 });
  assert.equal(fine.tracker.gyro_status(), 'used');
  assert.equal(fine.tracker.gyro_waiting_for(), '');
  fine.tracker.free();

  // Readings six times a second, as a page too busy with every frame to be
  // handed them gets: no verdict, and the engine says what is missing.
  const sparse = gyroscopeSession({ order: 'standard', delay: 40, frames: 60, every: 160 });
  assert.ok(sparse.statuses.every((status) => status === 'checking'), 'a verdict on readings 160 ms apart');
  assert.equal(sparse.tracker.gyro_waiting_for(), 'readings');
  sparse.tracker.free();

  // No gyroscope, and frames without their times: nothing to wait for.
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  assert.equal(tracker.gyro_waiting_for(), '');
  tracker.free();
});

test('a remembered gyroscope reading is used from the first frame, and a wrong one is dropped', () => {
  const frames = 120;
  // What the engine found on this device before, handed back by the page.
  const right = gyroscopeSession({ order: 'webkit', delay: 30, frames, remembered: { order: 'webkit', delay: 30 } });
  assert.ok(right.statuses.every((status) => status === 'used'), 'not in use throughout');
  assert.equal(right.tracker.gyro_axis_order(), 'webkit');
  assert.ok(Math.abs(right.tracker.gyro_delay_ms() - 30) < 10, `delay ${right.tracker.gyro_delay_ms()} ms`);
  assert.ok(right.rotation / frames < 0.5, `mean rotation error ${(right.rotation / frames).toFixed(2)} degrees`);
  right.tracker.free();

  // Remembered as the standard's axis order, on a browser that keeps WebKit's.
  const wrong = gyroscopeSession({ order: 'webkit', delay: 30, frames, remembered: { order: 'standard', delay: 30 } });
  assert.equal(wrong.statuses[0], 'used');
  const dropped = wrong.statuses.findIndex((status) => status !== 'used');
  assert.ok(dropped > 0 && dropped <= 45, `the wrong reading was dropped at frame ${dropped}`);
  assert.equal(wrong.tracker.gyro_status(), 'used');
  assert.equal(wrong.tracker.gyro_axis_order(), 'webkit');
  // What it got wrong while it was believed has been put right.
  const late = wrong.errors.slice(90);
  assert.ok(Math.max(...late) < 1, `orientation still ${Math.max(...late).toFixed(2)} degrees off`);
  wrong.tracker.free();
});

test('the map says which of its points are well placed', () => {
  // The simulation keeps its tracker to itself: hand it a constructor that
  // lets this test keep hold of the tracker it makes.
  let tracker = null;
  function Kept(width, height) {
    tracker = new engine.Tracker6DoFHandle(width, height);
    return tracker;
  }
  const simulation = sim.createSimulation(Kept);
  for (let i = 0; i < 450; i += 1) simulation.step((2 * Math.PI * i) / 450, i === 0);
  const all = Array.from(tracker.get_map_points());
  const settled = Array.from(tracker.get_settled_map_points());
  assert.ok(all.length >= 3 * 30, `${all.length / 3} points mapped`);
  // Few of them here: the room is six units away and the camera travels a
  // fraction of that, so most points are seen from two places only a degree
  // or two apart. (Measured when written: 9 of 142.)
  assert.ok(settled.length >= 3 * 4 && settled.length < all.length, `${settled.length / 3} of ${all.length / 3} well placed`);
  const key = (p, i) => `${p[i]},${p[i + 1]},${p[i + 2]}`;
  const known = new Set();
  for (let i = 0; i < all.length; i += 3) known.add(key(all, i));
  for (let i = 0; i < settled.length; i += 3) assert.ok(known.has(key(settled, i)));
});

/**
 * A synthetic session: the simulated room, with a gyroscope and frames that
 * reach the page a known time after the motion they show. With `fed`, the
 * tracker is given the gyroscope as the record page gives it, and the
 * recording says so reading by reading; without, it is a recording from
 * before the engine took the gyroscope.
 */
async function syntheticRecording(file, { frames, latency, fed, remembered = null }) {
  const k = intrinsics();
  const renderer = new sim.FrameRenderer(sim.makeRoom(), k);
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW); // the simulated camera's lens
  const settings = { scale: tracker.get_scale(), smoothing: tracker.get_smoothing(), fieldOfView: tracker.get_field_of_view() };
  if (fed) {
    settings.gyro = true;
    // What the page remembered of this device's gyroscope and gave the tracker.
    settings.gyroReading = remembered;
    if (remembered) assert.equal(tracker.set_gyro_reading(remembered.order, remembered.delay), true);
  }

  // The camera's true turn rate at 100 readings a second, named as the
  // standard has it, each received 2 ms after it was measured.
  const motion = [];
  for (let t = 400; t < 1000 + (frames * 1000) / 30 + 300; t += 10) {
    const [alpha, beta, gamma] = gyroscopeAt(t - 1000, 'standard');
    const sample = [t, t + 2, alpha, beta, gamma, 0, 0, 0, 0, -9.8, 0, 10];
    if (fed) sample.push(motion.length + 1, null, 0); // seq, fedTime (filled in when given), screenAngle
    motion.push(sample);
  }
  // Readings before this one went to some earlier tracker.
  const motionSeqAtStart = 20;
  let given = motionSeqAtStart;

  const grey = [];
  const log = [];
  for (let i = 0; i < frames; i += 1) {
    const captured = 1000 + (i * 1000) / 30;
    const at = captured + latency; // the page hears of a frame some time after the camera saw it
    const { R, C } = truePose(phaseAt(captured - 1000));
    const rgba = renderer.render(R, C);
    let pose;
    if (fed) {
      while (given < motion.length && motion[given][1] <= at) {
        const sample = motion[given];
        tracker.push_rotation_rate(sample[0], sample[2], sample[3], sample[4], 0);
        sample[13] = sample[0];
        given += 1;
      }
      pose = tracker.process_frame_at(rgba, SIM.width, SIM.height, at);
    } else {
      pose = tracker.process_frame(rgba, SIM.width, SIM.height);
    }
    grey.push(recording.greyFromRgba(rgba));
    log.push({
      at,
      ...(fed ? { time: at, motionSeq: given } : {}),
      pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
      points: tracker.tracked_points(),
      ms: 1,
    });
  }
  const status = tracker.gyro_status();
  tracker.free();

  const motionFields = ['eventTime', 'receivedAt', 'rateAlpha', 'rateBeta', 'rateGamma',
    'accelX', 'accelY', 'accelZ', 'gravityAccelX', 'gravityAccelY', 'gravityAccelZ', 'interval'];
  if (fed) motionFields.push('seq', 'fedTime', 'screenAngle');
  const session = {
    format: recording.RECORDING_FORMAT,
    version: fed ? recording.RECORDING_VERSION : 1,
    created: new Date().toISOString(),
    engine: engine.version(),
    processing: { width: SIM.width, height: SIM.height },
    settings,
    camera: null,
    device: { userAgent: 'synthetic' },
    frames: log,
    ...(fed ? { motionSeqAtStart } : {}),
    sensors: {
      motionFields,
      motion,
      orientationFields: ['eventTime', 'receivedAt', 'alpha', 'beta', 'gamma', 'absolute', 'compassHeading'],
      orientation: [],
      screenFields: ['at', 'angle'],
      screen: [[0, 0]],
    },
  };
  const blob = await recording.packRecording(session, grey);
  writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
  return status;
}

const replayOptions = (file, more = {}) => ({
  file, pkg, smoothing: null, scale: null, fov: null, fovSearch: false, gyro: null, slide: false, csv: null, ...more,
});

test('a recording replays exactly, and the gyroscope comparison finds a known delay', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'quar-recording-'));
  const file = path.join(folder, 'synthetic.zip');
  try {
    await syntheticRecording(file, { frames: 150, latency: 60, fed: false });
    const lines = [];
    const result = await replay(replayOptions(file), (line) => lines.push(line));
    const report = lines.join('\n');

    assert.ok(result.asRecorded);
    assert.match(report, /Matches the poses recorded on the device exactly/);
    assert.match(report, /gyroscope not given to the engine/);

    // Frames reach the page 60 ms after the motion they show.
    assert.ok(Math.abs(-result.gyro.lag - 60) <= 20, `delay found as ${-result.gyro.lag} ms`);
    assert.ok(result.gyro.explained > 0.95, `gyroscope explains ${result.gyro.explained}`);
    // Camera X follows device X; camera Y and Z are the device's, reversed.
    const map = result.gyro.map;
    assert.ok(map[0] > 0.8 && map[4] < -0.8 && map[8] < -0.6, `axis map ${map.map((v) => v.toFixed(2))}`);
    assert.ok(Math.abs(result.gyro.ratio - 1) < 0.1, `camera/gyroscope turn ratio ${result.gyro.ratio}`);

    // The same recording with the gyroscope given to the engine after all.
    const again = await replay(replayOptions(file, { gyro: true }), () => {});
    assert.equal(again.asRecorded, false);
    assert.equal(again.shown.gyroUse.status, 'used');
    assert.equal(again.shown.gyroUse.order, 'standard');
    assert.ok(Math.abs(again.shown.gyroUse.delay - 60) < 6, `delay found as ${again.shown.gyroUse.delay} ms`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a recording made with the gyroscope replays exactly, reading by reading', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'quar-recording-'));
  const file = path.join(folder, 'synthetic-gyro.zip');
  try {
    const status = await syntheticRecording(file, { frames: 150, latency: 60, fed: true });
    assert.equal(status, 'used'); // otherwise this would test nothing
    const lines = [];
    const result = await replay(replayOptions(file, { slide: true }), (line) => lines.push(line));
    const report = lines.join('\n');

    assert.ok(result.asRecorded);
    assert.match(report, /gyroscope given to the engine/);
    assert.match(report, /Matches the poses recorded on the device exactly/);
    assert.ok(result.shown.gyroUse.exact);
    assert.equal(result.shown.gyroUse.status, 'used');
    assert.equal(result.shown.gyroUse.order, 'standard');

    // Virtual objects pinned to points of the picture stay on them.
    assert.ok(result.slide.tracks >= 20, `${result.slide.tracks} points followed`);
    assert.ok(result.slide.shown.together.rms < 0.6, `objects shift by ${result.slide.shown.together.rms} px per frame`);

    // Without the gyroscope the poses differ, and the replay says why.
    const without = [];
    const camera = await replay(replayOptions(file, { gyro: false }), (line) => without.push(line));
    assert.equal(camera.asRecorded, false);
    assert.match(without.join('\n'), /Settings differ from the recording/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a recording made with a remembered gyroscope reading replays exactly', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'quar-recording-'));
  const file = path.join(folder, 'synthetic-remembered.zip');
  try {
    // Frames are stamped 60 ms late; the page remembered 55 from last time.
    const remembered = { order: 'standard', delay: 55 };
    const status = await syntheticRecording(file, { frames: 120, latency: 60, fed: true, remembered });
    assert.equal(status, 'used');
    const lines = [];
    const result = await replay(replayOptions(file), (line) => lines.push(line));
    const report = lines.join('\n');

    assert.ok(result.asRecorded);
    assert.match(report, /read from the start as remembered: standard order, 55 ms/);
    assert.match(report, /Matches the poses recorded on the device exactly/);
    // In use from the first frame, and never out of it.
    assert.equal(result.shown.gyroUse.usedFrom, 0);
    assert.equal(result.shown.gyroUse.usedFrames, 120);
    assert.equal(result.shown.gyroUse.order, 'standard');

    // Asked to work the reading out afresh, the replay differs, says why,
    // and comes to the same axis order by itself a little later.
    const afresh = [];
    const fresh = await replay(replayOptions(file, { gyroReading: null }), (line) => afresh.push(line));
    assert.equal(fresh.asRecorded, false);
    assert.match(afresh.join('\n'), /Settings differ from the recording/);
    assert.ok(fresh.shown.gyroUse.usedFrom > 0);
    assert.equal(fresh.shown.gyroUse.status, 'used');
    assert.equal(fresh.shown.gyroUse.order, 'standard');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
