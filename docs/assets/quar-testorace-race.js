/**
 * TestoRace's rules: four monster trucks, each a weight on four sprung
 * wheels, racing over ground with ramps, bumps and old cars to crush. What a
 * truck does (leans, bounces, rears up, turns over in the air or on the
 * ground) comes out of its springs and its tyres. Numbers only, no Three.js:
 * Node runs a race in a second.
 *
 * Places are the arena's (`quar-testorace-course.js`). A truck's own axes: x
 * the way it faces, y up through its roof, z to its right.
 */

import { Course, HALF_WIDTH, TRACKS, CAR, outside, smooth } from './quar-testorace-course.js?v=fb23723d5e';

export { Course, TRACKS, CAR, HALF_WIDTH };
export { FIELD, FLAT, carTop, outside, smooth } from './quar-testorace-course.js?v=fb23723d5e';

/** A truck: its length and width, from axle to axle and wheel to wheel, how large its wheels are. */
export const TRUCK = { long: 0.07, wide: 0.052, base: 0.045, track: 0.039, wheel: 0.0132, tyre: 0.0148 };
export const LAPS = 5;
export const COUNTDOWN_S = 3;
/** Down, in the arena: a fourteenth of the Earth's, as in films of models, so that a jump lasts and looks heavy. */
export const G = 0.7;

const TOP_SPEED = 0.4;
const NITRO_TOP = 0.49;
const REVERSE_TOP = 0.16;
const DRIVE = 0.95;
const NITRO_DRIVE = 1.5;
const BRAKE = 0.95;
/** How hard the tyres hold, over what the weight gives them: the arena's gravity alone would have them skate. */
const GRIP = 1.95;
/** The sharpest turn, 1/metres: all four wheels steer. */
const SHARPEST = 20;

/** The springs, for one wheel of a truck that weighs 1: how stiff, how damped, how far they give, and the stops at their end. */
const SPRING = 43;
const DAMPER = 2.7;
const TRAVEL = 0.0115;
const STOP = 620;
const HARDEST = 1.3;
/** Where a wheel hangs below the middle of the truck with nothing under it. */
export const HANGS = -0.0098;
/** How high its middle is as it stands. */
export const STANDS = 0.0194;
/** How hard the truck is to turn about each of its axes, for a weight of 1. */
const TURNS = [3.4e-4, 6e-4, 5.4e-4];
/** The part of a tyre's push sideways and forwards that tips the truck. */
const TIPS = 0.27;
/** What of it meets the ground when it lies on its side or its roof. */
const HULL = [[0.034, 0.002, 0.019], [0.034, 0.002, -0.019], [-0.034, 0.003, 0.019], [-0.034, 0.003, -0.019], [0.011, 0.024, 0.0135], [0.011, 0.024, -0.0135], [-0.0145, 0.024, 0.0135], [-0.0145, 0.024, -0.0135]];
/** Two balls that meet the other trucks and the wall. */
const BALLS = [0.0185, 0, -0.0185];
const BALL = 0.0235;

const FLIP_S = 0.52;
const LIES_S = 0.9;
export const RIGHTS_S = 0.7;
const FIND_BACK_S = 4;
const STEP = 1 / 240;
export const LONGEST_FRAME_S = 0.25;
/** Off the way this far or this long, it is put back on it. */
const LOST = 0.125;
const LOST_S = 1.6;

/** What lies on the track. */
export const FINDS = {
  nitro: { name: 'Nitro', use: 'Hold to burn nitro' },
  repair: { name: 'Repair', use: 'Mended' },
};
/** The parts that come off, in the order they go. */
export const PANELS = ['bonnet', 'left', 'topper', 'right', 'bumper'];
/** How much harm takes the next one off. */
const PANEL_AT = 0.19;

/** The four trucks: what they are called and how they drive. The first is QUAR's own. */
export const TRUCKS = [
  { id: 'quar', name: 'Quarter Ton', words: 'QUAR\u2019s own pickup', skill: 0.985, daring: 0.55, heavy: 1, lane: 0.012 },
  { id: 'dill', name: 'Big Dill', words: 'A pickle with a grudge', skill: 0.965, daring: 0.3, heavy: 1.2, lane: -0.014 },
  { id: 'granny', name: 'Granny Smash', words: 'Sunday best, Saturday manners', skill: 0.975, daring: 0.85, heavy: 0.95, lane: 0.018 },
  { id: 'kettle', name: 'Kettle Black', words: 'A hot rod on the boil', skill: 1, daring: 0.45, heavy: 1.05, lane: -0.006 },
];

/** What the crowd gives points for. */
export const POINTS = { car: 50, flip: 300, air: 200, wheelie: 60 };

/** Where each waits for the lights: how far behind the line, and to which side. */
const GRID = [{ back: 0.05, lane: 0.029 }, { back: 0.07, lane: -0.029 }, { back: 0.145, lane: 0.029 }, { back: 0.165, lane: -0.029 }];
const IDLE = { throttle: 0, steer: 0, stunt: false, nitro: false };

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// ------------------------------------------------------------------ turning things

/** `v` turned by the quaternion `q` (x, y, z, w). */
export function turned(q, v) {
  const [x, y, z, w] = q;
  const [tx, ty, tz] = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
const back = (q, v) => turned([-q[0], -q[1], -q[2], q[3]], v);
const times = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The turn that has a truck face along `ahead` (made level with the ground) with `up` through its roof. */
export function standing(ahead, up) {
  const along = dot(ahead, up);
  let x = ahead.map((v, i) => v - up[i] * along);
  const l = Math.hypot(...x) || 1;
  x = x.map((v) => v / l);
  const z = cross(x, up);
  const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = [...x, ...up, ...z];
  const t = m00 + m11 + m22;
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  return q;
}

/** Between two turns, the shorter way. */
export function between(a, b, t) {
  const near = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const q = a.map((v, i) => v + (b[i] * near - v) * t);
  const l = Math.hypot(...q) || 1;
  return q.map((v) => v / l);
}

// ------------------------------------------------------------------ the race

export class Race {
  constructor(course = new Course(), { seed = 1, laps = LAPS } = {}) {
    this.course = course;
    this.laps = laps;
    this.seed = seed;
    this.input = { ...IDLE };
    this.events = [];
    this.you = null;
    this.yours = 0;
    this.reset(seed);
  }

  /** Which truck you drive: 0 to 3. Before the race is under way. */
  drive(which) {
    this.yours = clamp(which, 0, TRUCKS.length - 1);
    this.reset(this.seed);
  }

  random() {
    this.dice = (this.dice * 16807) % 2147483647;
    return this.dice / 2147483647;
  }

  reset(seed = this.seed) {
    this.seed = seed;
    this.dice = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
    this.phase = 'still';
    this.clock = 0;
    this.lights = 0;
    this.left = 0;
    this.finishers = 0;
    /** How the crowd feels: 0 to 1; and whose doing it last was. */
    this.hype = 0.2;
    this.course.reset();
    this.trucks = TRUCKS.map((kind, id) => ({ id, kind }));
    // Yours starts from the second row.
    const others = this.trucks.filter((one) => one.id !== this.yours);
    const order = [others[0], others[1], this.trucks[this.yours], others[2]];
    order.forEach((truck, place) => this.fresh(truck, GRID[place]));
    this.you = this.trucks[this.yours];
    Object.assign(this.input, IDLE);
    this.events.length = 0;
    this.rank();
  }

  fresh(truck, { back: behind, lane }) {
    Object.assign(truck, {
      control: { ...IDLE },
      wheels: [0, 1, 2, 3].map(() => ({ give: 0, spin: 0, turn: 0, on: false, slip: 0, ground: 0 })),
      laps: 0, along: -behind, lapFrom: 0, lapTimes: [], bestLap: null, finished: null, finishPlace: null,
      nitro: 0.5, burning: false, harm: 0, lostParts: 0, points: 0, stunts: 0, crushed: 0, wrecks: 0,
      stuck: 0, backing: 0, offFor: 0, furthest: -1, nowhere: 0, plan: null, planned: -1, lane: truck.kind.lane, trace: [],
    });
    this.standAt(truck, -behind, lane);
  }

  /** Put on its wheels on the way at `s`, `d` to the left of its middle, at rest. */
  standAt(truck, s, d) {
    const q = this.course.at(s);
    const [x, z] = [q.x + q.lx * d, q.z + q.lz * d];
    const up = this.course.facing(x, z, 0.02);
    Object.assign(truck, {
      p: [x, this.course.heightAt(x, z) + STANDS, z],
      v: [0, 0, 0],
      w: [0, 0, 0],
      q: standing([q.tx, 0, q.tz], up),
      s: this.course.wrap(s), d,
      mode: 'drive', airborne: 0, on: 4, lies: 0, rights: 0, turnedBy: 0, tookOff: null, rears: 0, speed: 0, tilt: 0, offFor: 0, stuck: 0,
    });
  }

  /** Everyone drives about as they like. */
  practise() {
    this.reset(this.seed);
    this.phase = 'practice';
  }

  start(seed = this.seed + 1) {
    this.reset(seed);
    this.phase = 'countdown';
    this.left = COUNTDOWN_S;
    this.hype = 0.5;
  }

  tell(type, truck, more = {}) {
    if (this.events.length < 200) this.events.push({ type, bot: truck ? truck.id : null, ...more });
  }

  takeEvents() { return this.events.splice(0); }

  /** The crowd rises to something. */
  thrill(much) { this.hype = Math.min(1, this.hype + much); }

  rank() {
    this.order = [...this.trucks].sort((a, b) => (a.finishPlace ?? 9) - (b.finishPlace ?? 9) || b.along - a.along);
    this.order.forEach((truck, i) => { truck.place = i + 1; });
  }

  step(dt) {
    if (this.phase === 'still') return;
    let left = Math.min(dt, LONGEST_FRAME_S);
    while (left > 1e-9) {
      const h = Math.min(STEP, left);
      this.tick(h);
      left -= h;
    }
  }

  tick(h) {
    if (this.phase === 'countdown') {
      this.left -= h;
      const lights = Math.min(3, Math.floor(COUNTDOWN_S - this.left) + 1);
      if (lights > this.lights && this.left > 0) { this.lights = lights; this.tell('light', null, { n: lights }); }
      if (this.left <= 0) { this.phase = 'racing'; this.clock = 0; this.tell('go', null); this.thrill(0.3); }
    } else if (this.phase === 'racing' || this.phase === 'finished') this.clock += h;
    this.hype = Math.max(0.12, this.hype - h * 0.11);
    for (const truck of this.trucks) {
      if (this.phase === 'countdown') Object.assign(truck.control, IDLE, truck === this.you ? { throttle: 0, steer: this.input.steer } : null);
      else if (truck === this.you && !truck.finished && !this.autopilot) Object.assign(truck.control, this.input);
      else this.think(truck, h);
      this.move(truck, h);
    }
    this.meet(h);
    for (const find of this.course.finds) if (find.gone > 0) find.gone = Math.max(0, find.gone - h);
    for (const truck of this.trucks) this.follow(truck, h);
    this.rank();
  }

  // ---------------------------------------------------------------- one truck

  move(truck, h) {
    if (truck.mode === 'righting') { this.right(truck, h); return; }
    const { course } = this;
    const { control, p, v, w } = truck;
    const up = turned(truck.q, [0, 1, 0]);
    const ahead = turned(truck.q, [1, 0, 0]);
    const side = turned(truck.q, [0, 0, 1]);
    const force = [0, -G, 0];
    const twist = [0, 0, 0];
    const push = (f, at) => {
      for (let i = 0; i < 3; i += 1) force[i] += f[i];
      const t = cross(at, f);
      for (let i = 0; i < 3; i += 1) twist[i] += t[i];
    };
    const speed = dot(v, ahead);
    truck.speed = speed;

    // Nitro burns while it is held and there is some.
    truck.burning = control.nitro && truck.nitro > 0 && control.throttle > 0.2 && this.phase !== 'countdown';
    if (truck.burning) truck.nitro = Math.max(0, truck.nitro - h * 0.42);
    const worn = 1 - 0.07 * Math.min(1, truck.harm);
    const top = (truck.burning ? NITRO_TOP : TOP_SPEED) * worn * (truck.pace ?? 1);

    // ---- the wheels
    let on = 0;
    let normal = [0, 0, 0];
    const holds = [];
    for (let k = 0; k < 4; k += 1) {
      const wheel = truck.wheels[k];
      const mount = [(k < 2 ? 1 : -1) * TRUCK.base * 0.5, HANGS, (k % 2 ? 1 : -1) * TRUCK.track * 0.5];
      const at = turned(truck.q, mount);
      const [x, y, z] = [p[0] + at[0], p[1] + at[1], p[2] + at[2]];
      let ground = -9;
      let car = null;
      // Three places under it, so that it climbs an edge as a round thing does.
      for (const reach of [-0.72, 0, 0.72]) {
        const far = reach * TRUCK.wheel;
        const [gx, gz] = [x + ahead[0] * far, z + ahead[2] * far];
        const drop = TRUCK.wheel - TRUCK.wheel * Math.sqrt(1 - reach * reach);
        let g = course.heightAt(gx, gz) - drop;
        const stands = course.carAt(gx, gz);
        if (stands && stands.top - drop > g && y > stands.car.floor + 0.006) { g = stands.top - drop; car = stands.car; }
        ground = Math.max(ground, g);
      }
      wheel.ground = ground;
      const give = up[1] > 0.2 ? clamp((ground + TRUCK.wheel - y) / up[1], 0, 0.03) : 0;
      if (give <= 0) {
        wheel.on = false;
        wheel.give += (0 - wheel.give) * Math.min(1, h * 30);
        wheel.slip = 0;
        // In the air it runs on, and up when there is power.
        wheel.spin += (control.throttle * top * 1.25 - wheel.spin) * Math.min(1, h * 5);
        wheel.turn += (wheel.spin / TRUCK.wheel) * h;
        continue;
      }
      const n = course.facing(x, z);
      const contact = [at[0] + up[0] * give - n[0] * TRUCK.wheel, at[1] + up[1] * give - n[1] * TRUCK.wheel, at[2] + up[2] * give - n[2] * TRUCK.wheel];
      const rate = clamp((give - wheel.give) / h, -1.2, 1.2);
      const kept = Math.min(give, TRAVEL);
      let lift = Math.max(0, SPRING * kept + DAMPER * rate + (give > TRAVEL ? STOP * (give - TRAVEL) : 0));
      lift = Math.min(lift, HARDEST);
      wheel.give = give;
      wheel.on = true;
      on += 1;
      normal = normal.map((one, i) => one + n[i]);
      push(n.map((one) => one * lift), contact);
      if (car && car.crush < 1) this.crush(truck, car, lift, h);
      holds.push({ wheel, n, contact, lift, kind: course.kindAt(x, z), front: k < 2 });
    }
    if (on) { const l = Math.hypot(...normal) || 1; normal = normal.map((one) => one / l); } else normal = [0, 1, 0];

    // ---- the tyres
    const steer = clamp(control.steer, -1, 1);
    const sharp = Math.min(SHARPEST, (GRIP * 0.98) / Math.max(0.03, speed * speed));
    const reversing = control.throttle < -0.05 && speed < 0.03;
    for (const { wheel, n, contact, lift, kind, front } of holds) {
      const lay = [1, 0.8, 0.7, 0.4][kind];
      const drag = [0.05, 0.42, 0.75, 0.02][kind];
      const vc = [0, 1, 2].map((i) => v[i] + cross(w, contact)[i]);
      const flat = dot(ahead, n);
      let f = ahead.map((one, i) => one - n[i] * flat);
      const l = Math.hypot(...f) || 1;
      f = f.map((one) => one / l);
      const across = cross(f, n);
      // (Sideways the truck as a whole: its wheels point the way it turns.)
      const [vf, vs] = [dot(vc, f), dot(v, across)];
      const most = lay * (GRIP / 4 + lift);
      // Forwards: power up to its top speed, or the brake, or whatever it rolls against.
      let along = 0;
      if (this.phase !== 'countdown') {
        if (control.throttle > 0.02) {
          const wants = top * control.throttle;
          along = vf < wants ? ((truck.burning ? NITRO_DRIVE : DRIVE) / 4) * control.throttle * clamp((wants - vf) * 14, 0, 1) : -0.03;
        } else if (control.throttle < -0.02) {
          if (reversing) along = vf > -REVERSE_TOP * -control.throttle ? (-DRIVE / 4) * 0.7 : 0;
          else along = (BRAKE / 4) * control.throttle * clamp(vf * 30, -1, 1) * -1 * (vf > 0 ? -1 : 1);
          // Let roll; and once slow, held where it stands.
        } else along = -vf * (0.32 + 4 * clamp(1 - Math.abs(vf) / 0.05, 0, 1));
      } else along = -vf * 3;
      along -= vf * drag;
      // Sideways it holds, all it can. The rear lets go a little first under power.
      let hold = -vs * (front ? 9 : 8);
      const strain = Math.hypot(along, hold);
      if (strain > most) { along *= most / strain; hold *= most / strain; }
      wheel.slip = Math.min(1, strain / most) * Math.min(1, Math.abs(vs) * 9 + (truck.burning ? 0.5 : 0) + (control.throttle > 0.8 && vf < 0.1 ? 0.5 : 0));
      wheel.kind = kind;
      const pushed = [0, 1, 2].map((i) => f[i] * along + across[i] * hold);
      // Taken nearer the middle of the truck than the ground is, or it would fall over in every bend.
      const under = dot(contact, up);
      const lever = contact.map((one, i) => one - up[i] * under * (1 - TIPS));
      push(pushed, lever);
      const rolls = control.throttle > 0.5 && vf < top * 0.6 ? vf + (top - vf) * 0.25 : vf;
      wheel.spin += (rolls - wheel.spin) * Math.min(1, h * 25);
      wheel.turn += (wheel.spin / TRUCK.wheel) * h;
    }

    // ---- steered: it turns about the ground's own up as fast as its wheels ask
    const spin = dot(w, normal);
    if (on >= 2 && up[1] > 0.3) {
      const wants = steer * sharp * speed * (truck.rears > 0 ? 0.55 : 1);
      const hold = holds.reduce((sum, { kind }) => sum + [1, 0.85, 0.8, 0.38][kind], 0) / holds.length;
      const t = TURNS[1] * (wants - spin) * 26 * hold;
      for (let i = 0; i < 3; i += 1) twist[i] += normal[i] * t;
    }

    // ---- rearing up, turning over, and landing on its wheels
    const nose = dot(w, side);           // how fast the nose comes up
    const pitch = Math.asin(clamp(dot(ahead, normal), -1, 1));
    let rears = false;
    if (on >= 1 && up[1] > 0.3 && control.stunt && control.throttle > 0.25 && speed > 0.05 && truck.airborne < 0.02) {
      const t = TURNS[2] * (clamp(0.72 - pitch, -0.6, 0.6) * 190 - nose * 22);
      for (let i = 0; i < 3; i += 1) twist[i] += side[i] * t;
      rears = pitch > 0.24;
    }
    if (on === 0) {
      if (control.stunt) {
        const way = control.throttle < -0.3 ? -1 : 1;
        const t = TURNS[2] * (way * ((Math.PI * 2) / FLIP_S) - nose) * 30;
        for (let i = 0; i < 3; i += 1) twist[i] += side[i] * t;
        truck.flipping = true;
      } else if (truck.airborne > 0.05) {
        // It feels for the ground: its wheels to where it will come down, its nose a little along the way it flies.
        const far = 0.12;
        const land = course.facing(clamp(p[0] + v[0] * far, -0.45, 0.45), clamp(p[2] + v[2] * far, -0.28, 0.28), 0.02);
        const lean = land.map((one, i) => one * 0.7 + (i === 1 ? 0.3 : 0));
        const wrong = cross(up, lean);
        const firm = truck.flipping ? 130 : 60;
        // (Upside down it goes on the way it was turning.)
        const over = up[1] < 0 && Math.abs(nose) > 2 ? Math.sign(nose) * 5 : 0;
        for (let i = 0; i < 3; i += 1) twist[i] += TURNS[2] * (over ? side[i] * over * 12 : wrong[i] * firm - (w[i] - normal[i] * spin) * (truck.flipping ? 17 : 10));
        for (let i = 0; i < 3; i += 1) twist[i] -= TURNS[1] * normal[i] * (spin - steer * 1.6) * 4;
      }
    }

    // ---- on its side or its roof
    let lies = 0;
    for (const place of HULL) {
      const at = turned(truck.q, place);
      const [x, y, z] = [p[0] + at[0], p[1] + at[1], p[2] + at[2]];
      let ground = course.heightAt(x, z);
      const stands = course.carAt(x, z);
      if (stands) { ground = Math.max(ground, stands.top); }
      const deep = ground - y;
      if (deep <= 0) continue;
      lies += 1;
      const vc = cross(w, at).map((one, i) => one + v[i]);
      const f = Math.max(0, 260 * Math.min(deep, 0.012) - 3.2 * vc[1]);
      push([-vc[0] * Math.min(2.2, f * 2.4), f, -vc[2] * Math.min(2.2, f * 2.4)], at);
      if (stands && stands.car.crush < 1) this.crush(truck, stands.car, f, h);
      if (vc[1] < -0.12) this.hurt(truck, -vc[1] * 0.28, 'ground');
    }

    // ---- moved
    for (let i = 0; i < 3; i += 1) v[i] += force[i] * h;
    const local = back(truck.q, twist);
    const gained = turned(truck.q, local.map((one, i) => (one / TURNS[i]) * h));
    const slow = Math.exp(-h * (on ? 1.1 : 0.12));
    for (let i = 0; i < 3; i += 1) w[i] = clamp((w[i] + gained[i]) * slow, -22, 22);
    for (let i = 0; i < 3; i += 1) p[i] += v[i] * h;
    const dq = times([w[0] * h * 0.5, w[1] * h * 0.5, w[2] * h * 0.5, 0], truck.q);
    const q = truck.q.map((one, i) => one + dq[i]);
    const l = Math.hypot(...q);
    truck.q = q.map((one) => one / l);
    // Never through the ground.
    const floor = course.heightAt(p[0], p[2]) + 0.006;
    if (p[1] < floor) { p[1] = floor; v[1] = Math.max(0, v[1]); }
    this.wall(truck);

    this.flight(truck, { on, up, nose, rears, lies }, h);
  }

  /** An old car under a wheel: down it goes. */
  crush(truck, car, force, h) {
    const was = car.crush;
    car.crush = Math.min(1, was + Math.max(0, force - 0.06) * h * 26);
    car.last = truck.id;
    if (was < 0.35 && car.crush >= 0.35) {
      this.tell('crush', truck, { car: car.id, at: [car.x, car.floor + CAR.high * 0.6, car.z] });
      truck.crushed += 1;
      this.score(truck, 'car', POINTS.car, 0.06);
    }
  }

  score(truck, kind, points, thrill) {
    truck.points += Math.round(points);
    this.thrill(thrill);
    if (this.phase === 'racing' || this.phase === 'practice') truck.nitro = Math.min(1, truck.nitro + points / 1400);
    if (kind !== 'car') { truck.stunts += 1; this.tell('stunt', truck, { kind, points: Math.round(points) }); }
  }

  /** Up in the air, how far round, down again; reared up; lying about. */
  flight(truck, { on, up, nose, rears, lies }, h) {
    truck.on = on;
    truck.tilt = up[1];
    if (on === 0 && !lies) {
      if (truck.airborne === 0) { truck.tookOff = { p: [...truck.p], v: truck.v[1], s: truck.s }; truck.turnedBy = 0; truck.flipping = false; truck.high = truck.p[1]; }
      truck.airborne += h;
      truck.turnedBy += nose * h;
      truck.high = Math.max(truck.high, truck.p[1]);
      if (truck.airborne > 0.12 && truck.mode === 'drive') { truck.mode = 'air'; this.tell('jump', truck, { at: [...truck.p] }); }
    } else if (truck.airborne > 0) {
      const { airborne, tookOff } = truck;
      if (up[1] > 0.55 && on >= 1) {
        const far = Math.hypot(truck.p[0] - tookOff.p[0], truck.p[2] - tookOff.p[2]);
        const round = Math.round(Math.abs(truck.turnedBy) / (Math.PI * 2));
        if (airborne > 0.12) this.tell('land', truck, { strength: clamp(-truck.v[1] * 2 + airborne * 0.5, 0, 1), at: [...truck.p], far });
        if (round >= 1) this.score(truck, truck.turnedBy > 0 ? 'backflip' : 'frontflip', POINTS.flip * round * (truck.turnedBy > 0 ? 1 : 1.2), 0.5);
        else if (far > 0.17 && airborne > 0.3) this.score(truck, 'air', POINTS.air * (far / 0.2), 0.16 + far * 0.4);
        truck.airborne = 0;
        truck.mode = 'drive';
        truck.flipping = false;
      } else if (lies && up[1] < 0.35) {
        truck.airborne = 0;
        truck.mode = 'drive';
        truck.flipping = false;
      }
    }
    // Reared up, for as long as it lasts.
    if (rears) truck.rears += h;
    else if (truck.rears > 0 && on >= 3) {
      if (truck.rears > 0.6) this.score(truck, 'wheelie', POINTS.wheelie * truck.rears, 0.12);
      truck.rears = 0;
    }
    // Not on its wheels: over it goes, and is put right.
    if (up[1] < 0.35 && lies) {
      if (truck.lies === 0) { truck.wrecks += 1; this.tell('wreck', truck, { at: [...truck.p] }); this.thrill(0.25); }
      truck.lies += h;
      const slow = Math.hypot(...truck.v) < 0.05;
      if (truck.lies > LIES_S * 2.2 || (truck.lies > LIES_S && slow)) this.beginRighting(truck);
    } else if (up[1] > 0.6 && on >= 3) truck.lies = 0;
    else if (truck.lies > 0) { truck.lies += h; if (truck.lies > LIES_S * 3) this.beginRighting(truck); }
  }

  /** Hopped back onto its wheels, on the way, where it lay. */
  beginRighting(truck, s = truck.s) {
    const { course } = this;
    const d = clamp(truck.d, -course.half * 0.45, course.half * 0.45);
    // (Not down onto a row of cars or into a gap: just before it.)
    for (const one of course.jumps) if (course.apart(one.from, s) > -0.02 && course.apart(s, one.to) > 0) { s = one.from - 0.03; break; }
    const q = course.at(s);
    const [x, z] = [q.x + q.lx * d, q.z + q.lz * d];
    truck.from = { p: [...truck.p], q: [...truck.q] };
    truck.goes = { p: [x, course.heightAt(x, z) + STANDS + 0.001, z], q: standing([q.tx, 0, q.tz], course.facing(x, z, 0.02)) };
    truck.mode = 'righting';
    truck.rights = 0;
    truck.rears = 0;
    truck.airborne = 0;
    this.tell('right', truck, { at: [...truck.p] });
  }

  right(truck, h) {
    truck.rights += h;
    const t = Math.min(1, truck.rights / RIGHTS_S);
    const e = smooth(0, 1, t);
    truck.p = truck.from.p.map((one, i) => one + (truck.goes.p[i] - one) * e + (i === 1 ? Math.sin(t * Math.PI) * 0.05 : 0));
    truck.q = between(truck.from.q, truck.goes.q, e);
    truck.v = [0, 0, 0];
    truck.w = [0, 0, 0];
    truck.speed = 0;
    truck.burning = false;
    for (const wheel of truck.wheels) { wheel.on = false; wheel.give *= 1 - h * 8; }
    if (t < 1) return;
    Object.assign(truck, { mode: 'drive', lies: 0, offFor: 0, stuck: 0, backing: 0, on: 4 });
    const at = this.course.nearest(truck.p[0], truck.p[2], truck.s);
    truck.s = at.s;
    truck.d = at.d;
  }

  /** The wall round the ground: it is hit, and shoves back. */
  wall(truck) {
    const ahead = turned(truck.q, [1, 0, 0]);
    for (const along of BALLS) {
      const [x, z] = [truck.p[0] + ahead[0] * along, truck.p[2] + ahead[2] * along];
      const { by, nx, nz } = outside(x, z);
      const deep = by + BALL;
      if (deep <= 0) continue;
      truck.p[0] -= nx * deep;
      truck.p[2] -= nz * deep;
      const into = truck.v[0] * nx + truck.v[2] * nz;
      if (into <= 0) continue;
      truck.v[0] -= nx * into * 1.35;
      truck.v[2] -= nz * into * 1.35;
      // Turned along it.
      truck.w[1] += (ahead[0] * nz - ahead[2] * nx) * along * -into * 260;
      if (into > 0.08) { this.tell('wall', truck, { strength: into, at: [x + nx * BALL, truck.p[1], z + nz * BALL] }); this.hurt(truck, into * 0.3, 'wall'); }
    }
  }

  /** Knocked about: the more, the more comes off. */
  hurt(truck, much, by) {
    if (this.phase === 'countdown') return;
    truck.harm = Math.min(1.05, truck.harm + much * 0.5);
    while (truck.lostParts < PANELS.length && truck.harm > PANEL_AT * (truck.lostParts + 1)) {
      this.tell('panel', truck, { panel: PANELS[truck.lostParts], by });
      truck.lostParts += 1;
      this.thrill(0.05);
    }
  }

  /** Trucks against trucks: each two balls, which may ride up over each other. */
  meet() {
    const { trucks } = this;
    for (let i = 0; i < trucks.length; i += 1) {
      for (let j = i + 1; j < trucks.length; j += 1) {
        const [a, b] = [trucks[i], trucks[j]];
        if (a.mode === 'righting' || b.mode === 'righting') continue;
        if (Math.abs(a.p[0] - b.p[0]) > 0.11 || Math.abs(a.p[2] - b.p[2]) > 0.11) continue;
        const [fa, fb] = [turned(a.q, [1, 0, 0]), turned(b.q, [1, 0, 0])];
        for (const ka of BALLS) {
          for (const kb of BALLS) {
            const n = [0, 1, 2].map((k) => b.p[k] + fb[k] * kb - a.p[k] - fa[k] * ka);
            const far = Math.hypot(...n) || 1e-6;
            const deep = BALL * 2 - far;
            if (deep <= 0) continue;
            for (let k = 0; k < 3; k += 1) n[k] /= far;
            const [ma, mb] = [1 / a.kind.heavy, 1 / b.kind.heavy];
            const share = ma / (ma + mb);
            for (let k = 0; k < 3; k += 1) { a.p[k] -= n[k] * deep * share * 0.5; b.p[k] += n[k] * deep * (1 - share) * 0.5; }
            const into = dot([0, 1, 2].map((k) => a.v[k] - b.v[k]), n);
            if (into <= 0) continue;
            const hit = (into * 1.3) / (ma + mb);
            for (let k = 0; k < 3; k += 1) { a.v[k] -= n[k] * hit * ma; b.v[k] += n[k] * hit * mb; }
            const turn = (truck, f, along, sign) => { truck.w[1] += (f[2] * n[0] - f[0] * n[2]) * along * hit * 130 * sign; };
            turn(a, fa, ka, -1);
            turn(b, fb, kb, 1);
            if (into > 0.05) {
              this.tell('bump', a, { other: b.id, strength: into, at: [0, 1, 2].map((k) => a.p[k] + fa[k] * ka + n[k] * BALL) });
              this.hurt(a, into * 0.24 * ma, 'truck');
              this.hurt(b, into * 0.24 * mb, 'truck');
              this.thrill(into * 0.3);
            }
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- where it has got to

  follow(truck, h) {
    if (truck.mode === 'righting') return;
    const { course } = this;
    const was = truck.s;
    const at = course.nearest(truck.p[0], truck.p[2], truck.s, 0.14);
    truck.s = at.s;
    truck.d = at.d;
    if (this.phase !== 'countdown') truck.along += course.apart(was, at.s);
    // Off the way too long: set back on it.
    const lost = at.far > LOST ? 2.2 : at.far > course.half + 0.03 ? 1 : 0;
    truck.offFor = lost && truck.airborne < 0.1 ? truck.offFor + h * lost : 0;
    const still = Math.abs(truck.speed) < 0.03 && Math.abs(truck.control.throttle) > 0.2 && this.phase !== 'countdown';
    truck.stuck = still ? truck.stuck + h : Math.max(0, truck.stuck - h * 2);
    // (Getting nowhere, whatever it is that holds it: so too, in a race.)
    if (truck.along > truck.furthest + 0.03) { truck.furthest = truck.along; truck.nowhere = 0; } else if (this.phase === 'racing' || this.phase === 'finished') truck.nowhere += h * (Math.abs(truck.control.throttle) > 0.2 ? 1 : 0);
    if (truck.offFor > LOST_S || truck.stuck > 2.4 || truck.nowhere > 5) { truck.offFor = 0; truck.stuck = 0; truck.nowhere = 0; this.beginRighting(truck); }

    for (const find of course.finds) {
      if (find.gone > 0 || Math.hypot(truck.p[0] - find.x, truck.p[2] - find.z) > 0.034 || truck.p[1] - find.y > 0.05) continue;
      find.gone = FIND_BACK_S;
      if (find.what === 'nitro') truck.nitro = Math.min(1, truck.nitro + 0.5);
      else { truck.harm = 0; truck.lostParts = 0; }
      this.tell('find', truck, { what: find.what, at: [find.x, find.y, find.z] });
    }
    if (this.phase !== 'racing' && this.phase !== 'finished') return;
    if (truck.finished === null && truck.along >= (truck.laps + 1) * course.length) {
      const time = this.clock - truck.lapFrom;
      truck.lapFrom = this.clock;
      truck.laps += 1;
      truck.lapTimes.push(time);
      if (truck.bestLap === null || time < truck.bestLap) truck.bestLap = time;
      if (truck.laps >= this.laps) {
        this.finishers += 1;
        truck.finished = this.clock;
        truck.finishPlace = this.finishers;
        this.tell('finish', truck, { place: this.finishers, time: this.clock });
        this.thrill(this.finishers === 1 ? 0.8 : 0.3);
        if (truck === this.you) this.phase = 'finished';
      } else this.tell('lap', truck, { lap: truck.laps + 1, time });
    }
  }

  // ---------------------------------------------------------------- the others

  /** What a rival does: along its lane, slower before a bend, flat out up a ramp, and now and then a stunt. */
  think(truck, h) {
    const { course } = this;
    const { control, kind } = truck;
    Object.assign(control, IDLE);
    if (truck.mode === 'righting') return;
    const cruise = this.phase === 'practice' || truck.finished !== null;
    // Never far off: those behind you hurry a little, those ahead ease off.
    const gap = truck === this.you ? 0 : clamp((this.you.along - truck.along) * 0.09, -0.055, 0.05);
    truck.pace = truck === this.you ? 1 : kind.skill * (cruise ? 0.8 : 1 + gap);
    // Round the one in front.
    let lane = kind.lane;
    let room = course.half * 0.55;
    for (const other of this.trucks) {
      if (other === truck) continue;
      const ahead = course.apart(truck.s, other.s);
      // One that only stands there: well round it.
      if (cruise && ahead > -0.05 && ahead < 0.32 && Math.abs(other.speed) < 0.06) { lane = other.d > 0 ? other.d - 0.075 : other.d + 0.075; room = course.half; break; }
      if (ahead > 0 && ahead < 0.17 && Math.abs(other.d - truck.d) < 0.05) lane = other.d > 0 ? other.d - 0.055 : other.d + 0.055;
    }
    // Towards nitro when there is room in the tank.
    if (truck.nitro < 0.6 && room < course.half) for (const find of course.finds) { const far = course.apart(truck.s, find.s); if (!find.gone && find.what === 'nitro' && far > 0.02 && far < 0.3) lane = find.d; }
    const jump = course.jumps.find((one) => { const far = course.apart(truck.s, one.lip); return far > -0.02 && far < 0.3; });
    if (jump) lane *= 0.4;
    // Wide round a hairpin.
    const tight = course.at(truck.s + 0.09).bend;
    if (Math.abs(tight) > 11 && room < course.half) lane = -Math.sign(tight) * 0.008;
    truck.lane += (clamp(lane, -room, room) - truck.lane) * Math.min(1, h * 2.5);
    const look = 0.045 + Math.max(0, truck.speed) * 0.15;
    const q = course.at(truck.s + look);
    const [tx, tz] = [q.x + q.lx * truck.lane - truck.p[0], q.z + q.lz * truck.lane - truck.p[2]];
    const f = turned(truck.q, [1, 0, 0]);
    const wrong = Math.atan2(f[2] * tx - f[0] * tz, f[0] * tx + f[2] * tz);
    control.steer = clamp(wrong * 2.7, -1, 1);
    // How fast the bends ahead can be taken.
    let least = 9;
    for (let far = 0.01; far < 0.24; far += 0.03) {
      const bend = Math.abs(course.at(truck.s + far).bend);
      least = Math.min(least, Math.sqrt((GRIP * 0.6) / Math.max(1, bend) + far * 0.55));
    }
    if (jump) least = 9;
    control.throttle = clamp((least * kind.skill - truck.speed) * 9, -1, 1);
    if (Math.abs(wrong) > 1.4) control.throttle = 0.7;
    // Against something: back off, then on.
    if (truck.stuck > 0.9 && truck.backing <= 0) truck.backing = 0.7;
    if (truck.backing > 0) { truck.backing -= h; control.throttle = -1; control.steer = -control.steer; }
    let straight = true;
    for (let far = 0; far < 0.3; far += 0.025) if (Math.abs(course.at(truck.s + far).bend) > 1.5) straight = false;
    control.nitro = truck.speed > 0.2 && (truck.plan === 'flip' || (!cruise && truck.nitro > 0.3 && straight && !jump));

    // A stunt at a jump, thought of on the ramp: over it goes, or not. It takes nitro, and begins at the lip.
    const toLip = jump ? course.apart(truck.s, jump.lip) : 9;
    if (jump && truck.planned !== jump.s + truck.laps * 100) {
      truck.planned = jump.s + truck.laps * 100;
      truck.plan = truck.nitro > 0.25 && Math.abs(truck.d) < 0.03 && this.random() < kind.daring * (cruise ? 0.8 : 0.5) ? 'flip' : null;
    }
    if (truck.plan !== 'flip') return;
    control.throttle = 1;
    if (truck.airborne === 0) {
      control.stunt = toLip < 0.03 && truck.speed > 0.36;
      if (toLip < -0.015) truck.plan = null;
    } else if (Math.abs(truck.turnedBy) < Math.PI * 1.5) control.stunt = control.nitro = true;
    else truck.plan = null;
  }

  // ---------------------------------------------------------------- told

  state() {
    const { you } = this;
    return {
      phase: this.phase,
      clock: this.clock,
      lap: Math.min(this.laps, you.laps + 1),
      laps: this.laps,
      place: you.finishPlace ?? you.place,
      finished: you.finished !== null,
      finishTime: you.finished,
      finishPlace: you.finishPlace,
      lapTimes: [...you.lapTimes],
      bestLap: you.bestLap,
      speed: you.speed,
      mode: you.mode === 'righting' ? 'righting' : you.lies > 0 ? 'over' : you.mode === 'air' ? 'air' : you.rears > 0.15 ? 'wheelie' : 'drive',
      airborne: you.airborne,
      nitro: you.nitro,
      burning: you.burning,
      harm: Math.min(1, you.harm),
      lostParts: you.lostParts,
      points: you.points,
      stunts: you.stunts,
      crushed: you.crushed,
      wrecks: you.wrecks,
      favourite: [...this.trucks].sort((a, b) => b.points - a.points)[0].id,
      hype: this.hype,
      s: you.s,
      d: you.d,
    };
  }
}
