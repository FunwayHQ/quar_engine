#!/usr/bin/env node
/**
 * Replay a recorded tracking session through the engine.
 *
 *   node tools/replay.mjs <recording.zip> [options]
 *
 *   --pkg <dir>         engine build to use (default: docs/pkg)
 *   --smoothing <0..1>  smoothing to replay with (default: as recorded)
 *   --scale <number>    scene distance to replay with (default: as recorded)
 *   --fov <degrees>     field of view to replay with (default: as recorded)
 *   --find-lens         let the engine find the lens itself, as a session does
 *                       where the page gives none
 *   --fov-search        replay with a range of fields of view and report
 *                       which one fits the recording
 *   --gyro <on|off>     give the engine the recorded gyroscope readings, or
 *                       withhold them (default: as on the device)
 *   --gyro-reading <none|order:ms>
 *                       how the engine is told to read the gyroscope from the
 *                       start: "none" has it work that out from the picture,
 *                       "webkit:38" gives it an axis order and a delay
 *                       (default: as the page did, which gives it what it
 *                       remembered from an earlier session, if anything)
 *   --metres <on|off>   give the engine the recorded accelerometer readings,
 *                       with which it puts its world in metres, or withhold
 *                       them (default: as on the device; recordings made
 *                       before the engine took them did not give them)
 *                       (QUAR_METRES=1 lists what they say, second by second)
 *   --code-size <cm>    a QR code of this width (in centimetres, from the
 *                       outer edge of one corner square to the other's) was
 *                       in view: read it in every frame with the engine's QR
 *                       reader, and set the engine's distances against it
 *                       (the code's width in the engine's world, and the
 *                       camera's distance to it); the sheet to print is
 *                       docs/assets/quar-measuring-sheet.svg
 *                       (QUAR_CODE_FRAMES=1 lists every frame)
 *   --slide             measure how far a virtual object would slide against
 *                       the picture (takes a few seconds)
 *   --surfaces          list the floors, table tops and walls the engine
 *                       finds in its map, and say what the middle of the
 *                       picture (where the demos draw their ring) lands on
 *                       (QUAR_SURFACE_FRAMES=1 lists every frame; --floor is
 *                       the older name for this)
 *   --held              hang things on the engine's anchors all over the
 *                       picture as it runs, as a page does, and report how
 *                       they move against it, with corrections eased and
 *                       without
 *   --from <frames>     leave out that many frames at the start: a change to
 *                       the tracking is judged over several starts, not one
 *   --csv <file>        write per-frame results as CSV
 *
 * A recording (made with docs/record.html) holds the exact grey frames the
 * engine was given, and which gyroscope readings it had been given before
 * each of them, so the replay is bit-identical to the session: with the
 * recorded settings and the same engine build it must reproduce the recorded
 * poses exactly, and it says so. It then reports how steady the pose is and,
 * where the phone's gyroscope was recorded, how the camera's idea of rotation
 * compares with it: the delay between the two, in which order the device
 * names its gyroscope axes, and how far the camera's turn is from the
 * gyroscope's frame by frame. --fov-search finds the camera's field of view.
 *
 * --slide is the measure closest to what a person sees. Points of the
 * picture are followed from frame to frame by their appearance alone, and a
 * virtual object is pinned to each. The report says how far the engine's
 * poses would let those objects drift from their points, and how much they
 * would shake against them.
 *
 * No dependencies beyond Node itself.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

// ------------------------------------------------------------------- zip

/** Read a zip file's entries: `Map<name, Uint8Array>` decoded on demand. */
export function readZip(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let end = buffer.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('Not a zip file (no end record).');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Damaged zip directory.');
    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const offset = view.getUint32(at + 42, true);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    entries.set(name, () => {
      const dataAt = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
      const data = buffer.subarray(dataAt, dataAt + compressedSize);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data);
      throw new Error(`Unsupported compression method ${method} for ${name}.`);
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Pixels of a binary PGM file. */
export function readPgm(file) {
  // "P5\n<width> <height>\n255\n" then the pixels.
  let at = 0;
  const token = () => {
    while (file[at] === 0x20 || file[at] === 0x0a || file[at] === 0x0d || file[at] === 0x09) at += 1;
    const start = at;
    while (at < file.length && file[at] > 0x20) at += 1;
    return Buffer.from(file.subarray(start, at)).toString('ascii');
  };
  if (token() !== 'P5') throw new Error('Frame is not a binary PGM image.');
  const width = Number(token());
  const height = Number(token());
  token(); // maximum grey value
  at += 1; // the single whitespace after it
  return { width, height, grey: file.subarray(at, at + width * height) };
}

// ------------------------------------------------------------------ maths

function quaternionToMatrix(q) {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

/** a^T b for row-major 3x3 matrices. */
function relative(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) r[i * 3 + j] = a[i] * b[j] + a[3 + i] * b[3 + j] + a[6 + i] * b[6 + j];
  }
  return r;
}

/** Rotation vector (axis times angle, radians) of a rotation matrix. */
function rotationVector(m) {
  const angle = Math.acos(Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2)));
  if (angle < 1e-9) return [0, 0, 0];
  const k = angle / (2 * Math.sin(angle));
  return [(m[7] - m[5]) * k, (m[2] - m[6]) * k, (m[3] - m[1]) * k];
}

const degrees = (radians) => (radians * 180) / Math.PI;
const norm = (v) => Math.hypot(v[0], v[1], v[2]);

function percentile(values, p) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function rms(values) {
  return values.length ? Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length) : NaN;
}

function correlation(a, b) {
  const n = a.length;
  if (n < 3) return NaN;
  const meanA = a.reduce((s, v) => s + v, 0) / n;
  const meanB = b.reduce((s, v) => s + v, 0) / n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i += 1) {
    ab += (a[i] - meanA) * (b[i] - meanB);
    aa += (a[i] - meanA) ** 2;
    bb += (b[i] - meanB) ** 2;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : NaN;
}

// ----------------------------------------------------------------- replay

/**
 * Which motion readings (gyroscope and accelerometer, one `devicemotion`
 * event each) the engine is to be given before each frame, and the time each
 * frame is to be given with.
 *
 * A recording made with the gyroscope in use says exactly which readings the
 * engine had received before each frame (`motionSeq`), and that is repeated.
 * For older recordings the readings are given as they would have arrived:
 * every reading the page had received by the time it processed the frame.
 * A reading's rates are null where the browser gave none, and its
 * accelerations NaN.
 */
function motionPlan(session) {
  const sensors = session.sensors;
  if (!sensors || !sensors.motion || !sensors.motion.length) return null;
  const f = Object.fromEntries(sensors.motionFields.map((name, i) => [name, i]));
  const exact = 'seq' in f && 'fedTime' in f && session.frames.every((frame) => typeof frame.motionSeq === 'number');
  const screen = sensors.screen || [];
  const angleAt = (at) => {
    let angle = screen.length ? screen[0][1] : 0;
    for (const [time, value] of screen) if (time <= at) angle = value;
    return angle;
  };
  const number = (value) => (typeof value === 'number' ? value : Number.NaN);
  const readings = [];
  for (const sample of sensors.motion) {
    const [alpha, beta, gamma] = [sample[f.rateAlpha], sample[f.rateBeta], sample[f.rateGamma]];
    const rates = alpha !== null && beta !== null && gamma !== null;
    const acceleration = ['accelX', 'accelY', 'accelZ', 'gravityAccelX', 'gravityAccelY', 'gravityAccelZ']
      .map((name) => (name in f ? number(sample[f[name]]) : Number.NaN));
    if (exact) {
      if (sample[f.fedTime] === null) continue;
      readings.push({ seq: sample[f.seq], arrived: sample[f.receivedAt], t: sample[f.fedTime], rates, alpha, beta, gamma, acceleration, angle: sample[f.screenAngle] });
    } else {
      // The event's own time where it is on the page's clock, as the demos decide it.
      const t = Math.abs(sample[f.eventTime] - sample[f.receivedAt]) < 1000 ? sample[f.eventTime] : sample[f.receivedAt];
      readings.push({ arrived: sample[f.receivedAt], t, rates, alpha, beta, gamma, acceleration, angle: angleAt(sample[f.receivedAt]) });
    }
  }
  const before = [];
  const times = [];
  let next = 0;
  if (exact) {
    while (next < readings.length && readings[next].seq <= session.motionSeqAtStart) next += 1;
  }
  for (const frame of session.frames) {
    const list = [];
    const arrivedBy = exact ? frame.motionSeq : frame.calledAt;
    while (next < readings.length && (exact ? readings[next].seq : readings[next].arrived) <= arrivedBy) {
      list.push(readings[next]);
      next += 1;
    }
    before.push(list);
    times.push(exact ? (frame.time ?? null) : (typeof frame.captureTime === 'number' ? frame.captureTime : frame.calledAt));
  }
  return { before, times, exact };
}

/**
 * Which readings of the orientation sensor the engine is given before each
 * frame: `{ before }`, a list per frame, or null if the recording has none.
 * The engine learns which way is up from them. A recording that notes what
 * the engine had been given before each frame (`orientationSeq`) is
 * followed to the letter; an older one is given every reading the page had
 * received by the time it processed the frame.
 */
function orientationPlan(session) {
  const sensors = session.sensors;
  if (!sensors || !sensors.orientation || !sensors.orientation.length) return null;
  const f = Object.fromEntries((sensors.orientationFields || []).map((name, i) => [name, i]));
  if (!('beta' in f) || !('gamma' in f) || !('receivedAt' in f)) return null;
  const exact = 'seq' in f && 'fedTime' in f && session.frames.every((frame) => typeof frame.orientationSeq === 'number');
  const screen = sensors.screen || [];
  const angleAt = (at) => {
    let angle = screen.length ? screen[0][1] : 0;
    for (const [time, value] of screen) if (time <= at) angle = value;
    return angle;
  };
  const number = (value) => (typeof value === 'number' ? value : Number.NaN);
  const readings = sensors.orientation
    // Of a recording that says so, only the readings the engine was given.
    .filter((row) => !exact || row[f.fedTime] !== null)
    .map((row) => ({
      seq: exact ? row[f.seq] : 0,
      arrived: row[f.receivedAt],
      after: 'motionSeq' in f ? row[f.motionSeq] : null,
      t: exact ? row[f.fedTime] : row[f.receivedAt],
      alpha: number(row[f.alpha]),
      beta: number(row[f.beta]),
      gamma: number(row[f.gamma]),
      angle: exact ? row[f.screenAngle] : angleAt(row[f.receivedAt]),
    }));
  const before = [];
  let next = 0;
  if (exact) {
    while (next < readings.length && readings[next].seq <= (session.orientationSeqAtStart ?? 0)) next += 1;
  }
  for (const frame of session.frames) {
    const list = [];
    const arrivedBy = exact ? frame.orientationSeq : (frame.calledAt ?? frame.at);
    while (next < readings.length && (exact ? readings[next].seq : readings[next].arrived) <= arrivedBy) {
      list.push(readings[next]);
      next += 1;
    }
    before.push(list);
  }
  return { before, exact };
}

/** A focal length in pixels, of a field of view along the longer side. */
const focalOf = (fieldOfView, width, height) => Math.max(width, height) / 2 / Math.tan((fieldOfView * Math.PI) / 360);

/** Run the frames of a recording through a fresh tracker. */
function run(engine, session, frameFiles, { smoothing, scale, fieldOfView, gyro = false, gyroReading = null, metres = false, findsTheLens = false, begin = null, each = null }) {
  const { width, height } = session.processing;
  const tracker = new engine.Tracker6DoFHandle(width, height);
  const plan = gyro || metres ? motionPlan(session) : null;
  if (metres && typeof tracker.push_acceleration !== 'function') {
    throw new Error('This engine build does not take accelerometer readings. Use --metres off, or a newer build (--pkg).');
  }
  // The orientation sensor's readings are handed over whenever the recording
  // has them and the engine takes them, among the motion sensor's in the
  // order they came: where the recording does not say it, by their times.
  const tilt = typeof tracker.push_orientation === 'function' ? orientationPlan(session) : null;
  if (plan && gyro && typeof tracker.push_rotation_rate !== 'function') {
    throw new Error('This engine build does not take gyroscope readings. Use --gyro off, or a newer build (--pkg).');
  }
  // A reading of the gyroscope remembered from an earlier session, as the
  // page gave it to the tracker it made.
  if (plan && gyro && gyroReading) {
    if (typeof tracker.set_gyro_reading !== 'function' || !tracker.set_gyro_reading(gyroReading.order, gyroReading.delay)) {
      throw new Error('This engine build does not take a remembered gyroscope reading (or not this one). Use --gyro-reading none, or a newer build (--pkg).');
    }
  }
  // Only touch the field of view when it really differs: setting it again,
  // even to the same number, recomputes the focal length and the result can
  // differ in the last bit, which is enough to break an exact replay.
  if (fieldOfView && Math.abs(tracker.get_field_of_view() - fieldOfView) > 1e-6
    && !tracker.set_field_of_view(fieldOfView)) {
    throw new Error(`Field of view ${fieldOfView} is out of range.`);
  }
  if (findsTheLens) {
    if (typeof tracker.lens_doubt !== 'function') throw new Error('This engine build does not find the lens. Leave out --find-lens, or use a newer build (--pkg).');
    tracker.set_finding_the_lens(0.05);
  }
  tracker.set_scale(scale);
  tracker.set_smoothing(smoothing);
  if (begin) begin(tracker);
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  const results = [];
  let total = 0;
  // How many times larger the world has been made since the first frame
  // (the engine putting it in metres).
  let worldScale = 1;
  for (const file of frameFiles) {
    const { grey } = readPgm(file());
    for (let i = 0, o = 0; i < grey.length; i += 1, o += 4) {
      rgba[o] = grey[i];
      rgba[o + 1] = grey[i];
      rgba[o + 2] = grey[i];
    }
    const index = results.length;
    const began = performance.now();
    const turns = tilt ? [...tilt.before[index]] : [];
    const turned = (r) => tracker.push_orientation(r.t, r.alpha, r.beta, r.gamma, r.angle);
    if (plan) {
      for (const r of plan.before[index]) {
        while (turns.length && (turns[0].after !== null && r.seq ? turns[0].after < r.seq : turns[0].arrived < r.arrived)) turned(turns.shift());
        if (gyro && r.rates) tracker.push_rotation_rate(r.t, r.alpha, r.beta, r.gamma, r.angle);
        // As the pages do: an event with nothing of the accelerometer in it is not handed over.
        if (metres && r.acceleration.some((v) => !Number.isNaN(v))) tracker.push_acceleration(r.t, ...r.acceleration, r.angle);
      }
    }
    turns.forEach(turned);
    const pose = plan && plan.times[index] !== null
      ? tracker.process_frame_at(rgba, width, height, plan.times[index])
      : tracker.process_frame(rgba, width, height);
    total += performance.now() - began;
    if (each) each(tracker, index, pose);
    const report = typeof tracker.frame_report === 'function' ? tracker.frame_report() : null;
    if (report && report.metres_applied > 0) worldScale *= report.metres_applied;
    results.push({
      pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
      points: tracker.tracked_points(),
      gyro: plan ? tracker.gyro_status() : 'none',
      report,
      worldScale,
      // The lens this frame is drawn through, where the engine may change it.
      focal: findsTheLens ? focalOf(tracker.get_field_of_view(), width, height) : null,
      up: typeof tracker.get_up === 'function' ? Array.from(tracker.get_up()) : null,
      surfaces: typeof tracker.surface_count === 'function' ? tracker.surface_count() : null,
      units: typeof tracker.units === 'function' ? tracker.units() : 'assumed',
      scale: tracker.get_scale(),
      perUnit: typeof tracker.metres_per_unit === 'function' ? tracker.metres_per_unit() : NaN,
    });
  }
  const metresUse = metres ? {
    units: tracker.units(),
    waiting: tracker.metres_waiting_for(),
    progress: tracker.metres_progress(),
    perUnit: tracker.metres_per_unit(),
    // Where the accelerometer was found to sit from the camera (an engine
    // from before 2026-12-19 does not say).
    lever: typeof tracker.metres_lever === 'function' ? Array.from(tracker.metres_lever()) : null,
  } : null;
  const gyroUse = plan && gyro ? {
    status: tracker.gyro_status(),
    order: tracker.gyro_axis_order(),
    delay: tracker.gyro_delay_ms(),
    agreement: tracker.gyro_agreement(),
    usedFrom: results.findIndex((r) => r.gyro === 'used'),
    usedFrames: results.filter((r) => r.gyro === 'used').length,
    exact: plan.exact,
  } : null;
  const lensFound = findsTheLens ? { fieldOfView: tracker.lens_doubt() > 0 ? tracker.get_field_of_view() : NaN, doubt: tracker.lens_doubt(), from: results.findIndex((r) => r.focal !== results[0].focal) } : null;
  tracker.free();
  return { results, lensFound, msPerFrame: total / Math.max(1, frameFiles.length), gyroUse, metresUse, tiltExact: tilt ? tilt.exact : false };
}

/**
 * How far a replay's idea of "up", and its count of surfaces, are from what
 * the device noted frame by frame: `{ frames, worst, surfaces }` (frames
 * compared, the largest difference in a component of "up", frames with a
 * different number of surfaces), or null if the recording noted neither.
 */
function upDifference(results, frames) {
  let compared = 0;
  let worst = 0;
  let surfaces = 0;
  for (let i = 0; i < frames.length; i += 1) {
    const there = frames[i].up;
    const here = results[i].up;
    if (!Array.isArray(there) || !here) continue;
    compared += 1;
    for (let k = 0; k < 3; k += 1) worst = Math.max(worst, Math.abs(there[k] - here[k]));
    if (typeof frames[i].surfaces === 'number' && results[i].surfaces !== frames[i].surfaces) surfaces += 1;
  }
  return compared ? { frames: compared, worst, surfaces } : null;
}

/** Largest difference between two pose sequences, component by component. */
function poseDifference(a, b) {
  let worst = 0;
  let missing = 0;
  for (let i = 0; i < a.length; i += 1) {
    const p = a[i].pose;
    const q = b[i].pose;
    if (!p || !q) {
      if (p !== q) missing += 1;
      continue;
    }
    for (let k = 0; k < 4; k += 1) worst = Math.max(worst, Math.abs(p.rotation[k] - q.rotation[k]));
    for (let k = 0; k < 3; k += 1) worst = Math.max(worst, Math.abs(p.translation[k] - q.translation[k]));
  }
  return { worst, missing };
}

/** How unsteady a pose sequence is: change of the per-frame turn, in degrees. */
function shake(results) {
  const turns = [];
  for (let i = 1; i < results.length; i += 1) {
    const a = results[i - 1].pose;
    const b = results[i].pose;
    if (!a || !b) continue;
    turns.push(rotationVector(relative(quaternionToMatrix(a.rotation), quaternionToMatrix(b.rotation))));
  }
  const changes = [];
  for (let i = 1; i < turns.length; i += 1) {
    changes.push(degrees(norm([turns[i][0] - turns[i - 1][0], turns[i][1] - turns[i - 1][1], turns[i][2] - turns[i - 1][2]])));
  }
  return rms(changes);
}

// -------------------------------------------------------------- gyroscope

/** Frames over which turns are compared: about a third of a second, long
 *  enough for a real turn to rise well above the per-frame noise. */
const WINDOW = 10;

function multiply(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  }
  return r;
}

/** Rotation matrix of a rotation vector (Rodrigues). */
function rotationOf(v) {
  const angle = norm(v);
  if (angle < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [x, y, z] = v.map((c) => c / angle);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
}

/**
 * Which rotation the browser's three rate fields describe.
 *
 * The standard says "alpha" is the rate about the device's Z axis (out of the
 * screen), "beta" about X (to the right edge) and "gamma" about Y (to the top
 * edge). WebKit, and so every browser on an iPhone, reports them in plain
 * X, Y, Z order instead. Which one a recording uses is decided from the
 * recording itself: the order under which the gyroscope agrees with the
 * camera.
 */
const AXIS_ORDERS = {
  standard: { label: 'the standard order (alpha about Z, beta about X, gamma about Y)', pick: ([alpha, beta, gamma]) => [beta, gamma, alpha] },
  webkit: { label: 'WebKit\'s order (alpha about X, beta about Y, gamma about Z)', pick: ([alpha, beta, gamma]) => [alpha, beta, gamma] },
};

/**
 * The recorded gyroscope readings: time, and the three rates as reported
 * (alpha, beta, gamma) converted to radians per second.
 */
function gyroSamples(sensors) {
  const f = Object.fromEntries(sensors.motionFields.map((name, i) => [name, i]));
  const samples = sensors.motion
    .filter((s) => s[f.rateAlpha] !== null && s[f.rateBeta] !== null && s[f.rateGamma] !== null)
    .map((s) => ({
      eventTime: s[f.eventTime],
      receivedAt: s[f.receivedAt],
      reported: [s[f.rateAlpha], s[f.rateBeta], s[f.rateGamma]].map((v) => (v * Math.PI) / 180),
    }));
  // Event times are usable when they are on the page's clock, as they should be.
  const gaps = samples.map((s) => Math.abs(s.eventTime - s.receivedAt));
  const sameClock = samples.length > 0 && percentile(gaps, 0.5) < 1000;
  for (const s of samples) s.t = sameClock ? s.eventTime : s.receivedAt;
  samples.sort((a, b) => a.t - b.t);
  return { samples, clock: sameClock ? 'event times' : 'receipt times' };
}

/** The samples with their rates as device-axis vectors (X, Y, Z), for one axis order. */
function inDeviceAxes(samples, order) {
  return samples.map((s) => ({ t: s.t, rate: AXIS_ORDERS[order].pick(s.reported) }));
}

/**
 * The turn the gyroscope measured between two times, as a rotation vector in
 * device axes: its rates integrated sample by sample. Null when the readings
 * do not cover the interval.
 */
function gyroTurn(samples, from, to, cursor) {
  let i = cursor.value;
  while (i > 0 && samples[i - 1].t > from) i -= 1;
  while (i < samples.length - 1 && samples[i + 1].t <= from) i += 1;
  cursor.value = i;
  if (samples[i].t > from || samples[samples.length - 1].t < to) return null;
  let turn = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let t = from;
  for (let j = i; j < samples.length && t < to; j += 1) {
    const until = j + 1 < samples.length ? Math.min(samples[j + 1].t, to) : to;
    const dt = (until - t) / 1000;
    if (dt > 0) turn = multiply(turn, rotationOf(samples[j].rate.map((v) => v * dt)));
    t = until;
  }
  return rotationVector(turn);
}

/** The camera's turn over each window of frames, in its own axes, with the window's times. */
function cameraTurns(results, frames) {
  const turns = [];
  for (let i = 0; i + WINDOW < results.length; i += 2) {
    const a = results[i].pose;
    const b = results[i + WINDOW].pose;
    if (!a || !b) continue;
    turns.push({
      from: frames[i].at,
      to: frames[i + WINDOW].at,
      turn: rotationVector(relative(quaternionToMatrix(a.rotation), quaternionToMatrix(b.rotation))),
    });
  }
  return turns;
}

/** Pair camera turns with gyroscope turns over the same windows moved by `lag` ms. */
function pairTurns(turns, samples, lag) {
  const pairs = [];
  const cursor = { value: 0 };
  for (const c of turns) {
    const g = gyroTurn(samples, c.from + lag, c.to + lag, cursor);
    if (g) pairs.push({ camera: c.turn, gyro: g });
  }
  return pairs;
}

/** Inverse of a 3x3 matrix given as rows; null if singular. */
function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-18) return null;
  return [
    (e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det,
    (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det,
    (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det,
  ];
}

/**
 * Best linear map from gyroscope turns (device axes) to camera turns, and
 * the share of the camera's turning it explains (1 = all of it). No
 * assumption is made about how the two sets of axes correspond.
 */
function fitAxes(pairs) {
  const cg = new Array(9).fill(0);
  const gg = new Array(9).fill(0);
  let total = 0;
  for (const { camera, gyro } of pairs) {
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        cg[i * 3 + j] += camera[i] * gyro[j];
        gg[i * 3 + j] += gyro[i] * gyro[j];
      }
      total += camera[i] * camera[i];
    }
  }
  // A little regularisation, for sessions that never turned about one axis.
  const ridge = 1e-4 * (gg[0] + gg[4] + gg[8]) + 1e-12;
  gg[0] += ridge;
  gg[4] += ridge;
  gg[8] += ridge;
  const inverse = invert3(gg);
  if (!inverse || total <= 0) return null;
  const map = multiply(cg, inverse);
  let left = 0;
  for (const { camera, gyro } of pairs) {
    for (let i = 0; i < 3; i += 1) {
      const predicted = map[i * 3] * gyro[0] + map[i * 3 + 1] * gyro[1] + map[i * 3 + 2] * gyro[2];
      left += (camera[i] - predicted) ** 2;
    }
  }
  return { map, explained: 1 - left / total };
}

function screenAngleDuring(sensors) {
  const angles = sensors.screen.map((s) => s[1]);
  return angles.length ? angles[angles.length - 1] : 0;
}

/** Device axes to camera axes for the rear camera, with the screen turned by `angle` degrees. */
function deviceToCamera(v, angle) {
  const a = (angle * Math.PI) / 180;
  const sx = v[0] * Math.cos(a) - v[1] * Math.sin(a);
  const sy = v[0] * Math.sin(a) + v[1] * Math.cos(a);
  // Screen axes are X right, Y up, Z towards the viewer; the camera's are
  // X right, Y down, Z forward (away from the viewer).
  return [sx, -sy, -v[2]];
}

/** Share of the camera's turning that the gyroscope, mapped as the demos map it, accounts for. */
function agreement(pairs, angle) {
  let left = 0;
  let total = 0;
  for (const { camera, gyro } of pairs) {
    const mapped = deviceToCamera(gyro, angle);
    for (let k = 0; k < 3; k += 1) {
      left += (camera[k] - mapped[k]) ** 2;
      total += camera[k] ** 2;
    }
  }
  return total > 0 ? 1 - left / total : -Infinity;
}

/**
 * Compare the camera's turning with the gyroscope's. Returns null when the
 * session has no usable gyroscope readings.
 *
 * `order` is how the device names its gyroscope axes (see AXIS_ORDERS).
 * `lag` is the shift, in ms, that lines the gyroscope up with the frames
 * (negative: a frame reaches the page some time after the motion it shows).
 * `ratio` is camera turn over gyroscope turn on the pan and tilt axes, which
 * equals true focal length over assumed focal length. `frameError` is how far
 * the camera's turn from one frame to the next is from the gyroscope's, in
 * degrees, and `drift` how far the two orientations are apart by the end.
 */
function gyroscopeComparison(session, results) {
  const { samples, clock } = gyroSamples(session.sensors);
  if (samples.length < 20) return null;
  const angle = screenAngleDuring(session.sensors);
  const turns = cameraTurns(results, session.frames);

  let best = null;
  for (const order of Object.keys(AXIS_ORDERS)) {
    const device = inDeviceAxes(samples, order);
    for (let lag = -300; lag <= 150; lag += 5) {
      const pairs = pairTurns(turns, device, lag);
      if (pairs.length < 8) continue;
      const score = agreement(pairs, angle);
      if (!best || score > best.score) best = { order, lag, pairs, score, device };
    }
  }
  if (!best) return null;
  const fit = fitAxes(best.pairs);

  const axes = [];
  for (let k = 0; k < 3; k += 1) {
    const g = best.pairs.map((p) => deviceToCamera(p.gyro, angle)[k]);
    const c = best.pairs.map((p) => p.camera[k]);
    const energy = g.reduce((sum, v) => sum + v * v, 0);
    axes.push({
      correlation: correlation(c, g),
      slope: energy > 0 ? g.reduce((sum, v, i) => sum + v * c[i], 0) / energy : NaN,
      energy,
    });
  }
  const panTilt = axes.slice(0, 2).filter((a) => a.slope > 0 && a.energy > 0);
  const ratio = panTilt.length
    ? panTilt.reduce((sum, a) => sum + a.slope * a.energy, 0) / panTilt.reduce((sum, a) => sum + a.energy, 0)
    : null;

  // Frame by frame: the camera's turn against the gyroscope's over the same
  // interval, and the two orientations side by side from the first frame on.
  const frames = session.frames;
  const cursor = { value: 0 };
  const frameErrors = [];
  let gyroOrientation = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let drift = 0;
  let worstDrift = 0;
  let start = null;
  for (let i = 1; i < results.length; i += 1) {
    const a = results[i - 1].pose;
    const b = results[i].pose;
    if (!a || !b) continue;
    const g = gyroTurn(best.device, frames[i - 1].at + best.lag, frames[i].at + best.lag, cursor);
    if (!g) continue;
    const gyroInCamera = deviceToCamera(g, angle);
    const cameraTurn = rotationVector(relative(quaternionToMatrix(a.rotation), quaternionToMatrix(b.rotation)));
    frameErrors.push(degrees(norm([cameraTurn[0] - gyroInCamera[0], cameraTurn[1] - gyroInCamera[1], cameraTurn[2] - gyroInCamera[2]])));
    if (!start) start = quaternionToMatrix(a.rotation);
    gyroOrientation = multiply(gyroOrientation, rotationOf(gyroInCamera));
    const cameraSinceStart = relative(start, quaternionToMatrix(b.rotation));
    drift = degrees(norm(rotationVector(relative(gyroOrientation, cameraSinceStart))));
    worstDrift = Math.max(worstDrift, drift);
  }

  const span = (samples[samples.length - 1].t - samples[0].t) / 1000;
  return {
    clock,
    order: best.order,
    readings: samples.length,
    perSecond: samples.length / span,
    turning: rms(best.pairs.map((p) => degrees(norm(p.gyro)))) / (WINDOW / 30),
    lag: best.lag,
    explained: best.score,
    map: fit ? fit.map : null,
    angle,
    axes,
    ratio,
    frameError: { typical: percentile(frameErrors, 0.5), rms: rms(frameErrors), worst: Math.max(...frameErrors) },
    drift: { end: drift, worst: worstDrift },
  };
}

function reportGyroscope(session, comparison, assumedFieldOfView, log) {
  if (!comparison) {
    log('\nGyroscope: not recorded (no rotation-rate readings in this session).');
    return;
  }
  const c = comparison;
  log(`\nGyroscope: ${c.readings} readings (${c.perSecond.toFixed(0)} per second), timed by ${c.clock}.`);
  log(`  Typical turn rate in this session: about ${c.turning.toFixed(0)} degrees per second.`);
  if (c.turning < 3) {
    log('  The phone hardly turned, so the field of view and the delay cannot be read from this session.');
  } else {
    log(`  This device reports its gyroscope axes in ${AXIS_ORDERS[c.order].label}.`);
    log(`  Mapped as the demos map it (screen turned ${c.angle} degrees), the gyroscope accounts for ${(c.explained * 100).toFixed(0)}% of the`);
    log(`  camera's turning when frames are taken to reach the page ${-c.lag} ms after the motion they show.`);
    c.axes.forEach((axis, k) => {
      const share = Number.isNaN(axis.slope) ? 'n/a' : `${(axis.slope * 100).toFixed(0)}%`;
      const name = ['tilt (about X)', 'pan (about Y)', 'roll (about Z)'][k];
      log(`    ${name}: correlation ${axis.correlation.toFixed(2)}, camera reports ${share} of the gyroscope's turn`);
    });
    if (c.ratio && Math.abs(c.ratio - 1) > 0.04) {
      // With the right lens the camera reports the gyroscope's turn. How far
      // off it is does not say which way the lens is wrong (a tracker working
      // with the wrong lens does not simply scale its answer), so search.
      log(`  The camera does not report the gyroscope's turn, so the assumed field of view (${assumedFieldOfView.toFixed(0)} degrees) is probably`);
      log('  wrong for this camera. Run again with --fov-search to find it.');
    }
  }
  // The gyroscope is steady over a few seconds, so it shows the camera's errors.
  log(`  Camera against gyroscope, frame to frame: typically ${c.frameError.typical.toFixed(2)} degrees apart (rms ${c.frameError.rms.toFixed(2)}, worst ${c.frameError.worst.toFixed(1)}).`);
  log(`  Orientation since the first frame: ${c.drift.end.toFixed(1)} degrees apart at the end, ${c.drift.worst.toFixed(1)} at worst.`);
}

/** Replay with a range of fields of view and report which fits. */
function searchFieldOfView(engine, session, frameFiles, settings, log) {
  log('\nField of view search (unsmoothed replay at each value):');
  log('   degrees   unsteadiness   gyroscope explains   camera/gyroscope turn   error per frame (degrees rms)');
  const rows = [];
  for (let fieldOfView = 45; fieldOfView <= 85; fieldOfView += 2.5) {
    const { results } = run(engine, session, frameFiles, { ...settings, smoothing: 0, fieldOfView });
    const comparison = session.sensors && session.sensors.motion ? gyroscopeComparison(session, results) : null;
    const row = {
      fieldOfView,
      shake: shake(results),
      explained: comparison ? comparison.explained : null,
      ratio: comparison ? comparison.ratio : null,
      frameError: comparison ? comparison.frameError.rms : null,
    };
    rows.push(row);
    log(`   ${fieldOfView.toFixed(1).padStart(7)}   ${row.shake.toFixed(3).padStart(12)}   ${row.explained === null ? '               n/a' : `${(row.explained * 100).toFixed(0).padStart(17)}%`}   ${row.ratio ? `${(row.ratio * 100).toFixed(0).padStart(20)}%` : '                  n/a'}   ${row.frameError === null ? '   n/a' : row.frameError.toFixed(3).padStart(6)}`);
  }
  const steadiest = rows.reduce((a, b) => (b.shake < a.shake ? b : a));
  log(`  Steadiest at ${steadiest.fieldOfView} degrees.`);
  const withGyro = rows.filter((r) => r.explained !== null);
  if (withGyro.length) {
    const bestFit = withGyro.reduce((a, b) => (b.explained > a.explained ? b : a));
    log(`  Gyroscope and camera agree best at ${bestFit.fieldOfView} degrees (${(bestFit.explained * 100).toFixed(0)}% accounted for).`);
    const closest = withGyro.reduce((a, b) => (b.frameError < a.frameError ? b : a));
    log(`  Camera closest to the gyroscope frame to frame at ${closest.fieldOfView} degrees (${closest.frameError.toFixed(3)} degrees rms).`);
    // Where the camera reports exactly the gyroscope's turn, the assumed lens is the true one.
    for (let i = 1; i < withGyro.length; i += 1) {
      const a = withGyro[i - 1];
      const b = withGyro[i];
      if (a.ratio && b.ratio && (a.ratio - 1) * (b.ratio - 1) <= 0 && a.ratio !== b.ratio) {
        const crossing = a.fieldOfView + ((1 - a.ratio) / (b.ratio - a.ratio)) * (b.fieldOfView - a.fieldOfView);
        log(`  Camera and gyroscope report the same turn at about ${crossing.toFixed(1)} degrees.`);
      }
    }
  }
  return rows;
}

// ------------------------------------------------- sliding against the picture

/** Half the side of the patch a point of the picture is recognised by. */
const PATCH = 10;

/** How many frames apart new points are picked. */
const PICK_EVERY = 20;

/** Corner strength (smaller eigenvalue of the gradient matrix over a 7x7 window) at every pixel. */
function cornerStrength(grey, width, height) {
  const n = width * height;
  const xx = new Float64Array(n);
  const yy = new Float64Array(n);
  const xy = new Float64Array(n);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const gx = grey[i + 1] - grey[i - 1];
      const gy = grey[i + width] - grey[i - width];
      xx[i] = gx * gx;
      yy[i] = gy * gy;
      xy[i] = gx * gy;
    }
  }
  // Sums over windows, by way of running totals.
  const windowSums = (values) => {
    const w1 = width + 1;
    const table = new Float64Array(w1 * (height + 1));
    for (let y = 0; y < height; y += 1) {
      let row = 0;
      for (let x = 0; x < width; x += 1) {
        row += values[y * width + x];
        table[(y + 1) * w1 + x + 1] = table[y * w1 + x + 1] + row;
      }
    }
    const out = new Float64Array(n);
    const r = 3;
    for (let y = r; y < height - r; y += 1) {
      for (let x = r; x < width - r; x += 1) {
        out[y * width + x] = table[(y + r + 1) * w1 + x + r + 1] - table[(y - r) * w1 + x + r + 1]
          - table[(y + r + 1) * w1 + x - r] + table[(y - r) * w1 + x - r];
      }
    }
    return out;
  };
  const a = windowSums(xx);
  const c = windowSums(yy);
  const b = windowSums(xy);
  const strength = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    strength[i] = 0.5 * (a[i] + c[i] - Math.sqrt((a[i] - c[i]) ** 2 + 4 * b[i] * b[i]));
  }
  return strength;
}

/** The strongest corner of each cell of a grid over the frame, weak cells left out. */
function pickPoints(grey, width, height) {
  const strength = cornerStrength(grey, width, height);
  const margin = PATCH + 14;
  const cell = 80;
  const picks = [];
  for (let top = margin; top < height - margin; top += cell) {
    for (let left = margin; left < width - margin; left += cell) {
      let best = null;
      for (let y = top; y < Math.min(top + cell, height - margin); y += 1) {
        for (let x = left; x < Math.min(left + cell, width - margin); x += 1) {
          const value = strength[y * width + x];
          if (!best || value > best.value) best = { x, y, value };
        }
      }
      if (best) picks.push(best);
    }
  }
  picks.sort((p, q) => q.value - p.value);
  // The weaker third are too plain to be recognised reliably.
  return picks.slice(0, Math.ceil((picks.length * 2) / 3)).filter((p) => p.value > 2000);
}

/** A patch around (x, y) with its mean taken out, and its energy. */
function patchAt(grey, width, x, y) {
  const side = 2 * PATCH + 1;
  const values = new Float64Array(side * side);
  let sum = 0;
  for (let dy = -PATCH, k = 0; dy <= PATCH; dy += 1) {
    for (let dx = -PATCH; dx <= PATCH; dx += 1, k += 1) {
      values[k] = grey[(y + dy) * width + x + dx];
      sum += values[k];
    }
  }
  const mean = sum / values.length;
  let energy = 0;
  for (let k = 0; k < values.length; k += 1) {
    values[k] -= mean;
    energy += values[k] * values[k];
  }
  return { values, energy };
}

/** How alike a patch and the picture at (x, y) are: 1 is identical up to brightness and contrast. */
function likeness(patch, grey, width, x, y) {
  let sum = 0;
  let squares = 0;
  let cross = 0;
  for (let dy = -PATCH, k = 0; dy <= PATCH; dy += 1) {
    const row = (y + dy) * width + x;
    for (let dx = -PATCH; dx <= PATCH; dx += 1, k += 1) {
      const v = grey[row + dx];
      sum += v;
      squares += v * v;
      cross += v * patch.values[k];
    }
  }
  const energy = squares - (sum * sum) / patch.values.length;
  return energy > 1e-6 && patch.energy > 1e-6 ? cross / Math.sqrt(energy * patch.energy) : 0;
}

/** Find a patch near (x, y): the best place within `reach` pixels, to a fraction of a pixel. */
function findPatch(patch, grey, width, height, x, y, reach) {
  const cx = Math.round(x);
  const cy = Math.round(y);
  const margin = PATCH + 1;
  let best = null;
  for (let dy = -reach; dy <= reach; dy += 1) {
    const py = cy + dy;
    if (py < margin || py >= height - margin) continue;
    for (let dx = -reach; dx <= reach; dx += 1) {
      const px = cx + dx;
      if (px < margin || px >= width - margin) continue;
      const value = likeness(patch, grey, width, px, py);
      if (!best || value > best.value) best = { x: px, y: py, value };
    }
  }
  if (!best) return null;
  // Between pixels: the top of the parabola through the best place and its neighbours.
  const refine = (before, at, after) => {
    const bend = before - 2 * at + after;
    return bend < -1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (before - after)) / bend)) : 0;
  };
  const inside = best.x > margin && best.x < width - margin - 1 && best.y > margin && best.y < height - margin - 1;
  if (!inside) return best;
  return {
    x: best.x + refine(likeness(patch, grey, width, best.x - 1, best.y), best.value, likeness(patch, grey, width, best.x + 1, best.y)),
    y: best.y + refine(likeness(patch, grey, width, best.x, best.y - 1), best.value, likeness(patch, grey, width, best.x, best.y + 1)),
    value: best.value,
  };
}

/**
 * Follow points of the picture through the recording by their appearance
 * alone. Every `PICK_EVERY` frames new points are picked; each is followed,
 * always by comparison with how it looked when picked, until it is no longer
 * recognised or leaves the frame. Returns `[{ start, places: [{x, y}, ...] }]`.
 *
 * A point is let go where it is about to leave: looked for all the same, it
 * was "found" at the edge of the picture, 17 to 28 px from where it had gone
 * (until 23 December 2026, when the worst frames of the slide, 25 to 40 px,
 * turned out to be mostly those).
 */
export function followPoints(greys, width, height) {
  const tracks = [];
  for (let start = 0; start + 15 < greys.length; start += PICK_EVERY) {
    for (const pick of pickPoints(greys[start], width, height)) {
      const patch = patchAt(greys[start], width, pick.x, pick.y);
      const places = [{ x: pick.x, y: pick.y }];
      for (let k = start + 1; k < greys.length; k += 1) {
        const last = places[places.length - 1];
        const before = places.length > 1 ? places[places.length - 2] : last;
        // Where it would be if it went on moving as it did.
        const [x, y] = [2 * last.x - before.x, 2 * last.y - before.y];
        const edge = PATCH + 2;
        if (x < edge || y < edge || x > width - 1 - edge || y > height - 1 - edge) break;
        let found = findPatch(patch, greys[k], width, height, x, y, 8);
        if (!found || found.value < 0.8) {
          const wider = findPatch(patch, greys[k], width, height, last.x, last.y, 28);
          if (wider && (!found || wider.value > found.value)) found = wider;
        }
        if (!found || found.value < 0.75) break;
        places.push({ x: found.x, y: found.y });
      }
      if (places.length >= 15) tracks.push({ start, places });
    }
  }
  return tracks;
}

/** Row-major 3x3 matrix times a vector, and its transpose times a vector. */
const apply = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const applyTransposed = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];

/**
 * How far virtual objects pinned to followed points would be from them under
 * a sequence of poses, in pixels of the processed frame.
 *
 * An object is pinned where its point is seen when the point is picked, at
 * the distance that suits the poses best (one camera cannot know distances,
 * so every distance is tried and the kindest one is taken). `drift` is how
 * far the object is from its point afterwards; `shake` is how much that
 * changes from one frame to the next, which is what the eye catches.
 *
 * Where the engine made its world larger or smaller during the recording
 * (putting it in metres), positions are taken back to the first frame's
 * units: an object kept on an anchor is made larger with the world, which
 * comes to the same.
 */
export function slideOf(tracks, results, lens) {
  results = results.map((r) => (r.pose && r.worldScale && r.worldScale !== 1
    ? { ...r, pose: { ...r.pose, translation: r.pose.translation.map((v) => v / r.worldScale) } }
    : r));
  // An object for every followed point that can have one, and how far it is
  // from its point frame by frame.
  const objects = [];
  for (const track of tracks) {
    const startPose = results[track.start].pose;
    if (!startPose) continue;
    const startRotation = quaternionToMatrix(startPose.rotation);
    const first = track.places[0];
    // (Every frame through the lens it was drawn through.)
    const focals = track.places.map((_, i) => results[track.start + i].focal ?? lens.focal);
    const ray = apply(startRotation, [(first.x - lens.cx) / focals[0], (first.y - lens.cy) / focals[0], 1]);
    const poses = track.places.map((_, i) => results[track.start + i].pose);
    if (poses.some((p) => !p)) continue;
    const rotations = poses.map((p) => quaternionToMatrix(p.rotation));

    const missesAt = (inverseDepth) => {
      const misses = [];
      let total = 0;
      for (let i = 1; i < track.places.length; i += 1) {
        const shift = [0, 1, 2].map((k) => inverseDepth * (startPose.translation[k] - poses[i].translation[k]));
        const seen = applyTransposed(rotations[i], [ray[0] + shift[0], ray[1] + shift[1], ray[2] + shift[2]]);
        if (seen[2] < 1e-6) return { total: Infinity, misses: [] };
        const dx = lens.cx + (focals[i] * seen[0]) / seen[2] - track.places[i].x;
        const dy = lens.cy + (focals[i] * seen[1]) / seen[2] - track.places[i].y;
        misses.push([dx, dy]);
        total += dx * dx + dy * dy;
      }
      return { total, misses };
    };
    // Distances from very far (0) to a fifteenth of the scene distance.
    let best = { total: Infinity, misses: [] };
    let bestAt = 0;
    const limit = 10;
    for (let i = 0; i <= 80; i += 1) {
      const candidate = missesAt((limit * i) / 80);
      if (candidate.total < best.total) {
        best = candidate;
        bestAt = (limit * i) / 80;
      }
    }
    let span = limit / 80;
    for (let round = 0; round < 12; round += 1) {
      span /= 2;
      for (const at of [bestAt - span, bestAt + span]) {
        if (at < 0) continue;
        const candidate = missesAt(at);
        if (candidate.total < best.total) {
          best = candidate;
          bestAt = at;
        }
      }
    }
    if (!Number.isFinite(best.total) || best.misses.length === 0) continue;
    objects.push({ start: track.start, misses: best.misses, adrift: false });
  }
  return movementOf(objects, results.length);
}

/**
 * How objects move against the points they belong to, in pixels: `objects`
 * are `{ start, misses }`, how far each is from its point (across, down) in
 * every frame after the frame `start`, of `frames` in all.
 */
function movementOf(objects, frames) {
  // How each object moves against its point from one frame to the next.
  for (const object of objects) {
    let previous = [0, 0];
    object.steps = object.misses.map((miss) => {
      const step = [miss[0] - previous[0], miss[1] - previous[1]];
      previous = miss;
      return step;
    });
  }
  const stepsAmong = (chosen) => {
    const at = Array.from({ length: frames }, () => []);
    for (const object of chosen) object.steps.forEach((step, i) => at[object.start + i + 1].push(step));
    return at;
  };
  const middleOf = (list) => [percentile(list.map((v) => v[0]), 0.5), percentile(list.map((v) => v[1]), 0.5)];

  // Not everything in a picture belongs to the scene. The feet of whoever
  // holds the phone, a curtain that sways: a point on one of those goes its
  // own way, and no pose could keep an object on it. Such a point shows as
  // one whose object keeps stepping differently from the others followed at
  // the same time, frame after frame. (Where the poses themselves are at
  // fault, all the objects step together, and none is left out for that.)
  for (let round = 0; round < 2; round += 1) {
    const among = stepsAmong(objects.filter((o) => !o.adrift));
    const consensus = among.map((list) => (list.length >= 5 ? middleOf(list) : null));
    for (const object of objects) {
      let judged = 0;
      let apart = 0;
      object.steps.forEach((step, i) => {
        const common = consensus[object.start + i + 1];
        if (!common) return;
        judged += 1;
        if (Math.hypot(step[0] - common[0], step[1] - common[1]) > 2) apart += 1;
      });
      object.adrift = judged >= 10 && apart >= 0.3 * judged;
    }
  }

  const offsets = [];
  const steps = [];
  const afterOneSecond = [];
  const kept = objects.filter((o) => !o.adrift);
  // For every frame, the steps of all the objects followed through it.
  const stepsAt = stepsAmong(kept);
  for (const object of kept) {
    object.misses.forEach((miss, i) => {
      offsets.push(Math.hypot(miss[0], miss[1]));
      steps.push(Math.hypot(object.steps[i][0], object.steps[i][1]));
      if (i === 29) afterOneSecond.push(Math.hypot(miss[0], miss[1]));
    });
  }
  // What the objects do together is the pose's doing; what one does alone is
  // more likely its point being misjudged. The middle value over the objects
  // of a frame is the shared part. (A frame is never let off for want of
  // objects that were left out: with fewer than five kept, all of them
  // count.)
  const everyStepAt = stepsAmong(objects);
  const shared = stepsAt.map((list, frame) => {
    const judged = list.length >= 5 ? list : everyStepAt[frame];
    if (judged.length < 5) return null;
    const middle = middleOf(judged);
    return Math.hypot(middle[0], middle[1]);
  });
  const sharedSteps = shared.filter((v) => v !== null);
  return {
    samples: offsets.length,
    adrift: objects.filter((o) => o.adrift).length,
    shared,
    together: { typical: percentile(sharedSteps, 0.5), rms: rms(sharedSteps), most: percentile(sharedSteps, 0.95), worst: Math.max(...sharedSteps) },
    drift: { typical: percentile(offsets, 0.5), rms: rms(offsets), most: percentile(offsets, 0.95) },
    shake: { typical: percentile(steps, 0.5), rms: rms(steps), most: percentile(steps, 0.95) },
    afterOneSecond: afterOneSecond.length ? percentile(afterOneSecond, 0.5) : NaN,
  };
}

/** The lens the engine was told of, in pixels of the frames. */
function lensOf(session, settings) {
  const { width, height } = session.processing;
  return { focal: focalOf(settings.fieldOfView, width, height), cx: width / 2, cy: height / 2 };
}

/** Every frame's points followed by their appearance (`followPoints`). */
function pointsFollowed(frameFiles, session) {
  const greys = frameFiles.map((file) => Uint8Array.from(readPgm(file()).grey));
  return followPoints(greys, session.processing.width, session.processing.height);
}

/**
 * What a page puts on the engine's anchors, against the picture, as it is
 * shown while the recording runs: at every point followed by its appearance
 * something is anchored in the frame it was picked in, as far off as the
 * nearest place the engine has mapped by then, and read back with every
 * frame. Once as pages have it, and once with every anchor stepping to its
 * place at once (`set_anchor_easing(0)`): what the easing takes out of the
 * steps, and what it leaves things off their places meanwhile.
 */
function reportHeld(engine, session, frameFiles, settings, tracks, log) {
  const { width, height } = session.processing;
  const lens = lensOf(session, settings);
  /** How far off the mapped place nearest to a point of the picture is, along the camera's axis; null if none is near. */
  const depthAt = (tracker, rotation, centre, x, y) => {
    const places = tracker.get_settled_map_points();
    let nearest = { px: 40, depth: null };
    for (let i = 0; i < places.length; i += 3) {
      const p = applyTransposed(rotation, [places[i] - centre[0], places[i + 1] - centre[1], places[i + 2] - centre[2]]);
      if (p[2] <= 0) continue;
      const px = Math.hypot(lens.cx + (lens.focal * p[0]) / p[2] - x, lens.cy + (lens.focal * p[1]) / p[2] - y);
      if (px < nearest.px) nearest = { px, depth: p[2] };
    }
    return nearest.depth;
  };
  const measure = (easing) => {
    const objects = [];
    const reports = [];
    run(engine, session, frameFiles, {
      ...settings,
      begin: (tracker) => {
        if (easing !== null) tracker.set_anchor_easing(easing);
      },
      each: (tracker, index, pose) => {
        reports.push(tracker.frame_report());
        if (settings.findsTheLens) lens.focal = focalOf(tracker.get_field_of_view(), width, height);
        if (!pose) return;
        const rotation = quaternionToMatrix(Array.from(pose.rotation));
        const centre = Array.from(pose.translation);
        for (const object of objects) {
          if (object.id === null) continue;
          const place = object.track.places[index - object.start];
          if (!place) {
            tracker.remove_anchor(object.id);
            object.id = null;
            continue;
          }
          const { position } = tracker.anchor_pose(object.id);
          const p = applyTransposed(rotation, position.map((v, k) => v - centre[k]));
          object.misses.push([lens.cx + (lens.focal * p[0]) / p[2] - place.x, lens.cy + (lens.focal * p[1]) / p[2] - place.y]);
        }
        for (const track of tracks.filter((one) => one.start === index)) {
          const { x, y } = track.places[0];
          const depth = depthAt(tracker, rotation, centre, x, y);
          if (depth === null) continue;
          const ray = apply(rotation, [((x - lens.cx) / lens.focal) * depth, ((y - lens.cy) / lens.focal) * depth, depth]);
          objects.push({ track, start: index, id: tracker.place_anchor(...ray.map((v, k) => v + centre[k])), misses: [], adrift: false });
        }
      },
    });
    const judged = objects.filter((object) => object.misses.length > 0);
    return judged.length < 5 ? null : { ...movementOf(judged, frameFiles.length), objects: judged.length, reports, largest: Math.max(...reports.map((report) => report.eased_px ?? 0)) };
  };
  const eases = typeof engine.Tracker6DoFHandle.prototype.set_anchor_easing === 'function';
  const shown = measure(null);
  if (!shown) {
    log('\nThings kept on anchors: too few places were mapped where points were followed to say anything.');
    return null;
  }
  const stepping = eases ? measure(0) : null;
  log(`\nThings kept on anchors against the picture, as a page shows them: ${shown.objects} of them.`);
  for (const [label, m] of [[eases ? 'Gliding to their places after a correction' : 'As this engine has them', shown], ['Stepping there at once', stepping]]) {
    if (!m) continue;
    log(`  ${label}: they move together against the picture by ${m.together.typical.toFixed(2)} px per frame typically (rms ${m.together.rms.toFixed(2)}, 95% of frames under ${m.together.most.toFixed(2)}, worst ${m.together.worst.toFixed(1)}); one is typically ${m.drift.typical.toFixed(1)} px from its point (95% under ${m.drift.most.toFixed(1)}).`);
  }
  if (eases) log(`  The largest step eased: ${shown.largest.toFixed(1)} px (of a picture 640 along its longer side).`);
  return { shown, stepping };
}

function reportSlide(tracks, session, settings, runs, log) {
  const { width, height } = session.processing;
  const lens = lensOf(session, settings);
  const lengths = tracks.map((t) => t.places.length);
  log(`\nVirtual objects against the picture: ${tracks.length} points followed by their appearance, typically for ${percentile(lengths, 0.5)} frames.`);
  if (tracks.length < 5) {
    log('  Too few points could be followed to say anything.');
    return null;
  }
  const out = {};
  for (const [name, label] of [['shown', 'As shown'], ['unsmoothed', 'Unsmoothed']]) {
    if (name === 'unsmoothed' && runs.unsmoothed === runs.shown) continue;
    const m = slideOf(tracks, runs[name].results, lens);
    out[name] = m;
    log(`  ${label}: the objects shift together against the picture by ${m.together.typical.toFixed(2)} px per frame typically (rms ${m.together.rms.toFixed(2)}, 95% of frames under ${m.together.most.toFixed(2)}, worst ${m.together.worst.toFixed(1)});`);
    log(`    one object is typically ${m.drift.typical.toFixed(1)} px from its point (95% under ${m.drift.most.toFixed(1)}; ${Number.isNaN(m.afterOneSecond) ? 'n/a' : m.afterOneSecond.toFixed(1)} px after one second), and moves against it by ${m.shake.typical.toFixed(2)} px per frame.`);
    if (m.adrift) log(`    (${m.adrift} of the points were left out: frame after frame their objects stepped differently from the others, as they do on things that move by themselves.)`);
    if (process.env.QUAR_SLIDE_FRAMES) {
      const worst = m.shared.map((value, frame) => ({ value, frame })).filter((f) => f.value !== null).sort((a, b) => b.value - a.value).slice(0, Number(process.env.QUAR_SLIDE_FRAMES));
      for (const { value, frame } of worst.sort((a, b) => a.frame - b.frame)) {
        const r = runs[name].results[frame];
        log(`      frame ${String(frame).padStart(3)}: ${value.toFixed(1)} px  ${r.report ? JSON.stringify(r.report) : ''} points ${r.points}`);
      }
    }
  }
  log(`  Pixels are of the ${width}x${height} frame the engine works on. Following a point is itself good to about a quarter of a pixel.`);
  return { tracks: tracks.length, ...out };
}

/**
 * What the engine finds of floors, table tops and walls in a recording, and
 * what the line of sight through the middle of the picture (where the demos
 * draw their ring) lands on, frame by frame.
 */
function reportSurfaces(engine, session, frameFiles, settings, log) {
  log('\nSurfaces the engine finds in its map (floors and table tops are level, walls upright):');
  const { width, height } = session.processing;
  const landed = { surface: 0, points: 0, beyond: 0, nothing: 0 };
  const onto = { level: 0, upright: 0 };
  const seen = new Map(); // id -> { first, last, frames }
  const frames = [];
  let most = 0;
  let source = 'assumed';
  let last = [];
  const kept = run(engine, session, frameFiles, {
    ...settings,
    each: (tracker, index) => {
      if (typeof tracker.surfaces !== 'function') throw new Error('This engine build does not find surfaces. Use a newer build (--pkg).');
      last = tracker.surfaces();
      most = Math.max(most, last.length);
      source = tracker.up_source();
      for (const surface of last) {
        const entry = seen.get(surface.id) || { first: index, last: index, frames: 0 };
        entry.last = index;
        entry.frames += 1;
        seen.set(surface.id, entry);
      }
      const landing = tracker.hit_test(width / 2, height / 2);
      landed[landing ? landing.kind : 'nothing'] += 1;
      if (landing) onto[landing.upright ? 'upright' : 'level'] += 1;
      frames.push(landing ? `${landing.kind}${landing.surface === null || landing.surface === undefined ? '' : ` ${landing.surface}`}${landing.upright ? ' (upright)' : ''} at ${landing.distance.toFixed(2)}` : 'nothing');
    },
  });
  const count = kept.results.length;
  log(`  Which way is up: ${source === 'sensor' ? 'from the orientation sensor\'s readings' : source === 'told' ? 'as told' : 'assumed to be the top of the first picture (the recording has no orientation readings)'}.`);
  if (seen.size === 0) {
    log('  None was found. A surface shows where the tracker has points on it and the camera has travelled a little while seeing it.');
  } else {
    log(`  ${last.length} at the end, ${most} at most at one time, ${seen.size} in all over the recording.`);
    const scale = settings.scale;
    for (const surface of last) {
      const entry = seen.get(surface.id);
      const size = Math.sqrt(surface.area);
      const kind = surface.upright ? 'upright' : surface.floor ? 'level, taken for the floor' : 'level';
      log(`  Surface ${surface.id} (${kind}): on ${surface.points} points, about ${size.toFixed(2)} across, ${Math.hypot(...surface.centre).toFixed(2)} from where the camera started, points within ${surface.thickness.toFixed(3)} of its plane; seen from frame ${entry.first} on.`);
    }
    const gone = [...seen.entries()].filter(([id]) => !last.some((surface) => surface.id === id));
    if (gone.length) {
      log(`  ${gone.length} did not last: ${gone.map(([id, entry]) => `${id} (frames ${entry.first} to ${entry.last})`).join(', ')}.`);
    }
    log(`  (Lengths are in the tracker's units, with the scene taken to be ${scale} away.)`);
  }
  log(`  The middle of the picture landed on a surface in ${landed.surface} of ${count} frames (${onto.level} times on something level, ${onto.upright} on something upright, counting what follows), on a level patch of points that is not a surface yet in ${landed.points}, on a floor or wall continued past what is mapped of it in ${landed.beyond}, and on nothing in ${landed.nothing}.`);
  if (process.env.QUAR_SURFACE_FRAMES) {
    frames.forEach((what, index) => log(`      frame ${String(index).padStart(3)}: ${what}`));
  }
  return { surfaces: last, landed, onto, seen: seen.size, most, frames };
}

/**
 * What the accelerometer made of the recording: when the world was put in
 * metres and by how much, or what the measure was waiting for, what was put
 * right since, and where the accelerometer carried the camera on without the
 * picture (`QUAR_METRES=1` lists what a unit was said to be, second by
 * second).
 */
function reportMetres(shown, frames, log) {
  const m = shown.metresUse;
  const applied = shown.results.findIndex((r) => r.report && r.report.metres_applied > 0);
  const seconds = (i) => ((frames[i].at - frames[0].at) / 1000).toFixed(1);
  const give = (r) => (r.report?.metres_doubt > 0 ? `, give or take ${(100 * r.report.metres_doubt).toFixed(1)}%` : '');
  const last = shown.results[shown.results.length - 1];
  if (applied >= 0) {
    const factor = shown.results[applied].report.metres_applied;
    log(`  Distances: the world was put in metres at frame ${applied} (${seconds(applied)} s), every position multiplied by ${factor.toFixed(3)}: the typical scene point was ${shown.results[applied].scale.toFixed(2)} m away when the map began. At the end ${Number.isNaN(m.perUnit) ? 'the accelerometer had no word on it' : `the accelerometer makes a unit ${m.perUnit.toFixed(3)} m${give(last)}`}.`);
  } else {
    log(`  Distances: not put in metres (waiting for ${m.waiting || 'nothing'}; ${Math.round(m.progress * 100)}% of the way there${Number.isNaN(m.perUnit) ? '' : `: a unit is ${m.perUnit.toFixed(3)} m${give(last)}`}).`);
  }
  for (const i of measuredAgain(shown.results)) {
    log(`  Measured again at frame ${i} (${seconds(i)} s): the part of the map the camera was on, with the camera, made ${shown.results[i].report.metres_applied.toFixed(3)} times as large.`);
  }
  shown.results.forEach((r, i) => {
    if (r.report?.metres_slipped > 0) log(`  What was mapped lately had slipped in size by frame ${i} (${seconds(i)} s), and was made ${r.report.metres_slipped.toFixed(3)} times as large.`);
  });
  const reckoned = shown.results.filter((r) => r.report?.reckoned).length;
  if (reckoned) log(`  In ${reckoned} frames the accelerometer, and not the picture, said where the camera is.`);
  if (m.lever && m.lever.some((v) => v !== 0)) {
    const [x, y, z] = m.lever.map((v) => (v * 100).toFixed(1));
    log(`  The accelerometer was found at ${x} cm across, ${y} cm down and ${z} cm ahead of the camera, in the camera's axes.`);
  }
  if (process.env.QUAR_METRES) {
    shown.results.forEach((r, i) => {
      const next = i === 0 || Math.floor((frames[i].at - frames[0].at) / 1000) > Math.floor((frames[i - 1].at - frames[0].at) / 1000);
      if (next && r.perUnit > 0) log(`    ${seconds(i).padStart(5)} s: ${r.perUnit.toFixed(3).padStart(7)} m per unit${give(r)}`);
    });
  }
}

/**
 * The frames in which the part of the map the camera was on was measured
 * again with the accelerometer and made larger or smaller (with the
 * camera), once the world was in metres: each begins a reckoning of its own.
 */
function measuredAgain(results) {
  const frames = [];
  results.forEach((r, i) => {
    if (r.report && r.report.metres_applied > 0 && r.report.metres_again) frames.push(i);
  });
  return frames;
}

// --------------------------------------------------- a code of known size

/**
 * The QR code read in each frame by the engine's own reader, through the
 * lens the tracker is given (its field of view along the longer side):
 * `{ seen, lens }`, `seen[i]` null or `{ text, px, corners, centre,
 * distance }` for the largest code read whose tilt was measured (corners in
 * the reader's order, top left, top right, bottom right, bottom left of the
 * code itself; `distance` in metres, from the code's size).
 */
function readCodes(engine, session, frameFiles, fieldOfView, codeSize) {
  const { width, height } = session.processing;
  const f = Math.max(width, height) / 2 / Math.tan((fieldOfView * Math.PI) / 360);
  const lens = { f, cx: width / 2, cy: height / 2 };
  const detector = new engine.QrDetectorHandle();
  detector.set_intrinsics(f, f, lens.cx, lens.cy);
  detector.set_qr_size(codeSize);
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  const seen = frameFiles.map((file) => {
    const { grey } = readPgm(file());
    for (let i = 0, o = 0; i < grey.length; i += 1, o += 4) {
      rgba[o] = grey[i];
      rgba[o + 1] = grey[i];
      rgba[o + 2] = grey[i];
    }
    let best = null;
    for (const qr of detector.detect(rgba, width, height)) {
      if (qr.decoded && qr.tilt_measured && qr.has_pose && (!best || qr.size_pixels > best.size_pixels)) best = qr;
    }
    if (!best) return null;
    const corners = [
      [best.corner_tl_x, best.corner_tl_y], [best.corner_tr_x, best.corner_tr_y],
      [best.corner_br_x, best.corner_br_y], [best.corner_bl_x, best.corner_bl_y],
    ];
    const centre = diagonalsMeet(corners);
    if (!centre) return null;
    return { text: best.text, px: best.size_pixels, corners, centre, distance: Math.hypot(best.pose_tx, best.pose_ty, best.pose_tz) };
  });
  detector.free();
  return { seen, lens };
}

/** Where the diagonals of a quadrilateral meet: the middle of a square seen in perspective. */
function diagonalsMeet([a, b, c, d]) {
  const r = [c[0] - a[0], c[1] - a[1]];
  const q = [d[0] - b[0], d[1] - b[1]];
  const cross = r[0] * q[1] - r[1] * q[0];
  if (Math.abs(cross) < 1e-9) return null;
  const s = ((b[0] - a[0]) * q[1] - (b[1] - a[1]) * q[0]) / cross;
  return [a[0] + s * r[0], a[1] + s * r[1]];
}

/** The line of sight through pixel `at` of a frame whose pose is `pose`: `{ from, along }`, in the world. */
function sightLine(lens, pose, at) {
  const along = apply(quaternionToMatrix(pose.rotation), [(at[0] - lens.cx) / lens.f, (at[1] - lens.cy) / lens.f, 1]);
  const length = norm(along);
  return { from: pose.translation, along: along.map((v) => v / length) };
}

/**
 * The point that lines of sight pass nearest, in the least squares, with
 * those that pass it further than three times the typical angle (and over a
 * tenth of a degree) left out once: `{ point, kept, opening }`, `opening`
 * the widest angle between two of the lines kept (radians); null where the
 * lines are too nearly parallel to meet anywhere.
 */
function whereLinesMeet(lines) {
  const meet = (some) => {
    const a = new Array(9).fill(0);
    const b = [0, 0, 0];
    for (const { from, along } of some) {
      for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j < 3; j += 1) {
          const p = (i === j ? 1 : 0) - along[i] * along[j];
          a[i * 3 + j] += p;
          b[i] += p * from[j];
        }
      }
    }
    const inverse = invert3(a);
    return inverse ? apply(inverse, b) : null;
  };
  const off = (point, { from, along }) => {
    const to = [point[0] - from[0], point[1] - from[1], point[2] - from[2]];
    const cos = (to[0] * along[0] + to[1] * along[1] + to[2] * along[2]) / Math.max(norm(to), 1e-12);
    return Math.acos(Math.max(-1, Math.min(1, cos)));
  };
  let point = meet(lines);
  if (!point) return null;
  const typical = percentile(lines.map((line) => off(point, line)), 0.5);
  const kept = lines.filter((line) => off(point, line) <= Math.max(3 * typical, (0.1 * Math.PI) / 180));
  point = kept.length >= 2 ? meet(kept) : null;
  if (!point) return null;
  // The widest angle between two lines kept, from the directions furthest
  // apart about their middle.
  const middle = [0, 1, 2].map((i) => kept.reduce((s, line) => s + line.along[i], 0));
  const m = norm(middle);
  const cosines = kept.map(({ along }) => (along[0] * middle[0] + along[1] * middle[1] + along[2] * middle[2]) / m);
  const opening = 2 * Math.acos(Math.max(-1, Math.min(1, Math.min(...cosines))));
  return { point, kept: kept.length, opening };
}

/**
 * The code of known size placed in the engine's world from the frames
 * given (`sightings`: `{ i, pose, code }`, poses in one unit): its width
 * there, and for each frame the camera's distance to its middle by the
 * engine against the distance its size gives. Null where it cannot be
 * placed: fewer than ten sightings, or a camera that moved too little about
 * it (lines of sight opening under three degrees).
 */
function placeCode(lens, sightings) {
  if (sightings.length < 10) return null;
  const centre = whereLinesMeet(sightings.map((s) => sightLine(lens, s.pose, s.code.centre)));
  if (!centre || centre.opening < (3 * Math.PI) / 180) return { opening: centre ? centre.opening : 0 };
  const corners = [0, 1, 2, 3].map((k) => whereLinesMeet(sightings.map((s) => sightLine(lens, s.pose, s.code.corners[k]))));
  if (corners.some((c) => !c)) return { opening: centre.opening };
  const between = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const sides = [0, 1, 2, 3].map((k) => between(corners[k].point, corners[(k + 1) % 4].point));
  const distances = sightings.map((s) => ({
    i: s.i,
    px: s.code.px,
    code: s.code.distance,
    engine: between(centre.point, s.pose.translation),
  }));
  return { opening: centre.opening, width: sides.reduce((s, v) => s + v, 0) / 4, sides, distances };
}

/**
 * `--code-size`: the engine's distances set against a QR code of known
 * size in view (`codeSize`, its width in metres, from the outer edge of one
 * corner square to the outer edge of the other, as on the sheet to print,
 * docs/assets/quar-measuring-sheet.svg).
 *
 * The engine's own reader finds the code in every frame, and its size says
 * how far the camera is from it. Its corners and its middle, seen from
 * every frame, are placed in the engine's world through the poses of the
 * replay. Two measures of the engine's units against metres follow: the
 * code's width there against its true width (as a measuring tape between
 * its corners would read it), and the camera's distance to its middle by
 * the engine against the distance by its size. A lens taken a little too
 * wide or too narrow changes both distances alike (they scale with the
 * focal length) and leaves the width as it is, so neither ratio leans on
 * the lens being right. The frames after the world was put in metres are
 * placed on their own, and those before it on their own, in the engine's
 * units then. `QUAR_CODE_FRAMES=1` lists every frame.
 */
function reportCode(engine, session, frameFiles, frames, settings, results, codeSize, log) {
  const { seen, lens } = readCodes(engine, session, frameFiles, settings.fieldOfView, codeSize);
  const read = seen.filter(Boolean);
  const cm = (m) => (m * 100).toFixed(1);
  const seconds = (i) => ((frames[i].at - frames[0].at) / 1000).toFixed(1);
  const texts = [...new Set(read.map((c) => c.text))];
  if (!read.length) {
    log(`\nQR code of ${cm(codeSize)} cm: not read in any frame (a code is read where it is about 70 pixels across or more, and turned less than 40 degrees or so from facing the camera).`);
    return { read: 0, metres: null, assumed: null };
  }
  const px = read.map((c) => c.px);
  log(`\nQR code of ${cm(codeSize)} cm (${texts.map((t) => JSON.stringify(t)).join(', ')}): read in ${read.length} of ${seen.length} frames, typically ${percentile(px, 0.5).toFixed(0)} pixels across (${Math.min(...px).toFixed(0)} to ${Math.max(...px).toFixed(0)}).`);

  const sightings = (units) => results
    .map((r, i) => ({ i, pose: r.pose, units: r.units, code: seen[i] }))
    .filter((s) => s.pose && s.code && s.units === units);
  const describe = (placed, sights, name, unit) => {
    if (!placed) {
      log(`  ${name}: read in ${sights.length} frames with a pose, too few to place the code (ten are needed).`);
      return null;
    }
    if (!placed.width) {
      log(`  ${name}: the camera moved too little about the code to place it (its lines of sight open ${degrees(placed.opening).toFixed(1)} degrees; three are needed).`);
      return null;
    }
    const ratios = placed.distances.map((d) => d.engine / d.code);
    const byWidth = placed.width / codeSize;
    const byDistance = percentile(ratios, 0.5);
    const near = percentile(placed.distances.map((d) => d.code), 0.5);
    const first = sights[0].i;
    const last = sights[sights.length - 1].i;
    log(`  ${name} (frames ${first} to ${last}, ${seconds(first)} to ${seconds(last)} s; ${sights.length} sightings, their lines of sight opening ${degrees(placed.opening).toFixed(0)} degrees):`);
    log(`    the code is ${unit === 'metres' ? `${cm(placed.width)} cm` : `${placed.width.toFixed(3)} units`} wide in the engine's world: ${byWidth.toFixed(3)} ${unit === 'metres' ? 'times its true width' : 'units to a true metre'}.`);
    log(`    The camera's distance to it by the engine, against by its size (typically ${near.toFixed(2)} m): ${byDistance.toFixed(3)} typically, ${percentile(ratios, 0.1).toFixed(3)} to ${percentile(ratios, 0.9).toFixed(3)} in nine frames of ten.`);
    if (ratios.length >= 30) {
      const third = Math.floor(ratios.length / 3);
      log(`    Over the frames: ${percentile(ratios.slice(0, third), 0.5).toFixed(3)} in the first third, ${percentile(ratios.slice(third, 2 * third), 0.5).toFixed(3)} in the middle one, ${percentile(ratios.slice(2 * third), 0.5).toFixed(3)} in the last.`);
    }
    if (process.env.QUAR_CODE_FRAMES) {
      for (const d of placed.distances) {
        log(`      frame ${String(d.i).padStart(4)} (${seconds(d.i).padStart(5)} s): ${d.px.toFixed(0).padStart(4)} px, by its size ${d.code.toFixed(3)} m, by the engine ${d.engine.toFixed(3)} ${unit === 'metres' ? 'm' : 'units'}: ${(d.engine / d.code).toFixed(3)}`);
      }
    }
    return { width: placed.width, byWidth, byDistance, sightings: sights.length, opening: placed.opening, distances: placed.distances };
  };
  // Each time the engine measured the part of the map the camera was on
  // again, the camera's positions changed scale: sightings either side are
  // placed apart.
  const again = measuredAgain(results);
  const reckoning = (i) => again.filter((at) => at <= i).length;
  const inAnyMetres = sightings('metres');
  const inMetres = inAnyMetres.filter((s) => reckoning(s.i) === 0);
  const inUnits = sightings('assumed');
  const metres = inMetres.length ? describe(placeCode(lens, inMetres), inMetres, 'With the world in metres', 'metres') : null;
  if (!inAnyMetres.length) log('  The world was never put in metres while the code was in view.');
  const measured = again.map((at, k) => {
    const sights = inAnyMetres.filter((s) => reckoning(s.i) === k + 1);
    return sights.length ? describe(placeCode(lens, sights), sights, `After it was measured again at frame ${at} (${seconds(at)} s)`, 'metres') : null;
  });
  const assumed = inUnits.length ? describe(placeCode(lens, inUnits), inUnits, inAnyMetres.length ? 'Before that, in the units the engine assumed' : 'In the units the engine assumed', 'units') : null;
  return { read: read.length, metres, again: measured, assumed };
}

// ------------------------------------------------------------------- main

function parseArguments(argv) {
  const options = { pkg: null, smoothing: null, scale: null, fov: null, fovSearch: false, findsTheLens: false, gyro: null, metres: null, slide: false, surfaces: false, csv: null, file: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--pkg') options.pkg = argv[++i];
    else if (arg === '--smoothing') options.smoothing = Number(argv[++i]);
    else if (arg === '--scale') options.scale = Number(argv[++i]);
    else if (arg === '--fov') options.fov = Number(argv[++i]);
    else if (arg === '--find-lens') options.findsTheLens = true;
    else if (arg === '--fov-search') options.fovSearch = true;
    else if (arg === '--gyro') {
      const value = argv[++i];
      if (value !== 'on' && value !== 'off') throw new Error('--gyro takes "on" or "off".');
      options.gyro = value === 'on';
    } else if (arg === '--metres') {
      const value = argv[++i];
      if (value !== 'on' && value !== 'off') throw new Error('--metres takes "on" or "off".');
      options.metres = value === 'on';
    } else if (arg === '--gyro-reading') {
      const value = argv[++i] || '';
      const [order, delay] = value.split(':');
      if (value === 'none') options.gyroReading = null;
      else if ((order === 'webkit' || order === 'standard') && Number.isFinite(Number(delay)) && delay !== '') options.gyroReading = { order, delay: Number(delay) };
      else throw new Error('--gyro-reading takes "none", or an axis order and a delay such as "webkit:38".');
    } else if (arg === '--code-size') {
      const centimetres = Number(argv[++i]);
      if (!(centimetres > 0 && centimetres < 500)) throw new Error('--code-size takes the code\'s width in centimetres, such as 14.');
      options.codeSize = centimetres / 100;
    } else if (arg === '--slide') options.slide = true;
    else if (arg === '--held') options.held = true;
    else if (arg === '--surfaces' || arg === '--floor') options.surfaces = true; // --floor is the older name
    else if (arg === '--from') {
      options.from = Number(argv[++i]);
      if (!Number.isInteger(options.from) || options.from < 0) throw new Error('--from takes a number of frames');
    } else if (arg === '--csv') options.csv = argv[++i];
    else if (!arg.startsWith('--') && !options.file) options.file = arg;
    else throw new Error(`Unknown option ${arg}`);
  }
  if (!options.file) throw new Error('Usage: node tools/replay.mjs <recording.zip> [--pkg dir] [--smoothing 0..1] [--scale x] [--fov degrees] [--find-lens] [--fov-search] [--gyro on|off] [--gyro-reading none|order:ms] [--metres on|off] [--code-size cm] [--slide] [--held] [--surfaces] [--from frames] [--csv file]');
  return options;
}

export async function replay(options, log = console.log) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const pkg = path.resolve(options.pkg || path.join(here, '..', 'docs', 'pkg'));
  const engine = await import(pathToFileURL(path.join(pkg, 'quar_engine.js')).href);
  await engine.default({ module_or_path: readFileSync(path.join(pkg, 'quar_engine_bg.wasm')) });

  const entries = readZip(readFileSync(options.file));
  if (!entries.has('session.json')) throw new Error('This zip is not a QUAR recording (no session.json).');
  const session = JSON.parse(Buffer.from(entries.get('session.json')()).toString('utf8'));
  if (session.format !== 'quar-recording') throw new Error('This zip is not a QUAR recording.');
  const frameFiles = [...entries.keys()].filter((name) => name.startsWith('frames/')).sort().map((name) => entries.get(name));
  const frames = session.frames;
  // `at` is when the page was told of a frame, which wanders by tens of
  // milliseconds. Where the browser also says when the camera captured the
  // frame, that is the time to compare with the gyroscope.
  const captured = frames.length > 0 && frames.every((f) => typeof f.captureTime === 'number');
  for (const f of frames) {
    f.calledAt = f.at; // when the page processed the frame
    f.at = captured ? f.captureTime : f.at;
  }
  if (frameFiles.length !== frames.length) throw new Error(`session.json lists ${frames.length} frames, the zip holds ${frameFiles.length}.`);

  if (options.from) {
    if (options.from > frames.length - 2) throw new Error(`The recording has ${frames.length} frames.`);
    frames.splice(0, options.from);
    frameFiles.splice(0, options.from);
    log(`The first ${options.from} frames left out.`);
  }
  const { width, height } = session.processing;
  const seconds = frames.length > 1 ? (frames[frames.length - 1].at - frames[0].at) / 1000 : 0;
  const intervals = frames.slice(1).map((f, i) => f.at - frames[i].at);
  log(`Recording: ${frames.length} frames of ${width}x${height} over ${seconds.toFixed(1)} s (${(frames.length / Math.max(seconds, 1e-9)).toFixed(1)} per second).`);
  log(`  Made ${session.created} with engine ${session.engine}; this replay uses engine ${engine.version()} from ${path.relative(process.cwd(), pkg) || '.'}.`);
  log(`  Device: ${session.device ? session.device.userAgent : 'unknown'}`);
  log(`  Time between frames (${captured ? 'capture times' : 'times the page was told'}): typically ${percentile(intervals, 0.5).toFixed(0)} ms, 95% under ${percentile(intervals, 0.95).toFixed(0)} ms, longest ${Math.max(...intervals).toFixed(0)} ms.`);
  const deviceMs = frames.map((f) => f.ms).filter((v) => typeof v === 'number');
  if (deviceMs.length) log(`  Engine time on the device: typically ${percentile(deviceMs, 0.5).toFixed(1)} ms per frame, 95% under ${percentile(deviceMs, 0.95).toFixed(1)} ms.`);

  const recorded = session.settings || {};
  // A recording stores the field of view as the engine reports it, which for
  // 60 is 59.99999999999999. Snap that to the half degree it stands for, so
  // that setting it again gives the very same focal length. Recordings made
  // before the field of view was stored were made at the old default of 60.
  const snap = (degrees) => (Math.abs(degrees * 2 - Math.round(degrees * 2)) < 1e-6 ? Math.round(degrees * 2) / 2 : degrees);
  // Whether the engine was given the gyroscope, and the accelerometer, on the
  // device.
  const recordedGyro = recorded.gyro === true;
  const recordedMetres = recorded.acceleration === true;
  const settings = {
    smoothing: options.smoothing ?? recorded.smoothing ?? 0.5,
    scale: options.scale ?? recorded.scale ?? 1.5,
    fieldOfView: options.fov ?? snap(recorded.fieldOfView ?? 60),
    gyro: options.gyro ?? recordedGyro,
    // How the tracker was told to read the gyroscope from the start, if the
    // page remembered that from an earlier session.
    gyroReading: options.gyroReading === undefined ? (recorded.gyroReading ?? null) : options.gyroReading,
    metres: options.metres ?? recordedMetres,
    findsTheLens: options.findsTheLens === true,
  };
  if (!settings.gyro) settings.gyroReading = null;
  const sameReading = (a, b) => (a === null || b === null ? a === b : a.order === b.order && a.delay === b.delay);
  const asRecorded = !options.from && settings.smoothing === recorded.smoothing && settings.scale === recorded.scale
    && Math.abs(settings.fieldOfView - snap(recorded.fieldOfView ?? 60)) < 1e-6
    && settings.gyro === recordedGyro
    && settings.metres === recordedMetres
    && !settings.findsTheLens
    && sameReading(settings.gyroReading, recordedGyro ? (recorded.gyroReading ?? null) : null);

  const shown = run(engine, session, frameFiles, settings);
  const unsmoothed = settings.smoothing === 0 ? shown : run(engine, session, frameFiles, { ...settings, smoothing: 0 });
  // The camera's own idea of its turning, for comparing with the gyroscope.
  const cameraOnly = settings.gyro ? run(engine, session, frameFiles, { ...settings, smoothing: 0, gyro: false, metres: false }) : unsmoothed;
  log(`\nReplay: smoothing ${settings.smoothing}, scene distance ${settings.scale}, field of view ${settings.fieldOfView.toFixed(1)}, gyroscope ${settings.gyro ? 'given to the engine' : 'not given to the engine'}${settings.gyroReading ? ` (read from the start as remembered: ${settings.gyroReading.order} order, ${settings.gyroReading.delay} ms)` : ''}, accelerometer ${settings.metres ? 'given' : 'not given'}; ${shown.msPerFrame.toFixed(1)} ms per frame on this machine.`);

  if (shown.lensFound) {
    const { fieldOfView, doubt, from } = shown.lensFound;
    log(Number.isFinite(fieldOfView) ? `  The engine found the lens: ${fieldOfView.toFixed(1)} degrees, give or take ${(100 * doubt).toFixed(1)}%${from > 0 ? `, drawn through from frame ${from}` : ', near enough to what it was told'}.` : '  The engine did not find the lens.');
  }

  const live = frames.map((f) => ({ pose: f.pose }));
  if (frames.some((f) => f.pose)) {
    const { worst, missing } = poseDifference(shown.results, live);
    if (!asRecorded) log('  Settings differ from the recording, so the poses are not expected to match the recorded ones.');
    else if (worst === 0 && missing === 0) log('  Matches the poses recorded on the device exactly.');
    else log(`  DIFFERS from the poses recorded on the device (largest difference ${worst.toExponential(2)}, ${missing} frames with a pose on one side only). The engine build is probably not the one that made the recording.`);
  }
  // Which way is up is compared by itself: it shows whether the orientation
  // sensor's readings were followed exactly.
  const up = asRecorded ? upDifference(shown.results, frames) : null;
  if (up) {
    if (up.worst === 0 && up.surfaces === 0) log('  Which way is up, and the number of surfaces found, match the device\'s exactly.');
    else log(`  Which way is up DIFFERS from the device's (by up to ${up.worst.toExponential(2)}; ${up.surfaces} of ${up.frames} frames with a different number of surfaces)${shown.tiltExact ? '' : ': this recording does not say which orientation readings the engine had been given'}.`);
  }

  const points = shown.results.map((r) => r.points);
  log(`  Tracked points: typically ${percentile(points, 0.5)}, fewest ${Math.min(...points)}.`);
  const last = [...shown.results].reverse().find((r) => r.pose);
  const first = shown.results.find((r) => r.pose);
  if (first && last) {
    const turned = degrees(norm(rotationVector(relative(quaternionToMatrix(first.pose.rotation), quaternionToMatrix(last.pose.rotation)))));
    const far = Math.max(...shown.results.filter((r) => r.pose).map((r) => norm(r.pose.translation)));
    log(`  Orientation at the end is ${turned.toFixed(1)} degrees from the start; farthest reported position ${far.toFixed(3)} from the start.`);
  }
  log(`  Unsteadiness of the turn from frame to frame: ${shake(shown.results).toFixed(3)} degrees as shown, ${shake(unsmoothed.results).toFixed(3)} unsmoothed.`);
  // Where the engine came back to a part of its map it had left and took
  // the drift out, spreading the correction along the way it had walked.
  const spreads = shown.results.flatMap((r, i) => (r.report && r.report.spread_over > 0 ? [i] : []));
  for (const i of spreads) {
    log(`  Drift taken out at frame ${i}: the map came back into view, and the correction was spread over the ${shown.results[i].report.spread_over} keyframes walked since it was left.`);
  }
  if (shown.gyroUse) {
    const g = shown.gyroUse;
    if (g.status === 'used' || g.usedFrames > 0) {
      log(`  The engine used the gyroscope from frame ${g.usedFrom} on (${g.usedFrames} of ${frames.length} frames): axes in ${g.order || 'no'} order, frames stamped ${Number.isNaN(g.delay) ? '?' : g.delay.toFixed(0)} ms after the motion they show, ${(g.agreement * 100).toFixed(0)}% of the picture's matches explained by its turn.`);
    } else if (g.status === 'rejected') {
      log(`  The engine left the gyroscope out: no way of reading it explains the picture (the best explains ${(g.agreement * 100).toFixed(0)}% of the matches).`);
    } else {
      log('  The engine did not use the gyroscope: the phone turned too little for its readings to be told apart by the picture.');
    }
  }

  if (shown.metresUse) reportMetres(shown, frames, log);
  // Against a code of known size, by the poses the engine gave (unsmoothed:
  // what it measured, rather than what it showed).
  const code = options.codeSize ? reportCode(engine, session, frameFiles, frames, settings, unsmoothed.results, options.codeSize, log) : null;

  const fromMap = shown.results.filter((r) => r.report && r.report.map_points > 0);
  if (fromMap.length) {
    const sizes = fromMap.map((r) => r.report.map_points);
    log(`  The pose was taken from the map in ${fromMap.length} of ${frames.length} frames (typically ${percentile(sizes, 0.5)} mapped points in view).`);
  } else if (shown.results.some((r) => r.report && 'map_points' in r.report)) {
    log('  The pose was never taken from the map: the camera did not travel far enough for one to form.');
  }

  const followed = options.slide || options.held ? pointsFollowed(frameFiles, session) : null;
  const slide = options.slide ? reportSlide(followed, session, settings, { shown, unsmoothed }, log) : null;
  const held = options.held ? reportHeld(engine, session, frameFiles, settings, followed, log) : null;
  const surfaces = options.surfaces ? reportSurfaces(engine, session, frameFiles, settings, log) : null;

  const gyro = session.sensors && session.sensors.motion ? gyroscopeComparison(session, cameraOnly.results) : null;
  if (settings.gyro && gyro) log('\nThe comparison below is of the camera alone (a replay without the gyroscope) with the gyroscope.');
  reportGyroscope(session, gyro, settings.fieldOfView, log);
  const search = options.fovSearch ? searchFieldOfView(engine, session, frameFiles, { ...settings, gyro: false, metres: false }, log) : null;

  if (options.csv) {
    const rows = ['frame,at_ms,points,device_ms,gyro,mode,new_keyframe,matches,turn_inliers,travel_inliers,parallax_deg,travel_share,gyro_gap_deg,map_points,map_refound,map_size,gyro_evidence,slide_px,qx,qy,qz,qw,x,y,z,raw_qx,raw_qy,raw_qz,raw_qw,raw_x,raw_y,raw_z,map_reseated,map_parted,relocalized,reckoned,metres_slipped,metres_applied,units,scale,metres_again,spread_over,metres_doubt'];
    const cells = (pose) => (pose ? [...pose.rotation, ...pose.translation].join(',') : ',,,,,,');
    const told = (report) => (report
      ? [report.mode, report.new_keyframe ? 1 : 0, report.matches, report.turn_inliers, report.travel_inliers, report.parallax_deg, report.travel_share, report.gyro_gap_deg, report.map_points ?? '', report.map_refound ?? '', report.map_size ?? '', report.gyro_evidence ?? ''].join(',')
      : ',,,,,,,,,,,');
    shown.results.forEach((r, i) => {
      const slid = slide && slide.shown && slide.shown.shared[i] !== null ? slide.shown.shared[i].toFixed(3) : '';
      // (The last three were added later and stand at the end, so that the
      // columns before them are where they were.)
      const held = r.report
        ? `${r.report.map_reseated ?? ''},${r.report.map_parted ?? ''},${r.report.relocalized === undefined ? '' : r.report.relocalized ? 1 : 0}`
        : ',,';
      const metres = r.report
        ? `${r.report.reckoned === undefined ? '' : r.report.reckoned ? 1 : 0},${r.report.metres_slipped ?? ''},${r.report.metres_applied ?? ''},${r.units},${r.scale},${r.report.metres_again ? 1 : 0},${r.report.spread_over ?? ''},${r.report.metres_doubt ?? ''}`
        : `,,,${r.units},${r.scale},,,`;
      rows.push(`${i},${frames[i].at},${r.points},${frames[i].ms ?? ''},${r.gyro},${told(r.report)},${slid},${cells(r.pose)},${cells(unsmoothed.results[i].pose)},${held},${metres}`);
    });
    writeFileSync(options.csv, `${rows.join('\n')}\n`);
    log(`\nWrote ${options.csv}`);
  }
  return { session, shown, unsmoothed, cameraOnly, gyro, followed, slide, held, surfaces, search, asRecorded, up, code };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  replay(parseArguments(process.argv.slice(2))).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
