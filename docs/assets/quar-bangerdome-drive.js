/**
 * Bangerdome's nine vehicles as they drive: each a weight on sprung wheels of
 * its own (three, four or six), so that a fire engine shoves, a tractor
 * climbs and a three-wheeled van falls over in a bend by itself. Numbers
 * only, no Three.js: Node runs it.
 *
 * Built on what TestoRace's trucks do (`quar-testorace-race.js`), for bodies
 * of any size. Places are the dome's, in metres (`quar-bangerdome-arenas.js`).
 * A vehicle's own axes: x the way it faces, y up through its roof, z to its
 * right.
 */
import { between, standing, turned } from './quar-testorace-race.js?v=b78067d727';

export { between, standing, turned };

/** From a vehicle as large as the real thing to one in the dome: as TestoRace's trucks are made. */
export const SMALL = 0.045 / 3.34;
/** Down, in the dome: a fourteenth of the Earth's, as in films of models, so that a jump lasts and looks heavy. */
export const G = 0.7;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * The nine. Sizes are in metres as large as the real thing: `long`, `wide`,
 * `high`, `middle` how high its weight lies, `axles` `[along, out, radius]`
 * (`out` 0 for a single wheel). `heavy` its weight, `tough` how much it
 * takes, `bite` how much more it gives than its weight would, `top` its speed, `pull` how hard it drives on, `sharp` how sharply
 * it turns (1/metres), `tips` how much of a tyre's push tips it. The colour
 * is its own everywhere: its paint, its name, its arrow.
 */
export const KINDS = [
  { id: 'quar', name: 'Quarter Ton', words: 'QUAR’s own pickup', colour: 0x8f4bff, trick: 'bounce', heavy: 1, tough: 100, top: 0.38, pull: 0.95, sharp: 21, tips: 0.27, long: 5.3, wide: 3.7, high: 3.2, middle: 1.437, axles: [[1.67, 1.447, 0.978], [-1.67, 1.447, 0.978]] },
  { id: 'dill', name: 'Big Dill', words: 'A pickle with a grudge', colour: 0x43b92f, trick: 'pickles', heavy: 1.2, tough: 108, top: 0.355, pull: 0.87, sharp: 20, tips: 0.27, long: 5.3, wide: 3.7, high: 4.2, middle: 1.437, axles: [[1.67, 1.447, 0.978], [-1.67, 1.447, 0.978]] },
  { id: 'granny', name: 'Granny Smash', words: 'Sunday best, Saturday manners', colour: 0xff5f9e, trick: 'knitting', heavy: 0.95, tough: 102, top: 0.39, pull: 0.95, sharp: 21, tips: 0.27, long: 5.3, wide: 3.7, high: 3.5, middle: 1.437, axles: [[1.67, 1.447, 0.978], [-1.67, 1.447, 0.978]] },
  { id: 'kettle', name: 'Kettle Black', words: 'A hot rod on the boil', colour: 0xf07a2c, trick: 'steam', heavy: 1.05, tough: 96, top: 0.405, pull: 1.02, sharp: 21, tips: 0.27, long: 5.2, wide: 3.7, high: 3.5, middle: 1.437, axles: [[1.67, 1.447, 0.978], [-1.67, 1.447, 0.978]] },
  { id: 'duke', name: 'Duke of Dent', words: 'Old money, new scratches', colour: 0xe9d9a6, trick: 'cork', heavy: 0.98, tough: 104, top: 0.415, pull: 1, sharp: 22, tips: 0.2, long: 6.1, wide: 2.4, high: 2.6, middle: 0.95, axles: [[1.87, 1.0, 0.5], [-1.8, 1.0, 0.5]] },
  { id: 'tow', name: 'Tippy Tow', words: 'Always there to pull you out', colour: 0x12c2c4, trick: 'hook', heavy: 1.3, tough: 108, top: 0.35, pull: 0.85, sharp: 19, tips: 0.24, long: 6.3, wide: 2.6, high: 3.0, middle: 1.15, axles: [[1.95, 1.05, 0.58], [-1.55, 1.05, 0.58]] },
  { id: 'fire', name: 'Wet Blanket', words: 'Puts out fires, and fun', colour: 0xe5322d, trick: 'hose', heavy: 1.75, tough: 114, top: 0.325, pull: 0.72, sharp: 15, tips: 0.22, long: 7.4, wide: 2.7, high: 3.4, middle: 1.32, axles: [[2.45, 1.1, 0.62], [-1.35, 1.1, 0.62], [-2.6, 1.1, 0.62]] },
  { id: 'plough', name: 'Ploughman’s Punch', words: 'Slow, and does not stop', colour: 0xf4c21f, trick: 'lift', heavy: 1.4, tough: 100, top: 0.275, pull: 1, sharp: 24, tips: 0.22, long: 5.2, wide: 3.1, high: 3.3, middle: 1.2, axles: [[1.35, 0.95, 0.56], [-1.05, 1.2, 1.02]] },
  { id: 'van', name: 'Third Wheel', words: 'Tiny, quick, not quite steady', colour: 0x3b8cff, trick: 'whirl', heavy: 0.55, bite: 2.2, tough: 86, top: 0.45, pull: 1.15, sharp: 26, tips: 0.62, long: 3.6, wide: 1.9, high: 2.3, middle: 0.9, axles: [[1.2, 0, 0.4], [-1.0, 0.8, 0.4]] },
];

/** The springs of a vehicle that weighs 1: how stiff all of them are together, how damped, how far they give, the stops at their end. */
const SPRING = 172;
const DAMPER = 10.8;
const STOP = 2480;
const TRAVEL = 0.0115;
const HARDEST = 5.2;
/** How hard the tyres hold, over what the weight gives them: the dome's gravity alone would have them skate. */
const GRIP = 1.95;
const BRAKE = 0.95;
const REVERSE = 0.55;
const NITRO = { top: 1.24, pull: 1.6 };
/** The ground: firm, loose, slick. How it holds, how it drags, how well one steers on it. */
export const FIRM = 0, LOOSE = 1, SLICK = 2;
const HOLDS = [1, 0.84, 0.24], DRAGS = [0.05, 0.22, 0.03], STEERS = [1, 0.88, 0.34];

/** A kind's body in the dome's metres, for a weight of 1. */
function shaped(kind) {
  const m = (v) => v * SMALL;
  const [long, wide, high, middle] = [m(kind.long), m(kind.wide), m(kind.high), m(kind.middle)];
  // What each wheel carries: what is over its axle.
  const axles = kind.axles.map(([along, out, radius]) => ({ x: m(along), z: m(out), r: m(radius) }));
  const front = axles.filter((a) => a.x > 0), rear = axles.filter((a) => a.x < 0);
  const mean = (list) => list.reduce((sum, a) => sum + a.x, 0) / list.length;
  const onFront = -mean(rear) / (mean(front) - mean(rear));
  const sinks = G / SPRING;
  const wheels = [];
  for (const [list, share] of [[front, onFront], [rear, 1 - onFront]]) {
    for (const { x, z, r } of list) {
      for (const side of z ? [1, -1] : [0]) wheels.push({ x, z: side * z, r, front: x > 0, share: share / list.length / (z ? 2 : 1), hangs: r - middle - sinks });
    }
  }
  // Balls that meet the others and the walls, one behind another, as wide as it is.
  const ball = wide / 2, reach = Math.max(0, long / 2 - ball * 0.92);
  const many = Math.max(2, Math.ceil((reach * 2) / (ball * 1.25)) + 1);
  const balls = Array.from({ length: many }, (_, k) => reach - (2 * reach * k) / (many - 1));
  // What meets the ground when it lies on its side or its roof: its belly's corners and its roof's.
  const [a, b, top, foot] = [long * 0.47, wide * 0.42, high - middle - m(0.08), m(0.35) - middle * 0.62];
  const hull = [[a, foot, b], [a, foot, -b], [-a, foot, b], [-a, foot, -b], [a * 0.45, top, b * 0.62], [a * 0.45, top, -b * 0.62], [-a * 0.62, top, b * 0.62], [-a * 0.62, top, -b * 0.62]];
  const box = (p, q) => ((p * p + q * q) / 12) * 0.95;
  return { long, wide, high, middle, wheels, balls, ball, hull, turns: [box(wide, high), box(long, wide), box(long, high)] };
}
export const BUILDS = Object.fromEntries(KINDS.map((kind) => [kind.id, shaped(kind)]));

const back = (q, v) => turned([-q[0], -q[1], -q[2], q[3]], v);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const times = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

/** A vehicle new, standing nowhere yet. */
export function vehicle(kind, id) {
  const build = BUILDS[kind.id];
  return { id, kind, build, p: [0, 1, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], steers: 0, wheels: build.wheels.map(() => ({ give: 0, spin: 0, turn: 0, on: false, slip: 0 })) };
}

/** Set on its wheels at a place, at rest, facing `turn` (0 along x, anticlockwise from above). */
export function stand(car, ground, x, z, turn) {
  const up = ground.facing(x, z, 0.02);
  Object.assign(car, {
    p: [x, ground.heightAt(x, z) + car.build.middle, z], q: standing([Math.cos(turn), 0, -Math.sin(turn)], up), v: [0, 0, 0], w: [0, 0, 0],
    airborne: 0, on: car.build.wheels.length, tilt: 1, speed: 0,
  });
  for (const wheel of car.wheels) Object.assign(wheel, { give: G / SPRING, spin: 0, slip: 0, on: true });
}

/**
 * One vehicle, `h` seconds on. `ground` has `heightAt`, `facing`, `kindAt`
 * and `wreckAt`; `control` is `{ throttle, steer, nitro }`, `steer` 1 to its
 * left. `grip` how well it holds (1), `slow` how much of its speed it has
 * (1), `still` that it may not drive yet. Gives what of it touches the ground
 * but its wheels: `{ lies, thud }`; an old car under a wheel is told to
 * `crush(wreck, force)`.
 */
export function drive(car, ground, h, { control, grip = 1, slow = 1, still = false, crush = null }) {
  const { build, kind, p, v, w } = car;
  const { turns } = build;
  const up = turned(car.q, [0, 1, 0]), ahead = turned(car.q, [1, 0, 0]), side = turned(car.q, [0, 0, 1]);
  const force = [0, -G, 0], twist = [0, 0, 0];
  const push = (f, at) => {
    for (let i = 0; i < 3; i += 1) force[i] += f[i];
    const t = cross(at, f);
    for (let i = 0; i < 3; i += 1) twist[i] += t[i];
  };
  const speed = dot(v, ahead);
  car.speed = speed;
  // How far its front wheels are turned, as they are seen.
  car.steers += (control.steer * 0.42 - car.steers) * Math.min(1, h * 14);
  const burning = Boolean(control.nitro && !still);
  const top = kind.top * slow * (burning ? NITRO.top : 1);
  const pull = kind.pull * (burning ? NITRO.pull : 1);

  // ---- the wheels
  let on = 0;
  let normal = [0, 0, 0];
  const holds = [];
  const climbs = build.wheels[0].r > 0.012;
  build.wheels.forEach((own, k) => {
    const wheel = car.wheels[k];
    const at = turned(car.q, [own.x, own.hangs, own.z]);
    const [x, y, z] = [p[0] + at[0], p[1] + at[1], p[2] + at[2]];
    let floor = -9, wreck = null;
    // Three places under it, so that it climbs an edge as a round thing does; what is higher than it can climb is a wall.
    for (const reach of [-0.72, 0, 0.72]) {
      const far = reach * own.r;
      const [gx, gz] = [x + ahead[0] * far, z + ahead[2] * far];
      const drop = own.r - own.r * Math.sqrt(1 - reach * reach);
      let g = ground.heightAt(gx, gz) - drop;
      if (g > y + own.r * 0.35 && reach) continue;
      const stands = climbs && ground.wreckAt?.(gx, gz);
      if (stands && stands.top - drop > g && y > stands.car.floor + 0.006) { g = stands.top - drop; wreck = stands.car; }
      floor = Math.max(floor, g);
    }
    const give = up[1] > 0.2 ? clamp((floor + own.r - y) / up[1], 0, 0.024) : 0;
    if (give <= 0) {
      wheel.on = false;
      wheel.give -= wheel.give * Math.min(1, h * 30);
      wheel.slip = 0;
      wheel.spin += (control.throttle * top * 1.25 - wheel.spin) * Math.min(1, h * 5);
      wheel.turn += (wheel.spin / own.r) * h;
      return;
    }
    const n = ground.facing(x, z);
    const contact = [0, 1, 2].map((i) => at[i] + up[i] * give - n[i] * own.r);
    const rate = clamp((give - wheel.give) / h, -1.2, 1.2);
    let lift = Math.max(0, (SPRING * Math.min(give, TRAVEL) + DAMPER * rate + (give > TRAVEL ? STOP * (give - TRAVEL) : 0)) * own.share);
    lift = Math.min(lift, HARDEST * own.share);
    Object.assign(wheel, { give, on: true });
    on += 1;
    normal = normal.map((one, i) => one + n[i]);
    push(n.map((one) => one * lift), contact);
    if (wreck && wreck.crush < 1) crush?.(wreck, lift * kind.heavy);
    holds.push({ wheel, own, n, contact, lift, ground: ground.kindAt(x, z) });
  });
  if (on) { const l = Math.hypot(...normal) || 1; normal = normal.map((one) => one / l); } else normal = [0, 1, 0];

  // ---- the tyres
  const steer = clamp(control.steer, -1, 1);
  const sharp = Math.min(kind.sharp, (GRIP * 0.98) / Math.max(0.03, speed * speed));
  const reversing = control.throttle < -0.05 && speed < 0.03;
  for (const { wheel, own, n, contact, lift, ground: under } of holds) {
    const vc = cross(w, contact).map((one, i) => one + v[i]);
    const flat = dot(ahead, n);
    let f = ahead.map((one, i) => one - n[i] * flat);
    const l = Math.hypot(...f) || 1;
    f = f.map((one) => one / l);
    const across = cross(f, n);
    // (Sideways the vehicle as a whole: its wheels point the way it turns.)
    const [vf, vs] = [dot(vc, f), dot(v, across)];
    const most = HOLDS[under] * grip * (GRIP * own.share + lift);
    let along;
    if (still) along = -vf * 12;
    else if (control.throttle > 0.02) along = vf < top * control.throttle ? pull * control.throttle * clamp((top * control.throttle - vf) * 14, 0, 1) : -0.12;
    else if (control.throttle < -0.02) along = reversing ? (vf > -top * REVERSE * -control.throttle ? -pull * 0.75 : 0) : BRAKE * control.throttle * clamp(Math.abs(vf) * 30, 0, 1) * Math.sign(vf);
    // Let roll; and once slow, held where it stands.
    else along = -vf * (1.3 + 16 * clamp(1 - Math.abs(vf) / 0.05, 0, 1));
    along = (along - vf * DRAGS[under] * 4) * own.share;
    // Sideways it holds, all it can. The rear lets go a little first under power.
    let hold = -vs * (own.front ? 36 : 32) * own.share;
    const strain = Math.hypot(along, hold);
    if (strain > most) { along *= most / strain; hold *= most / strain; }
    wheel.slip = Math.min(1, strain / most) * Math.min(1, Math.abs(vs) * 9 + (burning ? 0.4 : 0) + (control.throttle > 0.8 && vf < 0.1 ? 0.5 : 0));
    // Taken nearer its middle than the ground is, or it would fall over in every bend.
    const low = dot(contact, up);
    push(f.map((one, i) => one * along + across[i] * hold), contact.map((one, i) => one - up[i] * low * (1 - kind.tips)));
    const rolls = control.throttle > 0.5 && vf < top * 0.6 ? vf + (top - vf) * 0.25 : vf;
    wheel.spin += (rolls - wheel.spin) * Math.min(1, h * 25);
    wheel.turn += (wheel.spin / own.r) * h;
  }

  // ---- steered: it turns about the ground's own up as fast as its wheels ask
  const spin = dot(w, normal);
  if (on >= 2 && up[1] > 0.3) {
    const hold = (holds.reduce((sum, one) => sum + STEERS[one.ground], 0) / holds.length) * Math.min(1, grip);
    const t = turns[1] * (steer * sharp * speed - spin) * 26 * hold;
    for (let i = 0; i < 3; i += 1) twist[i] += normal[i] * t;
  }
  // ---- in the air it feels for the ground: its wheels to where it will come down
  if (on === 0 && car.airborne > 0.05 && up[1] > -0.2) {
    const land = ground.facing(p[0] + v[0] * 0.12, p[2] + v[2] * 0.12, 0.02);
    const wrong = cross(up, land.map((one, i) => one * 0.7 + (i === 1 ? 0.3 : 0)));
    for (let i = 0; i < 3; i += 1) twist[i] += turns[2] * (wrong[i] * 60 - (w[i] - normal[i] * spin) * 10) - turns[1] * normal[i] * (spin - steer * 1.6) * 4;
  }
  // ---- on its side or its roof
  let lies = 0, thud = 0;
  for (const place of build.hull) {
    const at = turned(car.q, place);
    const [x, y, z] = [p[0] + at[0], p[1] + at[1], p[2] + at[2]];
    const deep = ground.heightAt(x, z) - y;
    // (Deeper than this it is not the ground but the side of something: a wall's.)
    if (deep <= 0 || deep > 0.02) continue;
    lies += 1;
    const vc = cross(w, at).map((one, i) => one + v[i]);
    const f = Math.max(0, 260 * Math.min(deep, 0.012) - 3.2 * vc[1]);
    push([-vc[0] * Math.min(2.2, f * 2.4), f, -vc[2] * Math.min(2.2, f * 2.4)], at);
    thud = Math.max(thud, -vc[1]);
  }

  // ---- moved
  for (let i = 0; i < 3; i += 1) v[i] += force[i] * h;
  const gained = turned(car.q, back(car.q, twist).map((one, i) => (one / turns[i]) * h));
  const fades = Math.exp(-h * (on ? 1.1 : 0.12));
  for (let i = 0; i < 3; i += 1) { w[i] = clamp((w[i] + gained[i]) * fades, -22, 22); p[i] += v[i] * h; }
  const dq = times([w[0] * h * 0.5, w[1] * h * 0.5, w[2] * h * 0.5, 0], car.q);
  const q = car.q.map((one, i) => one + dq[i]);
  const l = Math.hypot(...q);
  car.q = q.map((one) => one / l);
  // Never through the ground (up onto a deck it does not go this way: a wall holds it off first).
  const floor = ground.heightAt(p[0], p[2]) + 0.004;
  if (p[1] < floor && floor - p[1] < 0.03) { p[1] = floor; v[1] = Math.max(0, v[1]); }
  car.airborne = on || lies ? 0 : car.airborne + h;
  car.on = on;
  car.tilt = up[1];
  car.side = side[1];
  return { lies, thud };
}
