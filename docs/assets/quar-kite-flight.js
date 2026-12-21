/**
 * A kite in the real sky: how it flies, with no Three.js, so that Node and
 * the page's tests can run a flight.
 *
 * The kite flies on a sphere round the person's hand, as far off as the
 * line is long (the kinematic model of kite flight: Erhard and Strauch,
 * "Control of towing kites for seagoing vessels", 2013, simplified). The
 * wind blows along `wind.way` (level, the way it blows towards), and the
 * angle `theta` is how far the kite stands from straight downwind. The kite
 * goes the way its nose points as fast as its glide (`E`) times the wind
 * along the line, and the wind pushes it back towards straight downwind as
 * hard as the wind across the line: left alone, nose up, it climbs until
 * tan(theta) is its glide (a diamond to about 62 degrees above the
 * horizon). Turned, it sweeps across the sky; nose down, it dives. Without
 * enough wind through it (a lull, or flown out to the edge of the wind or
 * over the head) it loses its lift and sinks.
 *
 * Every length is in metres, every time in seconds, every direction a
 * plain array [x, y, z] in the session's world (Y up).
 */

/** The kites to choose from: how each flies. */
export const KITES = {
  diamond: {
    id: 'diamond',
    name: 'Diamond',
    words: 'A diamond with a ribbon tail: steady, forgiving, flies in light wind.',
    glide: 1.9,
    leastWind: 2.2,
    turn: 1.5,
    righting: 1.1,
    buffet: 0.7,
    sink: 3.4,
    height: 1.05,
    width: 0.8,
  },
  delta: {
    id: 'delta',
    name: 'Delta',
    words: 'A delta: quick to turn, flies high, wants a firmer hand.',
    glide: 2.4,
    leastWind: 2.7,
    turn: 2,
    righting: 0.45,
    buffet: 1,
    sink: 3.8,
    height: 0.85,
    width: 1.6,
  },
  box: {
    id: 'box',
    name: 'Box kite',
    words: 'A box kite: pulls hard, flies lower, needs more wind, shrugs off gusts.',
    glide: 1.35,
    leastWind: 2.8,
    turn: 1.1,
    righting: 0.7,
    buffet: 0.4,
    sink: 4.4,
    height: 0.9,
    width: 0.34,
  },
};

export const KITE_ORDER = ['diamond', 'delta', 'box'];

/** The line: where it begins, and how far it goes either way. */
export const LINE = { start: 18, least: 10, most: 70, letOut: 1.6, reelIn: 2.1 };

/** How high the hand holding the line is above the ground. */
export const HAND_HEIGHT = 1.3;

/** The roll of the phone that steers: none within `dead` degrees either way, all of it from `full`. */
export const ROLL = { dead: 4, full: 35 };

/** Snagged: the kite where the sky module sees no sky (under `below`) for `after` seconds. */
export const SNAG = { below: 0.3, after: 0.6, fades: 0.5 };

/** The first seconds of a flight, while the kite climbs from the hand: nothing can snag it. */
export const LAUNCH_S = 2.4;

/** How long a snagged or fallen kite is shown before the flight is over. */
export const AFTER_S = 2.2;

const STEP_S = 1 / 120;

/** How the wind's speed grows with the height above the ground, against its speed 10 m up: from half near the ground to 1.4 times. */
export function windAtHeight(metres) {
  return clamp((Math.max(0.5, metres) / 10) ** 0.2, 0.5, 1.4);
}
const LONGEST_FRAME_S = 0.25;
const DEG = Math.PI / 180;

// ------------------------------------------------------------------ vectors

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a, otherwise = [0, 1, 0]) => {
  const l = length(a);
  return l > 1e-9 ? scale(a, 1 / l) : [...otherwise];
};
/** `v` without its part along the unit vector `n`. */
const across = (v, n) => sub(v, scale(n, dot(v, n)));
/** `v` turned by `angle` about the unit axis `k` (Rodrigues). */
function turnAbout(v, k, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
}
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export const vectors = { add, sub, scale, dot, cross, length, unit, across, turnAbout };

// ------------------------------------------------------------------ chance

/** A seeded run of numbers from 0 to 1 (mulberry32). */
export function seeded(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A normal number from a run of uniform ones. */
function normal(random) {
  const u = Math.max(1e-9, random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

// ------------------------------------------------------------------ the wind

/**
 * The wind: a mean speed, a gustiness that wanders, and now and then a gust
 * or a lull; its way drifts, and now and then shifts. Seeded: one seed, one
 * day's wind.
 */
export class Wind {
  constructor({ seed = 1, speed = 4.5, way = [0, 0, -1] } = {}) {
    this.random = seeded(seed * 7919 + 13);
    this.mean = speed;
    /** The way it blows towards, level. */
    this.way = unit([way[0], 0, way[2]], [0, 0, -1]);
    this.heading = Math.atan2(this.way[0], -this.way[2]);
    this.base = this.heading;
    this.wander = 0;
    this.drift = 0;
    this.shift = 0;
    this.shiftTo = 0;
    this.event = null;
    this.untilEvent = 7 + this.random() * 6;
    this.untilShift = 18 + this.random() * 14;
    this.time = 0;
    this.speed = speed;
    /** What happened lately, for the page: 'gust', 'lull', 'shift'. */
    this.news = [];
  }

  /** Sets which way it blows (level), keeping its shifts to come. */
  setWay(way) {
    this.way = unit([way[0], 0, way[2]], [0, 0, -1]);
    this.base = Math.atan2(this.way[0], -this.way[2]);
    this.heading = this.base;
    this.drift = 0;
    this.shift = 0;
    this.shiftTo = 0;
  }

  /** How strong a gust or lull is now: 1 none, more a gust, less a lull. */
  eventFactor() {
    const e = this.event;
    if (!e) return 1;
    const t = (this.time - e.from) / e.length;
    if (t < 0 || t > 1) return 1;
    const swell = Math.sin(Math.PI * Math.min(1, t * 1.25)) ** 0.7;
    return 1 + (e.by - 1) * swell;
  }

  step(dt) {
    this.time += dt;
    const r = this.random;
    // Gustiness: an Ornstein-Uhlenbeck wander, a few seconds long.
    this.wander += (-this.wander / 3) * dt + 0.16 * Math.sqrt(2 / 3) * Math.sqrt(dt) * normal(r);
    // Its way: a slow drift, and now and then a shift of up to 25 degrees.
    this.drift += (-this.drift / 20) * dt + 6 * DEG * Math.sqrt(2 / 20) * Math.sqrt(dt) * normal(r);
    this.untilShift -= dt;
    if (this.untilShift <= 0) {
      this.shiftTo = clamp(this.shiftTo + (r() < 0.5 ? -1 : 1) * (10 + r() * 15) * DEG, -25 * DEG, 25 * DEG);
      this.untilShift = 20 + r() * 20;
      this.news.push({ type: 'shift', degrees: Math.round(((this.shiftTo - this.shift) / DEG)) });
    }
    this.shift += (this.shiftTo - this.shift) * (1 - Math.exp(-dt / 4));
    // A gust or a lull, every ten to twenty seconds.
    this.untilEvent -= dt;
    if (this.untilEvent <= 0 && (!this.event || this.time > this.event.from + this.event.length)) {
      const lull = r() < 0.45;
      this.event = lull
        ? { type: 'lull', from: this.time, length: r() < 0.2 ? 7 + r() * 2 : 3 + r() * 4, by: 0.22 + r() * 0.25 }
        : { type: 'gust', from: this.time, length: 1.5 + r() * 2, by: 1.35 + r() * 0.3 };
      this.untilEvent = this.event.length + 7 + r() * 10;
      this.news.push({ type: this.event.type });
    }
    this.speed = Math.max(0.3, this.mean * (1 + this.wander) * this.eventFactor());
    this.heading = this.base + this.drift + this.shift;
    this.way = [Math.sin(this.heading), 0, -Math.cos(this.heading)];
  }

  /** Gust, lull or nothing now. */
  get now() {
    const f = this.eventFactor();
    return f > 1.08 ? 'gust' : f < 0.85 ? 'lull' : null;
  }
}

// ------------------------------------------------------------------ steering

/**
 * How far a camera is rolled about its line of sight, in degrees, from its
 * turn in the world (a quaternion [x, y, z, w]): positive turned clockwise
 * as its holder sees the screen, the top towards the right. Null where the
 * camera looks nearly straight up or down, and a roll means nothing.
 */
export function rollOf(q) {
  const [x, y, z, w] = q;
  // The camera's right (+X) and up (+Y) in the world: their heights.
  const rightY = 2 * (x * y + w * z);
  const upY = 1 - 2 * (x * x + z * z);
  const aheadY = -(2 * (y * z - w * x));
  if (Math.abs(aheadY) > Math.sin(80 * DEG)) return null;
  return Math.atan2(-rightY, upY) / DEG;
}

/** A roll in degrees as steering, -1 (left) to 1 (right). */
export function steeringOf(roll) {
  if (roll === null || !Number.isFinite(roll)) return 0;
  const by = (Math.abs(roll) - ROLL.dead) / (ROLL.full - ROLL.dead);
  return Math.sign(roll) * clamp(by, 0, 1);
}

// ------------------------------------------------------------------ a flight

/**
 * One flight. `launch(way, ...)` sends the kite up; `step(dt, input)`
 * flies it, where `input` is `{ steer, reel, anchorSpeed, sky }`: steer -1
 * to 1 (right positive), reel -1 (let out) to 1 (reel in), `anchorSpeed`
 * how fast the hand moves away from the kite (metres a second), and `sky`
 * how much the kite's direction is sky as the camera sees it (0 to 1),
 * null where not known or not in view. `take()` gives what happened.
 *
 * The phases: 'ready' (in the hand), 'flying', 'snagged', 'down', 'landed'
 * and 'over' (the flight told; `result`).
 */
export class Flight {
  constructor({ kind = 'diamond', seed = 1, wind = 4.5 } = {}) {
    this.kite = KITES[kind] ?? KITES.diamond;
    this.seed = seed;
    this.windSpeed = wind;
    this.phase = 'ready';
    this.events = [];
    this.reset();
  }

  reset() {
    this.wind = new Wind({ seed: this.seed, speed: this.windSpeed });
    this.line = LINE.start;
    this.direction = [0, Math.sin(20 * DEG), -Math.cos(20 * DEG)];
    this.nose = [0, 1, 0];
    this.time = 0;
    this.aloft = 0;
    this.highest = 0;
    this.apparent = 0;
    this.lift = 1;
    this.tension = 0;
    this.speed = [0, 0, 0];
    this.snagging = 0;
    this.afterwards = 0;
    this.cause = null;
    this.snagAt = null;
    this.held = false;
    this.paused = false;
    this.steer = 0;
    this.reel = 0;
    this.result = null;
    this.lifeless = 0;
  }

  /** Changes the kite (only while it is in the hand). */
  choose(kind) {
    if (this.phase !== 'ready' || !KITES[kind]) return false;
    this.kite = KITES[kind];
    return true;
  }

  /**
   * Sends the kite up: the wind blowing the way the person faces (`way`,
   * level), the kite starting `elevation` degrees up straight downwind.
   */
  launch(way, { elevation = 16, seed } = {}) {
    if (seed !== undefined) this.seed = seed;
    this.reset();
    const level = unit([way[0], 0, way[2]], [0, 0, -1]);
    this.wind.setWay(level);
    const e = clamp(elevation, 8, 40) * DEG;
    this.direction = add(scale(level, Math.cos(e)), [0, Math.sin(e), 0]);
    this.nose = this.upward();
    this.phase = 'flying';
    this.events.push({ type: 'launch', kite: this.kite.id });
    return true;
  }

  /** Up the sky from where the kite is: the tangent of the sphere nearest to straight up. */
  upward(d = this.direction) {
    return unit(across([0, 1, 0], d), across(scale(this.wind.way, -1), d));
  }

  /** How far the kite is from straight downwind, in radians. */
  get theta() {
    return Math.acos(clamp(dot(this.direction, this.wind.way), -1, 1));
  }

  /** The kite's angle above the horizon, in degrees. */
  get elevation() {
    return Math.asin(clamp(this.direction[1], -1, 1)) / DEG;
  }

  /** How high the kite is above the ground, in metres. */
  get height() {
    return HAND_HEIGHT + this.line * this.direction[1];
  }

  /** Where the kite is from the hand, in metres. */
  get offset() {
    return scale(this.direction, this.line);
  }

  /** Which way the kite's nose points across the sky, in degrees from straight up the sky; positive turned to the right as the person sees it. */
  get noseAngle() {
    const up = this.upward();
    const right = cross(this.direction, up);
    return Math.atan2(dot(this.nose, right), dot(this.nose, up)) / DEG;
  }

  /** The kite put somewhere (for tests and the console): `elevation` and `bearing` in degrees from the wind's way, held still with `hold`. */
  putAt(elevation, bearing = 0, { hold = false } = {}) {
    const w = this.wind.way;
    const side = [-w[2], 0, w[0]];
    const e = elevation * DEG;
    const b = bearing * DEG;
    const level = add(scale(w, Math.cos(b)), scale(side, Math.sin(b)));
    this.direction = unit(add(scale(level, Math.cos(e)), [0, Math.sin(e), 0]));
    this.nose = this.upward();
    this.held = hold;
  }

  /** The person brings it in: the flight ends well. */
  land() {
    if (this.phase !== 'flying') return false;
    this.end('landed', 'landed');
    return true;
  }

  end(phase, cause) {
    this.phase = phase;
    this.cause = cause;
    this.afterwards = 0;
    this.events.push({ type: phase, cause, seconds: this.aloft, highest: this.highest });
  }

  step(dt, input = {}) {
    if (this.paused) return;
    let left = Math.min(LONGEST_FRAME_S, Math.max(0, dt));
    while (left > 1e-9) {
      const h = Math.min(STEP_S, left);
      this.tick(h, input);
      left -= h;
    }
  }

  tick(dt, { steer = 0, reel = 0, anchorSpeed = 0, sky = null } = {}) {
    this.time += dt;
    this.steer = clamp(steer, -1, 1);
    this.reel = clamp(reel, -1, 1);
    if (this.phase === 'ready' || this.phase === 'over') return;
    this.wind.step(dt);
    for (const news of this.wind.news.splice(0)) if (this.phase === 'flying') this.events.push(news);
    if (this.phase !== 'flying') {
      this.afterwards += dt;
      if (this.phase === 'down') this.fall(dt);
      if (this.afterwards >= AFTER_S && !this.result) {
        this.result = { phase: this.phase, cause: this.cause, seconds: this.aloft, highest: this.highest, kite: this.kite.id };
        this.phase = 'over';
        this.events.push({ type: 'over', ...this.result });
      }
      return;
    }

    this.aloft += dt;
    const k = this.kite;
    // The wind is stronger higher up: a fifth of a power of the height,
    // against its speed at 10 m.
    const W = this.wind.speed * windAtHeight(this.height);
    const d = this.direction;
    const w = this.wind.way;
    const cosT = dot(d, w);
    const theta = Math.acos(clamp(cosT, -1, 1));
    const sinT = Math.sin(theta);

    // The line: let out or reeled in.
    const reelSpeed = this.reel > 0 ? this.reel * LINE.reelIn : this.reel * LINE.letOut;
    const before = this.line;
    this.line = clamp(this.line - reelSpeed * dt, LINE.least, LINE.most);
    const drawnIn = (before - this.line) / dt;

    // The wind through the kite, along the line: the wind's, the line drawn
    // in (let out, the kite pulls it out and loses only half as much), the
    // hand walking away.
    const along = W * cosT + (drawnIn > 0 ? drawnIn : drawnIn * 0.5) + anchorSpeed;
    const apparent = Math.max(0, k.glide * along);
    this.apparent = apparent;
    this.lift = clamp((apparent / k.leastWind - 0.7) / 0.3, 0, 1);
    this.tension = (apparent * apparent) / 40;

    // Steering: the nose turned about the line (a turn to the right is a
    // turn about the line towards the kite); left alone, the kite rights
    // itself, nose up the sky; gusts knock it about.
    const up = this.upward(d);
    const sideways = Math.atan2(dot(cross(up, this.nose), d), dot(this.nose, up));
    const gusty = Math.hypot(this.wind.eventFactor() - 1, this.wind.wander);
    const buffet = k.buffet * gusty * 1.8 * Math.sqrt(dt) * normal(this.wind.random);
    const turnRate = k.turn * (0.4 + 0.6 * Math.min(1.6, apparent / 4)) * this.steer;
    const righting = -k.righting * Math.sin(sideways) * (this.steer === 0 ? 1 : 0.25) * this.lift;
    this.nose = turnAbout(this.nose, d, (turnRate + righting) * dt + buffet);
    this.nose = unit(across(this.nose, d), up);

    // Its motion on the sphere: along its nose, pushed back towards straight downwind, and sinking without lift.
    const eTheta = sinT > 1e-6 ? scale(sub(scale(d, cosT), w), 1 / sinT) : up;
    let velocity = add(scale(this.nose, apparent * this.lift), scale(eTheta, -W * sinT * (0.35 + 0.65 * this.lift)));
    const sinking = (1 - this.lift) * k.sink;
    velocity = add(velocity, scale(across([0, -1, 0], d), sinking));
    if (this.held) velocity = [0, 0, 0];
    this.speed = velocity;
    this.direction = unit(add(d, scale(velocity, dt / this.line)));
    this.highest = Math.max(this.highest, this.height);

    // Out of the wind: overhead, or out at its edge.
    if (this.lift < 0.25) this.lifeless += dt;
    else this.lifeless = Math.max(0, this.lifeless - dt * 2);

    // Snagged where there is no sky, once clear of the hand.
    if (this.aloft > LAUNCH_S && sky !== null && sky < SNAG.below) this.snagging += dt;
    else this.snagging = Math.max(0, this.snagging - dt * (SNAG.after / SNAG.fades));
    if (this.snagging >= SNAG.after) {
      this.snagAt = [...this.direction];
      this.end('snagged', 'snag');
      return;
    }

    // Down: it reached the ground. Without lift for a while, it fell: over
    // the head (upwind of the hand), at the edge of the wind, or in a lull;
    // else it flew into the ground.
    if (this.height <= 0.15) {
      let cause = 'dive';
      if (this.lifeless > 0.5) {
        if (dot(this.direction, w) < 0) cause = 'overhead';
        else if (this.theta > 75 * DEG) cause = 'edge';
        else cause = 'lull';
      }
      this.end('down', cause);
    }
  }

  /** A fallen kite drops on to the ground. */
  fall(dt) {
    if (this.height <= 0.05) return;
    const d = this.direction;
    const v = scale(across([0, -1, 0], d), 6);
    this.direction = unit(add(d, scale(v, dt / this.line)));
  }

  take() {
    return this.events.splice(0);
  }

  state() {
    return {
      phase: this.phase,
      kite: this.kite.id,
      line: this.line,
      direction: [...this.direction],
      nose: [...this.nose],
      elevation: this.elevation,
      height: this.height,
      highest: this.highest,
      aloft: this.aloft,
      apparent: this.apparent,
      lift: this.lift,
      tension: this.tension,
      steer: this.steer,
      reel: this.reel,
      snagging: this.snagging,
      cause: this.cause,
      wind: { speed: this.wind.speed, way: [...this.wind.way], now: this.wind.now, mean: this.wind.mean },
      held: this.held,
      paused: this.paused,
      result: this.result,
    };
  }
}

// ------------------------------------------------------------------ words

/** Seconds as "47 s" or "1 min 12 s". */
export function timeWords(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** Seconds as a clock, "0:47" or "12:05". */
export function clockWords(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A height or a length in metres, as "23 m" or "4.5 m". */
export function metresWords(metres) {
  if (!Number.isFinite(metres)) return '';
  return metres < 10 ? `${Math.max(0, metres).toFixed(1)} m` : `${Math.round(metres)} m`;
}

/** What brought a flight to its end, in words. */
export const CAUSES = {
  snag: { title: 'Snagged!', words: 'It flew into something that is not sky: a tree, a roof or a post, as the sky model saw it.' },
  dive: { title: 'It came down', words: 'It dived into the ground, nose first.' },
  lull: { title: 'It came down', words: 'The wind dropped and it sank. In a lull, reel in to keep wind through it.' },
  overhead: { title: 'It came down', words: 'It flew over your head, out of the wind, and fell.' },
  edge: { title: 'It came down', words: 'It drifted out to the edge of the wind and fell.' },
  landed: { title: 'Landed', words: 'You brought it in.' },
};

/** The wind, in words: its speed and where it blows from, as seen from where the camera faces. */
export function windWords(wind, facing = null) {
  const speed = `${wind.speed.toFixed(1)} m/s`;
  const now = wind.now === 'gust' ? ', gusting' : wind.now === 'lull' ? ', a lull' : '';
  if (!facing) return `${speed}${now}`;
  // The way it comes from, against the way the camera faces.
  const from = Math.atan2(-wind.way[0], wind.way[2]);
  const face = Math.atan2(facing[0], -facing[2]);
  let off = ((from - face) / DEG) % 360;
  if (off > 180) off -= 360;
  if (off < -180) off += 360;
  const words = Math.abs(off) < 30 ? 'ahead of you' : Math.abs(off) > 150 ? 'behind you' : off > 0 ? 'your right' : 'your left';
  return `${speed} from ${words}${now}`;
}

// ------------------------------------------------------------------ records

const RECORDS_KEY = 'quar-kite-records';

/** The device's own day, as 2026-12-21. */
export function dayOf(when = new Date()) {
  const d = new Date(when);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The longest flight and the highest climb, all told and for each kite,
 * kept on the device. A store that cannot be read starts afresh; one that
 * cannot be written keeps them for the visit.
 */
export class KiteRecords {
  constructor(storage = null) {
    this.storage = storage;
    this.data = this.read();
  }

  static empty() {
    const byKite = {};
    for (const id of KITE_ORDER) byKite[id] = { flights: 0, longest: 0, highest: 0 };
    return { version: 1, flights: 0, longest: null, highest: null, byKite };
  }

  read() {
    const fresh = KiteRecords.empty();
    try {
      const kept = JSON.parse(this.storage?.getItem(RECORDS_KEY) ?? 'null');
      if (!kept || kept.version !== 1) return fresh;
      const count = (n) => (Number.isFinite(n) && n >= 0 ? n : 0);
      const record = (r, field) => (r && Number.isFinite(r[field]) && r[field] >= 0 && KITES[r.kite] && typeof r.day === 'string'
        ? { [field]: r[field], kite: r.kite, day: r.day } : null);
      fresh.flights = count(kept.flights);
      fresh.longest = record(kept.longest, 'seconds');
      fresh.highest = record(kept.highest, 'metres');
      for (const id of KITE_ORDER) {
        const k = kept.byKite?.[id];
        if (k) fresh.byKite[id] = { flights: count(k.flights), longest: count(k.longest), highest: count(k.highest) };
      }
      return fresh;
    } catch {
      return fresh;
    }
  }

  write() {
    try {
      this.storage?.setItem(RECORDS_KEY, JSON.stringify(this.data));
    } catch {
      // Kept for the visit.
    }
  }

  /** A flight done: what it set. */
  note({ seconds, highest, kite }, when = new Date()) {
    const day = dayOf(when);
    const before = { longest: this.data.longest, highest: this.data.highest };
    const longer = seconds >= 1 && (!before.longest || seconds > before.longest.seconds);
    const higher = highest >= 1 && (!before.highest || highest > before.highest.metres);
    this.data.flights += 1;
    if (longer) this.data.longest = { seconds, kite, day };
    if (higher) this.data.highest = { metres: highest, kite, day };
    const k = this.data.byKite[kite] ?? (this.data.byKite[kite] = { flights: 0, longest: 0, highest: 0 });
    k.flights += 1;
    k.longest = Math.max(k.longest, seconds);
    k.highest = Math.max(k.highest, highest);
    this.write();
    return { longer, higher, before };
  }

  get flights() {
    return this.data.flights;
  }

  get longest() {
    return this.data.longest;
  }

  get highest() {
    return this.data.highest;
  }

  entries() {
    return KITE_ORDER.map((id) => ({ kite: KITES[id], ...this.data.byKite[id] }));
  }
}
