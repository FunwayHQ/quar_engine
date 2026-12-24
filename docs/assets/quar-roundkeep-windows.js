/**
 * Roundkeep: the pictures once more for the sharpening. From each only the
 * window that shows the thing, at the size it was taken in. The first training
 * sees whole pictures shrunk to 640 pixels, where one was 0.6 mm wide on a
 * figure of 10 cm, and so was all its detail.
 *
 * Cameras are world to camera, `{ R, t, f, ... }`, R by rows; splats sixteen
 * numbers each: place, size (three, as logarithms), turn, ..., and at 13 how
 * opaque, before it is squeezed between 0 and 1.
 */

/** Numbers a splat takes. */
export const SPLAT = 16;
/** Where a splat's opacity is among them. */
export const OPACITY = 13;

/** A place in the room as a camera has it: right, down, ahead. */
const inCamera = (R, t, [x, y, z]) => [0, 3, 6].map((r, i) => R[r] * x + R[r + 1] * y + R[r + 2] * z + t[i]);

/** The middles of the splats that make up the thing: those `inside` that are not faint, some 4,000 of them. */
export function middlesOf({ data, n }, inside) {
  const all = [];
  for (let i = 0; i < n; i += 1) {
    const b = i * SPLAT;
    if (data[b + OPACITY] > -2.2 && inside(data[b], data[b + 1], data[b + 2])) all.push([data[b], data[b + 1], data[b + 2]]);
  }
  const every = Math.ceil(all.length / 4000);
  return all.filter((_, i) => i % every === 0);
}

/**
 * The box round those middles as a camera sees them, `[left, top, right,
 * bottom]` in pixels from where the lens looks, with a little room; one in a
 * hundred may lie outside on each side. And what share of them the picture of
 * `W` by `H` shows. Null where they are behind it.
 */
function boxOf({ R, t }, f, fy, points, [px, py, W, H]) {
  const us = [];
  const vs = [];
  let shown = 0;
  for (const point of points) {
    const [x, y, z] = inCamera(R, t, point);
    if (z < 0.02) continue;
    const u = (f * x) / z;
    const v = (fy * y) / z;
    us.push(u);
    vs.push(v);
    if (u > -px && v > -py && u < W - px && v < H - py) shown += 1;
  }
  if (!us.length || us.length < 0.5 * points.length) return null;
  const ends = (all) => {
    all.sort((a, b) => a - b);
    return [all[Math.floor(all.length * 0.01)], all[Math.min(all.length - 1, Math.ceil(all.length * 0.99))]];
  };
  const [left, right] = ends(us);
  const [top, bottom] = ends(vs);
  const room = 4 + 0.08 * Math.max(right - left, bottom - top);
  return { box: [left - room, top - room, right + room, bottom + room], share: shown / points.length };
}

/** Between the pixels, by four each way (Catmull-Rom): by two, every picture came out softer. */
const cubic = (p) => [
  ((-0.5 * p + 1) * p - 0.5) * p,
  (1.5 * p - 2.5) * p * p + 1,
  ((-1.5 * p + 2) * p + 0.5) * p,
  (0.5 * p - 0.5) * p * p,
];

/** What each picture shows of the thing, and through which lens. */
function plansFor({ recon, frames, points, W, H }) {
  const plans = [];
  for (const cam of recon.cams) {
    // The solver's cameras have one lens and look through the middle; given
    // ones may say otherwise, up and down as well.
    const whole = W / frames[cam.imgIdx].fw;
    const f = cam.f * whole;
    const fy = (cam.fy ?? cam.f) * whole;
    const px = cam.cx == null ? W / 2 : cam.cx * whole;
    const py = cam.cy == null ? H / 2 : cam.cy * whole;
    const seen = boxOf(cam, f, fy, points, [px, py, W, H]);
    // A picture that shows a small part of it is of use as well: often it is
    // the closest one.
    if (!seen || seen.share < 0.15) continue;
    const [left, top, right, bottom] = seen.box;
    const x0 = Math.max(left, 2 - px);
    const y0 = Math.max(top, 2 - py);
    const w = Math.min(right, W - px - 2) - x0;
    const h = Math.min(bottom, H - py - 2) - y0;
    if (w >= 24 && h >= 24) plans.push({ cam, f, fy, px, py, x0, y0, w, h });
  }
  return plans;
}

/** One window cut out of its picture, straightened where the lens bends a little: its bytes, and how sharp it is. */
function cutOut(canvas, bitmap, { f, fy, px, py, x0, y0, w, h }, { q, W, H, k1, k2 }) {
  const tw = Math.max(16, Math.floor(w * q));
  const th = Math.max(16, Math.floor(h * q));
  // Where in the picture as taken each pixel of the straight window lies.
  const bent = (x, y) => {
    const xp = ((x + 0.5) / q + x0) / f;
    const yp = ((y + 0.5) / q + y0) / fy;
    const r2 = xp * xp + yp * yp;
    const by = 1 + k1 * r2 + k2 * r2 * r2;
    return [(f * xp * by + px) * q - 0.5, (fy * yp * by + py) * q - 0.5];
  };
  let [l, u, r, d] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= 16; i += 1) {
    for (const [x, y] of [bent((tw * i) / 16, 0), bent((tw * i) / 16, th), bent(0, (th * i) / 16), bent(tw, (th * i) / 16)]) {
      l = Math.min(l, x);
      u = Math.min(u, y);
      r = Math.max(r, x);
      d = Math.max(d, y);
    }
  }
  l = Math.floor(l) - 3;
  u = Math.floor(u) - 3;
  const cw = Math.ceil(r) + 4 - l;
  const ch = Math.ceil(d) + 4 - u;
  if (canvas.width !== cw || canvas.height !== ch) Object.assign(canvas, { width: cw, height: ch });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.clearRect(0, 0, cw, ch);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, -l, -u, W * q, H * q);
  const from = context.getImageData(0, 0, cw, ch).data;
  const bytes = new Uint8ClampedArray(tw * th * 4);
  const grey = new Float32Array(tw * th);
  for (let y = 0, o = 0; y < th; y += 1) {
    for (let x = 0; x < tw; x += 1, o += 4) {
      const [bx, by] = bent(x, y);
      const sx = bx - l;
      const sy = by - u;
      const i = Math.floor(sx);
      const j = Math.floor(sy);
      if (i < 1 || j < 1 || i > cw - 3 || j > ch - 3 || bx < 1 || by < 1 || bx > W * q - 2 || by > H * q - 2) continue;
      const a = cubic(sx - i);
      const b = cubic(sy - j);
      let [red, green, blue] = [0, 0, 0];
      for (let n = 0; n < 4; n += 1) {
        for (let m = 0; m < 4; m += 1) {
          const p = ((j + n - 1) * cw + i + m - 1) * 4;
          const s = a[m] * b[n];
          red += s * from[p];
          green += s * from[p + 1];
          blue += s * from[p + 2];
        }
      }
      bytes[o] = red;
      bytes[o + 1] = green;
      bytes[o + 2] = blue;
      bytes[o + 3] = 1;
      grey[o >> 2] = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
    }
  }
  return { bytes, tw, th, sharpness: sharpness(grey, tw, th) };
}

/** As the trainer measures it: how unevenly the picture's edges are spread. */
function sharpness(grey, w, h) {
  let sum = 0;
  let square = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const v = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
      sum += v;
      square += v * v;
    }
  }
  const n = (w - 2) * (h - 2);
  return square / n - (sum / n) ** 2;
}

/**
 * `files` the pictures as taken, `recon` the solver's cameras (their lens at the
 * size of `frames`, their pictures), `points` those of the thing (`middlesOf`).
 * No window longer than `longest`, and no more than `most` pixels in all: what
 * does not fit is shrunk, all of them alike.
 *
 * Gives cameras and frames as the trainer takes them, each frame with its
 * `bytes` (red, green, blue, and 1 where there is a pixel).
 */
export async function cutWindows({ files, recon, frames, points, longest = 900, most = 28e6, told = () => {} }) {
  const first = await createImageBitmap(files[recon.cams[0].imgIdx]);
  const { width: W, height: H } = first;
  first.close();
  const plans = plansFor({ recon, frames, points, W, H });
  const all = plans.reduce((sum, { w, h }) => sum + w * h, 0);
  const q = Math.min(1, Math.sqrt(most / Math.max(1, all)), ...plans.map(({ w, h }) => longest / Math.max(w, h)));
  const canvas = document.createElement('canvas');
  const cams = [];
  const cut = [];
  for (const [k, plan] of plans.entries()) {
    const file = files[plan.cam.imgIdx];
    const bitmap = await createImageBitmap(file);
    const { bytes, tw, th, sharpness: sharp } = cutOut(canvas, bitmap, plan, { q, W, H, k1: recon.k1 ?? 0, k2: recon.k2 ?? 0 });
    bitmap.close();
    cut.push({ name: file.name, fw: tw, fh: th, tw, th, rgb: null, alpha: null, bytes, sharpness: sharp, sampleColor: () => [0.5, 0.5, 0.5] });
    cams.push({ ...plan.cam, imgIdx: k, f: plan.f * q, fy: plan.fy * q, cx: -plan.x0 * q, cy: -plan.y0 * q });
    told(k + 1, plans.length);
    await new Promise((done) => { setTimeout(done); });
  }
  canvas.width = 0;
  canvas.height = 0;
  return { cams, frames: cut, scale: q, pixels: cut.reduce((sum, { tw, th }) => sum + tw * th, 0), left: recon.cams.length - cams.length };
}

/** Only the splats that some window sees, or that lie in the thing: the rest of the room is of no use to them, and the thing has its place. */
export function seenByWindows(cams, frames, { data, n, sh, shK, dc }, inside) {
  const seen = (point, size) => cams.some((cam) => {
    const [x, y, z] = inCamera(cam.R, cam.t, point);
    if (z < 0.02) return false;
    const reach = (Math.max(cam.f, cam.fy) * size) / z;
    const { tw, th } = frames[cam.imgIdx];
    const u = (cam.f * x) / z + cam.cx;
    const v = (cam.fy * y) / z + cam.cy;
    return u > -reach && v > -reach && u < tw + reach && v < th + reach;
  });
  const stays = [];
  for (let i = 0; i < n; i += 1) {
    const b = i * SPLAT;
    const point = [data[b], data[b + 1], data[b + 2]];
    const size = 2 * Math.exp(Math.max(data[b + 3], data[b + 4], data[b + 5]));
    if (inside(...point) || seen(point, size)) stays.push(i);
  }
  const out = new Float32Array(stays.length * SPLAT);
  const each = (shK ?? 0) * 3;
  const light = sh ? new Float32Array(stays.length * each) : null;
  stays.forEach((i, k) => {
    out.set(data.subarray(i * SPLAT, (i + 1) * SPLAT), k * SPLAT);
    if (light) light.set(sh.subarray(i * each, (i + 1) * each), k * each);
  });
  return { data: out, n: stays.length, sh: light, shK, dc };
}

/** A turn by the rotation vector `by`, before the turn `R`. */
function turnedOn(by, R) {
  const angle = Math.hypot(...by) || 1e-12;
  const [x, y, z] = by.map((v) => v / angle);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = 1 - c;
  const D = [
    c + x * x * d, x * y * d - z * s, x * z * d + y * s,
    y * x * d + z * s, c + y * y * d, y * z * d - x * s,
    z * x * d - y * s, z * y * d + x * s, c + z * z * d,
  ];
  return [0, 1, 2].flatMap((r) => [0, 1, 2].map((q) => D[3 * r] * R[q] + D[3 * r + 1] * R[3 + q] + D[3 * r + 2] * R[6 + q]));
}

/**
 * A camera that is a little wrong, moved until its picture fits the splats
 * (they stay as they are): turned and shifted along the trainer's own slopes,
 * `steps` times, long steps first. Gives the best place found and how well it
 * fits there, in dB.
 */
export async function linedUp(trainer, i, steps = 40) {
  let { R, t } = trainer.camMeta[i];
  R = [...R];
  t = [...t];
  const m = new Float64Array(6);
  const v = new Float64Array(6);
  let best = { R, t, psnr: -Infinity };
  for (let k = 1; k <= steps + 1; k += 1) {
    const { psnr, camGrad } = await trainer._evalPass(i, { R, t });
    if (psnr > best.psnr) best = { R, t, psnr };
    const long = 6e-4 * 0.1 ** (k / steps);
    const by = Array.from({ length: 6 }, (_, c) => {
      const g = camGrad[i * 8 + c] / 64;
      m[c] = 0.8 * m[c] + 0.2 * g;
      v[c] = 0.95 * v[c] + 0.05 * g * g;
      const unit = c < 3 ? 1 : trainer.sceneRadius;
      return (-long * unit * (m[c] / (1 - 0.8 ** k))) / (Math.sqrt(v[c] / (1 - 0.95 ** k)) + 1e-15);
    });
    R = turnedOn(by.slice(0, 3), R);
    t = t.map((a, q) => a + by[3 + q]);
  }
  return best;
}
