/**
 * Waxglow's rules: wax in a lamp, warmed from below. No Three.js here, so
 * Node can run them.
 *
 * The lamp's axes, in metres: the origin under its foot, +y up, +z towards
 * the person. The wax is a pool on the lamp's floor and a few round blobs.
 * Warm wax is lighter than the liquid round it and rises; near the top it
 * cools, grows heavier and sinks back. Heat goes from 0 (cold) to 1.
 * Everything goes faster than in a real lamp, which takes an hour or more
 * to warm.
 */

/** The inside of the glass: a column with a round dome. */
export const LAMP = { radius: 0.05, floor: 0.095, dome: 0.318, top: 0.368, height: 0.398, foot: 0.066 };
export const WAX_ML = 330;
export const MOST_BLOBS = 12;
/** Wax this warm neither rises nor sinks. */
export const NEUTRAL = 0.5;
export const LONGEST_FRAME_S = 0.25;
/** How far from a finger the wax feels it. */
export const TOUCH_REACH = 0.085;
const STEP = 1 / 60;
const AREA = Math.PI * LAMP.radius ** 2;
const LARGEST = 0.0275;
const SMALLEST = 0.0085;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
/** A ball's millilitres, and the other way round. */
export const mlOf = (r) => (4 / 3) * Math.PI * r ** 3 * 1e6;
export const radiusOf = (ml) => Math.cbrt((3 * ml * 1e-6) / (4 * Math.PI));

/** The colours: the wax and the liquid round it, as they glow. */
export const COLOURS = [
  { id: 'ember', name: 'Ember', wax: [1.0, 0.36, 0.06], liquid: [0.42, 0.03, 0.12] },
  { id: 'lagoon', name: 'Lagoon', wax: [0.12, 0.90, 0.70], liquid: [0.02, 0.10, 0.46] },
  { id: 'orchid', name: 'Orchid', wax: [1.0, 0.24, 0.66], liquid: [0.20, 0.04, 0.52] },
  { id: 'meadow', name: 'Meadow', wax: [0.66, 0.92, 0.10], liquid: [0.02, 0.28, 0.16] },
  { id: 'sunset', name: 'Sunset', wax: [1.0, 0.74, 0.12], liquid: [0.62, 0.10, 0.24] },
  { id: 'moon', name: 'Moon', wax: [0.94, 0.90, 0.78], liquid: [0.08, 0.14, 0.40] },
];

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

/** How far from the axis the glass's inside is at a height. */
export function insideAt(y) {
  if (y <= LAMP.dome) return LAMP.radius;
  return Math.sqrt(Math.max(0, LAMP.radius ** 2 - (y - LAMP.dome) ** 2));
}

export class Wax {
  constructor({ seed = 1, heat = 0.6, warm = true } = {}) {
    this.random = seeded(seed);
    this.heat = heat;
    this.on = true;
    this.coil = 0;
    this.poolWarmth = 0;
    this.pool = WAX_ML;
    this.blobs = [];
    this.touch = null;
    this.time = 0;
    this.owed = 0;
    this.nextRise = 1;
    this.lastId = 0;
    this.events = [];
    if (warm) {
      // As it stands once it has been on a while.
      this.coil = heat;
      this.poolWarmth = heat;
      for (let i = 0; i < 45 * 60; i += 1) this.tick(STEP);
      this.events = [];
      this.time = 0;
    }
  }

  tell(type, more = {}) { this.events.push({ type, ...more }); }
  take() { return this.events.splice(0); }

  setHeat(heat) { this.heat = clamp(heat, 0, 1); }
  setOn(on) { this.on = Boolean(on); }

  /** A finger on the glass at a point of the lamp, or null. */
  hold(point) { this.touch = point ? [...point] : null; }

  /** The pool's height over the lamp's floor. */
  get poolHeight() { return (this.pool * 1e-6) / AREA; }
  get ml() { return this.pool + this.blobs.reduce((sum, blob) => sum + mlOf(blob.r), 0); }

  step(dt) {
    this.owed = Math.min(LONGEST_FRAME_S, this.owed + dt);
    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.tick(STEP);
    }
  }

  /**
   * What a blob's warmth goes towards at a height, and how fast (a share a
   * second): warmed near the floor, cooled near the top, and hardly changed
   * between. Warmed and cooled alike all the way, blobs came to rest half
   * way up, where they were as warm as made them neither rise nor sink.
   */
  around(y) {
    const t = clamp((y - LAMP.floor) / (LAMP.top - LAMP.floor), 0, 1);
    if (this.coil < 0.4) return [this.coil, 0.09];
    if (t < 0.22) return [this.coil * 1.15, 0.12];
    if (t > 0.74) return [0.08 + this.coil * 0.2, 0.075];
    return [0.5, 0.008];
  }

  tick(dt) {
    this.time += dt;
    const ease = (tau) => 1 - Math.exp(-dt / tau);
    this.coil += ((this.on ? this.heat : 0) - this.coil) * ease(this.on ? 3 : 7);
    this.poolWarmth += (this.coil * 1.12 - this.poolWarmth) * ease(6);
    const surface = LAMP.floor + this.poolHeight;
    const near = this.touch && this.touch[1] < surface + 0.03;
    if (near) this.poolWarmth = Math.min(1.1, this.poolWarmth + 0.1 * dt);

    // The pool swells into a blob once it is warm enough, sooner the warmer.
    this.nextRise -= dt * clamp((this.poolWarmth - 0.52) * 4.2, 0, 2.2);
    if (this.nextRise <= 0 && this.blobs.length < MOST_BLOBS - 2 && this.pool > 70 && !this.blobs.some((blob) => blob.growing)) {
      this.nextRise = 1.3 + this.random() * 3;
      const a = near ? Math.atan2(this.touch[2], this.touch[0]) : this.random() * Math.PI * 2;
      const out = near ? 0.022 : Math.sqrt(this.random()) * 0.02;
      this.pool -= mlOf(0.004);
      this.blobs.push(this.blob(Math.cos(a) * out, surface, Math.sin(a) * out, 0.004, Math.max(0.72, this.poolWarmth), 0.0105 + this.random() * 0.012));
    }

    for (const blob of this.blobs) this.move(blob, dt, surface, ease);
    this.meet(dt);
    this.home(dt, surface);
  }

  blob(x, y, z, r, warmth, growing = 0) {
    this.lastId += 1;
    return { id: this.lastId, x, y, z, vx: 0, vy: 0, vz: 0, r, warmth, growing, stretch: 1, close: 0, way: this.random() * Math.PI * 2, high: false };
  }

  move(blob, dt, surface, ease) {
    if (blob.growing) {
      // Still held by the pool, drawn out of it.
      const want = Math.min(mlOf(blob.r) + 9 * dt, mlOf(blob.growing));
      const more = want - mlOf(blob.r);
      if (this.pool > 40 + more) {
        this.pool -= more;
        blob.r = radiusOf(want);
      } else blob.growing = blob.r;
      blob.y += (surface + blob.r * 0.55 - blob.y) * ease(0.5);
      blob.warmth += (this.poolWarmth - blob.warmth) * ease(3);
      if (blob.r >= blob.growing - 1e-5) {
        blob.growing = 0;
        blob.warmth = Math.max(blob.warmth, 0.7);
        this.tell('rise', { id: blob.id, r: blob.r });
      }
    } else {
      const [towards, rate] = this.around(blob.y);
      blob.warmth += (towards - blob.warmth) * ease((0.6 + blob.r / 0.03) / rate);
    }
    let toX = 0, toZ = 0;
    if (this.touch) {
      const dx = this.touch[0] - blob.x, dy = this.touch[1] - blob.y, dz = this.touch[2] - blob.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < TOUCH_REACH + blob.r) {
        const pull = 1 - d / (TOUCH_REACH + blob.r);
        blob.warmth = Math.min(1.15, blob.warmth + 0.42 * pull * dt);
        toX = (dx / d) * 0.03 * pull;
        toZ = (dz / d) * 0.03 * pull;
        blob.touched = true;
      } else blob.touched = false;
    } else blob.touched = false;
    // Up by how much lighter it is, larger ones faster; the liquid goes up the middle and down the sides.
    const lift = clamp(0.13 * (blob.warmth - NEUTRAL) * (0.5 + blob.r / 0.03), -0.034, 0.042);
    const high = clamp((blob.y - LAMP.floor) / (LAMP.top - LAMP.floor), 0, 1);
    const out = Math.hypot(blob.x, blob.z) || 1e-6;
    const round = (high - 0.45) * 0.011;
    blob.way += (this.random() - 0.5) * 1.4 * dt;
    const wander = 0.0028;
    const k = ease(0.7);
    blob.vx += ((blob.x / out) * round + Math.cos(blob.way) * wander + toX - blob.vx) * k;
    blob.vz += ((blob.z / out) * round + Math.sin(blob.way) * wander + toZ - blob.vz) * k;
    if (!blob.growing) blob.vy += (lift - blob.vy) * k;
    blob.x += blob.vx * dt;
    blob.z += blob.vz * dt;
    if (!blob.growing) blob.y += blob.vy * dt;
    // Kept inside the glass, flattened under the dome.
    const roof = LAMP.top - blob.r * 0.86;
    if (blob.y > roof) {
      blob.y = roof;
      blob.vy = Math.min(0, blob.vy);
      if (!blob.high) this.tell('top', { id: blob.id, r: blob.r });
      blob.high = true;
    } else if (blob.y < roof - 0.04) blob.high = false;
    const most = Math.max(0, insideAt(Math.min(LAMP.top - 0.004, blob.y + blob.r * 0.3)) - blob.r * 0.97);
    const now = Math.hypot(blob.x, blob.z);
    if (now > most) {
      blob.x *= most / now;
      blob.z *= most / now;
    }
    const squash = blob.y > roof - 0.004 ? 0.84 : 1 + clamp(blob.vy * 9, -0.12, 0.34);
    blob.stretch += (squash - blob.stretch) * ease(0.8);
  }

  /** Blobs push apart where they touch, melt together where they stay, and one grown too large parts in two. */
  meet(dt) {
    const { blobs } = this;
    for (let i = 0; i < blobs.length; i += 1) {
      for (let j = i + 1; j < blobs.length; j += 1) {
        const a = blobs[i], b = blobs[j];
        if (a.growing || b.growing) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const reach = a.r + b.r;
        if (d >= reach * 0.95) continue;
        const push = ((reach * 0.95 - d) / reach) * 0.02 * dt;
        a.x -= (dx / d) * push; a.y -= (dy / d) * push; a.z -= (dz / d) * push;
        b.x += (dx / d) * push; b.y += (dy / d) * push; b.z += (dz / d) * push;
        a.close += dt;
        if (a.close < 1.6 || d > reach * 0.8) continue;
        const va = mlOf(a.r), vb = mlOf(b.r), sum = va + vb;
        if (radiusOf(sum) > LARGEST) continue;
        for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'warmth', 'stretch']) a[key] = (a[key] * va + b[key] * vb) / sum;
        a.r = radiusOf(sum);
        a.close = 0;
        blobs.splice(j, 1);
        j -= 1;
        this.tell('merge', { id: a.id, r: a.r });
      }
    }
    for (const blob of [...blobs]) {
      if (!blob.close || blob.growing) continue;
      blob.close = Math.max(0, blob.close - dt * 0.4);
    }
    const large = blobs.find((blob) => !blob.growing && blob.r > 0.0235 && blob.vy > 0.016 && blob.y < LAMP.dome - 0.03);
    if (large && blobs.length < MOST_BLOBS && this.random() < dt * 0.22) {
      const ml = mlOf(large.r);
      const share = 0.3 + this.random() * 0.25;
      const part = this.blob(large.x, large.y - large.r * 0.75, large.z, radiusOf(ml * share), large.warmth - 0.12);
      part.vy = large.vy * 0.4;
      large.r = radiusOf(ml * (1 - share));
      large.y += large.r * 0.3;
      blobs.push(part);
      this.tell('split', { id: large.id });
    }
  }

  /** Cooled and sunk, a blob goes back into the pool. */
  home(dt, surface) {
    for (let i = this.blobs.length - 1; i >= 0; i -= 1) {
      const blob = this.blobs[i];
      if (blob.growing || blob.warmth > NEUTRAL + 0.06 || blob.y - blob.r * 0.75 > surface) continue;
      const ml = mlOf(blob.r);
      const gone = Math.min(ml, 16 * dt);
      this.pool += gone;
      if (ml - gone < mlOf(SMALLEST * 0.6)) {
        this.pool += ml - gone;
        this.blobs.splice(i, 1);
        this.tell('home', { id: blob.id });
      } else {
        blob.r = radiusOf(ml - gone);
        blob.y = Math.max(blob.y, surface - blob.r * 0.6);
      }
    }
  }

  state() {
    return {
      time: this.time,
      on: this.on,
      heat: this.heat,
      coil: this.coil,
      ml: this.ml,
      pool: this.pool,
      warmth: this.poolWarmth,
      touch: this.touch,
      touched: this.blobs.filter((blob) => blob.touched).length,
      blobs: this.blobs.map(({ id, x, y, z, r, warmth, vy, growing }) => ({ id, at: [x, y, z], r, warmth, vy, growing: Boolean(growing) })),
    };
  }
}

/** How the lamp stands, in words. */
export function waxWords(state) {
  const up = state.blobs.filter((blob) => !blob.growing);
  if (!state.on) return up.length ? 'Switched off, sinking' : 'Cold, all at the bottom';
  if (!up.length) return state.warmth < 0.55 ? (state.heat < 0.48 ? 'Too cool to rise' : 'Warming') : 'About to rise';
  const rising = up.filter((blob) => blob.vy > 0.003).length;
  return `${up.length} ${up.length === 1 ? 'blob' : 'blobs'}, ${rising} rising`;
}
