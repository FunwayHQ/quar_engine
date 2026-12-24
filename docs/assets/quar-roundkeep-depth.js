/**
 * Roundkeep: more points to begin from. The solver finds a place in the room for
 * every corner that several pictures share, some thousands of them, and the
 * first splats go there; a smooth door or a plain leaf has no corners, and
 * begins empty. Once the cameras are known a depth can be measured at many more
 * pixels: a small patch of one picture is looked for in its neighbours, at every
 * depth it could have within the ring, and where they agree is a point.
 *
 * Pictures here: `{ grey, colour, w, h, f, c, R, t }`, `grey` a number a pixel,
 * `colour(x, y)` its red, green and blue from 0 to 1, the camera world to camera
 * (R by rows, z ahead) with its lens in the picture's own pixels. No Three.js.
 */

/** Patches of so many pixels a side; each is looked for in so many neighbours, and the best of them have to agree. */
const SIDE = 7;
const N = SIDE * SIDE;
const HALF = (SIDE - 1) / 2;
/** Every second of a patch's pixels, as a draughtsboard has them: enough to say about where. */
const SOME = Array.from({ length: N }, (_, k) => k).filter((k) => k % 2 === 0);
const ALL = Array.from({ length: N }, (_, k) => k);
const NEIGHBOURS = 3;
const AGREE = 2;
/** Neighbours look from so many degrees beside. */
const [NEAREST, BEST, FURTHEST] = [5, 13, 26];
/** Depths are tried so many pixels apart in the neighbour that sees them move most, and no more of them than that; about the best few again, a third as far apart. */
const APART = 1.6;
const MOST_DEPTHS = 48;
const PEAKS = 2;
/** How alike the patches have to be (-1 to 1), how much more so than at any other depth, and how much there has to be on one (grey levels, squared). */
const ALIKE = 0.82;
const BETTER = 0.05;
const PLAIN = 6;

const DEG = 180 / Math.PI;

const times = (A, B) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]));
const transposed = (R) => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
const turnedBy = (R, v) => [0, 1, 2].map((r) => R[r * 3] * v[0] + R[r * 3 + 1] * v[1] + R[r * 3 + 2] * v[2]);
const eyeOf = ({ R, t }) => turnedBy(transposed(R), t).map((v) => -v);

/** How a pixel of `one` goes over into `other`: as `A * (u, v, 1) + b / depth`, then divided by its third. */
function across(one, other) {
  const R = times(other.R, transposed(one.R));
  const t = turnedBy(R, one.t).map((v, i) => other.t[i] - v);
  const lens = [other.f[0], 0, other.c[0], 0, other.f[1], other.c[1], 0, 0, 1];
  const back = [1 / one.f[0], 0, -one.c[0] / one.f[0], 0, 1 / one.f[1], -one.c[1] / one.f[1], 0, 0, 1];
  return { other, A: times(times(lens, R), back), b: turnedBy(lens, t) };
}

/** From where to where a line of sight is within the ring's column: how far along it, or null. */
function within([x, y, z], [dx, dy, dz], { at, round, from, to }) {
  let low = 1e-3;
  let high = Infinity;
  const cut = (a, b) => {
    low = Math.max(low, Math.min(a, b));
    high = Math.min(high, Math.max(a, b));
  };
  if (Math.abs(dy) > 1e-6) cut((from - y) / dy, (to - y) / dy);
  else if (y < from || y > to) return null;
  const [px, pz] = [x - at[0], z - at[1]];
  const a = dx * dx + dz * dz;
  const b = px * dx + pz * dz;
  const c = px * px + pz * pz - round * round;
  const d = b * b - a * c;
  if (a < 1e-9 || d <= 0) return c < 0 && high > low ? [low, high] : null;
  cut((-b - Math.sqrt(d)) / a, (-b + Math.sqrt(d)) / a);
  return high > low ? [low, high] : null;
}

/** The pictures that see the same from a little to the side. */
function neighboursOf(one, pictures, middle) {
  const way = (picture) => {
    const v = eyeOf(picture).map((e, i) => e - middle[i]);
    const long = Math.hypot(...v);
    return v.map((e) => e / long);
  };
  const mine = way(one);
  return pictures
    .filter((other) => other !== one)
    .map((other) => ({ other, apart: Math.acos(Math.min(1, way(other).reduce((sum, v, i) => sum + v * mine[i], 0))) * DEG }))
    .filter(({ apart }) => apart > NEAREST && apart < FURTHEST)
    .sort((a, b) => Math.abs(a.apart - BEST) - Math.abs(b.apart - BEST))
    .slice(0, NEIGHBOURS)
    .map(({ other }) => across(one, other));
}

/** The patch that is looked for, and its lines of sight as each neighbour has them. */
const mine = new Float32Array(N);
const raysOf = Array.from({ length: NEIGHBOURS }, () => new Float32Array(3 * N));
const FINE = 1 / 3;

/** How alike the patch in `mine` is, by the pixels of `which`, to what `other` has where it would be at that depth; NaN where it is not in it. */
function alikeAt({ other: { grey, w, h }, b }, rays, inverse, which) {
  let all = 0;
  let own = 0;
  let sum = 0;
  let squares = 0;
  let both = 0;
  for (const k of which) {
    const z = rays[3 * k + 2] + b[2] * inverse;
    if (z < 1e-6) return NaN;
    const u = (rays[3 * k] + b[0] * inverse) / z;
    const v = (rays[3 * k + 1] + b[1] * inverse) / z;
    if (!(u >= 0 && v >= 0 && u < w - 1 && v < h - 1)) return NaN;
    const x = u | 0;
    const y = v | 0;
    const s = u - x;
    const r = v - y;
    const i = y * w + x;
    const theirs = (grey[i] * (1 - s) + grey[i + 1] * s) * (1 - r) + (grey[i + w] * (1 - s) + grey[i + w + 1] * s) * r;
    const his = mine[k];
    all += theirs;
    squares += theirs * theirs;
    sum += his;
    own += his * his;
    both += his * theirs;
  }
  const n = which.length;
  const a = squares - (all * all) / n;
  const c = own - (sum * sum) / n;
  return a > n && c > n ? (both - (sum * all) / n) / Math.sqrt(a * c) : 0;
}

/** The depth of the pixel (x, y) of `one`, where its neighbours agree on one: `{ depth, alike }`, or null. */
function depthAt(one, neighbours, x, y, trim, eye, back) {
  const ray = [(x - one.c[0]) / one.f[0], (y - one.c[1]) / one.f[1], 1];
  const range = within(eye, turnedBy(back, ray), trim);
  if (!range) return null;
  const { grey, w } = one;
  let sum = 0;
  for (let j = 0, k = 0; j < SIDE; j += 1) for (let i = 0; i < SIDE; i += 1, k += 1) sum += mine[k] = grey[(y + j - HALF) * w + x + i - HALF];
  let own = 0;
  for (let k = 0; k < N; k += 1) {
    mine[k] -= sum / N;
    own += mine[k] * mine[k];
  }
  if (own < N * PLAIN) return null;
  // (The ray's third part is 1: how far along it is the depth. By its inverse a step is about as many pixels everywhere.)
  const [near, far] = [1 / range[0], 1 / range[1]];
  let moves = 0;
  neighbours.forEach(({ A, b }, at) => {
    const rays = raysOf[at];
    for (let j = 0, k = 0; j < SIDE; j += 1) {
      for (let i = 0; i < SIDE; i += 1, k += 1) {
        const [u, v] = [x + i - HALF, y + j - HALF];
        for (let r = 0; r < 3; r += 1) rays[3 * k + r] = A[r * 3] * u + A[r * 3 + 1] * v + A[r * 3 + 2];
      }
    }
    const m = 3 * ((N - 1) / 2);
    const [p, q] = [near, far].map((inverse) => [0, 1].map((r) => (rays[m + r] + b[r] * inverse) / (rays[m + 2] + b[2] * inverse)));
    moves = Math.max(moves, Math.hypot(p[0] - q[0], p[1] - q[1]));
  });
  const count = Math.min(MOST_DEPTHS, Math.max(6, Math.ceil(moves / APART) + 1));
  const each = (near - far) / (count - 1);
  /** The mean of the neighbours that say most: another may see something before it. */
  const scoreAt = (m, which) => {
    let [first, second] = [-1, -1];
    neighbours.forEach((neighbour, at) => {
      const alike = alikeAt(neighbour, raysOf[at], far + each * m, which);
      if (alike > first) [first, second] = [alike, first];
      else if (alike > second) second = alike;
    });
    return (first + second) / 2;
  };
  const rough = new Float32Array(count);
  for (let m = 0; m < count; m += 1) rough[m] = scoreAt(m, SOME);
  const peaks = [];
  for (let m = 0; m < count; m += 1) if (rough[m] > 0.5 && !(rough[m - 1] > rough[m]) && !(rough[m + 1] >= rough[m])) peaks.push(m);
  peaks.sort((a, b) => rough[b] - rough[a]);
  // Climbed in finer steps, with all of the patch.
  const tops = peaks.slice(0, PEAKS).map((peak) => {
    let at = peak;
    let score = scoreAt(at, ALL);
    let beside = [];
    for (let k = 0; k < 4; k += 1) {
      beside = [scoreAt(at - FINE, ALL), scoreAt(at + FINE, ALL)];
      const way = beside[1] > beside[0] ? 1 : 0;
      if (beside[way] <= score) break;
      at += way ? FINE : -FINE;
      score = beside[way];
    }
    return { at, score, beside };
  }).sort((a, b) => b.score - a.score);
  const [top, next] = tops;
  if (!top || top.score < ALIKE || top.at <= 0 || top.at >= count - 1) return null;
  if (next && next.score > top.score - BETTER && Math.abs(next.at - top.at) > 1) return null;
  if (peaks.length > PEAKS && rough[peaks[PEAKS]] > top.score - BETTER) return null;
  // Between two tried depths, where the three about the best say.
  const [a, c] = top.beside;
  const bent = a + c - 2 * top.score;
  const aside = bent < -1e-6 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / bent)) : 0;
  return { depth: 1 / (far + each * (top.at + aside * FINE)), alike: top.score };
}

/** Pictures this long on their longer side say it as well as larger ones, and four times as fast. */
const LONG = 320;

/**
 * A picture as it is wanted here, made smaller: `rgb` three numbers a pixel
 * from 0 to 1 (below nought where there is none), `cam` its camera, `{ R, t, f,
 * fy, cx, cy }`, with the lens in pixels of a picture `wide` across.
 */
export function smallPicture({ rgb, w: wide, h: high }, cam, across = wide) {
  const by = Math.max(1, Math.round(Math.max(wide, high) / LONG));
  const [w, h] = [Math.floor(wide / by), Math.floor(high / by)];
  const small = new Float32Array(3 * w * h);
  const grey = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = y * w + x;
      for (let j = 0; j < by; j += 1) {
        for (let i = 0; i < by; i += 1) {
          const from = 3 * ((y * by + j) * wide + x * by + i);
          for (let c = 0; c < 3; c += 1) small[3 * o + c] += Math.max(0, rgb[from + c]) / by / by;
        }
      }
      grey[o] = 255 * (0.3 * small[3 * o] + 0.59 * small[3 * o + 1] + 0.11 * small[3 * o + 2]);
    }
  }
  const k = wide / across / by;
  // (A pixel's middle is half a pixel in.)
  const middle = (v, whole) => (v == null ? whole / 2 : v * k) - 0.5;
  return {
    grey, w, h, R: cam.R, t: cam.t, f: [cam.f * k, (cam.fy ?? cam.f) * k], c: [middle(cam.cx, w), middle(cam.cy, h)],
    colour: (x, y) => [0, 1, 2].map((c) => small[3 * (y * w + x) + c]),
  };
}

/**
 * Points on what stands within the ring (`trim`: its column), from pictures with
 * known cameras: `{ X, rgb }`, no two in the same cube of `cell`, each borne out
 * by another picture. A pixel in every `step` is tried, in `from` of the
 * pictures. After each `between(k, n)` is waited for: the page goes on meanwhile.
 */
export async function depthPoints(pictures, trim, { step = 4, most = 10_000, from = 40, cell = trim.round / 60, between = async () => {} } = {}) {
  const middle = [trim.at[0], (trim.from + trim.to) / 2, trim.at[1]];
  const every = Math.max(1, Math.ceil(pictures.length / from));
  const some = pictures.filter((_, i) => i % every === 0);
  const found = [];
  for (const [number, one] of some.entries()) {
    const neighbours = neighboursOf(one, pictures, middle);
    if (neighbours.length >= AGREE) {
      const eye = eyeOf(one);
      const back = transposed(one.R);
      // Another corner of the raster each time: two pictures from about the same place try other pixels.
      for (let y = HALF + 1 + (number % step); y < one.h - HALF - 1; y += step) {
        for (let x = HALF + 1 + ((2 * number) % step); x < one.w - HALF - 1; x += step) {
          const there = depthAt(one, neighbours, x, y, trim, eye, back);
          if (!there) continue;
          const ahead = turnedBy(back, [(x - one.c[0]) / one.f[0], (y - one.c[1]) / one.f[1], 1]);
          found.push({ X: eye.map((v, i) => v + ahead[i] * there.depth), rgb: one.colour(x, y), alike: there.alike, number });
        }
      }
    }
    await between(number + 1, some.length);
  }
  return thinned(found, cell, most);
}

/** Those points as splats to begin with, one each, as the trainer lays them out: round, a cube's size, half seen through. */
export function splatsOf(points, cell) {
  const SPLAT = 16;
  const data = new Float32Array(points.length * SPLAT);
  const unsqueezed = (v) => Math.log(v / (1 - v));
  points.forEach(({ X, rgb }, i) => {
    data.set(X, i * SPLAT);
    data.fill(Math.log(0.6 * cell), i * SPLAT + 3, i * SPLAT + 6);
    data[i * SPLAT + 6] = 1;
    data.set(rgb.map((v) => unsqueezed(Math.min(0.98, Math.max(0.02, v)))), i * SPLAT + 10);
    data[i * SPLAT + 13] = unsqueezed(0.35);
  });
  return { data, n: points.length };
}

/** The best of each small cube, where another picture has a point in it or beside it. */
function thinned(found, cell, most) {
  const cubes = new Map();
  const keyOf = (at) => at.join(' ');
  const cubeOf = ({ X }) => X.map((v) => Math.floor(v / cell));
  for (const point of found) {
    const key = keyOf(cubeOf(point));
    const cube = cubes.get(key) ?? { best: point, seen: new Set() };
    if (point.alike > cube.best.alike) cube.best = point;
    cube.seen.add(point.number);
    cubes.set(key, cube);
  }
  const kept = [];
  for (const { best } of cubes.values()) {
    const [x, y, z] = cubeOf(best);
    let borneOut = false;
    for (let i = 0; i < 27 && !borneOut; i += 1) {
      const beside = cubes.get(keyOf([x + (i % 3) - 1, y + (Math.floor(i / 3) % 3) - 1, z + Math.floor(i / 9) - 1]));
      if (beside) for (const number of beside.seen) borneOut ||= number !== best.number;
    }
    if (borneOut) kept.push(best);
  }
  kept.sort((a, b) => b.alike - a.alike);
  return kept.slice(0, most).map(({ X, rgb }) => ({ X, rgb }));
}
