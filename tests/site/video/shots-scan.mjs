/**
 * Roundkeep's shots: a scan made from beginning to end by the page itself, of
 * a toy truck on a table in a made-up room (`scan-room.html`).
 *
 *   node tests/site/video/shots-scan.mjs <step ...> [--stills] [--now]
 *
 * Each step leaves what the next needs in $QUAR_VIDEO_OUT/scan/:
 *
 * - `draw`: the walk as the phone's camera sees it, 20 pictures a second
 *   (walk/, about 550 MB; deleted by hand).
 * - `walk`: the page walks on those pictures and on sensors made up to fit
 *   them (`scan-path.js`), the engine tracking for real, and takes its own
 *   pictures. The screen is kept as it is shown (screen/), and when each thing
 *   happened (walk.json); the pictures it took go to taken/.
 * - `places`: the same walk's pictures once more, 72 of them, with the places
 *   they were drawn from (placed/). A phone lines its pictures up by itself in
 *   half a minute; on the processor that would take most of a day.
 * - `train`: the page trains the splat of those, with WebGPU on the processor
 *   (SwiftShader): hours, where a phone takes minutes. The splats are copied as
 *   they grow (grown/); it is trimmed and kept as a person would, and what the
 *   page then has on its shelf is copied (kept/).
 *
 * The clips (shots/), of what those four left:
 *
 * - `screen`: scan-ring and scan-walk, the screen's own frames, sped up so that
 *   each picture is taken on the music's click (`CLICKS`).
 * - `truck`: scan-truck, the truck in its room, and scan-hook, its scan on the
 *   page's turntable from the same places.
 * - `grow`: scan-grow, the copies of the training shown by the page itself one
 *   after another, its dial and its time left worked out by the pace an iPhone
 *   was measured at; and `trim`: scan-trim, the page's own trimming.
 * - `table`, `stand`, `shelf`: the scan on its turntable, in the splat page's
 *   made-up room, and on the shelf of the start screen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CLICKS } from './edit.mjs';
import { FPS, GPU_ARGS, HERE, OUT, PHONE, SHOTS, SITE, checkDisk, chromium, ease, encoder, film, hideChrome, launch, lerp, phonePage, press, runFrames, sharpen, waitForQuiet } from './lib.mjs';
import { AIMING, RATE, ROUND, SECONDS, TOP, view } from './scan-path.js';

const SCAN = path.join(OUT, 'scan');
const WALK = path.join(SCAN, 'walk');
const SCREEN = path.join(SCAN, 'screen');
const TAKEN = path.join(SCAN, 'taken');
const PLACED = path.join(SCAN, 'placed');
const GROWN = path.join(SCAN, 'grown');
const KEPT = path.join(SCAN, 'kept');
/** A phone's screen in the video's pixels. */
const TALL = [PHONE.width * PHONE.dpr, PHONE.height * PHONE.dpr];
const named = (i) => `${String(i).padStart(4, '0')}.jpg`;
/** The page's own numbers for its making: as many steps as its "Quick". */
const STEPS = Number(process.env.STEPS ?? 3000);
const SIDE = Number(process.env.SIDE ?? 480);
/** Steps of the sharpening, after which it is kept; none, and it is kept as it was trained. */
const MORE = Number(process.env.MORE ?? 0);
/** Steps a second of the iPhone the page was tried on, over a whole training (the page's own first guess). */
const PHONE_PACE = 22;
/**
 * Where the thing's middle is on the phone's screen, as a share of its height:
 * between the video's words, over the upper part of what is shown of the
 * screen, and the page's own panel below.
 */
const MIDDLE = { grow: 0.6, trim: 0.46, table: 0.55 };
/** The eye on the turntable, nearer than the page's own (the clip is a part of the picture). */
const NEAR_TABLE = 1.15;
/** The drawn camera's angle along its longer side, as `scan-room.html` has it. */
const LONG = 66;
/** The page's own angle of view. */
const VIEW_DEG = 60;

/** The switches with which SwiftShader trains; with ANGLE on it as well (`--use-angle=swiftshader`) it stops at the first step for good. */
const TRAINS = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'];

/** Chromium with WebGPU on the processor: nothing is trained on this machine's graphics chip. */
const withWebGPU = (more = []) => chromium.launch({
  args: [...GPU_ARGS, '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--autoplay-policy=no-user-gesture-required', ...more],
});

/** A phone's page of the site, with this folder at /__scan/ and the drawn walk at /__walk/. */
async function phone(browser, { dpr = PHONE.dpr } = {}) {
  const context = await browser.newContext({ viewport: { width: PHONE.width, height: PHONE.height }, ...(dpr ? { deviceScaleFactor: dpr } : {}), isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') console.log(`  console error: ${message.text().slice(0, 300)}`); });
  await serve(page);
  return page;
}
async function serve(page) {
  await page.route(/\/__(scan|walk)\//, (route) => {
    const { pathname } = new URL(route.request().url());
    const file = path.join(pathname.startsWith('/__walk/') ? WALK : HERE, path.basename(pathname));
    const type = { js: 'text/javascript', html: 'text/html', jpg: 'image/jpeg' }[file.split('.').pop()];
    return route.fulfill({ contentType: type, body: fs.readFileSync(file) });
  });
}

// -------------------------------------------------------------- the walk, drawn

async function draw({ stills }) {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
  await serve(page);
  await page.goto(`${SITE}/__scan/scan-room.html`);
  await page.waitForFunction(() => window.set, null, { timeout: 90_000 });
  const began = Date.now();
  if (stills) {
    fs.mkdirSync(path.join(OUT, 'stills'), { recursive: true });
    for (const t of [0, 5, 10, 16, 24, 31, 50]) fs.writeFileSync(path.join(OUT, 'stills', `scan-room-${t}.jpg`), Buffer.from(await page.evaluate((v) => window.shoot(v), view(t)), 'base64'));
  } else {
    checkDisk();
    fs.mkdirSync(WALK, { recursive: true });
    for (let i = 0; i < SECONDS * RATE; i += 1) fs.writeFileSync(path.join(WALK, named(i)), Buffer.from(await page.evaluate((v) => window.shoot(v), view(i / RATE)), 'base64'));
  }
  await browser.close();
  console.log(`  drawn in ${((Date.now() - began) / 1000).toFixed(0)} s`);
}

// ------------------------------------------------------- the walk, by the page

/** How much slower than a person's the walk is played: filmed at once, this machine gives the engine ten pictures a second, and a phone thirty. */
const SLOW = 3;

/** In the page: its camera and its sensors, those of the drawn walk. */
const madeUp = async (all) => {
  const { view, walkTime: walked } = await import('/__scan/scan-path.js');
  const time = (t) => walked(t / all.SLOW);
  const RATE = all.RATE;
  const pose = (t) => {
    const { position: p, target: q } = view(Math.min(all.SECONDS, t)), norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
    const back = norm(p.map((v, i) => v - q[i])), right = norm([back[2], 0, -back[0]]), up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
    return { p, axes: [right, up, back] };
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const count = Math.floor(all.SECONDS * RATE), name = (i) => `/__walk/${String(i).padStart(4, '0')}.jpg`;
  const blobs = [];
  for (let i = 0; i < count; i += 60) blobs.push(...await Promise.all(Array.from({ length: Math.min(60, count - i) }, async (_, k) => (await fetch(name(i + k))).blob())));
  const ready = new Map(), need = async (i) => { if (i < count && !ready.has(i)) { ready.set(i, null); ready.set(i, await createImageBitmap(blobs[i])); } };
  for (let i = 0; i < 12; i += 1) await need(i);
  const { width, height } = ready.get(0), canvas = Object.assign(document.createElement('canvas'), { width, height }), g = canvas.getContext('2d');
  const began = performance.now();
  let drawn = -1;
  setInterval(() => {
    const i = Math.min(count - 1, Math.floor(time((performance.now() - began) / 1000) * RATE));
    for (let k = i; k < i + 14; k += 1) need(k);
    if (i === drawn || !ready.get(i)) return;
    g.drawImage(ready.get(i), 0, 0);
    for (const [k, picture] of ready) if (k < i) { picture?.close(); ready.delete(k); }
    drawn = i;
    window.walked = i / RATE;
  }, 8);
  setInterval(() => {
    const t = (performance.now() - began) / 1000, [a, now, b] = [-0.004, 0, 0.004].map((d) => pose(time(t + d))), [x, y, z] = now.axes;
    // The device's axes are the camera's; the earth's Z is up, its Y the room's -Z.
    const R = [[x[0], y[0], z[0]], [-x[2], -y[2], -z[2]], [x[1], y[1], z[1]]], deg = 180 / Math.PI;
    dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: (Math.atan2(-R[0][1], R[1][1]) * deg + 360) % 360, beta: Math.asin(R[2][1]) * deg, gamma: Math.atan2(-R[2][0], R[2][2]) * deg }));
    const acc = [0, 1, 2].map((i) => (a.p[i] - 2 * now.p[i] + b.p[i]) / 0.000016), inDevice = (v) => now.axes.map((axis) => dot(axis, v));
    const turn = (i, j) => (dot(b.axes[i], now.axes[j]) - dot(a.axes[i], now.axes[j])) / 0.008; // how fast axis i goes towards axis j
    const linear = inDevice(acc), lifted = inDevice([acc[0], acc[1] + 9.81, acc[2]]);
    dispatchEvent(new DeviceMotionEvent('devicemotion', {
      acceleration: { x: linear[0], y: linear[1], z: linear[2] }, accelerationIncludingGravity: { x: lifted[0], y: lifted[1], z: lifted[2] },
      rotationRate: { alpha: turn(0, 1) * deg, beta: turn(1, 2) * deg, gamma: turn(2, 0) * deg }, interval: 16,
    }));
  }, 1000 / 60);
  return canvas.captureStream(30);
};

async function walk({ stills }) {
  const browser = await withWebGPU([`--force-device-scale-factor=${PHONE.dpr}`]);
  const page = await phone(browser, { dpr: null });
  await page.addInitScript(`navigator.mediaDevices.getUserMedia = () => (${madeUp})(${JSON.stringify({ RATE, SECONDS, SLOW })});`);
  await page.goto(`${SITE}/roundkeep.html`);
  await page.waitForFunction(() => window.quarDemo?.walk && !document.querySelector('#start-btn').disabled, null, { timeout: 60_000 });
  await page.evaluate(async ({ TOP, long }) => {
    window.happened = [];
    const { walk } = window.quarDemo;
    // The ring goes where the middle of the truck's foot is: a little below the
    // middle of the screen, by how the phone is held at that moment.
    const { view } = await import('/__scan/scan-path.js');
    setInterval(() => {
      if (walk.chosen || !(window.walked >= 0)) return;
      const { position: p, target: q } = view(window.walked);
      const down = (v) => Math.atan2(p[1] - v[1], Math.hypot(p[0] - v[0], p[2] - v[2]));
      walk.aim = [0.5, 0.5 + Math.tan(down([0, TOP, 0]) - down(q)) / 2 / Math.tan((long * Math.PI) / 360)];
    }, 30);
    let taken = 0;
    setInterval(() => {
      const { state } = walk;
      if (state.taken !== taken) { taken = state.taken; window.happened.push({ what: `picture ${taken}`, at: Date.now(), walked: window.walked, views: state.tiles.filter(Boolean).length }); }
    }, 4);
  }, { TOP, long: LONG });
  const frames = [];
  let keeping = false;
  let put = false;
  const cdp = await page.context().newCDPSession(page);
  fs.rmSync(SCREEN, { recursive: true, force: true });
  fs.mkdirSync(SCREEN, { recursive: true });
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    // (After the ring is put down, the walk is shown much faster than it was: fewer will do.)
    if (keeping && metadata.timestamp * 1000 - (frames.at(-1) ?? 0) > (put ? 130 : 0)) {
      fs.writeFileSync(path.join(SCREEN, named(frames.length)), Buffer.from(data, 'base64'));
      frames.push(metadata.timestamp * 1000);
    }
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const happened = (what) => page.evaluate((what) => window.happened.push({ what, at: Date.now(), walked: window.walked }), what);
  await page.click('#start-btn');
  if (!stills) {
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1080, maxHeight: 2400, everyNthFrame: 1 });
    keeping = true;
  }
  await page.waitForFunction(() => !document.querySelector('#ring-btn').disabled, null, { timeout: 60_000 });
  await happened('found');
  // The ring drawn in from too large to the truck's size, as a finger on the slider would.
  await page.waitForFunction((t) => window.walked >= t, 0.62 * AIMING, { timeout: 90_000 });
  await happened('sizing');
  // As large as the truck wants it, 23 cm to each side, by the engine's own
  // measure at that moment: the slider goes there within a second, and stays
  // with it until the ring is put down. (The slider: 0.03 m, times 50 along it.)
  await page.evaluate(async ({ TOP, SLOW }) => {
    const { view } = await import('/__scan/scan-path.js');
    const { walk } = window.quarDemo;
    const slider = document.querySelector('#ring-size');
    const from = Number(slider.value);
    const began = performance.now();
    const drawIn = setInterval(() => {
      if (walk.chosen) { clearInterval(drawIn); return; }
      if (!walk.hit) return;
      const [x, y, z] = view(window.walked).position;
      const wanted = Math.log((0.23 * walk.hit.distance) / Math.hypot(x, y - TOP, z) / 0.03) / Math.log(50);
      const s = Math.min(1, (performance.now() - began) / 1000 / SLOW);
      slider.value = from + (wanted - from) * s * s * (3 - 2 * s);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    }, 60);
  }, { TOP, SLOW });
  await page.waitForFunction((t) => window.walked >= t, 0.9 * AIMING, { timeout: 60_000 });
  await happened('ring');
  await page.click('#ring-btn');
  put = true;
  for (;;) {
    await page.waitForTimeout(500);
    const now = await page.evaluate(() => ({ walked: window.walked, phase: document.querySelector('#stage').dataset.phase, state: window.quarDemo.walk.state }));
    if (now.phase !== 'walk' || now.walked >= SECONDS - 2.2 || now.state.lost) { console.log(`  walked ${now.walked.toFixed(1)} s, ${now.state.taken} pictures, ${now.state.tiles.filter(Boolean).length} views, lost: ${now.state.lost}, phase ${now.phase}`); break; }
  }
  await happened('done');
  await page.waitForTimeout(600);
  keeping = false;
  if (!stills) await cdp.send('Page.stopScreencast');
  await page.click('#done-btn', { timeout: 5000 });
  await page.waitForFunction(() => ['look', 'trouble'].includes(document.querySelector('#stage').dataset.phase), null, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  const marks = await page.evaluate(() => window.happened);
  fs.writeFileSync(path.join(SCAN, 'walk.json'), JSON.stringify({ frames, marks }, null, 1));
  // What the page kept of the walk, as it would hand it to the trainer.
  const got = await page.evaluate(async () => {
    const { set, files } = await window.quarDemo.shelf.lastWalk();
    const pictures = await Promise.all(files.map(async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return { name: file.name, data: btoa(text) };
    }));
    return { set, pictures };
  });
  fs.rmSync(TAKEN, { recursive: true, force: true });
  fs.mkdirSync(TAKEN, { recursive: true });
  for (const { name, data } of got.pictures) fs.writeFileSync(path.join(TAKEN, path.basename(name)), Buffer.from(data, 'base64'));
  fs.writeFileSync(path.join(TAKEN, 'set.json'), JSON.stringify(got.set));
  console.log(await page.evaluate(() => { document.querySelector('.readout-more').click(); return document.querySelector('#report').textContent; }));
  await page.screenshot({ path: path.join(OUT, 'stills', 'scan-look.png') });
  console.log(`  ${frames.length} frames of the screen, ${got.pictures.length} pictures taken`);
  await browser.close();
}

// ---------------------------------------------------------------- the training

/** Pictures of the same walk with the places they were drawn from, and points on what they show, as the page's own walk leaves them. */
async function places() {
  const SIZE = [900, 1200];
  // Each round by itself, away from where one height goes over into the next.
  const times = [0, 1, 2].flatMap((round) => Array.from({ length: 24 }, (_, i) => AIMING + 3 + round * ROUND + (i * (ROUND - 4)) / 24));
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
  await serve(page);
  await page.goto(`${SITE}/__scan/scan-room.html`);
  await page.waitForFunction(() => window.set, null, { timeout: 90_000 });
  fs.rmSync(PLACED, { recursive: true, force: true });
  fs.mkdirSync(PLACED, { recursive: true });
  const fl = SIZE[1] / 2 / Math.tan((LONG * Math.PI) / 360);
  const frames = [];
  const points = [];
  for (const [i, t] of times.entries()) {
    const at = { ...view(t), size: SIZE, angle: LONG };
    const { picture, matrix, found } = await page.evaluate(({ at, seed }) => window.placed(at, 90, seed), { at, seed: i + 1 });
    fs.writeFileSync(path.join(PLACED, named(i)), Buffer.from(picture, 'base64'));
    // The page's world has the surface at zero.
    matrix[1][3] -= TOP;
    frames.push({ file_path: named(i), transform_matrix: matrix });
    points.push(...found.map(([x, y, z, ...colour]) => [x, y - TOP, z, ...colour]));
  }
  await browser.close();
  const { sides, look, far } = JSON.parse(fs.readFileSync(path.join(TAKEN, 'set.json'), 'utf8'));
  const cameras = { w: SIZE[0], h: SIZE[1], fl_x: fl, fl_y: fl, cx: SIZE[0] / 2, cy: SIZE[1] / 2, frames };
  fs.writeFileSync(path.join(PLACED, 'set.json'), JSON.stringify({ cameras, points, own: false, metres: true, sides, look, far, crop: { at: [0, 0], round: 0.23, from: -0.03, to: 0.4 } }));
  console.log(`  ${frames.length} pictures of ${SIZE.join(' by ')}, ${points.length} points`);
}

/** The walk's pictures put on the page's shelf as its last whole walk. */
async function putWalk(page) {
  const set = JSON.parse(fs.readFileSync(path.join(PLACED, 'set.json'), 'utf8'));
  const pictures = set.cameras.frames.map(({ file_path: name }) => ({ name, data: fs.readFileSync(path.join(PLACED, path.basename(name))).toString('base64') }));
  await page.evaluate(async ({ set, pictures }) => {
    const files = pictures.map(({ name, data }) => new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: 'image/jpeg' }));
    await window.quarDemo.shelf.keepWalk({ set, files });
  }, { set, pictures });
}

async function train() {
  const browser = await chromium.launch({ args: TRAINS });
  const page = await phone(browser, { dpr: 1 });
  await page.exposeFunction('keepBytes', (name, data) => fs.writeFileSync(path.join(GROWN, name), Buffer.from(data, 'base64')));
  fs.rmSync(GROWN, { recursive: true, force: true });
  fs.mkdirSync(GROWN, { recursive: true });
  const address = `${SITE}/roundkeep.html?steps=${STEPS}&side=${SIDE}${process.env.SEEDS ? `&seeds=${process.env.SEEDS}` : ''}`;
  await page.goto(address);
  await page.waitForFunction(() => window.quarDemo?.shelf);
  await putWalk(page);
  await page.goto('about:blank');
  await page.goto(address);
  await page.waitForSelector('#unfinished:not([hidden])');
  await page.click('#go-on-btn');
  await page.waitForFunction(() => document.querySelector('#stage').dataset.phase === 'look', null, { timeout: 30_000 });
  await page.waitForTimeout(3000);
  await page.click('#make-btn');
  await page.waitForFunction(() => window.quarDemo.making?.session?.trainer, null, { timeout: 900_000 });
  const began = Date.now();
  await page.evaluate(() => {
    const { making } = window.quarDemo;
    const sent = async ({ data, n }, iter) => {
      const bytes = new Uint8Array(data.buffer, data.byteOffset, n * 64);
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      await window.keepBytes(`${String(iter).padStart(5, '0')}.bin`, btoa(text));
    };
    let last = -100;
    let busy = false;
    const was = making.grew.bind(making);
    making.grew = (iter, splats) => {
      was(iter, splats);
      const every = iter < 200 ? 10 : iter < 600 ? 20 : 50;
      if (busy || making.copying || making.done || iter - last < every) return;
      busy = true;
      last = iter;
      making.session.exportRawState().then((state) => sent(state, iter)).catch(() => {}).finally(() => { busy = false; });
    };
    window.sent = sent;
  });
  const told = () => page.evaluate(() => `step ${document.querySelector('#state').textContent}, ${document.querySelector('#third').textContent} splats`);
  let next = 0;
  for (;;) {
    const phase = await page.evaluate(() => document.querySelector('#stage').dataset.phase);
    if (phase !== 'make') { console.log(`  ${phase}`); break; }
    if (Date.now() > next) { console.log(`  ${((Date.now() - began) / 60000).toFixed(0)} min: ${await told()}`); next = Date.now() + 300_000; }
    await page.waitForTimeout(3000);
  }
  await page.waitForTimeout(2500);
  await page.evaluate((steps) => window.sent(window.quarDemo.making.whole, steps), STEPS);
  await copyWork(page);
  await page.screenshot({ path: path.join(OUT, 'stills', 'scan-trained.png') });
  console.log(`  trained in ${((Date.now() - began) / 60000).toFixed(0)} min`);
  if (MORE) {
    await page.click('#sharpen-btn');
    await page.waitForFunction(() => document.querySelector('#stage').dataset.phase === 'make');
    await page.waitForFunction(() => document.querySelector('#stage').dataset.phase !== 'make', null, { timeout: 6 * 3_600_000, polling: 3000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(OUT, 'stills', 'scan-sharpened.png') });
    console.log(`  sharpened after ${((Date.now() - began) / 60000).toFixed(0)} min`);
  }
  await page.click('#keep-btn');
  await page.waitForFunction(() => window.quarDemo?.scan?.()?.picture, null, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  await copyScan(page);
  await page.screenshot({ path: path.join(OUT, 'stills', 'scan-kept.png') });
  console.log(await page.evaluate(() => { document.querySelector('.readout-more').click(); return document.querySelector('#report').textContent; }));
  await browser.close();
}

// ------------------------------------------ what the page keeps, out and in again

/** Bytes as text, and back: how they go between the page and here. */
const TEXT = `
  window.asText = (bytes) => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  };
  window.asBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  // Typed arrays and all, as JSON.
  const KINDS = { Float32Array, Float64Array, Uint8Array, Uint32Array, Int32Array, Uint16Array };
  window.packed = (what) => JSON.stringify(what, (_, v) => (ArrayBuffer.isView(v) ? { kind: v.constructor.name, held: asText(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v));
  window.unpacked = (text) => JSON.parse(text, (_, v) => (v && v.kind in KINDS && 'held' in v ? new KINDS[v.kind](asBytes(v.held).buffer) : v));
`;

/** The splat as it was trained, with what is needed to work on it again. */
async function copyWork(page) {
  await page.evaluate(TEXT);
  fs.mkdirSync(KEPT, { recursive: true });
  fs.writeFileSync(path.join(KEPT, 'work.json'), await page.evaluate(async () => window.packed(await window.quarDemo.shelf.lastWork())));
}

/** The scan on the shelf: its record with its small picture, and its file. */
async function copyScan(page) {
  await page.evaluate(TEXT);
  const { record, file } = await page.evaluate(async () => {
    const { shelf } = window.quarDemo;
    const [scan] = await shelf.scans();
    return { record: window.packed({ ...scan, picture: new Uint8Array(scan.picture) }), file: window.asText(await shelf.fileOf(scan.id)) };
  });
  fs.writeFileSync(path.join(KEPT, 'scan.json'), record);
  fs.writeFileSync(path.join(KEPT, 'truck.spz'), Buffer.from(file, 'base64'));
}

/** The kept scan on this browser's shelf, under a name of its own: its id. */
async function putScan(page) {
  await page.evaluate(TEXT);
  return page.evaluate(async ({ record, file }) => {
    const { keepScan } = await import('/assets/quar-roundkeep-shelf.js');
    const scan = window.unpacked(record);
    await keepScan({ ...scan, name: 'Toy truck', picture: scan.picture.buffer }, window.asBytes(file));
    return scan.id;
  }, { record: fs.readFileSync(path.join(KEPT, 'scan.json'), 'utf8'), file: fs.readFileSync(path.join(KEPT, 'truck.spz')).toString('base64') });
}

// ----------------------------------------------------------- the clips: helpers

/**
 * A clip whose every frame is made ready by `each(t)` and then photographed,
 * however long that takes: for what is drawn by workers and by the processor.
 */
async function drawn(page, name, seconds, each, { stills }) {
  const count = Math.round(seconds * FPS);
  const out = stills ? null : encoder(path.join(SHOTS, `${name}.mp4`));
  const some = new Set(stills ? [0, 0.25, 0.5, 0.75, 1].map((k) => Math.round(k * (count - 1))) : []);
  const began = Date.now();
  for (let i = 0; i < count; i += 1) {
    if (stills && !some.has(i)) continue;
    await each(i / FPS);
    const picture = await page.screenshot({ type: 'jpeg', quality: 95 });
    if (stills) fs.writeFileSync(path.join(OUT, 'stills', `${name}-${(i / FPS).toFixed(2)}.jpg`), picture);
    else await out.write(picture);
  }
  await out?.end();
  console.log(`  ${name}: ${stills ? some.size : count} frames in ${((Date.now() - began) / 1000).toFixed(0)} s`);
}

// ------------------------------------------------------------------- the clips

/** The ring, and the walk with a picture on every click. */
async function screen() {
  const { frames, marks } = JSON.parse(fs.readFileSync(path.join(SCAN, 'walk.json'), 'utf8'));
  const at = (what) => marks.find((mark) => mark.what === what).at;
  const taken = marks.filter(({ what }) => what.startsWith('picture')).map((mark) => mark.at);
  // The screen shows a picture taken a moment after it was.
  const SHOWN = 90;
  const [ringStart, walkStart] = [2, 4];
  const before = taken[0] - 40;
  // The first pictures one by one, then faster and faster: many more than the music has clicks.
  const SLOWLY = 8;
  const on = (k) => (k < SLOWLY ? k : Math.round(SLOWLY - 1 + (taken.length - SLOWLY) * ((k - SLOWLY + 1) / (CLICKS.length - SLOWLY))));
  const clips = {
    'scan-ring': { seconds: 2, times: [[0, at('sizing') + 0.15 * (at('ring') - at('sizing'))], [3.5 - ringStart, at('ring')], [2, before]] },
    'scan-walk': { seconds: 6, times: [[0, before], ...CLICKS.map((t, k) => [t - walkStart, taken[on(k)] + SHOWN]), [6, frames.at(-1)]] },
  };
  for (const [name, { seconds, times }] of Object.entries(clips)) {
    const out = encoder(path.join(SHOTS, `${name}.mp4`));
    let i = 0;
    for (let f = 0; f < seconds * FPS; f += 1) {
      const t = f / FPS + 1e-6;
      const k = Math.max(0, times.findLastIndex(([from]) => from <= t));
      const [[t0, a], [t1, b]] = [times[k], times[Math.min(k + 1, times.length - 1)]];
      const wanted = a + (b - a) * Math.min(1, (t - t0) / Math.max(1e-6, t1 - t0));
      while (i + 1 < frames.length && frames[i + 1] <= wanted) i += 1;
      await out.write(fs.readFileSync(path.join(SCREEN, named(i))));
    }
    await out.end();
    console.log(`  ${name}: ${seconds} s of ${((times.at(-1)[1] - times[0][1]) / 1000 / SLOW).toFixed(0)} s walked`);
  }
}

/** The opening's way round the truck, second by second across the cut: which side, how high and how far. */
const opening = (t) => ({ turn: 0.35 + 0.42 * t, rise: 0.36, far: 0.78 - 0.05 * t });

/** The truck in its room, and its scan from the same places. */
async function truck({ stills }) {
  const browser = await launch();
  const room = await browser.newPage({ viewport: { width: 400, height: 400 } });
  await serve(room);
  await room.goto(`${SITE}/__scan/scan-room.html`);
  await room.waitForFunction(() => window.set, null, { timeout: 90_000 });
  const middle = await room.evaluate(() => { const [low, high] = window.truck.size; return ((high[1] - low[1]) * window.truck.share) / 2; });
  const out = stills ? null : encoder(path.join(SHOTS, 'scan-truck.mp4'));
  for (let i = 0; i < FPS; i += 1) {
    if (stills && i !== FPS - 1) continue;
    const { turn, rise, far } = opening(i / FPS);
    const target = [0, TOP + middle, 0];
    const position = [target[0] + far * Math.cos(rise) * Math.sin(turn), target[1] + far * Math.sin(rise), target[2] + far * Math.cos(rise) * Math.cos(turn)];
    const picture = Buffer.from(await room.evaluate((v) => window.shoot(v), { position, target, angle: VIEW_DEG, size: TALL }), 'base64');
    if (stills) fs.writeFileSync(path.join(OUT, 'stills', 'scan-truck.jpg'), picture);
    else await out.write(picture);
  }
  await out?.end();
  await room.close();
  const page = await onTheTable(browser);
  await page.addStyleTag({ content: '.readout, .actions, .foot, .stage > :not(canvas) { visibility: hidden !important; }' });
  await drawn(page, 'scan-hook', 1, (t) => turnTable(page, { ...opening(1 + t), free: null, middle }), { stills });
  await browser.close();
}

/** The page's turntable with the scan on it. */
async function onTheTable(browser) {
  const page = await phone(browser);
  await page.goto(`${SITE}/roundkeep.html`);
  await page.waitForFunction(() => window.quarDemo?.shelf);
  const id = await putScan(page);
  await page.goto('about:blank');
  await page.goto(`${SITE}/roundkeep.html#scan=${id}`);
  await page.waitForFunction(() => window.quarDemo?.table?.piece?.count > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(2500);
  return page;
}

/** The turntable seen from there; drawn until its splats are sorted for that view. */
async function turnTable(page, { turn, rise, far, free, middle = null, down = null }) {
  await page.evaluate(async ({ turn, rise, far, free, middle, down, ratio }) => {
    const { table } = window.quarDemo;
    table.filming = true;
    const { orbit } = table;
    Object.assign(orbit, { turn, rise, spin: 0 }, far ? { far } : {}, middle ? { at: [0, middle, 0] } : {}, down ? { free: { ...orbit.free, down } } : {});
    for (let k = 0; k < 4; k += 1) {
      table.fit(table.canvas.clientWidth, table.canvas.clientHeight, ratio);
      table.draw(free === null ? undefined : orbit.free);
      await new Promise((done) => { setTimeout(done, 50); });
    }
    table.draw(free === null ? undefined : orbit.free);
  }, { turn, rise, far, free, middle, down, ratio: PHONE.dpr });
}

/** The page with the trained splat in its hands, about to be trimmed: drawn by the processor, as large as the video. */
async function inHand() {
  const browser = await withWebGPU();
  const page = await phone(browser);
  // The page draws its splats 960 pixels high at most, for the phone's sake.
  await page.route(/\/roundkeep\.html/, async (route) => {
    const answer = await route.fetch();
    const body = (await answer.text()).replace('Math.min(window.devicePixelRatio || 1, 2, 960 / h)', 'window.devicePixelRatio');
    return route.fulfill({ response: answer, body });
  });
  const address = `${SITE}/roundkeep.html?side=${Math.min(SIDE, 200)}`;
  await page.goto(address);
  await page.waitForFunction(() => window.quarDemo?.shelf);
  await putWalk(page);
  await page.evaluate(TEXT);
  await page.evaluate(async (work) => window.quarDemo.shelf.keepWork(window.unpacked(work)), fs.readFileSync(path.join(KEPT, 'work.json'), 'utf8'));
  await page.goto('about:blank');
  await page.goto(address);
  await page.click('#go-on-btn');
  await page.waitForFunction(() => ['trim', 'trouble'].includes(document.querySelector('#stage').dataset.phase), null, { timeout: 300_000 });
  await page.waitForTimeout(1500);
  await page.evaluate(TEXT);
  await page.evaluate(() => {
    /** The view drawn now, from the page's own orbit, and waited for. */
    window.drawnNow = async () => {
      const { making, orbit } = window.quarDemo;
      const canvas = document.querySelector('#view');
      making.look(orbit.camera(canvas.width, canvas.height));
      making.session.view.renderNow();
      await making.session.trainer.device.queue.onSubmittedWorkDone();
    };
  });
  return { browser, page };
}

/** The splat growing, from the copies the training left. */
async function grow({ stills }) {
  const { browser, page } = await inHand();
  const copies = fs.readdirSync(GROWN).filter((name) => /^\d+\.bin$/.test(name)).map((name) => ({ name, iter: parseInt(name, 10) })).filter(({ iter }) => iter <= STEPS).sort((a, b) => a.iter - b.iter);
  await page.evaluate(() => window.quarDemo.go('make'));
  // (The ring is the trimming's.)
  await page.addStyleTag({ content: '#lines { visibility: hidden !important; }' });
  let held = null;
  await drawn(page, 'scan-grow', 4, async (t) => {
    // Slowly at first, where most of it happens.
    const iter = Math.round(STEPS * Math.min(1, t / 3.6) ** 2);
    const copy = copies.reduce((best, one) => (Math.abs(one.iter - iter) < Math.abs(best.iter - iter) ? one : best));
    const data = copy === held ? null : fs.readFileSync(path.join(GROWN, copy.name)).toString('base64');
    held = copy;
    await page.evaluate(async ({ data, iter, goal, turn, pace, down }) => {
      const { making, orbit } = window.quarDemo;
      const { trainer } = making.session;
      if (data) {
        const splats = new Float32Array(window.asBytes(data).buffer);
        trainer.n = splats.length / 16;
        trainer.device.queue.writeBuffer(trainer.bufParams, 0, splats);
      }
      making.page.grew({ iter, goal, share: iter / goal, left: ((goal - iter) / pace) * 1000, splats: trainer.n, db: null });
      Object.assign(orbit, { turn, free: { ...orbit.free, down } });
      await window.drawnNow();
    }, { data, iter, goal: STEPS, pace: PHONE_PACE, down: MIDDLE.grow, turn: 0.5 + 0.22 * t });
  }, { stills });
  await browser.close();
}

/** The trimming: the ring drawn in, and what is outside gone at 1.5 s. */
async function trim({ stills }) {
  const { browser, page } = await inHand();
  const start = await page.evaluate(() => Number(document.querySelector('#trim-round').value));
  await drawn(page, 'scan-trim', 2, (t) => page.evaluate(async ({ value, turn, gone, down }) => {
    const { making, orbit, column } = window.quarDemo;
    Object.assign(orbit, { turn, free: { ...orbit.free, down } });
    const slider = document.querySelector('#trim-round');
    slider.value = value;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((done) => { setTimeout(done, 130); });
    if (gone) {
      const { trimmed } = await import('/assets/quar-roundkeep-trim.js');
      making.put(trimmed(making.whole, column(), 0).data);
      const lines = document.querySelector('#lines');
      lines.getContext('2d').clearRect(0, 0, lines.width, lines.height);
    }
    await window.drawnNow();
  }, { value: lerp(Math.min(0.97, start + 0.3), start, ease(t / 1.15)), turn: 0.5 + 0.22 * (4 + t), gone: t >= 1.5 - 1e-6, down: MIDDLE.trim }), { stills });
  await browser.close();
}

/** The scan turning on its table, once and a little less in four seconds. */
async function table({ stills }) {
  const browser = await launch();
  const page = await onTheTable(browser);
  await drawn(page, 'scan-table', 4, (t) => turnTable(page, { turn: 0.5 + 1.35 * t, rise: 0.3, far: NEAR_TABLE, down: MIDDLE.table }), { stills });
  await browser.close();
}

/** Put down on the floor of the splat page's made-up room, and walked round. */
async function stand({ stills }) {
  const browser = await launch();
  const { page } = await phonePage(browser, { clock: true });
  await page.goto(`${SITE}/roundkeep.html`);
  await runFrames(page, 10);
  await page.waitForFunction(() => window.quarDemo?.shelf);
  const id = await putScan(page);
  await page.goto(`${SITE}/splat-demo.html?scan=${id}&tracking=preview&detail=full`);
  for (let k = 0; k < 100 && !(await page.evaluate(() => window.quarDemo?.piece?.mesh && !document.querySelector('#start-btn').disabled)); k += 1) {
    await runFrames(page, 10);
    await page.waitForTimeout(100);
  }
  await press(page, 'start-btn');
  await runFrames(page, 30);
  await sharpen(page);
  await hideChrome(page);
  await page.addStyleTag({ content: '.adjust-rail { visibility: hidden !important; }' });
  // The eye goes round the place on the floor, a truck's length and a half off.
  // (The room's heights are counted from where the phone began.)
  const floor = await page.evaluate(async () => -(await import('/assets/quar-size.js')).PHONE_HEIGHT);
  const spot = [0.1, floor, -0.9];
  const eye = (t) => {
    const [turn, far, high] = [0.2 + 0.26 * t, 0.66, 0.42 - 0.025 * t];
    const position = [spot[0] + far * Math.sin(turn), floor + high, spot[2] + far * Math.cos(turn)];
    return { position, yaw: turn, pitch: Math.atan2(-high, far) };
  };
  await film(page, {
    name: 'scan-stand', seconds: 4, view: eye, stills: stills ? [0.2, 0.7, 2, 3.8] : null,
    actions: [{ at: 0.5, run: () => press(page, 'place-btn') }], note: { page: 'splat-demo.html?scan=…&tracking=preview' },
  });
  await browser.close();
}

/** The start screen with the scan on its shelf. */
async function shelf({ stills }) {
  const browser = await launch();
  const page = await phone(browser);
  await page.goto(`${SITE}/roundkeep.html`);
  await page.waitForFunction(() => window.quarDemo?.shelf);
  await putScan(page);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#shelf-list a img')?.complete && !document.querySelector('#start-btn').disabled, null, { timeout: 60_000 });
  await page.waitForTimeout(800);
  const far = await page.evaluate(() => { const box = document.querySelector('#start'); return Math.max(0, box.scrollHeight - box.clientHeight); });
  await drawn(page, 'scan-shelf', 2, (t) => page.evaluate((y) => { document.querySelector('#start').scrollTop = y; }, far * ease((t - 0.2) / 1.2)), { stills });
  await browser.close();
}

const args = process.argv.slice(2);
const stills = args.includes('--stills');
const steps = { draw, walk, places, train, screen, truck, grow, trim, table, stand, shelf };
for (const folder of [SCAN, SHOTS, path.join(OUT, 'stills')]) fs.mkdirSync(folder, { recursive: true });
if (!args.includes('--now')) await waitForQuiet('filming the scan');
for (const name of args.filter((arg) => !arg.startsWith('--'))) {
  if (!steps[name]) throw new Error(`no step called ${name}`);
  await steps[name]({ stills });
}
