/**
 * The splat Brush trained, made ready for the site: strays left out, then
 * written as SPZ by Spark itself (its `transcodeSpz`, in headless Chromium:
 * the same library that reads it on the site).
 *
 *   node tests/site/splat/to-spz.mjs <trained.ply> [--sh 1] [--name potted-plant] [--every 1]
 *
 * `--every n` keeps one splat in n of those left after trimming (for
 * measuring what fewer splats cost to draw, draw-cost.mjs; never for the
 * site's splat, which is trained to its count).
 *
 * What is left out, before anything is written:
 *   - splats whose middle lies outside the model's box (as views.html
 *     measures it) grown by MARGIN on every side, or below the floor the
 *     model stands on: what training puts in empty space;
 *   - splats that are nearly clear (opacity under LEAST_OPACITY), which draw
 *     next to nothing and cost as much as any other;
 *   - splats larger than LARGEST across (their largest scale, one standard
 *     deviation), the size of a pot: a splat that large is a stray haze.
 *
 * Writes `$QUAR_SPLAT_OUT/spz/kept.ply` (what is kept, in Brush's own PLY
 * layout) and `$QUAR_SPLAT_OUT/spz/<name>.spz` (SPZ version 2, spherical
 * harmonics to the degree given), and says how many of each were left out.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { OUT, REPO, GPU_ARGS, chromium, checkDisk, sha256 } from './lib.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const SOURCE = process.argv[2];
const SH = Number(arg('sh', 1));
const NAME = arg('name', 'potted-plant');
const EVERY = Number(arg('every', 1));
/** Where Spark's module is read from: the copy the site hosts. */
const SPARK = arg('spark', path.join(REPO, 'docs', 'assets', 'vendor', 'spark', '2.4.0'));
const SPZ = path.join(OUT, 'spz');

/** The model's box, in metres (views.html, the plant as Poly Haven made it). */
const BOX = { min: [-0.397, 0, -0.42], max: [0.304, 0.841, 0.237] };
/** How far outside the box a splat's middle may lie, in metres. */
const MARGIN = 0.03;
/** How far below the floor, in metres: the pot's foot is on it. */
const BELOW = 0.005;
const LEAST_OPACITY = 1 / 255;
const LARGEST = 0.15;

/** A PLY file from Brush: its header's properties, and its vertices as they are, byte for byte. */
function readPly(bytes) {
  const end = bytes.indexOf('end_header\n');
  if (end < 0) throw new Error('not a PLY file');
  const header = bytes.subarray(0, end + 'end_header\n'.length).toString('latin1');
  if (!header.includes('format binary_little_endian 1.0')) throw new Error('not a binary little-endian PLY file');
  const lines = header.split('\n');
  let count = 0;
  const properties = [];
  let inVertex = false;
  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === 'element') {
      inVertex = parts[1] === 'vertex';
      if (inVertex) count = Number(parts[2]);
      else if (Number(parts[2]) > 0) throw new Error(`an element other than vertices: ${line}`);
    } else if (parts[0] === 'property' && inVertex) {
      if (parts[1] !== 'float') throw new Error(`a property that is not a float: ${line}`);
      properties.push(parts[2]);
    }
  }
  const stride = properties.length * 4;
  const body = bytes.subarray(header.length);
  if (body.length < count * stride) throw new Error(`${count} vertices of ${stride} bytes do not fit in ${body.length}`);
  return { header, count, properties, stride, body };
}

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function trim(ply) {
  const at = Object.fromEntries(ply.properties.map((name, i) => [name, i * 4]));
  for (const name of ['x', 'y', 'z', 'opacity', 'scale_0', 'scale_1', 'scale_2']) {
    if (!(name in at)) throw new Error(`no ${name} in the PLY file`);
  }
  const view = new DataView(ply.body.buffer, ply.body.byteOffset, ply.body.byteLength);
  const kept = [];
  const out = { outside: 0, clear: 0, large: 0 };
  const opacities = [];
  for (let i = 0; i < ply.count; i += 1) {
    const base = i * ply.stride;
    const f = (name) => view.getFloat32(base + at[name], true);
    const p = [f('x'), f('y'), f('z')];
    const opacity = sigmoid(f('opacity'));
    const largest = Math.exp(Math.max(f('scale_0'), f('scale_1'), f('scale_2')));
    if (p.some((v, k) => v < BOX.min[k] - (k === 1 ? BELOW : MARGIN) || v > BOX.max[k] + MARGIN)) out.outside += 1;
    else if (!(opacity >= LEAST_OPACITY)) out.clear += 1;
    else if (largest > LARGEST) out.large += 1;
    else {
      kept.push(i);
      opacities.push(opacity);
    }
  }
  if (EVERY > 1) {
    const fewer = kept.filter((_, k) => k % EVERY === 0);
    out.thinned = kept.length - fewer.length;
    kept.length = 0;
    kept.push(...fewer);
  }
  const header = ply.header.replace(/element vertex \d+/, `element vertex ${kept.length}`);
  const body = Buffer.alloc(kept.length * ply.stride);
  kept.forEach((i, k) => ply.body.copy(body, k * ply.stride, i * ply.stride, (i + 1) * ply.stride));
  opacities.sort((a, b) => a - b);
  const share = (q) => opacities[Math.floor(q * (opacities.length - 1))].toFixed(3);
  return { bytes: Buffer.concat([Buffer.from(header, 'latin1'), body]), kept: kept.length, out, opacity: { p10: share(0.1), p50: share(0.5), p90: share(0.9) } };
}

/** Spark's transcoder, in headless Chromium, on the bytes of a PLY file: the SPZ's bytes. */
async function transcode(ply) {
  const browser = await chromium.launch({ args: GPU_ARGS });
  try {
    const page = await browser.newPage();
    const origin = 'http://quar-splat.invalid';
    await page.route(`${origin}/**`, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/spz.html') {
        return route.fulfill({
          contentType: 'text/html',
          body: `<!DOCTYPE html><meta charset="utf-8"><script type="importmap">
{ "imports": { "three": "/three.module.min.js", "three/addons/postprocessing/Pass.js": "/Pass.min.js" } }
</script><script type="module">
import { transcodeSpz } from '/spark/spark.module.min.js';
// The PLY fetched from the test's own route, the SPZ handed back as a data
// address: a long array is slow to pass between Node and the page.
window.transcode = async (maxSh) => {
  const bytes = new Uint8Array(await (await fetch('/kept.ply')).arrayBuffer());
  const { fileBytes } = await transcodeSpz({ inputs: [{ fileBytes: bytes, pathOrUrl: 'kept.ply' }], maxSh, version: 2 });
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(new Blob([fileBytes]));
  });
};
window.ready = true;
</script>`,
        });
      }
      if (url.pathname === '/kept.ply') return route.fulfill({ contentType: 'application/octet-stream', body: ply });
      const files = {
        '/three.module.min.js': path.join(REPO, 'docs', 'assets', 'vendor', 'three.module.min.js'),
        '/Pass.min.js': path.join(SPARK, '..', '..', 'Pass.min.js'),
      };
      const file = url.pathname.startsWith('/spark/') ? path.join(SPARK, url.pathname.slice('/spark/'.length)) : files[url.pathname];
      if (!file || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not here' });
      return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(file) });
    });
    await page.goto(`${origin}/spz.html`);
    await page.waitForFunction(() => window.ready === true, null, { timeout: 60_000 });
    return Buffer.from(await page.evaluate((maxSh) => window.transcode(maxSh), SH), 'base64');
  } finally {
    await browser.close();
  }
}

if (!SOURCE) {
  console.error('Usage: node tests/site/splat/to-spz.mjs <trained.ply> [--sh 1] [--name potted-plant]');
  process.exit(2);
}
checkDisk();
fs.mkdirSync(SPZ, { recursive: true });
const ply = readPly(fs.readFileSync(SOURCE));
const rest = ply.properties.filter((name) => name.startsWith('f_rest_')).length;
console.log(`${path.basename(SOURCE)}: ${ply.count} splats, spherical harmonics to degree ${Math.round(Math.sqrt(rest / 3 + 1) - 1)}`);
const trimmed = trim(ply);
console.log(`Kept ${trimmed.kept}: left out ${trimmed.out.outside} outside the model's box, ${trimmed.out.clear} nearly clear, ${trimmed.out.large} larger than ${LARGEST * 100} cm${trimmed.out.thinned ? `, and ${trimmed.out.thinned} more to keep one in ${EVERY}` : ''}`);
console.log(`Opacity of those kept: ${trimmed.opacity.p10} at the tenth percentile, ${trimmed.opacity.p50} in the middle, ${trimmed.opacity.p90} at the ninetieth`);
const keptPath = path.join(SPZ, 'kept.ply');
fs.writeFileSync(keptPath, trimmed.bytes);
const spz = await transcode(trimmed.bytes);
const spzPath = path.join(SPZ, `${NAME}.spz`);
fs.writeFileSync(spzPath, spz);
const gzipped = zlib.gzipSync(spz, { level: 9 }).length;
console.log(`${spzPath}: ${spz.length} bytes (${gzipped} gzipped again), spherical harmonics to degree ${SH}, SHA-256 ${sha256(spz)}`);
