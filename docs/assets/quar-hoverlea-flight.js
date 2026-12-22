/**
 * Hoverlea's flying: two quadcopters and two helicopters as rigid bodies in
 * steps of 1/500 s, the electronics that fly them, wind, batteries, crashes,
 * the lessons, and a pilot that flies them with the same sticks (for the
 * tests and the video). No Three.js: Node can fly a whole lesson.
 *
 * The field's axes are metres: the origin on the ground at the middle of the
 * pad, y up, +z towards the pilot. An aircraft's own axes: x to its right,
 * y up, -z out of its nose. So an aircraft that is not turned stands with
 * its tail to the pilot.
 *
 * What is modelled:
 * - a quadcopter's four motors, each with a lag, a top speed that falls with
 *   the battery, thrust as the square of its speed, less as it climbs into
 *   its own air, and a turning reaction;
 * - a helicopter's rotor by blade elements and momentum (the standard hover
 *   and climb theory, with Leishman's fit of the measured inflow in descent),
 *   its speed as a flywheel that a governor holds, the disc's tilt and its
 *   lag, the body's turning reaction and a tail rotor that has to hold it,
 *   and that pushes the whole machine sideways as it does. With the motor
 *   cut, air coming up through the disc keeps it turning: autorotation is
 *   not a trick here, it falls out of the sums;
 * - the ground's cushion under a rotor (Cheeseman and Bennett), and the loss
 *   of lift settling into one's own wash;
 * - drag, wind that is slower near the ground, gusts, and the ground, walls
 *   and furniture.
 * Sizes, weights and rotor speeds are typical of models of each size, not
 * measured from any one.
 */

const G = 9.81;
const RHO = 1.225;
const DEG = Math.PI / 180;
export const STEP_S = 1 / 500;
/** A frame counts for this much at most. */
export const LONGEST_FRAME_S = 0.12;

// ---------------------------------------------------------------- the sums

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };

/** `v` turned by the quaternion `q` ([x, y, z, w]). */
export function turn(q, v) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}

const turnBack = (q, v) => turn([-q[0], -q[1], -q[2], q[3]], v);

/** Which way a nose points, as an angle about up: 0 away from the pilot's side (-z), positive to the left. */
export function headingOf(q) {
  const nose = turn(q, [0, 0, -1]);
  // Standing on its nose or tail: by where its top points instead.
  if (Math.hypot(nose[0], nose[2]) < 0.05) {
    const top = turn(q, [0, nose[1] > 0 ? -1 : 1, 0]);
    return Math.atan2(-top[0], -top[2]);
  }
  return Math.atan2(-nose[0], -nose[2]);
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- the aircraft

/**
 * The four aircraft. Lengths in metres, masses in kg, `inertia` about x, y
 * and z in kg m². `field` is how large the lessons are flown: `high` the
 * hover's height, `near` how close to it counts, `side` half a square's
 * side, `stand` how far off the pilot should stand.
 */
export const CRAFT = {
  whoop: {
    name: 'Palm quadcopter', short: 'Palm quad', kind: 'quad', place: 'Indoors',
    words: '65 mm between motors, 28 g, its propellers in rings',
    mass: 0.028, inertia: [1.6e-5, 2.8e-5, 1.6e-5],
    arm: 0.023, prop: 0.0155, blades: 3, propY: 0.004, topRpm: 42000, lift: 2.5, motorLag: 0.03, reaction: 0.0045, pitchSpeed: 15,
    drag: 0.55, drag2: 0.035, minutes: 4, sag: 0.1,
    feet: [[-0.03, -0.012, -0.03], [0.03, -0.012, -0.03], [-0.03, -0.012, 0.03], [0.03, -0.012, 0.03]],
    hull: [[-0.036, 0.008, -0.036], [0.036, 0.008, -0.036], [-0.036, 0.008, 0.036], [0.036, 0.008, 0.036], [0, 0.03, 0]],
    reach: 0.05, ringed: true, hard: 3,
    field: { high: 0.9, near: 0.3, side: 0.6, stand: 1.3, pad: 0.17, spot: 0.12, climb: 0.9, range: 25 },
  },
  quad: {
    name: '5-inch quadcopter', short: '5-inch quad', kind: 'quad', place: 'Outdoors',
    words: '22 cm between motors, 620 g, open propellers',
    mass: 0.62, inertia: [0.0026, 0.0046, 0.0026],
    arm: 0.0778, prop: 0.0635, blades: 3, propY: 0.03, topRpm: 26000, lift: 4.5, motorLag: 0.035, reaction: 0.017, pitchSpeed: 42,
    drag: 0.25, drag2: 0.012, minutes: 5, sag: 0.12,
    feet: [[-0.078, -0.022, -0.078], [0.078, -0.022, -0.078], [-0.078, -0.022, 0.078], [0.078, -0.022, 0.078]],
    hull: [[0, 0.05, 0], [0, 0.02, -0.09], [0, 0.02, 0.09]],
    reach: 0.17, ringed: false, hard: 3,
    field: { high: 2, near: 0.7, side: 2, stand: 4, pad: 0.6, spot: 0.4, climb: 2, range: 90 },
  },
  micro: {
    name: 'Micro helicopter', short: 'Micro heli', kind: 'heli', place: 'Indoors',
    words: '24 cm rotor, 62 g',
    mass: 0.062, inertia: [1.5e-4, 1.6e-4, 4.5e-5],
    radius: 0.12, chord: 0.0165, blades: 2, hub: 0.062, rpm: 4100, flywheel: 1.9e-5, slope: 5, cd0: 0.028,
    hinge: 0.055, lag: 0.03, pitchLow: -4, pitchTop: 12, tailArm: 0.145, tailMost: 0.24, tailRadius: 0.02,
    power: 4, spool: 2.2, drag: 0.09, dragSide: 0.006, dragNose: 0.0018, fin: 0.0008, minutes: 4.5, sag: 0.08,
    feet: [[-0.026, -0.036, -0.036], [0.026, -0.036, -0.036], [-0.026, -0.036, 0.036], [0.026, -0.036, 0.036]],
    hull: [[0, -0.005, -0.075], [0, -0.012, 0.15], [0, 0.066, 0]],
    reach: 0.13, ringed: false, hard: 1.8,
    field: { high: 1, near: 0.35, side: 0.7, stand: 1.6, pad: 0.22, spot: 0.16, climb: 0.9, range: 30 },
  },
  heli: {
    name: '450 helicopter', short: '450 heli', kind: 'heli', place: 'Outdoors',
    words: '71 cm rotor, 800 g',
    mass: 0.8, inertia: [0.017, 0.018, 0.0058],
    radius: 0.355, chord: 0.032, blades: 2, hub: 0.115, rpm: 2600, flywheel: 0.0034, slope: 5.2, cd0: 0.02,
    hinge: 4.2, lag: 0.032, pitchLow: -4, pitchTop: 11.5, tailArm: 0.42, tailMost: 3.4, tailRadius: 0.075,
    power: 4.2, spool: 4, drag: 0.07, dragSide: 0.018, dragNose: 0.006, fin: 0.003, minutes: 5.5, sag: 0.08,
    feet: [[-0.075, -0.115, -0.1], [0.075, -0.115, -0.1], [-0.075, -0.115, 0.1], [0.075, -0.115, 0.1]],
    hull: [[0, -0.02, -0.21], [0, -0.055, 0.46], [0, 0.125, 0]],
    reach: 0.38, ringed: false, hard: 2.2,
    field: { high: 2, top: 6, near: 0.8, side: 2.2, stand: 5, pad: 0.75, spot: 0.5, climb: 1.8, range: 90 },
  },
};
export const CRAFT_ORDER = ['whoop', 'quad', 'micro', 'heli'];

/** How far above the ground each stands on its feet. */
export const standsAt = (craft) => -CRAFT[craft].feet[0][1];

/** How much the electronics help, from the most to none. */
export const HELPS = {
  full: { name: 'Levels itself, holds its height', short: 'Most help', stars: 1, words: 'Let go of the right stick and it levels itself. It keeps its height with the left stick in the middle. It still drifts.' },
  level: { name: 'Levels itself', short: 'Some help', stars: 2, words: 'It levels itself when you let go. Its height is yours to hold.' },
  rate: { name: 'No levelling', short: 'No help', stars: 3, words: 'The sticks say how fast it turns. It stays tilted until you tilt it back.' },
};
export const HELP_ORDER = ['full', 'level', 'rate'];

/**
 * How sharply it answers: the most tilt (degrees), turn rates (degrees a
 * second), how fast it climbs with its height held (a share of what it does
 * at most), and how soft the sticks' middles are. A thumb on glass has nothing
 * to rest against and little way to go: it begins gentle.
 */
export const FEELS = {
  gentle: { name: 'Gentle', tilt: 8, rate: 90, yaw: 55, climb: 0.5, expo: 0.55, words: 'Slow and easy, for a room and for a first flight.' },
  soft: { name: 'Soft', tilt: 16, rate: 160, yaw: 100, climb: 0.75, expo: 0.55, words: 'Twice as quick as gentle.' },
  normal: { name: 'Normal', tilt: 26, rate: 280, yaw: 170, climb: 1, expo: 0.4, words: 'As most models are set up. It wants space.' },
  quick: { name: 'Quick', tilt: 40, rate: 520, yaw: 300, climb: 1, expo: 0.3, words: 'For a field, and for flips with no help.' },
};
/** How soft the climbing stick's middle is while its height is held. */
const CLIMB_EXPO = 0.4;

/** The transmitter's modes: what each stick does, up-down then left-right. */
export const MODES = {
  1: { left: ['pitch', 'yaw'], right: ['throttle', 'roll'] },
  2: { left: ['throttle', 'yaw'], right: ['pitch', 'roll'] },
  3: { left: ['pitch', 'roll'], right: ['throttle', 'yaw'] },
  4: { left: ['throttle', 'roll'], right: ['pitch', 'yaw'] },
};

/** Two sticks as the thumbs have them (-1 to 1, right and up positive) as what they ask for in a mode. */
export function sticksIn(mode, left, right) {
  const { left: l, right: r } = MODES[mode] || MODES[2];
  const out = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
  out[l[0]] = left[1];
  out[l[1]] = left[0];
  out[r[0]] = right[1];
  out[r[1]] = right[0];
  return out;
}

export const WINDS = {
  calm: { name: 'Calm', speed: 0, gust: 0 },
  light: { name: 'Light air', speed: 0.8, gust: 0.4 },
  breeze: { name: 'Breeze', speed: 2.6, gust: 1.2 },
  gusty: { name: 'Gusty', speed: 4.6, gust: 3 },
};

const curve = (v, expo) => v * (1 - expo) + v * v * v * expo;
/** The stick that a curve turns into `out`. */
function uncurve(out, expo) {
  let lo = -1;
  let hi = 1;
  const want = clamp(out, -1, 1);
  for (let i = 0; i < 18; i += 1) {
    const mid = (lo + hi) / 2;
    if (curve(mid, expo) < want) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------- the wind

/** Wind over the field: a steady part, wandering, and gusts that come and go. Slower near the ground. */
export class Wind {
  constructor(seed = 1, kind = 'calm') {
    this.random = seeded(seed * 7919 + 13);
    this.way = this.random() * Math.PI * 2;
    this.wander = [0, 0, 0];
    this.gust = 0;
    this.gustWant = 0;
    this.next = 4;
    this.set(kind);
  }

  set(kind) {
    this.kind = WINDS[kind] ? kind : 'calm';
  }

  normal() {
    return Math.sqrt(-2 * Math.log(1 - this.random() * 0.99999)) * Math.cos(2 * Math.PI * this.random());
  }

  step(dt) {
    const { speed, gust } = WINDS[this.kind];
    if (!speed) {
      this.gust = 0;
      this.wander = [0, 0, 0];
      return;
    }
    this.next -= dt;
    if (this.next <= 0) {
      this.gustWant = this.gustWant > 0 ? 0 : gust * (0.5 + 0.5 * this.random());
      this.next = this.gustWant > 0 ? 0.8 + this.random() * 1.6 : 3 + this.random() * 7;
    }
    this.gust += (this.gustWant - this.gust) * (1 - Math.exp(-dt / 0.35));
    const back = Math.exp(-dt / 1.1);
    const kick = speed * 0.22 * Math.sqrt(1 - back * back);
    this.wander = this.wander.map((v, i) => v * back + kick * (i === 1 ? 0.35 : 1) * this.normal());
    this.way += this.normal() * 0.05 * Math.sqrt(dt);
  }

  /** The air's own speed at a height. */
  at(height) {
    // As over short grass: about two thirds at a metre of what it is at ten.
    const share = clamp(Math.log(Math.max(height, 0.02) / 0.01) / Math.log(1000), 0.1, 1.15);
    const v = (WINDS[this.kind].speed + this.gust) * share;
    return [Math.sin(this.way) * v + this.wander[0] * share, this.wander[1] * share, Math.cos(this.way) * v + this.wander[2] * share];
  }
}

// ---------------------------------------------------------------- a rotor's air

/**
 * The air a rotor draws through itself, in m/s, from its hover's `vh`, the
 * climb along its axis and the speed across it. In descent, Leishman's fit
 * of what is measured: momentum theory has no answer there.
 */
export function inflow(vh, climb, across) {
  if (vh < 1e-6) return 0;
  const x = climb / vh;
  const h = across / vh;
  let axial;
  if (x >= 0) axial = -x / 2 + Math.sqrt((x * x) / 4 + 1);
  else if (x > -2) axial = 1 + x * (-1.125 + x * (-1.372 + x * (-1.718 - x * 0.655)));
  else axial = -x / 2 - Math.sqrt((x * x) / 4 - 1);
  // Across the wind the rotor meets fresh air, and needs to move less of it.
  const share = Math.sqrt(-(h * h) / 2 + Math.sqrt((h ** 4) / 4 + 1));
  return vh * share * lerp(axial, 1, smooth(h / 1.6));
}

/** How much more a rotor lifts near the ground: Cheeseman and Bennett, up to 1.4 times. */
export function cushion(radius, height) {
  const k = radius / (4 * Math.max(height, radius * 0.45));
  return Math.min(1.4, 1 / (1 - k * k));
}

/** How deep in its own wash a rotor is, 0 to 1: coming straight down at about the speed it blows. */
export function washed(vh, climb, across) {
  const x = -climb / vh;
  return smooth((x - 0.45) / 0.4) * smooth((1.75 - x) / 0.35) * smooth((0.9 - across / vh) / 0.5);
}

/** A helicopter rotor's thrust (N) and the torque the air takes (N m) at a pitch, turning speed and inflow. */
export function rotor(spec, pitch, omega, through, across) {
  const { radius: R, chord, blades, slope, cd0 } = spec;
  const tip = Math.max(1, omega * R);
  const area = Math.PI * R * R;
  const solidity = (blades * chord) / (Math.PI * R);
  const mu = across / tip;
  const lambda = through / tip;
  // Blades stall past about 13 degrees where they work.
  const most = 0.13 * solidity * 1.1;
  const ct = clamp(((solidity * slope) / 2) * ((pitch / 3) * (1 + 1.5 * mu * mu) - lambda / 2), -most, most);
  const thrust = RHO * area * tip * tip * ct;
  const cp = ct * lambda * 1.12 + ((solidity * cd0) / 8) * (1 + 4.65 * mu * mu) * (1 + 60 * (ct / solidity) ** 2 * 0.12);
  return { thrust, torque: RHO * area * tip * tip * R * cp };
}

/** The pitch (radians) at which a helicopter hovers in still air away from the ground, and what it takes. */
export function hoverOf(spec) {
  const omega = (spec.rpm * 2 * Math.PI) / 60;
  const weight = spec.mass * G;
  const vh = Math.sqrt(weight / (2 * RHO * Math.PI * spec.radius ** 2));
  let lo = 0;
  let hi = 0.35;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (rotor(spec, mid, omega, vh, 0).thrust < weight) lo = mid;
    else hi = mid;
  }
  const { torque } = rotor(spec, lo, omega, vh, 0);
  return { pitch: lo, omega, vh, torque, power: torque * omega };
}

// ---------------------------------------------------------------- the field

/**
 * What stands on the field besides the ground: walls as `{ from: [x, z],
 * to: [x, z], top }`, furniture and table tops as `{ x, z, turn, half: [hx,
 * hz], base, top }`, a ceiling as its height, all in the field's axes.
 */
export class Field {
  constructor() {
    this.walls = [];
    this.boxes = [];
    this.ceiling = Infinity;
  }

  set({ walls = [], boxes = [], ceiling = Infinity } = {}) {
    this.walls = walls;
    this.boxes = boxes;
    this.ceiling = ceiling;
  }

  /** The highest thing to stand on under a point. */
  groundAt(x, y, z) {
    let ground = 0;
    for (const box of this.boxes) {
      if (box.top <= ground || y < box.top - 0.06) continue;
      const [a, b] = inBox(box, x, z);
      if (Math.abs(a) <= box.half[0] && Math.abs(b) <= box.half[1]) ground = box.top;
    }
    return ground;
  }

  /** The nearest wall or side of furniture that a ball meets: which way it pushes, and how far. */
  meets([x, y, z], reach) {
    let found = null;
    const offer = (nx, nz, depth, what) => {
      if (depth > 0 && (!found || depth > found.depth)) found = { nx, nz, depth, what };
    };
    for (const wall of this.walls) {
      if (y - reach > (wall.top ?? 2.6)) continue;
      const ex = wall.to[0] - wall.from[0];
      const ez = wall.to[1] - wall.from[1];
      const long = Math.hypot(ex, ez);
      if (long < 1e-6) continue;
      const t = clamp(((x - wall.from[0]) * ex + (z - wall.from[1]) * ez) / (long * long), 0, 1);
      const dx = x - wall.from[0] - ex * t;
      const dz = z - wall.from[1] - ez * t;
      const away = Math.hypot(dx, dz);
      if (away < reach && away > 1e-6) offer(dx / away, dz / away, reach - away, 'wall');
    }
    for (const box of this.boxes) {
      // (Just under its top is coming down on it, not into its side.)
      if (y > box.top - 0.05 || y + reach * 0.4 < box.base) continue;
      const [a, b] = inBox(box, x, z);
      const pa = box.half[0] + reach - Math.abs(a);
      const pb = box.half[1] + reach - Math.abs(b);
      if (pa <= 0 || pb <= 0) continue;
      const [na, nb, depth] = pa < pb ? [Math.sign(a) || 1, 0, pa] : [0, Math.sign(b) || 1, pb];
      const c = Math.cos(box.turn);
      const s = Math.sin(box.turn);
      offer(c * na + s * nb, -s * na + c * nb, depth, 'furniture');
    }
    return found;
  }
}

function inBox(box, x, z) {
  const c = Math.cos(box.turn);
  const s = Math.sin(box.turn);
  const dx = x - box.x;
  const dz = z - box.z;
  return [c * dx - s * dz, s * dx + c * dz];
}

// ---------------------------------------------------------------- flying

/**
 * One aircraft on the field. `sticks` is what is asked of it now (-1 to 1:
 * `throttle` up, `yaw` right, `pitch` forward, `roll` right); `step(dt)`
 * flies it; `take()` gives what happened since the last look: spool, on,
 * off, up, down { speed, firm }, crash { what, speed }, bump { what },
 * righted, cut, low, empty, away.
 */
export class Craft {
  constructor(id = 'whoop', { seed = 1, help = 'full', feel = 'normal', wind = 'calm', damage = true, battery = true } = {}) {
    this.field = new Field();
    this.random = seeded(seed);
    this.wind = new Wind(seed, wind);
    this.help = help;
    this.feel = feel;
    this.damage = damage;
    this.batteryOn = battery;
    this.events = [];
    this.over = 0;
    this.choose(id);
  }

  choose(id) {
    this.id = CRAFT[id] ? id : 'whoop';
    this.spec = CRAFT[this.id];
    this.hover = this.spec.kind === 'heli' ? hoverOf(this.spec) : null;
    this.reset();
  }

  /** Back on its feet at a place, whole, its motors off and its battery full. */
  reset({ at = [0, 0], heading = 0, charge = 1 } = {}) {
    const { spec } = this;
    this.position = [at[0], standsAt(this.id), at[1]];
    this.velocity = [0, 0, 0];
    this.rotation = [0, Math.sin(heading / 2), 0, Math.cos(heading / 2)];
    this.rates = [0, 0, 0];
    this.sticks = { throttle: -1, yaw: 0, pitch: 0, roll: 0 };
    this.phase = 'off';
    this.phaseFor = 0;
    this.charge = charge;
    this.drawn = 0;
    this.motorCut = false;
    this.motors = [0, 0, 0, 0];
    this.whole = spec.kind === 'quad' ? [1, 1, 1, 1] : [1, 1];
    this.jitter = [0, 0, 0, 0];
    const askew = this.random() * Math.PI * 2;
    this.bias = [Math.cos(askew) * 0.006, Math.sin(askew) * 0.006];
    this.omega = 0;
    this.tilt = [0, 0];
    this.through = 0;
    this.tail = 0;
    this.pitch = 0;
    this.motorTorque = 0;
    this.integral = [0, 0, 0];
    this.climbIntegral = 0;
    this.holdAt = null;
    this.governor = 0;
    this.grounded = true;
    this.airFor = 0;
    this.groundFor = 0;
    this.pressed = 0;
    this.lift = 0;
    this.told = {};
    this.time = 0;
    this.flown = 0;
    this.overFor = 0;
  }

  say(type, more = {}) {
    this.events.push({ type, ...more });
  }

  take() {
    return this.events.splice(0);
  }

  /** Motors on: a helicopter's rotor takes seconds to come up to speed. */
  start() {
    if (this.phase !== 'off' || this.charge <= 0) return false;
    if (this.batteryOn && this.told.empty) return false;
    this.motorCut = false;
    this.phase = this.spec.kind === 'heli' ? 'spool' : 'on';
    this.phaseFor = 0;
    this.integral = [0, 0, 0];
    this.say(this.phase === 'on' ? 'on' : 'spool');
    return true;
  }

  stop() {
    if (this.phase !== 'on' && this.phase !== 'spool') return;
    this.phase = 'off';
    this.phaseFor = 0;
    this.say('off');
  }

  /** The motor cut in the air: a helicopter's rotor turns freely on. */
  cut() {
    if (this.phase !== 'on' || this.motorCut) return false;
    this.motorCut = true;
    this.say('cut');
    return true;
  }

  get up() {
    return turn(this.rotation, [0, 1, 0]);
  }

  get heading() {
    return headingOf(this.rotation);
  }

  get rotorShare() {
    return this.spec.kind === 'heli' ? this.omega / this.hover.omega : (this.motors[0] + this.motors[1] + this.motors[2] + this.motors[3]) / 4;
  }

  step(dt) {
    this.over += Math.min(dt, LONGEST_FRAME_S);
    while (this.over >= STEP_S) {
      this.over -= STEP_S;
      this.tick(STEP_S);
    }
  }

  tick(dt) {
    const { spec } = this;
    this.time += dt;
    this.phaseFor += dt;
    this.wind.step(dt);
    const air = this.wind.at(this.position[1]);
    const past = turnBack(this.rotation, [this.velocity[0] - air[0], this.velocity[1] - air[1], this.velocity[2] - air[2]]);
    const force = [0, 0, 0];   // in its own axes
    const torque = [0, 0, 0];
    this.drain(dt);
    const feel = FEELS[this.feel] || FEELS.normal;
    const asked = {
      throttle: clamp(this.sticks.throttle, -1, 1),
      yaw: curve(clamp(this.sticks.yaw, -1, 1), feel.expo),
      pitch: curve(clamp(this.sticks.pitch, -1, 1), feel.expo),
      roll: curve(clamp(this.sticks.roll, -1, 1), feel.expo),
    };
    const want = this.wantedRates(asked, feel, dt);
    const below = this.position[1] - this.field.groundAt(this.position[0], this.position[1], this.position[2]);
    if (spec.kind === 'quad') this.flyQuad(dt, asked, want, past, below, force, torque);
    else this.flyHeli(dt, asked, want, past, below, force, torque);

    const push = turn(this.rotation, force);
    push[1] -= spec.mass * G;
    this.touch(dt, push, torque);
    this.move(dt, push, torque);
    this.follow(dt, below);
  }

  // ---- the electronics

  /** How fast it should be turning now, in its own axes, for the sticks and the help it has. */
  wantedRates(asked, feel, dt) {
    const yaw = -asked.yaw * feel.yaw * DEG;
    if (this.help === 'rate') return [-asked.pitch * feel.rate * DEG, yaw, -asked.roll * feel.rate * DEG];
    // Levelling: the way its top should point, leaning forward and right as asked, whatever way its nose points.
    const heading = this.heading;
    const lean = [asked.roll * feel.tilt * DEG, asked.pitch * feel.tilt * DEG];
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    // Trimmed: a helicopter's lean against its tail's push is set for it, most of it; the rest, and a level that is never quite level, is what makes it drift.
    const trim = this.help === 'full' ? 0.92 : 0.7;
    const right = Math.sin(lean[0]) + (this.hover ? (this.hover.torque / this.spec.tailArm / (this.spec.mass * G)) * trim : 0) + this.bias[0];
    const ahead = Math.sin(lean[1]) + this.bias[1];
    const top = [c * right - s * ahead, Math.sqrt(Math.max(0.05, 1 - right * right - ahead * ahead)), -s * right - c * ahead];
    const inOwn = turnBack(this.rotation, top);
    // The turn from its own top (0, 1, 0) to that.
    const angle = Math.acos(clamp(inOwn[1], -1, 1));
    const across = Math.hypot(inOwn[0], inOwn[2]) || 1e-9;
    const gain = this.spec.kind === 'quad' ? 7 : 5.5;
    const most = 260 * DEG;
    const rate = Math.min(most, angle * gain) / across;
    void dt;
    return [inOwn[2] * rate, yaw, -inOwn[0] * rate];
  }

  /** The climb asked for and held: how hard to push up, m/s² beyond gravity. */
  heldClimb(asked, dt, climbing) {
    const { climb } = this.spec.field;
    const middle = 0.08;
    const stick = Math.abs(asked.throttle) < middle ? 0 : (asked.throttle - Math.sign(asked.throttle) * middle) / (1 - middle);
    const height = this.position[1];
    const rate = curve(stick, CLIMB_EXPO) * climb * (FEELS[this.feel] || FEELS.normal).climb * (stick < 0 ? 0.7 : 1);
    if (this.holdAt === null || !climbing) {
      this.holdAt = height;
      this.climbIntegral = 0;
    }
    this.holdAt = clamp(this.holdAt + rate * dt, height - 0.25, height + 0.25);
    const off = this.holdAt - height;
    this.climbIntegral = clamp(this.climbIntegral + off * dt * 5, -4, 4);
    return clamp(off * 9 + (rate - this.velocity[1]) * 5 + this.climbIntegral, -5, 7);
  }

  drain(dt) {
    const power = Math.max(0, this.drawn);
    // Volts: a full battery's, falling as it empties and quickest at its end, and sagging under load.
    const left = this.charge;
    this.volts = (0.86 + 0.14 * left ** 0.8 - 0.22 * Math.exp(-left * 26)) - this.spec.sag * 0.5 * Math.min(4, power) * 0.5 + this.spec.sag * 0.25;
    if (!this.batteryOn) this.volts = 1;
    if (this.phase === 'off' || this.phase === 'crashed') return;
    if (this.batteryOn) this.charge = Math.max(0, left - ((power + 0.03) * dt) / (this.spec.minutes * 60));
    if (this.charge < 0.2 && !this.told.low) {
      this.told.low = true;
      this.say('low');
    }
    if (this.charge <= 0 && !this.told.empty) {
      this.told.empty = true;
      this.say('empty');
      this.motorCut = true;
    }
  }

  // ---- a quadcopter

  flyQuad(dt, asked, want, past, below, force, torque) {
    const { spec } = this;
    const { inertia } = spec;
    const weight = spec.mass * G;
    const each = (spec.lift * weight) / 4;
    const on = this.phase === 'on' && !this.motorCut;
    const commands = [0, 0, 0, 0];
    if (on) {
      const idle = 0.05;
      const resting = this.grounded && asked.throttle < (this.help === 'full' ? 0.14 : -0.86);
      let total;
      if (resting) {
        total = idle;
        this.integral = [0, 0, 0];
        this.holdAt = null;
      } else if (this.help === 'full') {
        const push = this.heldClimb(asked, dt, true);
        total = clamp((1 + push / G) / Math.max(0.55, this.up[1]), idle, spec.lift);
      } else {
        // The stick's middle hovers a full battery; the ends idle and give all there is.
        const u = asked.throttle;
        total = u < 0 ? lerp(idle, 1, (1 + u) ** 1.15) : 1 + (spec.lift - 1) * (0.32 * u + 0.68 * u * u * u);
      }
      const turnBy = [0, 0, 0];
      const quick = [20, 7, 20];
      for (let i = 0; i < 3; i += 1) {
        const off = want[i] - this.rates[i];
        if (!resting) this.integral[i] = clamp(this.integral[i] + off * dt * quick[i] * 2.5, -22, 22);
        turnBy[i] = resting ? 0 : inertia[i] * (off * quick[i] + this.integral[i]);
      }
      // Motors: front left, front right, back left, back right; the first and last turn one way.
      const lift = (total * weight) / 4;
      const px = turnBy[0] / (4 * spec.arm);
      const pz = turnBy[2] / (4 * spec.arm);
      const py = clamp(turnBy[1] / (4 * spec.reaction), -lift * 0.45 - 0.02 * each, lift * 0.45 + 0.02 * each);
      const parts = [px - pz + py, px + pz - py, -px - pz - py, -px + pz + py];
      // Too much asked of one motor: the whole is brought down, so that it can still level itself.
      const most = Math.max(...parts);
      const base = Math.max(Math.min(lift, each - most), resting ? 0 : Math.min(lift, each * 0.02) + Math.max(0, -Math.min(...parts)) * 0.6);
      for (let i = 0; i < 4; i += 1) commands[i] = Math.sqrt(clamp((base + parts[i]) / each, resting ? 0.012 : 0.004, 1));
    }
    const vh = Math.sqrt(weight / 4 / (2 * RHO * Math.PI * spec.prop ** 2));
    const across = Math.hypot(past[0], past[2]);
    const wash = on ? washed(vh, past[1], across) : 0;
    const near = cushion(spec.prop * 2, below + spec.propY);
    let drawn = 0;
    const hoverPower = 4 * (weight / 4) ** 1.5;
    this.lift = 0;
    for (let i = 0; i < 4; i += 1) {
      const lag = commands[i] < this.motors[i] ? spec.motorLag * 1.5 : spec.motorLag;
      this.motors[i] += (commands[i] * Math.min(1, on ? this.volts : 1) - this.motors[i]) * (1 - Math.exp(-dt / lag));
      const n = this.motors[i];
      this.jitter[i] += (this.random() * 2 - 1 - this.jitter[i]) * Math.min(1, dt * 24);
      const flow = n > 0.02 ? clamp(1 - past[1] / (n * spec.pitchSpeed), 0.35, 1.3) : 0;
      const thrust = each * n * n * flow * near * this.whole[i] * (1 - wash * 0.3 + wash * this.jitter[i] * 1.1);
      const x = (i % 2 ? 1 : -1) * spec.arm;
      const z = (i < 2 ? -1 : 1) * spec.arm;
      force[1] += thrust;
      this.lift += thrust;
      torque[0] += -z * thrust;
      torque[2] += x * thrust;
      torque[1] += (i === 0 || i === 3 ? 1 : -1) * thrust * spec.reaction;
      drawn += Math.abs(thrust / near) ** 1.5;
    }
    this.drawn = drawn / hoverPower;
    // The propellers drag across the air as well as the frame.
    const spin = clamp(this.rotorShare * 2, 0, 1.6);
    for (const i of [0, 2]) force[i] -= spec.mass * (spec.drag * spin * past[i] + spec.drag2 * Math.abs(past[i]) * past[i]);
    force[1] -= spec.mass * spec.drag2 * 2 * Math.abs(past[1]) * past[1];
    for (let i = 0; i < 3; i += 1) torque[i] -= inertia[i] * (i === 1 ? 0.6 : 1.4) * this.rates[i];
  }

  // ---- a helicopter

  flyHeli(dt, asked, want, past, below, force, torque) {
    const { spec, hover } = this;
    const { inertia } = spec;
    const powered = (this.phase === 'on' || this.phase === 'spool') && !this.motorCut;
    const target = this.phase === 'spool' ? hover.omega * smooth(Math.min(1, this.phaseFor / spec.spool)) : hover.omega;
    const speed = this.omega / hover.omega;
    if (this.phase === 'spool' && this.phaseFor > spec.spool && speed > 0.93) {
      this.phase = 'on';
      this.phaseFor = 0;
      this.say('on');
    }
    const flying = this.phase === 'on';
    const across = Math.hypot(past[0], past[2]);

    // The blades' pitch: the stick's middle hovers; its foot pushes down a little, to hold it on the ground and for coming down without a motor.
    let pitch = spec.pitchLow * DEG * 0.4;
    const resting = this.grounded && asked.throttle < (this.help === 'full' ? 0.14 : -0.75);
    if (flying) {
      const direct = () => {
        const u = asked.throttle;
        const low = spec.pitchLow * DEG;
        const top = spec.pitchTop * DEG;
        return u < 0 ? lerp(hover.pitch, low, -u) : lerp(hover.pitch, top, u);
      };
      if (this.help === 'full' && !this.motorCut) {
        if (resting) {
          this.holdAt = null;
        } else {
          const push = this.heldClimb(asked, dt, true);
          pitch = hover.pitch + (push / G) * hover.pitch * 0.85 + (1 / Math.max(0.6, this.up[1]) - 1) * hover.pitch;
        }
      } else if (this.help === 'full') {
        // With the motor cut there is no height to hold: the stick is the blades' pitch, its middle a fast way down that keeps the rotor turning.
        const u = asked.throttle;
        pitch = u < 0 ? lerp(-1 * DEG, spec.pitchLow * DEG, -u) : lerp(-1 * DEG, spec.pitchTop * DEG, u);
      } else pitch = direct();
    }
    pitch = clamp(pitch, spec.pitchLow * DEG, spec.pitchTop * DEG);
    this.pitch += (pitch - this.pitch) * (1 - Math.exp(-dt / 0.03));

    // The air through the disc takes a tenth of a second to settle: a rotor pulled up hard bites into air not yet moving, which is what a landing without a motor lives on. Near the ground its own wash cannot close round it.
    const whole = this.whole[0];
    const area = Math.PI * spec.radius ** 2;
    const vh = Math.sqrt(Math.max(0.02 * spec.mass * G, Math.abs(this.lift)) / (2 * RHO * area));
    const near = cushion(spec.radius, below + spec.hub);
    const free = smooth((below + spec.hub - spec.radius * 0.6) / (spec.radius * 2.4));
    const vi = inflow(vh, past[1] < 0 ? past[1] * free : past[1], across) * Math.sign(this.lift || 1) / near;
    this.through += (vi - this.through) * (1 - Math.exp(-dt / 0.1));
    const made = rotor(spec, this.pitch, this.omega, this.through + past[1], across);
    const wash = flying ? washed(hover.vh, past[1], across) : 0;
    this.jitter[0] += (this.random() * 2 - 1 - this.jitter[0]) * Math.min(1, dt * 14);
    this.jitter[1] += (this.random() * 2 - 1 - this.jitter[1]) * Math.min(1, dt * 14);
    this.jitter[2] += (this.random() * 2 - 1 - this.jitter[2]) * Math.min(1, dt * 14);
    const thrust = made.thrust * whole * (1 - wash * (0.05 - 0.3 * this.jitter[0]));
    this.lift = thrust;

    // The rotor as a flywheel: what the motor gives, less what the air and the tail take.
    const taken = made.torque * (whole > 0.5 ? 1 : 3) + hover.torque * 0.06 * speed * speed + Math.abs(this.tail) * 0.02 * spec.tailArm;
    let given = 0;
    if (powered) {
      const off = target - this.omega;
      this.governor = clamp(this.governor + (off / hover.omega) * dt * 14, 0, spec.power);
      const top = spec.power * Math.min(1, this.volts) ** 2;
      given = hover.torque * clamp(this.governor + (off / hover.omega) * 14, 0, top);
      // A tired battery cannot hold the speed.
      if (this.omega > hover.omega * (0.35 + 0.72 * this.volts)) given = Math.min(given, taken * 0.9);
      this.drawn = (given * this.omega) / hover.power;
    } else {
      this.governor = 0;
      this.drawn = 0;
    }
    // On the ground with the motors off, a brake.
    const brake = this.phase === 'off' || this.phase === 'crashed' ? hover.torque * 0.5 * Math.min(1, this.omega / 5) : 0;
    this.omega = clamp(this.omega + ((given - taken - brake) / spec.flywheel) * dt, 0, hover.omega * 1.35);
    this.motorTorque = given;

    // The disc leans as the electronics ask, a moment late, and is blown back by the air it flies into.
    const live = whole * speed * speed;
    const quick = [13, 13];
    const ask = [0, 0];
    for (const [k, axis] of [[0, 0], [1, 2]]) {
      const off = want[axis] - this.rates[axis];
      if (flying && !this.grounded) this.integral[axis] = clamp(this.integral[axis] + off * dt * 26, -16, 16);
      else this.integral[axis] *= Math.exp(-dt / 0.2);
      ask[k] = flying ? clamp((inertia[axis] / spec.hinge) * (off * quick[k] + this.integral[axis]), -0.15, 0.15) : 0;
      if (resting) ask[k] *= 0.15;
    }
    const tip = Math.max(5, this.omega * spec.radius);
    const back = (2 * 0.07) / tip;
    const blown = [past[2] * -back, past[0] * back];
    for (let k = 0; k < 2; k += 1) this.tilt[k] += (ask[k] + blown[k] - this.tilt[k]) * (1 - Math.exp(-dt / spec.lag));
    const washOut = 0.05 * wash;
    const lean = [this.tilt[0] + washOut * this.jitter[1], this.tilt[1] + washOut * this.jitter[2]];
    torque[0] += spec.hinge * lean[0] * live;
    torque[2] += spec.hinge * lean[1] * live;
    // Leaning about x brings the lift back (+z); about z, to the left (-x).
    force[0] += -thrust * lean[1];
    force[1] += thrust;
    force[2] += thrust * lean[0];

    // Seen from above the rotor turns clockwise, so the body wants to turn the other way, and the tail pushes left to hold it.
    torque[1] += given;
    const offYaw = want[1] - this.rates[1];
    if (flying && !this.grounded) this.integral[1] = clamp(this.integral[1] + offYaw * dt * 40, -30, 30);
    else this.integral[1] *= Math.exp(-dt / 0.2);
    const most = spec.tailMost * speed * speed * this.whole[1];
    const tailAsked = flying || this.phase === 'spool'
      ? clamp((-given + (this.grounded ? 0 : inertia[1] * (offYaw * 14 + this.integral[1]))) / spec.tailArm, -most, most) : 0;
    this.tail += (tailAsked - this.tail) * (1 - Math.exp(-dt / 0.028));
    this.tail = clamp(this.tail, -most, most);
    force[0] += this.tail;
    torque[1] += this.tail * spec.tailArm;
    // The tail stands a little below the hub.
    torque[2] += this.tail * spec.hub * 0.1;

    // Drag, and the fin that turns its nose into the air it flies through.
    const q = 0.5 * RHO;
    const side = past[0] - this.rates[1] * -spec.tailArm;
    force[0] -= q * spec.dragSide * Math.abs(past[0]) * past[0] + spec.mass * spec.drag * speed * past[0];
    force[1] -= q * spec.dragSide * 0.8 * Math.abs(past[1]) * past[1];
    force[2] -= q * spec.dragNose * Math.abs(past[2]) * past[2] + spec.mass * spec.drag * speed * past[2];
    torque[1] -= q * spec.fin * Math.abs(side) * side * spec.tailArm;
    for (let i = 0; i < 3; i += 1) torque[i] -= inertia[i] * (0.4 + 2.2 * live * (i === 1 ? 0.2 : 1)) * this.rates[i];
  }

  // ---- the ground and the room

  touch(dt, push, torque) {
    const { spec } = this;
    let pressed = 0;
    let hardest = 0;
    let hullDown = 0;
    const each = spec.mass / 4;
    const stiff = each * (2 * Math.PI * 9) ** 2;
    const damp = each * 2 * (2 * Math.PI * 9) * 0.75;
    const points = spec.feet.length;
    for (let i = 0; i < points + spec.hull.length; i += 1) {
      const own = i < points ? spec.feet[i] : spec.hull[i - points];
      const arm = turn(this.rotation, own);
      const x = this.position[0] + arm[0];
      const y = this.position[1] + arm[1];
      const z = this.position[2] + arm[2];
      if (y > 0.9 && !this.field.boxes.length) continue;
      const deep = this.field.groundAt(x, y, z) - y;
      if (deep <= 0) continue;
      const spin = turn(this.rotation, [
        this.rates[1] * own[2] - this.rates[2] * own[1],
        this.rates[2] * own[0] - this.rates[0] * own[2],
        this.rates[0] * own[1] - this.rates[1] * own[0],
      ]);
      const v = [this.velocity[0] + spin[0], this.velocity[1] + spin[1], this.velocity[2] + spin[2]];
      const up = Math.max(0, stiff * deep - damp * v[1]);
      if (up <= 0) continue;
      pressed += up;
      hardest = Math.max(hardest, -v[1]);
      if (i >= points) hullDown += 1;
      // Skids slide a little; a hull drags.
      const slide = Math.hypot(v[0], v[2]);
      const grip = slide > 1e-5 ? Math.min((i < points ? 0.55 : 0.7) * up, each * 60 * slide) / slide : 0;
      const at = [-v[0] * grip, up, -v[2] * grip];
      push[0] += at[0];
      push[1] += at[1];
      push[2] += at[2];
      const own2 = turnBack(this.rotation, at);
      torque[0] += own[1] * own2[2] - own[2] * own2[1];
      torque[1] += own[2] * own2[0] - own[0] * own2[2];
      torque[2] += own[0] * own2[1] - own[1] * own2[0];
    }
    this.pressed = pressed;
    const live = this.phase === 'on' || this.phase === 'spool';
    if (pressed > 0 && this.airFor > 0.25) {
      if (hardest > spec.hard) this.crash('ground', hardest);
      else if (live) this.say('down', { speed: hardest, firm: hardest > Math.min(0.9, spec.hard * 0.4) });
      this.airFor = 0;
    }
    if (live && hullDown && this.up[1] < 0.5) {
      this.overFor += dt;
      if (this.overFor > 0.12) this.crash('over', hardest);
    } else this.overFor = 0;

    // Blades on the ground.
    if (live && this.rotorShare > 0.2) {
      if (spec.kind === 'heli') {
        const height = this.position[1] + this.up[1] * spec.hub;
        const low = height - spec.radius * Math.sqrt(Math.max(0, 1 - this.up[1] ** 2));
        if (low < this.field.groundAt(this.position[0], this.position[1] + 0.2, this.position[2])) this.crash('blades', Math.hypot(...this.velocity));
      } else if (!spec.ringed) {
        for (let i = 0; i < 4; i += 1) {
          const at = turn(this.rotation, [(i % 2 ? 1 : -1) * spec.arm, spec.propY, (i < 2 ? -1 : 1) * spec.arm]);
          const low = this.position[1] + at[1] - spec.prop * Math.sqrt(Math.max(0, 1 - this.up[1] ** 2));
          if (this.whole[i] > 0.5 && low < this.field.groundAt(this.position[0] + at[0], this.position[1] + at[1], this.position[2] + at[2])) {
            this.crash('blades', Math.hypot(...this.velocity), i);
            break;
          }
        }
      }
    }

    // The ceiling, walls and furniture.
    this.overhead();
    const met = this.field.walls.length || this.field.boxes.length ? this.field.meets(this.position, spec.reach) : null;
    if (met) {
      const into = this.velocity[0] * met.nx + this.velocity[2] * met.nz;
      this.position[0] += met.nx * met.depth;
      this.position[2] += met.nz * met.depth;
      if (into < 0) {
        const back = spec.ringed ? 1.45 : 1.25;
        this.velocity[0] -= met.nx * into * back;
        this.velocity[2] -= met.nz * into * back;
      }
      if (live) {
        // Rings bounce off; open blades do not.
        if (spec.ringed && -into < 2.2) {
          if (-into > 0.08) this.say('bump', { what: met.what, speed: -into });
        } else if (this.rotorShare > 0.2) this.crash(met.what, Math.max(0, -into), met.nx < 0 ? 1 : 0);
      }
    }
  }

  /** Up against the ceiling. */
  overhead() {
    const { spec } = this;
    const over = this.position[1] + Math.max(...spec.hull.map((one) => one[1])) - this.field.ceiling;
    if (over <= 0) return;
    const into = this.velocity[1];
    this.position[1] -= over;
    if (into > 0) this.velocity[1] = -into * 0.3;
    if (this.phase !== 'on' && this.phase !== 'spool') return;
    if (spec.ringed && into < 2.2) {
      if (into > 0.08) this.say('bump', { what: 'ceiling', speed: into });
    } else if (this.rotorShare > 0.2) this.crash('ceiling', Math.max(0, into));
  }

  crash(what, speed, which = null) {
    if (this.phase === 'crashed' || this.phase === 'off') return;
    this.phase = 'crashed';
    this.phaseFor = 0;
    if (this.damage) {
      if (this.spec.kind === 'heli') this.whole = [0, what === 'blades' ? 1 : 0];
      else this.whole = this.whole.map((w, i) => (which === i || this.random() < (this.spec.ringed ? 0.25 : 0.55) ? 0 : w));
      if (this.whole.every((w) => w > 0.5)) this.whole[which ?? 0] = 0;
    }
    // What the blades had in them goes into the tumble.
    const kick = this.spec.kind === 'heli' ? 5 * Math.min(1, this.rotorShare) : 3;
    for (let i = 0; i < 3; i += 1) this.rates[i] += (this.random() * 2 - 1) * kick;
    if (this.spec.kind === 'heli') this.omega *= 0.15;
    this.say('crash', { what, speed, broken: this.whole.filter((w) => w < 0.5).length });
  }

  move(dt, push, torque) {
    const { mass, inertia } = this.spec;
    const w = this.rates;
    const spin = [
      (torque[0] - (inertia[2] - inertia[1]) * w[1] * w[2]) / inertia[0],
      (torque[1] - (inertia[0] - inertia[2]) * w[2] * w[0]) / inertia[1],
      (torque[2] - (inertia[1] - inertia[0]) * w[0] * w[1]) / inertia[2],
    ];
    for (let i = 0; i < 3; i += 1) {
      w[i] = clamp(w[i] + spin[i] * dt, -40, 40);
      this.velocity[i] += (push[i] / mass) * dt;
      this.position[i] += this.velocity[i] * dt;
    }
    const still = this.phase === 'off' || this.phase === 'crashed';
    if (still && this.pressed > 0 && this.rotorShare < 0.05) {
      // Lying still, it stays put.
      const calm = Math.exp(-dt / 0.08);
      if (Math.hypot(...this.velocity) < 0.15) for (let i = 0; i < 3; i += 2) this.velocity[i] *= calm;
      if (Math.hypot(...w) < 1.2) for (let i = 0; i < 3; i += 1) w[i] *= calm;
    }
    const [x, y, z, s] = this.rotation;
    const h = dt / 2;
    const q = [
      x + h * (s * w[0] + y * w[2] - z * w[1]),
      y + h * (s * w[1] + z * w[0] - x * w[2]),
      z + h * (s * w[2] + x * w[1] - y * w[0]),
      s - h * (x * w[0] + y * w[1] + z * w[2]),
    ];
    const long = Math.hypot(...q);
    this.rotation = q.map((v) => v / long);
  }

  follow(dt, below) {
    const { spec } = this;
    const on = this.phase === 'on';
    const stands = standsAt(this.id);
    if (this.pressed > 0) {
      this.groundFor += dt;
      if (this.pressed > spec.mass * G * 0.35) this.airFor = 0;
    } else {
      this.airFor += dt;
      this.groundFor = 0;
    }
    if (this.grounded && this.airFor > 0.08 && below > stands + 0.01) {
      this.grounded = false;
      if (on) this.say('up');
    } else if (!this.grounded && this.groundFor > 0.12) this.grounded = true;
    if (on && !this.grounded) this.flown += dt;
    if ((on || this.phase === 'spool') && Math.hypot(this.position[0], this.position[2], this.position[1]) > spec.field.range && !this.told.away) {
      this.told.away = true;
      this.say('away');
    }
  }

  state() {
    const speed = Math.hypot(...this.velocity);
    return {
      id: this.id,
      kind: this.spec.kind,
      phase: this.phase,
      phaseFor: this.phaseFor,
      position: [...this.position],
      velocity: [...this.velocity],
      rotation: [...this.rotation],
      rates: [...this.rates],
      heading: this.heading,
      lean: Math.acos(clamp(this.up[1], -1, 1)) / DEG,
      height: this.position[1] - standsAt(this.id),
      speed,
      grounded: this.grounded,
      charge: this.charge,
      motorCut: this.motorCut,
      motors: [...this.motors],
      rotor: this.rotorShare,
      pitch: this.pitch / DEG,
      tilt: [...this.tilt],
      tail: this.tail,
      lift: this.lift / (this.spec.mass * G),
      drawn: this.drawn,
      whole: [...this.whole],
      flown: this.flown,
      wind: this.wind.at(this.position[1]),
      help: this.help,
      feel: this.feel,
    };
  }
}

// ---------------------------------------------------------------- the lessons

/** Which way the nose should point as the pilot sees it: away, to their left, to their right, at them. */
const FACING = { away: 0, left: Math.PI / 2, right: -Math.PI / 2, towards: Math.PI };
/** How far off that still counts. */
export const FACING_WITHIN = 35;

const lessonsFor = (kind, top) => [
  {
    id: 'up', name: 'Up and down', words: 'Take off, hold it steady over the pad, and land on the pad again.',
    steps: (f) => [{ do: 'hold', at: [0, f.high * 0.7, 0], near: f.near * 1.4, seconds: 5 }, { do: 'land', at: [0, 0], near: f.pad * 1.2 }],
  },
  {
    id: 'tail', name: 'Hover, tail to you', words: 'Hover over the pad with its nose pointing away from you: your right is its right.',
    steps: (f) => [{ do: 'hold', at: [0, f.high, 0], near: f.near, facing: 'away', seconds: 10 }],
  },
  {
    id: 'side', name: 'Hover, side to you', words: 'Turn its nose to your left and hold it there, then to your right.',
    steps: (f) => [{ do: 'hold', at: [0, f.high, 0], near: f.near * 1.1, facing: 'left', seconds: 7 }, { do: 'hold', at: [0, f.high, 0], near: f.near * 1.1, facing: 'right', seconds: 7 }],
  },
  {
    id: 'nose', name: 'Hover, nose to you', words: 'Now it faces you, and left and right are swapped. The hardest hover of all.',
    steps: (f) => [{ do: 'hold', at: [0, f.high, 0], near: f.near * 1.1, facing: 'towards', seconds: 10 }],
  },
  {
    id: 'square', name: 'Fly a square', words: 'Stop at each corner in turn, its nose away from you all the way.',
    steps: (f) => [[-1, 0.4], [-1, -1.6], [1, -1.6], [1, 0.4], [0, 0]].map(([x, z]) => ({ do: 'hold', at: [x * f.side, f.high, z * f.side], near: f.near, along: 0, seconds: 1.5 })),
  },
  {
    id: 'eight', name: 'Figure of eight', words: 'Fly through the rings in turn, its nose pointing the way it flies.',
    steps: (f) => {
      const across = f.side * 1.25;
      // Half way between crossings in eight points, begun to the right.
      return [1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
        const a = (i * Math.PI) / 4;
        const at = [across * Math.sin(a), f.high, -across * 0.62 * Math.sin(2 * a)];
        const along = [Math.cos(a), -0.62 * 2 * Math.cos(2 * a)];
        return { do: 'pass', at, near: f.near * 1.25, along: Math.atan2(-along[0], -along[1]) };
      });
    },
  },
  {
    id: 'spot', name: 'Land on the spot', words: 'Fly out to the ring, then land gently on the small mark.',
    steps: (f) => [{ do: 'hold', at: [f.side, f.high, -f.side], near: f.near, seconds: 1.5 }, { do: 'land', at: [-f.side, -f.side * 0.5], near: f.spot, gently: true }],
  },
  // (A micro helicopter's rotor is too light to land on: it stops within a second.)
  kind === 'heli' && top ? {
    id: 'cut', name: 'Land without a motor', words: 'Climb to the ring. The motor is cut there: push the left stick down at once to keep the rotor turning, then pull up just above the ground.',
    steps: (f) => [{ do: 'hold', at: [0, f.top, 0], near: f.near * 1.4, seconds: 1.5, then: 'cut' }, { do: 'land', at: [0, 0], near: f.side * 1.6 }],
  } : {
    id: 'cut', name: 'Home on an empty battery', words: 'It takes off with its battery nearly flat. Reach the ring, then get back to the pad before it gives up.',
    charge: 0.13,
    steps: (f) => [{ do: 'hold', at: [-f.side, f.high, -f.side], near: f.near, seconds: 1 }, { do: 'land', at: [0, 0], near: f.pad * 1.2 }],
  },
];

/** The lessons for an aircraft, in order. */
export const LESSONS = Object.fromEntries(CRAFT_ORDER.map((id) => [id, lessonsFor(CRAFT[id].kind, CRAFT[id].field.top)]));

/**
 * One go at a lesson. `step(dt, craft, eye)` watches the flight, `eye` the
 * pilot's place on the field; `take()` gives held { step }, next { step },
 * passed, failed { why }, cut.
 */
export class Lesson {
  constructor(craftId, id) {
    this.craft = craftId;
    this.about = LESSONS[craftId].find((lesson) => lesson.id === id) || LESSONS[craftId][0];
    this.id = this.about.id;
    this.steps = this.about.steps(CRAFT[craftId].field);
    this.index = 0;
    this.held = 0;
    this.done = null;     // 'passed' or 'failed'
    this.why = null;
    this.time = 0;
    this.landedFor = 0;
    this.lastDown = null;
    this.inside = false;
    this.events = [];
  }

  get now() {
    return this.steps[this.index] || null;
  }

  take() {
    return this.events.splice(0);
  }

  finish(done, why = null) {
    if (this.done) return;
    this.done = done;
    this.why = why;
    this.events.push({ type: done, why });
  }

  /** How far the nose is from the way it should point, in degrees; null where it does not matter. */
  offHeading(craft, eye) {
    const step = this.now;
    if (!step) return null;
    if (step.along !== undefined) return Math.abs(wrap(craft.heading - step.along)) / DEG;
    if (!step.facing) return null;
    const away = Math.atan2(-(craft.position[0] - eye[0]), -(craft.position[2] - eye[2]));
    return Math.abs(wrap(craft.heading - away - FACING[step.facing])) / DEG;
  }

  hear(events) {
    for (const event of events) {
      if (event.type === 'crash') this.finish('failed', ['wall', 'furniture', 'ceiling'].includes(event.what) ? 'room' : 'crash');
      else if (event.type === 'away') this.finish('failed', 'away');
      else if (event.type === 'down') this.lastDown = event;
      else if (event.type === 'empty' && this.now?.do !== 'land') this.finish('failed', 'empty');
    }
  }

  step(dt, craft, eye) {
    const step = this.now;
    if (this.done || !step) return;
    if (!craft.grounded || this.index > 0) this.time += dt;
    if (step.do === 'land') {
      const down = craft.grounded && craft.phase !== 'crashed';
      const off = Math.hypot(craft.position[0] - step.at[0], craft.position[2] - step.at[1]);
      this.inside = off <= step.near;
      // It has to have flown since the last step.
      if (!down) {
        this.landedFor = 0;
        this.flew = true;
        return;
      }
      if (!this.flew) return;
      this.landedFor += dt;
      if (this.landedFor < 0.7) return;
      if (!this.inside) {
        if (craft.motorCut) this.finish('failed', 'wide');
        return;
      }
      if (step.gently && this.lastDown?.firm) {
        this.finish('failed', 'hard');
        return;
      }
      this.advance();
      return;
    }
    const away = Math.hypot(craft.position[0] - step.at[0], craft.position[1] - step.at[1], craft.position[2] - step.at[2]);
    const off = this.offHeading(craft, eye);
    const turned = off === null || off <= (step.do === 'pass' ? 75 : FACING_WITHIN);
    this.inside = away <= step.near;
    this.facing = turned;
    if (step.do === 'pass') {
      if (this.inside && turned) this.advance();
      return;
    }
    if (this.inside && turned) this.held += dt;
    else this.held = Math.max(0, this.held - dt * 0.6);
    if (this.held >= step.seconds) {
      if (step.then === 'cut') {
        craft.cut();
        this.events.push({ type: 'cut' });
      }
      this.advance();
    }
  }

  advance() {
    this.held = 0;
    this.landedFor = 0;
    this.flew = false;
    this.index += 1;
    if (this.index >= this.steps.length) this.finish('passed');
    else this.events.push({ type: 'next', step: this.index });
  }

  state() {
    const step = this.now;
    return { id: this.id, name: this.about.name, index: this.index, of: this.steps.length, step: step ? { ...step } : null, held: this.held, share: step?.seconds ? this.held / step.seconds : 0, inside: this.inside, facing: this.facing ?? true, done: this.done, why: this.why, time: this.time };
  }
}

/** What to do now, in words. */
export function lessonWords(lesson, craft, off) {
  const step = lesson.now;
  if (!step) return '';
  const which = lesson.steps.length > 1 ? `${lesson.index + 1} of ${lesson.steps.length}. ` : '';
  if (step.do === 'land') {
    if (craft.motorCut && craft.spec.kind === 'heli') return craft.position[1] > craft.spec.field.high ? 'Motor cut! Left stick right down, and keep it level.' : 'Now pull up on the left stick to soften it.';
    return step.gently ? `${which}Land gently on the small mark.` : `${which}Land on the pad.`;
  }
  const turnIt = { away: 'Point its nose away from you', left: 'Point its nose to your left', right: 'Point its nose to your right', towards: 'Point its nose at you' }[step.along === 0 ? 'away' : step.facing];
  if (step.do === 'pass') return `${which}Fly through the next ring${off !== null && off > 75 ? ', nose first' : ''}.`;
  if (lesson.inside && lesson.facing === false && turnIt) return `${which}${turnIt}.`;
  if (lesson.inside) return `${which}Hold it there: ${Math.max(1, Math.ceil(step.seconds - lesson.held))} s.`;
  return `${which}Fly into the ring${turnIt ? `. ${turnIt}` : ''}.`;
}

export const WHY = {
  crash: 'It crashed. Set it back on the pad and try again.',
  room: 'It hit something in your room.',
  away: 'It flew out of range.',
  empty: 'The battery ran out in the air.',
  hard: 'On the mark, but it came down too hard.',
  wide: 'Down in one piece, but too far from the pad.',
};

/** Which lessons are passed on each aircraft, and with how little help: 1 to 3 stars. Kept on the device. */
export class Progress {
  static KEY = 'quar-hoverlea-lessons';

  constructor(storage = null) {
    this.storage = storage;
    this.stars = Object.fromEntries(CRAFT_ORDER.map((id) => [id, {}]));
    try {
      const kept = JSON.parse(storage?.getItem(Progress.KEY) || 'null');
      for (const id of CRAFT_ORDER) {
        for (const { id: lesson } of LESSONS[id]) {
          const got = kept?.stars?.[id]?.[lesson];
          if ([1, 2, 3].includes(got)) this.stars[id][lesson] = got;
        }
      }
    } catch {
      // Begun afresh.
    }
  }

  got(craft, lesson) {
    return this.stars[craft][lesson] || 0;
  }

  /** Noted; true where it is better than before. */
  note(craft, lesson, help) {
    const stars = HELPS[help].stars;
    if (stars <= this.got(craft, lesson)) return false;
    this.stars[craft][lesson] = stars;
    try {
      this.storage?.setItem(Progress.KEY, JSON.stringify({ version: 1, stars: this.stars }));
    } catch {
      // Kept for this visit only.
    }
    return true;
  }

  /** The first lesson not passed yet; the first of all once every one is. */
  next(craft) {
    return (LESSONS[craft].find(({ id }) => !this.got(craft, id)) || LESSONS[craft][0]).id;
  }

  total(craft) {
    return LESSONS[craft].reduce((sum, { id }) => sum + this.got(craft, id), 0);
  }
}

// ---------------------------------------------------------------- a pilot

/**
 * Flies an aircraft with the same sticks a person has: for the tests, which
 * have it pass every lesson, and the video. `to` is `{ at: [x, y, z],
 * heading, speed }`; `land` takes it down there.
 */
export class Pilot {
  constructor(craft) {
    this.craft = craft;
    this.sum = [0, 0, 0];
    this.climb = 0;
    this.flare = [5, 1.5, -0.7, 0.5];
  }

  fly(dt, { at, heading = null, speed = null, land = false, near = 0.2 }) {
    const { craft } = this;
    const { field } = craft.spec;
    const feel = FEELS[craft.feel];
    const p = craft.position;
    const v = craft.velocity;
    const gain = 1.7;
    const top = speed ?? field.side * 1.1;
    const off = [at[0] - p[0], at[2] - p[2]];
    const far = Math.hypot(...off);
    const pace = far > 1e-6 ? Math.min(top, far * gain) / far : 0;
    const push = [0, 1].map((i) => {
      if (far < 0.8) this.sum[i] = clamp(this.sum[i] + off[i] * dt * 1.1, -3, 3);
      else this.sum[i] *= Math.exp(-dt / 1.5);
      return (off[i] * pace - v[i * 2]) * 2.3 + this.sum[i];
    });
    const h = craft.heading;
    const c = Math.cos(h);
    const s = Math.sin(h);
    const most = Math.sin(feel.tilt * DEG);
    const right = clamp((c * push[0] - s * push[1]) / G, -most, most);
    const ahead = clamp((-s * push[0] - c * push[1]) / G, -most, most);
    let pitch = Math.asin(ahead) / (feel.tilt * DEG);
    let roll = Math.asin(right) / (feel.tilt * DEG);
    if (craft.help === 'rate') {
      // No levelling: tilted towards that by hand.
      const top3 = [c * right - s * ahead, Math.sqrt(1 - right * right - ahead * ahead), -s * right - c * ahead];
      const own = turnBack(craft.rotation, top3);
      pitch = (-own[2] * 5) / (feel.rate * DEG);
      roll = (own[0] * 5) / (feel.rate * DEG);
    }
    const yaw = heading === null ? 0 : (-wrap(heading - h) * 2.6) / (feel.yaw * DEG);
    let throttle;
    const over = p[1] - standsAt(craft.id);
    if (land && far < near * 0.5 && Math.hypot(v[0], v[2]) < 0.25) this.landing = true;
    if (!land || (craft.grounded && far > near * 0.9)) this.landing = false;
    const wanted = this.landing ? -clamp(over * 0.9, 0.16, field.climb * 0.55) : clamp((at[1] - p[1]) * 1.8, -field.climb * 0.6, field.climb * 0.9);
    if (craft.help === 'full') {
      throttle = uncurve(clamp(wanted / (field.climb * feel.climb * (wanted < 0 ? 0.7 : 1)), -1, 1), CLIMB_EXPO);
      throttle = throttle * 0.92 + Math.sign(throttle) * 0.08;
      if (craft.grounded && this.landing) throttle = -1;
      else if (craft.grounded) throttle = 0.6;
    } else {
      this.climb = clamp(this.climb + (wanted - v[1]) * dt * 0.8, -0.7, 0.7);
      throttle = this.climb + (wanted - v[1]) * 0.28;
      if (craft.grounded && this.landing) throttle = -1;
      else if (craft.grounded) throttle = Math.max(throttle, 0.25);
    }
    craft.sticks = { throttle: clamp(throttle, -1, 1), yaw: uncurve(yaw, feel.expo), pitch: uncurve(pitch, feel.expo), roll: uncurve(roll, feel.expo) };
  }

  /** Down without a motor: the stick low to keep the rotor turning, then pulled up near the ground. */
  autorotate(dt, at = [0, 0]) {
    const { craft } = this;
    this.fly(dt, { at: [at[0], 0, at[1]], heading: craft.heading });
    const over = craft.position[1] - standsAt(craft.id);
    const down = -craft.velocity[1];
    // As if stopping evenly, at 5 m/s each second.
    const [brake, gain, low, early] = this.flare;
    const should = Math.sqrt(2 * brake * Math.max(0, over - 0.04)) + 0.15;
    let throttle = low;
    if (down > should - early) throttle = clamp(0.1 + (down - should) * gain, low, 1);
    if (craft.grounded && down < 0.1) throttle = -1;
    craft.sticks.throttle = throttle;
  }

  /** A lesson flown from the pad to its end. */
  teach(dt, lesson) {
    const { craft } = this;
    const step = lesson.now;
    if (craft.phase === 'off' && !lesson.done) craft.start();
    if (!step) {
      this.fly(dt, { at: [craft.position[0], craft.position[1], craft.position[2]] });
      return;
    }
    if (craft.phase !== 'on') return;
    if (craft.motorCut && craft.spec.kind === 'heli') {
      this.autorotate(dt);
      return;
    }
    const heading = step.facing ? FACING[step.facing] : step.along ?? 0;
    if (step.do === 'land') this.fly(dt, { at: [step.at[0], craft.position[1] > 0.3 * craft.spec.field.high || this.landing ? craft.spec.field.high * 0.6 : craft.position[1], step.at[1]], heading, land: true, near: step.near });
    else this.fly(dt, { at: step.at, heading });
  }
}
