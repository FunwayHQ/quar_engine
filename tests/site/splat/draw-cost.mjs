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
 *
 * For each file: how many splats, and the time a frame takes to draw and
 * finish (median and 90th percentile of 120 frames, after 60 to settle),
 * from each distance. `--shot` keeps a picture of the first file from 1.5 m.
 * `--processor` draws as the site tests do, on the processor (SwiftShader),
 * over 20 frames after 5.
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
const files = args.filter((value, i) => !value.startsWith('--') && !['--spark', '--shot'].includes(args[i - 1]));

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
const antialias = new URLSearchParams(location.search).has('antialias');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.setClearColor(0x000000, 0);
const gl = renderer.getContext();
const scene = new THREE.Scene();
// 70 degrees along the longer side, as the engine's lens.
const aspect = innerWidth / innerHeight;
const fovY = aspect < 1 ? 70 : (2 * Math.atan(Math.tan((35 * Math.PI) / 180) / aspect) * 180) / Math.PI;
const camera = new THREE.PerspectiveCamera(fovY, aspect, 0.01, 50);
const spark = new SparkRenderer({ renderer });
scene.add(spark);
const pixel = new Uint8Array(4);
let mesh = null;
window.load = async (url) => {
  if (mesh) {
    scene.remove(mesh);
    mesh.dispose();
  }
  mesh = new SplatMesh({ url });
  await mesh.initialized;
  scene.add(mesh);
  return mesh.numSplats;
};
// From \`distance\` away along the line of sight, 25 degrees above the
// middle of the plant, gone round it by \`degrees\`.
function place(distance, degrees) {
  const a = (degrees * Math.PI) / 180;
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
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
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
  await page.goto(`${origin}/cost.html${flag('antialias') ? '?antialias' : ''}`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60_000 });
  const { chip, size } = await page.evaluate(() => ({ chip: window.chip, size: window.size }));
  console.log(`Drawn by: ${chip}, ${size[0]} by ${size[1]} pixels${flag('antialias') ? ', antialiased' : ''}`);
  // What a frame costs with no splat at all: Spark's renderer in the scene, nothing to draw.
  const measure = (distance) => page.evaluate(([distance, settle, frames]) => window.measure(distance, settle, frames), [distance, SETTLE, FRAMES]);
  const none = await measure(1.5);
  console.log(`No splat: ${none.median.toFixed(1)} ms (90th percentile ${none.p90.toFixed(1)})`);
  for (const [i, file] of files.entries()) {
    const count = await page.evaluate((url) => window.load(url), `/splat/${i}`);
    const far = await measure(1.5);
    const near = await measure(0.7);
    const ms = (t) => `${t.median.toFixed(1)} ms (90th percentile ${t.p90.toFixed(1)})`;
    console.log(`${path.basename(file)}: ${count} splats, ${(fs.statSync(file).size / 1e6).toFixed(2)} MB; from 1.5 m ${ms(far)}; from 0.7 m ${ms(near)}`);
    if (SHOT && i === 0) {
      await page.evaluate(() => window.still(1.5));
      await page.screenshot({ path: SHOT, omitBackground: true });
    }
  }
} finally {
  await browser.close();
}
