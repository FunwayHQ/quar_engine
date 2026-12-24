/**
 * Bangerdome's four arenas, as the bout and the drawing both read them: the
 * ground (a grid of heights with its ramps, decks and slopes), what stands
 * fast on it, what can be knocked over, where everyone begins, what is
 * picked up where, and what each has of its own: a crane, edges to fall
 * from, a clock tower, lava that rises. Numbers only, no Three.js: Node runs
 * it.
 *
 * Metres at the dome's own size, its middle at the origin on its floor: x to
 * the right, y up, z towards the one who watches.
 */
import { CAR, carTop, rolling } from './quar-testorace-course.js?v=fb23723d5e';
import { FIRM, LOOSE, SLICK } from './quar-bangerdome-drive.js?v=a152df3aa7';

export { CAR, FIRM, LOOSE, SLICK, rolling };

/** The floor inside the dome's wall: half its width and depth, and how round its corners are. */
export const RING = { x: 0.47, z: 0.37, corner: 0.25 };
/** The grid of heights: how far apart. */
export const CELL = 0.005;
/** The squares the others find their way by. */
const SQUARE = 0.02;
/** How long a pick-up is gone. */
export const FIND_BACK_S = 9;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
/** How far a place is outside the wall's foot (negative inside), and which way out is. */
export function outside(x, z) {
  const [ax, az] = [Math.abs(x) - (RING.x - RING.corner), Math.abs(z) - (RING.z - RING.corner)];
  const [sx, sz] = [x < 0 ? -1 : 1, z < 0 ? -1 : 1];
  if (ax > 0 && az > 0) { const far = Math.hypot(ax, az) || 1e-9; return { by: far - RING.corner, nx: (sx * ax) / far, nz: (sz * az) / far }; }
  return ax > az ? { by: ax - RING.corner, nx: sx, nz: 0 } : { by: az - RING.corner, nx: 0, nz: sz };
}

/**
 * What can be knocked over or about. `r` how wide it is where it is hit,
 * `high`, `heavy` against a vehicle's 1, `holds` how hard a blow it stands
 * (m/s). `falls`: it topples whole and lies there; `bursts`: it goes to
 * pieces; else it is pushed and rolls. A barrier is `wide` to either side
 * along its turn; it `wears` out after so many blows or `breaks` at one, and
 * is put up again after `back` seconds.
 */
export const THINGS = {
  lamp: { r: 0.0035, high: 0.062, holds: 0.05, falls: true },
  stall: { r: 0.02, high: 0.032, holds: 0.06, bursts: true },
  table: { r: 0.011, high: 0.026, holds: 0.03, bursts: true },
  phone: { r: 0.0085, high: 0.032, heavy: 0.25, holds: 0.08, falls: true },
  bench: { r: 0.01, high: 0.01, heavy: 0.1 },
  barrel: { r: 0.0068, high: 0.0125, heavy: 0.16 },
  tyre: { r: 0.0105, high: 0.02, heavy: 0.12 },
  cone: { r: 0.0042, high: 0.01, heavy: 0.03 },
  crate: { r: 0.0085, high: 0.014, holds: 0.09, bursts: true },
  post: { r: 0.0025, wide: 0.0285, high: 0.038, holds: 0.24, wears: 4, breaks: 0.46, bursts: true, back: 9 },
  palm: { r: 0.0045, high: 0.062, holds: 0.1, falls: true },
  tower: { r: 0.03, high: 0.17, holds: 0.14, falls: true, takes: 5 },
  fountain: { r: 0.036, high: 0.03, holds: 0.15, takes: 4, bursts: true },
};

/**
 * The four. `ground` gives a height and what it is there; `things` `[type, x,
 * z, turn]`; `solids` rounds that nothing moves, `[x, z, r, high]`; `cliffs`
 * upright sides, `[x1, z1, x2, z2, foot, top]`, their higher side to the
 * left on the way; `starts` `[x, z]`, faced to the middle; `finds` places.
 */
export const ARENAS = {
  heap: {
    name: 'The Heap',
    words: 'A bowl of scrap. Do not stop under the crane.',
    mood: 'rust',
    ground(x, z) {
      const out = outside(x, z).by;
      let y = 0.024 * smooth(-0.13, 0.005, out) ** 1.4 + 0.0006 * rolling(x * 80, z * 80);
      // Two ramps that face each other over a row of cars, a mound, and a table to land on.
      const ramp = (cx, cz, turn, long, half, high) => {
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const [a, d] = [(x - cx) * c - (z - cz) * s, (x - cx) * s + (z - cz) * c];
        const side = 1 - smooth(half - 0.004, half + 0.018, Math.abs(d));
        const up = a < 0 ? smooth(-long, 0, a) * clamp((a + long) / long, 0, 1) : a < 0.007 ? 1 - a / 0.007 : 0;
        return high * up * side;
      };
      y = Math.max(y, ramp(-0.055, 0.03, 0, 0.09, 0.032, 0.026), ramp(0.055, 0.03, Math.PI, 0.09, 0.032, 0.026));
      const mound = (cx, cz, r, high) => high * smooth(r, r * 0.12, Math.hypot(x - cx, z - cz));
      y = Math.max(y, mound(-0.25, -0.16, 0.1, 0.034), mound(0.265, -0.15, 0.1, 0.034), mound(0.02, 0.255, 0.075, 0.022));
      const loose = Math.hypot(x, z * 1.2) > 0.24 || rolling(x * 14 + 3, z * 14) > 0.35;
      return [y, loose ? LOOSE : FIRM];
    },
    cars: [[-0.021, 0.012, 1.5], [0.0, 0.03, 1.62], [0.022, 0.02, 1.52], [-0.02, 0.055, 1.6], [0.021, 0.058, 1.48], [-0.16, 0.2, 0.5], [0.19, 0.19, 2.4], [0.0, -0.21, 0.1]],
    things: [
      ['barrel', -0.1, -0.09], ['barrel', -0.112, -0.078], ['barrel', -0.092, -0.074], ['barrel', 0.12, 0.13], ['barrel', 0.133, 0.122],
      ['tyre', 0.1, -0.1], ['tyre', 0.123, -0.1], ['tyre', 0.111, -0.08], ['tyre', -0.33, 0.06], ['tyre', -0.33, 0.085], ['tyre', 0.345, 0.05], ['tyre', 0.345, 0.075],
      ['crate', -0.06, 0.165], ['crate', -0.041, 0.168], ['crate', -0.05, -0.15], ['barrel', 0.2, 0.02], ['barrel', -0.2, 0.0],
    ],
    crane: { mast: [-0.43, -0.335], reach: [[-0.16, 0.09], [0.0, -0.1], [0.17, 0.08], [0.24, -0.03], [-0.24, -0.02]] },
    finds: [[-0.16, 0.09], [0.17, 0.08], [0, -0.1], [-0.25, -0.16], [0.265, -0.15], [0, 0.255], [-0.36, -0.02], [0.36, -0.03]],
  },

  deck: {
    name: 'Top Deck',
    words: 'Three levels, and no way to the street but down.',
    mood: 'city',
    decks: [
      // The high one at the back, the middle one on the left, the low one before them: [cx, cz, half x, half z, high].
      { at: [0.135, -0.105], half: [0.265, 0.195], high: 0.106 }, { at: [-0.265, -0.105], half: [0.135, 0.195], high: 0.072 }, { at: [0, 0.195], half: [0.4, 0.105], high: 0.036 },
    ],
    ramps: [
      // [axis, from, to, across from, across to, height at from, height at to]
      ['z', 0.21, 0.09, -0.385, -0.295, 0.036, 0.072], ['x', -0.19, -0.075, -0.285, -0.195, 0.072, 0.106], ['z', 0.045, 0.245, 0.29, 0.385, 0.106, 0.036],
    ],
    ground(x, z) {
      let y = 0;
      for (const { at, half, high } of ARENAS.deck.decks) if (Math.abs(x - at[0]) <= half[0] && Math.abs(z - at[1]) <= half[1]) y = Math.max(y, high);
      for (const [axis, from, to, a, b, ya, yb] of ARENAS.deck.ramps) {
        const [along, across] = axis === 'x' ? [x, z] : [z, x];
        const t = (along - from) / (to - from);
        if (across >= a && across <= b && t >= 0 && t <= 1) y = lerp(ya, yb, t);
      }
      return [y, FIRM];
    },
    cliffs: [
      // Round the outside; then between the levels, but where a ramp is.
      [-0.4, 0.3, -0.4, 0.09, 0, 0.036], [-0.4, 0.09, -0.4, -0.3, 0, 0.072], [-0.4, -0.3, -0.13, -0.3, 0, 0.072], [-0.13, -0.3, 0.4, -0.3, 0, 0.106],
      [0.4, -0.3, 0.4, 0.09, 0, 0.106], [0.4, 0.09, 0.4, 0.3, 0, 0.036], [0.4, 0.3, -0.4, 0.3, 0, 0.036],
      [-0.295, 0.09, -0.13, 0.09, 0.036, 0.072, true], [-0.4, 0.09, -0.385, 0.09, 0.036, 0.072, true], [-0.13, 0.09, 0.29, 0.09, 0.036, 0.106, true], [0.385, 0.09, 0.4, 0.09, 0.036, 0.106, true],
      [-0.13, -0.195, -0.13, 0.09, 0.072, 0.106, 'left'],
    ],
    cars: [],
    things: [
      // Barriers all round: they hold until they are hit hard.
      ...[0.292, -0.292].flatMap((z) => Array.from({ length: 14 }, (_, k) => ['post', -0.3705 + k * 0.057, z])),
      ...[-0.392, 0.392].flatMap((x) => Array.from({ length: 10 }, (_, k) => ['post', x, -0.2565 + k * 0.057, Math.PI / 2])),
      ['cone', 0.06, 0.13], ['cone', 0.09, 0.13], ['cone', 0.12, 0.13], ['lamp', 0.0, 0.265], ['lamp', -0.36, -0.27], ['lamp', 0.36, -0.27], ['lamp', -0.01, -0.02],
      ['crate', 0.2, -0.24], ['crate', 0.218, -0.236], ['barrel', -0.18, -0.06], ['barrel', -0.17, -0.045], ['cone', -0.25, 0.02], ['cone', 0.05, -0.12],
    ],
    finds: [[-0.24, 0.2], [0.09, 0.2], [-0.26, -0.2], [-0.3, -0.04], [0.0, -0.13], [0.2, -0.2], [0.17, -0.02], [0.23, 0.26]],
  },

  town: {
    name: 'Toppleton',
    words: 'Such a pretty square. It was.',
    mood: 'town',
    ground(x, z) {
      const out = outside(x, z).by;
      // A pavement round it, a low step up to the fountain, cobbles.
      const kerb = 0.0028 * smooth(-0.052, -0.046, out);
      const middle = 0.0026 * smooth(0.062, 0.056, Math.hypot(x, z));
      return [Math.max(kerb, middle) + 0.00025 * rolling(x * 240, z * 240), FIRM];
    },
    cars: [],
    things: [
      ['fountain', 0, 0], ['tower', -0.24, -0.2, 0.5],
      ...[[-0.13, -0.08], [0.13, -0.08], [-0.13, 0.1], [0.13, 0.1], [-0.36, 0.05], [0.36, 0.05], [0.07, -0.3], [-0.1, 0.3]].map(([x, z]) => ['lamp', x, z]),
      ['stall', 0.2, -0.2, 0.3], ['stall', 0.265, -0.165, 0.8], ['stall', 0.135, -0.235, 0.1], ['stall', -0.25, 0.19, 2.3], ['stall', -0.19, 0.225, 2.7], ['stall', 0.24, 0.2, 0.9],
      ['table', 0.34, -0.06], ['table', 0.315, -0.02], ['table', 0.36, -0.015], ['table', -0.33, -0.05], ['table', -0.355, -0.015],
      ['bench', 0.075, 0.0, 1.57], ['bench', -0.075, 0.0, 1.57], ['bench', 0.0, 0.08], ['phone', 0.02, -0.235, 0], ['crate', 0.17, 0.235], ['crate', 0.153, 0.24], ['barrel', -0.08, -0.25], ['barrel', -0.093, -0.246], ['cone', 0.05, 0.22],
    ],
    finds: [[-0.2, 0.06], [0.2, 0.02], [0, 0.17], [0, -0.17], [-0.3, 0.12], [0.31, 0.12], [-0.12, -0.27], [0.28, -0.24]],
  },

  volcano: {
    name: 'Mount Grumble',
    words: 'The lava rises. The island does not.',
    mood: 'lava',
    ground(x, z) {
      // The island: beaches that go under first, a shelf round the middle, the mountain with its crater.
      const angle = Math.atan2(z, x);
      const far = Math.hypot(x / 0.44, z / 0.345) * (1 + 0.045 * Math.sin(angle * 3 + 1) + 0.03 * Math.sin(angle * 5 + 2));
      let y = -0.012 + 0.022 * smooth(1.04, 0.86, far) + 0.024 * smooth(0.86, 0.58, far) + 0.02 * smooth(0.55, 0.42, far);
      const r = Math.hypot(x, z * 1.12);
      y += 0.066 * smooth(0.115, 0.04, r) - 0.05 * smooth(0.034, 0.012, r);
      y += (0.0022 * rolling(x * 34, z * 34) + 0.0009 * rolling(x * 90, z * 90)) * smooth(1.02, 0.9, far);
      return [y, r < 0.12 || rolling(x * 11 + 8, z * 11) > 0.45 ? LOOSE : FIRM];
    },
    /** How high the lava stands `t` seconds into a bout that lasts `lasts`. */
    lava: (t, lasts) => 0.0015 + 0.0335 * smooth(0.12, 0.95, t / lasts) + 0.0006 * Math.sin(t * 1.7),
    cars: [],
    things: [
      ...[[-0.33, 0.1], [0.34, 0.08], [-0.3, -0.13], [0.3, -0.15], [0.12, 0.27], [-0.14, 0.26], [0.1, -0.27], [-0.1, -0.28]].map(([x, z]) => ['palm', x, z]),
      ['barrel', -0.2, 0.08], ['barrel', 0.21, -0.06], ['crate', 0.17, 0.13], ['crate', -0.17, -0.13], ['crate', -0.155, -0.142], ['barrel', 0.0, 0.2], ['barrel', 0.012, 0.21],
    ],
    finds: [[-0.18, 0.0], [0.18, 0.02], [0.0, 0.16], [0.02, -0.16], [-0.15, 0.14], [0.15, -0.13], [-0.27, -0.02], [0.27, 0.0]],
  },
};
export const ORDER = ['heap', 'deck', 'town', 'volcano'];

/** One arena, set up. */
export class Ground {
  constructor(id = 'heap') {
    this.id = id;
    this.cell = CELL;
    this.arena = ARENAS[id];
    this.shape();
    this.cliffs = (this.arena.cliffs ?? []).map(([ax, az, bx, bz, foot, top]) => {
      const l = Math.hypot(bx - ax, bz - az);
      return { ax, az, long: l, tx: (bx - ax) / l, tz: (bz - az) / l, foot, top };
    });
    // Which way each looks: down.
    for (const one of this.cliffs) {
      const [x, z] = [one.ax + one.tx * one.long / 2, one.az + one.tz * one.long / 2];
      const [nx, nz] = [one.tz, -one.tx];
      const down = this.heightAt(x + nx * 0.012, z + nz * 0.012) < this.heightAt(x - nx * 0.012, z - nz * 0.012) ? 1 : -1;
      Object.assign(one, { nx: nx * down, nz: nz * down });
    }
    this.cars = this.arena.cars.map(([x, z, heading], k) => ({ id: k, x, z, heading, cos: Math.cos(heading), sin: Math.sin(heading), look: (k * 367) % 997, crush: 0, floor: this.heightAt(x, z) }));
    this.finds = this.arena.finds.map(([x, z], k) => ({ id: k, x, z, y: this.heightAt(x, z), what: null, gone: 0 }));
    this.starts = this.places();
    this.squares();
    this.reset();
  }

  shape() {
    const [wide, deep] = [Math.round((RING.x * 2 + 0.03) / CELL), Math.round((RING.z * 2 + 0.03) / CELL)];
    Object.assign(this, { wide: wide + 1, deep: deep + 1, x0: (-wide * CELL) / 2, z0: (-deep * CELL) / 2 });
    this.height = new Float32Array(this.wide * this.deep);
    this.kind = new Uint8Array(this.wide * this.deep);
    for (let j = 0; j < this.deep; j += 1) {
      for (let i = 0; i < this.wide; i += 1) {
        const [y, kind] = this.arena.ground(this.x0 + i * CELL, this.z0 + j * CELL);
        this.height[j * this.wide + i] = y;
        this.kind[j * this.wide + i] = kind;
      }
    }
  }

  /** As it was before anyone came. */
  reset() {
    for (const car of this.cars) car.crush = 0;
    this.things = this.arena.things.map(([type, x, z, turn = 0], id) => {
      const what = THINGS[type];
      const y = this.heightAt(x, z);
      return { id, type, what, x, z, y, foot: y, turn, v: [0, 0, 0], roll: [0, 0, 0], q: [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)], state: 'stands', took: 0, lean: 0, leans: 0, way: [1, 0], for: 0 };
    });
    this.slicks = [];
    this.lava = this.arena.lava ? this.arena.lava(0, 1) : null;
  }

  /** Eight places round it, as far apart as may be, each on the ground. */
  places() {
    if (this.id === 'deck') return [[-0.2, 0.2], [0.2, 0.18], [-0.34, -0.02], [-0.2, -0.13], [0.02, 0.04], [0.33, -0.05], [0.31, -0.24], [0.04, -0.25]].map(([x, z]) => ({ x, z, turn: Math.atan2(z, -x) }));
    const [a, b] = this.id === 'volcano' ? [0.33, 0.25] : [0.375, 0.28];
    return Array.from({ length: 8 }, (_, k) => {
      const t = ((k + 0.5) / 8) * Math.PI * 2;
      const [x, z] = [Math.cos(t) * a, Math.sin(t) * b];
      return { x, z, turn: Math.atan2(z, -x) };
    });
  }

  heightAt(x, z) {
    const [fx, fz] = [clamp((x - this.x0) / CELL, 0, this.wide - 1.001), clamp((z - this.z0) / CELL, 0, this.deep - 1.001)];
    const [i, j] = [Math.floor(fx), Math.floor(fz)];
    const [u, v] = [fx - i, fz - j];
    const k = j * this.wide + i, h = this.height;
    const [a, b, c, d] = [h[k], h[k + 1], h[k + this.wide], h[k + this.wide + 1]];
    // At an upright edge it is one side or the other, never between.
    if (this.cliffs?.length && Math.max(a, b, c, d) - Math.min(a, b, c, d) > 0.012) return v < 0.5 ? (u < 0.5 ? a : b) : u < 0.5 ? c : d;
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  kindAt(x, z) {
    for (const one of this.slicks) if ((x - one.x) ** 2 + (z - one.z) ** 2 < one.r * one.r) return SLICK;
    return this.kind[clamp(Math.round((z - this.z0) / CELL), 0, this.deep - 1) * this.wide + clamp(Math.round((x - this.x0) / CELL), 0, this.wide - 1)];
  }

  /** Which way the ground faces; beside an upright edge as it does on this side of it. */
  facing(x, z, reach = 0.006) {
    const here = this.heightAt(x, z);
    const slope = (dx, dz) => {
      const [a, b] = [this.heightAt(x + dx, z + dz) - here, here - this.heightAt(x - dx, z - dz)];
      const steep = reach * 1.3;
      if (Math.abs(a) > steep) return Math.abs(b) > steep ? 0 : b / reach;
      return Math.abs(b) > steep ? a / reach : (a + b) / (2 * reach);
    };
    const [dx, dz] = [slope(reach, 0), slope(0, reach)];
    const l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  }

  /** The old car that stands at a place, and how high its top is there; or null. */
  wreckAt(x, z) {
    for (const car of this.cars) {
      const [dx, dz] = [x - car.x, z - car.z];
      if (Math.abs(dx) > 0.03 || Math.abs(dz) > 0.03) continue;
      const [along, across] = [dx * car.cos - dz * car.sin, dx * car.sin + dz * car.cos];
      if (Math.abs(along) > CAR.long || Math.abs(across) > CAR.wide) continue;
      return { car, top: car.floor + carTop(along / CAR.long, car.crush) * (1 - 0.4 * (across / CAR.wide) ** 4) };
    }
    return null;
  }

  // ---------------------------------------------------------------- the way about

  /** In squares: how high each is, whether one may be there, and how near an edge or the wall. */
  squares() {
    const [n, m] = [Math.ceil((RING.x * 2) / SQUARE), Math.ceil((RING.z * 2) / SQUARE)];
    Object.assign(this, { across: n, down: m });
    this.high = new Float32Array(n * m);
    this.shut = new Uint8Array(n * m);
    this.dear = new Float32Array(n * m);
    for (let j = 0; j < m; j += 1) for (let i = 0; i < n; i += 1) {
      const [x, z] = this.middleOf(i, j);
      const k = j * n + i;
      this.high[k] = this.heightAt(x, z);
      const out = outside(x, z).by;
      if (out > -0.02) this.shut[k] = 1;
      this.dear[k] = 6 * smooth(-0.055, -0.02, out);
      // The street round the decks, the crater.
      if (this.id === 'deck' && this.high[k] < 0.01) this.shut[k] = 1;
      if (this.id === 'volcano' && Math.hypot(x, z * 1.12) < 0.05) this.shut[k] = 1;
      for (const thing of this.arena.things) if (['fountain', 'tower'].includes(thing[0]) && Math.hypot(x - thing[1], z - thing[2]) < THINGS[thing[0]].r + 0.022) this.shut[k] = 1;
    }
    if (this.id !== 'deck') return;
    // Near an edge one falls from it.
    const was = Float32Array.from(this.high);
    for (let j = 0; j < m; j += 1) for (let i = 0; i < n; i += 1) {
      const k = j * n + i;
      for (let b = -2; b <= 2; b += 1) for (let a = -2; a <= 2; a += 1) {
        const [q, p] = [j + b, i + a];
        if (q < 0 || p < 0 || q >= m || p >= n) continue;
        if (was[k] - was[q * n + p] > 0.05) this.dear[k] = Math.max(this.dear[k], Math.max(Math.abs(a), Math.abs(b)) > 1 ? 3 : 9);
      }
    }
  }

  middleOf(i, j) { return [-RING.x + (i + 0.5) * SQUARE, -RING.z + (j + 0.5) * SQUARE]; }
  squareAt(x, z) { return clamp(Math.floor((z + RING.z) / SQUARE), 0, this.down - 1) * this.across + clamp(Math.floor((x + RING.x) / SQUARE), 0, this.across - 1); }
  /** May one be there now? */
  safe(x, z) { const k = this.squareAt(x, z); return !this.shut[k] && !(this.lava !== null && this.high[k] < this.lava + 0.003); }

  /** How far it is from everywhere to a place, for one who drives: a number for each square. */
  wayTo(x, z) {
    const { across: n, down: m, high, shut, dear, lava } = this;
    const far = new Float32Array(n * m).fill(1e9);
    const goal = this.squareAt(x, z);
    // By buckets: each step costs its length and what is dear there.
    const buckets = [[goal]];
    far[goal] = 0;
    for (let b = 0; b < buckets.length; b += 1) {
      const list = buckets[b];
      if (!list) continue;
      for (const k of list) {
        if (Math.floor(far[k] * 2) !== b) continue;
        const [i, j] = [k % n, Math.floor(k / n)];
        for (let dj = -1; dj <= 1; dj += 1) for (let di = -1; di <= 1; di += 1) {
          if (!di && !dj) continue;
          const [p, q] = [i + di, j + dj];
          if (p < 0 || q < 0 || p >= n || q >= m) continue;
          const at = q * n + p;
          const drowned = lava !== null && high[at] < lava + 0.003;
          if (shut[at] && far[k] > 0) continue;
          // From there to here: up no steeper than it can climb, down no further than it may jump.
          const long = di && dj ? 1.414 : 1;
          const up = (high[k] - high[at]) / (long * SQUARE);
          if (up > 0.62 || up < -2.1) continue;
          const cost = far[k] + long + dear[at] + (up < -0.8 ? 4 : 0) + (drowned ? 30 : 0);
          if (cost < far[at] - 1e-4) { far[at] = cost; const c = Math.floor(cost * 2); (buckets[c] ??= []).push(at); }
        }
      }
    }
    return far;
  }

  /** Where to steer for from a place, a few squares down the way. */
  leads(way, x, z, squares = 4) {
    const { across: n, down: m } = this;
    let k = this.squareAt(x, z);
    for (let step = 0; step < squares; step += 1) {
      const [i, j] = [k % n, Math.floor(k / n)];
      let best = k;
      for (let dj = -1; dj <= 1; dj += 1) for (let di = -1; di <= 1; di += 1) {
        const [p, q] = [i + di, j + dj];
        if (p < 0 || q < 0 || p >= n || q >= m) continue;
        if (way[q * n + p] < way[best]) best = q * n + p;
      }
      if (best === k) break;
      k = best;
    }
    return this.middleOf(k % n, Math.floor(k / n));
  }

  /** Whether one may drive straight from one place to another. */
  clear(ax, az, bx, bz) {
    const l = Math.hypot(bx - ax, bz - az);
    const n = Math.ceil(l / 0.012);
    let last = this.heightAt(ax, az);
    for (let k = 1; k <= n; k += 1) {
      const [x, z] = [lerp(ax, bx, k / n), lerp(az, bz, k / n)];
      const y = this.heightAt(x, z);
      if (Math.abs(y - last) > 0.0095 || !this.safe(x, z)) return false;
      last = y;
    }
    return true;
  }
}
