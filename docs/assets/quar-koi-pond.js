/**
 * Stillmere, the rules: a koi pond sunk into the floor, worked out with no
 * Three.js, so that Node can run it. `quar-koi.js` draws what this works
 * out, and makes the sounds.
 *
 * The pond's axes are metres with the origin on the floor at the pond's
 * middle, y up, +z towards the person who sank it. Its edge is a rounded
 * kidney about 1.45 m across and 1 m deep; the water stands 6.5 cm below the
 * floor, over a planting shelf round the edge and a bed 42 cm deep in the
 * middle.
 *
 * The water's surface is a height field: waves spread across it, reflect
 * off the edge and die away. A tap pushes the water down where it lands and
 * it springs back in rings. Koi cruise, rest, rise to mouth at the surface,
 * come to look where the water was tapped, and bolt when it is tapped right
 * over them, coming back a few seconds later to look. Lily pads bob on the
 * waves, water striders skate on the surface, bubbles rise from the bed,
 * pollen and a leaf drift, and rain, when it is on, falls only on the pond.
 */

// ------------------------------------------------------------------ the pond

/** Where the water's surface stands, below the floor. */
export const WATER_Y = -0.065;
/** How deep the water is in the middle, and over the planting shelf round the edge. */
export const DEEPEST = 0.42;
export const SHELF = 0.15;
/** The water's surface is worked out over this box (half its width and depth), a square of this side to a cell. */
export const FIELD = { halfX: 0.8, halfZ: 0.58, cell: 0.0125 };
/** How long a step of the waves is, and how many may be run for one frame. */
export const WAVE_STEP_S = 1 / 60;
const MOST_WAVE_STEPS = 4;
/** How fast a wave crosses a cell (squared, in cells a step): a third of a metre a second. */
const WAVE_SPEED2 = 0.2;
/** How much of a wave is left after a step. */
const WAVE_KEEP = 0.991;
/** A tap's pushes on the water: when (s), how deep (m, down positive), how wide (m). */
const TAP_PUSHES = [[0, 0.0062, 0.02], [0.085, -0.0036, 0.022], [0.18, 0.0024, 0.02], [0.28, -0.0015, 0.018], [0.39, 0.0009, 0.016]];
/** A frame is counted up to this long: a page held up does not send a koi through the wall. */
export const LONGEST_FRAME_S = 0.25;
/** The koi, the striders and the rest are moved in steps no longer than this. */
const STEP_S = 1 / 60;

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** The smaller turn from angle a to angle b, -pi to pi. */
const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** A small, quick random source that gives the same numbers from the same seed. */
export function seeded(seed) {
  let s = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise, 0 to 1, a feature to every unit. */
export function noise2(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return mix(mix(a, b, u), mix(c, d, u), v);
}

/**
 * How far the edge is from the middle the way of angle `a` (from +x towards
 * +z): an ellipse with a kidney's bay at the back left and a fuller lobe at
 * the front right. Seen from the middle the edge is met once each way, so
 * the pond can be drawn and tested from its middle.
 */
export function edgeAt(a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const ellipse = 1 / Math.sqrt((c / 0.7) ** 2 + (s / 0.48) ** 2);
  const bay = Math.exp(-(turnBetween(a, -2.05) ** 2) / 0.16);
  const lobe = Math.exp(-(turnBetween(a, 0.62) ** 2) / 0.5);
  const wobble = 0.025 * Math.cos(3 * a + 1.1) + 0.018 * Math.cos(5 * a - 0.4);
  return ellipse * (1 - 0.13 * bay + 0.06 * lobe + wobble);
}

/** A point's place across the pond: 0 at its middle, 1 at its edge. */
export function shareAcross(x, z) {
  const r = Math.hypot(x, z);
  if (r < 1e-9) return 0;
  return r / edgeAt(Math.atan2(z, x));
}

/** Whether a point lies inside the edge with `margin` metres to spare (taken along the line from the middle). */
export function insidePond(x, z, margin = 0) {
  const r = Math.hypot(x, z);
  if (r < 1e-9) return true;
  return r < edgeAt(Math.atan2(z, x)) - margin;
}

/** A point on the line from the middle through (x, z), moved in until it lies `margin` inside the edge. */
export function keepInside(x, z, margin = 0) {
  const r = Math.hypot(x, z);
  if (r < 1e-9) return [x, z];
  const a = Math.atan2(z, x);
  const most = Math.max(0, edgeAt(a) - margin);
  if (r <= most) return [x, z];
  return [Math.cos(a) * most, Math.sin(a) * most];
}

/** The pond's edge as points round it, from angle -pi. */
export function outlinePoints(count = 96) {
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const a = -Math.PI + (i / count) * TAU;
    const r = edgeAt(a);
    points.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return points;
}

/** How wide and how deep the pond's edge reaches, in metres. */
export const POND_SPAN = (() => {
  let x0 = 0;
  let x1 = 0;
  let z0 = 0;
  let z1 = 0;
  for (const [x, z] of outlinePoints(720)) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return { across: x1 - x0, deep: z1 - z0, x0, x1, z0, z1 };
})();

/** How deep the water is at a point inside the pond: the shelf round the edge, sloping down to the middle. */
export function depthAt(x, z) {
  const s = shareAcross(x, z);
  const rough = (noise2(x * 9 + 3.1, z * 9 - 1.7) - 0.5) * 0.02 + (noise2(x * 23, z * 23) - 0.5) * 0.006;
  const middle = DEEPEST + 0.025 * (1 - smoothstep(0, 0.55, s));
  const shelf = SHELF + 0.012 * Math.sin(Math.atan2(z, x) * 4 + 0.7);
  return mix(middle, shelf, smoothstep(0.56, 0.8, s)) + rough;
}

/** The height of the pond's bed at a point, in the pond's axes. */
export function bedAt(x, z) {
  return WATER_Y - depthAt(x, z);
}

// ------------------------------------------------------------------ the waves

/**
 * The water's surface as a height field. Each step the waves move on by the
 * wave equation and lose a little; the edge is a wall that sends them back
 * (a cell outside the pond takes its neighbour's height). Heights are metres
 * above the still surface.
 */
export class Ripples {
  constructor({ halfX = FIELD.halfX, halfZ = FIELD.halfZ, cell = FIELD.cell } = {}) {
    this.cell = cell;
    this.nx = Math.round((2 * halfX) / cell) + 1;
    this.nz = Math.round((2 * halfZ) / cell) + 1;
    this.x0 = -halfX;
    this.z0 = -halfZ;
    this.halfX = halfX;
    this.halfZ = halfZ;
    const n = this.nx * this.nz;
    this.h = new Float32Array(n);
    this.prev = new Float32Array(n);
    this.next = new Float32Array(n);
    this.inside = new Uint8Array(n);
    for (let j = 0; j < this.nz; j += 1) {
      for (let i = 0; i < this.nx; i += 1) {
        this.inside[j * this.nx + i] = insidePond(this.x0 + i * cell, this.z0 + j * cell, -0.004) ? 1 : 0;
      }
    }
    this.spare = 0;
    this.steps = 0;
    /** Pushes waiting for their moment: the water's spring back after a tap. */
    this.later = [];
    this.time = 0;
  }

  /** Push the water down by `depth` metres at (x, z), falling off over `radius` (a negative depth lifts it). */
  disturb(x, z, depth, radius) {
    const { cell, nx, nz } = this;
    const reach = Math.ceil((radius * 2.6) / cell);
    const ci = Math.round((x - this.x0) / cell);
    const cj = Math.round((z - this.z0) / cell);
    const inv = 1 / (radius * radius);
    for (let j = Math.max(1, cj - reach); j <= Math.min(nz - 2, cj + reach); j += 1) {
      for (let i = Math.max(1, ci - reach); i <= Math.min(nx - 2, ci + reach); i += 1) {
        const k = j * nx + i;
        if (!this.inside[k]) continue;
        const dx = this.x0 + i * cell - x;
        const dz = this.z0 + j * cell - z;
        const push = depth * Math.exp(-(dx * dx + dz * dz) * inv);
        this.h[k] -= push;
        this.prev[k] -= push * 0.6;
      }
    }
  }

  /** The same push, `delay` seconds from now. */
  disturbLater(delay, x, z, depth, radius) {
    this.later.push({ at: this.time + delay, x, z, depth, radius });
  }

  /** Moves the waves on by `dt` seconds, in steps of a sixtieth. */
  step(dt) {
    this.time += dt;
    if (this.later.length) {
      const due = this.later.filter((push) => push.at <= this.time);
      if (due.length) {
        this.later = this.later.filter((push) => push.at > this.time);
        for (const push of due) this.disturb(push.x, push.z, push.depth, push.radius);
      }
    }
    this.spare = Math.min(this.spare + dt, WAVE_STEP_S * MOST_WAVE_STEPS);
    while (this.spare >= WAVE_STEP_S) {
      this.spare -= WAVE_STEP_S;
      this.once();
    }
  }

  once() {
    const { nx, nz, h, prev, next, inside } = this;
    for (let j = 1; j < nz - 1; j += 1) {
      const row = j * nx;
      for (let i = 1; i < nx - 1; i += 1) {
        const k = row + i;
        if (!inside[k]) {
          next[k] = 0;
          continue;
        }
        const here = h[k];
        const left = inside[k - 1] ? h[k - 1] : here;
        const right = inside[k + 1] ? h[k + 1] : here;
        const back = inside[k - nx] ? h[k - nx] : here;
        const front = inside[k + nx] ? h[k + nx] : here;
        let v = (2 * here - prev[k] + WAVE_SPEED2 * (left + right + back + front - 4 * here)) * WAVE_KEEP;
        if (v > 0.012) v = 0.012;
        else if (v < -0.012) v = -0.012;
        next[k] = v;
      }
    }
    this.prev = h;
    this.h = next;
    this.next = prev;
    this.steps += 1;
  }

  /** The height of the water at a point, between the cells. */
  heightAt(x, z) {
    const fx = clamp((x - this.x0) / this.cell, 0, this.nx - 1.001);
    const fz = clamp((z - this.z0) / this.cell, 0, this.nz - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const k = j * this.nx + i;
    const { h, nx } = this;
    return mix(mix(h[k], h[k + 1], u), mix(h[k + nx], h[k + nx + 1], u), v);
  }

  /** How steeply the water slopes at a point, along x and along z. */
  slopeAt(x, z) {
    const d = this.cell;
    return [
      (this.heightAt(x + d, z) - this.heightAt(x - d, z)) / (2 * d),
      (this.heightAt(x, z + d) - this.heightAt(x, z - d)) / (2 * d),
    ];
  }

  /** How much is moving on the water: the largest height anywhere, in metres. */
  liveliness() {
    let most = 0;
    for (let k = 0; k < this.h.length; k += 1) most = Math.max(most, Math.abs(this.h[k]));
    return most;
  }

  /**
   * The field as bytes for a texture, four to a cell: the height (128 at
   * rest, 1 for each 0.04 mm), the slopes along x and z (128 flat, 1 for
   * each 0.002), and 255 inside the pond.
   */
  pack(bytes) {
    const { nx, nz, h, inside } = this;
    for (let j = 0; j < nz; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const k = j * nx + i;
        const o = k * 4;
        const here = h[k];
        const left = i > 0 && inside[k - 1] ? h[k - 1] : here;
        const right = i < nx - 1 && inside[k + 1] ? h[k + 1] : here;
        const back = j > 0 && inside[k - nx] ? h[k - nx] : here;
        const front = j < nz - 1 && inside[k + nx] ? h[k + nx] : here;
        const sx = (right - left) / (2 * this.cell);
        const sz = (front - back) / (2 * this.cell);
        bytes[o] = clamp(Math.round(128 + here * 25000), 0, 255);
        bytes[o + 1] = clamp(Math.round(128 + sx * 500), 0, 255);
        bytes[o + 2] = clamp(Math.round(128 + sz * 500), 0, 255);
        bytes[o + 3] = inside[k] ? 255 : 0;
      }
    }
    return bytes;
  }

  clear() {
    this.h.fill(0);
    this.prev.fill(0);
    this.later = [];
  }
}

// ------------------------------------------------------------------ the koi

/**
 * The kinds of koi in the pond, by the names koi keepers give them, and
 * what tells each apart. `bold` is how soon it comes to look, `shine` how
 * much its scales shine.
 */
export const VARIETIES = [
  { id: 'kohaku', name: 'Kohaku', about: 'White, with red patches along its back.', bold: 0.5, shine: 0.15 },
  { id: 'sanke', name: 'Taisho Sanke', about: 'White, with red patches and small black spots.', bold: 0.5, shine: 0.15 },
  { id: 'showa', name: 'Showa', about: 'Black, wrapped with red and white.', bold: 0.45, shine: 0.2 },
  { id: 'tancho', name: 'Tancho', about: 'White, with one round red spot on its head.', bold: 0.4, shine: 0.15 },
  { id: 'yamabuki', name: 'Yamabuki Ogon', about: 'Gold all over, its scales shining like metal.', bold: 0.65, shine: 0.85 },
  { id: 'platinum', name: 'Platinum Ogon', about: 'Silver white all over, shining like metal.', bold: 0.55, shine: 0.85 },
  { id: 'asagi', name: 'Asagi', about: 'Blue grey, each scale edged darker, with red low on its sides.', bold: 0.35, shine: 0.2 },
  { id: 'chagoi', name: 'Chagoi', about: 'Bronze brown: the calm one, the first to come and look.', bold: 0.95, shine: 0.3 },
  { id: 'kujaku', name: 'Kujaku', about: 'Shining white, netted with gold, with orange patches.', bold: 0.5, shine: 0.7 },
  { id: 'shusui', name: 'Shusui', about: 'Pale blue and nearly scaleless, a row of large scales down its back.', bold: 0.4, shine: 0.35 },
];
export const VARIETY_BY_ID = Object.fromEntries(VARIETIES.map((variety) => [variety.id, variety]));

/** How many koi live in the pond, which kinds, and how long each is. */
export const KOI = [
  { variety: 'kohaku', length: 0.31 },
  { variety: 'chagoi', length: 0.33 },
  { variety: 'yamabuki', length: 0.27 },
  { variety: 'showa', length: 0.28 },
  { variety: 'sanke', length: 0.24 },
  { variety: 'tancho', length: 0.22 },
  { variety: 'platinum', length: 0.21 },
  { variety: 'asagi', length: 0.25 },
  { variety: 'kujaku', length: 0.19 },
  { variety: 'shusui', length: 0.2 },
];

/** How a koi moves: speeds in metres a second, turns in radians a second. */
export const SWIM = {
  cruise: 0.075,
  look: 0.06,
  /** The most a koi coming to look swims, from across the pond. */
  come: 0.26,
  rest: 0.012,
  bolt: 0.78,
  /** How fast it speeds up (quickly) and coasts down (slowly), metres a second each second. */
  push: 0.9,
  boltPush: 5,
  coast: 0.1,
  turn: 1.3,
  boltTurn: 8,
  climb: 0.12,
};
/** A tap this near a koi's head (plus half its length), on a koi no deeper than BOLT_DEPTH, makes it bolt. */
export const BOLT_NEAR = 0.11;
export const BOLT_DEPTH = 0.3;
/** Koi within this of a tap come to look, after a moment. */
export const LOOK_REACH = 0.95;
/** How long a bolt lasts, and how long after it the koi comes back to look. */
export const BOLT_S = [0.7, 1.1];
export const BACK_AFTER_S = [2.2, 3.8];
/** How long a koi stays looking where the water was tapped. */
export const LOOK_S = [7, 10];
/** How far below the surface a koi swims while it looks. */
const LOOK_DEPTH = [0.05, 0.11];
/** A koi swims no nearer the surface than this, nor nearer the bed. */
const SURFACE_GAP = 0.018;
const BED_GAP = 0.035;

class Koi {
  constructor(id, { variety, length }, random) {
    this.id = id;
    this.variety = variety;
    this.length = length;
    this.bold = VARIETY_BY_ID[variety].bold;
    const a = random() * TAU;
    const r = 0.15 + random() * 0.3;
    [this.x, this.z] = keepInside(Math.cos(a) * r, Math.sin(a) * r, 0.2);
    this.y = WATER_Y - 0.12 - random() * 0.18;
    this.heading = random() * TAU;
    this.pitch = 0;
    this.speed = 0.04;
    this.want = SWIM.cruise;
    this.vy = 0;
    this.turn = 0;
    this.bank = 0;
    this.phase = random() * TAU;
    this.effort = 0.2;
    this.mode = 'cruise';
    this.until = 2 + random() * 6;
    this.goal = null;
    this.look = null;    // { x, z, from, until, slot, arrived }
    this.bolt = null;    // { from: [x, z], until, back }
    this.gulps = 0;
    this.nextGulp = 0;
    this.hover = 0;
  }

  /** Where its head is, a little ahead of its middle. */
  head() {
    return [this.x + Math.cos(this.heading) * this.length * 0.38, this.z + Math.sin(this.heading) * this.length * 0.38];
  }

  depth() {
    return WATER_Y - this.y;
  }
}

// ------------------------------------------------------------------ lilies, striders, bubbles, pollen, a leaf

/** The lily pads: where each rests (its angle round the pond and its share across), its radius and where its notch points. */
export const PADS = [
  { a: 2.45, s: 0.8, r: 0.085, notch: 0.3 },
  { a: 2.2, s: 0.86, r: 0.07, notch: 2.1 },
  { a: 2.75, s: 0.84, r: 0.095, notch: 4.0 },
  { a: 2.52, s: 0.62, r: 0.06, notch: 1.2 },
  { a: -0.55, s: 0.82, r: 0.09, notch: 5.1 },
  { a: -0.85, s: 0.84, r: 0.072, notch: 3.3 },
  { a: -0.3, s: 0.68, r: 0.064, notch: 0.8 },
  { a: 1.25, s: 0.86, r: 0.058, notch: 2.7 },
];
/** The water lilies: open flowers and a bud, each beside a pad. */
export const FLOWERS = [
  { a: 2.42, s: 0.72, size: 0.055, colour: 'pink', open: 1 },
  { a: -0.62, s: 0.72, size: 0.05, colour: 'white', open: 1 },
  { a: -0.98, s: 0.76, size: 0.032, colour: 'pink', open: 0.15 },
];

function placeOf({ a, s }) {
  const r = edgeAt(a) * s;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

class Pad {
  constructor(spec, index) {
    this.index = index;
    this.radius = spec.r;
    this.notch = spec.notch;
    [this.ax, this.az] = placeOf(spec);
    this.x = this.ax;
    this.z = this.az;
    this.vx = 0;
    this.vz = 0;
    this.spin = spec.notch;
    this.spinRate = 0;
  }
}

class Strider {
  constructor(id, random) {
    this.id = id;
    const a = random() * TAU;
    const r = 0.25 + random() * 0.3;
    [this.x, this.z] = keepInside(Math.cos(a) * r, Math.sin(a) * r, 0.1);
    this.heading = random() * TAU;
    this.vx = 0;
    this.vz = 0;
    this.rest = 0.5 + random() * 2;
    this.stride = 0;   // time left in the stride's push
  }
}

/** How many specks of pollen float on the water. */
export const POLLEN = 60;
/** How many water striders skate on it. */
export const STRIDERS = 3;
/** How fast a bubble rises, metres a second, and how many may rise at once. */
const BUBBLE_RISE = 0.17;
export const MOST_BUBBLES = 40;

// ------------------------------------------------------------------ the rain

/** How high above the floor a raindrop is first seen, and how fast it falls. */
export const RAIN_FROM = 1.15;
export const RAIN_SPEED = 5.5;
/** Drops a second at full rain, and how long it takes to begin and to stop. */
export const RAIN_RATE = 70;
const RAIN_EASE_S = 1.6;
export const MOST_DROPS = 80;

// ------------------------------------------------------------------ the pond

export class Pond {
  constructor({ seed = 1, koi = KOI } = {}) {
    this.seed = seed;
    this.random = seeded(seed);
    const random = this.random;
    this.time = 0;
    this.ripples = new Ripples();
    this.koi = koi.map((spec, i) => new Koi(i, spec, random));
    this.pads = PADS.map((spec, i) => new Pad(spec, i));
    this.flowers = FLOWERS.map((spec, i) => {
      const [x, z] = placeOf(spec);
      return { index: i, x, z, ax: x, az: z, size: spec.size, colour: spec.colour, open: spec.open };
    });
    this.striders = Array.from({ length: STRIDERS }, (_, i) => new Strider(i, random));
    this.pollen = Array.from({ length: POLLEN }, () => {
      const a = random() * TAU;
      const [x, z] = keepInside(Math.cos(a) * random() * 0.7, Math.sin(a) * random() * 0.5, 0.03);
      return { x, z, vx: 0, vz: 0 };
    });
    this.leaf = { x: -0.18, z: 0.16, spin: 0.8, vx: 0, vz: 0, spinRate: 0.05 };
    this.bubbles = [];
    this.nextVent = 1.5 + random() * 3;
    this.drops = [];
    this.rain = false;
    this.rainLevel = 0;
    this.rainOwed = 0;
    this.events = [];
    this.taps = 0;
    this.lastTap = null;
  }

  // ---------------------------------------------------------------- what the person does

  /**
   * A tap on the water at (x, z): it is pushed down and springs back in
   * rings; a koi right under it bolts and comes back to look; others near
   * come to look after a moment. Says how many bolted and how many come.
   */
  tap(x, z) {
    [x, z] = keepInside(x, z, 0.01);
    const { random, ripples } = this;
    // A finger dipped in bobs the water a few times, each less: a train of rings.
    TAP_PUSHES.forEach(([at, depth, radius]) => (at ? ripples.disturbLater(at, x, z, depth, radius) : ripples.disturb(x, z, depth, radius)));
    this.taps += 1;
    this.lastTap = { x, z, at: this.time };
    this.events.push({ type: 'tap', x, z });
    let bolted = 0;
    let coming = 0;
    for (const koi of this.koi) {
      const [hx, hz] = koi.head();
      const near = Math.hypot(hx - x, hz - z);
      const middle = Math.hypot(koi.x - x, koi.z - z);
      const d = Math.min(near, middle);
      if (d < BOLT_NEAR + koi.length * 0.5 && koi.depth() < BOLT_DEPTH) {
        this.startBolt(koi, x, z);
        bolted += 1;
      } else if (d < LOOK_REACH && koi.mode !== 'bolt') {
        const delay = 0.15 + (d / LOOK_REACH) * 0.75 * (1.3 - koi.bold) + random() * 0.35;
        this.startLook(koi, x, z, delay);
        coming += 1;
      }
    }
    if (bolted) this.events.push({ type: 'bolt', count: bolted, x, z });
    if (coming) this.events.push({ type: 'look', count: coming, x, z });
    for (const strider of this.striders) {
      const d = Math.hypot(strider.x - x, strider.z - z);
      if (d < 0.18) this.startStride(strider, Math.atan2(strider.z - z, strider.x - x), 1.4);
    }
    return { bolted, coming };
  }

  /**
   * A finger drawn through the water, at (x, z) now: a smaller push than a
   * tap's, left as it goes. A koi it passes right over darts away; none
   * comes to look (a tap at the end of it does that).
   */
  stroke(x, z) {
    [x, z] = keepInside(x, z, 0.01);
    this.ripples.disturb(x, z, 0.0016, 0.016);
    let bolted = 0;
    for (const koi of this.koi) {
      if (koi.mode === 'bolt' && this.time < koi.bolt.until) continue;
      const [hx, hz] = koi.head();
      const d = Math.min(Math.hypot(hx - x, hz - z), Math.hypot(koi.x - x, koi.z - z));
      if (d < BOLT_NEAR * 0.6 + koi.length * 0.3 && koi.depth() < BOLT_DEPTH) {
        this.startBolt(koi, x, z);
        bolted += 1;
      }
    }
    if (bolted) this.events.push({ type: 'bolt', count: bolted, x, z });
    for (const strider of this.striders) {
      const d = Math.hypot(strider.x - x, strider.z - z);
      if (d < 0.12) this.startStride(strider, Math.atan2(strider.z - z, strider.x - x), 1.1);
    }
    return { bolted };
  }

  startBolt(koi, x, z) {
    const { random } = this;
    koi.mode = 'bolt';
    koi.look = null;
    const away = Math.atan2(koi.z - z, koi.x - x) + (random() - 0.5) * 0.8;
    // Snapped round to flee: most of the turn at once, the rest as it goes.
    koi.heading += turnBetween(koi.heading, away) * 0.6;
    const r = 0.25 + random() * 0.2;
    const [gx, gz] = keepInside(koi.x + Math.cos(away) * r * 1.6, koi.z + Math.sin(away) * r * 1.6, 0.14);
    koi.goal = { x: gx, z: gz, y: Math.max(bedAt(gx, gz) + BED_GAP + 0.04, WATER_Y - 0.36) };
    const lasts = mix(BOLT_S[0], BOLT_S[1], random());
    koi.bolt = { x, z, until: this.time + lasts, back: this.time + mix(BACK_AFTER_S[0], BACK_AFTER_S[1], random()) };
    koi.until = koi.bolt.back;
    koi.want = SWIM.bolt;
    koi.effort = 1;
  }

  startLook(koi, x, z, delay) {
    const { random } = this;
    // Each takes a place round the tap of its own, so that they do not crowd it.
    const slot = (koi.id * 2.399 + random() * 0.6) % TAU;
    koi.look = {
      x,
      z,
      from: this.time + delay,
      until: this.time + delay + mix(LOOK_S[0], LOOK_S[1], random()),
      slot,
      reach: 0.05 + koi.length * 0.35 + random() * 0.06,
      depth: mix(LOOK_DEPTH[0], LOOK_DEPTH[1], random()),
      arrived: false,
    };
    if (koi.mode !== 'bolt') {
      koi.mode = 'look';
      koi.until = koi.look.until;
      koi.gulps = 0;
    }
  }

  /** Rain on the pond, or not. */
  setRain(on) {
    on = Boolean(on);
    if (on === this.rain) return;
    this.rain = on;
    this.events.push({ type: 'rain', on });
  }

  // ---------------------------------------------------------------- each frame

  /** Moves everything on by `dt` seconds (a frame counted up to a quarter of a second). */
  step(dt) {
    dt = clamp(dt, 0, LONGEST_FRAME_S);
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(STEP_S, left);
      left -= h;
      this.time += h;
      this.ripples.step(h);
      this.stepRain(h);
      for (const koi of this.koi) this.stepKoi(koi, h);
      this.stepPads(h);
      for (const strider of this.striders) this.stepStrider(strider, h);
      this.stepBubbles(h);
      this.stepDrift(h);
    }
  }

  /** What has happened since the last time this was asked, oldest first. */
  take() {
    const events = this.events;
    this.events = [];
    return events;
  }

  // ---------------------------------------------------------------- the koi

  stepKoi(koi, dt) {
    const { random } = this;
    // What it is doing, and what it does next.
    if (koi.mode === 'bolt' && this.time > koi.bolt.until && koi.want === SWIM.bolt) {
      koi.want = SWIM.cruise * 1.4;
      koi.goal = null;
    }
    if (koi.mode === 'bolt' && this.time >= koi.bolt.back) {
      const { x, z } = koi.bolt;
      koi.bolt = null;
      // Back to look where it was startled, a little shyly.
      this.startLook(koi, x, z, 0);
      koi.look.reach += 0.05;
      koi.mode = 'look';
      koi.until = koi.look.until;
      this.events.push({ type: 'back', id: koi.id, x, z });
    }
    if (koi.mode === 'look' && koi.look && this.time >= koi.look.until) {
      koi.look = null;
      koi.mode = 'cruise';
      koi.until = this.time + 3 + random() * 5;
      koi.goal = null;
    }
    if ((koi.mode === 'cruise' || koi.mode === 'rest' || koi.mode === 'surface') && this.time >= koi.until) this.nextMode(koi);

    // Where it is making for.
    let gx;
    let gz;
    let gy;
    if (koi.mode === 'look' && koi.look && this.time >= koi.look.from) {
      const { look } = koi;
      [gx, gz] = keepInside(look.x + Math.cos(look.slot) * look.reach, look.z + Math.sin(look.slot) * look.reach, koi.length * 0.35 + 0.03);
      gy = WATER_Y - look.depth;
      const there = Math.hypot(koi.x - gx, koi.z - gz) < 0.06;
      if (there && !look.arrived) {
        look.arrived = true;
        koi.nextGulp = this.time + 0.6 + random() * 1.8;
      }
      // Hurrying over from across the pond, easing as it comes near: a koi
      // expects food where the water is touched.
      const far = Math.hypot(koi.x - gx, koi.z - gz);
      koi.want = there ? 0.018 : Math.max(0.03, Math.min(SWIM.come, 0.03 + far * 0.6) * (0.75 + 0.4 * koi.bold));
      // Arrived, it faces the place that was tapped, and now and then mouths at the surface there.
      if (look.arrived && this.time > koi.nextGulp && koi.gulps < 3) {
        koi.gulps += 1;
        koi.nextGulp = this.time + 1.4 + random() * 2.2;
        koi.rise = this.time + 0.9;
      }
      if (koi.rise && this.time < koi.rise) gy = WATER_Y - SURFACE_GAP;
    } else if (koi.mode === 'look') {
      // Waiting for its moment: carries on as it was.
      if (!koi.goal) this.newGoal(koi);
      ({ x: gx, z: gz, y: gy } = koi.goal);
    } else {
      if (!koi.goal || Math.hypot(koi.x - koi.goal.x, koi.z - koi.goal.z) < 0.08) this.newGoal(koi);
      ({ x: gx, z: gz, y: gy } = koi.goal);
    }
    if (koi.mode === 'surface' && koi.goal) gy = WATER_Y - SURFACE_GAP;

    // Steering: towards the goal, away from the edge and from the others.
    let want = Math.atan2(gz - koi.z, gx - koi.x);
    if (koi.mode === 'look' && koi.look && koi.look.arrived) want = Math.atan2(koi.look.z - koi.z, koi.look.x - koi.x);
    let steer = turnBetween(koi.heading, want);
    let ahead = 0.1 + koi.speed * 0.9 + koi.length * 0.45;
    // Coming to look at a place near the edge: the place itself is inside,
    // so the edge beyond it is no reason to turn away.
    if (koi.mode === 'look' && koi.look && this.time >= koi.look.from) ahead = Math.min(ahead, Math.hypot(gx - koi.x, gz - koi.z) * 0.8);
    const fx = koi.x + Math.cos(koi.heading) * ahead;
    const fz = koi.z + Math.sin(koi.heading) * ahead;
    const margin = koi.length * 0.4 + 0.04;
    if (!insidePond(fx, fz, margin)) {
      // The edge ahead: turn the way that leads back into the pond.
      const inward = Math.atan2(-koi.z, -koi.x);
      const away = turnBetween(koi.heading, inward);
      steer = Math.sign(away || 1) * Math.max(Math.abs(steer), Math.min(Math.PI * 0.8, Math.abs(away)));
    }
    let pushX = 0;
    let pushZ = 0;
    for (const other of this.koi) {
      if (other === koi) continue;
      const dx = koi.x - other.x;
      const dz = koi.z - other.z;
      const dy = koi.y - other.y;
      const room = (koi.length + other.length) * 0.42;
      const d = Math.hypot(dx, dz);
      if (d < room && Math.abs(dy) < 0.07 && d > 1e-6) {
        const push = (room - d) / room;
        pushX += (dx / d) * push;
        pushZ += (dz / d) * push;
        // The one above rises a little, the one below sinks: they pass over each other.
        koi.vy += Math.sign(dy || (koi.id < other.id ? 1 : -1)) * push * 0.08 * dt;
      }
    }
    if (pushX || pushZ) {
      const aside = turnBetween(koi.heading, Math.atan2(pushZ, pushX));
      steer += aside * Math.min(1, Math.hypot(pushX, pushZ)) * 0.8;
    }
    const most = koi.mode === 'bolt' && this.time < koi.bolt.until ? SWIM.boltTurn : SWIM.turn * (0.7 + koi.speed * 6);
    const turn = clamp(steer * 2.2, -most, most);
    koi.turn = mix(koi.turn, turn, Math.min(1, dt * 6));
    koi.heading += koi.turn * dt;

    // Speed: quick to push, slow to coast.
    const before = koi.speed;
    const rate = koi.want > koi.speed ? (koi.mode === 'bolt' ? SWIM.boltPush : SWIM.push) : SWIM.coast;
    koi.speed += clamp(koi.want - koi.speed, -rate * dt, rate * dt);
    const pushed = Math.max(0, koi.speed - before) / dt;

    // Up and down.
    const bed = bedAt(koi.x, koi.z) + BED_GAP + koi.length * 0.08;
    const top = WATER_Y - SURFACE_GAP;
    gy = clamp(gy, bed, top);
    const vyWant = clamp((gy - koi.y) * 1.6, -SWIM.climb * (koi.mode === 'bolt' ? 3 : 1), SWIM.climb);
    koi.vy = mix(koi.vy, vyWant, Math.min(1, dt * 3));
    koi.y += koi.vy * dt;

    // Along.
    koi.x += Math.cos(koi.heading) * koi.speed * dt;
    koi.z += Math.sin(koi.heading) * koi.speed * dt;
    [koi.x, koi.z] = keepInside(koi.x, koi.z, koi.length * 0.3 + 0.015);
    koi.y = clamp(koi.y, bedAt(koi.x, koi.z) + BED_GAP, top);
    koi.pitch = mix(koi.pitch, Math.atan2(koi.vy, Math.max(koi.speed, 0.04)) * 0.8, Math.min(1, dt * 4));
    // Leaning into its turns, as a koi banks.
    koi.bank = mix(koi.bank, clamp(-koi.turn * koi.speed * 2.2, -0.5, 0.5), Math.min(1, dt * 5));

    // Its body's wave: quicker and wider when it works harder.
    const work = clamp(pushed / 1.2 + Math.abs(koi.turn) / 4 + koi.speed / (koi.length * 3), 0, 1);
    koi.effort = mix(koi.effort, work, Math.min(1, dt * (work > koi.effort ? 8 : 1.5)));
    const beats = 0.55 + 2.6 * koi.effort;
    koi.phase = (koi.phase + dt * TAU * beats) % (TAU * 1000);

    // At the surface it mouths: a small ring on the water.
    const [hx, hz] = koi.head();
    if (koi.y >= top - 0.006 && this.time > koi.hover) {
      koi.hover = this.time + 0.55 + random() * 0.4;
      this.ripples.disturb(hx, hz, 0.0013, 0.013);
      this.ripples.disturbLater(0.12, hx, hz, -0.0006, 0.016);
      this.events.push({ type: 'gulp', id: koi.id, x: hx, z: hz });
      if (koi.mode === 'surface') koi.gulps += 1;
      if (random() < 0.5) this.addBubble(hx, koi.y - 0.01, hz, 0.0015 + random() * 0.0015);
    }
    if (koi.mode === 'surface' && koi.gulps >= 3) {
      koi.mode = 'cruise';
      koi.until = this.time + 4 + random() * 6;
      koi.goal = null;
    }
  }

  nextMode(koi) {
    const { random } = this;
    const roll = random();
    const rainy = this.rainLevel > 0.5 ? 0.15 : 0;
    if (koi.mode !== 'rest' && roll < 0.2) {
      koi.mode = 'rest';
      koi.until = this.time + 3 + random() * 6;
      koi.want = SWIM.rest;
      // Rests over the shelf or near the bed.
      this.newGoal(koi, random() < 0.5 ? 'shelf' : 'deep');
    } else if (koi.mode !== 'surface' && roll < 0.33 + rainy) {
      koi.mode = 'surface';
      koi.until = this.time + 8;
      koi.gulps = 0;
      koi.want = SWIM.cruise;
      this.newGoal(koi);
    } else {
      koi.mode = 'cruise';
      koi.until = this.time + 5 + random() * 8;
      koi.want = SWIM.cruise * (0.75 + random() * 0.6);
      this.newGoal(koi);
    }
  }

  newGoal(koi, where = null) {
    const { random } = this;
    // A place ahead and to one side, so that it wanders round the pond rather than across it.
    const a = koi.heading + (random() - 0.5) * 2.2;
    const r = 0.25 + random() * 0.45;
    let [x, z] = keepInside(koi.x + Math.cos(a) * r, koi.z + Math.sin(a) * r, koi.length * 0.45 + 0.06);
    let y;
    if (where === 'shelf') {
      const b = Math.atan2(z, x);
      [x, z] = keepInside(Math.cos(b) * edgeAt(b) * 0.76, Math.sin(b) * edgeAt(b) * 0.76, koi.length * 0.45 + 0.06);
      y = bedAt(x, z) + BED_GAP + 0.02;
    } else if (where === 'deep') {
      y = bedAt(x, z) + BED_GAP + 0.04;
    } else {
      y = mix(WATER_Y - 0.06, bedAt(x, z) + 0.06, random());
    }
    koi.goal = { x, z, y };
  }

  // ---------------------------------------------------------------- the pads, striders, bubbles and drift

  stepPads(dt) {
    const { ripples } = this;
    for (const pad of this.pads) {
      // Pushed down the water's slope, held to its place by its stem.
      const [sx, sz] = ripples.slopeAt(pad.x, pad.z);
      pad.vx += (-sx * 0.9 - (pad.x - pad.ax) * 1.2) * dt;
      pad.vz += (-sz * 0.9 - (pad.z - pad.az) * 1.2) * dt;
      pad.vx *= 1 - Math.min(1, dt * 1.6);
      pad.vz *= 1 - Math.min(1, dt * 1.6);
      pad.x += pad.vx * dt;
      pad.z += pad.vz * dt;
      pad.spinRate += (sx * Math.sin(pad.spin) - sz * Math.cos(pad.spin)) * 0.6 * dt;
      pad.spinRate *= 1 - Math.min(1, dt * 1.2);
      pad.spin += pad.spinRate * dt;
    }
    for (const flower of this.flowers) {
      const [sx, sz] = ripples.slopeAt(flower.x, flower.z);
      flower.x = mix(flower.x, flower.ax - sx * 0.02, Math.min(1, dt * 2));
      flower.z = mix(flower.z, flower.az - sz * 0.02, Math.min(1, dt * 2));
    }
  }

  startStride(strider, heading, strength = 1) {
    strider.heading = heading;
    strider.stride = 0.12;
    strider.strength = strength;
    strider.rest = 0;
  }

  stepStrider(strider, dt) {
    const { random } = this;
    if (strider.stride > 0) {
      strider.stride -= dt;
      const push = 1.25 * (strider.strength || 1);
      strider.vx += Math.cos(strider.heading) * push * dt * 6;
      strider.vz += Math.sin(strider.heading) * push * dt * 6;
      if (strider.stride <= 0) {
        // Each stroke of its legs dimples the water.
        this.ripples.disturb(strider.x, strider.z, 0.00025, 0.01);
        strider.rest = 0.25 + random() * 1.6;
      }
    } else {
      strider.rest -= dt;
      if (strider.rest <= 0) {
        let heading = strider.heading + (random() - 0.5) * 2.4;
        const [tx, tz] = [strider.x + Math.cos(heading) * 0.15, strider.z + Math.sin(heading) * 0.15];
        if (!insidePond(tx, tz, 0.07)) heading = Math.atan2(-strider.z, -strider.x) + (random() - 0.5) * 0.8;
        this.startStride(strider, heading, 0.7 + random() * 0.6);
      }
    }
    // Gliding, slowed by the water's skin.
    strider.vx *= 1 - Math.min(1, dt * 2.4);
    strider.vz *= 1 - Math.min(1, dt * 2.4);
    strider.x += strider.vx * dt;
    strider.z += strider.vz * dt;
    // Off the pads, and kept off the edge.
    for (const pad of this.pads) {
      const dx = strider.x - pad.x;
      const dz = strider.z - pad.z;
      const d = Math.hypot(dx, dz);
      const room = pad.radius + 0.02;
      if (d < room && d > 1e-6) {
        strider.x = pad.x + (dx / d) * room;
        strider.z = pad.z + (dz / d) * room;
      }
    }
    const before = [strider.x, strider.z];
    [strider.x, strider.z] = keepInside(strider.x, strider.z, 0.05);
    if (before[0] !== strider.x || before[1] !== strider.z) {
      strider.vx *= -0.3;
      strider.vz *= -0.3;
    }
    if (Math.hypot(strider.vx, strider.vz) > 0.02) strider.heading = Math.atan2(strider.vz, strider.vx);
  }

  addBubble(x, y, z, size) {
    if (this.bubbles.length >= MOST_BUBBLES) return;
    this.bubbles.push({ x, y, z, size, wobble: this.random() * TAU, born: this.time });
  }

  stepBubbles(dt) {
    const { random } = this;
    this.nextVent -= dt;
    if (this.nextVent <= 0) {
      // A little gas from the mud: a train of bubbles from one place on the bed.
      this.nextVent = 2.5 + random() * 4.5;
      const a = random() * TAU;
      const [x, z] = keepInside(Math.cos(a) * random() * 0.45, Math.sin(a) * random() * 0.32, 0.15);
      const count = 2 + Math.floor(random() * 5);
      for (let i = 0; i < count; i += 1) this.addBubble(x + (random() - 0.5) * 0.01, bedAt(x, z) - i * 0.03, z + (random() - 0.5) * 0.01, 0.0012 + random() * 0.0024);
    }
    const kept = [];
    for (const bubble of this.bubbles) {
      bubble.y += BUBBLE_RISE * (0.7 + bubble.size * 150) * dt;
      bubble.wobble += dt * 9;
      bubble.x += Math.cos(bubble.wobble) * 0.012 * dt;
      bubble.z += Math.sin(bubble.wobble * 1.3) * 0.012 * dt;
      if (bubble.y >= WATER_Y - bubble.size) {
        this.ripples.disturb(bubble.x, bubble.z, 0.0004 + bubble.size * 0.2, 0.006);
        this.events.push({ type: 'bubble', x: bubble.x, z: bubble.z, size: bubble.size });
      } else {
        kept.push(bubble);
      }
    }
    this.bubbles = kept;
  }

  /** The water's slow turning: a gentle current round the pond, which carries the pollen and the leaf. */
  currentAt(x, z) {
    const s = shareAcross(x, z);
    const speed = 0.012 * smoothstep(0, 0.4, s) * (1 - smoothstep(0.85, 1, s));
    const r = Math.max(Math.hypot(x, z), 1e-6);
    return [(-z / r) * speed, (x / r) * speed];
  }

  stepDrift(dt) {
    const { ripples } = this;
    const drift = (thing, keep) => {
      const [cx, cz] = this.currentAt(thing.x, thing.z);
      const [sx, sz] = ripples.slopeAt(thing.x, thing.z);
      thing.vx = mix(thing.vx, cx - sx * 0.35, Math.min(1, dt * 1.5));
      thing.vz = mix(thing.vz, cz - sz * 0.35, Math.min(1, dt * 1.5));
      thing.x += thing.vx * dt;
      thing.z += thing.vz * dt;
      [thing.x, thing.z] = keepInside(thing.x, thing.z, keep);
    };
    for (const speck of this.pollen) drift(speck, 0.012);
    drift(this.leaf, 0.05);
    const [sx, sz] = ripples.slopeAt(this.leaf.x, this.leaf.z);
    this.leaf.spinRate = mix(this.leaf.spinRate, 0.04 + (sx - sz) * 0.8, Math.min(1, dt));
    this.leaf.spin += this.leaf.spinRate * dt;
  }

  // ---------------------------------------------------------------- the rain

  stepRain(dt) {
    const { random } = this;
    this.rainLevel = clamp(this.rainLevel + (this.rain ? dt : -dt) / RAIN_EASE_S, 0, 1);
    if (this.rainLevel > 0) {
      this.rainOwed += RAIN_RATE * this.rainLevel * dt;
      while (this.rainOwed >= 1) {
        this.rainOwed -= 1;
        if (this.drops.length >= MOST_DROPS) continue;
        const a = random() * TAU;
        const r = Math.sqrt(random()) * edgeAt(a) * 0.97;
        this.drops.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, y: RAIN_FROM + random() * 0.35, size: 0.6 + random() * 0.8 });
      }
    }
    const kept = [];
    for (const drop of this.drops) {
      drop.y -= RAIN_SPEED * dt;
      if (drop.y > WATER_Y) {
        kept.push(drop);
        continue;
      }
      // It lands: a crater and a ring, and on a pad a patter.
      const onPad = this.pads.some((pad) => Math.hypot(pad.x - drop.x, pad.z - drop.z) < pad.radius);
      if (!onPad) this.ripples.disturb(drop.x, drop.z, 0.0016 * drop.size, 0.0085);
      this.events.push({ type: 'drop', x: drop.x, z: drop.z, onPad, size: drop.size });
    }
    this.drops = kept;
  }

  // ---------------------------------------------------------------- reading it

  /** The koi nearest a point across the water, nearest first. */
  koiNear(x, z) {
    return [...this.koi].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  }

  state() {
    const looking = this.koi.filter((koi) => koi.mode === 'look' && koi.look && koi.look.arrived).length;
    const coming = this.koi.filter((koi) => koi.mode === 'look' && koi.look && !koi.look.arrived).length;
    return {
      time: this.time,
      koi: this.koi.length,
      looking,
      coming,
      bolting: this.koi.filter((koi) => koi.mode === 'bolt').length,
      resting: this.koi.filter((koi) => koi.mode === 'rest').length,
      rain: this.rain,
      rainLevel: this.rainLevel,
      drops: this.drops.length,
      bubbles: this.bubbles.length,
      taps: this.taps,
      waves: this.ripples.liveliness(),
    };
  }
}

// ------------------------------------------------------------------ words

/** "1.45 by 1.0 m" */
export function spanWords(scale = 1) {
  return `${(POND_SPAN.across * scale).toFixed(2)} by ${(POND_SPAN.deep * scale).toFixed(1)} m`;
}

/** What the koi are doing, in a few words: "3 looking, 1 startled". */
export function koiWords(state) {
  const parts = [];
  if (state.looking) parts.push(`${state.looking} looking`);
  if (state.coming) parts.push(`${state.coming} coming to look`);
  if (state.bolting) parts.push(`${state.bolting} startled`);
  if (!parts.length) return state.resting ? `${state.koi} koi, ${state.resting} resting` : `${state.koi} koi, cruising`;
  return `${state.koi} koi: ${parts.join(', ')}`;
}
