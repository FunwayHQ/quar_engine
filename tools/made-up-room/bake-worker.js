/**
 * The light in the room, worked out on the processor: paths traced
 * through its triangles, from every light map's texel and every corner. A
 * thread takes a chunk of places at a time until none is left (bake.mjs).
 */
import { parentPort, workerData } from 'node:worker_threads';

const { tris, colours, nodes, order, points, light, next, chunk, samples, bounces, WINDOW, SUN, SUN_COLOUR, SKY, COVE, LAMP, GLOBE, FILL } = workerData;
const total = points.length / 7;

let seed = 1;
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const stack = new Int32Array(96);
let hitT = 0, hitTri = -1;

/** The nearest triangle along a ray, or with `any` whether one is there at all. Nodes: min xyz, max xyz, first (or left child), count. */
function trace(ox, oy, oz, dx, dy, dz, far, any) {
  hitT = far; hitTri = -1;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  let top = 0;
  stack[top++] = 0;
  while (top) {
    const n = stack[--top] * 8;
    let a = (nodes[n] - ox) * ix, b = (nodes[n + 3] - ox) * ix;
    let lo = a < b ? a : b, hi = a < b ? b : a;
    a = (nodes[n + 1] - oy) * iy; b = (nodes[n + 4] - oy) * iy;
    if (a > b) { const c = a; a = b; b = c; }
    if (a > lo) lo = a; if (b < hi) hi = b;
    a = (nodes[n + 2] - oz) * iz; b = (nodes[n + 5] - oz) * iz;
    if (a > b) { const c = a; a = b; b = c; }
    if (a > lo) lo = a; if (b < hi) hi = b;
    if (hi < 0 || lo > hi || lo > hitT) continue;
    const first = nodes[n + 6], count = nodes[n + 7];
    if (count > 0) {
      for (let i = first; i < first + count; i += 1) {
        const t = order[i] * 9;
        // Möller and Trumbore's.
        const e1x = tris[t + 3], e1y = tris[t + 4], e1z = tris[t + 5], e2x = tris[t + 6], e2y = tris[t + 7], e2z = tris[t + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const sx = ox - tris[t], sy = oy - tris[t + 1], sz = oz - tris[t + 2];
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (d > 1e-4 && d < hitT) { hitT = d; hitTri = order[i]; if (any) return true; }
      }
    } else {
      // The nearer child last, to be looked at first.
      const left = first, right = -count;
      const nl = left * 8, nr = right * 8;
      const dl = (nodes[nl] + nodes[nl + 3]) * dx + (nodes[nl + 1] + nodes[nl + 4]) * dy + (nodes[nl + 2] + nodes[nl + 5]) * dz;
      const dr = (nodes[nr] + nodes[nr + 3]) * dx + (nodes[nr + 1] + nodes[nr + 4]) * dy + (nodes[nr + 2] + nodes[nr + 5]) * dz;
      if (dl < dr) { stack[top++] = right; stack[top++] = left; } else { stack[top++] = left; stack[top++] = right; }
    }
  }
  return hitTri >= 0;
}

const sky = [0, 0, 0];
function skyAt(dy) {
  if (dy >= 0) { const k = Math.sqrt(dy); for (let i = 0; i < 3; i += 1) sky[i] = SKY.horizon[i] + (SKY.zenith[i] - SKY.horizon[i]) * k; } else for (let i = 0; i < 3; i += 1) sky[i] = SKY.ground[i];
}

/** A direction round n, by the cosine. */
const way = [0, 0, 0];
function cosine(nx, ny, nz) {
  const r = random(), a = 2 * Math.PI * random();
  const s = Math.sqrt(r), x = s * Math.cos(a), y = s * Math.sin(a), z = Math.sqrt(1 - r);
  const sign = nz >= 0 ? 1 : -1, k = -1 / (sign + nz), m = nx * ny * k;
  way[0] = x * (1 + sign * nx * nx * k) + y * m + z * nx;
  way[1] = x * sign * m + y * (sign + ny * ny * k) + z * ny;
  way[2] = -x * sign * nx - y * ny + z * nz;
}

const sum = [0, 0, 0];
/** The most one bounced ray may bring: what is left out is little, what is spared are bright specks. */
const MOST = 9;
const EPS = 1.5e-3;

/** What the sun gives a place, by one ray at some point of its disc (made four times as wide: softer edges). */
function sun(x, y, z, nx, ny, nz, w0, w1, w2) {
  const spread = 0.012;
  let dx = SUN[0] + (random() - 0.5) * 2 * spread, dy = SUN[1] + (random() - 0.5) * 2 * spread, dz = SUN[2] + (random() - 0.5) * 2 * spread;
  const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  const c = nx * dx + ny * dy + nz * dz;
  if (c <= 0) return;
  // Only what looks out of the window along the sun's way can see it.
  if (x > -3) {
    const t = (-3 - x) / dx, wy = y + dy * t, wz = z + dz * t;
    if (t < 0 || wy < WINDOW.y0 - 0.1 || wy > WINDOW.y1 + 0.1 || wz < WINDOW.z0 - 0.1 || wz > WINDOW.z1 + 0.1) return;
  }
  if (trace(x, y, z, dx, dy, dz, 50, true)) return;
  sum[0] += w0 * SUN_COLOUR[0] * c; sum[1] += w1 * SUN_COLOUR[1] * c; sum[2] += w2 * SUN_COLOUR[2] * c;
}

/** The window's light: the sky, or the sunlit terrace, through one place of it. */
function portal(x, y, z, nx, ny, nz, w0, w1, w2) {
  const py = WINDOW.y0 + (WINDOW.y1 - WINDOW.y0) * random(), pz = WINDOW.z0 + (WINDOW.z1 - WINDOW.z0) * random();
  let dx = -3.0 - x, dy = py - y, dz = pz - z;
  const r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2);
  dx /= r; dy /= r; dz /= r;
  const c = nx * dx + ny * dy + nz * dz;
  if (c <= 0 || dx >= 0) return;
  const g = (c * -dx * (WINDOW.y1 - WINDOW.y0) * (WINDOW.z1 - WINDOW.z0)) / Math.max(r2, 0.03);
  if (trace(x, y, z, dx, dy, dz, 50, false)) {
    if (x + dx * hitT > -3.0 + 1e-3) return;
    // Outside: the terrace in the sun; the frame, darker.
    const k = (colours[hitTri * 3] * 0.318) * (SUN_COLOUR[0] * SUN[1] + 20) * (y + dy * hitT < -1.45 ? 0.55 : 0.18), k1 = colours[hitTri * 3 + 1] / (colours[hitTri * 3] + 1e-6), k2 = colours[hitTri * 3 + 2] / (colours[hitTri * 3] + 1e-6);
    sum[0] += w0 * g * k; sum[1] += w1 * g * k * k1 * 0.9; sum[2] += w2 * g * k * k2 * 0.8;
    return;
  }
  skyAt(dy);
  sum[0] += w0 * g * sky[0]; sum[1] += w1 * g * sky[1]; sum[2] += w2 * g * sky[2];
}

function cove(x, y, z, nx, ny, nz, w0, w1, w2) {
  // Along the strip by the angle it is seen under, so that near it is as smooth as far.
  const D = Math.hypot(COVE.y - y, COVE.z0 - z) + 0.01;
  const t0 = Math.atan((COVE.x0 - x) / D), t1 = Math.atan((COVE.x1 - x) / D);
  const px = x + D * Math.tan(t0 + (t1 - t0) * random()), pz = COVE.z0 + (COVE.z1 - COVE.z0) * random();
  let dx = px - x, dy = COVE.y - y, dz = pz - z;
  const r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2);
  dx /= r; dy /= r; dz /= r;
  const c = nx * dx + ny * dy + nz * dz;
  if (c <= 0 || dy <= 0) return;
  if (trace(x, y, z, dx, dy, dz, r - 2e-3, true)) return;
  const g = (c * dy * (((t1 - t0) * (D * D + (px - x) * (px - x))) / D) * (COVE.z1 - COVE.z0)) / Math.max(r2, 0.004);
  sum[0] += w0 * g * COVE.colour[0]; sum[1] += w1 * g * COVE.colour[1]; sum[2] += w2 * g * COVE.colour[2];
}

function lamp(...place) { globe(LAMP, ...place); globe(GLOBE, ...place); }

function globe(LAMP, x, y, z, nx, ny, nz, w0, w1, w2) {
  let a, b, c0;
  do { a = random() * 2 - 1; b = random() * 2 - 1; c0 = random() * 2 - 1; } while (a * a + b * b + c0 * c0 > 1);
  let dx = LAMP.at[0] + a * LAMP.r - x, dy = LAMP.at[1] + b * LAMP.r - y, dz = LAMP.at[2] + c0 * LAMP.r - z;
  const r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2);
  dx /= r; dy /= r; dz /= r;
  const c = nx * dx + ny * dy + nz * dz;
  if (c <= 0) return;
  if (trace(x, y, z, dx, dy, dz, r - LAMP.r * 0.5, true)) return;
  const g = (c * Math.PI * LAMP.r * LAMP.r) / Math.max(r2, LAMP.r * LAMP.r);
  sum[0] += w0 * g * LAMP.colour[0]; sum[1] += w1 * g * LAMP.colour[1]; sum[2] += w2 * g * LAMP.colour[2];
}

function fill(x, y, z, nx, ny, nz, w0, w1, w2) {
  const px = FILL.x0 + (FILL.x1 - FILL.x0) * random(), py = FILL.y0 + (FILL.y1 - FILL.y0) * random();
  let dx = px - x, dy = py - y, dz = FILL.z - z;
  const r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2);
  dx /= r; dy /= r; dz /= r;
  const c = nx * dx + ny * dy + nz * dz;
  if (c <= 0 || dz <= 0) return;
  if (trace(x, y, z, dx, dy, dz, r - 2e-3, true)) return;
  const g = (c * dz * (FILL.x1 - FILL.x0) * (FILL.y1 - FILL.y0)) / Math.max(r2, 0.05);
  sum[0] += w0 * g * FILL.colour[0]; sum[1] += w1 * g * FILL.colour[1]; sum[2] += w2 * g * FILL.colour[2];
}

/** Irradiance at a place, one path. `withSun`: the sun itself counted there too (light maps have it finer, of its own). */
function path(x, y, z, nx, ny, nz, withSun) {
  let w0 = 1, w1 = 1, w2 = 1;
  x += nx * EPS; y += ny * EPS; z += nz * EPS;
  const outdoors = x < -3.0;
  if (!outdoors) { portal(x, y, z, nx, ny, nz, 1, 1, 1); cove(x, y, z, nx, ny, nz, 1, 1, 1); lamp(x, y, z, nx, ny, nz, 1, 1, 1); fill(x, y, z, nx, ny, nz, 1, 1, 1); }
  if (withSun) sun(x, y, z, nx, ny, nz, 1, 1, 1);
  let out = outdoors;
  for (let k = 0; k < bounces; k += 1) {
    cosine(nx, ny, nz);
    const [dx, dy, dz] = way;
    if (!trace(x, y, z, dx, dy, dz, 60, false)) {
      if (out) { skyAt(dy); sum[0] += w0 * Math.PI * sky[0]; sum[1] += w1 * Math.PI * sky[1]; sum[2] += w2 * Math.PI * sky[2]; }
      return;
    }
    x += dx * hitT; y += dy * hitT; z += dz * hitT;
    const t = hitTri * 9;
    const e1x = tris[t + 3], e1y = tris[t + 4], e1z = tris[t + 5], e2x = tris[t + 6], e2y = tris[t + 7], e2z = tris[t + 8];
    nx = e1y * e2z - e1z * e2y; ny = e1z * e2x - e1x * e2z; nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (nx * dx + ny * dy + nz * dz > 0) { nx = -nx; ny = -ny; nz = -nz; }
    w0 *= colours[hitTri * 3]; w1 *= colours[hitTri * 3 + 1]; w2 *= colours[hitTri * 3 + 2];
    x += nx * EPS; y += ny * EPS; z += nz * EPS;
    const now = x < -3.0;
    // Out through the window from inside: the portal had that already.
    if (now && !out) return;
    out = now;
    const [h0, h1, h2] = sum;
    sun(x, y, z, nx, ny, nz, w0, w1, w2);
    if (!out) {
      const pick = random();
      if (pick < 0.4) portal(x, y, z, nx, ny, nz, w0 * 2.5, w1 * 2.5, w2 * 2.5);
      else if (pick < 0.6) fill(x, y, z, nx, ny, nz, w0 * 5, w1 * 5, w2 * 5);
      else if (pick < 0.8) cove(x, y, z, nx, ny, nz, w0 * 5, w1 * 5, w2 * 5);
      else lamp(x, y, z, nx, ny, nz, w0 * 5, w1 * 5, w2 * 5);
    }
    if (sum[0] - h0 > MOST) sum[0] = h0 + MOST;
    if (sum[1] - h1 > MOST) sum[1] = h1 + MOST;
    if (sum[2] - h2 > MOST) sum[2] = h2 + MOST;
    if (k > 1) {
      const live = Math.min(0.95, Math.max(w0, w1, w2) * 1.6);
      if (random() > live) return;
      w0 /= live; w1 /= live; w2 /= live;
    }
  }
}

for (;;) {
  const from = Atomics.add(next, 0, chunk);
  if (from >= total) break;
  const to = Math.min(total, from + chunk);
  for (let i = from; i < to; i += 1) {
    seed = Math.imul(i + 1, 0x9e3779b1) | 0;
    const p = i * 7, kind = points[p + 6];
    const [x, y, z, nx, ny, nz] = [points[p], points[p + 1], points[p + 2], points[p + 3], points[p + 4], points[p + 5]];
    sum[0] = sum[1] = sum[2] = 0;
    // 0: a texel, without the sun; 1: a corner; 2: a corner of cloth or a leaf, lit through; 3: a texel's sun alone.
    let n = samples;
    if (kind === 3) { n = 24; const e = 1.5e-3; for (let s = 0; s < n; s += 1) sun(x + nx * e, y + ny * e, z + nz * e, nx, ny, nz, 1, 1, 1); } else if (kind === 2) for (let s = 0; s < n; s += 1) { const k = s & 1 ? -1 : 1; path(x, y, z, nx * k, ny * k, nz * k, true); } else for (let s = 0; s < n; s += 1) path(x, y, z, nx, ny, nz, kind === 1);
    light[3 * i] = sum[0] / n; light[3 * i + 1] = sum[1] / n; light[3 * i + 2] = sum[2] / n;
  }
  parentPort.postMessage(to - from);
}
parentPort.postMessage('done');
