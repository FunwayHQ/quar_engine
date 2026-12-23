/**
 * What a splat costs to draw with Spark, in headless Chromium on the Mac's
 * graphics chip (ANGLE's Metal, as lib.mjs launches it), at a phone's size:
 * 390 by 844 CSS pixels at two device pixels each, the most the demos draw
 * at. The splat stands 1.5 m from a camera that sees 70 degrees along the
 * screen's longer side (the lens the engine assumes), then 0.7 m, where it
 * fills most of the view; the camera goes round it half a degree a frame, so
 * that Spark sorts its splats again and again as it does on a phone in a
 * hand.
 *
 *   node tests/site/splat/draw-cost.mjs <a.spz> [<b.spz> ...] [--antialias] [--shot <file.png>] [--processor]
 *     [--light] [--fill] [--up y-up|y-down|z-up] [--scale <device pixels>]
 *
 * For each file: how many splats, and the time a frame takes to draw and
 * finish (median and 90th percentile of 120 frames, after 60 to settle),
 * from each distance. `--shot` keeps a picture of the first file from 1.5 m.
 * `--processor` draws as the site tests do, on the processor (SwiftShader),
 * over 20 frames after 5.
 *
 * `--light` draws as the splat demo and the tutorial's page do (2026-12-19):
 * at most 1.5 device pixels to each of the page's, each splat out to √5 of
 * its spread, and a splat of more than 250,000 splats drawn lighter (Spark's
 * level of detail: its lighter version made once it has loaded, then no
 * more than 250,000 drawn, none under 2 pixels across; 500,000 until
 * 2026-12-20). `--fill` frames each
 * splat by the box of its splats' middles instead (the middle 98% each way),
 * its longest side taking 80% of the view's height, then 40%, from 20
 * degrees above its middle: for splats of any size, a room's corner too.
 * `--up` turns it upright as the demo's "Up is" does (y-up unless given).
 * `--scale` is the device pixels to the page's (2 unless given; an iPhone
 * 13 Pro's screen has 3). Two splats of 788,946 and 850,939 splats, at
 * `--scale 3 --fill --up y-down`, took 63 to 71 ms a frame filling the view
 * as the demo drew them before (36 to 39 ms at 40%), 25 to 30 with
 * `--light` (21 to 22) on this Mac's Intel UHD 630.
 */
import fs from 'node:fs';
import path from 'node:path';
import { REPO, GPU_ARGS, chromium } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const SPARK = option('spark', path.join(REPO, 'docs', 'assets', 'vendor', 'spark', '2.4.0'));
const SHOT = option('shot', null);
// As the site tests draw (tests/site/playwright.config.mjs): on the processor.
const PROCESSOR = flag('processor');
const [SETTLE, FRAMES] = PROCESSOR ? [5, 25] : [60, 180];
const LIGHT = flag('light');
const FILL = flag('fill');
const UP = option('up', 'y-up');
const SCALE = Number(option('scale', 2));
const VALUED = ['--spark', '--shot', '--up', '--scale'];
const files = args.filter((value, i) => !value.startsWith('--') && !VALUED.includes(args[i - 1]));

const PAGE = `<!DOCTYPE html><meta charset="utf-8">
<style>html, body { margin: 0; height: 100%; background: transparent; } canvas { display: block; width: 100vw; height: 100vh; }</style>
<script type="importmap">
{ "imports": { "three": "/three.module.min.js", "three/addons/postprocessing/Pass.js": "/Pass.min.js" } }
</script>
<script type="module">
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '/spark/spark.module.min.js';
const canvas = document.createElement('canvas');
document.body.append(canvas);
const asked = new URLSearchParams(location.search);
const antialias = asked.has('antialias');
const light = asked.has('light');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias });
renderer.setPixelRatio(Math.min(devicePixelRatio, light ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.setClearColor(0x000000, 0);
const gl = renderer.getContext();
const scene = new THREE.Scene();
// 70 degrees along the longer side, as the engine's lens.
const aspect = innerWidth / innerHeight;
const fovY = aspect < 1 ? 70 : (2 * Math.atan(Math.tan((35 * Math.PI) / 180) / aspect) * 180) / Math.PI;
const camera = new THREE.PerspectiveCamera(fovY, aspect, 0.01, 50);
// As the splat demo draws (--light): a splat of more than LIGHTER_ABOVE
// splats drawn lighter, no more than as many.
const LIGHTER_ABOVE = 250_000;
const spark = new SparkRenderer(light ? { renderer, maxStdDev: Math.sqrt(5), lodSplatCount: LIGHTER_ABOVE, lodRenderScale: 2 } : { renderer });
scene.add(spark);
// The demo's "Up is": the turn that stands a splat upright.
const UPRIGHT = { 'y-up': [0, 0], 'y-down': [1, Math.PI], 'z-up': [1, -Math.PI / 2] };
const pixel = new Uint8Array(4);
let mesh = null;
// What --fill frames: the middle of its box, and its longest side.
let middle = new THREE.Vector3(0, 0.38, 0);
let longest = 1;
window.load = async (url, upright) => {
  if (mesh) {
    scene.remove(mesh);
    mesh.dispose();
  }
  mesh = new SplatMesh({ url });
  await mesh.initialized;
  const [about, angle] = UPRIGHT[upright];
  if (about) mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
  mesh.updateMatrixWorld(true);
  scene.add(mesh);
  const count = mesh.numSplats;
  // The box of its splats' middles, the middle 98% each way.
  const each = [[], [], []];
  const at = new THREE.Vector3();
  mesh.forEachSplat((i, centre) => {
    if (i % 7) return;
    at.copy(centre).applyMatrix4(mesh.matrixWorld);
    each[0].push(at.x);
    each[1].push(at.y);
    each[2].push(at.z);
  });
  const share = (values, f) => values.sort((a, b) => a - b)[Math.floor(f * (values.length - 1))];
  const low = each.map((values) => share(values, 0.01));
  const high = each.map((values) => share(values, 0.99));
  middle = new THREE.Vector3((low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2);
  longest = Math.max(...high.map((v, i) => v - low[i]));
  const began = performance.now();
  const lighter = light && count > LIGHTER_ABOVE;
  if (lighter) await mesh.createLodSplats();
  return { count, lighterMs: lighter ? performance.now() - began : 0, size: high.map((v, i) => v - low[i]) };
};
// From \`distance\` away along the line of sight, 25 degrees above the
// middle of the plant, gone round it by \`degrees\`. With --fill, a
// negative distance is a share of the view: its longest side takes as
// much of the view's height, from 20 degrees above the middle of its box.
function place(distance, degrees) {
  const a = (degrees * Math.PI) / 180;
  if (distance < 0) {
    const away = longest / -distance / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const up = (20 * Math.PI) / 180;
    camera.position.set(middle.x + Math.cos(up) * Math.sin(a) * away, middle.y + Math.sin(up) * away, middle.z + Math.cos(up) * Math.cos(a) * away);
    camera.lookAt(middle);
    return;
  }
  const up = (25 * Math.PI) / 180;
  camera.position.set(Math.cos(up) * Math.sin(a) * distance, 0.38 + Math.sin(up) * distance, Math.cos(up) * Math.cos(a) * distance);
  camera.lookAt(0, 0.38, 0);
}
window.measure = async (distance, settle, frames) => {
  const times = [];
  for (let frame = 0; frame < frames; frame += 1) {
    place(distance, frame * 0.5);
    // A frame of the page's: then drawn, and waited for to the end.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const began = performance.now();
    renderer.render(scene, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (frame >= settle) times.push(performance.now() - began);
  }
  times.sort((a, b) => a - b);
  return { median: times[Math.floor(times.length / 2)], p90: times[Math.floor(times.length * 0.9)] };
};
window.still = async (distance) => {
  place(distance, 20);
  for (let i = 0; i < 30; i += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    renderer.render(scene, camera);
  }
};
window.chip = (() => {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
})();
window.size = [gl.drawingBufferWidth, gl.drawingBufferHeight];
window.ready = true;
</script>`;

const browser = await chromium.launch({ args: PROCESSOR ? ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : GPU_ARGS });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE });
  const page = await context.newPage();
  const origin = 'http://quar-splat.invalid';
  await page.route(`${origin}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/cost.html') return route.fulfill({ contentType: 'text/html', body: PAGE });
    if (url.pathname.startsWith('/splat/')) {
      const file = files[Number(url.pathname.slice('/splat/'.length))];
      return route.fulfill({ contentType: 'application/octet-stream', body: fs.readFileSync(file) });
    }
    const file = url.pathname === '/three.module.min.js' ? path.join(REPO, 'docs', 'assets', 'vendor', 'three.module.min.js')
      : url.pathname === '/Pass.min.js' ? path.join(SPARK, '..', '..', 'Pass.min.js')
        : url.pathname.startsWith('/spark/') ? path.join(SPARK, url.pathname.slice('/spark/'.length)) : null;
    if (!file || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not here' });
    return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(file) });
  });
  page.on('pageerror', (error) => console.log(`page error: ${error.message}`));
  const asked = [flag('antialias') && 'antialias', LIGHT && 'light'].filter(Boolean).join('&');
  await page.goto(`${origin}/cost.html${asked ? `?${asked}` : ''}`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60_000 });
  const { chip, size } = await page.evaluate(() => ({ chip: window.chip, size: window.size }));
  console.log(`Drawn by: ${chip}, ${size[0]} by ${size[1]} pixels${flag('antialias') ? ', antialiased' : ''}${LIGHT ? ', as the demo draws' : ''}`);
  // What a frame costs with no splat at all: Spark's renderer in the scene, nothing to draw.
  const measure = (distance) => page.evaluate(([distance, settle, frames]) => window.measure(distance, settle, frames), [distance, SETTLE, FRAMES]);
  const none = await measure(1.5);
  console.log(`No splat: ${none.median.toFixed(1)} ms (90th percentile ${none.p90.toFixed(1)})`);
  // From 1.5 m and 0.7 m; with --fill, its longest side 40% and 80% of the view.
  const [farther, nearer] = FILL ? [-0.4, -0.8] : [1.5, 0.7];
  const words = (distance) => (distance < 0 ? `${Math.round(-distance * 100)}% of the view` : `from ${distance} m`);
  for (const [i, file] of files.entries()) {
    const { count, lighterMs, size: box } = await page.evaluate(([url, upright]) => window.load(url, upright), [`/splat/${i}`, UP]);
    // Drawn a while first, so that its lighter version is in use and sorted.
    await page.evaluate((distance) => window.still(distance), nearer);
    const far = await measure(farther);
    const near = await measure(nearer);
    const ms = (t) => `${t.median.toFixed(1)} ms (90th percentile ${t.p90.toFixed(1)})`;
    const lighter = LIGHT && lighterMs > 0 ? `, made lighter in ${(lighterMs / 1000).toFixed(1)} s` : '';
    console.log(`${path.basename(file)}: ${count} splats, ${(fs.statSync(file).size / 1e6).toFixed(2)} MB, ${box.map((v) => v.toFixed(2)).join(' by ')}${lighter}; ${words(farther)} ${ms(far)}; ${words(nearer)} ${ms(near)}`);
    if (SHOT && i === 0) {
      await page.evaluate((distance) => window.still(distance), farther);
      await page.screenshot({ path: SHOT, omitBackground: true });
    }
  }
} finally {
  await browser.close();
}
