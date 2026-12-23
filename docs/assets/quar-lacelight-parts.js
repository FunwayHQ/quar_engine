/**
 * What the shoes have in common: the padded edge, the tongue, the laces and
 * their bow, walls and undersides of soles, QUAR's marks, the materials, and
 * a pair drawn from its pieces.
 */

import { MARK, Piece, WORD, add, clamp, cross, length, lerp, raised, smooth, sub, unit } from './quar-lacelight-shoemaker.js?v=305bae433d';
import { badge, stuff } from './quar-lacelight-stuffs.js?v=dbad6678ce';
import { pictureTexture, repainted } from './quar-shared.js?v=66e4bd7ac0';

export const rounded = (t, edge) => { const d = Math.min(t, 1 - t) / edge; return d >= 1 ? 1 : Math.sqrt(1 - (1 - clamp(d)) ** 2); };

/** The opening's edge: padded, `thick(s)` metres in half. */
export function collar(piece, shape, thick) {
  const N = shape.count;
  piece.sheet(N * 8, 14, (a, b) => {
    const s = a * N;
    const r = thick(Math.min(s, N - s));
    // Most of its thickness lies towards the foot.
    const edge = shape.upper(1, s, -0.0006 - r * 0.62);
    const up = unit(sub(shape.upper(1, s), shape.upper(0.95, s)));
    const n = unit(cross(up, unit(sub(shape.upper(1, s + 0.06), shape.upper(1, s - 0.06)))));
    const q = b * Math.PI * 2;
    return add(add(add(edge, up, -r * 0.72), n, Math.cos(q) * r), up, Math.sin(q) * r * 1.15);
  }, { pattern: (a, b) => [shape.run(a * N), b * 0.03], shade: (a, b) => 0.72 + 0.28 * clamp(Math.sin(b * Math.PI * 2) + 0.5) });
}

/** The line up the middle of the throat, from its foot to `top` (an `s`) and `more` metres beyond, bending up by `bend`. */
class Throat {
  constructor(shape, { top, more, bend }) {
    const N = shape.count;
    const mid = (s) => { const [a, b] = [shape.open(s), shape.open(N - s)]; return { at: [0, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], wide: Math.abs(a[0] - b[0]) / 2, s }; };
    const list = [];
    for (let k = 0; k <= 60; k += 1) list.push(mid(lerp(N / 2, top, k / 60)));
    const last = list.at(-1);
    let way = unit(sub(last.at, list.at(-6).at));
    let at = last.at;
    for (let k = 1; k <= 24; k += 1) {
      const a = (bend * 2 * (1 - k / 25)) / 24;
      way = [0, way[1] * Math.cos(a) - way[2] * Math.sin(a), way[2] * Math.cos(a) + way[1] * Math.sin(a)];
      at = add(at, way, more / 24);
      list.push({ at, wide: last.wide, s: null });
    }
    let far = 0;
    list.forEach((one, i) => {
      if (i) far += length(sub(one.at, list[i - 1].at));
      one.far = far;
      // (At its foot the two edges meet and the middle hardly moves: the way is taken from a little further up.)
      const j = Math.max(9, i);
      const t = unit(sub(list[Math.min(list.length - 1, j + 1)].at, list[j - 1].at));
      one.way = t;
      one.n = [0, -t[2], t[1]];
    });
    this.list = list;
    this.length = far;
    // Where the edges end and what stands up begins.
    this.edge = list[60].far;
  }

  /** The place `d` metres up it. */
  at(d) {
    const { list } = this;
    let k = 1;
    while (k < list.length - 1 && list[k].far < d) k += 1;
    const [a, b] = [list[k - 1], list[k]];
    const t = clamp((d - a.far) / (b.far - a.far || 1));
    const mix = (p, q) => p.map((v, i) => lerp(v, q[i], t));
    return { at: mix(a.at, b.at), n: unit(mix(a.n, b.n)), way: unit(mix(a.way, b.way)), wide: lerp(a.wide, b.wide, clamp(t)) };
  }
}

/** The tongue, padded where it stands up, and QUAR's badge sewn on it. */
export function tongue(p, shape, { top = 4.9, more = 0.036, bend = 1.1, wide = 0.0262, sink = 0.0052, badgeSize = 0.0215 } = {}) {
  const throat = new Throat(shape, { top, more, bend });
  const from = 0.0005;
  const at = (off) => (a, b) => {
    const x = (a - 0.5) * 2;
    const d = lerp(from, throat.length, b);
    const { at: c, n, wide: half } = throat.at(d);
    const up = smooth(throat.edge - 0.012, throat.length, d);
    const end = smooth(0.92, 1, b);
    const w = lerp(Math.min(wide, half + 0.0075), wide, up) * Math.sqrt(1 - 0.72 * end * end);
    const crown = 0.0055 * (1 - x * x) - lerp(0.0060, 0.0115, up) * x * x - sink * (1 - up) - 0.007 * (1 - smooth(from, 0.012, d));
    const puff = Math.sqrt(rounded(clamp(a), 0.24)) * rounded(clamp(b), 0.045);
    const q = add(c, n, crown + off * puff * lerp(0.6, 1.25, up));
    return [x * w, q[1], q[2]];
  };
  const open = (throat.edge - from) / (throat.length - from);
  const look = { pattern: (a, b) => [a * 0.055, b * throat.length], shade: (a, b) => (0.42 + 0.58 * smooth(open * 0.75, open + 0.05, b)) * (0.8 + 0.2 * rounded(a, 0.1)) };
  p('tongue').sheet(28, 48, at(0.0036), look);
  p('tongue').sheet(28, 48, at(-0.0036), { ...look, flip: true });
  if (badgeSize) {
    const tall = badgeSize / (throat.length - from);
    const middle = lerp(open, 1, 0.58);
    p('badge').sheet(16, 16, (a, b) => {
      const x = (a - 0.5) * badgeSize;
      const t = middle + (b - 0.5) * tall;
      const q = at(0.0036)(0.5 + x / (2 * wide), t);
      const { n } = throat.at(lerp(from, throat.length, t));
      return add(q, unit([x * 12, n[1], n[2]]), 0.0011 * Math.min(rounded(a, 0.08), rounded(b, 0.08)) + 0.0003);
    }, { pattern: (a, b) => [1 - a, b], shade: (a, b) => 0.75 + 0.25 * Math.min(rounded(a, 0.08), rounded(b, 0.08)) });
  }
  return throat;
}

/** Laces through eyelets at `rows` (metres up the throat), crossing, tied in a bow. */
export function laces(p, shape, throat, { rows, u = 0.948, width = 0.0056, thick = 0.0018, bow = 1, tipped = true } = {}) {
  const N = shape.count;
  // The `s` of the opening's edge at each row, on the inner side.
  const edge = rows.map((d) => { const { at } = throat.at(d); let [lo, hi] = [throat.list[60].s, N / 2]; for (let k = 0; k < 26; k += 1) { const m = (lo + hi) / 2; const q = shape.open(m); const v = throat.at(d); if ((q[1] - at[1]) * v.way[1] + (q[2] - at[2]) * v.way[2] > 0) lo = m; else hi = m; } return lo; });
  const place = (row, side) => (side > 0 ? edge[row] : N - edge[row]);
  const over = (d, x) => {
    const { at, n, wide } = throat.at(d);
    return { q: add([x * wide, at[1], at[2]], n, (0.0046 + 0.20 * wide) * (1 - x * x) + 0.0028), n };
  };
  const ends = (t, r) => (t < r ? Math.sin((Math.PI * t) / r) : 0);
  const lace = (from, to, high = 0) => {
    const [a, b] = [from, to].map(([row, side]) => shape.upper(u, place(row, side), 0.0026));
    const list = [];
    const ups = [];
    for (let k = 0; k <= 26; k += 1) {
      const t = k / 26;
      const x = lerp(from[1], to[1], t);
      const { q, n } = over(lerp(rows[from[0]], rows[to[0]], t), x);
      const w = smooth(0, 0.2, t) * (1 - smooth(0.8, 1, t));
      const on = [0, 1, 2].map((i) => lerp((t < 0.5 ? a : b)[i], q[i], w));
      const m = unit([x * 0.75, n[1], n[2]]);
      list.push(add(on, m, high * Math.sin(Math.PI * t) + 0.0013 * (ends(t, 0.4) + ends(1 - t, 0.4))));
      ups.push(m);
    }
    p('laces').band(list, ups, width, thick, { sides: 12, shade: (t, q) => 0.66 + 0.34 * clamp(q + 0.6) });
  };
  const top = rows.length - 1;
  lace([0, -1], [0, 1]);
  for (let r = 0; r < top; r += 1) {
    lace([r + 1, -1], [r, 1], r % 2 ? 0.0012 : 0.0001);
    lace([r + 1, 1], [r, -1], r % 2 ? 0.0001 : 0.0012);
  }
  for (let r = 0; r <= top; r += 1) for (const side of [-1, 1]) {
    const s = place(r, side);
    const c = shape.upper(u, s, 0.0013);
    const n = unit(sub(shape.upper(u, s, 0.004), c));
    const a = unit(cross(n, [0, 0, 1]));
    const b = cross(n, a);
    const ring = Array.from({ length: 17 }, (_, k) => { const q = (k / 16) * Math.PI * 2; return add(add(c, a, Math.cos(q) * 0.0028), b, Math.sin(q) * 0.0028); });
    p('eyelet').band(ring, ring.map(() => n), 0.0011, 0.0010, { sides: 6, closed: true });
  }
  if (!bow) return;
  // The bow lies on the instep: two loops and two ends, falling to the sides.
  const { q: knot, n, way } = (() => { const d = rows[top] + 0.0035; return { ...over(d, 0), way: throat.at(d).way }; })();
  const put = ([x, y, z]) => add(add([x * bow, knot[1], knot[2]], n, y + 0.0022), way, -z * bow);
  const curve = (points, tip) => {
    const count = 30;
    const at = (t) => { const f = t * (points.length - 1); const i = Math.min(points.length - 2, Math.floor(f)); const k = f - i; const g = (j) => points[clamp(j, 0, points.length - 1)]; const [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; return b.map((_, q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * k + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * k * k + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * k ** 3)); };
    const list = Array.from({ length: count + 1 }, (_, k) => put(at(k / count)));
    const ups = list.map((q) => unit([q[0] * 24, n[1], n[2]]));
    p('laces').band(list, ups, width * 0.93, thick * 0.95, { sides: 12, shade: (t, q) => 0.66 + 0.34 * clamp(q + 0.6) });
    if (tip) p('tip').band(list.slice(-5), ups.slice(-5), 0.0032, 0.0028, { sides: 9 });
  };
  for (const side of [-1, 1]) {
    curve([[0, 0, 0], [side * 0.011, 0.0042, 0.000], [side * 0.0235, 0.0020, 0.008], [side * 0.0290, -0.0040, 0.020], [side * 0.0262, -0.0040, 0.0262], [side * 0.0180, 0.0026, 0.019], [side * 0.008, 0.0022, 0.007], [0, 0.0002, 0.001]]);
    curve([[0, -0.001, 0], [side * 0.0065, 0.0024, 0.009], [side * 0.0125, 0.0020, 0.0255], [side * 0.0185, -0.0012, 0.042], [side * 0.0235, -0.0050, 0.056]], tipped);
  }
  const lump = [[-0.0045, 0, 0.001], [-0.002, 0.0016, 0.001], [0.002, 0.0016, 0.001], [0.0045, 0, 0.001]].map(put);
  p('laces').band(lump, lump.map(() => n), 0.0078, 0.0052, { sides: 12 });
}

/** A place at the sole's edge: `y` high, `out` metres away from under the upper. */
export function beside(shape, s, y, out) {
  const [x, z] = shape.sole(s);
  const n = shape.out(s);
  return [x + n[0] * out, y, z + n[2] * out];
}

/** A wall round the sole between two heights: `low(z)`, `high(z)`, standing out by `out(z, t, s)`. */
export function wall(piece, shape, { low, high, out, cells = 9, vs, shade = () => 1, tile = 0.03 }) {
  const N = shape.count;
  piece.sheet(Math.round(N * cells), vs.length - 1, (a, t) => {
    const s = a * N;
    const z = shape.sole(s)[1];
    return beside(shape, s, lerp(low(z), high(z), t), out(z, t, s));
  }, { flip: true, vs, pattern: (a, t) => [shape.run(a * N), t * tile], shade: (a, t) => shade(shape.sole(a * N)[1], t, a * N) });
}

/** What the ground sees: `y(x, z, b)` high, from the middle (b 0) to `rim(z)` beyond the sole's edge. */
export function under(piece, shape, { rim, y, cells = 8, rows = 24, up = false, shade = () => 1, from = 0.03, to = 0.26 }) {
  const N = shape.count;
  const at = (a, b) => {
    const [x, z] = shape.sole(a * N);
    const n = shape.out(a * N);
    return [lerp(0.001, x + n[0] * rim(z), b), lerp(clamp(z, from, to), z + n[2] * rim(z), b)];
  };
  piece.sheet(N * cells, rows, (a, b) => { const [x, z] = at(a, b); return [x, y(x, z, b), z]; }, { flip: !up, pattern: at, shade: (a, b) => shade(b) });
}

/** QUAR's mark on the upper's side at `z`, `size` metres, leaning forward by `lean`. */
export function markOn(piece, shape, { z, sides = [1, -1], size = 0.0335, lift = 0.0245, lean = 0.26, thick = 0.0017, base = 0 }) {
  const scale = size / 204;
  for (const side of sides) {
    const s0 = shape.soleAt(z, side, 9);
    const tall = shape.height(s0);
    const step = shape.run(Math.abs(s0) + 0.5) - shape.run(Math.abs(s0) - 0.5);
    raised(piece, MARK, (x, y, off) => shape.upper(clamp((y * scale + lift) / tall, 0.02, 0.99), s0 + (side * ((x + y * lean) * scale * 1.12 + 0.003)) / step, off + base), { thick, flip: side > 0, edge: 6 });
  }
}

/** QUAR's word across the heel, read from behind on either foot: two pieces, one for each. */
export function wordOn(p, shape, { u = 0.44, size = 0.0265, base = 0.0021, thick = 0.0010, step = 0.0168 } = {}) {
  const scale = size / 670;
  for (const [name, way] of [['word', -1], ['wordLeft', 1]]) {
    raised(p(name), WORD, (x, y, off) => shape.upper(clamp(u + (y * scale) / shape.height(0), 0, 1), (way * x * scale) / step, off + base), { thick, flip: way > 0, edge: 6 });
  }
}

/** One of the shoes' materials: what it is made of, more of its own, how deep its pattern is. */
export function material(THREE, name, more = {}, bump = 1) {
  const one = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.8, ...(name ? stuff(THREE, name) : {}), ...more });
  if (name) one.normalScale.set(bump, bump);
  return one;
}

/** The materials that most of them use. */
export const common = (THREE) => ({
  collar: material(THREE, 'knit', { roughness: 0.95, sheen: 0.4, sheenRoughness: 0.5 }, 0.5),
  tongue: material(THREE, 'knit', { roughness: 0.95, sheen: 0.35, sheenRoughness: 0.5 }, 0.8),
  lining: material(THREE, 'knit', { roughness: 1 }, 0.5),
  insole: material(THREE, 'canvas', { roughness: 1 }, 0.5),
  thread: material(THREE, null, { roughness: 0.7 }),
  laces: material(THREE, 'lace', { roughness: 0.85, sheen: 0.25 }, 0.8),
  tip: material(THREE, null, { roughness: 0.25, clearcoat: 0.8 }),
  eyelet: material(THREE, null, { roughness: 0.25, metalness: 0.75 }),
  badge: material(THREE, null, { roughness: 0.6, map: badge(THREE), color: '#ece6f7' }),
});

const cut = new Map();

/**
 * A shoe as Three.js draws it, for one foot. A model is `{ id, ways, shape,
 * pieces(shape), materials(THREE), dress(THREE, materials, way), paint?, after? }`:
 * its pieces are cut once and used for both feet and every colourway.
 */
export function drawShoe(THREE, model, { side = 'right', way = model.ways[0] } = {}) {
  if (!cut.has(model.id)) {
    const piece = {};
    const shape = model.shape();
    model.pieces((name) => (piece[name] ??= new Piece()), shape);
    cut.set(model.id, { shape, piece });
  }
  const { shape, piece } = cut.get(model.id);
  const m = model.materials(THREE);
  let wear = (next) => model.dress(THREE, m, next);
  if (model.paint) {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 512;
    model.paint(canvas, way, shape);
    const picture = pictureTexture(THREE, canvas);
    Object.assign(picture, { channel: 1, anisotropy: 8, wrapS: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace });
    m[model.painted].map = picture;
    const before = wear;
    wear = (next) => { model.paint(canvas, next, shape); repainted(picture, canvas); before(next); };
  }
  const root = new THREE.Group();
  root.name = `${model.id}-${side}`;
  let points = 0;
  for (const [name, one] of Object.entries(piece)) {
    // (A word is not to be read in a mirror.)
    if (name === (side === 'left' ? 'word' : 'wordLeft')) continue;
    const mesh = new THREE.Mesh(one.geometry(THREE, side === 'left'), m[name.startsWith('word') ? 'mark' : name]);
    points += one.position.length / 3;
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
  const more = model.after?.(THREE, root, side, shape, m) ?? {};
  model.dress(THREE, m, way);
  return { root, materials: m, points, wear, tick: () => {}, ...more };
}

/** Colours set by name; the cloths' sheen is a lighter shade of their own. */
export function colour(THREE, m, colours, sheens = {}) {
  for (const [name, hex] of Object.entries(colours)) m[name].color.set(hex);
  for (const [name, hex] of Object.entries(sheens)) m[name].sheenColor = new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), 0.3);
}
