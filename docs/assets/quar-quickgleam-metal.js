/**
 * Quickgleam's rules: liquid metal floating over a dish. No Three.js here,
 * so Node can run them.
 *
 * The axes, in metres: the origin on the table under the dish's middle, +y
 * up, +z towards the person. The metal is one mass (the core), which can
 * take a shape, and pieces that have come off it: pulled out until they
 * snap, or cut away. A piece falls, lies a moment, and climbs back.
 */

/** Where the core floats, and how large it is as a ball. */
export const HOME = [0, 0.235, 0];
export const BALL = 0.08;
export const DISH = { radius: 0.095, inside: 0.082, top: 0.018 };
/** Everything stays inside this box: half its width, and its height. */
export const ROOM = { half: 0.205, top: 0.44 };
export const MOST_PIECES = 8;
export const MOST_RIPPLES = 4;
/** Pulled this far from the surface, a strand snaps. */
export const SNAP = 0.082;
/** A finger held still this long is a magnet. */
export const MAGNET_AFTER = 0.35;
/** Moved further than this from the metal, it pulls instead. */
export const MAGNET_REACH = 0.03;
export const LONGEST_FRAME_S = 0.25;
export const SHAPES = [
  { id: 'drop', name: 'Drop' },
  { id: 'ring', name: 'Ring' },
  { id: 'cube', name: 'Cube' },
  { id: 'star', name: 'Star' },
  { id: 'knot', name: 'Knot' },
];
export const METALS = [
  { id: 'mercury', name: 'Mercury', tint: [0.82, 0.84, 0.88], film: 0 },
  { id: 'gold', name: 'Gold', tint: [1.0, 0.70, 0.27], film: 0 },
  { id: 'copper', name: 'Copper', tint: [0.95, 0.50, 0.33], film: 0 },
  { id: 'rose', name: 'Rose gold', tint: [0.97, 0.66, 0.60], film: 0 },
  { id: 'rainbow', name: 'Oil slick', tint: [0.70, 0.70, 0.76], film: 1 },
];

const STEP = 1 / 120;
const G = 9.81;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Volumes as shares of all the metal; a share's radius as a ball. */
export const radiusOf = (share) => BALL * Math.cbrt(Math.max(0, share));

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

/** How far a point is from a shape, in the shape's own turned axes; the drawing's shader says the same. */
export function shapeDistance(id, x, y, z) {
  switch (id) {
    case 'ring': return Math.hypot(Math.hypot(x, y) - 0.074, z) - 0.034;
    case 'cube': {
      const [qx, qy, qz] = [Math.abs(x) - 0.047, Math.abs(y) - 0.047, Math.abs(z) - 0.047];
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 0.016;
    }
    case 'star': {
      const arm = (a, b, c) => {
        const t = clamp(Math.abs(a) / 0.115, 0, 1);
        return Math.hypot(a - Math.sign(a) * t * 0.115, b, c) - (0.043 * (1 - t) + 0.006);
      };
      return Math.min(arm(x, y, z), arm(y, z, x), arm(z, x, y), Math.hypot(x, y, z) - 0.05) - 0.004;
    }
    case 'knot': {
      const a = Math.atan2(y, x) * 1.5;
      const [qx, qy] = [Math.hypot(x, y) - 0.072, z];
      const u = qx * Math.cos(a) + qy * Math.sin(a), v = -qx * Math.sin(a) + qy * Math.cos(a);
      return Math.hypot(Math.abs(u) - 0.029, v) - 0.0195;
    }
    default: return Math.hypot(x, y, z) - BALL;
  }
}

export class Metal {
  constructor({ seed = 1 } = {}) {
    this.random = seeded(seed);
    this.time = 0;
    this.owed = 0;
    this.core = { at: [...HOME], v: [0, 0, 0], share: 1 };
    this.turn = 0;
    this.shape = 'drop';
    this.was = 'drop';
    this.morph = 1;
    this.pieces = [];
    this.ripples = [];
    this.held = null;
    this.magnet = null;
    this.pull = 0;                // the magnet's strength, eased
    this.magnetAt = [0, 0, 1];
    this.sound = [0, 0, 0];       // low, middle, high, each 0 to 1
    this.lastId = 0;
    this.events = [];
  }

  tell(type, more = {}) { this.events.push({ type, ...more }); }
  take() { return this.events.splice(0); }

  get share() { return this.core.share + this.pieces.reduce((sum, piece) => sum + piece.share, 0) + (this.held?.share || 0); }
  /** The core's size against a whole one's. */
  get size() { return Math.cbrt(this.core.share); }

  setShape(id) {
    if (id === this.shape || !SHAPES.some((one) => one.id === id)) return;
    // Turned back half way, it flows from where it nearly was.
    this.was = this.shape;
    this.shape = id;
    this.morph = 0;
    this.tell('shape', { id });
  }

  setSound(low, middle, high) { this.sound = [low, middle, high].map((v) => clamp(v || 0, 0, 1)); }

  /** A point in the core's own axes: turned with it, and as if it were whole. */
  toCore(p) {
    const s = this.size;
    const x = (p[0] - this.core.at[0]) / s, y = (p[1] - this.core.at[1]) / s, z = (p[2] - this.core.at[2]) / s;
    const c = Math.cos(this.turn), n = Math.sin(this.turn);
    return [x * c - z * n, y, x * n + z * c];
  }

  coreDistance(p) {
    const q = this.toCore(p);
    const t = this.morph;
    const now = shapeDistance(this.shape, ...q);
    const d = t >= 1 ? now : shapeDistance(this.was, ...q) * (1 - t) + now * t;
    return d * this.size;
  }

  /** How far a point is from the metal, its ripples aside. */
  distance(p) {
    let d = this.coreDistance(p);
    for (const piece of this.pieces) d = Math.min(d, far(p, piece.at) - radiusOf(piece.share));
    return d;
  }

  /** Where a line (arrays, in these axes) first meets the metal, grown a little for a finger, or null. */
  along(origin, direction, margin = 0.006) {
    let t = Math.max(0, far(origin, this.core.at) - 0.35);
    for (let i = 0; i < 90; i += 1) {
      const p = [0, 1, 2].map((k) => origin[k] + direction[k] * t);
      const d = this.distance(p) - margin;
      if (d < 0.0008) return p;
      t += Math.max(0.0008, d * 0.75);
      if (t > far(origin, this.core.at) + 0.4) return null;
    }
    return null;
  }

  // ---------------------------------------------------------------- touching

  /** Rings run over the surface from a point, and it gives way there. */
  poke(p, hard = 1) {
    this.ring(p, hard);
    const d = far(p, this.core.at) || 1;
    for (let k = 0; k < 3; k += 1) this.core.v[k] -= ((p[k] - this.core.at[k]) / d) * 0.16 * hard;
    this.tell('poke', { hard });
  }

  ring(p, hard) {
    this.ripples.unshift({ at: this.fromCore(p), age: 0, hard });
    this.ripples.length = Math.min(this.ripples.length, MOST_RIPPLES);
  }

  fromCore(p) { return [0, 1, 2].map((k) => p[k] - this.core.at[k]); }

  /** A finger down on the metal at a point. */
  grab(p) {
    this.letGo();
    this.held = { from: [...p], to: [...p], at: [...p], share: 0, still: 0, travel: 0 };
  }

  /** The finger moved to a point. */
  drag(p) {
    const { held } = this;
    if (!held) return;
    const to = this.kept(p, 0.02);
    held.travel += far(held.to, to);
    if (far(held.to, to) > 0.0015) held.still = 0;
    held.to = to;
  }

  /** Lifted: quick and still, it was a poke; else what was drawn out springs back. */
  letGo() {
    const { held } = this;
    if (!held) return null;
    this.held = null;
    const poked = !this.magnet && held.travel < 0.008;
    this.magnet = null;
    if (held.share > 0) this.pieces.push(this.piece(held.at, held.share, 'home'));
    if (poked) this.poke(held.from);
    return poked ? 'poke' : 'released';
  }

  piece(at, share, doing, v = [0, 0, 0]) {
    this.lastId += 1;
    return { id: this.lastId, at: [...at], v: [...v], share, doing, for: 0, stretch: 1 };
  }

  /** Cut across: `side` is the way the cut-off part goes, a unit vector; `share` how much of the core it is. */
  slice(side = [1, 0, 0], share = 0.5) {
    if (this.core.share < 0.3 || this.pieces.length >= MOST_PIECES) return false;
    const l = Math.hypot(...side) || 1;
    const n = side.map((v) => v / l);
    const off = this.core.share * clamp(share, 0.15, 0.5);
    this.core.share -= off;
    const r = radiusOf(off);
    this.pieces.push(this.piece(this.kept([0, 1, 2].map((k) => this.core.at[k] + n[k] * BALL * 0.45), r), off, 'apart', n.map((v) => v * 0.42)));
    for (let k = 0; k < 3; k += 1) this.core.v[k] -= n[k] * 0.42 * (off / (this.core.share + off)) * 1.3;
    this.tell('slice', { share: off });
    return true;
  }

  kept(p, r) {
    const most = ROOM.half - r - 0.008;
    return [clamp(p[0], -most, most), clamp(p[1], r * 0.8, ROOM.top - r - 0.01), clamp(p[2], -most, most)];
  }

  // ---------------------------------------------------------------- time

  step(dt) {
    this.owed = Math.min(LONGEST_FRAME_S, this.owed + dt);
    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.tick(STEP);
    }
  }

  tick(dt) {
    this.time += dt;
    this.turn += dt * 0.28;
    this.morph = Math.min(1, this.morph + dt / 1.5);
    const { core } = this;
    // Held in the air by a spring, bobbing, and jumping a little to the low notes.
    const home = [HOME[0] + Math.sin(this.time * 0.5) * 0.004, HOME[1] + Math.sin(this.time * 0.9) * 0.006 + this.sound[0] * 0.016, HOME[2]];
    if (this.magnet) for (let k = 0; k < 3; k += 1) home[k] += (this.magnet[k] - core.at[k]) * 0.1;
    for (let k = 0; k < 3; k += 1) {
      core.v[k] += ((home[k] - core.at[k]) * 34 - core.v[k] * 5) * dt;
      core.at[k] += core.v[k] * dt;
    }
    for (const ripple of this.ripples) ripple.age += dt;
    this.ripples = this.ripples.filter((ripple) => ripple.age < 2.6);
    this.hold(dt);
    this.pull += ((this.magnet ? 1 : 0) - this.pull) * (1 - Math.exp(-dt / 0.22));
    if (this.pull < 0.002 && !this.magnet) this.pull = 0;
    for (const piece of [...this.pieces]) this.fly(piece, dt);
  }

  hold(dt) {
    const { held } = this;
    if (!held) return;
    held.still += dt;
    if (!this.magnet && held.share === 0 && held.travel < 0.008 && held.still > MAGNET_AFTER) {
      this.magnet = [...held.to];
      this.tell('magnet');
    }
    // Well away from the metal, a finger that had waited is pulling after all.
    if (this.magnet && this.coreDistance(held.to) > MAGNET_REACH) {
      this.magnet = null;
      held.travel = 1;
    }
    if (this.magnet) {
      this.magnet = [...held.to];
      const d = far(this.magnet, this.core.at) || 1;
      this.magnetAt = [0, 1, 2].map((k) => (this.magnet[k] - this.core.at[k]) / d);
      return;
    }
    const gone = Math.max(0, this.coreDistance(held.to));
    if (held.travel < 0.008) return;
    // Drawn out: a bead at the finger, filled from the core as it goes.
    const want = clamp(0.012 + gone * 0.55, 0, 0.075);
    if (held.share < want && this.core.share > 0.3) {
      const more = Math.min(want - held.share, 0.3 * dt);
      held.share += more;
      this.core.share -= more;
    }
    const k = 1 - Math.exp(-dt / 0.035);
    for (let i = 0; i < 3; i += 1) held.at[i] += (held.to[i] - held.at[i]) * k;
    if (Math.max(0, this.coreDistance(held.at)) > SNAP && this.pieces.length < MOST_PIECES) {
      const away = [0, 1, 2].map((i) => held.at[i] - this.core.at[i]);
      const l = Math.hypot(...away) || 1;
      this.pieces.push(this.piece(held.at, held.share, 'falling', away.map((v) => (v / l) * 0.12)));
      this.ring([0, 1, 2].map((i) => this.core.at[i] + (away[i] / l) * BALL * this.size), 0.7);
      this.held = null;
      this.tell('snap', { share: this.pieces[this.pieces.length - 1].share });
    }
  }

  fly(piece, dt) {
    const r = radiusOf(piece.share);
    const ease = (tau) => 1 - Math.exp(-dt / tau);
    piece.for += dt;
    let stretch = 1;
    if (piece.doing === 'falling') {
      piece.v[1] -= G * dt * 0.55;
      stretch = 1 + Math.min(0.4, Math.abs(piece.v[1]) * 0.25);
      const ground = this.groundUnder(piece) + r * 0.62;
      if (piece.at[1] + piece.v[1] * dt <= ground) {
        const hard = Math.min(1, -piece.v[1] / 1.4);
        piece.at[1] = ground;
        piece.v = [piece.v[0] * 0.3, 0, piece.v[2] * 0.3];
        piece.doing = 'lying';
        piece.for = 0;
        this.tell('land', { hard });
      }
    } else if (piece.doing === 'lying') {
      // Flattened, trembling, and drawn to the middle of the dish.
      stretch = 0.6 + 0.16 * Math.exp(-piece.for * 3) * Math.cos(piece.for * 26);
      for (const k of [0, 2]) piece.v[k] += (-piece.at[k] * 5 - piece.v[k] * 3.4) * dt;
      piece.at[1] += (this.groundUnder(piece) + r * 0.62 - piece.at[1]) * ease(0.05);
      if (piece.for > 1.1 && Math.hypot(piece.at[0], piece.at[2]) < 0.05) this.goHome(piece);
    } else if (piece.doing === 'apart') {
      for (let k = 0; k < 3; k += 1) piece.v[k] *= 1 - dt * 3.2;
      if (piece.for > 1.2) this.goHome(piece);
    } else {
      // Home, faster the longer it has been on its way.
      const d = far(piece.at, this.core.at) || 1e-6;
      const speed = Math.min(0.55, 0.08 + piece.for * 0.4);
      for (let k = 0; k < 3; k += 1) piece.v[k] += (((this.core.at[k] - piece.at[k]) / d) * speed - piece.v[k]) * ease(0.12);
      stretch = 1 + Math.min(0.35, Math.abs(piece.v[1]) * 0.9);
      if (this.coreDistance(piece.at) < r * 0.25) {
        const given = Math.min(piece.share, dt * 0.9 * Math.max(0.1, piece.share * 3));
        piece.share -= given;
        this.core.share += given;
        if (!piece.met) {
          piece.met = true;
          this.ring(piece.at, 0.6);
          this.tell('join', { share: piece.share });
        }
        if (piece.share < 0.0015) {
          this.core.share += piece.share;
          this.pieces.splice(this.pieces.indexOf(piece), 1);
          return;
        }
      }
    }
    for (let k = 0; k < 3; k += 1) piece.at[k] += piece.v[k] * dt;
    const inside = this.kept(piece.at, Math.min(r, 0.06));
    piece.at = [inside[0], Math.max(inside[1], this.groundUnder(piece) + r * 0.4), inside[2]];
    piece.stretch += (stretch - piece.stretch) * ease(0.06);
  }

  goHome(piece) {
    piece.doing = 'home';
    piece.for = 0;
    this.tell('climb');
  }

  groundUnder(piece) { return Math.hypot(piece.at[0], piece.at[2]) < DISH.inside ? DISH.top * 0.55 : Math.hypot(piece.at[0], piece.at[2]) < DISH.radius ? DISH.top : 0; }

  state() {
    return {
      time: this.time,
      share: this.share,
      core: { at: [...this.core.at], share: this.core.share },
      shape: this.shape,
      morph: this.morph,
      magnet: this.magnet ? [...this.magnet] : null,
      pull: this.pull,
      held: this.held ? { at: [...this.held.at], share: this.held.share } : null,
      ripples: this.ripples.length,
      pieces: this.pieces.map(({ id, at, share, doing }) => ({ id, at: [...at], share, doing })),
      sound: [...this.sound],
    };
  }
}

/** How the metal stands, in words. */
export function metalWords(state) {
  if (state.magnet) return 'Reaching for your finger';
  if (state.held?.share) return 'Being drawn out';
  const down = state.pieces.filter((piece) => piece.doing === 'falling' || piece.doing === 'lying').length;
  if (down) return `${down} ${down === 1 ? 'piece' : 'pieces'} in the dish`;
  if (state.pieces.length) return 'Flowing back together';
  return state.morph < 1 ? 'Changing shape' : 'Whole';
}

/**
 * What the metal reflects: a map of the directions round it, 192 by 96,
 * painted from the camera's pictures as it is moved. Where the camera has
 * not looked (behind the person, mostly, which is what the front of the
 * metal shows), what it has seen the other way is put, dimmer, under a soft
 * light from above. It is a guess, and changes to the truth once seen.
 */
export class RoomMap {
  constructor(width = 192, height = 96) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
    this.seen = new Float32Array(width * height);      // how sure, 0 to 1
    this.colour = new Float32Array(width * height * 3);
    this.ways = new Float32Array(width * height * 3);
    for (let j = 0; j < height; j += 1) {
      const up = Math.PI * (0.5 - (j + 0.5) / height);
      for (let i = 0; i < width; i += 1) {
        const round = ((i + 0.5) / width) * Math.PI * 2 - Math.PI;
        this.ways.set([Math.sin(round) * Math.cos(up), Math.sin(up), -Math.cos(round) * Math.cos(up)], (j * width + i) * 3);
      }
    }
    this.pictures = 0;
    this.changed = 0;
    this.fill();
  }

  /** Which cell a direction falls in. */
  cellOf(x, y, z) {
    const i = Math.floor(((Math.atan2(x, -z) + Math.PI) / (2 * Math.PI)) * this.width) % this.width;
    const j = clamp(Math.floor((0.5 - Math.asin(clamp(y, -1, 1)) / Math.PI) * this.height), 0, this.height - 1);
    return j * this.width + i;
  }

  forget() {
    this.seen.fill(0);
    this.pictures = 0;
    this.fill();
  }

  /**
   * A picture taken in: RGBA rows from the top, its focal lengths and middle
   * in pixels, and how the camera was turned (camera axes to world, a
   * quaternion).
   */
  add({ data, width, height, fx, fy, cx, cy, rotation: [qx, qy, qz, qw] }) {
    const { ways } = this;
    const mix = this.pictures ? 0.45 : 1;
    for (let c = 0; c < this.seen.length; c += 1) {
      const x = ways[c * 3], y = ways[c * 3 + 1], z = ways[c * 3 + 2];
      // Into the camera's axes: the quaternion turned about.
      const tx = 2 * (-qy * z + qz * y), ty = 2 * (-qz * x + qx * z), tz = 2 * (-qx * y + qy * x);
      const vx = x + qw * tx - qy * tz + qz * ty, vy = y + qw * ty - qz * tx + qx * tz, vz = z + qw * tz - qx * ty + qy * tx;
      if (vz > -0.15) continue;
      const u = Math.floor(cx + (fx * vx) / -vz), v = Math.floor(cy - (fy * vy) / -vz);
      if (u < 0 || v < 0 || u >= width || v >= height) continue;
      const at = (v * width + u) * 4;
      const share = this.seen[c] > 0 ? mix : 1;
      for (let k = 0; k < 3; k += 1) this.colour[c * 3 + k] += (data[at + k] - this.colour[c * 3 + k]) * share;
      this.seen[c] = 1;
    }
    this.pictures += 1;
    this.fill();
  }

  fill() {
    const { width, height, seen, colour, data } = this;
    // What has been seen on average, and row by row.
    const all = [0, 0, 0];
    let n = 0;
    for (let c = 0; c < seen.length; c += 1) {
      if (!seen[c]) continue;
      n += 1;
      for (let k = 0; k < 3; k += 1) all[k] += colour[c * 3 + k];
    }
    const mean = n ? all.map((v) => v / n) : [118, 112, 124];
    for (let j = 0; j < height; j += 1) {
      const up = 0.5 - (j + 0.5) / height;
      for (let i = 0; i < width; i += 1) {
        const c = j * width + i;
        const at = c * 4;
        if (seen[c]) {
          for (let k = 0; k < 3; k += 1) data[at + k] = colour[c * 3 + k];
        } else {
          // The same height the other way round, else the average; a window's light high on one side.
          const other = j * width + ((width * 3) / 2 - 1 - i + width) % width;
          const from = seen[other] ? 0.62 : 0;
          const lift = 0.55 + 0.95 * clamp(up + 0.22, 0, 0.72);
          const round = ((i + 0.5) / width) * Math.PI * 2 - Math.PI;
          const lamp = (a, b, wide, tall) => Math.exp(-(((round - a) / wide) ** 4)) * Math.exp(-(((up * Math.PI - b) / tall) ** 4));
          const lights = 175 * lamp(2.3, 0.75, 0.42, 0.3) + 120 * lamp(-2.45, 0.35, 0.2, 0.5) + 70 * lamp(0.4, 1.1, 0.6, 0.2);
          for (let k = 0; k < 3; k += 1) data[at + k] = clamp((from * colour[other * 3 + k] * 0.8 + (1 - from) * mean[k]) * lift + lights, 0, 255);
        }
        data[at + 3] = 255;
      }
    }
    this.changed += 1;
  }

  /** The share of the directions round it that has been seen. */
  get share() { return this.seen.reduce((sum, v) => sum + (v ? 1 : 0), 0) / this.seen.length; }
}

/** The room is looked at this often while the phone turns, and this often while it rests, in milliseconds... */
const LOOK_MS = 700;
const LOOK_STILL_MS = 5000;
/** ...a turn being this many radians since the last look; and in a picture this many pixels along its longer side. */
const LOOK_TURN = 0.17;
const LOOK_WIDE = 128;

/**
 * What the camera sees, painted into a `RoomMap` every so often: the camera's
 * own frame, or at a desk the made-up room as just drawn. `look` in every
 * frame drawn, not only in those tracked: with the tracker in a worker the
 * camera's new frame comes in others.
 */
export class RoomLooks {
  constructor(map) {
    this.map = map;
    this.failed = false;
    this.forget();
  }

  /** Another room, or this one in a world begun afresh. */
  forget() {
    this.map.forget();
    this.at = -Infinity;
    this.turn = null;
  }

  look(now, { THREE, session, camera }) {
    if (this.failed) return;
    camera.updateMatrixWorld();
    const turn = camera.getWorldQuaternion(new THREE.Quaternion());
    const turned = this.turn ? turn.angleTo(this.turn) > LOOK_TURN : true;
    if (now - this.at < (turned ? LOOK_MS : LOOK_STILL_MS)) return;
    const from = session.backend === 'preview' ? madeUpFrame(session, camera, turn) : session.cameraFrame();
    if (!from) {
      // On the browser's AR the picture is read off the graphics chip before it
      // is known whether it can be used: not in every frame then.
      if (session.backend === 'webxr') this.at = now;
      return;
    }
    const k = LOOK_WIDE / Math.max(from.width, from.height);
    const [width, height] = [from.width, from.height].map((side) => Math.max(1, Math.round(side * k)));
    this.canvas ||= document.createElement('canvas');
    Object.assign(this.canvas, { width, height });
    const g = this.canvas.getContext('2d', { willReadFrequently: true });
    try {
      let { image } = from;
      if (image instanceof ImageData) {
        this.whole ||= document.createElement('canvas');
        Object.assign(this.whole, { width: image.width, height: image.height });
        this.whole.getContext('2d').putImageData(image, 0, 0);
        image = this.whole;
      }
      g.drawImage(image, 0, 0, width, height);
      this.map.add({ data: g.getImageData(0, 0, width, height).data, width, height, fx: from.fx * k, fy: from.fy * k, cx: from.cx * k, cy: from.cy * k, rotation: from.rotation });
    } catch (err) {
      this.failed = true;
      console.warn('The room could not be read for the reflections:', err);
      return;
    }
    this.at = now;
    this.turn = turn;
  }
}

/** The made-up room as it was just drawn, as a camera's frame. */
function madeUpFrame(session, camera, turn) {
  const image = session.stage.querySelector('canvas.backdrop');
  if (!image?.width) return null;
  const focal = (camera.projectionMatrix.elements[5] * image.height) / 2;
  return { image, width: image.width, height: image.height, fx: focal, fy: focal, cx: image.width / 2, cy: image.height / 2, rotation: turn.toArray() };
}
