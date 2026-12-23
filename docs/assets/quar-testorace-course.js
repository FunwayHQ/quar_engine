/**
 * TestoRace's four tracks, as the race and the drawing both read them: where
 * each one goes, and the ground it is made of (a grid of heights, with its
 * ramps, banks, bumps, mud and ice), the old cars set out to be driven over,
 * and what lies about to be picked up. Numbers only, no Three.js: Node runs
 * it.
 *
 * Metres at the arena's own size, its middle at the origin on the ground: x
 * to the right, y up, z towards the one who watches. Along a track `s` is how
 * far round it, `d` how far to the left of its middle.
 */

/** The ground inside the wall: half its width and depth, and how round its corners are. */
export const FIELD = { x: 0.47, z: 0.3, corner: 0.13 };
/** Half the width of the way driven, where a track does not say its own. */
export const HALF_WIDTH = 0.05;
/** One of the old cars to drive over: half its length and width, and its height. */
export const CAR = { long: 0.0235, wide: 0.0106, high: 0.0145 };
/** How far a car goes down under the wheels, of its height. */
export const FLAT = 0.6;

/** The grid of heights: how far apart. */
export const CELL = 0.004;
const SAMPLE = 0.004;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** A value between 0 and 1 for a place, the same each time. */
const speck = (x, z) => { const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return v - Math.floor(v); };
/** Rolling noise, -1 to 1, about 1 unit from hill to hill. */
export function rolling(x, z) {
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [smooth(0, 1, x - i), smooth(0, 1, z - j)];
  const a = speck(i, j) * (1 - u) + speck(i + 1, j) * u;
  const b = speck(i, j + 1) * (1 - u) + speck(i + 1, j + 1) * u;
  return (a * (1 - v) + b * v) * 2 - 1;
}

/**
 * The tracks. `corners`: the way as a polygon, `[x, z, how round]`. `start`
 * is where the line is. The rest is set out by where it is nearest to:
 *
 * - `jumps`: a ramp up, a gap and a ramp down: `gap` from lip to lip, `high`, `run` of each ramp; `cars` how many stand in the gap.
 * - `tables`: up, level, down. `whoops`: bumps, `many` of them, `apart`.
 * - `rows`: cars in a row on the level, to drive over.
 * - `mud`, `ice`: `[x, z, half along, half across]` along the way.
 * - `finds`: what lies on the way: 'nitro' or 'repair', `d` to the left.
 */
export const TRACKS = {
  dust: {
    name: 'Dustbowl',
    words: 'Dry dirt, and a jump over a row of old cars.',
    ground: 'dust',
    corners: [[-0.4, 0.222, 0.11], [0.4, 0.222, 0.11], [0.4, -0.222, 0.11], [0.155, -0.222, 0.1], [0.155, 0, 0.1], [-0.155, 0, 0.1], [-0.155, -0.222, 0.1], [-0.4, -0.222, 0.11]],
    start: [-0.18, 0.222],
    jumps: [{ x: 0.105, z: 0.222, gap: 0.12, high: 0.029, run: 0.105, cars: 5 }],
    tables: [{ x: -0.4, z: 0, long: 0.05, high: 0.016, run: 0.075 }],
    whoops: [{ x: 0.4, z: 0, many: 4, apart: 0.052, high: 0.0065 }],
    rows: [{ x: 0, z: 0, cars: 3 }],
    finds: [{ x: 0.4, z: 0.1, d: 0.02, what: 'nitro' }, { x: 0.29, z: -0.222, d: -0.02, what: 'nitro' }, { x: -0.155, z: -0.11, d: 0, what: 'repair' }, { x: -0.4, z: -0.12, d: 0.02, what: 'nitro' }],
  },
  cross: {
    name: 'Crossfire',
    words: 'A figure of eight: everyone jumps over the same crossing.',
    ground: 'ember',
    corners: [[-0.4, 0.222, 0.12], [-0.2, 0.222, 0.12], [0.2, -0.222, 0.12], [0.4, -0.222, 0.12], [0.4, 0.222, 0.12], [0.2, 0.222, 0.12], [-0.2, -0.222, 0.12], [-0.4, -0.222, 0.12]],
    start: [-0.4, 0.05],
    jumps: [{ x: 0, z: 0, gap: 0.135, high: 0.032, run: 0.1, cars: 0 }, { x: 0, z: 0, gap: 0.135, high: 0.032, run: 0.1, cars: 0, second: true }],
    tables: [],
    whoops: [],
    rows: [{ x: 0.4, z: 0, cars: 4 }],
    finds: [{ x: 0.3, z: -0.222, d: 0.015, what: 'nitro' }, { x: 0.4, z: 0.13, d: -0.02, what: 'nitro' }, { x: 0.3, z: 0.222, d: 0.015, what: 'repair' }, { x: -0.3, z: -0.222, d: -0.015, what: 'nitro' }],
  },
  mud: {
    name: 'Mudslinger',
    words: 'A long horseshoe with tight turns, through deep mud.',
    ground: 'mud',
    half: 0.046,
    corners: [[-0.405, 0.23, 0.12], [0.405, 0.23, 0.0755], [0.405, 0.078, 0.0755], [-0.215, 0.078, 0.0775], [-0.215, -0.078, 0.0775], [0.405, -0.078, 0.0755], [0.405, -0.23, 0.0755], [-0.405, -0.23, 0.12]],
    start: [-0.2, 0.23],
    jumps: [{ x: 0.09, z: -0.23, gap: 0.12, high: 0.029, run: 0.105, cars: 5 }],
    tables: [{ x: 0.12, z: 0.078, long: 0.05, high: 0.017, run: 0.08 }],
    whoops: [{ x: 0.13, z: -0.078, many: 4, apart: 0.055, high: 0.006 }],
    rows: [],
    mud: [[0.1, 0.23, 0.085, 0.05], [-0.405, 0, 0.07, 0.05], [-0.1, 0.078, 0.05, 0.045]],
    finds: [{ x: 0.26, z: 0.23, d: -0.018, what: 'nitro' }, { x: -0.215, z: 0, d: 0, what: 'repair' }, { x: 0.29, z: -0.078, d: 0.016, what: 'nitro' }, { x: -0.18, z: -0.23, d: 0.016, what: 'nitro' }],
  },
  snow: {
    name: 'Cold Crush',
    words: 'Snow and ice, round a frozen pond, with the longest jump.',
    ground: 'snow',
    corners: [[-0.4, 0.222, 0.12], [-0.165, 0.222, 0.1], [0.02, -0.005, 0.1], [0.205, 0.222, 0.1], [0.4, 0.222, 0.1], [0.4, -0.222, 0.13], [-0.4, -0.222, 0.13]],
    start: [-0.4, -0.02],
    jumps: [{ x: 0.0, z: -0.222, gap: 0.132, high: 0.034, run: 0.115, cars: 5 }],
    tables: [],
    whoops: [{ x: 0.4, z: -0.02, many: 3, apart: 0.06, high: 0.006 }],
    rows: [{ x: -0.28, z: 0.222, cars: 2 }],
    ice: [[0.02, 0.05, 0.1, 0.055], [-0.4, -0.12, 0.05, 0.05]],
    finds: [{ x: -0.09, z: 0.13, d: 0.015, what: 'nitro' }, { x: 0.13, z: 0.13, d: 0, what: 'repair' }, { x: 0.4, z: 0.1, d: -0.02, what: 'nitro' }, { x: -0.24, z: -0.222, d: 0.015, what: 'nitro' }],
  },
};

/** How far a place is outside the wall's foot (negative inside), and which way out is. */
export function outside(x, z) {
  const [ax, az] = [Math.abs(x) - (FIELD.x - FIELD.corner), Math.abs(z) - (FIELD.z - FIELD.corner)];
  const [sx, sz] = [x < 0 ? -1 : 1, z < 0 ? -1 : 1];
  if (ax > 0 && az > 0) {
    const far = Math.hypot(ax, az) || 1e-9;
    return { by: far - FIELD.corner, nx: (sx * ax) / far, nz: (sz * az) / far };
  }
  return ax > az ? { by: ax - FIELD.corner, nx: sx, nz: 0 } : { by: az - FIELD.corner, nx: 0, nz: sz };
}

/** One track: its way, its ground, its cars and what lies on it. */
export class Course {
  constructor(track = TRACKS.dust) {
    this.track = track;
    this.half = track.half ?? HALF_WIDTH;
    this.walk(track.corners);
    this.startAt = this.nearest(...track.start).s;
    // `s` counts from the start line.
    this.turnTo(this.startAt);
    this.setOut();
    this.shape();
    this.reset();
  }

  /** The way round: straight from corner to corner, an arc at each, its bend eased in and out. */
  walk(corners) {
    const n = corners.length;
    const arcs = corners.map(([x, z, r], i) => {
      const [px, pz] = corners[(i + n - 1) % n];
      const [qx, qz] = corners[(i + 1) % n];
      const [ax, az, bx, bz] = [x - px, z - pz, qx - x, qz - z];
      const [la, lb] = [Math.hypot(ax, az), Math.hypot(bx, bz)];
      const [a, b] = [[ax / la, az / la], [bx / lb, bz / lb]];
      const turn = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
      const cut = r * Math.tan(Math.abs(turn) / 2);
      return { x, z, r, a, b, turn, cut };
    });
    const points = [];
    const put = (x, z) => points.push([x, z]);
    arcs.forEach((arc, i) => {
      const next = arcs[(i + 1) % n];
      const side = Math.sign(arc.turn);
      const from = [arc.x - arc.a[0] * arc.cut, arc.z - arc.a[1] * arc.cut];
      const middle = [from[0] - arc.a[1] * side * arc.r, from[1] + arc.a[0] * side * arc.r];
      const steps = Math.ceil((Math.abs(arc.turn) * arc.r) / 0.002);
      for (let k = 0; k < steps; k += 1) {
        const t = (k / steps) * arc.turn;
        const [ox, oz] = [from[0] - middle[0], from[1] - middle[1]];
        put(middle[0] + ox * Math.cos(t) - oz * Math.sin(t), middle[1] + ox * Math.sin(t) + oz * Math.cos(t));
      }
      const [ax, az] = [arc.x + arc.b[0] * arc.cut, arc.z + arc.b[1] * arc.cut];
      const [bx, bz] = [next.x - next.a[0] * next.cut, next.z - next.a[1] * next.cut];
      const long = Math.max(0, (bx - ax) * arc.b[0] + (bz - az) * arc.b[1]);
      const many = Math.max(1, Math.round(long / 0.002));
      for (let k = 0; k < many; k += 1) put(ax + ((bx - ax) * k) / many, az + ((bz - az) * k) / many);
    });
    // The bend eased: each place the mean of those 2.4 cm before and after it.
    const m = points.length;
    const eased = points.map((_, i) => {
      let [x, z] = [0, 0];
      for (let k = -12; k <= 12; k += 1) { const p = points[(i + k + m) % m]; x += p[0]; z += p[1]; }
      return [x / 25, z / 25];
    });
    let long = 0;
    const far = eased.map((p, i) => { const q = eased[(i + 1) % m]; const at = long; long += Math.hypot(q[0] - p[0], q[1] - p[1]); return at; });
    this.count = Math.round(long / SAMPLE);
    this.length = long;
    this.step = long / this.count;
    this.samples = [];
    let j = 0;
    for (let i = 0; i < this.count; i += 1) {
      const s = i * this.step;
      while (j + 1 < m && far[j + 1] <= s) j += 1;
      const [p, q] = [eased[j], eased[(j + 1) % m]];
      const f = (s - far[j]) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1);
      this.samples.push({ s, x: p[0] + (q[0] - p[0]) * f, z: p[1] + (q[1] - p[1]) * f });
    }
    const at = (i) => this.samples[(i + this.count) % this.count];
    this.samples.forEach((q, i) => {
      const [a, b] = [at(i - 1), at(i + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      q.tx = (b.x - a.x) / l;
      q.tz = (b.z - a.z) / l;
      // To its left, seen from above.
      q.lx = q.tz;
      q.lz = -q.tx;
    });
    this.samples.forEach((q, i) => {
      const [a, b] = [at(i - 3), at(i + 3)];
      // How sharply it bends to the left, 1/metres.
      q.bend = Math.atan2(a.tz * b.tx - a.tx * b.tz, a.tx * b.tx + a.tz * b.tz) / (6 * this.step);
    });
  }

  /** The way counted from `s` on. */
  turnTo(s) {
    const first = Math.round(s / this.step) % this.count;
    this.samples = [...this.samples.slice(first), ...this.samples.slice(0, first)];
    this.samples.forEach((q, i) => { q.s = i * this.step; });
  }

  wrap(s) { return ((s % this.length) + this.length) % this.length; }

  /** How far from `a` to `b` along the way, the shorter way round. */
  apart(a, b) { const far = this.wrap(b - a); return far > this.length / 2 ? far - this.length : far; }

  /** The way at `s`: where, which way on, which way is left, how it bends. */
  at(s) {
    const f = this.wrap(s) / this.step;
    const i = Math.floor(f) % this.count;
    const [a, b, t] = [this.samples[i], this.samples[(i + 1) % this.count], f - Math.floor(f)];
    const mix = (k) => a[k] + (b[k] - a[k]) * t;
    return { x: mix('x'), z: mix('z'), tx: mix('tx'), tz: mix('tz'), lx: mix('lx'), lz: mix('lz'), bend: mix('bend') };
  }

  /** The nearest place of the way: within `reach` of `near` along it, or anywhere. */
  nearest(x, z, near = null, reach = 0.25) {
    const { count, step, samples } = this;
    const middle = near === null ? 0 : Math.round(this.wrap(near) / step);
    const many = near === null ? count >> 1 : Math.ceil(reach / step);
    let best = null;
    for (let k = -many; k <= many; k += 1) {
      const q = samples[(middle + k + count * 2) % count];
      const far = (q.x - x) ** 2 + (q.z - z) ** 2;
      if (!best || far < best.far) best = { far, q };
    }
    const { q } = best;
    const on = (x - q.x) * q.tx + (z - q.z) * q.tz;
    return { s: this.wrap(q.s + on), d: (x - q.x) * q.lx + (z - q.z) * q.lz, far: Math.sqrt(best.far) };
  }

  /** Where everything on the track comes along it. */
  setOut() {
    const { track } = this;
    const nearTo = (one) => {
      if (!one.second) return this.nearest(one.x, one.z).s;
      // The other time the way passes there.
      const first = this.nearest(one.x, one.z).s;
      return this.samples.filter((q) => Math.abs(this.apart(q.s, first)) > 0.4).reduce((best, q) => (Math.hypot(q.x - one.x, q.z - one.z) < best.far ? { far: Math.hypot(q.x - one.x, q.z - one.z), s: q.s } : best), { far: 9, s: 0 }).s;
    };
    this.jumps = track.jumps.map((one) => { const s = nearTo(one); return { ...one, s, from: s - one.gap / 2 - one.run, lip: s - one.gap / 2, lands: s + one.gap / 2, to: s + one.gap / 2 + one.run }; });
    this.tables = track.tables.map((one) => ({ ...one, s: nearTo(one) }));
    this.whoops = track.whoops.map((one) => ({ ...one, s: nearTo(one) }));
    this.pools = [...(track.mud ?? []).map((p) => ['mud', p]), ...(track.ice ?? []).map((p) => ['ice', p])].map(([kind, [x, z, along, across]]) => ({ kind, s: this.nearest(x, z).s, along, across }));
    this.finds = track.finds.map((one, id) => {
      const { s } = this.nearest(one.x, one.z);
      const q = this.at(s);
      return { id, what: one.what, s, d: one.d, x: q.x + q.lx * one.d, z: q.z + q.lz * one.d, gone: 0 };
    });
    const row = (s, many) => Array.from({ length: many }, (_, k) => {
      const q = this.at(s + (k - (many - 1) / 2) * CAR.wide * 2.12);
      const id = Math.round(s * 1000) + k * 7;
      const off = (speck(id, 3) - 0.5) * 0.006;
      // Across the way, one now and then the other way round, and none quite straight.
      const heading = Math.atan2(-q.lz, q.lx) + (speck(id, 5) > 0.5 ? Math.PI : 0) + (speck(id, 9) - 0.5) * 0.14;
      return { x: q.x + q.lx * off, z: q.z + q.lz * off, heading, look: Math.floor(speck(id, 13) * 997), crush: 0, floor: 0 };
    });
    this.rowsAt = track.rows.map((one) => ({ s: this.nearest(one.x, one.z).s, half: one.cars * CAR.wide * 1.06 }));
    this.cars = [...this.jumps.flatMap((one) => (one.cars ? row(one.s, one.cars) : [])), ...track.rows.flatMap((one) => row(this.nearest(one.x, one.z).s, one.cars))];
    this.cars.forEach((car, id) => { car.id = id; car.cos = Math.cos(car.heading); car.sin = Math.sin(car.heading); });
  }

  /** How high the ramps and bumps make the way at `s`. */
  rise(s) {
    let y = 0;
    for (const one of this.jumps) {
      const up = this.apart(one.from, s);
      const down = this.apart(s, one.to);
      if (up > 0 && up <= one.run) y = Math.max(y, one.high * (up / one.run) ** 1.7);
      else if (up > one.run && up < one.run + 0.006) y = Math.max(y, one.high * (1 - (up - one.run) / 0.006));
      // Down again more gently; its near face can be climbed by one that came short.
      if (down > 0 && down <= one.run) y = Math.max(y, one.high * 0.92 * smooth(0, 1, down / one.run));
      else if (down > one.run && down < one.run + 0.03) y = Math.max(y, one.high * 0.92 * (1 - (down - one.run) / 0.03));
    }
    for (const one of this.tables) {
      const far = Math.abs(this.apart(one.s, s)) - one.long / 2;
      if (far < one.run) y = Math.max(y, one.high * (1 - smooth(0, one.run, Math.max(0, far))));
    }
    // A little earth pushed up to a row of cars on either side.
    for (const one of this.rowsAt) {
      const far = Math.abs(this.apart(one.s, s)) - one.half;
      if (far > 0 && far < 0.05) y = Math.max(y, 0.0085 * (1 - smooth(0.004, 0.05, far)) * smooth(-0.004, 0.003, far));
    }
    for (const one of this.whoops) {
      const from = this.apart(one.s, s) + (one.many * one.apart) / 2;
      if (from > 0 && from < one.many * one.apart) y = Math.max(y, one.high * (0.5 - 0.5 * Math.cos((from / one.apart) * Math.PI * 2)));
    }
    return y;
  }

  /** The ground: heights on a grid, and what it is there (`kind`: 0 the way, 1 loose, 2 mud, 3 ice). */
  shape() {
    const { half } = this;
    const [wide, deep] = [Math.round((FIELD.x * 2 + 0.024) / CELL), Math.round((FIELD.z * 2 + 0.024) / CELL)];
    Object.assign(this, { wide: wide + 1, deep: deep + 1, x0: (-wide * CELL) / 2, z0: (-deep * CELL) / 2 });
    const size = this.wide * this.deep;
    this.height = new Float32Array(size);
    this.kind = new Uint8Array(size);
    /** How far from the middle of the way (metres, never less than 0), and how far along: for the paint. */
    this.off = new Float32Array(size);
    this.along = new Float32Array(size);
    const rises = this.samples.map((q) => this.rise(q.s));
    // The nearest place of the way for each: every fourth first, then those about the best.
    for (let j = 0; j < this.deep; j += 1) {
      const z = this.z0 + j * CELL;
      for (let i = 0; i < this.wide; i += 1) {
        const x = this.x0 + i * CELL;
        const k = j * this.wide + i;
        let [best, far] = [0, 1e9];
        for (let m = 0; m < this.count; m += 4) { const q = this.samples[m]; const f = (q.x - x) ** 2 + (q.z - z) ** 2; if (f < far) { far = f; best = m; } }
        for (let m = best - 3; m <= best + 3; m += 1) { const n = (m + this.count) % this.count; const q = this.samples[n]; const f = (q.x - x) ** 2 + (q.z - z) ** 2; if (f < far) { far = f; best = n; } }
        const q = this.samples[best];
        const d = (x - q.x) * q.lx + (z - q.z) * q.lz;
        const off = Math.sqrt(far);
        this.off[k] = off;
        this.along[k] = q.s;
        const on = 1 - smooth(half, half + 0.014, off);
        // Banked up towards the outside of a bend, and heaped beside the way.
        const bank = clamp(-q.bend * d, -0.4, 0.75) * 0.0165 * (1 - smooth(half + 0.02, half + 0.06, off));
        const out = outside(x, z).by;
        const heap = smooth(half - 0.004, half + 0.022, off) * (0.0085 + 0.0035 * rolling(x * 26, z * 26)) * (1 - 0.75 * smooth(-0.02, 0.002, out));
        const mound = smooth(half + 0.035, half + 0.1, off) * 0.012;
        const grain = 0.0007 * rolling(x * 90, z * 90) + 0.0006 * rolling(x * 41 + 9, z * 41);
        let y = rises[best] * on + bank + heap + mound + grain;
        let kind = off > half + 0.006 ? 1 : 0;
        for (const pool of this.pools) {
          const [a, b] = [Math.abs(this.apart(pool.s, q.s)) / pool.along, Math.abs(d) / pool.across];
          const edge = Math.hypot(a, b) + 0.16 * rolling(x * 45 + 4, z * 45);
          if (off > half + 0.02 || edge > 1.15) continue;
          if (pool.kind === 'mud') y -= 0.0048 * (1 - smooth(0.7, 1.15, edge));
          else y -= (y - 0.0004) * (1 - smooth(0.75, 1.15, edge));
          if (edge < 1) kind = pool.kind === 'mud' ? 2 : 3;
        }
        this.height[k] = y;
        this.kind[k] = kind;
      }
    }
    for (const car of this.cars) car.floor = this.heightAt(car.x, car.z);
    for (const find of this.finds) find.y = this.heightAt(find.x, find.z);
  }

  /** The cars as they were set out, and everything to be found again. */
  reset() {
    for (const car of this.cars) car.crush = 0;
    for (const find of this.finds) find.gone = 0;
  }

  heightAt(x, z) {
    const [fx, fz] = [clamp((x - this.x0) / CELL, 0, this.wide - 1.001), clamp((z - this.z0) / CELL, 0, this.deep - 1.001)];
    const [i, j] = [Math.floor(fx), Math.floor(fz)];
    const [u, v] = [fx - i, fz - j];
    const k = j * this.wide + i;
    const h = this.height;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + this.wide] * (1 - u) + h[k + this.wide + 1] * u) * v;
  }

  kindAt(x, z) {
    const i = clamp(Math.round((x - this.x0) / CELL), 0, this.wide - 1);
    const j = clamp(Math.round((z - this.z0) / CELL), 0, this.deep - 1);
    return this.kind[j * this.wide + i];
  }

  /** Which way the ground faces. */
  facing(x, z, reach = 0.005) {
    const dx = (this.heightAt(x + reach, z) - this.heightAt(x - reach, z)) / (2 * reach);
    const dz = (this.heightAt(x, z + reach) - this.heightAt(x, z - reach)) / (2 * reach);
    const l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  }

  /** The car that stands at a place, and how high its top is there; or null. */
  carAt(x, z) {
    for (const car of this.cars) {
      const [dx, dz] = [x - car.x, z - car.z];
      if (Math.abs(dx) > 0.03 || Math.abs(dz) > 0.03) continue;
      const along = dx * car.cos - dz * car.sin;
      const across = dx * car.sin + dz * car.cos;
      if (Math.abs(along) > CAR.long || Math.abs(across) > CAR.wide) continue;
      // (Round at its sides: a wheel climbs it.)
      return { car, top: car.floor + carTop(along / CAR.long, car.crush) * (1 - 0.4 * (across / CAR.wide) ** 4) };
    }
    return null;
  }

  /** The outline of the arena's ground, for the ring to aim with and the buttons' small pictures. */
  outline(many = 96) {
    return Array.from({ length: many }, (_, k) => {
      const a = (k / many) * Math.PI * 2;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      // Out from the middle until it meets the wall.
      let [low, high] = [0, 1];
      for (let i = 0; i < 24; i += 1) { const m = (low + high) / 2; if (outside(x * m, z * m).by < 0) low = m; else high = m; }
      return [x * low, z * low];
    });
  }
}

/** How high an old car is at a share of its half length (its nose at 1), as far down as it has been driven. */
export function carTop(along, crush) {
  const bonnet = 0.6;
  const cabin = smooth(-0.78, -0.42, along) * (1 - smooth(0.16, 0.5, along));
  return CAR.high * (bonnet + (1 - bonnet) * cabin) * (1 - FLAT * crush * (0.7 + 0.3 * cabin));
}
