/**
 * What TestoRace's trucks are made of: surfaces to cut panels out of, and
 * plain solids (tubes, turned things, blocks). Numbers only, no Three.js. The
 * cutting itself is the car's (`quar-car-body.js`).
 *
 * `Hull` is a shell that stands round a middle: closed curves one over
 * another, each a rounded oblong of its own (how wide, how far it goes to
 * the front and to the back, how high it lies), a smooth skin from each to
 * the next. `Cover` lies on top of one: a bonnet, a roof.
 *
 * A truck's axes, in metres as large as the real thing: the origin on the
 * ground under its middle, +y up, +z its front, +x its left side.
 */
import { clamp, cut, gridOf, lerp, mirrored, ribbon as strip, rolled, spline, steps } from './quar-car-body.js?v=b07d4f872a';

export { box, both, clamp, cut, drawnThrough, either, gridOf, joined, lerp, mirrored, reversed, rolled, smooth, spline, steps } from './quar-car-body.js?v=b07d4f872a';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * How far outside a many-sided shape ([x, y] corners, in turn either way) a
 * place is, everywhere. (The car's `shape` is exact within two centimetres of
 * its edge only: panels here lie further apart, and their edges came out
 * scalloped.)
 */
export function shape(corners) {
  const n = corners.length, line = new Float64Array(n * 5);
  corners.forEach(([bx, by], i) => {
    const [ax, ay] = corners[(i - 1 + n) % n], [ex, ey] = [bx - ax, by - ay];
    line.set([ax, ay, ex, ey, 1 / (ex * ex + ey * ey || 1)], i * 5);
  });
  return (x, y) => {
    let near = Infinity, inside = false;
    for (let i = 0; i < line.length; i += 5) {
      const ex = line[i + 2], ey = line[i + 3], wx = x - line[i], wy = y - line[i + 1];
      const along = (wx * ex + wy * ey) * line[i + 4], t = along < 0 ? 0 : along > 1 ? 1 : along;
      const dx = wx - ex * t, dy = wy - ey * t, d = dx * dx + dy * dy;
      if (d < near) near = d;
      if (wy < 0 !== wy < ey && wx < (ex * wy) / ey) inside = !inside;
    }
    return inside ? -Math.sqrt(near) : Math.sqrt(near);
  };
}

// ------------------------------------------------------------------ a shell

const FINE = 240;

/** A number, or a curve given by its points ([z, value]), or a function: as a function. */
const over = (v) => (typeof v === 'function' ? v : Array.isArray(v) ? spline(v) : () => v);

export class Hull {
  /**
   * `plan` `{ half, front: [from, to, power], rear: [from, to, power] }`: the
   * oblong they all follow, straight along the sides from -rear.from to
   * front.from. `rails` from the lowest up: `{ half, front: [from, to],
   * rear: [from, to], high, bulge, sharp }`, `half`, `high`, `bulge` (added to
   * its half width) and `sharp` numbers or curves over z (`high` may be a
   * function of z and x); `on` a `Cover`'s `high(x, z)` where the rail lies on it.
   */
  constructor({ plan, rails }) {
    /** Its columns and rows, taken in turn, go round it the other way. */
    this.turned = true;
    this.rails = rails.map((r) => ({
      half: over(r.half), bulge: r.bulge ? over(r.bulge) : null, high: r.on ? null : over(r.high), on: r.on ?? null,
      sharp: over(r.sharp ?? 0), ends: [-r.rear[1], -r.rear[0], r.front[0], r.front[1]],
    }));
    this.top = rails.length - 1;
    this.kept = new Map();
    const end = ([from, to, power]) => Array.from({ length: FINE + 1 }, (_, k) => {
      const a = (k / FINE) * (Math.PI / 2);
      return [Math.cos(a) ** (2 / power), Math.sin(a) ** (2 / power), to - from];
    });
    // The middle of the tail, round the side, to the middle of the nose: across as a share of the half, along as -2..-1..1..2.
    const line = [
      ...end(plan.rear).reverse().map(([x, z, long]) => ({ x, z: -1 - z, at: [plan.half * x, -plan.rear[0] - z * long] })),
      ...end(plan.front).map(([x, z, long]) => ({ x, z: 1 + z, at: [plan.half * x, plan.front[0] + z * long] })),
    ];
    this.line = line;
    this.far = [0];
    for (let k = 1; k < line.length; k += 1) this.far.push(this.far[k - 1] + Math.hypot(line[k].at[0] - line[k - 1].at[0], line[k].at[1] - line[k - 1].at[1]));
    /** How long half its plan is. */
    this.round = this.far[this.far.length - 1];
  }

  section(s) {
    const key = Math.round(s * 1e6);
    let kept = this.kept.get(key);
    if (kept) return kept;
    const { line, far, rails } = this;
    let [lo, hi] = [0, far.length - 1];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (far[mid] <= s) lo = mid; else hi = mid; }
    const t = clamp((s - far[lo]) / (far[hi] - far[lo] || 1));
    const across = lerp(line[lo].x, line[hi].x, t), along = lerp(line[lo].z, line[hi].z, t);
    const n = rails.length;
    const p = new Float64Array(n * 3);
    rails.forEach((r, i) => {
      const [a, b, c, d] = r.ends;
      const z = along < -1 ? lerp(b, a, -1 - along) : along > 1 ? lerp(c, d, along - 1) : lerp(b, c, (along + 1) / 2);
      const x = (r.half(z) + (r.bulge ? r.bulge(z) : 0)) * across;
      p[i * 3] = x;
      p[i * 3 + 1] = r.on ? r.on(x, z) : r.high(z, x);
      p[i * 3 + 2] = z;
    });
    const long = new Float64Array(n - 1);
    for (let i = 0; i < n - 1; i += 1) long[i] = Math.hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 4] - p[i * 3 + 1], p[i * 3 + 5] - p[i * 3 + 2]) || 1e-6;
    const [a, b] = [new Float64Array(n * 3), new Float64Array(n * 3)];
    for (let i = 0; i < n; i += 1) {
      const sharp = clamp(rails[i].sharp(p[i * 3 + 2]));
      for (let k = 0; k < 3; k += 1) {
        const back = i > 0 ? (p[i * 3 + k] - p[i * 3 - 3 + k]) / long[i - 1] : 0;
        const on = i < n - 1 ? (p[i * 3 + 3 + k] - p[i * 3 + k]) / long[i] : back;
        const soft = i === 0 ? on : i === n - 1 ? back : (back * long[i] + on * long[i - 1]) / (long[i - 1] + long[i]);
        if (i > 0) b[(i - 1) * 3 + k] = lerp(soft, back, sharp) * long[i - 1];
        if (i < n - 1) a[i * 3 + k] = lerp(soft, on, sharp) * long[i];
      }
    }
    kept = { p, a, b, long };
    this.kept.set(key, kept);
    return kept;
  }

  /** A point at `s` round it from the middle of the tail, `v` up it: a rail's number and the share of the way to the next. */
  point(s, v) {
    const q = s < 0 ? -s : s > this.round ? 2 * this.round - s : s;
    const { p, a, b } = this.section(q);
    const i = clamp(Math.floor(v), 0, this.top - 1), t = v - i, j = i * 3;
    const t2 = t * t, t3 = t2 * t;
    const [h0, h1, h2, h3] = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, 3 * t2 - 2 * t3, t3 - t2];
    const at = [0, 1, 2].map((k) => h0 * p[j + k] + h1 * a[j + k] + h2 * p[j + 3 + k] + h3 * b[j + k]);
    if (q !== s) at[0] = -at[0];
    return at;
  }

  normal(s, v) {
    const e = 2e-3, rail = Math.round(v);
    // On one side of a crease only.
    const near = Math.abs(v - rail) < 1e-4 && rail > 0 && rail < this.top;
    const [lo, hi] = near ? [v - e, v + e] : [Math.max(v - e, Math.floor(Math.min(v, this.top - 1e-9))), Math.min(v + e, Math.floor(Math.min(v, this.top - 1e-9)) + 1)];
    const a = sub(this.point(s + 0.012, v), this.point(s - 0.012, v));
    const b = sub(this.point(s, hi), this.point(s, lo));
    return unit(cross(b, a));
  }

  /** Where round it, on its left side, a `z` is at the height `v`. */
  at(z, v = this.top / 2) {
    let [lo, hi] = [0, this.round];
    for (let k = 0; k < 40; k += 1) { const mid = (lo + hi) / 2; if (this.point(mid, v)[2] < z) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  /** Rows for a grid, about `step` metres apart, from `from` up to `to`; a sharp rail is taken a little to either side. */
  rows(apart, from = 0, to = this.top) {
    const step = apart * weave;
    const rows = [], { long } = this.section(this.round * 0.5), nose = this.section(this.round).long;
    for (let i = Math.floor(from); i < to; i += 1) {
      const high = Math.max(long[i], nose[i]);
      const n = Math.max(1, Math.ceil(high / step));
      const crease = Math.min(0.2, 0.012 / high);
      for (let k = 0; k <= n; k += 1) {
        const share = k === 0 && i > 0 ? crease : k === n && i + 1 < this.top ? 1 - crease : k / n;
        const v = i + share;
        if (v >= from && v <= to) rows.push(v);
      }
    }
    return rows;
  }

  /** Columns for a grid: `fine` metres apart round the ends, `coarse` along the side. */
  columns(apart, further = apart, from = 0, to = this.round) {
    const [fine, coarse] = [apart * weave, further * weave];
    const cols = [from];
    while (cols[cols.length - 1] < to - 1e-6) {
      const s = cols[cols.length - 1];
      const k = this.far.findIndex((v) => v > s);
      const side = k > 0 && Math.abs(this.line[k].z) < 1.02;
      cols.push(Math.min(to, s + (side ? coarse : fine)));
    }
    const last = cols.length - 1;
    if (last > 1 && cols[last] - cols[last - 1] < fine / 3) cols.splice(last - 1, 1);
    return cols;
  }

  /** Its rail `v` all round, as corners [x, z]. */
  outline(v = this.top, n = 60) {
    const half = steps(0, this.round, this.round / n).map((s) => this.point(s, v));
    return [...half.map((p) => [p[0], p[2]]), ...half.map((p) => [-p[0], p[2]]).reverse()];
  }
}

/** What lies on a hull: `high(x, z)` a height, its edge the hull's uppermost rail. */
export class Cover {
  constructor(high) { this.high = high; }

  /** Its edge, once the hull is made. */
  round(hull, v = hull.top) { const edge = shape(hull.outline(v)); this.outside = (p) => edge(p[0], p[2]); return this; }

  point(z, x) { return [x, this.high(x, z), z]; }

  normal(z, x) {
    const e = 2e-3;
    return unit([(this.high(x - e, z) - this.high(x + e, z)) / (2 * e), 1, (this.high(x, z - e) - this.high(x, z + e)) / (2 * e)]);
  }
}

/** A flat pane, or one bent about: `at(a, b)` gives its points. */
export class Sheet {
  constructor(at, turned = false) { this.point = at; this.turned = turned; }

  normal(a, b) {
    const e = 2e-3;
    const n = unit(cross(sub(this.point(a + e, b), this.point(a - e, b)), sub(this.point(a, b + e), this.point(a, b - e))));
    return this.turned ? n.map((v) => -v) : n;
  }
}

/** A part and its edge turned in, as one list. */
export const lipped = (part, { roll = 0.02, deep = 0.05, steps: n = 2 } = {}) => [part, rolled(part, { roll, deep, steps: n, even: true })];
/** A strip of trim along a surface (`quar-car-body.js`), its faces seen from outside: the car draws both sides of its own. */
export function ribbon(surface, path, how) {
  const part = strip(surface, path, how);
  return { ...part, index: part.index.map((v, k) => part.index[k - (k % 3) + [0, 2, 1][k % 3]]) };
}
/** Parts on both sides of the truck. */
export const pair = (parts) => [...parts, ...parts.map(mirrored)];

// ------------------------------------------------------------------- solids

/** How finely round things are made: 1 for a truck on a table, more for one at its real size. */
let fineness = 1;
/** How far apart a shell's points lie: 1, or more for one of many on a table. */
let weave = 1;
/** Whatever `make` makes, its round things `share` times as fine, its shells' points `apart` times as far apart. */
export function finely(share, make, apart = 1) {
  const was = [fineness, weave];
  [fineness, weave] = [share, apart];
  try { return make(); } finally { [fineness, weave] = was; }
}
const fine = (sides) => Math.round(sides * fineness);

/** Something made about the origin, set down: `to(v)` moves a point, `way(v)` a direction. */
export function placed({ position, normal, index, ...more }, { at = [0, 0, 0], x = [1, 0, 0], y = [0, 1, 0], z = null, size = [1, 1, 1] } = {}) {
  const c = z ?? cross(x, y);
  const s = typeof size === 'number' ? [size, size, size] : size;
  const flip = dot(cross(x, y), c) * s[0] * s[1] * s[2] < 0;
  const p = [], n = [];
  for (let k = 0; k < position.length; k += 3) {
    const [a, b, d] = [position[k] * s[0], position[k + 1] * s[1], position[k + 2] * s[2]];
    p.push(at[0] + x[0] * a + y[0] * b + c[0] * d, at[1] + x[1] * a + y[1] * b + c[1] * d, at[2] + x[2] * a + y[2] * b + c[2] * d);
    const [e, f, g] = [normal[k] / s[0], normal[k + 1] / s[1], normal[k + 2] / s[2]];
    n.push(...unit([x[0] * e + y[0] * f + c[0] * g, x[1] * e + y[1] * f + c[1] * g, x[2] * e + y[2] * f + c[2] * g]));
  }
  const turned = [];
  if (flip) for (let k = 0; k < index.length; k += 3) turned.push(index[k], index[k + 2], index[k + 1]);
  return { ...more, position: p, normal: n, index: flip ? turned : [...index] };
}

/** Which way something lies that points along `y`, its `x` as level as may be. */
export function along(y, up = [0, 1, 0]) {
  const b = unit(y);
  const aside = Math.abs(dot(b, up)) > 0.98 ? [0, 0, 1] : up;
  const a = unit(cross(aside, b));
  return { x: a, y: b, z: cross(a, b) };
}

/** Turned on a lathe about the y axis: `profile` [radius, height] from below up its outside; a corner is kept where two follow at one place, or `flat`. */
export function lathe(profile, { sides: about = 24, flat = false } = {}) {
  const sides = fine(about);
  const position = [], normal = [], index = [];
  const rows = [];
  for (let i = 0; i < profile.length - 1; i += 1) {
    const [a, b] = [profile[i], profile[i + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-7) continue;
    const n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    rows.push({ a, b, n, first: i === 0 || Math.hypot(a[0] - profile[i - 1][0], a[1] - profile[i - 1][1]) < 1e-7 });
  }
  const ring = ([r, y], [nr, ny]) => {
    const first = position.length / 3;
    for (let k = 0; k <= sides; k += 1) {
      const t = (k / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      position.push(r * c, y, r * s);
      normal.push(nr * c, ny, nr * s);
    }
    return first;
  };
  rows.forEach((row, i) => {
    const before = rows[i - 1], after = rows[i + 1];
    const soft = (other) => (!flat && other && row.n[0] * other.n[0] + row.n[1] * other.n[1] > 0.3 ? unit([row.n[0] + other.n[0], row.n[1] + other.n[1], 0]) : row.n);
    const lo = ring(row.a, soft(row.first ? null : before)), hi = ring(row.b, soft(after && !after.first ? after : null));
    for (let k = 0; k < sides; k += 1) index.push(lo + k, hi + k, lo + k + 1, lo + k + 1, hi + k, hi + k + 1);
  });
  return { position, normal, index };
}

/** A round bar along `points`, `r` thick (or as many as the points): bent smoothly, its ends closed. */
export function tube(points, r, { sides: about = 8, closed = false, ends = true } = {}) {
  const sides = fine(about);
  const n = points.length, position = [], normal = [], index = [];
  const radius = (i) => (Array.isArray(r) ? r[i] : r);
  const way = (i) => unit(sub(points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]));
  let side = along(way(0)).x;
  for (let i = 0; i < n; i += 1) {
    const w = way(i);
    side = unit(sub(side, w.map((v) => v * dot(side, w))));
    const other = cross(w, side);
    // Where it grows thinner or thicker, its skin leans.
    const [a, b] = [closed ? i : Math.max(0, i - 1), closed ? i : Math.min(n - 1, i + 1)];
    const lean = a === b ? 0 : (radius(b) - radius(a)) / (Math.hypot(...sub(points[b], points[a])) || 1);
    for (let k = 0; k <= sides; k += 1) {
      const t = (k / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      const o = [0, 1, 2].map((q) => side[q] * c + other[q] * s);
      normal.push(...unit(o.map((v, q) => v - w[q] * lean)));
      position.push(...points[i].map((v, q) => v + o[q] * radius(i)));
    }
  }
  const m = sides + 1;
  for (let i = 0; i < (closed ? n : n - 1); i += 1) {
    const j = (i + 1) % n;
    for (let k = 0; k < sides; k += 1) index.push(i * m + k, i * m + k + 1, j * m + k, j * m + k, i * m + k + 1, j * m + k + 1);
  }
  if (ends && !closed) {
    for (const [i, sign] of [[0, -1], [n - 1, 1]]) {
      const w = way(i).map((v) => v * sign), first = position.length / 3;
      for (let k = 0; k < sides; k += 1) { position.push(...position.slice((i * m + k) * 3, (i * m + k) * 3 + 3)); normal.push(...w); }
      for (let k = 1; k < sides - 1; k += 1) index.push(first, sign > 0 ? first + k : first + k + 1, sign > 0 ? first + k + 1 : first + k);
    }
  }
  return { position, normal, index };
}

/** Points along a line bent at its corners: each corner rounded by `r`. */
export function bent(corners, r = 0.1, n = 4) {
  const out = [corners[0]];
  for (let i = 1; i < corners.length - 1; i += 1) {
    const [a, b, c] = [corners[i - 1], corners[i], corners[i + 1]];
    const u = unit(sub(a, b)), w = unit(sub(c, b));
    const l = Math.min(r, Math.hypot(...sub(a, b)) * 0.48, Math.hypot(...sub(c, b)) * 0.48);
    const [p, q] = [b.map((v, k) => v + u[k] * l), b.map((v, k) => v + w[k] * l)];
    for (let k = 0; k <= n; k += 1) { const t = k / n; out.push([0, 1, 2].map((d) => (1 - t) ** 2 * p[d] + 2 * t * (1 - t) * b[d] + t * t * q[d])); }
  }
  out.push(corners[corners.length - 1]);
  return out;
}

/** A block with its edges cut: `w` by `h` by `d` about its middle, `r` how much, faces flat. `taper` how much narrower its top is ([x, z]). */
export function block(w, h, d, r = 0.02, taper = [1, 1]) {
  const [a, b, c] = [w / 2, h / 2, d / 2];
  const position = [], normal = [], index = [];
  const face = (list) => {
    const n = unit(cross(sub(list[1], list[0]), sub(list[2], list[0])));
    const first = position.length / 3;
    for (const p of list) { position.push(...p); normal.push(...n); }
    for (let k = 1; k < list.length - 1; k += 1) index.push(first, first + k, first + k + 1);
  };
  const lean = ([x, y, z]) => { const t = (y + b) / (2 * b); return [x * lerp(1, taper[0], t), y, z * lerp(1, taper[1], t)]; };
  // Each face drawn in by `r`; the edges and corners between them.
  const at = (axis, sign, u, v) => {
    const half = [a, b, c], p = [0, 0, 0];
    p[axis] = sign * half[axis];
    p[(axis + 1) % 3] = u * (half[(axis + 1) % 3] - r);
    p[(axis + 2) % 3] = v * (half[(axis + 2) % 3] - r);
    return lean(p);
  };
  const push = (list, out) => {
    const n = cross(sub(list[1], list[0]), sub(list[2], list[0]));
    face(dot(n, out) >= 0 ? list : [...list].reverse());
  };
  for (let axis = 0; axis < 3; axis += 1) {
    for (const s of [-1, 1]) {
      const out = [0, 0, 0]; out[axis] = s;
      push([at(axis, s, -1, -1), at(axis, s, 1, -1), at(axis, s, 1, 1), at(axis, s, -1, 1)], out);
      if (r <= 0) continue;
      const next = (axis + 1) % 3, third = (axis + 2) % 3;
      for (const q of [-1, 1]) {
        const o = [0, 0, 0]; o[axis] = s; o[next] = q;
        push([at(axis, s, q, -1), at(axis, s, q, 1), at(next, q, 1, s), at(next, q, -1, s)], o);
      }
      if (axis === 0) for (const q of [-1, 1]) for (const t of [-1, 1]) push([at(0, s, q, t), at(1, q, t, s), at(2, t, s, q)], [s, q, t]);
      void third;
    }
  }
  return { position, normal, index };
}

/** A block with round edges, for cushions and castings: `w` by `h` by `d` about its middle, `r` how round, in `n` steps. */
export function pillow(w, h, d, r, n = 3) {
  const half = [w / 2, h / 2, d / 2], inner = half.map((v) => Math.max(0, v - r));
  const position = [], normal = [], index = [];
  // Each face from corner to corner: the rounding's steps at either end, the flat between.
  const over = (k) => {
    const list = [];
    for (let i = 0; i <= n; i += 1) list.push([-inner[k], -Math.tan((1 - i / n) * (Math.PI / 4))]);
    return [...list, ...[...list].reverse().map(([a, b]) => [-a, -b])];
  };
  for (let axis = 0; axis < 3; axis += 1) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3], [us, vs] = [over(u), over(v)];
    for (const s of [1, -1]) {
      const first = position.length / 3;
      for (const [a, da] of us) {
        for (const [b, db] of vs) {
          const o = [0, 0, 0], p = [0, 0, 0];
          o[axis] = s; o[u] = da; o[v] = db;
          const out = unit(o);
          p[axis] = s * inner[axis]; p[u] = a; p[v] = b;
          position.push(...p.map((c, q) => c + out[q] * r));
          normal.push(...out);
        }
      }
      const m = vs.length;
      for (let i = 0; i < us.length - 1; i += 1) for (let k = 0; k < m - 1; k += 1) {
        const [a, b, c, e] = [i * m + k, (i + 1) * m + k, i * m + k + 1, (i + 1) * m + k + 1].map((q) => q + first);
        if (s > 0) index.push(a, b, c, c, b, e); else index.push(a, c, b, c, e, b);
      }
    }
  }
  return { position, normal, index };
}

/** A ball, or an egg by `size` when placed. */
export function ball(r = 1, { sides = 16, rings: about = 10 } = {}) {
  const rings = fine(about);
  return lathe(Array.from({ length: rings + 1 }, (_, k) => { const t = -Math.PI / 2 + (k / rings) * Math.PI; return [Math.max(0, r * Math.cos(t)), r * Math.sin(t)]; }), { sides });
}

/** A ring lying flat, `R` round and `r` thick. */
export function ring(R, r, { sides: about = 28, tubes = 8 } = {}) {
  const sides = fine(about);
  return tube(Array.from({ length: sides }, (_, k) => [R * Math.cos((k / sides) * 2 * Math.PI), 0, R * Math.sin((k / sides) * 2 * Math.PI)]), r, { sides: tubes, closed: true });
}

/** A flat shape ([x, y] corners, against the clock) given a thickness along z, from 0 to `deep`, its edges cut by `r`. */
export function plate(corners, deep, r = 0) {
  const position = [], normal = [], index = [];
  const area = corners.reduce((sum, [x, y], i) => { const [u, w] = corners[(i + 1) % corners.length]; return sum + x * w - u * y; }, 0);
  const list = area < 0 ? [...corners].reverse() : corners;
  const n = list.length;
  const inner = r ? list.map((p, i) => {
    const [a, c] = [list[(i - 1 + n) % n], list[(i + 1) % n]];
    const u = unit([p[0] - a[0], p[1] - a[1], 0]), w = unit([c[0] - p[0], c[1] - p[1], 0]);
    const m = unit([-u[1] - w[1], u[0] + w[0], 0]);
    const l = r / Math.max(0.35, m[0] * -u[1] + m[1] * u[0]);
    return [p[0] + m[0] * l, p[1] + m[1] * l];
  }) : list;
  const quad = (a, b, c, d) => {
    const w = unit(cross(sub(b, a), sub(c, a))), first = position.length / 3;
    for (const p of [a, b, c, d]) { position.push(...p); normal.push(...w); }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    quad([...list[i], 0], [...list[j], 0], [...list[j], deep - r], [...list[i], deep - r]);
    if (r) quad([...list[i], deep - r], [...list[j], deep - r], [...inner[j], deep], [...inner[i], deep]);
  }
  const ears = triangles(inner);
  for (const [z, w, set] of [[deep, 1, inner], [0, -1, list]]) {
    const first = position.length / 3;
    for (const p of set) { position.push(p[0], p[1], z); normal.push(0, 0, w); }
    for (const [a, b, c] of ears) index.push(first + a, first + (w > 0 ? b : c), first + (w > 0 ? c : b));
  }
  return { position, normal, index };
}

/** A many-cornered flat shape in triangles, by cutting its ears. */
function triangles(points) {
  const left = points.map((_, k) => k), out = [];
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = points.length * points.length;
  while (left.length > 3 && guard > 0) {
    guard -= 1;
    let cutOne = false;
    for (let i = 0; i < left.length; i += 1) {
      const [a, b, c] = [left[(i - 1 + left.length) % left.length], left[i], left[(i + 1) % left.length]];
      const [p, q, r] = [points[a], points[b], points[c]];
      if (area(p, q, r) <= 1e-12) continue;
      if (left.some((k) => k !== a && k !== b && k !== c && area(p, q, points[k]) >= 0 && area(q, r, points[k]) >= 0 && area(r, p, points[k]) >= 0)) continue;
      out.push([a, b, c]);
      left.splice(i, 1);
      cutOne = true;
      break;
    }
    if (!cutOne) break;
  }
  if (left.length === 3) out.push([...left]);
  return out;
}

/** A coil about the y axis, from 0 to 1 high: `turns` of it, `R` round, `r` thick. */
export function coil(R, r, { turns = 5, each = 12, sides = 6 } = {}) {
  const n = turns * each;
  return tube(Array.from({ length: n + 1 }, (_, k) => { const t = (k / each) * 2 * Math.PI; return [R * Math.cos(t), k / n, R * Math.sin(t)]; }), r, { sides });
}

/** A part of `surface` over `cols` and `rows` where `outside` is below nothing. */
export const piece = (surface, cols, rows, outside, more) => cut(gridOf(surface, cols, rows), outside, more);
