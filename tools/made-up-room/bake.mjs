/**
 * Works out the light in the room (room.js) and keeps it in work/bake: a
 * light map for each flat, a colour for each
 * corner of the rest. Needed again after any change to the room.
 *
 *   node tools/made-up-room/bake.mjs [--samples 192] [--threads 8]
 */
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { launch, SITE } from '../../tests/site/video/lib.mjs';
import { ROOM, serveRoom } from './serve.mjs';

const option = (name, otherwise) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? otherwise : Number(process.argv[i + 1]); };
const samples = option('samples', 192), threads = option('threads', 8);

const browser = await launch();
const context = await browser.newContext();
await serveRoom(context);
const page = await context.newPage();
page.on('pageerror', (error) => console.log(`page error: ${error.message}`));
page.on('console', (message) => { if (message.type() === 'error') console.log(`console: ${message.text()}`); });
await page.goto(`${SITE}/__room/index.html`);
const got = await page.evaluate(async () => {
  const { furnish, forTheBake, WINDOW, SUN, SUN_COLOUR, SKY, COVE, LAMP, GLOBE, FILL } = await import('/__room/room.js');
  const all = forTheBake(await furnish());
  const text = (list) => { const bytes = new Uint8Array(list.buffer); let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
  return { position: text(all.position), colour: text(all.colour), planes: all.planes, corners: all.corners.map((c) => ({ through: c.through, list: text(c.list), index: text(c.index) })), WINDOW, SUN: SUN.toArray(), SUN_COLOUR, SKY, COVE, LAMP, GLOBE, FILL };
});
await browser.close();
const floats = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const position = floats(got.position), colour = floats(got.colour);
const count = position.length / 9;

const shared = (Type, n) => new Type(new SharedArrayBuffer(n * Type.BYTES_PER_ELEMENT));
const tris = shared(Float32Array, count * 9), colours = shared(Float32Array, count * 3), order = shared(Int32Array, count);
colours.set(colour);
const box = new Float32Array(count * 6), centre = new Float32Array(count * 3);
for (let i = 0; i < count; i += 1) {
  order[i] = i;
  for (let k = 0; k < 3; k += 1) {
    const [a, b, c] = [position[i * 9 + k], position[i * 9 + 3 + k], position[i * 9 + 6 + k]];
    tris[i * 9 + k] = a; tris[i * 9 + 3 + k] = b - a; tris[i * 9 + 6 + k] = c - a;
    box[i * 6 + k] = Math.min(a, b, c) - 1e-5; box[i * 6 + 3 + k] = Math.max(a, b, c) + 1e-5;
    centre[i * 3 + k] = (box[i * 6 + k] + box[i * 6 + 3 + k]) / 2;
  }
}

// A tree of boxes, split where it costs least (by surface, in 16 bins).
const nodes = shared(Float32Array, count * 2 * 8);
let used = 1;
const area = (b) => { const x = b[3] - b[0], y = b[4] - b[1], z = b[5] - b[2]; return x < 0 ? 0 : x * y + y * z + z * x; };
const grow = (b, i) => { for (let k = 0; k < 3; k += 1) { if (box[i * 6 + k] < b[k]) b[k] = box[i * 6 + k]; if (box[i * 6 + 3 + k] > b[3 + k]) b[3 + k] = box[i * 6 + 3 + k]; } };
const empty = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
const jobs = [[0, 0, count]];
while (jobs.length) {
  const [at, first, n] = jobs.pop();
  const b = empty(), c = empty();
  for (let i = first; i < first + n; i += 1) { grow(b, order[i]); for (let k = 0; k < 3; k += 1) { const v = centre[order[i] * 3 + k]; if (v < c[k]) c[k] = v; if (v > c[3 + k]) c[3 + k] = v; } }
  nodes.set(b, at * 8); nodes[at * 8 + 6] = first; nodes[at * 8 + 7] = n;
  if (n <= 4) continue;
  let best = n * area(b), axis = -1, where = 0;
  for (let k = 0; k < 3; k += 1) {
    const size = c[3 + k] - c[k];
    if (size < 1e-7) continue;
    const bins = Array.from({ length: 16 }, () => ({ n: 0, b: empty() }));
    for (let i = first; i < first + n; i += 1) { const one = bins[Math.min(15, Math.floor(((centre[order[i] * 3 + k] - c[k]) / size) * 16))]; one.n += 1; grow(one.b, order[i]); }
    const merge = (a, d) => [Math.min(a[0], d[0]), Math.min(a[1], d[1]), Math.min(a[2], d[2]), Math.max(a[3], d[3]), Math.max(a[4], d[4]), Math.max(a[5], d[5])];
    const right = []; let rb = empty(), rn = 0;
    for (let i = 15; i > 0; i -= 1) { rb = merge(rb, bins[i].b); rn += bins[i].n; right[i] = rn * area(rb); }
    let lb = empty(), ln = 0;
    for (let i = 0; i < 15; i += 1) { lb = merge(lb, bins[i].b); ln += bins[i].n; const cost = ln * area(lb) + right[i + 1] + 0.5 * area(b); if (ln && ln < n && cost < best) { best = cost; axis = k; where = c[k] + (size * (i + 1)) / 16; } }
  }
  if (axis < 0) { if (n <= 16) continue; axis = [0, 1, 2].sort((p, q) => (c[3 + q] - c[q]) - (c[3 + p] - c[p]))[0]; where = (c[axis] + c[3 + axis]) / 2; }
  let i = first, j = first + n - 1;
  while (i <= j) { if (centre[order[i] * 3 + axis] < where) i += 1; else { const t = order[i]; order[i] = order[j]; order[j] = t; j -= 1; } }
  if (i === first || i === first + n) { if (n <= 64) continue; i = first + (n >> 1); }
  const left = used, right = used + 1; used += 2;
  nodes[at * 8 + 6] = left; nodes[at * 8 + 7] = -right;
  jobs.push([left, first, i - first], [right, i, first + n - i]);
}
console.log(`${count} triangles, ${used} boxes`);

// Every place to light: texels, the sun's finer ones, then corners.
const list = [];
const index = { planes: {}, corners: [] };
const texels = (plane, [w, h], kind) => {
  const { o, u, v, n } = plane;
  const from = list.length / 7;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const a = ((x + 0.5) / w) * plane.w, b = ((y + 0.5) / h) * plane.h;
    list.push(o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b, ...n, kind);
  }
  return from;
};
const maps = Object.entries(got.planes).map(([name, plane]) => ({ name, plane, at: texels(plane, plane.texels, 0), sun: texels(plane, plane.sun, 3) }));
const whole = (s) => { const b = Buffer.from(s, 'base64'); return new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const corners = got.corners.map((c) => {
  const from = list.length / 7, f = floats(c.list);
  for (let i = 0; i < f.length; i += 6) list.push(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4], f[i + 5], c.through ? 2 : 1);
  return { from, count: f.length / 6, places: f, index: whole(c.index), through: c.through };
});
const points = shared(Float32Array, list.length); points.set(list);
const total = points.length / 7;
const light = shared(Float32Array, total * 3), next = shared(Int32Array, 1);
console.log(`${total} places, ${samples} paths each, ${threads} threads`);

const began = Date.now();
let done = 0, said = 0;
await Promise.all(Array.from({ length: threads }, () => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./bake-worker.js', import.meta.url), { workerData: { tris, colours, nodes, order, points, light, next, chunk: 256, samples, bounces: 6, WINDOW: got.WINDOW, SUN: got.SUN, SUN_COLOUR: got.SUN_COLOUR, SKY: got.SKY, COVE: got.COVE, LAMP: got.LAMP, GLOBE: got.GLOBE, FILL: got.FILL } });
  worker.on('error', reject);
  worker.on('message', (n) => {
    if (n === 'done') { resolve(); return; }
    done += n;
    const part = Math.floor((done / total) * 10);
    if (part > said) { said = part; console.log(`  ${part * 10}% at ${((Date.now() - began) / 1000).toFixed(0)} s`); }
  });
})));

/** A light map smoothed a little where neighbours agree: the grain of the paths goes, the shadows' edges stay. */
function smooth(from, w, h) {
  let a = light.slice(from * 3, (from + w * h) * 3);
  // Specks first: no texel brighter than the second brightest beside it, nor darker than the second darkest.
  const still = a.slice();
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) for (let q = 0; q < 3; q += 1) {
    let one = 0, two = 0, low = Infinity, next = Infinity;
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const xx = x + dx, yy = y + dy;
      if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const v = still[(yy * w + xx) * 3 + q];
      if (v > one) { two = one; one = v; } else if (v > two) two = v;
      if (v < low) { next = low; low = v; } else if (v < next) next = v;
    }
    a[(y * w + x) * 3 + q] = Math.max(Math.min(still[(y * w + x) * 3 + q], two), next);
  }
  for (const step of [1, 2, 1]) {
    const b = new Float32Array(a.length);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 3, here = a[i] + a[i + 1] + a[i + 2];
      let sum = 0; const c = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
        const xx = x + dx * step, yy = y + dy * step;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = (yy * w + xx) * 3, there = a[j] + a[j + 1] + a[j + 2];
        const apart = Math.abs(there - here) / (0.16 * (there + here) + 1e-4);
        const k = Math.exp(-apart * apart) * (dx && dy ? 0.5 : dx || dy ? 0.75 : 1);
        sum += k; for (let q = 0; q < 3; q += 1) c[q] += k * a[j + q];
      }
      for (let q = 0; q < 3; q += 1) b[i + q] = c[q] / sum;
    }
    a = b;
  }
  return a;
}

const out = [];
let at = 0;
for (const { name, plane, at: from, sun } of maps) {
  const [w, h] = plane.texels, [sw, sh] = plane.sun;
  const soft = smooth(from, w, h);
  const both = new Float32Array(sw * sh * 3);
  for (let y = 0; y < sh; y += 1) for (let x = 0; x < sw; x += 1) {
    const u = Math.min(w - 1, Math.max(0, ((x + 0.5) / sw) * w - 0.5)), v = Math.min(h - 1, Math.max(0, ((y + 0.5) / sh) * h - 0.5));
    const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fu = u - x0, fv = v - y0;
    for (let q = 0; q < 3; q += 1) {
      const g = (xx, yy) => soft[(yy * w + xx) * 3 + q];
      both[(y * sw + x) * 3 + q] = (g(x0, y0) * (1 - fu) + g(x1, y0) * fu) * (1 - fv) + (g(x0, y1) * (1 - fu) + g(x1, y1) * fu) * fv + light[(sun + y * sw + x) * 3 + q];
    }
  }
  index.planes[name] = { at, w: sw, h: sh }; out.push(both); at += both.length;
}
/** The light at corners, evened out with the corners beside them that look the same way. Cloth and leaves more: light lies in them too. */
function even({ from, count: n, places, index: sides, through }) {
  // Corners at one place that look one way (a seam in the texture) are one.
  const same = new Map(), one = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    const k = `${places[i * 6].toFixed(4)} ${places[i * 6 + 1].toFixed(4)} ${places[i * 6 + 2].toFixed(4)} ${Math.round(places[i * 6 + 3] * 8)} ${Math.round(places[i * 6 + 4] * 8)} ${Math.round(places[i * 6 + 5] * 8)}`;
    if (!same.has(k)) same.set(k, same.size);
    one[i] = same.get(k);
  }
  const m = same.size, a = new Float32Array(m * 3), many = new Float32Array(m), look = new Float32Array(m * 3);
  for (let i = 0; i < n; i += 1) { const j = one[i]; many[j] += 1; for (let q = 0; q < 3; q += 1) { a[j * 3 + q] += light[(from + i) * 3 + q]; look[j * 3 + q] = places[i * 6 + 3 + q]; } }
  for (let j = 0; j < m; j += 1) for (let q = 0; q < 3; q += 1) a[j * 3 + q] /= many[j];
  let now = a;
  for (let pass = 0; pass < (through ? 10 : 4); pass += 1) {
    const sum = new Float32Array(m * 3), weight = new Float32Array(m).fill(1);
    sum.set(now);
    const give = (i, j) => {
      const facing = look[i * 3] * look[j * 3] + look[i * 3 + 1] * look[j * 3 + 1] + look[i * 3 + 2] * look[j * 3 + 2];
      if (facing < 0.5 && !through) return;
      const p = now[i * 3] + now[i * 3 + 1], q = now[j * 3] + now[j * 3 + 1], apart = Math.abs(p - q) / (0.3 * (p + q) + 1e-4);
      const k = (through ? 0.5 : 0.5 * facing) * (through ? 1 : Math.exp(-apart * apart));
      weight[i] += k; for (let c = 0; c < 3; c += 1) sum[i * 3 + c] += k * now[j * 3 + c];
    };
    for (let t = 0; t < sides.length; t += 3) { const [x, y, z] = [one[sides[t]], one[sides[t + 1]], one[sides[t + 2]]]; if (x !== y) { give(x, y); give(y, x); } if (y !== z) { give(y, z); give(z, y); } if (z !== x) { give(z, x); give(x, z); } }
    for (let j = 0; j < m; j += 1) for (let q = 0; q < 3; q += 1) sum[j * 3 + q] /= weight[j];
    now = sum;
  }
  const back = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) for (let q = 0; q < 3; q += 1) back[i * 3 + q] = now[one[i] * 3 + q];
  return back;
}
for (const corner of corners) { index.corners.push({ at, count: corner.count }); out.push(even(corner)); at += corner.count * 3; }
const folder = path.join(ROOM, 'bake');
fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(path.join(folder, 'light.bin'), Buffer.concat(out.map((f) => Buffer.from(f.buffer, f.byteOffset, f.byteLength))));
fs.writeFileSync(path.join(folder, 'index.json'), JSON.stringify({ samples, ...index }));
console.log(`baked in ${((Date.now() - began) / 1000).toFixed(0)} s: ${(at * 4 / 1e6).toFixed(1)} MB`);
