/**
 * Views of the model for training its splat, rendered in headless Chromium
 * on the Mac's graphics chip with the site's own Three.js (views.html):
 * `$QUAR_SPLAT_OUT/dataset/` gets
 *
 *   images/0000.png ...   each view, square, on a transparent background
 *   transforms.json       the cameras, in the Nerfstudio format Brush reads:
 *                         each picture's camera-to-world matrix (OpenGL's
 *                         axes, the model's world: metres, Y up, its base at
 *                         y = 0) and the field of view
 *   points.ply            points on the model's surfaces with their colours,
 *                         where Brush starts its splats (named by
 *                         transforms.json's ply_file_path)
 *
 * The cameras are known, so no structure from motion is needed. Most look at
 * the whole plant from 1.2 to 1.9 m, a quarter come closer (0.65 to 1 m) to
 * a point on it; all round it, from a little below the pot's rim to 74
 * degrees above, never from under the floor it stands on.
 *
 *   node tests/site/splat/render-views.mjs [--count 240] [--size 1024] [--points 60000]
 */
import fs from 'node:fs';
import path from 'node:path';
import { OUT, REPO, HERE, GPU_ARGS, chromium, checkDisk } from './lib.mjs';
import { fetchModel, MODEL } from './fetch-model.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const COUNT = arg('count', 240);
const SIZE = arg('size', 1024);
const POINTS = arg('points', 60000);
const FOV = 45;
const DATASET = path.join(OUT, 'dataset');

/** A small seeded generator (mulberry32), so that the views are the same every time. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The cameras: where each stands and what it looks at, in the model's world. */
export function cameras(count, box) {
  const random = seeded(2026);
  const middle = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
  const golden = Math.PI * (3 - Math.sqrt(5));
  const views = [];
  for (let i = 0; i < count; i += 1) {
    const close = i % 4 === 3;
    // Heights spread evenly over the sphere's band, from -5 to 74 degrees.
    const u = -0.087 + (0.961 + 0.087) * ((i + random()) / count);
    const elevation = Math.asin(u);
    const azimuth = i * golden + random() * 0.2;
    let target;
    let distance;
    if (close) {
      target = [0, 1, 2].map((k) => box.min[k] + (0.2 + 0.6 * random()) * (box.max[k] - box.min[k]));
      distance = 0.65 + 0.35 * random();
    } else {
      target = middle.map((v) => v + (random() - 0.5) * 0.1);
      distance = 1.2 + 0.7 * random();
    }
    const position = [
      target[0] + distance * Math.cos(elevation) * Math.sin(azimuth),
      target[1] + distance * Math.sin(elevation),
      target[2] + distance * Math.cos(elevation) * Math.cos(azimuth),
    ];
    // Never from under the floor the plant stands on.
    if (position[1] < 0.05) position[1] = 0.05;
    views.push({ position, target });
  }
  return views;
}

/** Points with colours as a binary PLY that Brush reads (x, y, z as floats, red, green, blue as bytes). */
function writePoints(file, flat) {
  const count = flat.length / 6;
  const header = [
    'ply',
    'format binary_little_endian 1.0',
    'comment points on the surfaces of Poly Haven\'s Potted Plant 02 (CC0), for Brush to start from',
    `element vertex ${count}`,
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    'end_header',
    '',
  ].join('\n');
  const body = Buffer.alloc(count * 15);
  for (let i = 0; i < count; i += 1) {
    const at = i * 15;
    body.writeFloatLE(flat[i * 6], at);
    body.writeFloatLE(flat[i * 6 + 1], at + 4);
    body.writeFloatLE(flat[i * 6 + 2], at + 8);
    body.writeUInt8(flat[i * 6 + 3], at + 12);
    body.writeUInt8(flat[i * 6 + 4], at + 13);
    body.writeUInt8(flat[i * 6 + 5], at + 14);
  }
  fs.writeFileSync(file, Buffer.concat([Buffer.from(header, 'ascii'), body]));
}

const ORIGIN = 'http://quar-splat.invalid';

async function main() {
  checkDisk();
  console.log(`The model, in ${MODEL}`);
  await fetchModel();
  fs.mkdirSync(path.join(DATASET, 'images'), { recursive: true });

  const browser = await chromium.launch({ args: GPU_ARGS });
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
    page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') console.log(`  console ${message.type()}: ${message.text()}`);
    });
    // The checkout's docs/ and this folder, and the model fetched: no server.
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.jpg': 'image/jpeg', '.png': 'image/png' };
    await page.route(`${ORIGIN}/**`, async (route) => {
      const { pathname } = new URL(route.request().url());
      let file = null;
      if (pathname.startsWith('/docs/')) file = path.join(REPO, pathname);
      else if (pathname.startsWith('/model/')) file = path.join(MODEL, pathname.slice('/model/'.length));
      else if (pathname === '/views.html') file = path.join(HERE, 'views.html');
      if (!file || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'Not found' });
      return route.fulfill({ status: 200, contentType: types[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
    });
    await page.goto(`${ORIGIN}/views.html?size=${SIZE}&fov=${FOV}`);
    await page.waitForFunction(() => window.views, null, { timeout: 120_000 });
    const ready = await page.evaluate(() => window.views.ready);
    console.log(`Drawn by: ${ready.chip}`);
    console.log(`The model's box: ${ready.box.min.map((v) => v.toFixed(3)).join(', ')} to ${ready.box.max.map((v) => v.toFixed(3)).join(', ')} (m)`);

    const views = cameras(COUNT, ready.box);
    const frames = [];
    const began = Date.now();
    for (let i = 0; i < views.length; i += 1) {
      const { png, matrix } = await page.evaluate((view) => window.views.render(view), views[i]);
      const name = `images/${String(i).padStart(4, '0')}.png`;
      fs.writeFileSync(path.join(DATASET, name), Buffer.from(png, 'base64'));
      frames.push({ file_path: name, transform_matrix: matrix });
      if ((i + 1) % 40 === 0) console.log(`  ${i + 1} of ${views.length} views (${((Date.now() - began) / 1000).toFixed(0)} s)`);
    }
    const fovRadians = (FOV * Math.PI) / 180;
    fs.writeFileSync(path.join(DATASET, 'transforms.json'), JSON.stringify({
      camera_model: 'PINHOLE',
      camera_angle_x: fovRadians,
      camera_angle_y: fovRadians,
      w: SIZE,
      h: SIZE,
      ply_file_path: 'points.ply',
      frames,
    }, null, 1));
    const flat = await page.evaluate((count) => window.views.points(count), POINTS);
    writePoints(path.join(DATASET, 'points.ply'), flat);
    console.log(`Wrote ${views.length} views (${SIZE} px), transforms.json and ${POINTS} points to ${DATASET}`);
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  await main();
}
