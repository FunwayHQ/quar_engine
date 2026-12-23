/**
 * Shoes made in code, each from one description: a line round the foot where
 * the upper leaves the sole, a line round the opening, and what is sewn on.
 * In metres, for a right shoe: the heel's back at z = 0, the toe towards +Z,
 * up +Y, +X the foot's inner side. The left shoe is its mirror image. The
 * page hands its Three.js in.
 */

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A value along z by its points `[z, value]`, eased between them. */
export function along(points) {
  return (z) => {
    if (z <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      const [z1, v1] = points[i];
      const [z0, v0] = points[i - 1];
      if (z <= z1) {
        // Through the points by Catmull and Rom, so that a sole has no kinks.
        const before = points[i - 2] ?? [2 * z0 - z1, 2 * v0 - v1];
        const after = points[i + 1] ?? [2 * z1 - z0, 2 * v1 - v0];
        const t = (z - z0) / (z1 - z0);
        const m0 = ((v1 - before[1]) / (z1 - before[0])) * (z1 - z0);
        const m1 = ((after[1] - v0) / (after[0] - z0)) * (z1 - z0);
        return (2 * t ** 3 - 3 * t ** 2 + 1) * v0 + (t ** 3 - 2 * t ** 2 + t) * m0 + (-2 * t ** 3 + 3 * t ** 2) * v1 + (t ** 3 - t ** 2) * m1;
      }
    }
    return points[points.length - 1][1];
  };
}

/** A closed curve through points of any size, `s` counted in points. */
export function loop(points) {
  const n = points.length;
  return (s) => {
    const k = Math.floor(s);
    const t = s - k;
    const at = (i) => points[(((k + i) % n) + n) % n];
    const [a, b, c, d] = [at(-1), at(0), at(1), at(2)];
    return b.map((_, i) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t ** 3));
  };
}

/** What is being drawn for one material: points, normals, places in the pattern, and shades. */
class Piece {
  constructor() { this.position = []; this.normal = []; this.uv = []; this.wide = []; this.color = []; this.index = []; }

  /**
   * A sheet: `at(u, v)` a point, `wide` by `high` cells; `pattern(u, v)` its
   * place in the pattern, in metres; `shade(u, v)` how much light reaches it.
   * Its front is where `along u` x `along v` points, or behind with `flip`.
   */
  sheet(wide, high, at, { pattern = (u, v) => [u, v], shade = () => 1, flip = false, us = null, vs = null } = {}) {
    const first = this.position.length / 3;
    const w = wide + 1;
    const [ul, vl] = [us ?? Array.from({ length: w }, (_, i) => i / wide), vs ?? Array.from({ length: high + 1 }, (_, j) => j / high)];
    const points = [];
    for (const v of vl) for (const u of ul) points.push(at(u, v));
    const get = (i, j) => points[j * w + i];
    // Round a shoe the last column lies on the first: their light is the same.
    const round = length(sub(get(0, high >> 1), get(wide, high >> 1))) < 1e-7;
    for (let j = 0; j <= high; j += 1) {
      for (let i = 0; i <= wide; i += 1) {
        const [left, right] = round ? [get(i === 0 ? wide - 1 : i - 1, j), get(i === wide ? 1 : i + 1, j)] : [get(Math.max(0, i - 1), j), get(Math.min(wide, i + 1), j)];
        const [low, up] = [get(i, Math.max(0, j - 1)), get(i, Math.min(high, j + 1))];
        let n = cross(sub(right, left), sub(up, low));
        if (length(n) < 1e-13) {
          const k = j === 0 ? 1 : j === high ? high - 1 : j;
          n = cross(sub(get(Math.min(wide, i + 1), k), get(Math.max(0, i - 1), k)), sub(get(i, Math.min(high, k + 1)), get(i, Math.max(0, k - 1))));
        }
        n = unit(n);
        if (flip) n = n.map((x) => -x);
        const s = shade(ul[i], vl[j]);
        const [a, b] = pattern(ul[i], vl[j]);
        this.position.push(...get(i, j)); this.normal.push(...n); this.uv.push(a, b);
        if (Array.isArray(s)) this.color.push(...s); else this.color.push(s, s, s);
        this.wide.push(ul[i], vl[j]);
      }
    }
    for (let j = 0; j < high; j += 1) {
      for (let i = 0; i < wide; i += 1) {
        const a = first + j * w + i;
        if (flip) this.index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
        else this.index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    }
    return this;
  }

  /** A band along `points`, `wide` by `thick`, its flat side towards `ups[i]`; round where the two are the same. */
  band(points, ups, wide, thick, { sides = 10, taper = null, shade = () => 1, closed = false } = {}) {
    const n = points.length;
    const run = [0];
    for (let i = 1; i < n; i += 1) run.push(run[i - 1] + length(sub(points[i], points[i - 1])));
    const at = (i) => points[closed ? (i + n - 1) % (n - 1) : clamp(i, 0, n - 1)];
    const first = this.position.length / 3;
    for (let i = 0; i < n; i += 1) {
      const way = unit(sub(at(i + 1), at(i - 1)));
      const across = unit(cross(ups[i], way));
      const up = cross(way, across);
      const by = taper ? taper(i / (n - 1)) : 1;
      for (let k = 0; k <= sides; k += 1) {
        const a = (k / sides) * Math.PI * 2;
        // A flat lace is a rounded box, not an ellipse.
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const [x, y] = [Math.sign(c) * Math.abs(c) ** 0.6 * wide * 0.5 * by, Math.sign(s) * Math.abs(s) ** 0.6 * thick * 0.5 * by];
        const m = unit(add(across.map((q) => (q * c) / wide), up, s / thick));
        this.position.push(...add(add(points[i], across, x), up, y)); this.normal.push(...m);
        this.uv.push((k / sides) * (wide + thick) * 2, run[i]);
        this.wide.push(k / sides, i / (n - 1));
        const l = shade(i / (n - 1), s);
        this.color.push(l, l, l);
      }
    }
    const w = sides + 1;
    for (let i = 0; i < n - 1; i += 1) for (let k = 0; k < sides; k += 1) { const a = first + i * w + k; this.index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
    return this;
  }

  geometry(THREE, mirrored) {
    const g = new THREE.BufferGeometry();
    const p = this.position.slice();
    const n = this.normal.slice();
    const index = this.index.slice();
    if (mirrored) {
      for (let i = 0; i < p.length; i += 3) { p[i] = -p[i]; n[i] = -n[i]; }
      for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    // Its place in a picture painted for the whole piece.
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(this.wide, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(index);
    return g;
  }
}

/**
 * The shape of a shoe: its description's lines, and what can be asked of them.
 *
 * - `round`: pairs `[x, z, opening x, y, z]`, from the heel's back along the
 *   inner side to the toe and back along the outer side: where the upper
 *   leaves the sole, and the point of the opening's edge above it.
 * - `top(z)`, `bottom(z)`: the sole's upper edge and the ground side.
 * - `belly(s)`: how far the upper stands out between the two, in metres.
 */
export class Shape {
  constructor({ round, top, bottom, belly = () => 0.004, rise = 0.45, reach = 0.45, foot = 0.003 }) {
    Object.assign(this, { count: round.length, top: along(top), bottom: along(bottom), belly, rise, reach, foot });
    this.sole = loop(round.map(([x, z]) => [x, z]));
    this.open = loop(round.map(([, , x, y, z]) => [x, y, z]));
    // How far round each place is, in metres, so that patterns do not stretch.
    this.steps = [0];
    const fine = 16;
    for (let i = 1; i <= this.count * fine; i += 1) {
      const [a, b] = [this.sole((i - 1) / fine), this.sole(i / fine)];
      this.steps.push(this.steps[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.fine = fine;
  }

  /** Metres round the sole's edge at `s`. */
  run(s) {
    // (Beyond the heel it goes on counting, so that a pattern does not stop there.)
    if (s < 0 || s > this.count) { const turns = Math.floor(s / this.count); return turns * this.steps.at(-1) + this.run(s - turns * this.count); }
    const at = clamp(s, 0, this.count) * this.fine;
    const k = Math.min(this.steps.length - 2, Math.floor(at));
    return lerp(this.steps[k], this.steps[k + 1], at - k);
  }

  /** Away from the shoe, level, at `s` of the sole's edge. */
  out(s) {
    const [a, b] = [this.sole(s - 0.02), this.sole(s + 0.02)];
    const [x, z] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(x, z) || 1;
    return [z / l, 0, -x / l];
  }

  /** The upper's line from the sole (0) to the opening (1) at `s` round it. */
  curve(s) {
    const [x, z] = this.sole(s);
    const p0 = [x, this.top(z) - this.foot, z];
    const p3 = this.open(s);
    const n = this.out(s);
    const h = p3[1] - p0[1];
    const flat = [p0[0] - p3[0], 0, p0[2] - p3[2]];
    const far = clamp(length(flat) / 0.05);
    const belly = this.belly(s);
    const p1 = add(add(p0, [0, 1, 0], h * lerp(this.rise, 0.78, far)), n, belly);
    const p2 = add(add(p3, flat, this.reach), [n[0] * belly * 0.6, -h * 0.28 * (1 - far) + 0.004 * far, n[2] * belly * 0.6]);
    return (v) => { const t = 1 - v; const [a, b, c, d] = [t ** 3, 3 * t * t * v, 3 * t * v * v, v ** 3]; return [0, 1, 2].map((i) => a * p0[i] + b * p1[i] + c * p2[i] + d * p3[i]); };
  }

  /** Every place of the upper is asked for many times over, so it is worked out once, finely. */
  bake() {
    const [round, high] = [this.count * 24, 80];
    const points = new Float32Array(round * (high + 1) * 3);
    for (let i = 0; i < round; i += 1) { const line = this.curve(i / 24); for (let j = 0; j <= high; j += 1) points.set(line(j / high), (i * (high + 1) + j) * 3); }
    const normals = new Float32Array(points.length);
    const at = (i, j) => { const k = (((i + round) % round) * (high + 1) + clamp(j, 0, high)) * 3; return [points[k], points[k + 1], points[k + 2]]; };
    for (let i = 0; i < round; i += 1) for (let j = 0; j <= high; j += 1) normals.set(unit(cross(sub(at(i, j + 1), at(i, j - 1)), sub(at(i + 1, j), at(i - 1, j)))), (i * (high + 1) + j) * 3);
    this.table = { round, high, points, normals };
    // How high it is at each place round it, along itself.
    this.heights = Float32Array.from({ length: round }, (_, i) => { let l = 0; for (let j = 1; j <= high; j += 1) l += length(sub(at(i, j), at(i, j - 1))); return l; });
  }

  /** The upper: `u` 0 at the sole to 1 at the opening, `s` round it; `off` that far out of it. */
  upper(u, s, off = 0) {
    if (!this.table) this.bake();
    const { round, high, points, normals } = this.table;
    const [a, b] = [(((s * 24) % round) + round) % round, clamp(u) * high];
    const [i, j] = [Math.floor(a), Math.min(high - 1, Math.floor(b))];
    const [x, y] = [a - i, b - j];
    const near = (list) => [0, 1, 2].map((c) => {
      const p = (k, l) => list[((k % round) * (high + 1) + l) * 3 + c];
      return (p(i, j) * (1 - x) + p(i + 1, j) * x) * (1 - y) + (p(i, j + 1) * (1 - x) + p(i + 1, j + 1) * x) * y;
    });
    const p = near(points);
    return off ? add(p, unit(near(normals)), off) : p;
  }

  /** How high the upper is at `s`, along itself, in metres. */
  height(s) {
    if (!this.table) this.bake();
    const { round } = this.table;
    return this.heights[Math.floor((((s * 24) % round) + round) % round)];
  }

  /** The `s` at which the opening's edge comes to `z`, on the inner (1) or outer (-1) side; between `from` and `to` of the inner half. */
  edgeAt(z, side, from, to) {
    let [lo, hi] = [from, to];
    for (let k = 0; k < 24; k += 1) { const m = (lo + hi) / 2; if (this.open(side > 0 ? m : this.count - m)[2] < z) lo = m; else hi = m; }
    return side > 0 ? lo : this.count - lo;
  }

  /** The `s` at which the sole's edge comes to `z`, on a side. */
  soleAt(z, side, to = this.count / 2) {
    let [lo, hi] = [0, to];
    for (let k = 0; k < 24; k += 1) { const m = (lo + hi) / 2; if (this.sole(side > 0 ? m : this.count - m)[1] < z) lo = m; else hi = m; }
    return side > 0 ? lo : this.count - lo;
  }
}

/** Where cells of a sheet stand so that its last `edge` share, at both ends, is fine enough to be rounded over. */
function edged(cells, edge = 0.06) {
  const list = [0, edge * 0.15, edge * 0.45, edge];
  for (let i = 1; i < cells; i += 1) list.push(lerp(edge, 1 - edge, i / cells));
  return [...list, 1 - edge, 1 - edge * 0.45, 1 - edge * 0.15, 1];
}
const rounded = (t, edge) => { const d = Math.min(t, 1 - t) / edge; return d >= 1 ? 1 : Math.sqrt(1 - (1 - clamp(d)) ** 2); };

/**
 * A piece sewn on the upper: from `s0` to `s1` round it, between `low(s)` and
 * `high(s)` of its height, `thick` metres, its edges rounded over.
 */
export function sewn(piece, shape, { s0, s1, low, high, thick = 0.0014, cells = 24, rows = 10, shade = null }) {
  const us = edged(cells, 0.03);
  const vs = edged(rows, 0.08);
  const at = (a, b) => {
    const s = lerp(s0, s1, a);
    const u = lerp(low(s), high(s), b);
    const off = thick * Math.min(rounded(clamp(a), 0.03), rounded(clamp(b), 0.08)) - 0.0002;
    return shape.upper(clamp(u, 0.0, 1), s, off);
  };
  piece.sheet(us.length - 1, vs.length - 1, at, {
    us, vs, flip: true,
    pattern: (a, b) => { const s = lerp(s0, s1, a); return [shape.run(s), lerp(low(s), high(s), b) * 0.09]; },
    shade: (a, b) => (shade ? shade(a, b) : 1) * (0.72 + 0.28 * Math.min(rounded(a, 0.03), rounded(b, 0.08))),
  });
  return piece;
}

/** Stitches along a line of the upper: short threads lying on it. `line(t)` gives `[u, s]`. */
export function stitched(piece, shape, line, { off = 0.0016, stitch = 0.0031, gap = 0.0011, thread = 0.0008 } = {}) {
  let last = null;
  let far = 0;
  const points = [];
  for (let k = 0; k <= 600; k += 1) { const [u, s] = line(k / 600); const p = shape.upper(u, s, off); if (last) far += length(sub(p, last)); points.push([far, k / 600]); last = p; }
  const at = (d) => { let k = 1; while (k < 600 && points[k][0] < d) k += 1; const [a, b] = [points[k - 1], points[k]]; return lerp(a[1], b[1], clamp((d - a[0]) / (b[0] - a[0] || 1))); };
  for (let d = 0; d + stitch < far; d += stitch + gap) {
    const list = [];
    const ups = [];
    for (let i = 0; i <= 3; i += 1) {
      const [u, s] = line(at(d + (stitch * i) / 3));
      const high = off + (i === 0 || i === 3 ? -0.0004 : 0.0003);
      list.push(shape.upper(u, s, high));
      ups.push(unit(sub(shape.upper(u, s, off + 0.002), shape.upper(u, s, off))));
    }
    piece.band(list, ups, thread, thread, { sides: 5 });
  }
  return piece;
}

/** QUAR's own mark and word, as its logo has them: bars `[across, high, x, y, turned]`, in a square of 204, up is up. */
export const MARK = [[32, 150, -36, 0, 0], [32, 150, 36, 0, 0], [104, 32, 0, -59, 0]];
export const WORD = [
  [32, 150, -318, 0, 0], [32, 150, -246, 0, 0], [104, 32, -282, 59, 0], [104, 32, -282, -59, 0], [74, 32, -240, -73, -45],
  [32, 150, -108, 0, 0], [32, 150, -36, 0, 0], [104, 32, -72, -59, 0],
  [32, 150, 88, 0, 0], [32, 150, 160, 0, 0], [104, 32, 124, 59, 0], [104, 32, 124, -4, 0],
  [32, 150, 230, 0, 0], [104, 32, 266, 59, 0], [32, 79, 302, 35.5, 0], [104, 32, 266, -4, 0], [32, 96, 284, -39, 45],
];

/** Bars raised out of a surface: `on(x, y, off)` is the surface at a place of the mark, in the mark's own units. */
export function raised(piece, bars, on, { thick = 0.0012, flip = false, edge = 5 } = {}) {
  for (const [wide, high, x, y, turned] of bars) {
    const [c, s] = [Math.cos((turned * Math.PI) / 180), Math.sin((turned * Math.PI) / 180)];
    const cut = (l) => { const n = Math.max(4, Math.round(l / 9)); return [0, 0.12, 0.45, 1].map((k) => (k * edge) / l).concat(Array.from({ length: n - 1 }, (_, i) => lerp(edge / l, 1 - edge / l, (i + 1) / n)), [1, 0.45, 0.12, 0].map((k) => 1 - (k * edge) / l)); };
    const [us, vs] = [cut(wide), cut(high)];
    const off = (t, l) => { const d = (Math.min(t, 1 - t) * l) / edge; return d >= 1 ? 1 : Math.sqrt(1 - (1 - clamp(d)) ** 2); };
    piece.sheet(us.length - 1, vs.length - 1, (a, b) => {
      const [p, q] = [(a - 0.5) * wide, (b - 0.5) * high];
      return on(x + p * c - q * s, y + p * s + q * c, thick * Math.min(off(a, wide), off(b, high)) - 0.0003);
    }, { us, vs, flip, pattern: (a, b) => [a * wide * 0.0002, b * high * 0.0002], shade: (a, b) => 0.7 + 0.3 * Math.min(off(a, wide), off(b, high)) });
  }
  return piece;
}

/**
 * A shoe with a shaft: its upper goes through rings one above another, from
 * the sole's edge to the opening. A ring follows the sole, `{ in, y(z) }` (so
 * many metres inside its edge; `in` may be a function of z), or stands on its
 * own, `{ z, long, wide, back, front, side }`: its middle, its half length and
 * half width, and how high it is at the back, the front and the sides.
 */
export class Tall extends Shape {
  constructor({ rings, ...rest }) {
    super(rest);
    const N = this.count;
    this.rings = rings.map((ring) => (ring.y
      ? (s) => { const [x, z] = this.sole(s); const n = this.out(s); const d = typeof ring.in === 'function' ? ring.in(z) : ring.in; return [x - n[0] * d, ring.y(z), z - n[2] * d]; }
      : (s) => {
        const a = (s / N) * Math.PI * 2;
        const [c, q] = [Math.cos(a), Math.sin(a)];
        const round = (v) => Math.sign(v) * Math.abs(v) ** (ring.square ?? 0.92);
        return [ring.wide * round(q), lerp(lerp(ring.back, ring.front, (1 - c) / 2), ring.side ?? (ring.back + ring.front) / 2, q * q), ring.z - ring.long * round(c)];
      }));
    this.open = this.rings.at(-1);
  }

  curve(s) {
    const [x, z] = this.sole(s);
    const rings = this.rings.map((ring) => ring(s));
    const points = [[x, this.top(z) - this.foot, z], ...rings];
    // Beyond both ends, so that the line leaves the sole upright and ends straight.
    const all = [add(points[0], [0, -0.02, 0]), ...points, add(points.at(-1), sub(points.at(-1), points.at(-2)))];
    const list = [];
    for (let i = 1; i < all.length - 2; i += 1) {
      const [a, b, c, d] = [all[i - 1], all[i], all[i + 1], all[i + 2]];
      const knots = [0]; for (const [p, q] of [[a, b], [b, c], [c, d]]) knots.push(knots.at(-1) + Math.sqrt(length(sub(q, p)) || 1e-4));
      const mix = (p, q, from, to, t) => p.map((v, k) => (v * (to - t) + q[k] * (t - from)) / (to - from));
      for (let k = i === 1 ? 0 : 1; k <= 16; k += 1) {
        const t = lerp(knots[1], knots[2], k / 16);
        const [p, q, r] = [mix(a, b, knots[0], knots[1], t), mix(b, c, knots[1], knots[2], t), mix(c, d, knots[2], knots[3], t)];
        list.push(mix(mix(p, q, knots[0], knots[2], t), mix(q, r, knots[1], knots[3], t), knots[1], knots[2], t));
      }
    }
    const far = [0];
    for (let i = 1; i < list.length; i += 1) far.push(far[i - 1] + length(sub(list[i], list[i - 1])));
    return (u) => { const d = clamp(u) * far.at(-1); let i = 1; while (i < far.length - 1 && far[i] < d) i += 1; const t = (d - far[i - 1]) / (far[i] - far[i - 1] || 1); return list[i - 1].map((v, k) => lerp(v, list[i][k], t)); };
  }
}

export { Piece, add, clamp, cross, length, lerp, smooth, sub, unit };
