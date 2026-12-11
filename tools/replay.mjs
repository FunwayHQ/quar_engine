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
 *   --fov-search        replay with a range of fields of view and report
 *                       which one fits the recording
 *   --csv <file>        write per-frame results as CSV
 *
 * A recording (made with docs/record.html) holds the exact grey frames the
 * engine was given, so the replay is bit-identical to the session: with the
 * recorded settings and the same engine build it must reproduce the recorded
 * poses exactly, and it says so. It then reports how steady the pose is and,
 * where the phone's gyroscope was recorded, how the camera's idea of rotation
 * compares with it: the delay between the two, in which order the device
 * names its gyroscope axes, and how far the camera's turn is from the
 * gyroscope's frame by frame. --fov-search finds the camera's field of view.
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
function readPgm(file) {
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

/** Run the frames of a recording through a fresh tracker. */
function run(engine, session, frameFiles, { smoothing, scale, fieldOfView }) {
  const { width, height } = session.processing;
  const tracker = new engine.Tracker6DoFHandle(width, height);
  // Only touch the field of view when it really differs: setting it again,
  // even to the same number, recomputes the focal length and the result can
  // differ in the last bit, which is enough to break an exact replay.
  if (fieldOfView && Math.abs(tracker.get_field_of_view() - fieldOfView) > 1e-6
    && !tracker.set_field_of_view(fieldOfView)) {
    throw new Error(`Field of view ${fieldOfView} is out of range.`);
  }
  tracker.set_scale(scale);
  tracker.set_smoothing(smoothing);
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  const results = [];
  let total = 0;
  for (const file of frameFiles) {
    const { grey } = readPgm(file());
    for (let i = 0, o = 0; i < grey.length; i += 1, o += 4) {
      rgba[o] = grey[i];
      rgba[o + 1] = grey[i];
      rgba[o + 2] = grey[i];
    }
    const began = performance.now();
    const pose = tracker.process_frame(rgba, width, height);
    total += performance.now() - began;
    results.push({
      pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
      points: tracker.tracked_points(),
    });
  }
  tracker.free();
  return { results, msPerFrame: total / Math.max(1, frameFiles.length) };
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

// ------------------------------------------------------------------- main

function parseArguments(argv) {
  const options = { pkg: null, smoothing: null, scale: null, fov: null, fovSearch: false, csv: null, file: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--pkg') options.pkg = argv[++i];
    else if (arg === '--smoothing') options.smoothing = Number(argv[++i]);
    else if (arg === '--scale') options.scale = Number(argv[++i]);
    else if (arg === '--fov') options.fov = Number(argv[++i]);
    else if (arg === '--fov-search') options.fovSearch = true;
    else if (arg === '--csv') options.csv = argv[++i];
    else if (!arg.startsWith('--') && !options.file) options.file = arg;
    else throw new Error(`Unknown option ${arg}`);
  }
  if (!options.file) throw new Error('Usage: node tools/replay.mjs <recording.zip> [--pkg dir] [--smoothing 0..1] [--scale x] [--fov degrees] [--fov-search] [--csv file]');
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
  for (const f of frames) f.at = captured ? f.captureTime : f.at;
  if (frameFiles.length !== frames.length) throw new Error(`session.json lists ${frames.length} frames, the zip holds ${frameFiles.length}.`);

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
  const settings = {
    smoothing: options.smoothing ?? recorded.smoothing ?? 0.5,
    scale: options.scale ?? recorded.scale ?? 1.5,
    fieldOfView: options.fov ?? snap(recorded.fieldOfView ?? 60),
  };
  const asRecorded = settings.smoothing === recorded.smoothing && settings.scale === recorded.scale
    && Math.abs(settings.fieldOfView - snap(recorded.fieldOfView ?? 60)) < 1e-6;

  const shown = run(engine, session, frameFiles, settings);
  const unsmoothed = settings.smoothing === 0 ? shown : run(engine, session, frameFiles, { ...settings, smoothing: 0 });
  log(`\nReplay: smoothing ${settings.smoothing}, scene distance ${settings.scale}, field of view ${settings.fieldOfView.toFixed(1)}; ${shown.msPerFrame.toFixed(1)} ms per frame on this machine.`);

  const live = frames.map((f) => ({ pose: f.pose }));
  if (frames.some((f) => f.pose)) {
    const { worst, missing } = poseDifference(shown.results, live);
    if (!asRecorded) log('  Settings differ from the recording, so the poses are not expected to match the recorded ones.');
    else if (worst === 0 && missing === 0) log('  Matches the poses recorded on the device exactly.');
    else log(`  DIFFERS from the poses recorded on the device (largest difference ${worst.toExponential(2)}, ${missing} frames with a pose on one side only). The engine build is probably not the one that made the recording.`);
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

  const gyro = session.sensors && session.sensors.motion ? gyroscopeComparison(session, unsmoothed.results) : null;
  reportGyroscope(session, gyro, settings.fieldOfView, log);
  const search = options.fovSearch ? searchFieldOfView(engine, session, frameFiles, settings, log) : null;

  if (options.csv) {
    const rows = ['frame,at_ms,points,device_ms,qx,qy,qz,qw,x,y,z,raw_qx,raw_qy,raw_qz,raw_qw,raw_x,raw_y,raw_z'];
    const cells = (pose) => (pose ? [...pose.rotation, ...pose.translation].join(',') : ',,,,,,');
    shown.results.forEach((r, i) => {
      rows.push(`${i},${frames[i].at},${r.points},${frames[i].ms ?? ''},${cells(r.pose)},${cells(unsmoothed.results[i].pose)}`);
    });
    writeFileSync(options.csv, `${rows.join('\n')}\n`);
    log(`\nWrote ${options.csv}`);
  }
  return { session, shown, unsmoothed, gyro, search, asRecorded };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  replay(parseArguments(process.argv.slice(2))).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
