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
import { copyFileSync, readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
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

test('the engine the site carries says nothing of the machine it was built on', { skip: process.env.QUAR_PKG ? 'another build' : false }, () => {
  const wasm = readFileSync(path.join(pkg, 'quar_engine_bg.wasm')).toString('latin1');
  assert.doesNotMatch(wasm, /\/Users\/|\/home\/|\\Users\\/, 'built without scripts/build-engine.sh');
});

test('a frame that is not what it is said to be is let pass, and the engine goes on', () => {
  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  const frame = (i) => { const { R, C } = truePose(0.01 * i); return renderer.render(R, C); };
  assert.throws(() => new engine.Tracker6DoFHandle(0, 0), /wait until the video has one/);

  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  assert.ok(tracker.process_frame_at(frame(0), SIM.width, SIM.height, 0));
  // Fewer bytes than its size asks for, and no size at all.
  assert.ok(!tracker.process_frame_at(frame(1).slice(0, 4000), SIM.width, SIM.height, 33));
  assert.ok(!tracker.process_frame_at(new Uint8Array(0), 0, 0, 40));
  assert.ok(tracker.process_frame_at(frame(1), SIM.width, SIM.height, 66), 'the next good frame is tracked');
  assert.ok(tracker.tracked_points() > 40);
  // Pictures of another shape: tracking begins again in the new frame, the lens the same.
  const [w, h] = [SIM.width, SIM.height / 2];
  const strip = (i) => frame(i).slice(SIM.width * (SIM.height / 4) * 4, SIM.width * (SIM.height / 4) * 4 + w * h * 4);
  assert.ok(tracker.process_frame_at(strip(2), w, h, 100));
  assert.equal(tracker.frames_turned(), 0);
  assert.ok(Math.abs(tracker.get_field_of_view() - sim.SIM_FIELD_OF_VIEW) < 1e-6);
  assert.deepEqual([...tracker.get_pose().translation], [0, 0, 0]);
  assert.ok(tracker.process_frame_at(strip(3), w, h, 133));
  tracker.reset();
  tracker.free();

  // The detectors, the same way.
  const qr = new engine.QrDetectorHandle();
  assert.equal(qr.set_intrinsics(Number.NaN, 500, 320, 240), false);
  assert.equal(qr.set_intrinsics(500, 0, 320, 240), false);
  assert.equal(qr.set_intrinsics(500, 500, 320, 240), true);
  assert.deepEqual(qr.detect(new Uint8Array(100), 640, 480), []);
  qr.free();
  const targets = new engine.ImageTargetDetectorHandle();
  assert.equal(targets.set_intrinsics(-5, 500, 320, 240), false);
  assert.deepEqual(targets.detect(new Uint8Array(100), 640, 480), []);
  assert.deepEqual(targets.detect(frame(3), SIM.width, SIM.height), []);
  targets.free();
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

test('a phone turned on its side stays in its world', () => {
  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  const [w, h] = [SIM.height, SIM.width];
  // The picture as the browser gives it once the screen has turned, the top of the room to the right or to the left.
  const onItsSide = (seen, right) => {
    const turned = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const from = right ? (w - 1 - x) * h + y : x * h + (h - 1 - y);
        for (let k = 0; k < 4; k += 1) turned[(y * w + x) * 4 + k] = seen[from * 4 + k];
      }
    }
    return turned;
  };
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  tracker.set_scale(sim.typicalDistance(sim.makeRoom(), intrinsics()));
  const said = [];
  let worst = 0;
  let anchor;
  for (let i = 0; i < 120; i += 1) {
    const { R, C } = truePose((2 * Math.PI * i) / 450);
    const seen = renderer.render(R, C);
    const side = i < 50 || i >= 100 ? null : i < 75 ? 'right' : 'left';
    // (From one side straight to the other only gravity or the screen's angle can tell: back upright between them.)
    if (i === 75) assert.ok(tracker.process_frame_at(seen, SIM.width, SIM.height, (i - 0.5) * 33));
    const pose = side
      ? tracker.process_frame_at(onItsSide(seen, side === 'right'), w, h, i * 33)
      : tracker.process_frame_at(seen, SIM.width, SIM.height, i * 33);
    assert.ok(pose, `no pose for frame ${i}`);
    if (i % 25 === 24) said.push(tracker.frames_turned());
    // The camera whose picture it is: turned about the way it looks.
    const about = side === 'right' ? [0, 1, 0, -1, 0, 0, 0, 0, 1] : side === 'left' ? [0, -1, 0, 1, 0, 0, 0, 0, 1] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const truth = multiply(R, about);
    const k = side ? intrinsics(w, h) : intrinsics();
    const [a, b] = [project(k, truth, C, CUBE), project(k, quaternionToMatrix(pose.rotation), pose.translation, CUBE)];
    worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1]));
    if (i === 40) anchor = tracker.place_anchor(...CUBE);
    if (i > 40) assert.ok(tracker.anchor_pose(anchor).located);
    assert.ok(Math.abs(tracker.get_field_of_view() - sim.SIM_FIELD_OF_VIEW) < 1e-6);
  }
  assert.deepEqual([...said].map((s) => s % 180), [0, 0, 90, 90, 0].slice(0, said.length));
  assert.notEqual(said[2], said[3], 'one side is not the other');
  assert.ok(worst < 8, `${worst.toFixed(1)} px off at worst`);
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

test('after the lens is covered, the tracker finds its place again', () => {
  // The landing page's room, the camera alone. Once round the path; then a
  // hand covers the lens while the camera turns from looking 11 degrees to
  // one side to 11 degrees to the other and steps half a metre aside. When
  // the picture comes back nothing says where the camera went, and the
  // tracker begins again from where it lost the picture. The map is
  // recognised in the picture, and the pose is taken from it.
  const k = intrinsics();
  const room = sim.makeRoom();
  const renderer = new sim.FrameRenderer(room, k);
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  tracker.set_scale(sim.typicalDistance(room, k));
  tracker.set_smoothing(0);
  const dark = new Uint8ClampedArray(SIM.width * SIM.height * 4).fill(12);
  const frames = 450;
  const [covered, uncovered] = [frames + 112, frames + 337];
  const cube = []; // how far from its place the cube is drawn, per frame
  let found = -1;
  for (let i = 0; i < 2 * frames; i += 1) {
    const truth = truePose((2 * Math.PI * i) / frames);
    const dim = i >= covered && i < uncovered;
    const pose = tracker.process_frame(dim ? dark : renderer.render(truth.R, truth.C), SIM.width, SIM.height);
    if (found < 0 && i >= uncovered && tracker.frame_report().relocalized) found = i;
    const a = project(k, truth.R, truth.C, CUBE);
    const b = project(k, quaternionToMatrix(pose.rotation), pose.translation, CUBE);
    cube.push(Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  tracker.free();
  const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  // Without the map the cube would stay where the tracker lost the picture.
  assert.ok(cube[uncovered - 1] > 100, `the cube was only ${cube[uncovered - 1].toFixed(1)} px out before the picture came back`);
  assert.equal(found, uncovered, `found its place again at frame ${found} (the picture came back at ${uncovered})`);
  const before = cube.slice(frames, covered);
  const since = cube.slice(found);
  // Measured when written: found again in the very picture that came back
  // (219 px out until then); the cube 3.3 px from its place typically in the
  // round before the cover, 2.9 after (worst 4.8).
  assert.ok(mean(since) < 4, `the cube is drawn ${mean(since).toFixed(1)} px from its place typically after the picture came back (before the cover ${mean(before).toFixed(1)})`);
  assert.ok(Math.max(...since) < 10, `and up to ${Math.max(...since).toFixed(1)} px`);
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

test('each tutorial\'s QR code reads as the address of its finished page', () => {
  // The codes the tutorials show beside their text, written by the site's
  // own encoder (scripts/qr_svg.py): drawn 8 pixels to a module with the
  // SVG's white margin, on a grey wall, and read back by the engine.
  const folder = path.join(repo, 'docs', 'tutorials');
  const pages = readdirSync(folder).filter((name) => name.endsWith('.html') && name !== 'index.html');
  assert.ok(pages.length >= 9, `${pages.length} tutorials`);
  const [width, height, module] = [640, 480, 8];
  const detector = new engine.QrDetectorHandle();
  detector.set_intrinsics(600, 600, width / 2, height / 2);
  detector.set_qr_size(0.1);
  for (const name of pages) {
    const html = readFileSync(path.join(folder, name), 'utf8');
    const svg = html.match(/<svg class="qr" viewBox="0 0 (\d+) \1"[^>]*>.*?<\/svg>/s);
    assert.ok(svg, `${name} has a QR code`);
    const side = Number(svg[1]);
    const finished = html.match(/<a class="btn btn-primary" href="try\/([^"]+)">/)[1];
    const dark = new Set();
    for (const [, x, y, run] of svg[0].matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let k = 0; k < Number(run); k += 1) dark.add(`${Number(x) + k},${y}`);
    }
    const rgba = new Uint8ClampedArray(width * height * 4);
    const [left, top] = [Math.round((width - side * module) / 2), Math.round((height - side * module) / 2)];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const [u, v] = [Math.floor((x - left) / module), Math.floor((y - top) / module)];
        const inside = u >= 0 && v >= 0 && u < side && v < side;
        const grey = inside ? (dark.has(`${u},${v}`) ? 20 : 240) : 128;
        rgba.fill(grey, (y * width + x) * 4, (y * width + x) * 4 + 3);
        rgba[(y * width + x) * 4 + 3] = 255;
      }
    }
    const found = detector.detect(rgba, width, height);
    assert.equal(found.length, 1, name);
    assert.equal(found[0].decoded, true, name);
    assert.equal(found[0].text, `https://engine.quar.pro/tutorials/try/${finished}`, name);
  }
  detector.free();
});

test('a picture is found, then followed from frame to frame, and let go when it is gone', () => {
  // A made-up picture 240 x 180: rectangles of many greys on a mid grey.
  const [pw, ph] = [240, 180];
  let seed = 12345;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const picture = new Float64Array(pw * ph).fill(128);
  for (let k = 0; k < 90; k += 1) {
    const [x0, y0] = [Math.floor(random() * pw), Math.floor(random() * ph)];
    const [w, h] = [6 + Math.floor(random() * 40), 6 + Math.floor(random() * 30)];
    const value = Math.floor(random() * 256);
    for (let y = y0; y < Math.min(ph, y0 + h); y += 1) picture.fill(value, y * pw + x0, y * pw + Math.min(pw, x0 + w));
  }
  const rgba = (grey) => {
    const out = new Uint8ClampedArray(grey.length * 4).fill(255);
    grey.forEach((g, i) => out.fill(Math.round(g), 4 * i, 4 * i + 3));
    return out;
  };
  const detector = new engine.ImageTargetDetectorHandle();
  assert.equal(detector.add_template('made up', rgba(picture), pw, ph, 0.2), true);
  const [width, height, focal] = [640, 480, 500];
  detector.set_intrinsics(focal, focal, width / 2, height / 2);

  // The picture facing the camera, moved a few pixels a frame and growing a
  // little: picture pixel (u, v) is seen at (ox + s u, oy + s v).
  const drawn = ({ ox, oy, s }) => {
    const frame = new Float64Array(width * height).fill(90);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const [u, v] = [(x - ox) / s, (y - oy) / s];
        if (u < 0 || v < 0 || u > pw - 1 || v > ph - 1) continue;
        const [u0, v0] = [Math.min(Math.floor(u), pw - 2), Math.min(Math.floor(v), ph - 2)];
        const [fu, fv] = [u - u0, v - v0];
        const at = (du, dv) => picture[(v0 + dv) * pw + u0 + du];
        frame[y * width + x] = (at(0, 0) * (1 - fu) + at(1, 0) * fu) * (1 - fv) + (at(0, 1) * (1 - fu) + at(1, 1) * fu) * fv;
      }
    }
    return rgba(frame);
  };
  const views = [0, 1, 2, 3, 4, 5].map((i) => ({ ox: 180 + 5.3 * i, oy: 140 + 2.1 * i, s: 1 + 0.02 * i }));
  const said = views.map((view) => detector.track(drawn(view), width, height));
  assert.deepEqual(
    said.map((found) => found.map((f) => [f.template_id, f.followed])),
    [[['made up', false]], ...views.slice(1).map(() => [['made up', true]])],
  );
  assert.equal(detector.following_count(), 1);
  said.forEach(([found], i) => {
    const { ox, oy, s } = views[i];
    const corners = [
      [found.corner_tl_x, found.corner_tl_y, ox, oy],
      [found.corner_tr_x, found.corner_tr_y, ox + s * pw, oy],
      [found.corner_br_x, found.corner_br_y, ox + s * pw, oy + s * ph],
      [found.corner_bl_x, found.corner_bl_y, ox, oy + s * ph],
    ];
    const worst = Math.max(...corners.map(([x, y, tx, ty]) => Math.hypot(x - tx, y - ty)));
    // Found afresh, then measured against the picture itself.
    assert.ok(worst < (found.followed ? 0.5 : 1.5), `frame ${i}: corners ${worst.toFixed(2)} px out`);
    // 20 cm wide, seen s * 240 px wide through a 500 px focal length.
    const distance = (0.2 * focal) / (s * pw);
    assert.ok(Math.abs(found.pose_tz - distance) < 0.01 * distance, `frame ${i}: ${found.pose_tz} m away, not ${distance}`);
  });

  // Gone: let go. Forgotten: found afresh.
  const wall = rgba(new Float64Array(width * height).fill(90));
  assert.deepEqual(detector.track(wall, width, height), []);
  assert.equal(detector.following_count(), 0);
  assert.equal(detector.track(drawn(views[0]), width, height)[0].followed, false);
  detector.forget();
  assert.equal(detector.following_count(), 0);
  assert.equal(detector.track(drawn(views[0]), width, height)[0].followed, false);
  detector.free();
});

test('a label round a bottle is found, with its place, and followed as the bottle turns', () => {
  // A made-up label 240 x 180 round a bottle 8 cm across, 10 cm down its
  // side: it goes (240 / 180) x 10 / 4 = 3.33 radians round.
  const [pw, ph] = [240, 180];
  const [radius, side] = [0.04, 0.1];
  const arc = ((pw / ph) * side) / radius;
  let seed = 4242;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const label = new Float64Array(pw * ph).fill(128);
  for (let k = 0; k < 90; k += 1) {
    const [x0, y0] = [Math.floor(random() * pw), Math.floor(random() * ph)];
    const [w, h] = [6 + Math.floor(random() * 40), 6 + Math.floor(random() * 30)];
    const value = Math.floor(random() * 256);
    for (let y = y0; y < Math.min(ph, y0 + h); y += 1) label.fill(value, y * pw + x0, y * pw + Math.min(pw, x0 + w));
  }
  const rgba = (grey) => {
    const out = new Uint8ClampedArray(grey.length * 4).fill(255);
    grey.forEach((g, i) => out.fill(Math.round(g), 4 * i, 4 * i + 3));
    return out;
  };
  const sample = (u, v) => {
    if (u < 0 || v < 0 || u > pw - 1 || v > ph - 1) return null;
    const [u0, v0] = [Math.min(Math.floor(u), pw - 2), Math.min(Math.floor(v), ph - 2)];
    const [fu, fv] = [u - u0, v - v0];
    const at = (du, dv) => label[(v0 + dv) * pw + u0 + du];
    return (at(0, 0) * (1 - fu) + at(1, 0) * fu) * (1 - fv) + (at(0, 1) * (1 - fu) + at(1, 1) * fu) * fv;
  };
  const detector = new engine.ImageTargetDetectorHandle();
  assert.equal(detector.add_curved_template('label', rgba(label), pw, ph, radius, radius, side), true);
  // A label that would go round more than once is refused.
  assert.equal(detector.add_curved_template('too long', rgba(label), pw, ph, 0.005, 0.005, side), false);
  const [width, height, focal] = [640, 480, 500];
  detector.set_intrinsics(focal, focal, width / 2, height / 2);

  // The bottle upright, its axis `distance` ahead and `aside` to the right,
  // turned `spin` radians on its axis. Each pixel's line of sight is
  // followed to the bottle's side (four points to a pixel).
  const drawn = ({ aside, distance, spin }) => {
    const frame = new Float64Array(width * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        for (const [sx, sy] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
          const [dx, dy] = [(x + sx - width / 2) / focal, (y + sy - height / 2) / focal];
          const a = dx * dx + 1;
          const b = -2 * (dx * aside + distance);
          const c = aside * aside + distance * distance - radius * radius;
          const disc = b * b - 4 * a * c;
          let grey = 90; // the wall behind
          if (disc >= 0) {
            const l = (-b - Math.sqrt(disc)) / (2 * a);
            const [px, py, pz] = [l * dx - aside, l * dy, l - distance];
            if (Math.abs(py) <= side / 2) {
              const angle = Math.atan2(px, -pz) + spin;
              grey = sample((angle / arc + 0.5) * pw, (py / side + 0.5) * ph) ?? 40; // the bare bottle
            }
          }
          sum += grey;
        }
        frame[y * width + x] = sum / 4;
      }
    }
    return rgba(frame);
  };
  const views = [0, 1, 2, 3, 4, 5].map((i) => ({ aside: 0.01 + 0.004 * i, distance: 0.4 - 0.005 * i, spin: 0.1 * i - 0.25 }));
  const said = views.map((view) => detector.track(drawn(view), width, height));
  assert.deepEqual(
    said.map((found) => found.map((f) => [f.template_id, f.followed, f.curved])),
    [[['label', false, true]], ...views.slice(1).map(() => [['label', true, true]])],
  );
  said.forEach(([found], i) => {
    const { aside, distance, spin } = views[i];
    // Its pose is the bottle's: on its axis, turned about it.
    assert.ok(Math.abs(found.pose_tz - distance) < 0.01 * distance, `frame ${i}: ${found.pose_tz} m away, not ${distance}`);
    assert.ok(Math.abs(found.pose_tx - aside) < 0.003, `frame ${i}: ${found.pose_tx} m aside, not ${aside}`);
    const turned = 2 * Math.atan2(found.pose_qy, found.pose_qw);
    assert.ok(Math.abs(turned - spin) < 0.03, `frame ${i}: turned ${turned.toFixed(3)} rad, not ${spin.toFixed(3)}`);
    // The outline runs round the part in view, within the bottle's outline.
    assert.equal(found.outline.length, 120);
    const xs = found.outline.filter((_, k) => k % 2 === 0);
    const middle = width / 2 + (focal * aside) / distance;
    const across = (focal * radius) / Math.sqrt(distance * distance - radius * radius);
    assert.ok(xs.every((x) => Math.abs(x - middle) < across + 2), `frame ${i}: the outline reaches past the bottle`);
  });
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
 * What a phone's accelerometer would report at `t` (ms) for the simulated
 * camera, the room taken to be in metres: `acceleration` and
 * `accelerationIncludingGravity` in the device's axes, with WebKit's sign
 * (`[x, y, z, gx, gy, gz]`).
 */
function accelerometerAt(t) {
  const at = (ms) => truePose(phaseAt(ms)).C;
  const [ahead, now, behind] = [at(t + 2), at(t), at(t - 2)];
  const a = [0, 1, 2].map((i) => ((ahead[i] - 2 * now[i] + behind[i]) * 1e6) / 4);
  const { R } = truePose(phaseAt(t));
  const device = (v) => {
    const c = [0, 1, 2].map((i) => R[i] * v[0] + R[3 + i] * v[1] + R[6 + i] * v[2]);
    return [-c[0], c[1], c[2]];
  };
  return [...device(a), ...device([a[0], a[1] - 9.81, a[2]])];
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

test('after a hole in its readings the gyroscope is soon in use again', () => {
  // The page held up for a sixth of a second, as when something is put down.
  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  tracker.set_gyro_reading('webkit', 0);
  const used = [];
  let sent = -100;
  for (let i = 0; i < 90; i += 1) {
    const ms = (i * 1000) / 30;
    for (; sent <= ms + 1; sent += 16) {
      if (sent > 1500 && sent < 1660) continue;
      tracker.push_rotation_rate(sent, ...gyroscopeAt(sent, 'webkit'), 0);
    }
    const { R, C } = truePose(phaseAt(ms));
    tracker.process_frame_at(renderer.render(R, C), SIM.width, SIM.height, ms);
    used.push(tracker.frame_report().gyro_used);
  }
  const from = Math.ceil(1.5 * 30);
  assert.ok(used.slice(5, from).every(Boolean), 'in use before the hole');
  const out = used.slice(from).filter((is) => !is).length;
  assert.ok(out <= 8, `out of use for ${out} frames`); // five are the hole itself
  assert.ok(used.slice(from + 12).every(Boolean), 'in use for good after it');
  tracker.free();
});

test('readings by a clock that starts again are heard', () => {
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  // One stray reading stamped far ahead, then the usual ones.
  tracker.push_rotation_rate(1e12, 0, 0, 0, 0);
  tracker.push_acceleration(1e12, 0, 0, 0, 0, 0, 9.81, 0);
  let sent = -100;
  // (Long enough for the measure of metres to have used them.)
  for (let i = 0; i < 120; i += 1) {
    const ms = (i * 1000) / 30;
    for (; sent <= ms + 40; sent += 10) {
      tracker.push_rotation_rate(sent, ...gyroscopeAt(sent, 'webkit'), 0);
      tracker.push_acceleration(sent, ...accelerometerAt(sent), 0);
    }
    const { R, C } = truePose(phaseAt(ms));
    tracker.process_frame_at(renderer.render(R, C), SIM.width, SIM.height, ms);
  }
  assert.equal(tracker.gyro_status(), 'used', tracker.gyro_waiting_for());
  assert.notEqual(tracker.metres_waiting_for(), 'readings');
  tracker.free();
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

test('the engine learns which way is up from the orientation sensor', () => {
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  // Nothing said yet: up is taken to be the top of the first picture.
  assert.equal(tracker.up_source(), 'assumed');
  assert.deepEqual(Array.from(tracker.get_up()), [0, -1, 0]);

  // A phone tilted half way down, as `deviceorientation` reports it (no
  // heading on this device: NaN). The reading is taken in with a frame.
  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  const { R, C } = truePose(0);
  tracker.push_orientation(0, Number.NaN, 45, 0, 0);
  tracker.process_frame(renderer.render(R, C), SIM.width, SIM.height);
  assert.equal(tracker.up_source(), 'sensor');
  const up = Array.from(tracker.get_up());
  const half = Math.SQRT1_2;
  for (const [got, want] of [[up[0], 0], [up[1], -half], [up[2], -half]]) assert.ok(Math.abs(got - want) < 1e-9, `${up}`);

  // A page that knows better says so; nonsense is refused.
  assert.equal(tracker.set_up(0, 0, 0), false);
  assert.equal(tracker.set_up(Number.NaN, 1, 0), false);
  assert.equal(tracker.up_source(), 'sensor');
  assert.equal(tracker.set_up(0, 0, -2), true);
  assert.equal(tracker.up_source(), 'told');
  assert.deepEqual(Array.from(tracker.get_up()), [0, 0, -1]);
  // A new world: nothing is known again.
  tracker.reset();
  assert.equal(tracker.up_source(), 'assumed');
  assert.equal(tracker.surface_count(), 0);
  assert.equal(tracker.surfaces().length, 0);
  assert.equal(tracker.hit_test(SIM.width / 2, SIM.height / 2), null);
  tracker.free();
});

test('a floor and a wall are found in the map, and a line of sight lands on them', () => {
  // A room of its own: a floor 1.2 below the camera and a wall 6 ahead,
  // both with things on them to see. The camera is held upright, looking
  // at the wall, and steps to the right for eight seconds, turning a
  // little to either side as it goes.
  const random = sim.mulberry32(41);
  const room = [];
  const add = (x, y, z) => {
    const cells = new Float32Array(SIM.tagCells * SIM.tagCells);
    for (let i = 0; i < cells.length; i += 1) cells[i] = random() < 0.5 ? 40 + random() * 40 : 170 + random() * 80;
    room.push({ p: [x, y, z], cells });
  };
  for (let i = 0; i < 320; i += 1) add((random() - 0.5) * 6, 1.2, 1.5 + random() * 4.5);
  for (let i = 0; i < 260; i += 1) add((random() - 0.5) * 7, -1.6 + random() * 2.8, 6);

  const k = intrinsics();
  const renderer = new sim.FrameRenderer(room, k);
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  // Positions in the room's own units: the scene is this far away.
  const far = sim.typicalDistance(room, k);
  tracker.set_scale(far);
  const frames = 240;
  const seenAt = new Map();
  const landings = new Map();
  for (let i = 0; i < frames; i += 1) {
    const s = i / (frames - 1);
    const R = sim.rotationY((4 * Math.PI / 180) * Math.sin(5 * s));
    const C = [0.9 * s, 0.02 * Math.sin(9 * s), 0.3 * s];
    // Up stays the top of the picture, and the orientation sensor says so.
    tracker.push_orientation((i * 1000) / 30, 0, 90, 0, 0);
    assert.ok(tracker.process_frame(renderer.render(R, C), SIM.width, SIM.height));
    for (const surface of tracker.surfaces()) if (!seenAt.has(surface.id)) seenAt.set(surface.id, i);
    // What looks down at the floor land on, as the session goes: the
    // first landing of each kind.
    for (const across of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      for (const down of [0.7, 0.8, 0.9, 0.97]) {
        const under = tracker.hit_test(SIM.width * across, SIM.height * down);
        if (under && !landings.has(under.kind)) landings.set(under.kind, { ...under, frame: i });
      }
    }
  }
  assert.equal(tracker.up_source(), 'sensor');
  const degreesFrom = (a, b) => (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI;
  // Carried into the world by the tracker's own orientation, frame by frame.
  const up = Array.from(tracker.get_up());
  assert.ok(degreesFrom(up, [0, -1, 0]) < 0.5, `up is ${up}`);

  const surfaces = tracker.surfaces();
  assert.equal(tracker.surface_count(), surfaces.length);
  const floor = surfaces.find((surface) => surface.floor);
  const wall = surfaces.find((surface) => surface.upright);
  assert.ok(floor, `no floor among ${JSON.stringify(surfaces.map((surface) => [surface.id, surface.upright, surface.points]))}`);
  assert.ok(wall, 'no wall');

  // The floor: level, facing up (Y points down), about 1.2 below.
  assert.equal(floor.upright, false);
  assert.ok(degreesFrom(floor.normal, [0, -1, 0]) < 3, `the floor faces ${floor.normal}`);
  assert.ok(Math.abs(floor.centre[1] - 1.2) < 0.2, `the floor is ${floor.centre[1].toFixed(2)} below`);
  assert.ok(floor.points >= 20 && floor.area > 1, `${floor.points} points, area ${floor.area.toFixed(2)}`);
  assert.ok(floor.outline.length >= 9 && floor.outline.length % 3 === 0);
  assert.ok(floor.thickness > 0);
  // The wall: plumb, facing the camera, about 6 ahead.
  assert.equal(wall.floor, false);
  assert.ok(degreesFrom(wall.normal, [0, 0, -1]) < 3, `the wall faces ${wall.normal}`);
  const lean = wall.normal[0] * up[0] + wall.normal[1] * up[1] + wall.normal[2] * up[2];
  assert.ok(Math.abs(lean) < 1e-9, `the wall does not stand plumb by the engine's own up (${lean})`);
  assert.ok(Math.abs(wall.centre[2] - 6) < 0.6, `the wall is ${wall.centre[2].toFixed(2)} ahead`);
  // Each kept its number from the frame it was first seen in.
  assert.ok(seenAt.get(floor.id) < frames / 2, `the floor showed at frame ${seenAt.get(floor.id)}`);
  assert.ok(Number.isInteger(floor.id) && Number.isInteger(wall.id) && floor.id !== wall.id);

  // The middle of the bottom of the picture looks down at the floor, the
  // middle of the picture at the wall, and straight up there is nothing.
  const down = tracker.hit_test(SIM.width / 2, SIM.height * 0.9);
  assert.ok(down, 'nothing under a look at the floor');
  assert.equal(down.upright, false);
  assert.ok(Math.abs(down.position[1] - floor.centre[1]) < 0.15, `landed ${down.position[1].toFixed(2)} below`);
  assert.ok(degreesFrom(down.normal, floor.normal) < 1);
  assert.ok(['surface', 'beyond', 'points'].includes(down.kind));
  const ahead = tracker.hit_test(SIM.width / 2, SIM.height / 2);
  assert.ok(ahead && ahead.upright, 'the middle of the picture is not on the wall');
  assert.equal(ahead.surface, wall.id);
  assert.ok(Math.abs(ahead.distance - Math.hypot(...ahead.position.map((v, i) => v - tracker.get_pose().translation[i]))) < 1e-6);
  // Before the floor was a surface, a look down landed on the mapped
  // points that lie level together there: no surface to name, which is
  // said as null. And once it was one, a look past its outline landed on
  // the floor continued.
  const patch = landings.get('points');
  assert.ok(patch, `kinds of landing seen: ${[...landings.keys()]}`);
  assert.ok(patch.frame < seenAt.get(floor.id), `a patch at frame ${patch.frame}, the floor from ${seenAt.get(floor.id)}`);
  assert.equal(patch.surface, null);
  assert.equal(patch.upright, false);
  assert.ok(patch.points >= 5);
  assert.ok(Math.abs(patch.position[1] - 1.2) < 0.2, `the patch lies ${patch.position[1].toFixed(2)} below`);
  const continued = landings.get('beyond');
  assert.ok(continued, `kinds of landing seen: ${[...landings.keys()]}`);
  assert.equal(continued.surface, floor.id);
  assert.ok(continued.frame >= seenAt.get(floor.id));
  assert.equal(tracker.hit_test_ray(0, 0, 0, 0, -1, 0), null);
  assert.equal(tracker.hit_test_ray(0, 0, 0, 0, 0, 0), null);
  const along = tracker.hit_test_ray(0.5, 0, 0, 0, 0, 1);
  assert.ok(along && along.upright && Math.abs(along.position[2] - wall.centre[2]) < 0.2);

  // Something hung where the middle of the picture lands is kept there.
  const hung = tracker.place_anchor(...ahead.position);
  assert.ok(Number.isInteger(hung));
  assert.deepEqual(tracker.anchor_pose(hung), { position: ahead.position, rotation: [0, 0, 0, 1], scale: 1, located: true });

  // The world in other units takes the surfaces along, and what is anchored.
  tracker.set_scale(2 * far);
  const doubled = tracker.surfaces().find((surface) => surface.id === floor.id);
  assert.ok(Math.abs(doubled.centre[1] - 2 * floor.centre[1]) < 1e-6);
  assert.ok(Math.abs(doubled.area - 4 * floor.area) < 1e-6 * floor.area);
  tracker.anchor_pose(hung).position.forEach((value, i) => assert.ok(Math.abs(value - 2 * ahead.position[i]) < 1e-6));
  // What stands on the anchor is to be made as much larger.
  assert.ok(Math.abs(tracker.anchor_pose(hung).scale - 2) < 1e-6);
  tracker.clear_map_points();
  assert.equal(tracker.surface_count(), 0);
  tracker.free();
});

test('anchors are kept until they are let go or tracking starts afresh', () => {
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  assert.equal(tracker.anchor_count(), 0);
  assert.equal(tracker.anchor_pose(0), null);
  // A position that is not one is not kept.
  assert.equal(tracker.place_anchor(NaN, 0, 1), undefined);

  const first = tracker.place_anchor(0.25, 0.125, 1.5);
  const second = tracker.place_anchor(-1, 0, 2);
  assert.ok(Number.isInteger(first) && Number.isInteger(second) && first !== second);
  assert.equal(tracker.anchor_count(), 2);
  // Where it was put, the world neither turned nor made larger under it,
  // and on the part of the map the tracker stands on.
  assert.deepEqual(tracker.anchor_pose(first), { position: [0.25, 0.125, 1.5], rotation: [0, 0, 0, 1], scale: 1, located: true });

  // It glides to where the tracker's corrections put it over half a second,
  // unless told otherwise; a time that is none changes nothing.
  assert.equal(tracker.get_anchor_easing(), 0.5);
  tracker.set_anchor_easing(NaN);
  assert.equal(tracker.get_anchor_easing(), 0.5);
  tracker.set_anchor_easing(0);
  assert.equal(tracker.get_anchor_easing(), 0);
  tracker.set_anchor_easing(0.5);

  // They stay where they are while the camera goes about the room, and
  // nothing of its own motion is taken for a correction.
  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  for (let i = 0; i < 40; i += 1) {
    const { R, C } = truePose((2 * Math.PI * i) / 450);
    assert.ok(tracker.process_frame(renderer.render(R, C), SIM.width, SIM.height));
  }
  assert.deepEqual(tracker.anchor_pose(second).position, [-1, 0, 2]);

  // Let go once; the other stays.
  assert.equal(tracker.remove_anchor(first), true);
  assert.equal(tracker.remove_anchor(first), false);
  assert.equal(tracker.anchor_pose(first), null);
  assert.equal(tracker.anchor_count(), 1);

  // A new world holds none of them, and a number is not given out twice:
  // a page still holding an old one is not handed somebody else's anchor.
  tracker.reset();
  assert.equal(tracker.anchor_count(), 0);
  assert.equal(tracker.anchor_pose(second), null);
  const third = tracker.place_anchor(0, 0, 1);
  assert.ok(third !== first && third !== second);
  tracker.free();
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
/**
 * What the orientation sensor of a phone held as the simulated camera is at
 * `ms` reports: `[beta, gamma]` in degrees, for a screen that is not turned.
 * The room's up is -Y (Y points down).
 */
function orientationAt(ms) {
  return orientationOf(truePose(phaseAt(ms)).R);
}

/** The same for a camera turned by `R` (camera to world) in a room whose up is -Y. */
function orientationOf(R) {
  // Up as the camera sees it (X right, Y down, Z forward), then in the
  // device's own axes (X right, Y to its top edge, Z out of the screen).
  const [x, y, z] = [-R[3], R[4], R[5]];
  // By the standard: x = -cos(beta) sin(gamma), y = sin(beta),
  // z = cos(beta) cos(gamma), with gamma within a quarter turn either way.
  const beta = z >= 0 ? Math.asin(y) : Math.PI - Math.asin(y);
  const gamma = Math.atan2(z >= 0 ? -x : x, Math.abs(z));
  return [(beta * 180) / Math.PI, (gamma * 180) / Math.PI];
}

/** The angle the two above leave out, `alpha`: how far it is turned about up. */
function alphaOf(R) {
  const over = R[5] < 0 ? -1 : 1;
  return (Math.atan2(over * R[1], -over * R[7]) * 180) / Math.PI;
}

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

  // The orientation sensor, 60 readings a second, each received 3 ms after
  // it was measured; this device gives no heading (alpha).
  const orientation = [];
  if (fed) {
    for (let t = 400; t < 1000 + (frames * 1000) / 30 + 300; t += 1000 / 60) {
      const [beta, gamma] = orientationAt(t - 1000);
      // ..., seq, fedTime (filled in when given), screenAngle
      orientation.push([t, t + 3, null, beta, gamma, false, null, orientation.length + 1, null, 0]);
    }
  }
  const orientationSeqAtStart = 7;
  let tilted = orientationSeqAtStart;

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
      // The page is a little behind with these: a reading reaches the
      // engine 25 ms after the page received it.
      while (tilted < orientation.length && orientation[tilted][1] <= at - 25) {
        const reading = orientation[tilted];
        tracker.push_orientation(reading[0], Number.NaN, reading[3], reading[4], 0);
        reading[8] = reading[0];
        tilted += 1;
      }
      pose = tracker.process_frame_at(rgba, SIM.width, SIM.height, at);
    } else {
      pose = tracker.process_frame(rgba, SIM.width, SIM.height);
    }
    grey.push(recording.greyFromRgba(rgba));
    log.push({
      at,
      ...(fed ? { time: at, motionSeq: given, orientationSeq: tilted } : {}),
      pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
      points: tracker.tracked_points(),
      ms: 1,
      ...(fed ? { up: Array.from(tracker.get_up()), surfaces: tracker.surface_count() } : {}),
    });
  }
  const status = tracker.gyro_status();
  if (fed) {
    // The sensor was heard, and understood: the room's up is -Y.
    assert.equal(tracker.up_source(), 'sensor');
    const up = tracker.get_up();
    assert.ok(Math.hypot(up[0], up[1] + 1, up[2]) < 0.01, `up came out as ${Array.from(up)}`);
  }
  tracker.free();

  const motionFields = ['eventTime', 'receivedAt', 'rateAlpha', 'rateBeta', 'rateGamma',
    'accelX', 'accelY', 'accelZ', 'gravityAccelX', 'gravityAccelY', 'gravityAccelZ', 'interval'];
  const orientationFields = ['eventTime', 'receivedAt', 'alpha', 'beta', 'gamma', 'absolute', 'compassHeading'];
  if (fed) {
    motionFields.push('seq', 'fedTime', 'screenAngle');
    orientationFields.push('seq', 'fedTime', 'screenAngle');
  }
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
    ...(fed ? { motionSeqAtStart, orientationSeqAtStart } : {}),
    sensors: {
      motionFields,
      motion,
      orientationFields,
      orientation,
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

    // The orientation sensor's readings were given as the page gave them
    // (a little late, and not from the first): which way is up comes out
    // the same in every frame.
    assert.ok(result.shown.tiltExact);
    assert.deepEqual(result.up, { frames: 150, worst: 0, surfaces: 0 });
    assert.match(report, /Which way is up, and the number of surfaces found, match the device's exactly/);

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

/**
 * A room in metres, as `tests/metres_ground_truth.rs` has it: a floor 1.3
 * below the camera, a wall 2.6 ahead and one 1.6 to the left, each with
 * things on it to see, and a few things standing about.
 */
const metreRoom = (() => {
  const random = sim.mulberry32(2027);
  const room = [];
  const add = (x, y, z) => {
    const cells = new Float32Array(SIM.tagCells * SIM.tagCells);
    for (let i = 0; i < cells.length; i += 1) cells[i] = random() < 0.5 ? 40 + random() * 40 : 170 + random() * 80;
    room.push({ p: [x, y, z], cells });
  };
  const across = (half) => (random() - 0.5) * 2 * half;
  for (let i = 0; i < 450; i += 1) add(across(1.6), 1.3, 0.5 + 2.1 * random());
  for (let i = 0; i < 450; i += 1) add(across(1.6), -1.2 + 2.5 * random(), 2.6);
  for (let i = 0; i < 200; i += 1) add(-1.6, -1.2 + 2.5 * random(), 0.8 + 1.8 * random());
  for (let i = 0; i < 120; i += 1) add(across(1.2), -0.3 + 1.5 * random(), 1.2 + 1.2 * random());
  return room;
})();

const rotationZ = (angle) => [Math.cos(angle), -Math.sin(angle), 0, Math.sin(angle), Math.cos(angle), 0, 0, 0, 1];

/**
 * A phone held out at the room and swayed side to side, about 15 cm either
 * way, a little up and down and to and fro, turning a few degrees as a hand
 * does: the camera's pose (camera to world) `t` seconds in.
 */
function swayed(t) {
  const turn = (degrees) => (degrees * Math.PI) / 180;
  const yaw = 4 * Math.sin(2 * Math.PI * 0.3 * t);
  const pitch = -(14 + 2 * Math.sin(2 * Math.PI * 0.5 * t));
  const roll = 1.5 * Math.sin(2 * Math.PI * 0.6 * t + 0.3);
  const R = multiply(multiply(sim.rotationY(turn(yaw)), sim.rotationX(turn(pitch))), rotationZ(turn(roll)));
  const C = [
    0.15 * Math.sin(2 * Math.PI * 0.45 * t) + 0.02 * Math.sin(2 * Math.PI * 1.7 * t + 1) + 0.002 * Math.sin(2 * Math.PI * 1.3 * t),
    0.03 * Math.sin(2 * Math.PI * 0.9 * t + 0.5) + 0.0015 * Math.sin(2 * Math.PI * 0.8 * t + 1),
    0.04 * Math.sin(2 * Math.PI * 0.35 * t + 2) + 0.001 * Math.sin(2 * Math.PI * 1.1 * t + 2),
  ];
  return { R, C };
}

/**
 * The sheet to print for checking distances, as the site serves it
 * (docs/assets/quar-measuring-sheet.svg, drawn by
 * scripts/measuring_sheet.py): its code's modules (`dark[row][column]`),
 * the code's width in metres, and where its top left corner lies on the
 * page, in metres from the page's.
 */
function measuringSheet() {
  const svg = readFileSync(path.join(repo, 'docs', 'assets', 'quar-measuring-sheet.svg'), 'utf8');
  const page = svg.match(/width="([\d.]+)mm" height="([\d.]+)mm"/);
  const group = svg.match(/<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)"[^>]*><path fill="#000" d="([^"]+)"\/><\/g>/);
  assert.ok(page && group, 'the sheet has a page size and a code');
  const runs = [...group[4].matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)].map((m) => m.slice(1).map(Number));
  // The bottom row always holds dark modules: a finder pattern's.
  const n = Math.max(...runs.map(([, row]) => row)) + 1;
  const dark = Array.from({ length: n }, () => new Array(n).fill(false));
  for (const [column, row, run] of runs) for (let k = 0; k < run; k += 1) dark[row][column + k] = true;
  return {
    dark,
    width: Number(page[1]) / 1000,
    height: Number(page[2]) / 1000,
    code: (n * Number(group[3])) / 1000,
    codeAt: [Number(group[1]) / 1000, Number(group[2]) / 1000],
  };
}

/**
 * The sheet printed and held up 60 cm from where the swayed phone starts,
 * squarely to it, a little below its eye: the sheet, with the world place
 * of its top left corner and the directions of its edges (`right`, `down`),
 * and where the middle of its code is.
 */
const heldSheet = (() => {
  const sheet = measuringSheet();
  const tilt = (12 * Math.PI) / 180;
  const centre = [0, 0.6 * Math.sin(tilt), 0.6 * Math.cos(tilt)];
  const right = [1, 0, 0];
  const down = [0, Math.cos(tilt), -Math.sin(tilt)];
  const corner = [0, 1, 2].map((i) => centre[i] - right[i] * (sheet.width / 2) - down[i] * (sheet.height / 2));
  const along = [sheet.codeAt[0] + sheet.code / 2, sheet.codeAt[1] + sheet.code / 2];
  const codeCentre = [0, 1, 2].map((i) => corner[i] + right[i] * along[0] + down[i] * along[1]);
  return { ...sheet, corner, right, down, codeCentre };
})();

/**
 * Draws the sheet over a frame of the room as the camera (R, C) sees it,
 * in perspective: white paper and the code's dark modules, nine samples to
 * a pixel, with a little noise. Nothing of the room stands in front of it.
 */
function drawSheet(rgba, k, R, C, sheet, random) {
  const { width, height } = SIM;
  const normal = [
    sheet.right[1] * sheet.down[2] - sheet.right[2] * sheet.down[1],
    sheet.right[2] * sheet.down[0] - sheet.right[0] * sheet.down[2],
    sheet.right[0] * sheet.down[1] - sheet.right[1] * sheet.down[0],
  ];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const toCorner = [0, 1, 2].map((i) => sheet.corner[i] - C[i]);
  const reach = dot(normal, toCorner);
  // Where the page's corners fall, to look only there.
  const xs = [];
  const ys = [];
  for (const [u, v] of [[0, 0], [sheet.width, 0], [0, sheet.height], [sheet.width, sheet.height]]) {
    const p = [0, 1, 2].map((i) => sheet.corner[i] + sheet.right[i] * u + sheet.down[i] * v);
    const [x, y, z] = project(k, R, C, p);
    if (z <= 0) return;
    xs.push(x);
    ys.push(y);
  }
  const n = sheet.dark.length;
  const module = sheet.code / n;
  const sample = (px, py) => {
    const camera = [(px - k.cx) / k.fx, (py - k.cy) / k.fy, 1];
    const along = [0, 1, 2].map((i) => R[i * 3] * camera[0] + R[i * 3 + 1] * camera[1] + R[i * 3 + 2] * camera[2]);
    const t = reach / dot(normal, along);
    if (!(t > 0)) return null;
    const off = [0, 1, 2].map((i) => C[i] + along[i] * t - sheet.corner[i]);
    const [u, v] = [dot(sheet.right, off), dot(sheet.down, off)];
    if (u < 0 || v < 0 || u > sheet.width || v > sheet.height) return null;
    const [column, row] = [Math.floor((u - sheet.codeAt[0]) / module), Math.floor((v - sheet.codeAt[1]) / module)];
    const inCode = column >= 0 && row >= 0 && column < n && row < n;
    return inCode && sheet.dark[row][column] ? 25 : 235;
  };
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(height - 1, Math.ceil(Math.max(...ys))); y += 1) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(width - 1, Math.ceil(Math.max(...xs))); x += 1) {
      let on = 0;
      let sum = 0;
      for (const sy of [-1 / 3, 0, 1 / 3]) {
        for (const sx of [-1 / 3, 0, 1 / 3]) {
          const value = sample(x + sx, y + sy);
          if (value !== null) {
            on += 1;
            sum += value;
          }
        }
      }
      if (!on) continue;
      const at = (y * width + x) * 4;
      const grey = (sum + (9 - on) * rgba[at]) / 9 + (random() - 0.5) * 3;
      rgba[at] = grey;
      rgba[at + 1] = grey;
      rgba[at + 2] = grey;
    }
  }
}

/**
 * The swayed phone recorded as the record page records it, its sensors as
 * an iPhone gives them: the gyroscope's rates about X, Y and Z, and the
 * accelerometer's readings with the sign reversed, a little noise and bias
 * on them, from a few centimetres beside the camera; both 60 times a
 * second, together, as one `devicemotion` event. Frames are stamped 40 ms
 * after the motion they show. With `sheet`, the sheet to print is held up
 * in the room (`heldSheet`). With `mixed`, readings of the two sensors taken
 * together are noted at the same moment, and which of them the tracker is
 * told first is a toss. Gives what the tracker said along the way, the true
 * poses, and in `told` the two sensors' readings in the order it was told.
 */
async function swayedRecording(file, { seconds, sheet = null, mixed = false }) {
  const k = intrinsics();
  const renderer = new sim.FrameRenderer(metreRoom, k);
  const tracker = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  tracker.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  const settings = {
    scale: tracker.get_scale(), smoothing: tracker.get_smoothing(), fieldOfView: tracker.get_field_of_view(),
    gyro: true, gyroReading: null, acceleration: true,
  };
  const poseAt = (ms) => swayed((ms - 1000) / 1000);
  const random = sim.mulberry32(5);
  const bias = [0.02, -0.03, 0.015];
  const lever = [0.02, 0.05, 0]; // where the accelerometer sits from the camera, in the camera's axes
  const placeAt = (ms) => {
    const { R, C } = poseAt(ms);
    return [0, 1, 2].map((i) => C[i] + R[i * 3] * lever[0] + R[i * 3 + 1] * lever[1] + R[i * 3 + 2] * lever[2]);
  };

  const motion = [];
  for (let t = 400; t < 1000 + seconds * 1000 + 300; t += 1000 / 60) {
    const [ahead, now, behind] = [placeAt(t + 2), placeAt(t), placeAt(t - 2)];
    const acceleration = [0, 1, 2].map((i) => ((ahead[i] - 2 * now[i] + behind[i]) * 1e6) / 4);
    const { R } = poseAt(t);
    const device = (world) => {
      const camera = [0, 1, 2].map((i) => R[i] * world[0] + R[3 + i] * world[1] + R[6 + i] * world[2]);
      return [camera[0], -camera[1], -camera[2]].map((v, i) => -(v + bias[i] + (random() - 0.5) * 0.06));
    };
    const linear = device(acceleration);
    // What it feels besides: the push that holds it up against gravity (up is -Y).
    const withGravity = device([acceleration[0], acceleration[1] - 9.81, acceleration[2]]);
    const turned = rotationVector(multiply(transpose(poseAt(t - 5).R), poseAt(t + 5).R)).map((v) => (v / 0.01) * (180 / Math.PI));
    const rates = [turned[0], -turned[1], -turned[2]];
    // eventTime, receivedAt, rates, acceleration, with gravity, interval (s), seq, fedTime, screenAngle
    motion.push([t, t + 2, ...rates, ...linear, ...withGravity, 1 / 60, motion.length + 1, null, 0]);
  }
  const orientation = [];
  for (let t = 400; t < 1000 + seconds * 1000 + 300; t += 1000 / 60) {
    const [beta, gamma] = orientationOf(poseAt(t).R);
    orientation.push([t, t + (mixed ? 2 : 3), mixed ? alphaOf(poseAt(t).R) : null, beta, gamma, false, null, orientation.length + 1, null, 0]);
  }
  const toss = sim.mulberry32(3);
  const told = [];

  const grey = [];
  const log = [];
  const truth = [];
  const said = [];
  let given = 0;
  let tilted = 0;
  const frames = Math.round(seconds * 30);
  const paper = sim.mulberry32(11);
  for (let i = 0; i < frames; i += 1) {
    const captured = 1000 + (i * 1000) / 30;
    const at = captured + 40;
    const { R, C } = poseAt(captured);
    const rgba = renderer.render(R, C);
    if (sheet) drawSheet(rgba, k, R, C, sheet, paper);
    const turnedBy = (is) => {
      while (tilted < orientation.length && is(orientation[tilted])) {
        const reading = orientation[tilted];
        tracker.push_orientation(reading[0], reading[2] ?? Number.NaN, reading[3], reading[4], 0);
        reading[8] = reading[0];
        if (mixed) reading[10] = given; // `motionSeq`
        told.push(`held ${reading[0]}`);
        tilted += 1;
      }
    };
    while (given < motion.length && motion[given][1] <= at) {
      const sample = motion[given];
      if (mixed) {
        const first = toss() < 0.5;
        turnedBy(([t]) => t < sample[0] || (first && t === sample[0]));
      }
      told.push(`turned ${sample[0]}`);
      tracker.push_rotation_rate(sample[0], sample[2], sample[3], sample[4], 0);
      tracker.push_acceleration(sample[0], sample[5], sample[6], sample[7], sample[8], sample[9], sample[10], 0);
      sample[13] = sample[0];
      given += 1;
    }
    turnedBy((reading) => reading[1] <= at);
    const pose = tracker.process_frame_at(rgba, SIM.width, SIM.height, at);
    grey.push(recording.greyFromRgba(rgba));
    log.push({
      at, time: at, motionSeq: given, orientationSeq: tilted,
      pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
      points: tracker.tracked_points(), ms: 1, up: Array.from(tracker.get_up()), surfaces: tracker.surface_count(),
    });
    truth.push({ R, C });
    said.push({ units: tracker.units(), applied: tracker.frame_report().metres_applied, waiting: tracker.metres_waiting_for(), scale: tracker.get_scale() });
  }
  const gyro = tracker.gyro_status();
  tracker.free();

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
    motionSeqAtStart: 0,
    orientationSeqAtStart: 0,
    sensors: {
      motionFields: ['eventTime', 'receivedAt', 'rateAlpha', 'rateBeta', 'rateGamma', 'accelX', 'accelY', 'accelZ',
        'gravityAccelX', 'gravityAccelY', 'gravityAccelZ', 'interval', 'seq', 'fedTime', 'screenAngle'],
      motion,
      orientationFields: ['eventTime', 'receivedAt', 'alpha', 'beta', 'gamma', 'absolute', 'compassHeading', 'seq', 'fedTime', 'screenAngle',
        ...(mixed ? ['motionSeq'] : [])],
      orientation,
      screenFields: ['at', 'angle'],
      screen: [[0, 0]],
    },
  };
  const blob = await recording.packRecording(session, grey);
  writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
  return { gyro, log, truth, said, told };
}

/**
 * How long a true metre comes out in the tracker's world from frame `from`
 * on: the true places of the camera, in the first frame's camera axes,
 * against the tracker's (least squares).
 */
function trueMetre(log, truth, from) {
  const first = truth[0];
  let along = 0;
  let squared = 0;
  for (let i = from; i < log.length; i += 1) {
    if (!log[i].pose) continue;
    const moved = [0, 1, 2].map((j) => truth[i].C[j] - first.C[j]);
    const place = [0, 1, 2].map((j) => first.R[j] * moved[0] + first.R[3 + j] * moved[1] + first.R[6 + j] * moved[2]);
    const told = log[i].pose.translation;
    along += told[0] * place[0] + told[1] * place[1] + told[2] * place[2];
    squared += place[0] * place[0] + place[1] * place[1] + place[2] * place[2];
  }
  return along / squared;
}

test('a phone swayed side to side puts the world in metres, and a recording of it replays exactly', async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'quar-recording-'));
  const file = path.join(folder, 'synthetic-metres.zip');
  try {
    const { gyro, log, truth, said } = await swayedRecording(file, { seconds: 9 });
    assert.equal(gyro, 'used');
    // Put in metres once, within seven seconds, and in metres from then on.
    const applied = said.findIndex((s) => s.applied > 0);
    assert.ok(applied > 0 && applied < 7 * 30, `put in metres at frame ${applied}`);
    assert.equal(said.filter((s) => s.applied > 0).length, 1);
    assert.ok(said.slice(0, applied).every((s) => s.units === 'assumed'));
    assert.ok(said.slice(applied).every((s) => s.units === 'metres' && s.waiting === ''));
    // The room is further off than the 1.5 units the tracker takes it to be
    // at first: the change is one a test can see.
    const factor = said[applied].applied;
    assert.ok(factor > 1.15, `every position multiplied by ${factor}`);

    // From then on the camera is where it truly is, in metres.
    const metresPerMetre = trueMetre(log, truth, applied);
    t.diagnostic(`put in metres at frame ${applied}, every position multiplied by ${factor.toFixed(3)}; then a true metre comes out as ${metresPerMetre.toFixed(3)}`);
    assert.ok(Math.abs(metresPerMetre - 1) < 0.1, `a true metre comes out as ${metresPerMetre.toFixed(3)}`);

    // The recording replays exactly, the accelerometer reading by reading.
    const lines = [];
    const result = await replay(replayOptions(file), (line) => lines.push(line));
    const report = lines.join('\n');
    assert.ok(result.asRecorded);
    assert.match(report, /accelerometer given/);
    assert.match(report, /Matches the poses recorded on the device exactly/);
    assert.match(report, new RegExp(`the world was put in metres at frame ${applied} `));
    assert.equal(result.shown.metresUse.units, 'metres');

    // Without the accelerometer the replay says that it differs, and nothing is measured.
    const without = [];
    const off = await replay(replayOptions(file, { metres: false }), (line) => without.push(line));
    assert.equal(off.asRecorded, false);
    assert.match(without.join('\n'), /Settings differ from the recording/);
    assert.equal(off.shown.metresUse, null);
    assert.ok(off.shown.results.every((r) => r.units === 'assumed'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a recording says in which order the two sensors were told, and its replay keeps to it', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'quar-recording-'));
  const file = path.join(folder, 'synthetic-order.zip');
  try {
    const { told } = await swayedRecording(file, { seconds: 2, mixed: true });
    // Of those taken together, now the one came first and now the other.
    const firsts = told.filter((one, i) => one.split(' ')[1] === told[i + 1]?.split(' ')[1]).map((one) => one.split(' ')[0]);
    assert.ok(firsts.includes('held') && firsts.includes('turned'), firsts.join(' '));

    // The engine's package once more, noting what it is told.
    const again = [];
    globalThis.toldInTheReplay = again;
    copyFileSync(path.join(pkg, 'quar_engine_bg.wasm'), path.join(folder, 'quar_engine_bg.wasm'));
    writeFileSync(path.join(folder, 'package.json'), '{ "type": "module" }');
    writeFileSync(path.join(folder, 'quar_engine.js'), `${readFileSync(path.join(pkg, 'quar_engine.js'), 'utf8')}
for (const [name, word] of [['push_rotation_rate', 'turned'], ['push_orientation', 'held']]) {
  const as = Tracker6DoFHandle.prototype[name];
  Tracker6DoFHandle.prototype[name] = function (at, ...rest) { globalThis.toldInTheReplay.push(word + ' ' + at); return as.call(this, at, ...rest); };
}`);
    const lines = [];
    await replay({ ...replayOptions(file), pkg: folder }, (line) => lines.push(line));
    assert.match(lines.join('\n'), /Matches the poses recorded on the device exactly/);
    // (The replay may run the recording more than once: the first is the one compared.)
    assert.deepEqual(again.slice(0, told.length), told);
  } finally {
    delete globalThis.toldInTheReplay;
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the sheet to print, held up while the phone sways, measures the engine\'s metres in a replay', async (t) => {
  // The sheet as the site serves it: a code of the site's address, 14 cm
  // wide, read by the engine as such.
  assert.equal(heldSheet.code, 0.14);
  const folder = mkdtempSync(path.join(tmpdir(), 'quar-recording-'));
  const file = path.join(folder, 'synthetic-sheet.zip');
  try {
    const { log, truth, said } = await swayedRecording(file, { seconds: 12, sheet: heldSheet });
    const applied = said.findIndex((s) => s.applied > 0);
    assert.ok(applied > 0, 'put in metres');
    const metresPerMetre = trueMetre(log, truth, applied);

    const lines = [];
    const result = await replay(replayOptions(file, { codeSize: 0.14 }), (line) => lines.push(line));
    const report = lines.join('\n');
    t.diagnostic(report.slice(report.indexOf('QR code of')));
    assert.ok(result.asRecorded);
    assert.match(report, /QR code of 14\.0 cm \("https:\/\/engine\.quar\.pro\/"\): read in \d+ of 360 frames/);
    const { metres, assumed } = result.code;
    assert.ok(result.code.read > 300, `read in ${result.code.read} frames`);
    assert.ok(metres && assumed, 'placed before and after the world was put in metres');

    // The code's own distance, from its size, is the true one.
    const trueDistance = (i) => Math.hypot(...[0, 1, 2].map((j) => heldSheet.codeCentre[j] - truth[i].C[j]));
    const off = metres.distances.map((d) => Math.abs(d.code / trueDistance(d.i) - 1));
    assert.ok(percentile(off, 0.5) < 0.01, `the code's distance typically ${(percentile(off, 0.5) * 100).toFixed(2)}% from the truth`);

    // Its width in the engine's world, and the camera's distance to it,
    // say how long a true metre is there, as the true poses do.
    t.diagnostic(`a true metre comes out as ${metresPerMetre.toFixed(3)} by the camera's travel, ${metres.byWidth.toFixed(3)} by the code's width, ${metres.byDistance.toFixed(3)} by its distance`);
    assert.ok(Math.abs(metres.byWidth - metresPerMetre) < 0.03, `by its width ${metres.byWidth.toFixed(3)}, truly ${metresPerMetre.toFixed(3)}`);
    assert.ok(Math.abs(metres.byDistance - metresPerMetre) < 0.03, `by its distance ${metres.byDistance.toFixed(3)}, truly ${metresPerMetre.toFixed(3)}`);
    // Before the world was put in metres, the same in the engine's units,
    // which were smaller by the factor applied.
    const factor = said[applied].applied;
    assert.ok(Math.abs((assumed.byWidth * factor) / metres.byWidth - 1) < 0.05, `before: ${assumed.byWidth.toFixed(3)} units, times ${factor.toFixed(3)}`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

/** The value below which a share `p` of `values` lie. */
function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

test('the tracker in a worker sees what it would on the page, and says the same', async () => {
  // The SDK's worker side (`serveTracker`, as the session's worker script
  // runs it), given messages as the page's side posts them: the gyroscope's,
  // the accelerometer's and the orientation sensor's readings as they come,
  // each frame with its
  // capture time and the pixels to hit-test, an anchor placed on the way.
  // A tracker driven directly is given the same, in the same order. Every
  // answer has to be the same to the last digit.
  const sdk = await load('docs/assets/quar-sdk.js');
  const scope = { onmessage: null, sent: [], postMessage(message) { this.sent.push(message); } };
  sdk.serveTracker(engine, scope);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(scope.sent[0].type, 'ready');
  const give = (message) => scope.onmessage({ data: message });

  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  const direct = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
  direct.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  give({ type: 'begin', generation: 1, width: SIM.width, height: SIM.height, fieldOfView: sim.SIM_FIELD_OF_VIEW, gyroReading: null });
  const middle = [SIM.width / 2, SIM.height / 2];
  const delay = 40;
  let nextReading = -300;
  let anchor = null;
  let compared = 0;
  for (let i = 0; i < 240; i += 1) {
    const shown = (i * 1000) / 30;
    const stamped = shown + delay;
    for (; nextReading <= stamped; nextReading += 10) {
      const [alpha, beta, gamma] = gyroscopeAt(nextReading, 'webkit');
      direct.push_rotation_rate(nextReading, alpha, beta, gamma, 0);
      give({ type: 'motion', t: nextReading, alpha, beta, gamma, angle: 0 });
      const [x, y, z, gx, gy, gz] = accelerometerAt(nextReading);
      direct.push_acceleration(nextReading, x, y, z, gx, gy, gz, 0);
      give({ type: 'acceleration', t: nextReading, x, y, z, gx, gy, gz, angle: 0 });
      if (nextReading % 40 === 0) {
        const [b, g] = orientationAt(nextReading);
        direct.push_orientation(nextReading, Number.NaN, b, g, 0);
        give({ type: 'orientation', t: nextReading, alpha: Number.NaN, beta: b, gamma: g, angle: 0 });
      }
    }
    const { R, C } = truePose(phaseAt(shown));
    const rgba = renderer.render(R, C);
    give({ type: 'frame', generation: 1, seq: i, data: rgba.slice().buffer, width: SIM.width, height: SIM.height, time: stamped, hits: middle });
    const pose = direct.process_frame_at(rgba, SIM.width, SIM.height, stamped);
    if (i === 120) {
      // Something placed where the middle of the picture lands, or a metre ahead.
      const landing = direct.hit_test(...middle);
      const place = landing ? landing.position : [0, 0, 1];
      anchor = direct.place_anchor(...place);
      give({ type: 'place', generation: 1, id: 7, x: place[0], y: place[1], z: place[2] });
    }

    const said = scope.sent[scope.sent.length - 1];
    assert.equal(said.type, 'result', said.message);
    assert.equal(said.seq, i);
    assert.deepEqual(said.pose, pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null, `frame ${i}`);
    assert.deepEqual(said.up, Array.from(direct.get_up()));
    assert.equal(said.upSource, direct.up_source());
    assert.equal(said.points, direct.tracked_points());
    assert.equal(said.mapPoints, direct.map_point_count());
    assert.deepEqual(said.gyro, { status: direct.gyro_status(), waiting: direct.gyro_waiting_for(), order: direct.gyro_axis_order(), delay: direct.gyro_delay_ms() });
    assert.deepEqual(said.hits, [{ x: middle[0], y: middle[1], landing: direct.hit_test(...middle) ?? null }]);
    assert.deepEqual(said.metres, {
      units: direct.units(), waiting: direct.metres_waiting_for(), progress: direct.metres_progress(), applied: direct.frame_report().metres_applied,
      again: direct.metres_measured_again(), perUnit: direct.metres_per_unit(),
    });
    if (anchor !== null && i > 120) {
      const kept = direct.anchor_pose(anchor);
      assert.deepEqual(said.anchors, [{ id: 7, position: Array.from(kept.position), rotation: Array.from(kept.rotation), scale: kept.scale, located: kept.located }]);
    }
    compared += 1;
  }
  assert.equal(compared, 240);
  // The session above used the gyroscope and the orientation sensor, or the
  // comparison proved less than it says.
  assert.equal(direct.gyro_status(), 'used');
  assert.equal(direct.up_source(), 'sensor');
  give({ type: 'end' });
  direct.free();
});

test('the page\'s side of the tracker in a worker answers for an anchor just placed as the engine on the page does', async () => {
  // `TrackerWorker`, with its worker run in this thread (`serveTracker`, each
  // message delivered later and in order, as a browser delivers them), and a
  // tracker driven directly, given the same frames. Something is placed while
  // a frame is with the worker: until the answer for the frame after it, the
  // page's side has to answer as the engine on the page does before its next
  // frame, and from then on as the worker's engine does, to the last digit.
  const sdk = await load('docs/assets/quar-sdk.js');
  const later = (deliver) => setTimeout(deliver, 0);
  class InThread {
    constructor() {
      this.onmessage = null;
      this.onerror = null;
      this.scope = { onmessage: null, postMessage: (message) => later(() => this.onmessage?.({ data: message })) };
      sdk.serveTracker(engine, this.scope);
    }

    postMessage(message) {
      later(() => this.scope.onmessage?.({ data: message }));
    }

    terminate() {}
  }
  const before = globalThis.Worker;
  globalThis.Worker = InThread;
  try {
    const remote = await sdk.TrackerWorker.start('in-thread');
    const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
    const direct = new engine.Tracker6DoFHandle(SIM.width, SIM.height);
    direct.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
    remote.begin(SIM.width, SIM.height, sim.SIM_FIELD_OF_VIEW, null);
    /** Frame `i` to both; the worker's answer, once it comes. */
    const frameTo = (i) => {
      const time = (i * 1000) / 30;
      const { R, C } = truePose(phaseAt(time));
      const rgba = renderer.render(R, C);
      const answered = new Promise((resolve) => remote.track({ data: rgba.slice(), width: SIM.width, height: SIM.height }, time, resolve));
      direct.process_frame_at(rgba, SIM.width, SIM.height, time);
      return answered;
    };
    for (let i = 0; i < 90; i += 1) await frameTo(i);
    assert.ok(direct.map_point_count() > 0, 'a map to place on');
    // A frame on its way, then something placed where the middle of the
    // picture lands (a metre ahead where it lands on nothing).
    const onItsWay = frameTo(90);
    const landing = direct.hit_test(SIM.width / 2, SIM.height / 2);
    const place = landing ? landing.position : [0, 0, 1];
    const id = remote.place_anchor(...place);
    const kept = direct.place_anchor(...place);
    assert.deepEqual(remote.anchor_pose(id), direct.anchor_pose(kept));
    assert.equal(remote.anchor_pose(id).located, true);
    // A place the engine measures as no length: refused by both.
    assert.equal(remote.place_anchor(1e200, 0, 0), undefined);
    assert.equal(direct.place_anchor(1e200, 0, 0), undefined);
    // The answer for the frame on its way does not list it: it stands as placed.
    const said = await onItsWay;
    assert.deepEqual(said.anchors, []);
    assert.deepEqual(remote.anchor_pose(id), direct.anchor_pose(kept));
    // From the answer for the next frame on, the worker's engine says.
    for (let i = 91; i < 120; i += 1) {
      const next = await frameTo(i);
      assert.deepEqual(next.anchors.map((anchor) => anchor.id), [id]);
      assert.deepEqual(remote.anchor_pose(id), direct.anchor_pose(kept), `frame ${i}`);
    }
    remote.terminate();
    direct.free();
  } finally {
    globalThis.Worker = before;
  }
});

test('the camera\'s own frames, read in the worker, give the tracker what the page would', async () => {
  // As a phone's camera may hand its frames over: on their side, as YUV.
  // The worker is told which way up they come by the page's small picture
  // of the first, and then reads each to the very grey the engine makes of
  // the pixels a page would read: the poses have to be the same to the last
  // digit.
  const sdk = await load('docs/assets/quar-sdk.js');
  const scope = { onmessage: null, sent: [], postMessage(message) { this.sent.push(message); } };
  sdk.serveTracker(engine, scope);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const give = (message) => scope.onmessage({ data: message });

  const { width, height } = SIM;
  /** The camera's frame of a picture: turned a quarter anticlockwise, its grey as the luma, full range. */
  const cameraFrame = (rgba) => {
    const across = height;
    const down = width;
    const stored = new Uint8Array(across * down * 1.5).fill(128);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const at = (y * width + x) * 4;
        stored[(width - 1 - x) * across + y] = (77 * rgba[at] + 150 * rgba[at + 1] + 29 * rgba[at + 2]) >> 8;
      }
    }
    return {
      format: 'NV12', codedWidth: across, codedHeight: down, visibleRect: { x: 0, y: 0, width: across, height: down },
      rotation: 90, flip: false, colorSpace: { fullRange: true }, closed: false,
      allocationSize() { return stored.length; },
      async copyTo(destination) {
        destination.set(stored);
        return [{ offset: 0, stride: across }, { offset: across * down, stride: across }];
      },
      close() { this.closed = true; },
    };
  };
  /** The page's small picture of a frame: every few pixels, grey. */
  const thumbnailOf = (rgba) => {
    const k = Math.ceil(width / 96);
    const w = Math.floor(width / k);
    const h = Math.floor(height / k);
    const grey = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const at = (y * k * width + x * k) * 4;
        grey[y * w + x] = (77 * rgba[at] + 150 * rgba[at + 1] + 29 * rgba[at + 2]) >> 8;
      }
    }
    return { grey, width: w, height: h };
  };

  const renderer = new sim.FrameRenderer(sim.makeRoom(), intrinsics());
  const direct = new engine.Tracker6DoFHandle(width, height);
  direct.set_field_of_view(sim.SIM_FIELD_OF_VIEW);
  give({ type: 'begin', generation: 1, width, height, fieldOfView: sim.SIM_FIELD_OF_VIEW, gyroReading: null });
  let nextReading = -300;
  const frames = [];
  for (let i = 0; i < 120; i += 1) {
    const shown = (i * 1000) / 30;
    const stamped = shown + 40;
    for (; nextReading <= stamped; nextReading += 10) {
      const [alpha, beta, gamma] = gyroscopeAt(nextReading, 'webkit');
      direct.push_rotation_rate(nextReading, alpha, beta, gamma, 0);
      give({ type: 'motion', t: nextReading, alpha, beta, gamma, angle: 0 });
    }
    const { R, C } = truePose(phaseAt(shown));
    const rgba = renderer.render(R, C);
    const frame = cameraFrame(rgba);
    frames.push(frame);
    give({ type: 'videoframe', generation: 1, seq: i, frame, thumbnail: i === 0 ? thumbnailOf(rgba) : null, width, height, time: stamped, hits: [] });
    const pose = direct.process_frame_at(rgba, width, height, stamped);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const said = scope.sent[scope.sent.length - 1];
    assert.equal(said.type, 'result', said.message);
    assert.equal(said.seq, i);
    assert.deepEqual(said.turned, { rotation: 90, flip: false });
    assert.deepEqual(said.pose, pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null, `frame ${i}`);
    assert.equal(said.mapPoints, direct.map_point_count());
  }
  assert.ok(frames.every((frame) => frame.closed), 'every camera frame is let go');
  assert.equal(direct.gyro_status(), 'used');
  assert.ok(direct.map_point_count() > 0, 'a map formed');
  give({ type: 'end' });
  direct.free();
});
