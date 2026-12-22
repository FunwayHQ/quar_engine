/**
 * Gyrolane's race: the stunt track, the one-wheeled robots and how they
 * balance, ride, hop, fly, fall and get up again, the rivals, the pick-ups
 * and the laps. No Three.js and no page: the demo draws what this works out
 * (`quar-gyrolane.js`), and Node can run a whole race.
 *
 * Everything is in metres at the set's real size: x to the right as the
 * front of the set faces you, y up from the floor, z towards you.
 *
 * The track is a ribbon in space (`Ribbon`): at every place along it, `s`,
 * it has a middle, the way it runs (T), its left (L) and its own up (N),
 * which on a banked curve leans and in the loop turns right over. A robot is
 * at `s` along it, `d` to its left and `h` above it, its wheel pointing `psi`
 * to the left of the way the track runs, its body leaning `pitch` forwards
 * and `roll` to the left of the track's own up.
 *
 * **They really balance.** A robot is a pendulum stood on its wheel: leaning
 * makes it fall, and the wheel driving under it holds it up. To speed up it
 * has to lean forwards first, to turn it has to lean in, and what the wheel
 * cannot do a flywheel inside helps with, as far as it is able. Knock it
 * harder than that, and it falls over.
 *
 * Gravity is a quarter of the Earth's (`G`), as film models are slowed: with
 * the real one a robot 14 cm high would be over the jump before you saw it.
 */

// ------------------------------------------------------------------ sizes

/** A robot: about 14 cm high, on one wheel. Its shapes are drawn 11 cm high and made `size` times larger. */
const SIZE = 1.25;
export const BOT = { size: SIZE, height: 0.112 * SIZE, wheel: 0.024 * SIZE, radius: 0.025 * SIZE };
/** Half the ribbon's width. */
export const HALF_WIDTH = 0.11;
/** The surface of the flat track above the floor. */
export const DECK = 0.014;
/** How many laps a race is. */
export const LAPS = 4;
/** The lights: one a second, then green. */
export const COUNTDOWN_S = 3;
export const G = 2.4;

const SAMPLE = 0.005;
/** The speed the banks and the jump are built for. */
const BUILT_FOR = 0.95;

// ------------------------------------------------------------------ riding

const TOP_SPEED = 0.95;
const BOOST_TOP = 1.3;
const REVERSE_TOP = 0.2;
/** The most the motor pushes, for each kilogram of robot. */
const MOTOR = 2.1;
const BOOST_MOTOR = 4;
const GRIP = 1.35;
/** The pendulum's length: from the wheel's middle to what it carries. */
const LEG = 0.052 * SIZE;
/** How firmly it holds the lean it wants. */
const HOLD = 150;
const CALM = 20;
/** What the flywheel can give besides, in radians a second each second. */
const FLYWHEEL = 95;
/** Over this far from the lean that would hold it, it falls. */
const TOPPLES = 0.95;
/** How far the stick turns the wheel away from the track's own way. */
const STEER_ANGLE = 0.62;
/** The share of the track's turning a robot takes by itself. */
const FOLLOWS = 0.9;
const HOP = 0.52;
/** A somersault in the air takes this long; land before it is round and you fall. */
const FLIP_S = 0.4;
const STUNT_BOOST = 0.75;
const PAD_BOOST = 0.7;
const SPRING_UP = 1.12;
const MAGNET_S = 2.2;
const PULSE = { reach: 0.42, speed: 0.9, high: 0.03 };
const SHAKEN_S = 1.5;
const ROULETTE_S = 0.9;
const CELL_BACK_S = 3;
/** Set back on the track, nothing touches it for this long. */
const FRESH_S = 1.4;

/** A rival waiting on the grid while you ride round. */
const WAITING = { throttle: 0, steer: 0, jump: false, use: false };

/** How often your lap is noted for a ghost. */
export const GHOST_EVERY_S = 1 / 20;
const STEP = 1 / 240;
/** The longest frame counted: a page held up longer than this pauses the race. */
export const LONGEST_FRAME_S = 0.25;

export const ITEMS = {
  magnet: { name: 'Magnet', use: 'Switch the magnet on' },
  spring: { name: 'Spring', use: 'Spring over them' },
  pulse: { name: 'Pulse', use: 'Send the pulse' },
};

/**
 * The four robots. `mass` in a bump, `tall` how large it is drawn, `voice`
 * its chirps' pitch; a rival's way of racing: `pace`, how near the top speed
 * it keeps; `lane`, where across it likes to be; `nerve`, how often it dares
 * a somersault; `sharp`, how often it hops a pulse; `temper`.
 */
export const ROBOTS = [
  { id: 'quar', name: 'Quar', colour: 0x9a4fd8, mass: 1, tall: 1, voice: 1, ai: false },
  { id: 'grumble', name: 'Grumble', colour: 0xff6b57, mass: 1.7, tall: 1.06, voice: 0.55, ai: { temper: 'gruff', pace: 0.985, lane: -0.035, nerve: 0.25, sharp: 0.35 } },
  { id: 'biscuit', name: 'Biscuit', colour: 0xffb21e, mass: 0.75, tall: 0.9, voice: 1.7, ai: { temper: 'eager', pace: 1.0, lane: 0.0, nerve: 0.8, sharp: 0.6 } },
  { id: 'tock', name: 'Tock', colour: 0x1fc8b4, mass: 0.95, tall: 1.1, voice: 1.15, ai: { temper: 'sly', pace: 0.99, lane: 0.04, nerve: 0.5, sharp: 0.85 } },
];
/** Where each starts: behind the line, in the order of `ROBOTS`. */
export const GRID = [{ back: 0.2, lane: 0.045 }, { back: 0.06, lane: 0.045 }, { back: 0.06, lane: -0.045 }, { back: 0.2, lane: -0.045 }];

/** Where the rivals stand and watch while you ride round: a mat with a place for each, `apart` metres from the next, facing the front. */
export const PADDOCK = { apart: 0.18, width: 0.62, depth: 0.16 };

// ------------------------------------------------------------------ small things

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const times = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const unit = (a) => times(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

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

// ------------------------------------------------------------------ the ribbon

/**
 * A track's middle line, drawn as with a pen that knows where it is, which
 * way it points and how high it is: points in space, 2 cm apart, each with
 * the way its surface faces before it is banked and what it is part of.
 */
class Pen {
  constructor(x, z, heading = 0) {
    Object.assign(this, { x, z, heading, y: DECK, points: [], marks: {}, home: [x, z] });
  }

  get ahead() { return [Math.cos(this.heading), 0, -Math.sin(this.heading)]; }

  get left() { return [-Math.sin(this.heading), 0, -Math.cos(this.heading)]; }

  put(p, up, part, more) { this.points.push({ p, up, part, ...more }); }

  /** Something that stands here: the start line, a boost pad, a row of cells. */
  mark(what, more = {}) {
    (this.marks[what] ??= []).push({ at: this.points.length, ...more });
    return this;
  }

  go(length) {
    const F = this.ahead;
    this.x += F[0] * length;
    this.z += F[2] * length;
  }

  /** Straight on, perhaps higher or lower at the end, or with waves in it. */
  line(length, { part = 'straight', rise = 0, waves = 0, high = 0.0065, ...more } = {}) {
    const n = Math.max(1, Math.round(length / 0.02));
    const F = this.ahead;
    for (let m = 0; m < n; m += 1) {
      const t = m / n;
      const y = this.y + rise * eased(t) + (waves ? high * (1 - Math.cos(2 * Math.PI * t * waves)) : 0);
      this.put([this.x + F[0] * length * t, y, this.z + F[2] * length * t], [0, 1, 0], part, more);
    }
    this.go(length);
    this.y += rise;
    return this;
  }

  /** Round to the left (or, `degrees` under nothing, to the right). */
  bend(degrees, radius, { part = 'bend', rise = 0, ...more } = {}) {
    const turn = (degrees * Math.PI) / 180;
    const side = Math.sign(turn);
    const n = Math.max(2, Math.round((Math.abs(turn) * radius) / 0.02));
    const L = this.left;
    const middle = [this.x + L[0] * radius * side, this.z + L[2] * radius * side];
    const from = this.heading;
    const at = (a) => [middle[0] + Math.sin(a) * radius * side, middle[1] + Math.cos(a) * radius * side];
    for (let m = 0; m < n; m += 1) {
      const [x, z] = at(from + (turn * m) / n);
      this.put([x, this.y + rise * eased(m / n), z], [0, 1, 0], part, more);
    }
    [this.x, this.z] = at(from + turn);
    this.heading = from + turn;
    this.y += rise;
    return this;
  }

  /**
   * A jump: a ramp bending up to its lip, a gap, and a landing that bends
   * level again at `down` below where the ramp began. Over the gap the line
   * is the way a robot a little under the speed it is built for flies:
   * slower, and it comes down short of the other side.
   */
  jump({ angle = 26, run = 0.24, gap = 0.29, down = 0, speed = BUILT_FOR * 0.92, ...more } = {}) {
    const F = this.ahead;
    const steep = (angle * Math.PI) / 180;
    const R = run / steep;
    const base = [this.x, this.y, this.z];
    const put = (x, y, a, part) => this.put([base[0] + F[0] * x, y, base[2] + F[2] * x], [-F[0] * Math.sin(a), Math.cos(a), -F[2] * Math.sin(a)], part, more);
    const steps = Math.max(3, Math.round(run / 0.02));
    for (let m = 0; m < steps; m += 1) {
      const a = (steep * m) / steps;
      put(R * Math.sin(a), base[1] + R * (1 - Math.cos(a)), a, 'ramp');
    }
    const lip = [R * Math.sin(steep), base[1] + R * (1 - Math.cos(steep))];
    const vx = speed * Math.cos(steep);
    const vy = speed * Math.sin(steep);
    const high = (x) => lip[1] + (vy / vx) * x - (G * x * x) / (2 * vx * vx);
    const slope = (x) => Math.atan(vy / vx - (G * x) / (vx * vx));
    const over = Math.round(gap / 0.02);
    for (let m = 0; m < over; m += 1) put(lip[0] + (gap * m) / over, high((gap * m) / over), slope((gap * m) / over), 'gap');
    const falls = -slope(gap);
    const to = base[1] - down;
    const Q = (high(gap) - to) / (1 - Math.cos(falls));
    const n = Math.max(3, Math.round((Q * falls) / 0.02));
    for (let m = 0; m < n; m += 1) {
      const a = falls * (1 - m / n);
      put(lip[0] + gap + Q * (Math.sin(falls) - Math.sin(a)), to + Q * (1 - Math.cos(a)), -a, 'landing');
    }
    this.go(lip[0] + gap + Q * Math.sin(falls));
    this.y = to;
    return this;
  }

  /** Up, over and round, moving `across` to its left as it goes, so that it comes down beside where it went up. */
  loop({ radius = 0.165, across = 0.25 } = {}) {
    const F = this.ahead;
    const L = this.left;
    const n = Math.round((2 * Math.PI * radius) / 0.02);
    for (let m = 0; m < n; m += 1) {
      const a = (2 * Math.PI * m) / n;
      const over = across * smooth(m / n);
      const on = radius * Math.sin(a);
      this.put([this.x + F[0] * on + L[0] * over, this.y + radius * (1 - Math.cos(a)), this.z + F[2] * on + L[2] * over], [-F[0] * Math.sin(a), Math.cos(a), -F[2] * Math.sin(a)], 'loop', { rail: true });
    }
    this.x += L[0] * across;
    this.z += L[2] * across;
    return this;
  }

  /** A corkscrew: round an axis that runs the way the track does, over its head and down the other side. */
  roll({ radius = 0.11, long = 1 } = {}) {
    const F = this.ahead;
    const L = this.left;
    const n = Math.round((long * 1.25) / 0.02);
    for (let m = 0; m < n; m += 1) {
      const t = m / n;
      const a = 2 * Math.PI * t * t * t * (t * (t * 6 - 15) + 10);
      const on = long * t;
      const over = radius * Math.sin(a);
      this.put([this.x + F[0] * on + L[0] * over, this.y + radius * (1 - Math.cos(a)), this.z + F[2] * on + L[2] * over], [-L[0] * Math.sin(a), Math.cos(a), -L[2] * Math.sin(a)], 'roll', { rail: true });
    }
    this.go(long);
    return this;
  }

  /** Straight on until it is level with a place: `{ x }` or `{ z }`. */
  to(place, more) {
    const F = this.ahead;
    const length = place.x !== undefined ? (place.x - this.x) / F[0] : (place.z - this.z) / F[2];
    if (length < -0.005) this.over = Math.max(this.over ?? 0, -length);
    return length > 0.005 ? this.line(length, more) : this;
  }

  /** Straight on to where it began. `astray` is by how much it misses. */
  close(more) {
    this.to(Math.abs(this.ahead[0]) > 0.7 ? { x: this.home[0] } : { z: this.home[1] }, more);
    this.astray = Math.max(this.over ?? 0, Math.hypot(this.home[0] - this.x, this.home[1] - this.z, this.y - DECK) - 0.005);
    return this;
  }
}

/** Evenly from 0 to 1, eased only at the ends: a long climb without a kink where it begins. */
function eased(t) {
  const b = 0.16;
  const m = 1 / (1 - b);
  if (t < b) return (m * t * t) / (2 * b);
  if (t > 1 - b) return 1 - (m * (1 - t) ** 2) / (2 * b);
  return m * (t - b / 2);
}

const open = { rail: false };

/**
 * The four tracks. `draw` lays the line; `paddock` is where the rivals stand
 * and watch, `[x, z]` its middle and which way they face (radians to the left
 * of the front), `stage` where the crowd stands and how large, `under` what
 * the jump goes over. Each is about 2.2 m long at its real size.
 */
export const TRACKS = {
  loop: {
    id: 'loop',
    name: 'Big Loop',
    words: 'A jump over parked karts, and a loop to go right round.',
    draw: () => new Pen(-0.62, 0.46)
      .line(0.22, open).mark('start').line(0.2, open).jump(open).to({ x: 0.6 }, open)
      .bend(90, 0.46).mark('cells').bend(90, 0.46)
      .to({ x: 0.2 }, { rail: true }).mark('pad', { wide: 0.12, on: -0.27 })
      .loop().line(0.21, { rail: true }).line(0.6, { waves: 3, ...open }).to({ x: -0.62 }, open).mark('cells')
      .bend(158, 0.335).mark('pad', { d: 0.045 }).bend(22, 0.335).close(open),
    paddock: { at: [-0.12, 0.13] },
    stage: { at: [0.6, 0], size: 1 },
    under: 'karts',
  },
  cross: {
    id: 'cross',
    name: 'Crossover',
    words: 'A figure of eight that jumps over itself, and over whoever is passing below.',
    draw: () => new Pen(0.62, 0.6, Math.PI)
      .line(0.2, open).mark('start').to({ x: 0.28 }, open).bend(-90, 0.28)
      .line(0.64, open).mark('cells', { on: 0.05 })
      .bend(90, 0.28).mark('pad', { wide: 0.12, on: 0.13 }).to({ x: -0.62 }, { rail: true })
      .bend(180, 0.3, { rise: 0.13 })
      .to({ x: -0.345 }, { rise: 0.02, rail: true })
      .jump({ run: 0.2, angle: 24, gap: 0.3, down: 0.02, ...open })
      .to({ x: 0.62 }, { rail: true, rise: -0.02 }).mark('cells')
      .bend(-180, 0.3, { rise: -0.11 }).close(open),
    paddock: { at: [-0.5, 0.42] },
    stage: { at: [0.5, -0.43], size: 0.82 },
    under: null,
  },
  roll: {
    id: 'roll',
    name: 'Corkscrew',
    words: 'Up over the duck pond, then upside down through the corkscrew.',
    draw: () => new Pen(-0.64, 0.45)
      .line(0.14, open).mark('start').line(0.38, open)
      .jump({ gap: 0.2, down: -0.05, ...open }).to({ x: 0.64 }, { rail: true })
      .bend(100, 0.45, { rise: 0.03 }).mark('cells').bend(80, 0.45, { rise: 0.025 }).mark('pad', { wide: 0.12, on: -0.06 })
      .line(0.1, { rail: true }).roll({ long: 1.08 }).to({ x: -0.64 }, { rail: true })
      .bend(110, 0.45, { rise: -0.07 }).mark('cells').bend(70, 0.45, { rise: -0.035 }).close(open),
    paddock: { at: [-0.18, 0.02] },
    stage: { at: [0.62, 0], size: 0.95 },
    under: 'ducks',
  },
  tower: {
    id: 'tower',
    name: 'Tower',
    words: 'Up the spiral, then one long leap over the town.',
    draw: () => new Pen(-0.62, 0.34)
      .line(0.32, open).mark('start').line(0.3, { waves: 2, high: 0.005, ...open }).to({ x: 0.64 }, open).mark('cells', { on: -0.1 })
      .bend(540, 0.34, { rise: 0.36, part: 'spiral', bank: 0.42, rail: true })
      .mark('cells', { on: -0.9 }).line(0.2, { rail: true })
      .jump({ angle: 11, run: 0.13, gap: 0.38, down: 0.36, speed: BUILT_FOR * 0.88, ...open }).to({ x: -0.62 }, open)
      .bend(120, 0.34).mark('pad', { d: 0.04 }).bend(60, 0.34).close(open),
    paddock: { at: [-0.15, 0.04] },
    stage: { at: [-0.62, 0], size: 0.62 },
    under: 'town',
  },
};

/**
 * The ribbon, sampled every 5 mm round. Each sample: `P` its middle, `T`,
 * `L` and `N`; `kg`, how it turns to the left in its own surface; `kn`, how
 * it bends towards its up (the loop) or away from it (a crest); `part`, what
 * it belongs to; `rail`, whether it has a lip at its edges; `gone`, whether
 * there is no surface there (a gap). `jumps` and `rolls` say where they are.
 */
export class Ribbon {
  constructor(track = TRACKS.loop) {
    this.track = track;
    const pen = track.draw();
    this.astray = pen.astray;
    const { points } = pen;
    const M = points.length;
    // A cubic B-spline through them, close enough to pass 1 mm by, and smooth.
    const at = (i, f) => {
      const w = [(1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6, f ** 3 / 6];
      let p = [0, 0, 0];
      let up = [0, 0, 0];
      for (let k = 0; k < 4; k += 1) {
        const q = points[(i + k - 1 + M) % M];
        p = plus(p, q.p, w[k]);
        up = plus(up, q.up, w[k]);
      }
      return { p, up, from: points[(i + (f < 0.5 ? 0 : 1)) % M] };
    };
    const FINE = 16;
    // Measured from the start line.
    const first = pen.marks.start[0].at;
    const round = [];
    for (let i = 0; i < M; i += 1) for (let k = 0; k < FINE; k += 1) round.push(at((first + i) % M, k / FINE));
    const far = [0];
    for (let i = 1; i <= round.length; i += 1) {
      const a = round[i - 1].p;
      const b = round[i % round.length].p;
      far.push(far[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    const whole = far[round.length];
    this.count = Math.round(whole / SAMPLE);
    this.step = whole / this.count;
    this.length = whole;
    const samples = [];
    let j = 0;
    for (let i = 0; i < this.count; i += 1) {
      const s = i * this.step;
      while (far[j + 1] < s) j += 1;
      const f = (s - far[j]) / (far[j + 1] - far[j] || 1);
      const a = round[j];
      const b = round[(j + 1) % round.length];
      const { part, rail, bank } = (f < 0.5 ? a : b).from;
      samples.push({ s, P: plus(times(a.p, 1 - f), b.p, f), up: unit(plus(times(a.up, 1 - f), b.up, f)), part, asked: rail, most: bank ?? 1.05 });
    }
    this.samples = samples;
    this.straighten();
    const n = this.count;
    /** Eased by averaging over `reach` samples either way, `many` times. */
    const calm = (values, reach, many) => {
      let v = values;
      for (let m = 0; m < many; m += 1) {
        let sum = 0;
        for (let k = -reach; k <= reach; k += 1) sum += v[(k + n) % n];
        const out = [];
        for (let i = 0; i < n; i += 1) {
          out.push(sum / (2 * reach + 1));
          sum += v[(i + reach + 1) % n] - v[(i - reach + n) % n];
        }
        v = out;
      }
      return v;
    };
    // The banks: as steep as the speed they are built for asks, eased in and out.
    const banks = calm(samples.map((q) => (q.part === 'bend' || q.part === 'spiral' ? clamp(Math.atan((q.kg * BUILT_FOR ** 2) / G), -q.most, q.most) : 0)), Math.round(0.11 / this.step), 2);
    // None on a jump, a loop or a corkscrew, and going to none before one.
    const stunt = samples.map((q) => ['loop', 'roll', 'ramp', 'gap', 'landing'].includes(q.part));
    const clear = Math.round(0.24 / this.step);
    const free = stunt.map((_, i) => {
      for (let k = 0; k <= clear; k += 1) if (stunt[(i + k) % n] || stunt[(i - k + n) % n]) return smooth(k / clear);
      return 1;
    });
    samples.forEach((q, i) => {
      q.bank = banks[i] * free[i];
      // In a corkscrew it faces the way a robot at that speed is pressed, so that nothing pulls it aside.
      if (q.part === 'roll') q.up = unit(plus([0, G, 0], plus(times(q.L, q.kg), q.N, q.kn), 1.12 * BUILT_FOR ** 2));
      else if (q.bank) {
        // The surface leans into the turn, its inner edge staying where it was.
        q.up = unit(plus(times(q.N, Math.cos(q.bank)), q.L, Math.sin(q.bank)));
        q.P = plus(q.P, [0, 1, 0], HALF_WIDTH * Math.abs(Math.sin(q.bank)));
      } else q.up = q.N;
    });
    // Into the corkscrew and out of it without a kink.
    if (samples.some((q) => q.part === 'roll')) {
      const about = Math.round(0.14 / this.step);
      const faces = [0, 1, 2].map((k) => calm(samples.map((q) => q.up[k]), 10, 3));
      const close = samples.map((_, i) => { for (let k = -about; k <= about; k += 4) if (samples[(i + k + n) % n].part === 'roll') return true; return false; });
      samples.forEach((q, i) => { if (close[i]) q.up = unit([faces[0][i], faces[1][i], faces[2][i]]); });
    }
    this.straighten();
    for (const q of samples) {
      q.gone = q.part === 'gap';
      q.rail = !q.gone && (q.asked ?? Math.abs(q.bank) > 0.12);
      if (Math.abs(q.bank) > 0.12) q.rail = true;
    }
    // Where each jump and each time over its head is, in the order they come.
    const spans = (parts) => {
      const found = [];
      for (let i = 0; i < n; i += 1) {
        if (!parts.includes(samples[i].part) || parts.includes(samples[(i - 1 + n) % n].part)) continue;
        let k = 0;
        while (parts.includes(samples[(i + k + 1) % n].part) && k < n) k += 1;
        found.push([samples[i].s, samples[(i + k) % n].s]);
      }
      return found;
    };
    const ramps = spans(['ramp']);
    const gaps = spans(['gap']);
    const landings = spans(['landing']);
    this.jumps = ramps.map((ramp, i) => ({ ramp, gap: gaps[i], landing: landings[i], whole: [ramp[0], landings[i][1]] }));
    this.rolls = spans(['loop', 'roll']);
    const place = (mark) => this.wrap(far[((mark.at - first + M) % M) * FINE] + (mark.on ?? 0));
    this.pads = (pen.marks.pad ?? []).map((mark) => ({ s: place(mark), d: mark.d ?? 0, length: 0.11, width: mark.wide ?? 0.075 }));
    this.cells = (pen.marks.cells ?? []).map(place);
  }

  /** The way it runs, its left and its up at every sample, and how it bends. */
  straighten() {
    const { samples, count: n, step } = this;
    for (let i = 0; i < n; i += 1) {
      const a = samples[(i - 1 + n) % n].P;
      const b = samples[(i + 1) % n].P;
      const q = samples[i];
      q.T = unit(plus(b, a, -1));
      q.N = unit(plus(q.up, q.T, -dot(q.up, q.T)));
      q.L = cross(q.N, q.T);
    }
    const bend = samples.map((q, i) => times(plus(samples[(i + 2) % n].T, samples[(i - 2 + n) % n].T, -1), 1 / (4 * step)));
    samples.forEach((q, i) => {
      // A little averaging: a bend measured over 2 cm is noisy.
      let k = [0, 0, 0];
      for (let m = -3; m <= 3; m += 1) k = plus(k, bend[(i + m + n) % n], 1 / 7);
      q.kg = dot(k, q.L);
      q.kn = dot(k, q.N);
    });
  }

  wrap(s) {
    const { length } = this;
    return ((s % length) + length) % length;
  }

  /** The sample nearest `s`. */
  near(s) {
    return this.samples[Math.round(this.wrap(s) / this.step) % this.count];
  }

  /** Everything at `s`, between the samples. */
  at(s) {
    const x = this.wrap(s) / this.step;
    const i = Math.floor(x) % this.count;
    const f = x - Math.floor(x);
    const a = this.samples[i];
    const b = this.samples[(i + 1) % this.count];
    const mix = (p, q) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
    const T = unit(mix(a.T, b.T));
    let N = mix(a.N, b.N);
    N = unit(plus(N, T, -dot(N, T)));
    const near = f < 0.5 ? a : b;
    return { P: mix(a.P, b.P), T, N, L: cross(N, T), s: this.wrap(s), kg: a.kg + (b.kg - a.kg) * f, kn: a.kn + (b.kn - a.kn) * f, part: near.part, rail: near.rail, gone: near.gone, bank: near.bank };
  }

  /** How far round from `a` to `b`, the shorter way: ahead is positive. */
  apart(a, b) {
    let gap = this.wrap(b - a);
    if (gap > this.length / 2) gap -= this.length;
    return gap;
  }

  within(s, [from, to], before = 0, after = 0) {
    const x = this.wrap(s - from + before);
    return x <= this.wrap(to - from) + before + after;
  }

  /** The jump, or the time over its head, that `s` is in, or within `before` and `after` of; null in none. */
  jumpAt(s, before = 0, after = 0) {
    return this.jumps.find((jump) => this.within(s, jump.whole, before, after)) ?? null;
  }

  rollAt(s, before = 0, after = 0) {
    return this.rolls.find((roll) => this.within(s, roll, before, after)) ?? null;
  }

  /** The place on it nearest a point in space, or null further off than `most`. */
  nearestTo(point, most = 0.4) {
    let best = null;
    const look = (i) => {
      const q = this.samples[(i + this.count) % this.count];
      const far = (q.P[0] - point[0]) ** 2 + (q.P[1] - point[1]) ** 2 + (q.P[2] - point[2]) ** 2;
      if (!best || far < best.far) best = { far, i, q };
    };
    for (let i = 0; i < this.count; i += 6) look(i);
    const around = best.i;
    for (let k = -5; k <= 5; k += 1) look(around + k);
    return best.far < most * most ? best.q : null;
  }
}

// ------------------------------------------------------------------ turning things in space

const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qAbout = (axis, angle) => { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; };
const qUnit = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
/** The turn that takes x, y and z onto three directions square to one another. */
function qFrom(x, y, z) {
  const t = x[0] + y[1] + z[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2;
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}
export function turn(q, v) {
  const [x, y, z, w] = q;
  const c = cross([x, y, z], v);
  const t = [2 * c[0], 2 * c[1], 2 * c[2]];
  return plus(plus(v, t, w), cross([x, y, z], t));
}
function qMix(a, b, f) {
  const same = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qUnit(a.map((v, i) => v + (b[i] * same - v) * f));
}

/** What of a fallen robot meets the ground: its wheel, its body and its head, as balls. */
const LUMPS = [{ up: 0.024, r: 0.024 }, { up: 0.058, r: 0.024 }, { up: 0.092, r: 0.022 }].map(({ up, r }) => ({ up: up * SIZE, r: r * SIZE }));
/** Its middle, above the bottom of the wheel. */
const MIDDLE = 0.055 * SIZE;

// ------------------------------------------------------------------ the race

/**
 * The race: four robots round the ribbon. Yours is driven from outside, as a
 * remote-controlled car is: `input.throttle` (1 ahead, -1 to brake and then
 * back), `input.steer` (-1 right to 1 left, as the robot sees it), `jump`
 * (true for one step: a hop, or in the air a somersault) and `use` (true for
 * one step: the pick-up it holds).
 *
 * Put down, the set is in `practice`: you ride round as you like while the
 * rivals stand and watch. `start()` lines everyone up and puts the lights on.
 * `step(dt)` runs it on; `takeEvents()` gives what happened since it was last
 * asked (for sounds and faces): `light`, `go`, `lap`, `lapTrace`, `finish`,
 * `boost`, `pad`, `cell`, `item`, `use`, `hop`, `flip`, `stunt`, `land`,
 * `bump`, `rail`, `pulse`, `shaken`, `dodge`, `fall`, `thud`, `rise`, `back`.
 */
export class Race {
  constructor(ribbon = new Ribbon(), { seed = 1, laps = LAPS } = {}) {
    this.ribbon = ribbon;
    this.laps = laps;
    this.seed = seed;
    this.input = { throttle: 0, steer: 0, jump: false, use: false };
    this.events = [];
    this.track = ribbon.track;
    this.pads = ribbon.pads;
    this.cells = [];
    for (const s of ribbon.cells) {
      for (const d of [-0.075, -0.025, 0.025, 0.075]) this.cells.push({ s, d, back: 0 });
    }
    this.reset();
  }

  /** Your robot behind the line, the rivals in the paddock, the lights out: free to ride round. */
  reset(seed = this.seed) {
    this.seed = seed;
    this.random = seeded(seed);
    this.phase = 'practice';
    this.clock = 0;
    this.time = 0;
    this.lights = 0;
    this.finishers = 0;
    this.pulses = [];
    this.events.length = 0;
    Object.assign(this.input, { throttle: 0, steer: 0, jump: false, use: false });
    for (const cell of this.cells) cell.back = 0;
    this.bots = ROBOTS.map((robot, n) => ({
      n, ...robot, you: !robot.ai, autopilot: false, parked: false,
      s: 0, d: 0, h: 0, vh: 0, psi: 0, v: 0, slip: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, wantPitch: 0, wantRoll: 0, spin: 0, steer: 0, squash: 0, balance: 1,
      mode: 'ride', since: 0, flip: 0, flipping: false, flips: 0, springing: false, held: 0, body: null, from: null,
      boost: 0, boostKind: null, magnet: 0, pulled: null, shaken: 0, fresh: 0, item: null, roulette: 0,
      progress: 0, lap: 0, lapStart: 0, lapTimes: [], bestLap: null, finished: false, finishTime: null, finishPlace: null, place: n + 1, trace: null,
      wander: this.random() * 7, bias: 0, dares: false, falls: 0, stunts: 0, mood: 'calm', moodFor: 0,
    }));
    this.you = this.bots[0];
    for (const bot of this.bots) {
      this.line(bot);
      if (!bot.you) this.park(bot);
    }
    this.rank();
  }

  /** A robot at its place behind the start line, still. */
  line(bot) {
    const spot = GRID[bot.n];
    Object.assign(bot, { parked: false, s: this.ribbon.wrap(-spot.back), d: spot.lane, progress: -spot.back, mode: 'ride', v: 0, slip: 0, h: 0, vh: 0, psi: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, flip: 0, flipping: false, body: null, fresh: 0, shaken: 0 });
  }

  park(bot) {
    Object.assign(bot, { parked: true, mode: 'ride', v: 0, h: 0, progress: -Infinity, body: null, mood: 'calm', moodFor: 0 });
  }

  /** Everyone behind the line, and the lights begin. */
  start(seed = this.seed + 1) {
    if (this.phase === 'countdown' || this.phase === 'racing') return;
    this.reset(seed);
    for (const bot of this.bots) this.line(bot);
    this.rank();
    this.phase = 'countdown';
  }

  /** Back to riding round freely, where you are; the rivals back to watching. */
  practise() {
    this.phase = 'practice';
    this.pulses = [];
    for (const bot of this.bots) {
      bot.autopilot = false;
      if (!bot.you) this.park(bot);
    }
    Object.assign(this.you, { lap: 0, lapTimes: [], bestLap: null, finished: false, finishTime: null, finishPlace: null, progress: this.you.s, trace: null });
    this.rank();
  }

  takeEvents() {
    const events = this.events.slice();
    this.events.length = 0;
    return events;
  }

  tell(type, bot, more = {}) {
    this.events.push({ type, bot: bot.n, ...more });
  }

  feel(bot, mood, seconds = 1.2) {
    bot.mood = mood;
    bot.moodFor = seconds;
  }

  standings() {
    return this.bots.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return a.progress === b.progress ? a.n - b.n : b.progress - a.progress;
    });
  }

  rank() {
    this.standings().forEach((bot, i) => { bot.place = i + 1; });
  }

  /** Run on by `dt` seconds, in short steps. */
  step(dt) {
    let left = Math.min(Math.max(0, dt), LONGEST_FRAME_S);
    while (left > 1e-9) {
      const h = Math.min(STEP, left);
      this.tick(h);
      left -= h;
      // Pressed, not held: one step's worth.
      this.input.jump = false;
      this.input.use = false;
    }
  }

  tick(h) {
    this.time += h;
    for (const bot of this.bots) {
      bot.moodFor = Math.max(0, bot.moodFor - h);
      if (!bot.moodFor) bot.mood = 'calm';
    }
    if (this.phase === 'countdown') {
      this.clock += h;
      const lit = Math.min(3, Math.floor(this.clock));
      while (this.lights < lit) {
        this.lights += 1;
        this.events.push({ type: 'light', n: this.lights });
      }
      for (const bot of this.bots) this.move(bot, WAITING, h);
      if (this.clock >= COUNTDOWN_S + 1) {
        this.phase = 'racing';
        this.clock = 0;
        for (const bot of this.bots) bot.lapStart = 0;
        this.you.trace = [this.noted(this.you, 0)];
        this.events.push({ type: 'go' });
      }
      return;
    }
    this.clock += h;
    for (const cell of this.cells) cell.back = Math.max(0, cell.back - h);
    const moving = this.bots.filter((bot) => !bot.parked);
    for (const bot of moving) this.move(bot, bot.you && !bot.autopilot ? this.yourControl() : this.rivalControl(bot, h), h);
    this.pulse(moving, h);
    this.bump(moving);
    for (const bot of moving) {
      this.follow(bot);
      this.touch(bot);
    }
    const { you } = this;
    if (you.trace && this.phase === 'racing') {
      const t = this.clock - you.lapStart;
      if (t - you.trace[you.trace.length - 1][0] >= GHOST_EVERY_S - 1e-9) you.trace.push(this.noted(you, t));
    }
    this.rank();
    if (this.phase === 'racing' && this.bots.every((bot) => bot.finished)) this.phase = 'finished';
  }

  noted(bot, t) {
    return [t, bot.s, bot.d, bot.h, bot.psi, bot.pitch + bot.flip * 2 * Math.PI, bot.roll];
  }

  yourControl() {
    const { input } = this;
    return { throttle: clamp(input.throttle, -1, 1), steer: clamp(input.steer, -1, 1), jump: input.jump, use: input.use };
  }

  // ---------------------------------------------------------------- rivals

  /** How a rival races: its lane, round whoever is in front, the jump at full speed, its nerve for a somersault, its pick-ups by its temper. */
  rivalControl(bot, h) {
    const { ribbon } = this;
    const ai = bot.ai || { temper: 'eager', pace: 0.99, lane: 0, nerve: 0.6, sharp: 1 };
    bot.wander += h * 0.7;
    let lane = ai.lane + Math.sin(bot.wander) * 0.02;
    for (const other of this.bots) {
      if (other === bot || other.parked) continue;
      const gap = ribbon.apart(bot.s, other.s);
      if (gap > 0 && gap < 0.2 && Math.abs(other.d - bot.d) < 0.06) lane += (other.d > bot.d ? -1 : 1) * 0.06;
      // One lying on the track is gone round from further off.
      if (gap > 0 && gap < 0.45 && other.mode !== 'ride' && Math.abs(other.d - bot.d) < 0.08) lane += (other.d > bot.d ? -1 : 1) * 0.07;
    }
    // Straight over the jump, and up the middle of the loop.
    const stunt = ribbon.jumpAt(bot.s, 0.25) || ribbon.rollAt(bot.s, 0.15, 0.02);
    bot.bias += (clamp(lane, -0.075, 0.075) * (stunt ? 0.8 : 1) - bot.bias) * Math.min(1, h * 3);
    const steer = clamp((bot.bias - bot.d) * 9 - bot.psi * 0.5, -1, 1);
    const gap = bot.progress - this.you.progress;
    const band = bot.autopilot || !Number.isFinite(gap) ? 0.97 : clamp(1 - gap * 0.035, 0.95, 1.05);
    // Flat out for a stunt, whatever its pace.
    let throttle = ribbon.jumpAt(bot.s, 0.7) || ribbon.rollAt(bot.s, 0.5) ? 1 : ai.pace * band;
    if (bot.shaken > 0) throttle *= 0.55;
    let jump = false;
    if (bot.mode === 'air' && !bot.flipping && !bot.flips && !bot.springing) {
      if (ribbon.near(bot.s).gone && bot.dares && bot.since > 0.03) jump = true;
    } else if (bot.mode === 'ride') {
      const ahead = ribbon.jumpAt(bot.s);
      if (ahead !== bot.jumping) {
        bot.jumping = ahead;
        bot.dares = Boolean(ahead) && this.random() < ai.nerve;
      }
      // A hop just at the lip gives the time for a somersault.
      if (bot.dares && ahead && ribbon.within(bot.s, [ahead.gap[0] - 0.02, ahead.gap[0]])) jump = true;
      for (const pulse of this.pulses) {
        if (pulse.by === bot.n || pulse.seen[bot.n]) continue;
        const near = Math.abs(ribbon.apart(pulse.s, bot.s));
        if (near - pulse.r < 0.11) {
          pulse.seen[bot.n] = true;
          if (this.random() < ai.sharp) jump = true;
        }
      }
    }
    return { throttle, steer, jump, use: this.rivalUses(bot) };
  }

  rivalUses(bot) {
    if (!bot.item || bot.roulette > 0 || bot.autopilot || bot.mode !== 'ride') return false;
    const { ribbon } = this;
    const ahead = this.bots.some((other) => other !== bot && !other.parked && other.progress - bot.progress > 0.12 && other.progress - bot.progress < 1.6);
    const close = this.bots.filter((other) => other !== bot && !other.parked && Math.abs(ribbon.apart(bot.s, other.s)) < 0.32 && other.h < PULSE.high).length;
    const temper = bot.ai ? bot.ai.temper : 'eager';
    if (bot.item === 'magnet') return (ahead && bot.held > 0.4) || bot.held > 5;
    if (bot.item === 'pulse') return close >= (temper === 'sly' ? 1 : temper === 'gruff' ? 1 : 2) || (close && bot.held > 2) || bot.held > 7;
    return bot.held > (temper === 'eager' ? 0.3 : 1.5) && this.springs(bot);
  }

  /** Whether a spring may go off here: not in the loop, on the ramp or over the gap. */
  springs(bot) {
    const { ribbon } = this;
    return bot.mode === 'ride' && ribbon.near(bot.s).N[1] > 0.55
      && !ribbon.rollAt(bot.s, 1.1, 0.02) && !ribbon.jumpAt(bot.s, 1.1);
  }

  // ---------------------------------------------------------------- moving

  move(bot, control, h) {
    bot.since += h;
    bot.fresh = Math.max(0, bot.fresh - h);
    bot.boost = Math.max(0, bot.boost - h);
    if (!bot.boost) bot.boostKind = null;
    bot.shaken = Math.max(0, bot.shaken - h);
    bot.squash *= Math.exp(-9 * h);
    if (bot.item && bot.roulette <= 0) bot.held += h;
    if (bot.roulette > 0) {
      bot.roulette -= h;
      if (bot.roulette <= 0) {
        bot.roulette = 0;
        bot.held = 0;
        this.tell('item', bot, { item: bot.item });
      }
    }
    if (bot.magnet > 0) this.pull(bot, h);
    if (control.use && bot.item && bot.roulette <= 0) this.use(bot);
    if (bot.mode === 'ride' || bot.mode === 'air') this.ride(bot, control, h);
    else if (bot.mode === 'tumble') this.tumble(bot, h);
    else if (bot.mode === 'rise') this.rise(bot);
    else this.comeBack(bot);
    bot.spin += (bot.mode === 'tumble' ? bot.v * Math.exp(-bot.since * 2) : bot.v) * h / BOT.wheel;
  }

  /**
   * On its wheel, or in the air above the ribbon. What holds it to the ribbon
   * is gravity and the way it bends; where that is less than nothing (a crest
   * taken fast, the top of the loop taken slowly) it leaves it.
   */
  ride(bot, control, h) {
    const { ribbon } = this;
    const q = ribbon.at(bot.s);
    const c = Math.cos(bot.psi);
    const w = Math.sin(bot.psi);
    // Gravity along the wheel, to its left, and into the ribbon.
    const ahead = -G * (q.T[1] * c + q.L[1] * w);
    const left = -G * (q.L[1] * c - q.T[1] * w);
    const press = G * q.N[1] + bot.v * bot.v * c * c * q.kn;
    const grounded = bot.mode === 'ride';
    bot.steer += (control.steer - bot.steer) * Math.min(1, h * 12);

    if (grounded && (q.gone || (press < 0 && bot.magnet <= 0))) {
      // Off a crest or the lip it flies on; from the loop's ceiling it falls.
      if (q.N[1] < 0.35 && !q.gone) return this.fall(bot, 'loop');
      this.takeOff(bot, 0);
    } else if (grounded && control.jump && q.N[1] > 0.3) {
      this.takeOff(bot, HOP * Math.min(1, 0.6 + 0.4 * q.N[1]));
      this.tell('hop', bot);
    } else if (!grounded && control.jump && !bot.flipping && bot.since > 0.02 && !bot.springing) {
      bot.flipping = true;
      bot.flip = 0;
      this.tell('flip', bot);
    }

    // How firmly it stands: what is under it, or in the air the flywheel alone.
    const weight = Math.max(0.7, press + (bot.magnet > 0 ? 3 : 0));
    const shaken = bot.shaken > 0;
    const top = (bot.magnet > 0 || bot.boost > 0 ? BOOST_TOP : TOP_SPEED) * (shaken ? 0.62 : 1);
    const motor = bot.boost > 0 || bot.magnet > 0 ? BOOST_MOTOR : MOTOR;
    const throttle = bot.boost > 0 || bot.magnet > 0 ? Math.max(1, control.throttle) : control.throttle;
    if (bot.mode === 'ride') {
      const target = throttle >= 0 ? top * throttle : bot.v > 0.02 ? 0 : REVERSE_TOP * throttle;
      let asked = (target - bot.v) * (throttle > 0 ? 6 : throttle < 0 ? 5 : 1.6);
      // Eased back to the top speed from above it, not braked.
      if (throttle > 0 && bot.v > target) asked = Math.max(asked, -0.7);
      asked = clamp(asked, -2.4, motor);
      const push = this.balance(bot, 'pitch', asked - ahead, weight, motor, shaken, control.throttle, h);
      bot.v += (push + ahead) * h;

      // The way it is asked to point, and the turning that takes.
      const along = (bot.v * c) / Math.max(0.2, 1 - q.kg * bot.d);
      const turning = FOLLOWS * q.kg * along + 7 * (bot.steer * STEER_ANGLE * clamp(Math.abs(bot.v) / 0.3, 0.25, 1) * (bot.v < -0.01 ? -1 : 1) - bot.psi);
      const speed = Math.max(0.22, Math.abs(bot.v));
      const wanted = clamp(turning, -7, 7) * speed;
      const side = this.balance(bot, 'roll', wanted - left, weight, GRIP * weight, shaken, control.steer, h);
      const turned = (side + left) / speed;
      bot.psi += (turned - q.kg * along) * h;
      // What the tyre could not hold slides.
      const short = wanted - left - side;
      if (Math.abs(short) > 1.5) bot.slip -= Math.sign(short) * (Math.abs(short) - 1.5) * 0.4 * h;
      bot.slip *= Math.exp(-7 * h);
      bot.h = 0;
      bot.vh = 0;
      if (this.topples(bot)) return this.fall(bot, 'balance');
    } else {
      bot.vh -= press * h;
      bot.h += bot.vh * h;
      bot.slip *= Math.exp(-1.5 * h);
      // It goes with the track's turning in the air, and rights itself slowly.
      const along = (bot.v * c) / Math.max(0.2, 1 - q.kg * bot.d);
      bot.psi += (3 * (bot.steer * 0.35 - bot.psi)) * h;
      void along;
      for (const [lean, rate] of [['pitch', 'pitchRate'], ['roll', 'rollRate']]) {
        bot[rate] += (-60 * bot[lean] - 11 * bot[rate]) * h;
        bot[lean] += bot[rate] * h;
      }
      bot.wantPitch = 0;
      bot.wantRoll = 0;
      if (bot.flipping) {
        bot.flip += h / (bot.springing ? 0.62 : FLIP_S);
        if (bot.flip >= 1) {
          bot.flip = 0;
          bot.flipping = false;
          bot.flips += 1;
        }
      }
    }

    // On round.
    const along = (bot.v * Math.cos(bot.psi) - bot.slip * Math.sin(bot.psi)) / Math.max(0.2, 1 - q.kg * bot.d);
    const across = bot.v * Math.sin(bot.psi) + bot.slip * Math.cos(bot.psi);
    const before = bot.s;
    bot.s = ribbon.wrap(bot.s + along * h);
    bot.d += across * h;
    bot.progress += along * h;

    const here = ribbon.near(bot.s);
    if (bot.mode === 'air') {
      if (!here.gone && bot.h <= 0) {
        // Down on the ribbon; short of the landing, into its edge.
        if (ribbon.near(before).gone && bot.h < -0.027) return this.fall(bot, 'short');
        if (bot.h > -0.03) return this.land(bot);
      }
      if (bot.h < -0.035) return this.fall(bot, 'short');
      if (Math.abs(bot.d) > HALF_WIDTH + 0.06) return this.fall(bot, 'edge');
      return undefined;
    }
    const limit = HALF_WIDTH - 0.014;
    if (Math.abs(bot.d) > limit) {
      const side = Math.sign(bot.d);
      if (here.rail || bot.magnet > 0) {
        // The lip: turned back in, and knocked by it.
        const out = across * side;
        bot.d = side * limit;
        if (out > 0) {
          bot.psi -= side * Math.min(0.35, out * 1.6) + side * 0.02;
          bot.slip = 0;
          bot.v *= 1 - Math.min(0.12, out * 0.5);
          bot.rollRate -= side * out * 10;
          if (out > 0.09) this.tell('rail', bot, { strength: out });
        }
      } else if (Math.abs(bot.d) > HALF_WIDTH + 0.002) {
        return this.fall(bot, 'edge');
      }
    }
    return undefined;
  }

  /**
   * One way of leaning, forwards or to the side. `force` is what the wheel
   * would have to push with for what is asked of it; the lean that goes with
   * it is worked towards, the wheel moving under the body to hold it there
   * and the flywheel doing what is left, as far as it can. Returns what the
   * wheel does push with.
   */
  balance(bot, lean, force, weight, most, shaken, asked, h) {
    const rate = `${lean}Rate`;
    // (Worked towards, not leapt at: gone light over a crest, it would be asked to lie down for a moment.)
    const goal = lean === 'pitch' ? 'wantPitch' : 'wantRoll';
    bot[goal] += (clamp(Math.atan2(clamp(force, -most, most), Math.max(1.5, weight)), -0.95, 0.95) - bot[goal]) * Math.min(1, h * 18);
    const want = bot[goal];
    const off = bot[lean] - want;
    // Shaken, it holds itself badly, the worse the more is asked of it.
    const hold = shaken ? HOLD * 0.55 : HOLD;
    const calm = shaken ? CALM * (0.32 - 0.2 * Math.abs(asked)) : CALM;
    const wish = -hold * off - calm * bot[rate];
    const cos = Math.max(0.3, Math.cos(bot[lean]));
    const full = weight * Math.tan(clamp(bot[lean], -1.2, 1.2)) - (LEG * wish) / cos;
    const push = clamp(force + (full - force) * 0.3, -most, most);
    const falls = (weight * Math.sin(bot[lean]) - push * cos) / LEG;
    const wheel = clamp(wish - falls, -FLYWHEEL, FLYWHEEL);
    const jolt = shaken ? Math.sin(bot.since * 31 + bot.n * 2 + (lean === 'roll' ? 1.6 : 0)) * 48 * bot.shaken / SHAKEN_S : 0;
    bot[rate] += (falls + wheel + jolt) * h;
    bot[lean] += bot[rate] * h;
    return push;
  }

  topples(bot) {
    const off = Math.max(Math.abs(bot.pitch - bot.wantPitch), Math.abs(bot.roll - bot.wantRoll));
    bot.balance += (1 - clamp(off / TOPPLES, 0, 1) - bot.balance) * 0.1;
    return off > TOPPLES || Math.abs(bot.pitch) > 1.4 || Math.abs(bot.roll) > 1.4;
  }

  takeOff(bot, up) {
    bot.mode = 'air';
    bot.since = 0;
    bot.vh = up;
    bot.flips = 0;
    bot.flip = 0;
    bot.flipping = false;
  }

  land(bot) {
    const hard = Math.max(0, -bot.vh);
    if (bot.flipping && !(bot.springing && bot.flip > 0.7)) return this.fall(bot, 'flip');
    bot.mode = 'ride';
    const flew = bot.since;
    bot.since = 0;
    bot.h = 0;
    bot.vh = 0;
    bot.flipping = false;
    bot.flip = 0;
    bot.squash = Math.min(1, hard * 1.3);
    bot.rollRate += (this.random() - 0.5) * hard * 5;
    bot.pitchRate += hard * 2.5;
    if (flew > 0.12) this.tell('land', bot, { strength: hard });
    if (bot.flips) {
      bot.stunts += 1;
      this.boost(bot, STUNT_BOOST, 'stunt');
      this.tell('stunt', bot, { flips: bot.flips });
      this.feel(bot, 'happy', 1.4);
    } else if (bot.springing) this.boost(bot, 0.4, 'spring');
    bot.springing = false;
    bot.flips = 0;
    return undefined;
  }

  // ---------------------------------------------------------------- falling, and getting up

  /** Where a robot is and how it is turned, in the set's own axes: `at` the bottom of its wheel. */
  pose(bot) {
    if (bot.parked) return { at: [this.track.paddock.at[0] + (bot.n - 2) * PADDOCK.apart, 0.0056, this.track.paddock.at[1]], turn: qFrom([0, 0, 1], [0, 1, 0], [-1, 0, 0]) };
    if (bot.body && bot.mode !== 'ride' && bot.mode !== 'air') {
      const lying = { at: plus(bot.body.p, turn(bot.body.q, [0, -MIDDLE, 0])), turn: bot.body.q };
      if (bot.mode === 'tumble') return lying;
      if (bot.mode === 'back') return bot.since < BACK_S / 2 ? lying : this.stood(bot);
      const f = smooth(bot.since / RISE_S);
      const up = this.stood(bot);
      return { at: plus(times(lying.at, 1 - f), up.at, f), turn: qMix(lying.turn, up.turn, f) };
    }
    return this.stood(bot);
  }

  stood({ s, d, h, psi, pitch, roll, flip = 0 }) {
    const q = this.ribbon.at(s);
    const c = Math.cos(psi);
    const w = Math.sin(psi);
    const ahead = unit(plus(times(q.T, c), q.L, w));
    const left = unit(plus(times(q.L, c), q.T, -w));
    let turned = qFrom(ahead, q.N, times(left, -1));
    // Leaning to the left turns it about the way it goes, backwards round x; leaning forwards about its right.
    turned = qMul(turned, qAbout([1, 0, 0], -roll));
    turned = qMul(turned, qAbout([0, 0, 1], -pitch));
    let at = plus(plus(q.P, q.L, d), q.N, h);
    if (flip) {
      // Round its own middle, not its wheel.
      const middle = plus(at, turn(turned, [0, MIDDLE, 0]));
      turned = qMul(turned, qAbout([0, 0, 1], -flip * 2 * Math.PI));
      at = plus(middle, turn(turned, [0, -MIDDLE, 0]));
    }
    return { at, turn: qUnit(turned) };
  }

  /** Over it goes: a body tumbling in space, from where it is as fast as it was going. */
  fall(bot, why) {
    const { at, turn: q } = this.pose(bot);
    const f = this.ribbon.at(bot.s);
    const ahead = plus(times(f.T, Math.cos(bot.psi)), f.L, Math.sin(bot.psi));
    const left = plus(times(f.L, Math.cos(bot.psi)), f.T, -Math.sin(bot.psi));
    let v = plus(plus(times(ahead, bot.v), left, bot.slip), f.N, bot.vh);
    if (why === 'short') v = [v[0] * 0.15, Math.max(0.1, v[1] * 0.2), v[2]];
    if (why === 'edge') v = plus(v, f.L, Math.sign(bot.d) * 0.12);
    const spin = plus(times(left, -(bot.pitchRate * 0.5 + bot.v * 5 + (bot.flipping ? 9 : 0))), ahead, -bot.rollRate * 0.6 - Math.sign(bot.roll || bot.d || 1) * 3);
    bot.body = { p: plus(at, turn(q, [0, MIDDLE, 0])), q, v, w: spin, onTrack: 0, thuds: 0, still: 0 };
    bot.fellAt = bot.s;
    bot.mode = 'tumble';
    bot.since = 0;
    bot.boost = 0;
    bot.magnet = 0;
    bot.shaken = 0;
    bot.flipping = false;
    bot.springing = false;
    bot.falls += 1;
    bot.balance = 0;
    this.feel(bot, 'dizzy', 3);
    this.tell('fall', bot, { why });
    return undefined;
  }

  tumble(bot, h) {
    const { ribbon } = this;
    const b = bot.body;
    b.v = plus(b.v, [0, -G, 0], h);
    b.p = plus(b.p, b.v, h);
    const turnBy = Math.hypot(...b.w) * h;
    if (turnBy > 1e-9) b.q = qUnit(qMul(qAbout(unit(b.w), turnBy), b.q));
    // The ribbon near it, for something to fall on.
    let near = null;
    const q = ribbon.nearestTo(b.p);
    if (q) {
      const off = plus(b.p, q.P, -1);
      near = { q, d: dot(off, q.L), h: dot(off, q.N), s: q.s };
    }
    let touching = false;
    for (const lump of LUMPS) {
      const arm = turn(b.q, [0, lump.up - MIDDLE, 0]);
      const at = plus(b.p, arm);
      const grounds = [{ n: [0, 1, 0], deep: lump.r - at[1], track: false }];
      if (near && !near.q.gone) {
        const off = plus(at, near.q.P, -1);
        const up = dot(off, near.q.N);
        if (Math.abs(dot(off, near.q.L)) < HALF_WIDTH + 0.004 && up > -0.012 && Math.abs(dot(off, near.q.T)) < 0.08) grounds.push({ n: near.q.N, deep: lump.r - up, track: true });
      }
      for (const { n, deep, track } of grounds) {
        if (deep <= 0) continue;
        touching = true;
        if (track) b.onTrack = 0.1;
        b.p = plus(b.p, n, deep * 0.6);
        const reach = plus(arm, n, -lump.r);
        const v = plus(b.v, cross(b.w, reach));
        const into = dot(v, n);
        if (into >= 0) continue;
        // A knock up, and the floor's drag against the way it slides.
        const inertia = 0.0011 * SIZE * SIZE;
        const lever = cross(reach, n);
        const j = (-(1 + (into < -0.12 ? 0.35 : 0)) * into) / (1 + dot(lever, lever) / inertia);
        const slide = plus(v, n, -into);
        const fast = Math.hypot(...slide);
        const drag = fast > 1e-6 ? times(slide, -Math.min(0.5 * j, fast * 0.25) / fast) : [0, 0, 0];
        const knock = plus(times(n, j), drag);
        b.v = plus(b.v, knock);
        b.w = plus(b.w, times(cross(reach, knock), 1 / inertia));
        if (into < -0.16 && b.thuds < 5) {
          b.thuds += 1;
          this.tell('thud', bot, { strength: -into });
        }
      }
    }
    b.onTrack = Math.max(0, b.onTrack - h);
    const spin = Math.hypot(...b.w);
    if (spin > 26) b.w = times(b.w, 26 / spin);
    if (touching) {
      b.w = times(b.w, Math.exp(-3.2 * h));
      b.v = times(b.v, Math.exp(-1.6 * h));
    }
    const slow = Math.hypot(...b.v) < 0.09 && Math.hypot(...b.w) < 2;
    b.still = touching && slow ? b.still + h : 0;
    if ((b.still > 0.18 && bot.since > 0.55) || bot.since > 1.5) this.afterFall(bot, near);
  }

  /** Lying still: on the track it gets up where it is; off it, it is set back where it came off, with room to run. */
  afterFall(bot, near) {
    const { ribbon } = this;
    const here = near && bot.body.onTrack > 0 && Math.abs(near.d) < HALF_WIDTH && near.q.N[1] > 0.8
      && Math.abs(ribbon.apart(bot.fellAt, near.s)) < 0.6 && !ribbon.rollAt(near.s, 0.1) && !ribbon.jumpAt(near.s, 0.02);
    let s = here ? near.s : bot.fellAt;
    if (!here) {
      const roll = ribbon.rollAt(s, 0, 0.06);
      const jump = ribbon.jumpAt(s, 0, 0.05);
      if (roll) s = roll[0] - 0.42;
      else if (jump) {
        s = jump.ramp[0] - 0.36;
        // Room to run is before the jump in front of it too, where two come close.
        const before = ribbon.jumpAt(s, 0, 0.05);
        if (before) s = before.ramp[0] - 0.36;
      }
      s = ribbon.wrap(s);
    }
    bot.progress += ribbon.apart(bot.s, s);
    Object.assign(bot, { mode: here ? 'rise' : 'back', since: 0, s, d: here ? clamp(near.d, -0.08, 0.08) : clamp(bot.d, -0.05, 0.05), h: 0, vh: 0, v: 0, slip: 0, psi: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, flip: 0 });
    this.tell(here ? 'rise' : 'back', bot);
  }

  rise(bot) {
    if (bot.since < RISE_S) return;
    this.stand(bot);
  }

  comeBack(bot) {
    if (bot.since < BACK_S) return;
    this.stand(bot);
  }

  stand(bot) {
    Object.assign(bot, { mode: 'ride', since: 0, body: null, fresh: FRESH_S, balance: 1, wantPitch: 0, wantRoll: 0 });
    this.feel(bot, bot.ai && bot.ai.temper === 'gruff' ? 'angry' : 'keen', 1.2);
  }

  // ---------------------------------------------------------------- pick-ups

  boost(bot, seconds, kind) {
    bot.boost = Math.max(bot.boost, seconds);
    bot.boostKind = kind;
    this.tell('boost', bot, { kind });
  }

  use(bot) {
    const { item } = bot;
    if (bot.mode !== 'ride' && !(bot.mode === 'air' && item !== 'spring')) return;
    if (item === 'spring' && !this.springs(bot)) return;
    bot.item = null;
    bot.held = 0;
    this.tell('use', bot, { item });
    if (item === 'magnet') bot.magnet = MAGNET_S;
    else if (item === 'spring') {
      this.takeOff(bot, SPRING_UP);
      bot.springing = true;
      bot.flipping = true;
      bot.v = Math.max(bot.v, TOP_SPEED) + 0.2;
    } else this.pulses.push({ s: bot.s, d: bot.d, by: bot.n, r: 0.02, age: 0, hit: {}, seen: {} });
  }

  /** The magnet draws you on to the robot in front, holds you to the track, and slings you past. */
  pull(bot, h) {
    bot.magnet = Math.max(0, bot.magnet - h);
    let best = null;
    for (const other of this.bots) {
      if (other === bot || other.parked || other.mode === 'tumble' || other.mode === 'back') continue;
      const gap = other.progress - bot.progress;
      if (gap > -0.04 && gap < 2.2 && (!best || gap < best.gap)) best = { other, gap };
    }
    bot.pulled = best && bot.magnet > 0 ? best.other.n : null;
    if (best && best.gap < 0.07 && bot.magnet > 0) {
      bot.magnet = 0;
      bot.pulled = null;
      this.boost(bot, 0.6, 'sling');
    }
  }

  /** A pulse is a ring running out along the track both ways; whoever it meets on the ground wobbles, whoever is in the air it passes under. */
  pulse(moving, h) {
    for (const pulse of this.pulses) {
      pulse.age += h;
      pulse.r += PULSE.speed * h;
      for (const bot of moving) {
        if (bot.n === pulse.by || pulse.hit[bot.n] || (bot.mode !== 'ride' && bot.mode !== 'air')) continue;
        const near = Math.abs(this.ribbon.apart(pulse.s, bot.s));
        if (near > pulse.r) continue;
        pulse.hit[bot.n] = true;
        if (pulse.r - near > 0.05 || bot.fresh > 0) continue;
        if (bot.h > PULSE.high) {
          this.tell('dodge', bot);
          this.feel(bot, 'happy', 1);
          continue;
        }
        bot.shaken = SHAKEN_S;
        bot.boost = 0;
        bot.rollRate += (this.random() < 0.5 ? -1 : 1) * 4.5;
        this.feel(bot, 'scared', SHAKEN_S);
        this.tell('shaken', bot, { by: pulse.by });
        const by = this.bots[pulse.by];
        if (by.mode === 'ride') this.feel(by, 'proud', 1.2);
      }
    }
    this.pulses = this.pulses.filter((pulse) => pulse.r < PULSE.reach);
  }

  /** What a cell gives: a pulse to those in front, a magnet to those behind. */
  draw(bot) {
    const weights = [{ pulse: 0.6, spring: 0.4, magnet: 0 }, { pulse: 0.4, spring: 0.3, magnet: 0.3 }, { pulse: 0.25, spring: 0.3, magnet: 0.45 }, { pulse: 0.1, spring: 0.25, magnet: 0.65 }][bot.place - 1];
    let pick = this.random();
    for (const [item, weight] of Object.entries(weights)) {
      pick -= weight;
      if (pick <= 0) return item;
    }
    return 'pulse';
  }

  // ---------------------------------------------------------------- touching

  /** Robots that touch push apart, the heavier less, and both are knocked off balance. */
  bump(moving) {
    const { ribbon } = this;
    for (let a = 0; a < moving.length; a += 1) {
      for (let b = a + 1; b < moving.length; b += 1) {
        const p = moving[a];
        const q = moving[b];
        if ((p.mode !== 'ride' && p.mode !== 'air') || (q.mode !== 'ride' && q.mode !== 'air') || p.fresh > 0 || q.fresh > 0) continue;
        if (Math.abs(p.h - q.h) > 0.07) continue;
        const along = ribbon.apart(p.s, q.s);
        const across = q.d - p.d;
        const reach = BOT.radius * 2 * 0.94;
        const far = Math.hypot(along, across);
        if (far >= reach || far < 1e-6) continue;
        const n = [along / far, across / far];
        const share = q.mass / (p.mass + q.mass);
        const over = reach - far;
        p.s = ribbon.wrap(p.s - n[0] * over * share);
        p.progress -= n[0] * over * share;
        p.d -= n[1] * over * share;
        q.s = ribbon.wrap(q.s + n[0] * over * (1 - share));
        q.progress += n[0] * over * (1 - share);
        q.d += n[1] * over * (1 - share);
        const speed = (bot) => [bot.v * Math.cos(bot.psi) - bot.slip * Math.sin(bot.psi), bot.v * Math.sin(bot.psi) + bot.slip * Math.cos(bot.psi)];
        const vp = speed(p);
        const vq = speed(q);
        const closing = (vp[0] - vq[0]) * n[0] + (vp[1] - vq[1]) * n[1];
        if (closing <= 0) continue;
        const j = (1.45 * closing) / (1 / p.mass + 1 / q.mass);
        for (const [bot, sign] of [[p, -1], [q, 1]]) {
          const dv = (sign * j) / bot.mass;
          bot.v += dv * n[0];
          bot.slip += dv * n[1];
          bot.pitchRate -= dv * n[0] * 9;
          bot.rollRate -= dv * n[1] * 16;
        }
        if (closing > 0.05) {
          this.events.push({ type: 'bump', bot: p.n, other: q.n, strength: closing });
          if (closing > 0.16) for (const bot of [p, q]) if (bot.ai) this.feel(bot, bot.ai.temper === 'gruff' ? 'angry' : 'scared', 0.9);
        }
      }
    }
  }

  /** The laps and their times. */
  follow(bot) {
    if (bot.finished || this.phase !== 'racing') return;
    const lap = Math.floor(bot.progress / this.ribbon.length);
    if (lap <= bot.lap) return;
    const time = this.clock - bot.lapStart;
    bot.lapTimes.push(time);
    bot.lapStart = this.clock;
    if (bot.bestLap === null || time < bot.bestLap) bot.bestLap = time;
    bot.lap = lap;
    if (bot.trace) {
      bot.trace.push(this.noted(bot, time));
      this.tell('lapTrace', bot, { lap, time, trace: bot.trace });
      bot.trace = lap >= this.laps ? null : [this.noted(bot, 0)];
    }
    if (lap >= this.laps) {
      bot.finished = true;
      bot.finishTime = this.clock;
      this.finishers += 1;
      bot.finishPlace = this.finishers;
      this.feel(bot, this.finishers === 1 ? 'proud' : 'happy', 6);
      this.tell('finish', bot, { place: this.finishers, time: this.clock });
      if (!bot.you) bot.autopilot = true;
    } else this.tell('lap', bot, { lap: lap + 1, time });
  }

  touch(bot) {
    if (bot.mode !== 'ride' && bot.mode !== 'air') return;
    const { ribbon } = this;
    if (bot.mode === 'ride') {
      for (const pad of this.pads) {
        if (Math.abs(ribbon.apart(pad.s, bot.s)) < pad.length / 2 && Math.abs(bot.d - pad.d) < pad.width / 2 + 0.01 && bot.boostKind !== 'pad') {
          this.boost(bot, PAD_BOOST, 'pad');
          this.tell('pad', bot);
        }
      }
    }
    if (bot.item || bot.roulette > 0 || bot.h > 0.08) return;
    for (const cell of this.cells) {
      if (cell.back > 0 || Math.abs(ribbon.apart(cell.s, bot.s)) > 0.03 || Math.abs(cell.d - bot.d) > 0.034) continue;
      cell.back = CELL_BACK_S;
      bot.item = this.draw(bot);
      bot.roulette = ROULETTE_S;
      this.tell('cell', bot);
      break;
    }
  }

  /** What the page shows of the race and the tests read. */
  state() {
    const { you } = this;
    return {
      phase: this.phase, lights: this.lights, clock: this.clock, laps: this.laps,
      lap: Math.min(this.laps, Math.max(1, you.lap + 1)),
      lapClock: this.phase === 'racing' && !you.finished ? this.clock - you.lapStart : 0,
      place: you.place, finished: you.finished, finishTime: you.finishTime, finishPlace: you.finishPlace, bestLap: you.bestLap, lapTimes: you.lapTimes.slice(),
      item: you.roulette > 0 ? 'rolling' : you.item, mode: you.mode, speed: you.v, boost: you.boost, magnet: you.magnet, shaken: you.shaken, balance: you.balance, falls: you.falls, stunts: you.stunts,
      part: this.ribbon.near(you.s).part,
      bots: this.bots.map((bot) => ({
        id: bot.id, s: bot.s, d: bot.d, h: bot.h, v: bot.v, psi: bot.psi, pitch: bot.pitch, roll: bot.roll, mode: bot.mode, progress: bot.progress, lap: bot.lap, place: bot.place,
        finished: bot.finished, parked: bot.parked, item: bot.item, mood: bot.mood, falls: bot.falls, stunts: bot.stunts, at: this.pose(bot).at,
      })),
      pulses: this.pulses.length,
    };
  }
}

/** Getting up where it fell, and being set back on the track. */
export const RISE_S = 0.75;
export const BACK_S = 0.7;

// ------------------------------------------------------------------ the ghost

/**
 * A lap kept to race against: `[t, s, d, h, psi, pitch, roll]` every
 * `GHOST_EVERY_S`, and the lap's time. `at(t)` is how it was `t` seconds into
 * the lap, for `Race.stood`; null before the lap and after it.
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
      if (!Array.isArray(row) || row.length !== 7 || !row.every(Number.isFinite) || row[0] < last) return null;
      last = row[0];
    }
    return new Ghost(kept.trace, kept.time);
  }

  at(t, length) {
    const { trace } = this;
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
    let on = b[1] - a[1];
    if (on < -length / 2) on += length;
    if (on > length / 2) on -= length;
    const mix = (i) => a[i] + (b[i] - a[i]) * f;
    // A somersault ends a whole turn on, which is where it began.
    let pitch = b[5] - a[5];
    if (pitch < -Math.PI) pitch += 2 * Math.PI;
    return { s: a[1] + on * f, d: mix(2), h: mix(3), psi: mix(4), pitch: a[5] + pitch * f, roll: mix(6) };
  }

  toJSON() {
    const round = (v) => Math.round(v * 1e4) / 1e4;
    return { time: this.time, trace: this.trace.map((row) => row.map(round)) };
  }
}
