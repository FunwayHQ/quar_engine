/**
 * Highglass, what happens in it: some two hundred flying cars in their lanes,
 * couriers from roof to roof, the car you fly, the people who wave for it and
 * what they wish for, a shift of three minutes, the hour, the rain and the
 * fog. No Three.js: Node can run it. Metres and seconds, in the city's axes
 * (quar-highglass-plan.js).
 */
import { CITY, PAD, RING, every, lengthOf, seeded } from './quar-highglass-plan.js?v=f011672b9c';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export const LONGEST_FRAME_S = 0.25;
const STEP = 1 / 90;

/** The cars: how long and wide, how fast ahead and up, how quickly they answer. */
export const KINDS = {
  cab: { name: 'a city cab', long: 0.0172, wide: 0.0078, speed: 0.2, climb: 0.13, quick: 0.55, turn: 7 },
  dart: { name: 'a dart', long: 0.0182, wide: 0.0076, speed: 0.29, climb: 0.17, quick: 0.8, turn: 7.5 },
  van: { name: 'a van', long: 0.0188, wide: 0.0086, speed: 0.15, climb: 0.1, quick: 0.38, turn: 5 },
  pod: { name: 'a pod', long: 0.0118, wide: 0.0088, speed: 0.175, climb: 0.15, quick: 0.8, turn: 10 },
  coach: { name: 'a coach', long: 0.0315, wide: 0.0088, speed: 0.13, climb: 0.08, quick: 0.3, turn: 3.6 },
};
export const PAINTS = [0x6d3be0, 0xf2f0f8, 0x1e2230, 0xe0445c, 0x2f9fd8, 0xf2a93b, 0x37b58a, 0xc9ccd6, 0xd66bb0];

/** From the middle of a car to what it stands on. */
export const REST = 0.0034;
/** Nearer than this to a wall it touches it. */
const TOUCH = 0.0072;

/** The hours the city has: from noon to two at night. */
export const HOURS = { first: 12, last: 26, dusk: 18.1, dark: 20.2 };
/** Hours that pass in a second while time runs. */
const PACE = 1 / 14;
export const darkAt = (hour) => smoothstep(HOURS.dusk, HOURS.dark, hour);
export const clockWords = (hour) => { const h = ((hour % 24) + 24) % 24; const minutes = Math.floor((h % 1) * 60 + 1e-6); return `${String(Math.floor(h)).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`; };

/** What a passenger wishes for besides getting there. */
export const WISHES = {
  hurry: { asks: 'is late', want: 'Be quick.', met: 'in good time', missed: 'too late' },
  gentle: { asks: 'is carrying a cake', want: 'Fly gently.', met: 'with the cake whole', missed: 'with a flat cake' },
  ring: { asks: 'is new here', want: 'Go through the Ring on the way.', met: 'by way of the Ring', missed: 'without seeing the Ring' },
  high: { asks: 'has never seen the city from above', want: 'Climb over the rooftops on the way.', met: 'after a look from above', missed: 'without the view' },
};
const NAMES = ['Ada', 'Bo', 'Cleo', 'Dov', 'Emi', 'Farid', 'Gita', 'Hana', 'Ivo', 'Juno', 'Kai', 'Lena', 'Milo', 'Noa', 'Ola', 'Pia', 'Quin', 'Rafi', 'Sol', 'Tove', 'Uma', 'Vik', 'Wren', 'Yara', 'Zed'];

/** How long a shift lasts, and how much longer a passenger on board may take. */
export const SHIFT_S = 180;
const LAST_RIDE_S = 40;
const BOARD_S = 0.9;

const rush = (hour) => 0.72 + 0.28 * Math.exp(-(((hour - 18) / 1.6) ** 2)) - 0.3 * smoothstep(22, 25.5, hour);

// ------------------------------------------------------------------ the city

export class City {
  /** `plan` a Plan, `ways` its Ways. */
  constructor(plan, ways, { seed = 1 } = {}) {
    this.plan = plan;
    this.ways = ways;
    this.random = seeded(seed);
    this.time = 0;
    this.hour = 16.8;
    this.passing = true;
    this.raining = false;
    this.foggy = false;
    this.rain = 0;
    this.fog = 0;
    this.wet = 0;
    this.events = [];
    this.taxi = null;
    this.job = null;
    this.shift = null;
    this.opened = null;
    this.train = 0;
    this.left = 0;
    this.fillLanes();
    this.sendCouriers();
    this.waiting = [];
    this.gone = [];
    for (let k = 0; k < 3; k += 1) this.someoneWaves(true);
  }

  say(kind, more = {}) { this.events.push({ kind, ...more }); }
  take() { const { events } = this; this.events = []; return events; }

  fillLanes() {
    const { random } = this;
    this.cars = [];
    this.lanes = this.plan.lanes.map((lane) => {
      const count = Math.floor(lane.long / lane.gap);
      const queue = [];
      for (let k = 0; k < count; k += 1) {
        const roll = random();
        const kind = roll < 0.3 ? 'cab' : roll < 0.52 ? 'dart' : roll < 0.72 ? 'van' : roll < 0.92 ? 'pod' : 'coach';
        const car = {
          id: this.cars.length, kind, ...KINDS[kind], paint: kind === 'cab' ? 1 : Math.floor(random() * PAINTS.length),
          lane, mode: 'lane', s: ((k + 0.7 * random() * 0.5) / count) * lane.long, own: 0.86 + 0.28 * random(), v: lane.speed, seed: random(),
          x: 0, y: 0, z: 0, way: 0, pitch: 0, roll: 0, brake: 0, held: 0, horn: 0,
        };
        this.cars.push(car);
        queue.push(car);
      }
      for (const car of queue) this.settle(car, 1);
      return { lane, queue };
    });
  }

  /** Where a car in its lane is; `ease` how far it goes there from where it was (1 at once). */
  settle(car, ease) {
    const at = car.lane.at(car.s);
    const ahead = car.lane.at(car.s + 0.012);
    const bend = turnTo(at.way, ahead.way);
    car.x += (at.x - car.x) * ease;
    car.y += (at.y + 0.0012 * Math.sin(this.time * 1.7 + car.seed * 40) - car.y) * ease;
    car.z += (at.z - car.z) * ease;
    car.way += turnTo(car.way, at.way + bend * 0.5) * ease;
    car.roll += (clamp(-bend * 2.4 * (car.v / 0.09), -0.5, 0.5) - car.roll) * Math.min(1, ease * 0.2 + (ease >= 1 ? 1 : 0));
    car.pitch += (car.brake * -0.12 - car.pitch) * 0.1;
  }

  sendCouriers() {
    const { random, plan } = this;
    this.couriers = [];
    const free = plan.pads.filter((pad) => !['plaza'].includes(pad.id));
    for (let k = 0; k < 6; k += 1) {
      const pad = free[(k * 5 + 1) % free.length];
      this.couriers.push({ id: k, at: pad, to: null, x: pad.x, y: pad.y + REST, z: pad.z, way: random() * 6, roll: 0, pitch: 0, wait: 1 + random() * 9, line: null, far: 0, v: 0, load: true });
    }
  }

  // ------------------------------------------------------------- a step of time

  step(dt) {
    let left = Math.min(Math.max(0, dt), LONGEST_FRAME_S);
    this.clock(left);
    this.moveCouriers(left);
    while (left > 1e-9) {
      const h = Math.min(STEP, left);
      this.time += h;
      this.traffic(h);
      if (this.taxi) this.flyTaxi(h);
      this.people(h);
      left -= h;
    }
    for (const car of this.cars) if (car.mode === 'home') this.goHome(car, Math.min(dt, LONGEST_FRAME_S));
  }

  clock(dt) {
    if (this.passing) this.hour = Math.min(HOURS.last, this.hour + dt * PACE);
    const ease = (v, to, up, down) => v + clamp(to - v, -dt / down, dt / up);
    this.rain = ease(this.rain, this.raining ? 1 : 0, 3, 3.5);
    this.fog = ease(this.fog, this.foggy ? 1 : 0, 6, 5);
    this.wet = ease(this.wet, this.rain > 0.3 ? 1 : 0, 7, 26);
    this.train = (this.train + this.plan.rail.speed * dt) % this.plan.rail.long;
    const open = this.opened;
    if (open) {
      open.share = clamp(open.share + (open.closing ? -dt / 0.9 : dt / 1.7));
      if (open.closing && open.share <= 0) this.opened = null;
    }
  }

  setHour(hour) { this.hour = clamp(hour, HOURS.first, HOURS.last); }
  setRain(on) { this.raining = on; this.say(on ? 'rain' : 'dry'); }
  setFog(on) { this.foggy = on; this.say(on ? 'fog' : 'clear'); }

  traffic(h) {
    const { taxi } = this;
    const pace = rush(this.hour);
    for (const { lane, queue } of this.lanes) {
      // Where your car is along this lane, if it is in the way there.
      let yours = null;
      if (taxi && Math.abs(taxi.y - lane.y) < 0.016) { const s = lane.nearest(taxi.x, taxi.z); const at = lane.at(s); if (Math.hypot(at.x - taxi.x, at.z - taxi.z) < 0.013) yours = s; }
      const n = queue.length;
      for (let k = 0; k < n; k += 1) {
        const car = queue[k];
        const next = queue[(k + 1) % n];
        const gap = n > 1 ? (((next.s - car.s) % lane.long) + lane.long) % lane.long - (next.long + car.long) / 2 : lane.long;
        let want = lane.speed * car.own * pace;
        want = Math.min(want, Math.max(0, (gap - 0.009) * 3.2));
        if (yours !== null) {
          const before = (((yours - car.s) % lane.long) + lane.long) % lane.long - (taxi.long + car.long) / 2;
          if (before < 0.07) {
            want = Math.min(want, Math.max(0, (before - 0.01) * 2.6));
            car.held += h;
            if (car.held > 1.6 && this.time > car.horn) { car.horn = this.time + 4 + this.random() * 5; car.held = 0; this.say('horn', { id: car.id }); }
          } else car.held = 0;
        }
        const was = car.v;
        car.v += clamp(want - car.v, -0.34 * h, 0.12 * h);
        car.brake += (clamp((was - car.v) / h / 0.12) - car.brake) * Math.min(1, h * 9);
        car.s = (car.s + car.v * h) % lane.long;
        this.settle(car, 1);
      }
    }
  }

  // --------------------------------------------------------------- the couriers

  moveCouriers(dt) {
    const { plan, ways, random } = this;
    for (const one of this.couriers) {
      if (!one.line) {
        one.wait -= dt;
        one.roll *= 1 - Math.min(1, dt * 4);
        one.pitch *= 1 - Math.min(1, dt * 4);
        if (one.wait > 0) continue;
        const taken = new Set([...this.couriers.map((other) => (other.to ?? other.at).id), ...this.waiting.map((who) => who.pad.id), this.job?.to?.id, this.taxi?.pad?.id, 'plaza']);
        const free = plan.pads.filter((pad) => !taken.has(pad.id));
        if (!free.length) { one.wait = 2; continue; }
        const to = free[Math.floor(random() * free.length)];
        const line = ways.between([one.x, one.y + 0.02, one.z], [to.x, to.y + 0.022, to.z]);
        if (!line) { one.wait = 3; continue; }
        one.to = to;
        one.line = [[one.x, one.y, one.z], ...line, [to.x, to.y + REST, to.z]];
        one.long = lengthOf(one.line);
        one.far = 0;
        one.v = 0;
        one.load = !one.load || random() < 0.4;
        break;      // One way looked for in a frame.
      }
      const left = one.long - one.far;
      const want = Math.min(0.12, 0.02 + left * 1.4, 0.02 + one.far * 1.6);
      one.v += clamp(want - one.v, -0.3 * dt, 0.12 * dt);
      one.far += one.v * dt;
      const at = along(one.line, one.far);
      const soon = along(one.line, one.far + 0.02);
      const [dx, dy, dz] = [soon[0] - at[0], soon[1] - at[1], soon[2] - at[2]];
      const flat = Math.hypot(dx, dz);
      if (flat > 0.004) { const turn = turnTo(one.way, Math.atan2(dx, dz)); one.way += turn * Math.min(1, dt * 5); one.roll += (clamp(-turn * 0.8, -0.5, 0.5) - one.roll) * Math.min(1, dt * 5); }
      one.pitch += (clamp(-dy * 6, -0.3, 0.3) - one.pitch) * Math.min(1, dt * 4);
      [one.x, one.y, one.z] = at;
      if (one.far >= one.long - 1e-4) { one.at = one.to; one.to = null; one.line = null; one.wait = 4 + random() * 12; }
    }
  }

  // -------------------------------------------------------------- the car you fly

  /** The controls of a car taken: `id` its number. */
  takeCar(id) {
    const car = this.cars[id];
    if (!car || car.mode !== 'lane') return false;
    if (this.taxi) this.leaveCar();
    const { queue } = this.lanes[car.lane.index];
    queue.splice(queue.indexOf(car), 1);
    const out = [Math.sin(car.way) * car.v, 0, Math.cos(car.way) * car.v];
    Object.assign(car, { mode: 'yours', move: out, ask: [0, 0, 0], pad: null, down: 0, jolt: 0, hit: 0, still: 0 });
    this.taxi = car;
    this.job = null;
    this.left = 0.8;
    this.say('taken', { id });
    return true;
  }

  /** Let go: it finds its own way back to its lane. */
  leaveCar() {
    const car = this.taxi;
    if (!car) return false;
    if (this.job?.state === 'aboard') this.putOut(this.job, false);
    if (this.job?.state === 'fetch') this.job = null;
    this.endShift(true);
    this.taxi = null;
    this.job = null;
    car.mode = 'home';
    car.pad = null;
    car.goal = car.lane.nearest(car.x, car.z);
    const to = car.lane.at(car.goal);
    const line = this.ways.between([car.x, car.y, car.z], [to.x, to.y, to.z]) ?? [[car.x, car.y, car.z], [to.x, to.y, to.z]];
    car.line = line;
    car.long2 = lengthOf(line);
    car.far = 0;
    car.v = 0.05;
    this.say('left', { id: car.id });
    return true;
  }

  goHome(car, dt) {
    car.v += clamp(0.12 - car.v, 0, 0.2 * dt);
    car.far += car.v * dt;
    const at = along(car.line, car.far);
    const soon = along(car.line, car.far + 0.015);
    if (Math.hypot(soon[0] - at[0], soon[2] - at[2]) > 0.002) { const turn = turnTo(car.way, Math.atan2(soon[0] - at[0], soon[2] - at[2])); car.way += turn * Math.min(1, dt * 5); }
    car.roll *= 1 - Math.min(1, dt * 4);
    [car.x, car.y, car.z] = at;
    if (car.far < car.long2 - 0.0005) return;
    // Into its lane where there is room; until then it waits beside it.
    const { queue, lane } = this.lanes[car.lane.index];
    const clear = queue.every((other) => { const d = Math.abs((((other.s - car.goal) % lane.long) + lane.long) % lane.long); return Math.min(d, lane.long - d) > (other.long + car.long) / 2 + 0.012; });
    if (!clear) return;
    car.s = car.goal;
    car.mode = 'lane';
    car.v = 0.03;
    car.line = null;
    queue.push(car);
    queue.sort((a, b) => a.s - b.s);
  }

  /** Which way it is asked to go, in the city's own axes: across, up and along, each up to 1. */
  fly(x, y, z) {
    if (!this.taxi) return;
    const long = Math.hypot(x, z);
    const k = long > 1 ? 1 / long : 1;
    this.taxi.ask = [x * k, clamp(y, -1, 1), z * k];
  }

  /** The pad a place is over, no higher than `up` above it. */
  padUnder(x, y, z, reach = PAD, up = 0.1) {
    let best = null;
    for (const pad of this.plan.pads) { const off = Math.hypot(x - pad.x, z - pad.z); const high = y - pad.y; if (off < reach && high > -0.004 && high < up && (!best || high < best.high)) best = { pad, off, high }; }
    return best;
  }

  flyTaxi(h) {
    const car = this.taxi;
    const { move, ask } = car;
    const pushed = Math.hypot(ask[0], ask[2]);
    // Standing on a pad: it lifts off when asked to climb, or pushed any way.
    if (car.pad) {
      car.down += h;
      car.still += h;
      move[0] = move[1] = move[2] = 0;
      car.pitch *= 1 - Math.min(1, h * 9);
      car.roll *= 1 - Math.min(1, h * 9);
      if ((ask[1] > 0.12 || pushed > 0.3) && !this.boarding()) { this.say('up', { id: car.id }); car.pad = null; car.lift = 0.45; car.down = 0; move[1] = 0.03; }
      return;
    }
    car.lift = Math.max(0, (car.lift ?? 0) - h);
    let want = [ask[0] * car.speed, ask[1] * car.climb, ask[2] * car.speed];
    if (car.lift > 0) want[1] = Math.max(want[1], 0.06);
    // Over a pad and let go: it lands itself.
    const over = this.padUnder(car.x, car.y, car.z, PAD * 1.25, 0.085);
    const landing = over && car.lift <= 0 && pushed < 0.16 && ask[1] < 0.12;
    if (landing) want = [clamp((over.pad.x - car.x) * 3.4, -0.05, 0.05), ask[1] < -0.12 ? Math.min(want[1], -0.03) : -clamp(0.014 + over.high * 0.9 * (over.off < 0.012 ? 1 : 0.15), 0.012, 0.07), clamp((over.pad.z - car.z) * 3.4, -0.05, 0.05)];
    car.landing = Boolean(landing);
    const before = [...move];
    for (let k = 0; k < 3; k += 1) move[k] += clamp((want[k] - move[k]) * Math.min(1, h * 7), -car.quick * h, car.quick * h);
    const pull = Math.hypot(...move.map((v, k) => v - before[k])) / h;
    this.shake(clamp((pull - 0.4) / 0.5) * h * 0.5);

    car.x += move[0] * h;
    car.y += move[1] * h;
    car.z += move[2] * h;
    this.touchWalls(car, h);
    this.touchCars(car);

    // The nose goes round to where it flies; it leans as it turns and as it pulls.
    const flat = Math.hypot(move[0], move[2]);
    if (flat > 0.012) { const turn = turnTo(car.way, Math.atan2(move[0], move[2])); const go = clamp(turn * Math.min(1, h * car.turn), -car.turn * h, car.turn * h); car.way += go; }
    const [s, c] = [Math.sin(car.way), Math.cos(car.way)];
    const [ax, az] = [(move[0] - before[0]) / h, (move[2] - before[2]) / h];
    car.roll += (clamp(-(ax * c - az * s) * 1.3, -0.62, 0.62) - car.roll) * Math.min(1, h * 6);
    car.pitch += (clamp(-(ax * s + az * c) * 0.7 + move[1] * 1.2, -0.4, 0.4) - car.pitch) * Math.min(1, h * 6);
    car.v = flat;

    // Down on a pad.
    if (over && move[1] <= 0.001 && car.y <= over.pad.y + REST + 0.0004 && over.off < PAD * 0.9) {
      const hard = -move[1];
      car.y = over.pad.y + REST;
      car.pad = over.pad;
      car.still = 0;
      car.down = 0;
      this.say('down', { id: car.id, pad: over.pad.id, hard });
      if (hard > 0.075) this.bump(0.25);
    }
  }

  touchWalls(car, h) {
    const { move } = car;
    const { d } = this.plan.apart(car.x, car.y, car.z, { pads: false });
    if (d < TOUCH) {
      const n = this.plan.away(car.x, car.y, car.z, { pads: false });
      const into = -(move[0] * n[0] + move[1] * n[1] + move[2] * n[2]);
      const deep = TOUCH - d;
      car.x += n[0] * deep;
      car.y += n[1] * deep;
      car.z += n[2] * deep;
      if (into > 0) for (let k = 0; k < 3; k += 1) move[k] += n[k] * into * 1.35;
      if (into > 0.035) this.bump(clamp(into / 0.2), [car.x - n[0] * TOUCH, car.y - n[1] * TOUCH, car.z - n[2] * TOUCH]);
    }
    // The pads from below and from the side.
    for (const pad of this.plan.pads) {
      const off = Math.hypot(car.x - pad.x, car.z - pad.z);
      const high = car.y - pad.y;
      if (off > PAD + 0.004 || high > REST || high < -0.011) continue;
      if (high > 0) { car.y = pad.y + REST; move[1] = Math.max(0, move[1]); continue; }
      if (off < PAD - 0.002) { car.y = pad.y - 0.0112; if (move[1] > 0.035) this.bump(0.3); move[1] = Math.min(0, move[1]); } else { const k = (PAD + 0.0042) / Math.max(1e-6, off); car.x = pad.x + (car.x - pad.x) * k; car.z = pad.z + (car.z - pad.z) * k; }
    }
    // The edge of the city's air.
    const [rx, rz] = CITY.reach;
    const soft = (v, most) => (Math.abs(v) > most ? -Math.sign(v) * (Math.abs(v) - most) * 14 : 0);
    move[0] += soft(car.x, rx) * h;
    move[2] += soft(car.z, rz) * h;
    move[1] += soft(Math.max(0, car.y), CITY.ceiling) * h;
    car.hit = Math.max(0, car.hit - h);
  }

  touchCars(car) {
    for (const other of this.cars) {
      if (other === car || other.mode === 'yours') continue;
      const [dx, dy, dz] = [car.x - other.x, car.y - other.y, car.z - other.z];
      const reach = (car.long + other.long) * 0.4;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach || Math.abs(dy) > 0.0085) continue;
      const d = Math.hypot(dx, dy * 1.8, dz);
      if (d > reach) continue;
      const n = d > 1e-6 ? [dx / d, (dy * 1.8) / d, dz / d] : [0, 1, 0];
      const { move } = car;
      const [ox, oz] = [Math.sin(other.way) * other.v, Math.cos(other.way) * other.v];
      const into = -((move[0] - ox) * n[0] + move[1] * n[1] + (move[2] - oz) * n[2]);
      car.x += n[0] * (reach - d);
      car.y += n[1] * (reach - d) * 0.5;
      car.z += n[2] * (reach - d);
      if (into > 0) for (let k = 0; k < 3; k += 1) move[k] += n[k] * into * 1.2;
      other.v *= 0.6;
      if (into > 0.03) { this.bump(clamp(into / 0.22), [car.x - n[0] * reach * 0.5, car.y, car.z - n[2] * reach * 0.5]); if (this.time > other.horn) { other.horn = this.time + 3; this.say('horn', { id: other.id }); } }
    }
  }

  bump(hard, at = null) {
    const car = this.taxi;
    if (car.hit > 0) return;
    car.hit = 0.5;
    this.say('bump', { id: car.id, hard, at: at ?? [car.x, car.y, car.z] });
    if (this.job?.state === 'aboard') { this.job.bumps += 1; this.shake(0.5 + hard); }
  }

  shake(much) { if (this.job?.state === 'aboard') this.job.shaken += much; }

  // ---------------------------------------------------------------- passengers

  /** Somebody new on a pad, waving. */
  someoneWaves(atOnce = false) {
    const { plan, random } = this;
    const taken = new Set([...this.waiting.map((who) => who.pad.id), this.job?.from?.id, this.job?.to?.id, ...this.couriers.map((one) => (one.to ?? one.at).id)]);
    const free = plan.pads.filter((pad) => !taken.has(pad.id));
    if (!free.length) return null;
    const pad = free[Math.floor(random() * free.length)];
    // Not far too near, nor a ride there is nothing to.
    const far = plan.pads.filter((other) => other !== pad && Math.hypot(other.x - pad.x, other.y - pad.y, other.z - pad.z) > 0.26);
    const to = far[Math.floor(random() * far.length)];
    const wishes = Object.keys(WISHES);
    const who = { name: NAMES[Math.floor(random() * NAMES.length)], look: Math.floor(random() * 9), pad, to, wish: wishes[Math.floor(random() * wishes.length)], side: random() * 6.28, out: atOnce ? 1 : 0, walk: 0 };
    this.waiting.push(who);
    return who;
  }

  /** The next one to fetch: the nearest who waves, or the next of them. */
  nextCall(another = false) {
    const car = this.taxi;
    if (!car || this.job?.state === 'aboard') return null;
    const not = another ? this.job?.who : null;
    const near = (who) => Math.hypot(who.pad.x - car.x, who.pad.y - car.y, who.pad.z - car.z);
    const choice = this.waiting.filter((who) => who !== not).sort((a, b) => near(a) - near(b))[0] ?? this.waiting[0];
    if (!choice) return null;
    this.job = { state: 'fetch', who: choice, from: choice.pad, to: choice.to, wish: choice.wish, seconds: 0, bumps: 0, shaken: 0, ring: false, high: false, board: 0 };
    this.line = null;
    this.say('call', { name: choice.name });
    return this.job;
  }

  boarding() { const { job, taxi } = this; return Boolean(job && taxi?.pad && ((job.state === 'fetch' && taxi.pad === job.from) || (job.state === 'aboard' && taxi.pad === job.to)) && job.board < BOARD_S); }

  people(h) {
    const { taxi } = this;
    for (const who of this.waiting) who.out = Math.min(1, who.out + h * 1.5);
    for (const who of this.gone) who.left -= h;
    this.gone = this.gone.filter((who) => who.left > 0);
    if (this.waiting.length < 3) { this.nextWave = (this.nextWave ?? 2.5) - h; if (this.nextWave <= 0) { this.nextWave = 2 + this.random() * 3; this.someoneWaves(); } }
    const { shift } = this;
    if (shift && !shift.over) {
      const was = shift.left;
      shift.left -= h;
      for (const mark of [30, 10, 3, 2, 1]) if (was > mark && shift.left <= mark) this.say('tick', { left: mark });
      if (shift.left <= 0 && !(this.job?.state === 'aboard' && shift.left > -LAST_RIDE_S)) this.endShift();
      else if (was > 0 && shift.left <= 0) this.say('lastRide');
    }
    if (!taxi) return;
    if (!this.job) { this.left -= h; if (this.left <= 0) this.nextCall(); return; }
    const { job } = this;
    if (job.state === 'fetch') {
      // Landed by somebody else who waves: they get in instead.
      const other = taxi.pad && taxi.pad !== job.from ? this.waiting.find((who) => who.pad === taxi.pad) : null;
      if (other) { Object.assign(job, { who: other, from: other.pad, to: other.to, wish: other.wish }); this.line = null; }
      if (taxi.pad === job.from) {
        job.board += h;
        job.who.walk = clamp(job.board / BOARD_S);
        if (job.board >= BOARD_S) {
          this.waiting.splice(this.waiting.indexOf(job.who), 1);
          Object.assign(job, { state: 'aboard', board: 0, seconds: 0 });
          const line = this.ways.between([job.from.x, job.from.y + 0.02, job.from.z], [job.to.x, job.to.y + 0.02, job.to.z]);
          job.long = lengthOf(line ?? [[job.from.x, job.from.y, job.from.z], [job.to.x, job.to.y, job.to.z]]);
          job.par = Math.round(5 + job.long / 0.085);
          this.line = null;
          this.say('aboard', { name: job.who.name });
        }
      } else { job.board = Math.max(0, job.board - h); job.who.walk = job.board / BOARD_S; }
      return;
    }
    if (job.state !== 'aboard') return;
    job.seconds += h;
    if (taxi.y > 0.61) { if (!job.high) this.say('high'); job.high = true; }
    this.lookThroughRing(taxi, job);
    if (taxi.pad === job.to) { job.board += h; if (job.board >= BOARD_S * 0.6) this.putOut(job, true); } else job.board = 0;
  }

  /** Flown through the Ring: from one side of it to the other, inside it. */
  lookThroughRing(car, job) {
    const { ring } = this.plan;
    const [c, s] = [Math.cos(ring.turn), Math.sin(ring.turn)];
    const [dx, dz] = [car.x - ring.x, car.z - ring.z];
    const side = dx * s + dz * c;
    const off = Math.hypot(dx * c - dz * s, car.y - ring.y);
    if (car.side !== undefined && car.side * side < 0 && off < RING.r - RING.thick * 0.5) { if (!job.ring) this.say('ring'); job.ring = true; }
    car.side = side;
  }

  /** The passenger gets out: at their stop, or (`there` false) wherever this is. */
  putOut(job, there) {
    const { who } = job;
    if (there) {
      const wished = { hurry: job.seconds <= job.par, gentle: job.bumps === 0 && job.shaken < 1.1, ring: job.ring, high: job.high }[job.wish];
      const smooth = job.bumps === 0;
      const stars = 1 + (wished ? 1 : 0) + (smooth ? 1 : 0);
      const fare = Math.round(4 + job.long * 22);
      const tip = wished ? Math.round(3 + fare * 0.35 + Math.max(0, job.par - job.seconds) * 0.15) : 0;
      Object.assign(job, { state: 'done', stars, wished, smooth, fare, tip });
      this.done = { name: who.name, to: job.to, from: job.from, wish: job.wish, wished, smooth, stars, fare, tip, seconds: job.seconds, par: job.par, bumps: job.bumps };
      if (this.shift && !this.shift.over) { this.shift.fares += 1; this.shift.earned += fare + tip; this.shift.stars += stars; }
      this.gone.push({ ...who, pad: job.to, left: 2.2, side: this.random() * 6.28 });
      this.say('paid', { ...this.done });
    } else this.say('putOut', { name: who.name });
    this.job = null;
    this.line = null;
    this.left = 1.6;
  }

  startShift() {
    if (!this.taxi) return false;
    this.shift = { left: SHIFT_S, fares: 0, earned: 0, stars: 0, over: false };
    this.say('shift');
    return true;
  }

  endShift(quietly = false) {
    const { shift } = this;
    if (!shift || shift.over) return;
    shift.over = true;
    shift.left = 0;
    if (quietly) this.shift = null;
    else this.say('shiftOver', { fares: shift.fares, earned: shift.earned, stars: shift.stars });
  }

  /** The way to where the job wants you, as arrows in the air; worked out again when you have left it. */
  guide() {
    const { job, taxi } = this;
    if (!job || !taxi || job.state === 'done') return [];
    const goal = job.state === 'fetch' ? job.from : job.to;
    if (taxi.pad === goal) return [];
    const here = [taxi.x, taxi.y, taxi.z];
    const end = [goal.x, goal.y + 0.024, goal.z];
    const stale = !this.line || this.line.goal !== goal;
    let off = Infinity;
    if (!stale) {
      // What is behind goes; how far the car is from the rest says whether to look again.
      const { places } = this.line;
      while (places.length > 1 && Math.hypot(...places[0].at.map((v, k) => v - here[k])) > Math.hypot(...places[1].at.map((v, k) => v - here[k])) - 0.006) places.shift();
      off = places.length ? Math.hypot(...places[0].at.map((v, k) => v - here[k])) : 0;
    }
    if (stale || (off > 0.06 && this.time - this.line.at > 0.7)) {
      const start = taxi.pad ? [taxi.x, taxi.y + 0.018, taxi.z] : here;
      const line = this.ways.clear(start, end) ? [start, end] : this.ways.between(start, end) ?? [start, end];
      this.line = { goal, at: this.time, places: every([...line, [goal.x, goal.y + 0.008, goal.z]], 0.024, 90) };
    }
    return this.line.places;
  }

  // ------------------------------------------------------------------ presses

  /** The car a line meets, or passes nearest: `{ car, off, far }`. */
  carAlong(origin, direction, within = 0.012) {
    let best = null;
    const wall = this.plan.along(origin, direction, { pads: false })?.far ?? Infinity;
    for (const car of this.cars) {
      if (car.mode === 'home') continue;
      const to = [car.x - origin[0], car.y - origin[1], car.z - origin[2]];
      const far = to[0] * direction[0] + to[1] * direction[1] + to[2] * direction[2];
      if (far <= 0 || far > wall + 0.004) continue;
      const off = Math.max(0, Math.hypot(...to.map((v, k) => v - direction[k] * far)) - car.long * 0.42);
      if (off < within && (!best || off < best.off - 0.001 || (off < best.off + 0.001 && far < best.far))) best = { car, off, far };
    }
    return best;
  }

  /** The tower a line meets, or null. */
  towerAlong(origin, direction) {
    const met = this.plan.along(origin, direction);
    const tower = met?.what?.tower ?? met?.what;
    return tower?.use ? { tower, at: met.at, far: met.far } : null;
  }

  open(id) {
    const tower = id === 'ring' ? this.plan.ring : this.plan.byId[id];
    if (!tower) return false;
    this.opened = { id, tower, share: 0, closing: false };
    this.say('open', { id });
    return true;
  }

  close() { if (this.opened && !this.opened.closing) { this.opened.closing = true; this.say('close', { id: this.opened.id }); return true; } return false; }

  state() {
    const { taxi, job } = this;
    return {
      time: this.time, hour: this.hour, passing: this.passing, dark: darkAt(this.hour), rain: this.rain, fog: this.fog, wet: this.wet,
      cars: this.cars.length, flying: this.cars.filter((car) => car.mode === 'lane').length,
      taxi: taxi ? { id: taxi.id, kind: taxi.kind, at: [taxi.x, taxi.y, taxi.z], way: taxi.way, move: [...taxi.move], pad: taxi.pad?.id ?? null, landing: Boolean(taxi.landing) } : null,
      job: job ? { state: job.state, name: job.who.name, from: job.from.id, to: job.to.id, wish: job.wish, seconds: job.seconds, par: job.par ?? null, bumps: job.bumps, shaken: job.shaken, ring: job.ring, high: job.high } : null,
      done: this.done ? { ...this.done, to: this.done.to.id, from: this.done.from.id } : null,
      waiting: this.waiting.map((who) => ({ name: who.name, pad: who.pad.id, to: who.to.id, wish: who.wish })),
      shift: this.shift ? { ...this.shift } : null, opened: this.opened ? { id: this.opened.id, share: this.opened.share, closing: this.opened.closing } : null,
    };
  }
}

/** A place `far` along a line of places. */
function along(line, far) {
  let left = Math.max(0, far);
  for (let i = 0; i < line.length - 1; i += 1) {
    const [a, b] = [line[i], line[i + 1]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (left <= long || i === line.length - 2) { const t = clamp(left / (long || 1)); return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
    left -= long;
  }
  return line[line.length - 1];
}

/**
 * Flies the car to where the job wants it, by the controls a person has: for
 * the tests, the start screen and the video. `steer()` gives what to ask.
 */
export class Pilot {
  constructor(city) { this.city = city; }

  steer(pace = 0.8) {
    const { city } = this;
    const { taxi, job } = city;
    if (!taxi || !job) return [0, 0, 0];
    const goal = job.state === 'fetch' ? job.from : job.to;
    if (taxi.pad === goal) return [0, 0, 0];
    if (taxi.pad) return [0, 1, 0];
    const over = Math.hypot(taxi.x - goal.x, taxi.z - goal.z);
    if (over < PAD * 0.7 && taxi.y - goal.y < 0.08 && taxi.y > goal.y) return [0, 0, 0];
    const places = city.guide();
    const aim = places[Math.min(places.length - 1, 1)]?.at ?? [goal.x, goal.y + 0.03, goal.z];
    const to = [aim[0] - taxi.x, aim[1] - taxi.y, aim[2] - taxi.z];
    const far = Math.hypot(...to) || 1;
    // Slower where it nears the pad and where the way bends.
    const later = places[Math.min(places.length - 1, 5)]?.at ?? aim;
    const on = [later[0] - aim[0], later[1] - aim[1], later[2] - aim[2]];
    const bend = Math.hypot(...on) > 1e-6 ? (to[0] * on[0] + to[1] * on[1] + to[2] * on[2]) / (far * Math.hypot(...on)) : 1;
    const speed = Math.min(pace, 0.12 + over * 4, lerp(0.3, 1, clamp(bend)));
    return [(to[0] / far) * speed, clamp((to[1] / far) * speed * 1.7, -1, 1), (to[2] / far) * speed];
  }
}

/** The fares flown, kept on the device. */
export class Ledger {
  constructor(storage, key = 'quar-highglass-log') {
    this.storage = storage;
    this.key = key;
    const kept = (() => { try { return JSON.parse(storage?.getItem(key) ?? 'null'); } catch { return null; } })();
    const number = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
    this.fares = number(kept?.fares);
    this.stars = number(kept?.stars);
    this.earned = number(kept?.earned);
    this.best = number(kept?.best);
  }

  note({ stars, fare, tip }) { this.fares += 1; this.stars += stars; this.earned += fare + tip; this.keep(); }

  /** A shift done: whether it is the best so far. */
  noteShift(earned) { const best = earned > this.best; if (best) { this.best = earned; this.keep(); } return best; }

  keep() { try { this.storage?.setItem(this.key, JSON.stringify({ fares: this.fares, stars: this.stars, earned: this.earned, best: this.best })); } catch { /* For this visit only. */ } }
}

/** How many are in a tower at an hour. */
export function peopleIn(tower, hour) {
  const h = hour % 24;
  const day = smoothstep(7, 9.5, h) * (1 - smoothstep(17.5, 19.5, h));
  const evening = smoothstep(17, 20, hour) * (1 - 0.4 * smoothstep(23.5, 26, hour));
  const by = { office: 6 * day + 0.4, flats: 1.4 + 2.6 * evening, hotel: 1.5 + 2.4 * evening, farm: 0.5, water: 5 * day + 2 * evening, books: 6 * day + 4 * evening, cars: 0.2, hall: 4 + 40 * evening }[tower.use] ?? 1;
  return Math.max(1, Math.round((tower.floors ?? 10) * by));
}
