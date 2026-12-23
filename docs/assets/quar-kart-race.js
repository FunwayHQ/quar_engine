/**
 * Skidway's race: the circuit, the karts and how they drive, the rivals,
 * the boost pads, the pick-ups and the laps. No Three.js and no page: the
 * demo draws what this works out (`quar-kart.js`), and Node can run a whole
 * race. Everything is in metres at the set's real size, on the floor's
 * plane: x to the right as the front of the set faces you, z towards you;
 * a heading θ points along (cos θ, -sin θ), so that a kart's mesh turned
 * by θ about up faces it, and a larger θ is a turn to the left.
 */

// ------------------------------------------------------------------ sizes

/** A kart: about a tenth of a metre long. */
export const KART = { length: 0.1, width: 0.056, wheelbase: 0.064, track: 0.05, wheel: 0.0105 };
/** Half the asphalt's width. */
export const HALF_WIDTH = 0.13;
/** The run-off between the asphalt and the barrier. */
export const SHOULDER = 0.05;
/** Where the barrier's face is, from the middle of the track. */
export const WALL = HALF_WIDTH + SHOULDER;
/** How many laps a race is. */
export const LAPS = 3;
/** The lights: one a second, then green. */
export const COUNTDOWN_S = 3;

/**
 * The circuit's middle line: a closed uniform cubic B-spline round these
 * points (which it does not pass through, keeping every corner at least
 * 21 cm in radius). The front straight runs along the front, left to
 * right; the back dips in towards the middle.
 */
const LAYOUT = [
  [-0.40, 0.52], [0.50, 0.52], [0.95, 0.48], [1.0, -0.10], [0.84, -0.58], [0.40, -0.58],
  [0.20, -0.12], [-0.20, -0.12], [-0.40, -0.58], [-0.84, -0.58], [-1.0, -0.10], [-0.95, 0.48],
].map(([x, z]) => [x * 0.92, z * 0.92]);
/** Where the start and finish line crosses the front straight. */
const START_X = 0.06;
/** How far apart the circuit is sampled. */
const SAMPLE = 0.005;

// ------------------------------------------------------------------ driving

const TOP_SPEED = 0.78;
const ACCELERATION = 1.5;
/** Where a kart's wheels are off the asphalt. */
const OFF_TOP = 0.34;
const BOOST_TOP = 1.18;
const BOOST_ACCELERATION = 3.6;
const BRAKE = 1.4;
/** Backwards, as an RC car goes: slowly. */
const REVERSE_TOP = 0.26;
/** What slows a kart rolling with nothing asked of it. */
const ROLLING = 0.45;
/** The fastest turn at full lock, in radians a second. */
const YAW = 3.8;
const GRIP = 16;
const DRIFT_GRIP = 3.2;
/** The drift's charge (seconds of drifting) for an amber and a violet boost, and how long each lasts. */
export const DRIFT_STAGES = [{ charge: 0.55, boost: 0.45 }, { charge: 1.3, boost: 0.9 }];
const DRIFT_FROM_SPEED = 0.3;
/** Steering held this far over at speed, this long, begins a drift by itself. */
const FULL_LOCK = 0.9;
const FULL_LOCK_S = 0.25;
/** A boost pad's own boost, and a turbo's. */
const PAD_BOOST = 0.75;
const TURBO_BOOST = 1.15;
const SHIELD_S = 5;
const SPIN_S = 0.9;
/** A kart, for bumping: two circles along it. */
const BODY = [{ along: 0.022, r: 0.029 }, { along: -0.022, r: 0.029 }];
/** How long a pick-up spins before it settles, and before a gem comes back. */
const ROULETTE_S = 0.9;
const GEM_BACK_S = 3;
const OIL = { r: 0.032, behind: 0.075, lasts: 15, most: 6, ownGrace: 0.6 };
/** Two things more than this apart in height are on different levels (one on a bridge, one under it) and never meet. */
const LEVEL = 0.03;

/** A rival waiting on the grid while you drive round. */
const WAITING = { throttle: 0, steer: 0, drift: false, brake: true, use: false };

/** How hard a ramp pulls a kart back up it, or on down it, at a slope of one. */
const SLOPE_PULL = 2;
/** How often your lap's way round is noted for a ghost. */
export const GHOST_EVERY_S = 1 / 20;

/** The steps a frame's time is cut into. */
const STEP = 1 / 120;
/** The longest frame counted: a page held up longer than this pauses the race. */
export const LONGEST_FRAME_S = 0.25;

export const ITEMS = {
  turbo: { name: 'Turbo', use: 'Use the turbo' },
  shield: { name: 'Shield', use: 'Raise the shield' },
  oil: { name: 'Oil', use: 'Drop the oil' },
};

/**
 * The four karts: yours in violet, and three rivals, each with a way of
 * driving of its own (`pace`, how near its top speed it keeps; `grip`, how
 * fast it dares take a corner; what it likes doing with a pick-up).
 */
export const DRIVERS = [
  { name: 'Violet', colour: 0x8d5cf6, number: 7, ai: false },
  { name: 'Coral', colour: 0xff6b57, number: 3, ai: { temper: 'bold', pace: 1.0, grip: 1.07, lane: -0.03 } },
  { name: 'Amber', colour: 0xffb21e, number: 5, ai: { temper: 'steady', pace: 0.97, grip: 1.0, lane: 0.0 } },
  { name: 'Teal', colour: 0x1fc8b4, number: 9, ai: { temper: 'sly', pace: 0.985, grip: 1.03, lane: 0.03 } },
];
/** Where each starts: rows behind the line, in the order of `DRIVERS`. */
export const GRID = [{ back: 0.3, lane: -0.06 }, { back: 0.12, lane: -0.06 }, { back: 0.21, lane: 0.06 }, { back: 0.39, lane: 0.06 }];
/**
 * Where the rivals wait while you drive round before a race: parked in a
 * row in the infield, beside the front straight, facing the way the race
 * goes (heading 0).
 */
export const PADDOCK = { from: -0.56, to: -0.14, near: 0.195, far: 0.105, spots: [-0.48, -0.35, -0.22], z: 0.15, heading: 0 };

/**
 * A figure of eight's middle line, as points for the spline: two round
 * lobes `r` in radius about (±a, 0), the diagonals through the middle
 * their inner tangents, the whole stretched `stretch` times front to back,
 * a point every 7 cm. It begins in the middle heading for the front right.
 */
function eightLayout(r, a, stretch) {
  const path = [];
  const along = (fn, length) => {
    const n = Math.max(1, Math.round(length / 0.07));
    for (let m = 0; m < n; m += 1) path.push(fn(m / n));
  };
  const out = Math.sqrt(a * a - r * r);
  const phi = Math.asin(r / a);
  const p1 = [Math.cos(phi) * out, Math.sin(phi) * out];
  const p2 = [p1[0], -p1[1]];
  // Round a lobe from one tangent point to the other, the long way.
  const lobe = (centre, from, to) => {
    const a1 = Math.atan2(from[1] - centre[1], from[0] - centre[0]);
    let sweep = Math.atan2(to[1] - centre[1], to[0] - centre[0]) - a1;
    if (Math.abs(sweep) < Math.PI) sweep += sweep > 0 ? -2 * Math.PI : 2 * Math.PI;
    along((u) => [centre[0] + r * Math.cos(a1 + sweep * u), centre[1] + r * Math.sin(a1 + sweep * u)], Math.abs(sweep) * r);
  };
  along((u) => [p1[0] * u, p1[1] * u], out);
  lobe([a, 0], p1, p2);
  along((u) => [p2[0] - 2 * p2[0] * u, p2[1] - 2 * p2[1] * u], 2 * out);
  lobe([-a, 0], [-p1[0], p1[1]], [-p2[0], p2[1]]);
  along((u) => [-p2[0] * (1 - u), p2[1] * (1 - u)], out);
  return path.map(([x, z]) => [x, z * stretch]);
}

/**
 * The tracks. `points` the middle line's spline; `start(x, z)` how far a
 * point of it is from the start line (the least is taken); `laps` a
 * race's; `grid` where the karts start; `paddock` where the rivals wait;
 * `pads` and `gems` as shares of the way round and across; `bridge`,
 * where the track crosses itself, which of its two passes goes over
 * (the one through `over`), how high, how far either side it stays that
 * high (`flat`), and the ramps down (`ramp`).
 */
export const TRACKS = {
  circuit: {
    id: 'circuit',
    name: 'Circuit',
    points: LAYOUT,
    start: (x, z) => (z < 0.2 ? Infinity : Math.abs(x - START_X)),
    laps: LAPS,
    grid: GRID,
    paddock: PADDOCK,
    pads: [{ at: 0.42, d: -0.04 }, { at: 0.79, d: 0.045 }],
    gems: [0.2, 0.62],
    bridge: null,
  },
  eight: {
    id: 'eight',
    name: 'Figure of eight',
    points: eightLayout(0.27, 0.352, 1.1),
    // Before the tip of the left lobe, the karts heading away from the front.
    start: (x, z) => Math.hypot(x + 0.62, z - 0.04),
    laps: 4,
    grid: GRID,
    // In the front, between the two diagonals: side by side, facing in.
    paddock: { from: -0.115, to: 0.115, near: 0.555, far: 0.445, spots: [-0.065, 0, 0.065], z: 0.5, heading: Math.PI / 2 },
    pads: [{ at: 0.26, d: 0.04 }, { at: 0.55, d: -0.045 }],
    gems: [0.48, 0.84],
    bridge: { over: [0.1, 0.13], height: 0.075, flat: 0.3, ramp: 0.6 },
  },
};

// ------------------------------------------------------------------ the circuit

function wrap(angle) {
  let a = angle % (2 * Math.PI);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/** A heading along (dx, dz). */
export function headingOf(dx, dz) {
  return Math.atan2(-dz, dx);
}

/**
 * The circuit's middle line, sampled evenly: where each sample is, which
 * way the track runs there (`tx`, `tz`), its left (`lx`, `lz`), how it
 * turns (`k`, a turn to the left positive, one over the radius) and what a
 * rival aims for across it (`line`). Sample 0 is on the start line.
 */
export class Circuit {
  constructor(track = TRACKS.circuit) {
    this.track = track;
    const points = track.points;
    // The spline, finely.
    const fine = [];
    const n = points.length;
    for (let i = 0; i < n; i += 1) {
      const [a, b, c, d] = [points[(i - 1 + n) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]];
      for (let j = 0; j < 120; j += 1) {
        const t = j / 120;
        const w = [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6];
        fine.push([w[0] * a[0] + w[1] * b[0] + w[2] * c[0] + w[3] * d[0], w[0] * a[1] + w[1] * b[1] + w[2] * c[1] + w[3] * d[1]]);
      }
    }
    // Its length at each point, and the start line: where the track's own
    // rule puts it (on the circuit, where the front straight passes START_X).
    const along = [0];
    for (let i = 1; i <= fine.length; i += 1) {
      const p = fine[i - 1];
      const q = fine[i % fine.length];
      along.push(along[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]));
    }
    const total = along[fine.length];
    let startAt = 0;
    let best = Infinity;
    for (let i = 0; i < fine.length; i += 1) {
      const [x, z] = fine[i];
      const off = track.start(x, z);
      if (off < best) {
        best = off;
        startAt = along[i];
      }
    }
    // Evenly, from the start line.
    const count = Math.round(total / SAMPLE);
    this.count = count;
    this.length = total;
    this.step = total / count;
    this.x = new Float64Array(count);
    this.z = new Float64Array(count);
    let j = 0;
    for (let i = 0; i < count; i += 1) {
      let want = startAt + i * this.step;
      if (want >= total) want -= total;
      // Along the fine points (they wrap once).
      j = want < along[j] ? 0 : j;
      while (along[j + 1] < want) j += 1;
      const f = (want - along[j]) / (along[j + 1] - along[j]);
      const p = fine[j];
      const q = fine[(j + 1) % fine.length];
      this.x[i] = p[0] + (q[0] - p[0]) * f;
      this.z[i] = p[1] + (q[1] - p[1]) * f;
    }
    this.tx = new Float64Array(count);
    this.tz = new Float64Array(count);
    this.k = new Float64Array(count);
    for (let i = 0; i < count; i += 1) {
      const a = (i - 1 + count) % count;
      const b = (i + 1) % count;
      const dx = this.x[b] - this.x[a];
      const dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz);
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }
    for (let i = 0; i < count; i += 1) {
      const a = (i - 2 + count) % count;
      const b = (i + 2) % count;
      this.k[i] = wrap(headingOf(this.tx[b], this.tz[b]) - headingOf(this.tx[a], this.tz[a])) / (4 * this.step);
    }
    // How the track turns over the next stretch, smoothed: what a rival
    // takes its line and its speed from.
    const reach = Math.round(0.22 / this.step);
    this.ahead = new Float64Array(count);
    this.line = new Float64Array(count);
    for (let i = 0; i < count; i += 1) {
      let sum = 0;
      let most = 0;
      for (let m = -reach; m <= reach; m += 1) {
        const kk = this.k[(i + m + count) % count];
        sum += kk;
        if (m >= 0 && Math.abs(kk) > most) most = Math.abs(kk);
      }
      // Into a corner the inside, a little: positive k turns left, and the
      // left is positive across.
      this.line[i] = clamp((sum / (2 * reach + 1)) * 0.018, -0.07, 0.07);
      this.ahead[i] = most;
    }
    this.raise(track.bridge);
  }

  /**
   * How high the road is at each sample (`y`), how steeply it climbs along
   * the way the race goes (`slope`), and where it passes over the other
   * pass (`over`, for drawing a thin deck there and a bank elsewhere).
   * Flat everywhere but on a bridge: where the track crosses itself, the
   * pass through `bridge.over` is `height` up for `flat` either side of
   * the crossing, then comes down a cosine ramp `ramp` long.
   */
  raise(bridge) {
    const { count } = this;
    this.y = new Float64Array(count);
    this.slope = new Float64Array(count);
    this.over = new Uint8Array(count);
    this.crossing = null;
    if (!bridge) return;
    // Where the middle line crosses itself.
    const gap = Math.round(0.9 / this.step);
    let found = null;
    for (let i = 0; i < count && !found; i += 1) {
      const i2 = (i + 1) % count;
      for (let k = i + gap; k < count - gap + i && !found; k += 1) {
        const k1 = k % count;
        const k2 = (k + 1) % count;
        const ex = this.x[i2] - this.x[i];
        const ez = this.z[i2] - this.z[i];
        const fx = this.x[k2] - this.x[k1];
        const fz = this.z[k2] - this.z[k1];
        const den = ex * fz - ez * fx;
        if (Math.abs(den) < 1e-12) continue;
        const gx = this.x[k1] - this.x[i];
        const gz = this.z[k1] - this.z[i];
        const t = (gx * fz - gz * fx) / den;
        const u = (gx * ez - gz * ex) / den;
        if (t >= 0 && t < 1 && u >= 0 && u < 1) found = [(i + t) * this.step, (k1 + u) * this.step];
      }
    }
    if (!found) return;
    // The pass going over: the one nearer `over` along the way round.
    const near = this.locate(bridge.over[0], bridge.over[1]).s;
    const apart = (s) => Math.min(Math.abs(s - near), this.length - Math.abs(s - near));
    const [top, under] = apart(found[0]) < apart(found[1]) ? found : [found[1], found[0]];
    this.crossing = { top, under, height: bridge.height };
    for (let i = 0; i < count; i += 1) {
      let u = Math.abs(i * this.step - top);
      u = Math.min(u, this.length - u);
      const r = (u - bridge.flat) / bridge.ramp;
      this.y[i] = r <= 0 ? bridge.height : r >= 1 ? 0 : (bridge.height * (1 + Math.cos(Math.PI * r))) / 2;
    }
    for (let i = 0; i < count; i += 1) {
      this.slope[i] = (this.y[(i + 1) % count] - this.y[(i - 1 + count) % count]) / (2 * this.step);
    }
    // Over the other pass: where any of the road across, out to its
    // run-off's edge, comes within the other pass's run-off and barriers
    // (looking only at the road on the floor, well away along the track).
    const edge = WALL + 0.013;
    const reach = edge + 0.03;
    const away = Math.round(0.9 / this.step);
    for (let i = 0; i < count; i += 1) {
      if (this.y[i] <= 0) continue;
      for (let a = -4; a <= 4 && !this.over[i]; a += 1) {
        const d = (a / 4) * edge;
        const px = this.x[i] + this.tz[i] * d;
        const pz = this.z[i] - this.tx[i] * d;
        for (let k = 0; k < count; k += 1) {
          const along = Math.min(Math.abs(k - i), count - Math.abs(k - i));
          if (along < away || this.y[k] > 0) continue;
          if ((this.x[k] - px) ** 2 + (this.z[k] - pz) ** 2 < reach * reach) {
            this.over[i] = 1;
            break;
          }
        }
      }
    }
  }

  /** How high the road is at `s`. */
  heightAt(s) {
    let q = s % this.length;
    if (q < 0) q += this.length;
    const f = q / this.step;
    const i = Math.floor(f) % this.count;
    const j = (i + 1) % this.count;
    return this.y[i] + (this.y[j] - this.y[i]) * (f - Math.floor(f));
  }

  /** How steeply the road climbs at `s`, the way the race goes. */
  slopeAt(s) {
    return this.slope[this.index(s)];
  }

  /** The sample at a distance along (wrapped). */
  index(s) {
    const i = Math.round(s / this.step) % this.count;
    return i < 0 ? i + this.count : i;
  }

  /** Where the middle line is at `s`, and which way it runs: { x, z, tx, tz, lx, lz }. */
  at(s) {
    let q = s % this.length;
    if (q < 0) q += this.length;
    const f = q / this.step;
    const i = Math.floor(f) % this.count;
    const j = (i + 1) % this.count;
    const w = f - Math.floor(f);
    const x = this.x[i] + (this.x[j] - this.x[i]) * w;
    const z = this.z[i] + (this.z[j] - this.z[i]) * w;
    let tx = this.tx[i] + (this.tx[j] - this.tx[i]) * w;
    let tz = this.tz[i] + (this.tz[j] - this.tz[i]) * w;
    const l = Math.hypot(tx, tz);
    tx /= l;
    tz /= l;
    // The left of a way along (tx, tz), up crossed with it.
    return { x, z, tx, tz, lx: tz, lz: -tx };
  }

  /**
   * Where (x, z) is on the track: the nearest sample (looked for about
   * `hint` where one is given), the distance along to it and across from
   * the middle line (positive on the left).
   */
  locate(x, z, hint = -1) {
    let best = -1;
    let bestD = Infinity;
    const look = (i) => {
      const d = (x - this.x[i]) ** 2 + (z - this.z[i]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    };
    if (hint < 0) {
      for (let i = 0; i < this.count; i += 1) look(i);
    } else {
      for (let m = -40; m <= 40; m += 1) look((hint + m + this.count) % this.count);
      // A kart that has gone further than that (it never should): afresh.
      if (bestD > 0.25 * 0.25) for (let i = 0; i < this.count; i += 1) look(i);
    }
    const dx = x - this.x[best];
    const dz = z - this.z[best];
    const tx = this.tx[best];
    const tz = this.tz[best];
    let s = best * this.step + dx * tx + dz * tz;
    if (s < 0) s += this.length;
    if (s >= this.length) s -= this.length;
    return { i: best, s, d: dx * tz - dz * tx };
  }

  /** The most the track turns over `distance` after `s`. */
  sharpestAhead(s, distance) {
    let most = 0;
    const from = this.index(s);
    const steps = Math.round(distance / this.step);
    for (let m = 0; m <= steps; m += 8) most = Math.max(most, this.ahead[(from + m) % this.count]);
    return most;
  }
}

// ------------------------------------------------------------------ chance

/** A small seeded random number source (mulberry32), so a race can be played again. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ the race

/**
 * The race: four karts round the circuit, the boost pads and pick-ups on
 * it, the oil dropped, the laps and the places.
 *
 * Your kart is driven as an RC car is, from outside: `input.throttle`
 * (1 ahead, -1 to brake and then back), `input.steer` (-1 right to 1 left,
 * as the kart sees it), `drift` (held; steering held right over at speed
 * drifts too) and `use` (true for one step to use the pick-up held).
 * Placed, the set is in `practice`: you drive round as you like while the
 * rivals wait on the grid. `start()` lines everyone up and puts the lights
 * on. `step(dt)` runs the race on
 * by `dt` seconds; `takeEvents()` gives what happened since it was last
 * asked (for sounds and sparks): `light`, `go`, `lap`, `finish`, `boost`,
 * `pad`, `gem`, `item`, `use`, `bump`, `wall`, `spin`, `shieldPop`,
 * `driftStage`, `driftEnd`.
 */
export class Race {
  constructor(circuit = new Circuit(), { seed = 1, laps = circuit.track.laps } = {}) {
    this.circuit = circuit;
    this.track = circuit.track;
    this.laps = laps;
    this.seed = seed;
    this.input = { throttle: 0, steer: 0, drift: false, use: false };
    this.events = [];
    // The boost pads and the rows of gems: where along, and across.
    const L = circuit.length;
    this.pads = this.track.pads.map(({ at, d }) => ({ s: at * L, d, length: 0.11, width: 0.085 }));
    this.gems = [];
    for (const at of this.track.gems.map((share) => share * L)) {
      for (const d of [-0.084, -0.028, 0.028, 0.084]) this.gems.push({ s: at, d, back: 0, x: 0, z: 0, y: 0 });
    }
    for (const gem of this.gems) {
      const p = circuit.at(gem.s);
      gem.x = p.x + p.lx * gem.d;
      gem.z = p.z + p.lz * gem.d;
      gem.y = circuit.heightAt(gem.s);
    }
    for (const pad of this.pads) {
      const p = circuit.at(pad.s);
      Object.assign(pad, { x: p.x + p.lx * pad.d, z: p.z + p.lz * pad.d, heading: headingOf(p.tx, p.tz), y: circuit.heightAt(pad.s), slope: circuit.slopeAt(pad.s) });
    }
    this.reset();
  }

  /** Your kart on the grid, the rivals in the paddock, the lights out: free to drive round. */
  reset(seed = this.seed) {
    this.seed = seed;
    this.random = seeded(seed);
    this.phase = 'practice';
    this.clock = 0;
    this.time = 0;
    this.lights = 0;
    this.left = 0;
    this.slicks = [];
    this.finishers = 0;
    this.events.length = 0;
    this.input.steer = 0;
    this.input.throttle = 0;
    this.input.drift = false;
    this.input.use = false;
    for (const gem of this.gems) gem.back = 0;
    const { circuit } = this;
    this.karts = DRIVERS.map((driver, n) => {
      const spot = this.track.grid[n];
      const p = circuit.at(circuit.length - spot.back);
      const kart = {
        n,
        name: driver.name,
        colour: driver.colour,
        number: driver.number,
        ai: driver.ai,
        you: !driver.ai,
        x: p.x + p.lx * spot.lane,
        z: p.z + p.lz * spot.lane,
        heading: headingOf(p.tx, p.tz),
        vx: 0,
        vz: 0,
        speed: 0,
        forward: 0,
        steer: 0,
        yawRate: 0,
        drift: 0,
        charge: 0,
        stage: 0,
        hop: 0,
        boost: 0,
        boostKind: null,
        spin: 0,
        shield: 0,
        item: null,
        roulette: 0,
        held: 0,
        slicked: 0,
        i: -1,
        s: 0,
        d: 0,
        onTrack: true,
        y: 0,
        slope: 0,
        trace: null,
        progress: 0,
        lap: 0,
        lapStart: 0,
        lapTimes: [],
        bestLap: null,
        finished: false,
        finishTime: null,
        place: n + 1,
        wander: this.random() * Math.PI * 2,
        bias: 0,
        autopilot: false,
        locked: 0,
        parked: false,
      };
      const where = circuit.locate(kart.x, kart.z);
      kart.i = where.i;
      kart.s = where.s;
      kart.d = where.d;
      kart.y = circuit.heightAt(where.s);
      kart.slope = circuit.slopeAt(where.s);
      kart.progress = -spot.back;
      if (driver.ai) this.park(kart);
      return kart;
    });
    this.you = this.karts[0];
    this.rank();
  }

  /** A rival into its bay in the paddock, still. */
  park(kart) {
    kart.parked = true;
    const { paddock } = this.track;
    kart.x = paddock.spots[kart.n - 1];
    kart.z = paddock.z;
    kart.heading = paddock.heading;
    kart.y = 0;
    kart.slope = 0;
    kart.vx = 0;
    kart.vz = 0;
    kart.speed = 0;
    kart.forward = 0;
    kart.progress = -Infinity;
  }

  /** Everyone onto the grid, and the lights begin. */
  start(seed = this.seed + 1) {
    if (this.phase === 'countdown' || this.phase === 'racing') return;
    this.reset(seed);
    const { circuit } = this;
    for (const kart of this.karts) {
      const spot = this.track.grid[kart.n];
      const p = circuit.at(circuit.length - spot.back);
      Object.assign(kart, { parked: false, x: p.x + p.lx * spot.lane, z: p.z + p.lz * spot.lane, heading: headingOf(p.tx, p.tz), progress: -spot.back });
      const where = circuit.locate(kart.x, kart.z);
      Object.assign(kart, { i: where.i, s: where.s, d: where.d, y: circuit.heightAt(where.s), slope: circuit.slopeAt(where.s) });
    }
    this.rank();
    this.phase = 'countdown';
    this.clock = 0;
    this.lights = 0;
  }

  /** Back to driving round freely, where you are; the rivals back in the paddock. */
  practise() {
    this.phase = 'practice';
    this.slicks = [];
    for (const kart of this.karts) {
      kart.autopilot = false;
      if (!kart.you) this.park(kart);
    }
    const you = this.you;
    Object.assign(you, { lap: 0, lapTimes: [], bestLap: null, finished: false, finishTime: null, finishPlace: null, progress: you.s });
    this.rank();
  }

  takeEvents() {
    const events = this.events.slice();
    this.events.length = 0;
    return events;
  }

  /** The karts by place: those finished by when, then by how far round. */
  standings() {
    return this.karts.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.progress === b.progress) return a.n - b.n;
      return b.progress - a.progress;
    });
  }

  rank() {
    this.standings().forEach((kart, i) => {
      kart.place = i + 1;
    });
  }

  /** Run on by `dt` seconds, in short steps; a frame longer than `LONGEST_FRAME_S` counts as that. */
  step(dt) {
    let left = Math.min(Math.max(0, dt), LONGEST_FRAME_S);
    while (left > 1e-9) {
      const h = Math.min(STEP, left);
      this.tick(h);
      left -= h;
    }
    // `use` lasts one frame's steps.
    this.input.use = false;
  }

  tick(h) {
    this.time += h;
    if (this.phase === 'countdown') {
      this.clock += h;
      const lit = Math.min(3, Math.floor(this.clock));
      while (this.lights < lit) {
        this.lights += 1;
        this.events.push({ type: 'light', n: this.lights });
      }
      if (this.clock >= COUNTDOWN_S + 1) {
        this.phase = 'racing';
        this.clock = 0;
        for (const kart of this.karts) kart.lapStart = 0;
        // Your lap kept as it goes, for a ghost to race against.
        const you = this.you;
        you.trace = [[0, you.x, you.z, you.heading, you.y]];
        this.events.push({ type: 'go' });
      }
      return;
    }
    this.clock += h;
    for (const gem of this.gems) gem.back = Math.max(0, gem.back - h);
    for (const slick of this.slicks) slick.age += h;
    this.slicks = this.slicks.filter((slick) => slick.age < OIL.lasts && !slick.gone);
    const moving = this.karts.filter((kart) => !kart.parked);
    for (const kart of moving) {
      let control;
      if (kart.you && !kart.autopilot) control = this.yourControl(kart);
      else if (this.phase === 'practice' && !kart.autopilot) control = WAITING;
      else control = this.rivalControl(kart, h);
      this.drive(kart, control, h);
    }
    this.bump(moving);
    for (const kart of moving) {
      this.keepOn(kart);
      this.follow(kart);
      this.touch(kart);
    }
    this.note(this.you);
    this.rank();
    // Everyone home: the rivals cruise on round, and you drive as you like
    // until the next race.
    if (this.phase === 'racing' && this.karts.every((kart) => kart.finished)) this.phase = 'finished';
  }

  /** Your place noted every `GHOST_EVERY_S` of a lap, while a lap is being noted. */
  note(kart) {
    const trace = kart.trace;
    if (!trace || this.phase !== 'racing') return;
    const t = this.clock - kart.lapStart;
    if (t - trace[trace.length - 1][0] >= GHOST_EVERY_S - 1e-9) trace.push([t, kart.x, kart.z, kart.heading, kart.y]);
  }

  yourControl() {
    const { input } = this;
    return { throttle: clamp(input.throttle, -1, 1), steer: clamp(input.steer, -1, 1), drift: input.drift, brake: false, use: input.use };
  }

  // ---------------------------------------------------------------- rivals

  /**
   * How a rival drives: towards a point ahead on its line (the inside of a
   * corner, a lane of its own, round anything in its way), as fast as the
   * corner ahead lets it, a little slower when well ahead of you and a
   * little faster when well behind.
   */
  rivalControl(kart, h) {
    const { circuit } = this;
    const ai = kart.ai || { pace: 0.96, grip: 1, lane: 0, temper: 'steady' };
    kart.wander += h * 0.6;
    let bias = ai.lane + Math.sin(kart.wander) * 0.015;
    // Round a kart ahead, or a slick.
    for (const other of this.karts) {
      if (other === kart) continue;
      let gap = other.s - kart.s;
      if (gap < -circuit.length / 2) gap += circuit.length;
      if (gap > circuit.length / 2) gap -= circuit.length;
      if (gap > 0 && gap < 0.16 && Math.abs(other.d - kart.d) < 0.065) bias += (other.d > kart.d ? -1 : 1) * 0.06;
    }
    for (const slick of this.slicks) {
      if (Math.abs(slick.y - kart.y) > LEVEL) continue;
      const at = circuit.locate(slick.x, slick.z, kart.i);
      let gap = at.s - kart.s;
      if (gap < -circuit.length / 2) gap += circuit.length;
      if (gap > 0 && gap < 0.4 && Math.abs(at.d - kart.d) < 0.07) bias += (at.d > kart.d ? -1 : 1) * 0.07;
    }
    kart.bias += (bias - kart.bias) * Math.min(1, h * 3);
    const look = 0.13 + 0.2 * kart.speed;
    const ahead = circuit.at(kart.s + look);
    const across = clamp(circuit.line[circuit.index(kart.s + look)] + kart.bias, -HALF_WIDTH + 0.03, HALF_WIDTH - 0.03);
    const tx = ahead.x + ahead.lx * across - kart.x;
    const tz = ahead.z + ahead.lz * across - kart.z;
    const steer = clamp(wrap(headingOf(tx, tz) - kart.heading) * 2.6, -1, 1);
    // As fast as the corner ahead allows.
    const sharpest = circuit.sharpestAhead(kart.s, 0.25 + kart.speed * 0.3);
    const corner = Math.sqrt((2.5 * ai.grip) / Math.max(0.01, sharpest));
    const gap = kart.progress - this.you.progress;
    const band = clamp(1 - gap * 0.06, 0.92, 1.07);
    const want = Math.min(TOP_SPEED * ai.pace * (kart.autopilot ? 0.9 : band), corner);
    const brake = kart.forward > want + 0.03;
    return { throttle: 1, steer, drift: false, brake, use: this.rivalUses(kart), cap: want };
  }

  /** Whether a rival uses what it holds now. */
  rivalUses(kart) {
    if (!kart.item || kart.roulette > 0 || kart.autopilot) return false;
    const { circuit } = this;
    const behind = this.karts.some((other) => other !== kart && kart.progress - other.progress > 0.08 && kart.progress - other.progress < 0.4);
    const temper = kart.ai ? kart.ai.temper : 'steady';
    if (kart.item === 'turbo') return circuit.sharpestAhead(kart.s, 0.5) < 1.4 && (temper === 'bold' || kart.held > 1);
    if (kart.item === 'oil') return (behind && (temper === 'sly' || kart.held > 1.5)) || kart.held > 6;
    if (kart.item === 'shield') {
      const close = this.karts.some((other) => other !== kart && Math.abs(other.progress - kart.progress) < 0.2);
      return close || kart.held > 4;
    }
    return false;
  }

  // ---------------------------------------------------------------- driving

  drive(kart, control, h) {
    const { circuit } = this;
    kart.held += kart.item && kart.roulette <= 0 ? h : 0;
    if (kart.roulette > 0) {
      kart.roulette -= h;
      if (kart.roulette <= 0) {
        kart.roulette = 0;
        kart.held = 0;
        this.events.push({ type: 'item', kart: kart.n, item: kart.item });
      }
    }
    if (control.use && kart.item && kart.roulette <= 0) this.use(kart);
    kart.boost = Math.max(0, kart.boost - h);
    if (!kart.boost) kart.boostKind = null;
    kart.shield = Math.max(0, kart.shield - h);
    kart.slicked = Math.max(0, kart.slicked - h);
    kart.hop = Math.max(0, kart.hop - h);
    const fx = Math.cos(kart.heading);
    const fz = -Math.sin(kart.heading);
    const lx = fz;
    const lz = -fx;
    let forward = kart.vx * fx + kart.vz * fz;
    let side = kart.vx * lx + kart.vz * lz;

    // A spin, from oil: round once, slowing hard, nothing steering.
    if (kart.spin > 0) {
      kart.spin = Math.max(0, kart.spin - h);
      kart.heading += ((2 * Math.PI) / SPIN_S) * h;
      kart.vx *= Math.exp(-2.6 * h);
      kart.vz *= Math.exp(-2.6 * h);
      kart.steer = 0;
      kart.drift = 0;
      kart.charge = 0;
      kart.yawRate = (2 * Math.PI) / SPIN_S;
      kart.x += kart.vx * h;
      kart.z += kart.vz * h;
      kart.speed = Math.hypot(kart.vx, kart.vz);
      kart.forward = kart.speed;
      return;
    }

    // The wheel turns towards where it is asked, not at once.
    kart.steer += (control.steer - kart.steer) * Math.min(1, h * 9);

    // The drift: begun by holding it while turning at speed, or by holding
    // the steering right over; it ends when let go, or the kart slows, and
    // pays out a boost by how long it held.
    kart.locked = Math.abs(control.steer) >= FULL_LOCK && forward > DRIFT_FROM_SPEED ? kart.locked + h : 0;
    const wants = control.drift || kart.locked >= FULL_LOCK_S;
    if (!kart.drift && wants && Math.abs(control.steer) > 0.3 && forward > DRIFT_FROM_SPEED) {
      kart.drift = Math.sign(control.steer);
      kart.charge = 0;
      kart.stage = 0;
      kart.hop = 0.12;
    }
    if (kart.drift) {
      const held = control.drift || Math.abs(control.steer) >= 0.5;
      if (!held || forward < DRIFT_FROM_SPEED * 0.8) {
        const stage = kart.stage;
        kart.drift = 0;
        this.events.push({ type: 'driftEnd', kart: kart.n, stage });
        if (stage > 0) this.boost(kart, DRIFT_STAGES[stage - 1].boost, stage === 2 ? 'violet' : 'amber');
        kart.charge = 0;
        kart.stage = 0;
      } else {
        kart.charge += h * (0.7 + 0.6 * Math.max(0, kart.steer * kart.drift));
        const stage = DRIFT_STAGES.filter((step) => kart.charge >= step.charge).length;
        if (stage > kart.stage) {
          kart.stage = stage;
          this.events.push({ type: 'driftStage', kart: kart.n, stage });
        }
      }
    }

    // Turning: none standing still, a little less at the top speed.
    const pace = clamp(Math.abs(forward) / 0.22, 0, 1) * (1 - (0.15 * Math.abs(forward)) / TOP_SPEED) * Math.sign(forward || 1);
    const turn = kart.drift ? kart.drift * (0.62 + 0.5 * kart.steer * kart.drift) * 1.12 : kart.steer;
    kart.yawRate = turn * YAW * pace;
    kart.heading += kart.yawRate * h;

    // Speed along: towards the top it may have, where it is.
    const onTrack = Math.abs(kart.d) < HALF_WIDTH + 0.012;
    let top = onTrack ? TOP_SPEED : OFF_TOP;
    let push = ACCELERATION;
    if (kart.boost > 0) {
      top = onTrack ? BOOST_TOP : OFF_TOP * 1.6;
      push = BOOST_ACCELERATION;
    }
    if (control.cap !== undefined && !kart.boost) top = Math.min(top, control.cap);
    const throttle = kart.boost > 0 ? Math.max(1, control.throttle) : control.throttle;
    if (control.brake) {
      forward = Math.max(0, forward - BRAKE * h);
    } else if (throttle > 0.02) {
      const want = top * Math.min(1, throttle);
      if (forward < 0) forward = Math.min(want, forward + (push + BRAKE) * h);
      else if (forward < want) forward = Math.min(want, forward + push * (1 - forward / (top * 1.25)) * h);
      // Over it (off the asphalt, a boost spent, the stick eased back): down to it soon.
      else forward = Math.max(want, forward - 1.6 * h);
    } else if (throttle < -0.02) {
      // Back: braking while it still goes ahead, then backwards, slowly.
      if (forward > 0.01) forward = Math.max(0, forward - BRAKE * 1.4 * -throttle * h);
      else forward = Math.max(REVERSE_TOP * throttle, forward - 0.9 * -throttle * h);
    } else {
      forward -= Math.sign(forward) * Math.min(Math.abs(forward), ROLLING * h);
    }
    // A ramp: slower up it, a little faster down it.
    if (kart.slope) forward -= SLOPE_PULL * kart.slope * (fx * circuit.tx[kart.i] + fz * circuit.tz[kart.i]) * h;
    // Sideways: held by the tyres, less while drifting.
    side *= Math.exp(-(kart.drift ? DRIFT_GRIP : GRIP) * h);
    // Along the new heading.
    const nfx = Math.cos(kart.heading);
    const nfz = -Math.sin(kart.heading);
    kart.vx = nfx * forward + nfz * side;
    kart.vz = nfz * forward - nfx * side;
    kart.x += kart.vx * h;
    kart.z += kart.vz * h;
    kart.speed = Math.hypot(kart.vx, kart.vz);
    kart.forward = forward;
    kart.onTrack = onTrack;
  }

  boost(kart, seconds, kind) {
    kart.boost = Math.max(kart.boost, seconds);
    kart.boostKind = kind;
    this.events.push({ type: 'boost', kart: kart.n, kind });
  }

  use(kart) {
    const item = kart.item;
    kart.item = null;
    kart.held = 0;
    this.events.push({ type: 'use', kart: kart.n, item });
    if (item === 'turbo') this.boost(kart, TURBO_BOOST, 'turbo');
    else if (item === 'shield') kart.shield = SHIELD_S;
    else if (item === 'oil') {
      const fx = Math.cos(kart.heading);
      const fz = -Math.sin(kart.heading);
      if (this.slicks.length >= OIL.most) this.slicks.shift();
      const x = kart.x - fx * OIL.behind;
      const z = kart.z - fz * OIL.behind;
      const at = this.circuit.locate(x, z, kart.i);
      this.slicks.push({ x, z, s: at.s, y: this.circuit.heightAt(at.s), age: 0, by: kart.n, gone: false, seed: this.random() });
    }
  }

  // ---------------------------------------------------------------- touching

  /** Karts that touch push apart; a shielded one is the heavier. */
  bump(karts) {
    for (let a = 0; a < karts.length; a += 1) {
      for (let b = a + 1; b < karts.length; b += 1) {
        const p = karts[a];
        const q = karts[b];
        if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 > 0.1 * 0.1) continue;
        // One on the bridge, the other under it.
        if (Math.abs(p.y - q.y) > LEVEL) continue;
        for (const one of BODY) {
          for (const two of BODY) {
            const px = p.x + Math.cos(p.heading) * one.along;
            const pz = p.z - Math.sin(p.heading) * one.along;
            const qx = q.x + Math.cos(q.heading) * two.along;
            const qz = q.z - Math.sin(q.heading) * two.along;
            let nx = qx - px;
            let nz = qz - pz;
            const dist = Math.hypot(nx, nz);
            const reach = one.r + two.r;
            if (dist >= reach || dist < 1e-6) continue;
            nx /= dist;
            nz /= dist;
            const mp = p.shield ? 4 : 1;
            const mq = q.shield ? 4 : 1;
            const overlap = reach - dist;
            p.x -= nx * overlap * (mq / (mp + mq));
            p.z -= nz * overlap * (mq / (mp + mq));
            q.x += nx * overlap * (mp / (mp + mq));
            q.z += nz * overlap * (mp / (mp + mq));
            const closing = (p.vx - q.vx) * nx + (p.vz - q.vz) * nz;
            if (closing <= 0) continue;
            const impulse = (1.4 * closing) / (1 / mp + 1 / mq);
            p.vx -= (impulse / mp) * nx;
            p.vz -= (impulse / mp) * nz;
            q.vx += (impulse / mq) * nx;
            q.vz += (impulse / mq) * nz;
            if (closing > 0.06) this.events.push({ type: 'bump', kart: p.n, other: q.n, strength: closing, x: (px + qx) / 2, z: (pz + qz) / 2 });
          }
        }
      }
    }
  }

  /** The barrier: a kart that reaches it is put back against it and bounces off. */
  keepOn(kart) {
    const where = this.circuit.locate(kart.x, kart.z, kart.i);
    kart.i = where.i;
    const limit = WALL - KART.width / 2;
    if (Math.abs(where.d) <= limit) return;
    const sign = Math.sign(where.d);
    const p = this.circuit.at(where.s);
    const over = Math.abs(where.d) - limit;
    kart.x -= p.lx * sign * over;
    kart.z -= p.lz * sign * over;
    const out = (kart.vx * p.lx + kart.vz * p.lz) * sign;
    if (out > 0) {
      kart.vx -= p.lx * sign * out * 1.3;
      kart.vz -= p.lz * sign * out * 1.3;
      kart.vx *= 0.9;
      kart.vz *= 0.9;
      if (out > 0.08) this.events.push({ type: 'wall', kart: kart.n, strength: out, x: kart.x + p.lx * sign * KART.width * 0.5, z: kart.z + p.lz * sign * KART.width * 0.5 });
    }
  }

  /** How far round each kart is, its laps and their times. */
  follow(kart) {
    const { circuit } = this;
    const where = circuit.locate(kart.x, kart.z, kart.i);
    let moved = where.s - kart.s;
    if (moved < -circuit.length / 2) moved += circuit.length;
    if (moved > circuit.length / 2) moved -= circuit.length;
    kart.i = where.i;
    kart.s = where.s;
    kart.d = where.d;
    kart.y = circuit.heightAt(where.s);
    kart.slope = circuit.slopeAt(where.s);
    kart.progress += moved;
    if (kart.finished || this.phase !== 'racing') return;
    const lap = Math.floor(kart.progress / circuit.length);
    if (lap > kart.lap && lap >= 1) {
      // A lap done, once: the first time the kart is that far round.
      const time = this.clock - kart.lapStart;
      kart.lapTimes.push(time);
      kart.lapStart = this.clock;
      if (kart.bestLap === null || time < kart.bestLap) kart.bestLap = time;
      kart.lap = lap;
      if (kart.trace) {
        // Your lap, as it went: the page may keep it as a ghost.
        kart.trace.push([time, kart.x, kart.z, kart.heading, kart.y]);
        this.events.push({ type: 'lapTrace', kart: kart.n, lap, time, trace: kart.trace });
        kart.trace = lap >= this.laps ? null : [[0, kart.x, kart.z, kart.heading, kart.y]];
      }
      if (lap >= this.laps) {
        kart.finished = true;
        kart.finishTime = this.clock;
        this.finishers += 1;
        kart.finishPlace = this.finishers;
        this.events.push({ type: 'finish', kart: kart.n, place: this.finishers, time: this.clock });
        // The rivals cruise on round; you drive on as you like.
        if (!kart.you) kart.autopilot = true;
      } else {
        this.events.push({ type: 'lap', kart: kart.n, lap: lap + 1, last: lap + 1 === this.laps, time });
      }
    } else if (lap > kart.lap) {
      kart.lap = lap;
    }
  }

  /** What a kart drives over: boost pads, gems, oil. */
  touch(kart) {
    for (const pad of this.pads) {
      const dx = kart.x - pad.x;
      const dz = kart.z - pad.z;
      const along = dx * Math.cos(pad.heading) - dz * Math.sin(pad.heading);
      const across = dx * Math.sin(pad.heading) + dz * Math.cos(pad.heading);
      if (Math.abs(along) < pad.length / 2 && Math.abs(across) < pad.width / 2 + 0.01 && kart.boostKind !== 'pad' && Math.abs(kart.y - pad.y) < LEVEL) {
        this.boost(kart, PAD_BOOST, 'pad');
        this.events.push({ type: 'pad', kart: kart.n });
      }
    }
    if (!kart.item && kart.roulette <= 0) {
      for (const gem of this.gems) {
        if (gem.back > 0) continue;
        if ((kart.x - gem.x) ** 2 + (kart.z - gem.z) ** 2 > 0.042 * 0.042 || Math.abs(kart.y - gem.y) > LEVEL) continue;
        gem.back = GEM_BACK_S;
        kart.item = this.draw(kart);
        kart.roulette = ROULETTE_S;
        this.events.push({ type: 'gem', kart: kart.n, x: gem.x, z: gem.z });
        break;
      }
    }
    for (const slick of this.slicks) {
      if (slick.gone || (slick.by === kart.n && slick.age < OIL.ownGrace) || Math.abs(slick.y - kart.y) > LEVEL) continue;
      if ((kart.x - slick.x) ** 2 + (kart.z - slick.z) ** 2 > (OIL.r + 0.012) ** 2) continue;
      slick.gone = true;
      if (kart.shield > 0) {
        kart.shield = 0;
        this.events.push({ type: 'shieldPop', kart: kart.n });
      } else {
        kart.spin = SPIN_S;
        kart.boost = 0;
        kart.boostKind = null;
        this.events.push({ type: 'spin', kart: kart.n });
      }
    }
  }

  /** What a gem gives: oil and shields to those in front, turbos to those behind. */
  draw(kart) {
    const weights = [
      { oil: 0.5, shield: 0.4, turbo: 0.1 },
      { oil: 0.3, shield: 0.3, turbo: 0.4 },
      { oil: 0.25, shield: 0.3, turbo: 0.45 },
      { oil: 0.1, shield: 0.2, turbo: 0.7 },
    ][kart.place - 1];
    let pick = this.random();
    for (const [item, weight] of Object.entries(weights)) {
      pick -= weight;
      if (pick <= 0) return item;
    }
    return 'turbo';
  }

  /** What the page shows of the race and the tests read. */
  state() {
    const you = this.you;
    return {
      track: this.track.id,
      phase: this.phase,
      lights: this.lights,
      clock: this.clock,
      laps: this.laps,
      lap: Math.min(this.laps, Math.max(1, you.lap + 1)),
      // How far into the lap you are on.
      lapClock: this.phase === 'racing' && !you.finished ? this.clock - you.lapStart : 0,
      place: you.place,
      finished: you.finished,
      finishTime: you.finishTime,
      finishPlace: you.finishPlace ?? null,
      bestLap: you.bestLap,
      lapTimes: you.lapTimes.slice(),
      item: you.roulette > 0 ? 'rolling' : you.item,
      speed: you.speed,
      forward: you.forward,
      drifting: you.drift !== 0,
      stage: you.stage,
      boost: you.boost,
      shield: you.shield,
      spin: you.spin,
      karts: this.karts.map((kart) => ({
        name: kart.name,
        x: kart.x,
        z: kart.z,
        y: kart.y,
        heading: kart.heading,
        speed: kart.speed,
        s: kart.s,
        d: kart.d,
        progress: kart.progress,
        lap: kart.lap,
        place: kart.place,
        finished: kart.finished,
        parked: kart.parked,
        item: kart.item,
        boost: kart.boost,
        shield: kart.shield,
        spin: kart.spin,
      })),
      slicks: this.slicks.length,
    };
  }
}

// ------------------------------------------------------------------ the ghost

/**
 * A lap kept to race against: where your kart was every `GHOST_EVERY_S`
 * from the start of the lap, `[t, x, z, heading, y]`, ending where the lap
 * did, and the lap's time. `at(t)` is where it was `t` seconds into the
 * lap, between the places noted; null before the lap and after it.
 */
export class Ghost {
  constructor(trace, time) {
    this.trace = trace;
    this.time = time;
  }

  /** A ghost from what was kept (`toJSON`), or null where it is not one. */
  static from(kept) {
    if (!kept || !Number.isFinite(kept.time) || kept.time <= 0 || !Array.isArray(kept.trace) || kept.trace.length < 2) return null;
    let last = -Infinity;
    for (const row of kept.trace) {
      if (!Array.isArray(row) || row.length !== 5 || !row.every(Number.isFinite) || row[0] < last) return null;
      last = row[0];
    }
    return new Ghost(kept.trace, kept.time);
  }

  at(t) {
    const trace = this.trace;
    if (!(t >= 0) || t > trace[trace.length - 1][0]) return null;
    let low = 0;
    let high = trace.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (trace[middle][0] <= t) low = middle;
      else high = middle;
    }
    const a = trace[low];
    const b = trace[high];
    const f = b[0] > a[0] ? clamp((t - a[0]) / (b[0] - a[0]), 0, 1) : 0;
    return {
      x: a[1] + (b[1] - a[1]) * f,
      z: a[2] + (b[2] - a[2]) * f,
      heading: a[3] + wrap(b[3] - a[3]) * f,
      y: a[4] + (b[4] - a[4]) * f,
    };
  }

  /** As it is kept: to a tenth of a millimetre, and of a millisecond. */
  toJSON() {
    const round = (v) => Math.round(v * 1e4) / 1e4;
    return { time: this.time, trace: this.trace.map((row) => row.map(round)) };
  }
}
