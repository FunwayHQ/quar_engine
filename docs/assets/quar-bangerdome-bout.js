/**
 * Bangerdome's rules: eight vehicles in one arena, you and seven others.
 *
 * A derby has no weapons: they ram each other, a nose into a side does the
 * most, and the last one running wins. In a battle each has a trick of its
 * own and what it picks up (`quar-bangerdome-arms.js`); whoever is knocked
 * out is lowered in again, and the most knock-outs in the time win. A cup is
 * four rounds, one in each arena. Numbers only, no Three.js: Node runs a
 * bout in a few seconds.
 *
 * Places are the dome's (`quar-bangerdome-arenas.js`).
 */
import { BUILDS, G, KINDS, SMALL, between, cross, dot, drive, stand, standing, turned, vehicle } from './quar-bangerdome-drive.js?v=a152df3aa7';
import { ARENAS, CAR, FIND_BACK_S, Ground, ORDER, RING, outside, smooth } from './quar-bangerdome-arenas.js?v=5a186b8e65';
import { Arms, FINDS, TRICKS } from './quar-bangerdome-arms.js?v=536b4e19fe';

export { ARENAS, BUILDS, CAR, FINDS, Ground, KINDS, ORDER, RING, SMALL, TRICKS, outside, smooth, turned };

export const MODES = {
  derby: { name: 'Derby', words: 'No weapons. The last one running wins.', seconds: 80 },
  battle: { name: 'Battle', words: 'Tricks and weapons. The most knock-outs win.', seconds: 90 },
};
/** What each place in a round of the cup brings. */
export const PRIZES = [10, 8, 6, 5, 4, 3, 2, 1];
/** A cup: every arena once, derby and battle by turns. */
export const CUP = ORDER.map((arena, k) => ({ arena, mode: k % 2 ? 'battle' : 'derby' }));
/** The parts that come off, in the order they go. */
export const PANELS = ['bonnet', 'left', 'topper', 'right', 'bumper'];

const COUNTDOWN_S = 3;
const STEP = 1 / 120;
const LONGEST_FRAME_S = 0.25;
/** After the last knock: how long it still runs on, for the picture of it. */
const ENDS_S = 1.5;
/** How long a wreck burns before it is hoisted out, how long a hoist takes, how high it goes. */
const BURNS_S = 5;
export const HOIST_S = 1.7;
const HOIST_HIGH = 0.46;
const RIGHTS_S = 0.6;
/** Nobody can hurt one that was just put down. */
const SAFE_S = 1.6;
/** How fast anyone may be thrown up. */
const HIGHEST = 0.31;
/** Where dents are kept: this many on each. */
export const DENTS = 6;
const IDLE = { throttle: 0, steer: 0, nitro: false, fire: false, trick: false };

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export class Bout {
  /** `ground` an arena set up, `mode` 'derby' or 'battle', `yours` which of the nine you drive. */
  constructor(ground, { mode = 'derby', yours = 0, seed = 1 } = {}) {
    this.ground = ground;
    this.mode = mode;
    this.yours = yours;
    this.input = { ...IDLE };
    this.events = [];
    this.arms = new Arms(this);
    this.sits = null;
    this.reset(seed);
  }

  random() { this.dice = (this.dice * 16807) % 2147483647; return this.dice / 2147483647; }

  /** `sits` which of the nine sits this one out (never you), or left to chance. */
  reset(seed = this.seed, sits = null) {
    this.seed = seed;
    this.dice = (Math.abs(Math.floor(seed) * 7919) % 2147483646) + 1;
    for (let k = 0; k < 3; k += 1) this.random();
    this.phase = 'still';
    this.clock = 0;
    this.left = 0;
    this.lights = 0;
    this.ends = 0;
    this.hype = 0.2;
    this.ground.reset();
    this.arms.reset();
    const others = KINDS.map((_, k) => k).filter((k) => k !== this.yours);
    this.sits = sits !== null && sits !== this.yours ? sits : others[Math.floor(this.random() * others.length)];
    this.cars = KINDS.map((kind, id) => ({ kind, id })).filter(({ id }) => id !== this.sits).map(({ kind, id }) => vehicle(kind, id));
    this.you = this.by(this.yours);
    // Dealt round the arena.
    const places = this.ground.starts.map((_, k) => k);
    for (let k = places.length - 1; k > 0; k -= 1) { const j = Math.floor(this.random() * (k + 1)); [places[k], places[j]] = [places[j], places[k]]; }
    // Yours begins on the side of the one who watches.
    const front = places.reduce((best, k, i) => (this.ground.starts[k].z > this.ground.starts[places[best]].z ? i : best), 0);
    const mine = this.cars.indexOf(this.you);
    [places[front], places[mine]] = [places[mine], places[front]];
    this.cars.forEach((car, k) => this.fresh(car, this.ground.starts[places[k]]));
    this.lastOut = null;
    this.outs = 0;
    this.events.length = 0;
    this.stock();
    this.crane = this.ground.arena.crane ? { p: [...this.at(this.ground.arena.crane.reach[0], 0.2)], to: 0, for: 0, phase: 'roams', holds: null, seen: {} } : null;
    Object.assign(this.input, IDLE);
    this.rank();
  }

  at([x, z], high) { return [x, high, z]; }
  by(id) { return this.cars.find((car) => car.id === id) ?? null; }

  /** As new, at a place. */
  fresh(car, { x, z, turn }) {
    stand(car, this.ground, x, z, turn);
    Object.assign(car, {
      control: { ...IDLE }, mode: 'drive', harm: 0, lostParts: 0, dents: [], nitro: 0.6, burning: false, safe: 0, over: 0, rights: 0,
      out: null, outFor: 0, knocks: 0, points: car.points ?? 0, lastHit: null, item: null, uses: 0, rests: 3, slowed: 0, loose: 0, tangled: 0, soaked: 0, singed: 0,
      ...this.unarmed(), mind: { goal: 'hunt', on: null, until: 0, backing: 0, stuck: 0, way: null, wayAt: -9, side: 1, waits: 0.3 + this.random() * 0.6 },
    });
    car.points = 0;
    this.was = {};
  }

  unarmed() { return { gun: 0, mortar: null, steam: 0, hose: 0, wets: null, magnet: 0, punch: null, hook: null, plough: 0, whirls: 0, bounce: 0, had: [] }; }

  /** What lies about: in a derby nitro and spanners only. */
  stock() {
    for (const find of this.ground.finds) { find.what = this.deal(find); find.gone = 0; }
  }

  deal(find) {
    if (this.mode === 'derby') return find.id % 3 === 2 ? null : 'nitro';
    const pool = ['rockets', 'mines', 'gun', 'fireworks', 'oil', 'glove', 'magnet', 'rockets', 'glove', 'repair', 'nitro'];
    return pool[Math.floor(this.random() * pool.length)];
  }

  // ---------------------------------------------------------------- its course

  practise() { this.reset(this.seed); this.phase = 'practice'; }

  start(seed = this.seed + 1, sits = null) {
    this.reset(seed, sits);
    this.phase = 'countdown';
    this.left = COUNTDOWN_S;
    this.hype = 0.5;
  }

  tell(type, car, more = {}) { if (this.events.length < 400) this.events.push({ type, id: car === null ? null : typeof car === 'number' ? car : car.id, ...more }); }
  takeEvents() { return this.events.splice(0); }
  thrill(much) { this.hype = Math.min(1, this.hype + much); }
  /** Running, and to be hit; `also`: one that is itself safe may still act. */
  fair(car, also = false) { return car.out === null && ['drive', 'air', 'held'].includes(car.mode) && (also || car.safe <= 0); }
  get seconds() { return MODES[this.mode].seconds; }
  get running() { return this.cars.filter((car) => car.out === null); }

  rank() {
    const derby = this.mode === 'derby';
    this.order = [...this.cars].sort((a, b) => (derby ? (a.out === null ? 0 : 1) - (b.out === null ? 0 : 1) || (a.out === null ? a.harm - b.harm : b.out - a.out) : b.knocks - a.knocks || b.points - a.points) || a.id - b.id);
    // (While a derby runs those still in it stand by what they have done.)
    if (derby && this.phase !== 'over') this.order.sort((a, b) => (a.out === null && b.out === null ? b.points - a.points : 0));
    this.order.forEach((car, k) => { car.place = k + 1; });
  }

  step(dt) {
    if (this.phase === 'still' || this.phase === 'over') return;
    let left = Math.min(dt, LONGEST_FRAME_S);
    while (left > 1e-9 && this.phase !== 'over') { const h = Math.min(STEP, left); this.tick(h); left -= h; }
  }

  tick(h) {
    const { ground, cars } = this;
    if (this.phase === 'countdown') {
      this.left -= h;
      const lights = Math.min(3, Math.floor(COUNTDOWN_S - this.left) + 1);
      if (lights > this.lights && this.left > 0) { this.lights = lights; this.tell('light', null, { n: lights }); }
      if (this.left <= 0) { this.phase = 'on'; this.clock = 0; this.tell('go', null); this.thrill(0.3); }
    } else this.clock += h;
    this.hype = Math.max(0.12, this.hype - h * 0.1);
    if (ground.arena.lava && ['on', 'ending'].includes(this.phase)) ground.lava = ground.arena.lava(Math.min(this.clock, this.seconds), this.seconds);
    for (const slick of ground.slicks) slick.left -= h;
    if (ground.slicks.some((one) => one.left <= 0)) ground.slicks = ground.slicks.filter((one) => one.left > 0);

    for (const car of cars) {
      if (car.out !== null) Object.assign(car.control, IDLE);
      else if (this.phase === 'countdown') Object.assign(car.control, IDLE, car === this.you ? { steer: this.input.steer } : null);
      else if (car === this.you && !this.autopilot) Object.assign(car.control, this.input);
      else this.think(car, h);
      this.go(car, h);
    }
    this.meet();
    for (const thing of ground.things) this.stir(thing, h);
    if (this.crane) this.swing(h);
    // However hard it was hit, nobody flies higher than the front row.
    for (const car of cars) if (car.v[1] > HIGHEST) car.v[1] = HIGHEST;
    if (this.mode === 'battle' || this.phase === 'practice') this.arms.tick(h);
    for (const find of ground.finds) this.offer(find, h);
    this.rank();
    this.judge(h);
  }

  /** Is it over? */
  judge(h) {
    if (this.phase === 'ending') {
      this.ends -= h;
      if (this.ends <= 0) { this.phase = 'over'; this.rank(); this.tell('over', this.order[0].id); }
      return;
    }
    if (this.phase !== 'on') return;
    const end = () => { this.phase = 'ending'; this.ends = ENDS_S; this.tell('won', this.order[0].id, { place: 1 }); this.thrill(0.8); };
    if (this.mode === 'derby') {
      const { running } = this;
      if (!this.twice && this.clock > this.seconds) { this.twice = true; this.tell('twice', null); }
      if (running.length <= 1) end();
      else if (this.clock > this.seconds + 45) {
        // Long enough: whoever is best off.
        for (const car of [...running].sort((a, b) => b.harm - a.harm).slice(0, -1)) this.knock(car, 'time');
        end();
      }
    } else {
      const left = this.seconds - this.clock;
      if (left <= 10 && Math.ceil(left) !== Math.ceil(left + h) && left > 0) this.tell('last', null, { n: Math.ceil(left) });
      if (left <= 0) end();
    }
  }

  /** You are out of a derby and do not want to watch the rest: settled as they stand. */
  settle() {
    if (this.phase !== 'on') return;
    for (const car of [...this.running].sort((a, b) => b.harm - a.harm).slice(0, -1)) { this.outs += 1; car.out = this.outs; car.lastHit = null; }
    this.phase = 'over';
    this.rank();
    this.tell('over', this.order[0].id);
  }

  // ---------------------------------------------------------------- one vehicle

  go(car, h) {
    const { ground } = this;
    for (const name of ['slowed', 'loose', 'tangled', 'soaked', 'singed', 'safe']) if (car[name] > 0) car[name] = Math.max(0, car[name] - h);
    if (car.mode === 'hoisted') { this.hoisted(car, h); return; }
    if (car.mode === 'righting') { this.right(car, h); return; }
    if (car.mode === 'held' || car.mode === 'gone') return;
    const { control } = car;
    // Pressed, not held: a weapon and a trick go off once for each press.
    if (car.out === null && this.phase !== 'countdown') {
      if (control.fire && !car.fired) this.arms.use(car);
      if (control.trick && !car.tricked && (this.mode === 'battle' || this.phase === 'practice')) this.arms.trick(car);
    }
    car.fired = control.fire;
    car.tricked = control.trick;
    car.burning = control.nitro && car.nitro > 0 && control.throttle > 0.2 && car.out === null && this.phase !== 'countdown';
    car.nitro = clamp(car.nitro + (car.burning ? -0.42 : 0.035) * h, 0, 1);
    const plough = car.plough > 0 ? 1.45 : 1, whirl = car.whirls > 0 ? 1.15 : 1;
    const slow = (1 - 0.12 * car.harm) * (car.pace ?? 1) * (car.tangled > 0 ? 0.42 : 1) * (car.slowed > 0 ? 0.6 : 1) * plough * whirl;
    const asked = car.tangled > 0 ? { ...control, steer: control.steer * 0.35 } : control;
    const { lies, thud } = drive(car, ground, h, {
      control: { ...asked, nitro: car.burning }, slow, still: this.phase === 'countdown', grip: car.out !== null ? 0.5 : car.loose > 0 ? 0.3 : 1,
      crush: (wreck, force) => this.crush(car, wreck, force, h),
    });
    if (car.out === null && thud > 0.13 && lies) this.hurt(car, thud * 9, { by: null, how: 'fall', at: car.p });
    this.held(car);
    this.over(car, lies, h);
    if (ground.lava !== null) this.scorch(car, h);
    if (ground.id === 'deck') this.fell(car, h);
    if (car.out !== null) {
      car.outFor += h;
      if (car.outFor > BURNS_S || (car.outFor > 2.2 && this.mode === 'battle')) this.hoist(car, null);
    }
  }

  crush(car, wreck, force, h) {
    const was = wreck.crush;
    wreck.crush = Math.min(1, was + Math.max(0, force - 0.06) * h * 26);
    if (was < 0.35 && wreck.crush >= 0.35) { this.tell('crush', car, { car: wreck.id, at: [wreck.x, wreck.floor + CAR.high * 0.6, wreck.z] }); car.points += 5; this.thrill(0.04); }
  }

  /** What holds it in: the wall round it, upright sides, what stands fast, the old cars where its wheels are too small to climb them. */
  held(car) {
    const { ground } = this;
    const ahead = turned(car.q, [1, 0, 0]);
    const { balls, ball } = car.build;
    const off = (x, z, nx, nz, deep, along, by, hard = 0.32) => {
      // n points out of the vehicle, into what it met.
      car.p[0] -= nx * deep;
      car.p[2] -= nz * deep;
      const into = car.v[0] * nx + car.v[2] * nz;
      if (into <= 0) return;
      car.v[0] -= nx * into * (1 + hard);
      car.v[2] -= nz * into * (1 + hard);
      car.w[1] += (ahead[0] * nz - ahead[2] * nx) * along * -into * 240;
      if (into > 0.09) {
        this.tell('wall', car, { strength: into, at: [x + nx * ball, car.p[1], z + nz * ball] });
        if (car.out === null) this.hurt(car, into * 9, { by: null, how: 'wall', at: [x + nx * ball, car.p[1], z + nz * ball] });
      }
    };
    for (const along of balls) {
      const [x, z] = [car.p[0] + ahead[0] * along, car.p[2] + ahead[2] * along];
      const { by, nx, nz } = outside(x, z);
      if (by + ball > 0) off(x, z, nx, nz, by + ball, along, 'wall');
      for (const one of ground.cliffs) {
        const y = car.p[1] + ahead[1] * along;
        if (y > one.top + car.build.middle * 0.55 || y < one.foot - 0.01) continue;
        const [dx, dz] = [x - one.ax, z - one.az];
        const on = dx * one.tx + dz * one.tz;
        if (on < -ball * 0.4 || on > one.long + ball * 0.4) continue;
        const far = dx * one.nx + dz * one.nz;
        if (far > ball * 0.94 || far < -ball * 1.1) continue;
        off(x, z, -one.nx, -one.nz, ball * 0.94 - far, along, 'cliff');
      }
      if (car.build.wheels[0].r <= 0.012) for (const wreck of ground.cars) {
        const [dx, dz] = [x - wreck.x, z - wreck.z];
        if (Math.abs(dx) > 0.05 || Math.abs(dz) > 0.05 || car.p[1] - wreck.floor > 0.03) continue;
        const [a, b] = [dx * wreck.cos - dz * wreck.sin, dx * wreck.sin + dz * wreck.cos];
        const [ca, cb] = [clamp(a, -CAR.long, CAR.long), clamp(b, -CAR.wide, CAR.wide)];
        const [ea, eb] = [a - ca, b - cb], far = Math.hypot(ea, eb);
        if (far >= ball * 0.9 || far < 1e-5) continue;
        // Back into the dome's own axes.
        const [nx2, nz2] = [(ea * wreck.cos + eb * wreck.sin) / far, (-ea * wreck.sin + eb * wreck.cos) / far];
        off(x, z, -nx2, -nz2, ball * 0.9 - far, along, 'wreck');
        wreck.crush = Math.min(0.5, wreck.crush + Math.abs(car.speed) * 0.02);
      }
    }
    for (const thing of ground.things) this.met(car, ahead, thing);
  }

  /** A vehicle and something that stands about. */
  met(car, ahead, thing) {
    if (thing.state === 'gone' || thing.state === 'falls' || thing.state === 'lies') return;
    const { what } = thing;
    const [dx, dz] = [thing.x - car.p[0], thing.z - car.p[2]];
    const { wide = 0 } = what;
    const reach = car.build.long / 2 + what.r + wide;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach || car.p[1] - car.build.middle > thing.y + what.high || car.p[1] + car.build.middle < thing.y) return;
    const { balls, ball } = car.build;
    for (const along of balls) {
      let [x, z] = [thing.x - car.p[0] - ahead[0] * along, thing.z - car.p[2] - ahead[2] * along];
      // (A long one, by the nearest place along it.)
      if (wide) { const [tx, tz] = [Math.cos(thing.turn), -Math.sin(thing.turn)], on = clamp(-(x * tx + z * tz), -wide, wide); x += tx * on; z += tz * on; }
      const far = Math.hypot(x, z) || 1e-6, deep = ball + what.r - far;
      if (deep <= 0) continue;
      const [nx, nz] = [x / far, z / far];
      const into = (car.v[0] - thing.v[0]) * nx + (car.v[2] - thing.v[2]) * nz;
      if (what.holds) {
        // It stands until it is hit hard enough; until then it is a wall.
        const blow = into * Math.sqrt(car.kind.heavy);
        if (blow > what.holds) {
          thing.took += what.breaks && blow > what.breaks ? what.wears : 1;
          this.tell('knocked', car, { thing: thing.id, what: thing.type, strength: into, at: [thing.x, thing.y + what.high * 0.4, thing.z], way: [nx, nz] });
          if (thing.took >= (what.takes ?? what.wears ?? 1)) { this.topple(thing, [nx, nz], car.id); if (!what.takes) { car.v[0] -= nx * into * 0.12; car.v[2] -= nz * into * 0.12; return; } }
        }
        car.p[0] -= nx * deep;
        car.p[2] -= nz * deep;
        if (into > 0) {
          car.v[0] -= nx * into * 1.3;
          car.v[2] -= nz * into * 1.3;
          if (what.takes && into > 0.09 && car.out === null) this.hurt(car, into * 9, { by: null, how: 'wall', at: [thing.x - nx * what.r, car.p[1], thing.z - nz * what.r] });
        }
        return;
      }
      // Loose: off it goes.
      thing.state = 'rolls';
      thing.x += nx * deep;
      thing.z += nz * deep;
      if (into <= 0) return;
      const share = what.heavy / (what.heavy + car.kind.heavy);
      car.v[0] -= nx * into * share * 1.3;
      car.v[2] -= nz * into * share * 1.3;
      const go = into * (1 - share) * 1.35;
      thing.v[0] += nx * go;
      thing.v[2] += nz * go;
      thing.v[1] += Math.min(0.24, go * 0.55);
      thing.roll = [nz * go * 90, (this.random() - 0.5) * 20, -nx * go * 90];
      if (into > 0.05) this.tell('knocked', car, { thing: thing.id, what: thing.type, strength: into, at: [thing.x, thing.y + what.high * 0.4, thing.z], way: [nx, nz] });
      return;
    }
  }

  topple(thing, way, by) {
    if (thing.what.bursts) {
      thing.state = 'gone';
      thing.for = 0;
      this.tell('smashed', by, { thing: thing.id, what: thing.type, at: [thing.x, thing.y, thing.z], way });
      if (thing.type === 'fountain') this.spill('water', thing.x, thing.z, 0.085, 999, null);
      return;
    }
    Object.assign(thing, { state: 'falls', way, lean: 0, leans: thing.what.takes ? 0.12 : 1.2, by });
    this.tell('topples', by, { thing: thing.id, what: thing.type, at: [thing.x, thing.y, thing.z], way });
  }

  /** What stands about, in every step: it rolls, or falls over. */
  stir(thing, h) {
    // Barriers are put up again, once nobody is there.
    if (thing.state === 'gone' && thing.what.back) {
      thing.for += h;
      if (thing.for > thing.what.back && !this.cars.some((car) => car.mode !== 'gone' && Math.hypot(car.p[0] - thing.x, car.p[2] - thing.z) < 0.09)) Object.assign(thing, { state: 'stands', took: 0 });
      return;
    }
    if (thing.state === 'falls') {
      thing.leans += Math.sin(thing.lean + 0.04) * (thing.what.takes ? 9 : 60) * h;
      thing.lean += thing.leans * h;
      if (thing.lean < Math.PI / 2) return;
      thing.lean = Math.PI / 2;
      thing.state = thing.what.takes ? 'gone' : 'lies';
      thing.for = 0;
      this.tell('fallen', thing.by, { thing: thing.id, what: thing.type, at: [thing.x, thing.y, thing.z], way: thing.way });
      // Onto whoever is under it.
      for (const car of this.cars) {
        if (!this.fair(car)) continue;
        const [dx, dz] = [car.p[0] - thing.x, car.p[2] - thing.z];
        const on = dx * thing.way[0] + dz * thing.way[1], aside = Math.abs(dx * thing.way[1] - dz * thing.way[0]);
        if (on < 0 || on > thing.what.high + 0.02 || aside > thing.what.r + car.build.wide / 2) continue;
        this.hurt(car, thing.what.takes ? 55 : 4, { by: thing.by === car.id ? null : thing.by, how: thing.type, at: car.p });
        car.v[1] = Math.min(car.v[1], -0.2);
      }
      if (thing.what.takes) this.shake([thing.x + thing.way[0] * 0.08, 0, thing.z + thing.way[1] * 0.08], 0.2, 0.5);
      return;
    }
    if (thing.state !== 'rolls') return;
    const { ground } = this;
    const { r } = thing.what;
    const [x, y, z] = [thing.x, thing.y, thing.z];
    thing.v[1] -= G * h;
    thing.x += thing.v[0] * h; thing.y += thing.v[1] * h; thing.z += thing.v[2] * h;
    const floor = ground.heightAt(thing.x, thing.z);
    // Against an upright side: back.
    if (floor > thing.y + 0.012) { thing.x = x; thing.z = z; thing.v[0] *= -0.4; thing.v[2] *= -0.4; return; }
    const wall = outside(thing.x, thing.z);
    if (wall.by + r > 0) { thing.x -= wall.nx * (wall.by + r); thing.z -= wall.nz * (wall.by + r); const into = thing.v[0] * wall.nx + thing.v[2] * wall.nz; if (into > 0) { thing.v[0] -= wall.nx * into * 1.5; thing.v[2] -= wall.nz * into * 1.5; } }
    if (thing.y <= floor) {
      thing.y = floor;
      thing.v[1] = thing.v[1] < -0.06 ? thing.v[1] * -0.35 : 0;
      const n = ground.facing(thing.x, thing.z), rubs = Math.exp(-1.7 * h);
      thing.v[0] = (thing.v[0] + n[0] * G * h) * rubs;
      thing.v[2] = (thing.v[2] + n[2] * G * h) * rubs;
      const f = Math.min(1, h * 14);
      thing.roll = [thing.roll[0] + (thing.v[2] / r - thing.roll[0]) * f, thing.roll[1] * (1 - f * 0.4), thing.roll[2] + (-thing.v[0] / r - thing.roll[2]) * f];
      if (Math.hypot(thing.v[0], thing.v[2]) < 0.006 && Math.abs(thing.v[1]) < 0.01) { thing.state = 'stands'; thing.v = [0, 0, 0]; thing.roll = [0, 0, 0]; }
    }
    // Under the lava it is gone.
    if (ground.lava !== null && thing.y + r * 0.6 < ground.lava) { thing.state = 'gone'; this.tell('sinks', null, { thing: thing.id, at: [thing.x, ground.lava, thing.z] }); return; }
    const [a, b, c] = thing.roll.map((v) => v * h * 0.5), [q0, q1, q2, q3] = thing.q;
    const q = [q0 + a * q3 + b * q2 - c * q1, q1 + b * q3 + c * q0 - a * q2, q2 + c * q3 + a * q1 - b * q0, q3 - a * q0 - b * q1 - c * q2];
    const l = Math.hypot(...q);
    thing.q = q.map((v) => v / l);
    void y;
  }

  /** Loose things near a blast are thrown; what stands there may fall. */
  shake(p, reach, push) {
    for (const thing of this.ground.things) {
      const [dx, dz] = [thing.x - p[0], thing.z - p[2]], far = Math.hypot(dx, dz);
      if (far > reach || thing.state === 'gone' || thing.state === 'falls' || thing.state === 'lies') continue;
      const way = far > 1e-4 ? [dx / far, dz / far] : [1, 0], much = push * (1 - far / reach);
      if (thing.what.holds) { if (much > thing.what.holds * 1.4) { thing.took += 1; if (thing.took >= (thing.what.takes ?? thing.what.wears ?? 1)) this.topple(thing, way, null); } continue; }
      thing.state = 'rolls';
      thing.v[0] += way[0] * much; thing.v[2] += way[1] * much; thing.v[1] += much * 0.7;
      thing.roll = [way[1] * much * 60, 0, -way[0] * much * 60];
    }
  }

  spill(kind, x, z, r, lasts, by) {
    if (!this.ground.safe(x, z) && kind !== 'water') return;
    this.ground.slicks.push({ kind, x, z, r, left: lasts, lasts, by, y: this.ground.heightAt(x, z) });
    if (this.ground.slicks.length > 24) this.ground.slicks.shift();
    this.tell('spill', by, { kind, at: [x, this.ground.heightAt(x, z), z], r });
  }

  /** Something small that flies has hit the wall, a tower, the side of a deck. */
  blocked(p) {
    if (outside(p[0], p[2]).by > -0.004) return true;
    if (this.ground.heightAt(p[0], p[2]) > p[1] + 0.004) return true;
    for (const thing of this.ground.things) if (thing.what.takes && thing.state === 'stands' && p[1] < thing.y + thing.what.high && Math.hypot(p[0] - thing.x, p[2] - thing.z) < thing.what.r) return true;
    return false;
  }

  // ---------------------------------------------------------------- one against another

  meet() {
    const { cars } = this;
    for (let i = 0; i < cars.length; i += 1) for (let j = i + 1; j < cars.length; j += 1) {
      const [a, b] = [cars[i], cars[j]];
      if (['hoisted', 'righting', 'held', 'gone'].includes(a.mode) || ['hoisted', 'righting', 'held', 'gone'].includes(b.mode)) continue;
      const near = (a.build.long + b.build.long) / 2 + 0.01;
      if (Math.abs(a.p[0] - b.p[0]) > near || Math.abs(a.p[2] - b.p[2]) > near || Math.abs(a.p[1] - b.p[1]) > (a.build.high + b.build.high) * 0.55) continue;
      const [fa, fb] = [turned(a.q, [1, 0, 0]), turned(b.q, [1, 0, 0])];
      const wide = a.build.ball + b.build.ball;
      // The deepest of their balls against each other: one knock, not five.
      let hit = null;
      for (const ka of a.build.balls) for (const kb of b.build.balls) {
        const n = [b.p[0] + fb[0] * kb - a.p[0] - fa[0] * ka, (b.p[1] + fb[1] * kb - a.p[1] - fa[1] * ka) * 0.5, b.p[2] + fb[2] * kb - a.p[2] - fa[2] * ka];
        const deep = wide - Math.hypot(...n);
        if (deep > 0 && (!hit || deep > hit.deep)) hit = { deep, n, ka, kb };
      }
      if (hit) this.bang(a, b, fa, fb, hit);
    }
  }

  bang(a, b, fa, fb, { deep, n, ka, kb }) {
    const far = Math.hypot(...n) || 1e-6;
    for (let k = 0; k < 3; k += 1) n[k] /= far;
    const [ha, hb] = [a.kind.heavy, b.kind.heavy];
    const share = hb / (ha + hb);
    for (let k = 0; k < 3; k += 1) { a.p[k] -= n[k] * deep * share * 0.6; b.p[k] += n[k] * deep * (1 - share) * 0.6; }
    const [into, ofA] = [dot([0, 1, 2].map((k) => a.v[k] - b.v[k]), n), dot(a.v, n)];
    if (into <= 0) return;
    const blow = into * 1.32 * ((ha * hb) / (ha + hb));
    for (let k = 0; k < 3; k += 1) { a.v[k] -= (n[k] * blow) / ha; b.v[k] += (n[k] * blow) / hb; }
    const spin = (car, f, along, sign) => {
      car.w[1] += (f[2] * n[0] - f[0] * n[2]) * along * blow * 125 * sign * (0.0006 / car.build.turns[1]) / car.kind.heavy;
      // Hit in its side it rocks, and may go over.
      const s = turned(car.q, [0, 0, 1]);
      const aside = (n[0] * s[0] + n[2] * s[2]) * sign * (blow / car.kind.heavy);
      const over = aside * 17;
      for (let k = 0; k < 3; k += 1) car.w[k] += f[k] * over;
      car.v[1] += Math.abs(aside) * 0.2;
    };
    spin(a, fa, ka, -1);
    spin(b, fb, kb, 1);
    if (into < 0.045) return;
    const at = [0, 1, 2].map((k) => a.p[k] + fa[k] * ka + n[k] * a.build.ball);
    this.tell('bang', a, { other: b.id, strength: into, at });
    this.thrill(into * 0.35);
    // Who ran into whom, and with what: a nose takes little, a side a lot.
    const [ramA, ramB] = [Math.max(0, ofA), Math.max(0, ofA - into > 0 ? 0 : into - ofA)];
    const byA = ramA / (ramA + ramB || 1);
    const zone = (car, f, sign) => { const on = (f[0] * n[0] + f[2] * n[2]) * sign; return on > 0.75 ? 0.42 : on < -0.75 ? 0.85 : 1.12; };
    const much = (this.mode === 'derby' ? 15.5 : 12) * (into - 0.04) * (this.twice ? 2 : 1);
    const harmB = much * ((2 * ha) / (ha + hb)) * (a.kind.bite ?? 1) * zone(b, fb, -1) * (0.3 + 0.7 * byA);
    const harmA = much * ((2 * hb) / (ha + hb)) * (b.kind.bite ?? 1) * zone(a, fa, 1) * (0.3 + 0.7 * (1 - byA));
    if (this.fair(a)) this.hurt(a, harmA, { by: b.out === null ? b.id : null, how: 'bang', at, way: n.map((v) => -v) });
    if (this.fair(b)) this.hurt(b, harmB, { by: a.out === null ? a.id : null, how: 'bang', at, way: n });
    for (const [car, given, share2] of [[a, harmB, byA], [b, harmA, 1 - byA]]) if (car.out === null) { car.points += Math.round(given * share2); car.nitro = Math.min(1, car.nitro + given * share2 * 0.022); }
  }

  /** Harmed by `much` points: `by` whom (or nobody), `how`, `at` where; `way` it was pushed, for the dent. */
  hurt(car, much, { by = null, how, at, way = null, soft = false }) {
    if (this.phase === 'countdown' || this.phase === 'still' || car.out !== null || car.safe > 0) return;
    if (this.phase === 'practice') much *= 0.25;
    const share = much / car.kind.tough;
    car.harm += share;
    if (by !== null && by !== car.id) car.lastHit = { by, how, clock: this.clock };
    if (!soft && share > 0.02) this.dent(car, at, way, share);
    if (this.phase === 'practice') car.harm = Math.min(car.harm, 0.55);
    while (car.lostParts < PANELS.length && car.harm > 0.17 * (car.lostParts + 1)) {
      this.tell('panel', car, { panel: PANELS[car.lostParts], at: [...car.p] });
      car.lostParts += 1;
      this.thrill(0.05);
    }
    if (car.harm >= 1) this.knock(car, how);
  }

  /** A dent: kept in the vehicle's own metres as large as the real thing, `[x, y, z, deep]` and which way in. */
  dent(car, at, way, share) {
    const back = [-car.q[0], -car.q[1], -car.q[2], car.q[3]];
    const place = turned(back, at.map((v, k) => v - car.p[k]));
    const { long, wide, high, middle } = car.build;
    const p = [clamp(place[0], -long / 2, long / 2), clamp(place[1], -middle * 0.4, high - middle), clamp(place[2], -wide / 2, wide / 2)];
    const inward = way ? turned(back, way) : p.map((v) => -v);
    const l = Math.hypot(...inward) || 1;
    car.dents.push({ p, way: inward.map((v) => v / l), deep: clamp(share * 2.6, 0.12, 0.5) });
    // The oldest shallow one is beaten out.
    if (car.dents.length > DENTS) { let least = 0; car.dents.forEach((one, k) => { if (k < car.dents.length - 1 && one.deep < car.dents[least].deep) least = k; }); car.dents.splice(least, 1); }
  }

  /** Out. */
  knock(car, how) {
    this.outs += 1;
    const last = car.lastHit && this.clock - car.lastHit.clock < 5 ? car.lastHit : null;
    const killer = last ? this.by(last.by) : null;
    Object.assign(car, { out: this.outs, outFor: 0, harm: 1, ...this.unarmed(), item: null, uses: 0, burning: false, tangled: 0 });
    car.v[1] += 0.26;
    const t = this.random() * Math.PI * 2;
    car.w[0] += Math.cos(t) * 5; car.w[2] += Math.sin(t) * 5;
    if (killer) { killer.knocks += 1; killer.points += 50; }
    this.lastOut = { id: car.id, by: killer?.id ?? null, how: killer ? last.how : how, clock: this.clock };
    this.tell('out', car, { by: killer?.id ?? null, how: killer ? last.how : how, at: [...car.p], left: this.running.length });
    this.thrill(0.5);
    this.shake(car.p, 0.09, 0.3);
  }

  // ---------------------------------------------------------------- over, up and down

  /** On its side or its roof: it hops back onto its wheels, the small van at once. */
  over(car, lies, h) {
    car.mode = car.mode === 'held' ? 'held' : car.airborne > 0.1 ? 'air' : 'drive';
    if (car.out !== null) return;
    if (car.tilt < 0.4 && lies) {
      if (!car.over) this.tell('roof', car, { at: [...car.p] });
      car.over += h;
      const slow = Math.hypot(...car.v) < 0.06;
      if (car.over > (car.kind.id === 'van' ? 0.35 : slow ? 0.7 : 1.5)) {
        const f = turned(car.q, [1, 0, 0]);
        const n = this.ground.facing(car.p[0], car.p[2], 0.02);
        car.from = { p: [...car.p], q: [...car.q] };
        car.goes = { p: [car.p[0], this.ground.heightAt(car.p[0], car.p[2]) + car.build.middle + 0.001, car.p[2]], q: standing(Math.hypot(f[0], f[2]) > 0.2 ? [f[0], 0, f[2]] : [1, 0, 0], n) };
        car.mode = 'righting';
        car.rights = 0;
        this.tell('right', car, { at: [...car.p] });
      }
    } else if (car.tilt > 0.6) car.over = 0;
  }

  right(car, h) {
    car.rights += h;
    const t = Math.min(1, car.rights / RIGHTS_S), e = smooth(0, 1, t);
    car.p = car.from.p.map((v, k) => v + (car.goes.p[k] - v) * e + (k === 1 ? Math.sin(t * Math.PI) * 0.03 : 0));
    car.q = between(car.from.q, car.goes.q, e);
    car.v = [0, 0, 0];
    car.w = [0, 0, 0];
    if (t >= 1) Object.assign(car, { mode: 'drive', over: 0 });
  }

  /** Up on a cable from the dome's top: out for good (`null`), or down again at a place. */
  hoist(car, to) {
    Object.assign(car, { mode: 'hoisted', rights: 0, from: { p: [...car.p], q: [...car.q] }, goes: to, burning: false, ...this.unarmed() });
    this.tell('hoist', car, { at: [...car.p], down: Boolean(to) });
  }

  hoisted(car, h) {
    car.rights += h;
    const t = Math.min(1, car.rights / HOIST_S);
    car.v = [0, 0, 0];
    car.w = [0, 0, 0];
    for (const wheel of car.wheels) { wheel.on = false; wheel.give *= 1 - Math.min(1, h * 8); }
    const level = standing([1, 0, 0], [0, 1, 0]);
    if (!car.goes) {
      car.p = [car.from.p[0], car.from.p[1] + (HOIST_HIGH - car.from.p[1]) * smooth(0, 1, t), car.from.p[2]];
      car.q = between(car.from.q, level, smooth(0, 0.4, t));
      if (t < 1) return;
      if (this.mode === 'derby' || !['on', 'practice'].includes(this.phase)) { car.mode = 'gone'; return; }
      // A battle goes on: down again as new, where nobody is.
      const spot = this.spot();
      const { points, knocks } = car;
      this.fresh(car, spot);
      Object.assign(car, { points, knocks });
      car.goes = spot;
      car.from = { p: [spot.x, HOIST_HIGH, spot.z], q: [...car.q] };
      Object.assign(car, { mode: 'hoisted', rights: 0, lowers: true });
      return;
    }
    const { x, z, turn } = car.goes;
    const y = this.ground.heightAt(x, z) + car.build.middle;
    const stands = standing([Math.cos(turn), 0, -Math.sin(turn)], this.ground.facing(x, z, 0.02));
    if (car.lowers) car.p = [x, car.from.p[1] + (y - car.from.p[1]) * smooth(0, 1, t), z];
    else {
      // Fished up, across and down.
      const e = smooth(0.25, 0.8, t);
      car.p = [car.from.p[0] + (x - car.from.p[0]) * e, Math.max(car.from.p[1], y) * smooth(0, 0.3, t) + car.from.p[1] * (1 - smooth(0, 0.3, t)) + 0.09 * Math.sin(Math.PI * t), car.from.p[2] + (z - car.from.p[2]) * e];
    }
    car.q = between(car.from.q, stands, smooth(0.1, 0.8, t));
    if (t < 1) return;
    car.p = [x, y, z];
    stand(car, this.ground, x, z, turn);
    Object.assign(car, { mode: 'drive', goes: null, lowers: false, safe: SAFE_S, over: 0, fellFor: 0 });
    this.tell('lands', car, { at: [...car.p] });
  }

  /** A place to put one down: safe, and as far from the rest as may be. */
  spot() {
    let best = null;
    for (const { x, z, turn } of this.ground.starts) {
      if (!this.ground.safe(x, z)) continue;
      let far = 9;
      for (const car of this.cars) if (car.mode !== 'gone') far = Math.min(far, Math.hypot(car.p[0] - x, car.p[2] - z));
      if (!best || far > best.far) best = { x, z, turn, far };
    }
    if (best) return best;
    // (The lava has them all: the shelf round the mountain.)
    const t = this.random() * Math.PI * 2;
    return { x: Math.cos(t) * 0.165, z: Math.sin(t) * 0.14, turn: t + 1.6 };
  }

  /** Down in the street under the decks: it hurts, and it is fished up again. */
  fell(car, h) {
    if (car.p[1] > 0.026 || car.on + (car.tilt < 0.5 ? 2 : 0) < 2) return;
    if (!car.fellFor) {
      this.tell('fell', car, { at: [...car.p] });
      this.thrill(0.3);
      if (car.out === null) this.hurt(car, 30, { by: null, how: 'fall', at: car.p });
    }
    car.fellFor = (car.fellFor ?? 0) + h;
    if (car.out === null && car.fellFor > 0.7) this.hoist(car, this.spot());
  }

  scorch(car, h) {
    const { ground } = this;
    const deep = ground.lava - (car.p[1] - car.build.middle);
    if (deep <= 0.001 || ground.heightAt(car.p[0], car.p[2]) > ground.lava + 0.004) return;
    // It bobs in it, and burns.
    car.v[1] += clamp(deep * 260, 0, 2.2) * h - Math.max(0, car.v[1]) * 2 * h;
    for (const k of [0, 2]) car.v[k] *= Math.exp(-1.2 * h);
    // Driven on through it: slowly.
    if (car.out === null) {
      const [fx, fz] = this.arms.facing(car);
      car.v[0] += fx * car.control.throttle * 0.42 * h; car.v[2] += fz * car.control.throttle * 0.42 * h;
      car.w[1] += (car.control.steer * 3 - car.w[1]) * Math.min(1, h * 5);
      this.hurt(car, 17 * h, { by: null, how: 'lava', at: car.p, soft: true });
    }
    if (car.singed <= 0) this.tell('lava', car, { at: [car.p[0], ground.lava, car.p[2]] });
    car.singed = 0.45;
  }

  // ---------------------------------------------------------------- the crane

  /** It goes from place to place; whoever stands under it is picked up, carried off and let go. */
  swing(h) {
    const { crane, ground } = this;
    const { reach } = ground.arena.crane;
    const over = 0.2, [tx, tz] = reach[crane.to];
    const p = crane.p;
    crane.for += h;
    const towards = (x, z, speed) => { const [dx, dz] = [x - p[0], z - p[2]], l = Math.hypot(dx, dz); const go = Math.min(l, speed * h); if (l > 1e-6) { p[0] += (dx / l) * go; p[2] += (dz / l) * go; } return l < 0.004; };
    const next = () => { crane.to = (crane.to + 1 + Math.floor(this.random() * (reach.length - 1))) % reach.length; crane.for = 0; };
    if (crane.phase === 'roams') {
      p[1] += (over - p[1]) * Math.min(1, h * 5);
      if (towards(tx, tz, 0.11) && crane.for > 3) next();
      if (this.phase !== 'on') return;
      for (const car of this.cars) {
        const under = this.fair(car) && Math.hypot(car.p[0] - p[0], car.p[2] - p[2]) < 0.045 && Math.hypot(...car.v) < 0.12;
        crane.seen[car.id] = under ? (crane.seen[car.id] ?? 0) + h : 0;
        if (crane.seen[car.id] > 0.55) { Object.assign(crane, { phase: 'drops', holds: car.id, for: 0, seen: {} }); this.tell('crane', car, { at: [...p] }); return; }
      }
      return;
    }
    const car = this.by(crane.holds);
    if (crane.phase === 'drops') {
      p[1] -= 0.75 * h;
      if (!car || !this.fair(car) || Math.hypot(car.p[0] - p[0], car.p[2] - p[2]) > 0.06) { crane.phase = 'roams'; crane.holds = null; return; }
      const top = car.p[1] + car.build.high - car.build.middle;
      p[0] += (car.p[0] - p[0]) * Math.min(1, h * 9); p[2] += (car.p[2] - p[2]) * Math.min(1, h * 9);
      if (p[1] > top) return;
      Object.assign(crane, { phase: 'carries', for: 0 });
      car.mode = 'held';
      car.hangs = p[1] - car.p[1];
      this.tell('grabbed', car, { at: [...car.p] });
      next();
      return;
    }
    // Up and across, swaying; then open.
    const there = crane.for > 0.7 && towards(tx, tz, 0.17);
    p[1] = Math.min(over, p[1] + 0.2 * h);
    if (!car || car.out !== null || car.mode !== 'held') { crane.phase = 'roams'; crane.holds = null; return; }
    const sway = 0.12 * Math.sin(crane.for * 5);
    car.p = [p[0], p[1] - car.hangs, p[2]];
    car.v = [0, 0, 0];
    car.w = [0, 0, 0];
    const f = this.arms.facing(car);
    car.q = standing([f[0], 0, f[1]], [Math.sin(sway) * f[1], Math.cos(sway), -Math.sin(sway) * f[0]]);
    // The harder you try, the sooner it lets go.
    crane.tugs = (crane.tugs ?? 0) + Math.abs(car.control.steer) * h;
    if (!there && crane.tugs < 2.2) return;
    crane.tugs = 0;
    car.mode = 'air';
    car.airborne = 0.2;
    car.w = [(this.random() - 0.5) * 5, 0, (this.random() - 0.5) * 5];
    car.dropped = true;
    this.hurt(car, 9, { by: null, how: 'crane', at: car.p });
    this.tell('dropped', car, { at: [...car.p] });
    Object.assign(crane, { phase: 'roams', holds: null, for: 0 });
  }

  // ---------------------------------------------------------------- what lies about

  offer(find, h) {
    if (!find.what) return;
    if (find.gone > 0) { find.gone = Math.max(0, find.gone - h); if (!find.gone && this.mode === 'battle') find.what = this.deal(find); return; }
    if (this.phase === 'countdown' || (this.ground.lava !== null && find.y < this.ground.lava)) return;
    for (const car of this.cars) {
      if (!this.fair(car, true) || car.mode === 'held' || Math.hypot(car.p[0] - find.x, car.p[2] - find.z) > 0.016 + car.build.wide / 2 || Math.abs(car.p[1] - find.y) > 0.055) continue;
      const { what } = find;
      if (what === 'nitro') { if (car.nitro > 0.95) continue; car.nitro = 1; }
      else if (what === 'repair') { car.harm = Math.max(0, car.harm - 0.45); car.lostParts = Math.min(car.lostParts, Math.floor(car.harm / 0.17)); car.dents.splice(0, Math.ceil(car.dents.length / 2)); }
      else { if (car.item) continue; car.item = what; car.uses = FINDS[what].uses; }
      find.gone = FIND_BACK_S;
      this.tell('find', car, { what, at: [find.x, find.y, find.z] });
      return;
    }
  }

  // ---------------------------------------------------------------- the others

  /** What one of the others does: whom it is after, how it gets there, when it fires. */
  think(car, h) {
    const { control, mind } = car;
    const { ground } = this;
    Object.assign(control, IDLE);
    if (!['drive', 'air', 'held'].includes(car.mode)) return;
    mind.until -= h;
    mind.waits -= h;
    const calm = this.phase === 'practice';
    if (mind.until <= 0) this.decide(car);
    const target = mind.on === null ? null : this.by(mind.on);
    if (target && (target.out !== null || !this.fair(target, true))) { mind.until = 0; mind.on = null; }
    let [gx, gz] = mind.to ?? [0, 0];
    if (mind.goal === 'hunt' && target) {
      const lead = clamp(Math.hypot(target.p[0] - car.p[0], target.p[2] - car.p[2]) / Math.max(0.15, Math.abs(car.speed)), 0, 0.55);
      [gx, gz] = [target.p[0] + target.v[0] * lead, target.p[2] + target.v[2] * lead];
    }
    const [fx, fz] = this.arms.facing(car);
    const far = Math.hypot(gx - car.p[0], gz - car.p[2]);
    // Straight there if it can, else by the way there is.
    const straight = ground.clear(car.p[0], car.p[2], gx, gz);
    let [tx, tz] = [gx, gz];
    if (!straight) {
      if (this.clock - mind.wayAt > 0.45 + 0.04 * (car.id % 4)) { mind.way = ground.wayTo(gx, gz); mind.wayAt = this.clock; }
      if (mind.way) [tx, tz] = ground.leads(mind.way, car.p[0], car.p[2], car.speed > 0.2 ? 5 : 4);
    }
    // Round wrecks, mines and puddles, unless that is whom it is after.
    let aside = 0;
    const look = 0.07 + Math.max(0, car.speed) * 0.22;
    const avoid = (x, z, r) => {
      const [dx, dz] = [x - car.p[0], z - car.p[2]], on = dx * fx + dz * fz, off = dx * fz - dz * fx;
      if (on < 0 || on > look || Math.abs(off) > r + car.build.wide / 2) return;
      aside += (off > 0 ? -1 : 1) * (1 - on / look) * 1.3;
    };
    for (const other of this.cars) if (other !== car && other !== target && other.mode !== 'gone' && other.mode !== 'hoisted' && (other.out !== null || mind.goal !== 'hunt')) avoid(other.p[0], other.p[2], other.build.wide / 2 + 0.006);
    for (const mine of this.arms.mines) if (mine.by !== car.id || mine.for > 1) avoid(mine.p[0], mine.p[2], 0.016);
    for (const slick of ground.slicks) if (slick.by !== car.id && slick.lasts < 100) avoid(slick.x, slick.z, slick.r * 0.7);
    const [dx, dz] = [tx - car.p[0], tz - car.p[2]];
    const wrong = Math.atan2(fz * dx - fx * dz, fx * dx + fz * dz);
    control.steer = clamp(wrong * 2.4 + aside, -1, 1);
    control.throttle = (Math.abs(wrong) > 1.2 ? 0.55 : 1) * (calm ? 0.62 : 1);
    if (mind.goal === 'rest') control.throttle = 0;
    // An edge or the lava before it: brake, and turn to where it is safe.
    const ahead = 0.03 + car.build.long / 2 + Math.max(0, car.speed) * 0.2;
    const [ax, az] = [car.p[0] + fx * ahead, car.p[2] + fz * ahead];
    const drops = ground.heightAt(car.p[0], car.p[2]) - ground.heightAt(ax, az);
    if (!ground.safe(ax, az) || drops > 0.05) {
      const side = (s) => { const [x, z] = [car.p[0] + fx * ahead * 0.6 + fz * s * 0.06, car.p[2] + fz * ahead * 0.6 - fx * s * 0.06]; return ground.safe(x, z) ? 1 : 0; };
      const [left, right] = [side(1), side(-1)];
      if (left !== right) control.steer = left ? 1 : -1;
      if (car.speed > 0.1) control.throttle = -1;
      else if (!left && !right) mind.backing = Math.max(mind.backing, 0.5);
    }
    // Up against something, going nowhere: back, and round.
    mind.stuck = Math.abs(car.speed) < 0.035 && Math.abs(control.throttle) > 0.3 ? mind.stuck + h : Math.max(0, mind.stuck - h * 2);
    if (mind.stuck > 0.45 && mind.backing <= 0) { mind.backing = 0.55 + this.random() * 0.5; mind.side = this.random() > 0.5 ? 1 : -1; mind.stuck = 0; }
    if (mind.backing > 0) {
      mind.backing -= h;
      control.throttle = -1;
      control.steer = mind.side * 0.7;
      // Then away for a run-up.
      if (mind.backing <= 0 && mind.goal === 'hunt') { mind.goal = 'away'; mind.to = this.away(car); mind.until = 0.9 + this.random() * 0.6; }
      return;
    }
    if (mind.goal !== 'hunt' && far < 0.05) mind.until = 0;
    control.nitro = !calm && mind.goal === 'hunt' && straight && Math.abs(wrong) < 0.22 && far > 0.1 && far < 0.45 && car.nitro > (mind.dash ? 0.05 : 0.45);
    mind.dash = control.nitro;
    if (calm || this.mode !== 'battle') return;
    this.fires(car);
  }

  /** What it is after now. */
  decide(car) {
    const { mind } = car;
    const { ground } = this;
    mind.until = 1.6 + this.random() * 1.6;
    if (this.phase === 'practice' || this.phase === 'ending') {
      mind.goal = 'roam';
      const place = ground.finds[Math.floor(this.random() * ground.finds.length)];
      mind.to = [place.x, place.z];
      mind.until = 3 + this.random() * 2;
      return;
    }
    const reach = (find) => Math.hypot(find.x - car.p[0], find.z - car.p[2]);
    const there = ground.finds.filter((find) => find.what && !find.gone && ground.safe(find.x, find.z));
    const wants = there.filter((find) => (find.what === 'repair' ? car.harm > 0.45 : find.what === 'nitro' ? car.nitro < 0.35 : !car.item)).sort((a, b) => reach(a) - reach(b));
    if (wants.length && this.random() < (this.mode === 'battle' ? (car.harm > 0.6 && wants.some((f) => f.what === 'repair') ? 0.95 : 0.55) : 0.3)) {
      const find = car.harm > 0.6 ? wants.find((f) => f.what === 'repair') ?? wants[0] : wants[0];
      Object.assign(mind, { goal: 'find', to: [find.x, find.z], on: null });
      return;
    }
    // Whom: the near, the weak, one with its side to it, whoever hit it; no more than two at once after you.
    const after = this.cars.filter((one) => one !== car && one.mind.on === this.yours && one.out === null && one.mind.goal === 'hunt').length;
    const [fx, fz] = this.arms.facing(car);
    let best = null;
    for (const other of this.cars) {
      if (other === car || !this.fair(other)) continue;
      const [dx, dz] = [other.p[0] - car.p[0], other.p[2] - car.p[2]], far = Math.hypot(dx, dz);
      const crowd = this.cars.filter((one) => one !== car && one.mind.on === other.id && one.out === null).length;
      let cost = far * (1.5 - (0.5 * (dx * fx + dz * fz)) / (far || 1)) - 0.12 * other.harm + 0.09 * crowd + 0.1 * this.random();
      if (car.lastHit?.by === other.id && this.clock - car.lastHit.clock < 4) cost -= 0.12;
      if (other.id === this.yours && after >= 2 && this.running.length > 3) cost += 0.6;
      if (!best || cost < best.cost) best = { cost, other, far };
    }
    if (!best) { Object.assign(mind, { goal: 'roam', to: [0.1, 0.1], on: null }); return; }
    Object.assign(mind, { goal: 'hunt', on: best.other.id });
    // Too near for a run at it.
    if (best.far < 0.1 && this.random() < 0.6) { mind.goal = 'away'; mind.to = this.away(car, best.other); mind.until = 0.8 + this.random() * 0.5; }
  }

  /** Somewhere to take a run-up from. */
  away(car, from = null) {
    const { ground } = this;
    let best = null;
    for (let k = 0; k < 7; k += 1) {
      const t = this.random() * Math.PI * 2, r = 0.16 + this.random() * 0.12;
      const [x, z] = [car.p[0] + Math.cos(t) * r, car.p[2] + Math.sin(t) * r];
      if (!ground.safe(x, z)) continue;
      const other = from ?? this.you;
      const far = Math.hypot(x - other.p[0], z - other.p[2]) + 0.3 * (ground.clear(car.p[0], car.p[2], x, z) ? 1 : 0);
      if (!best || far > best.far) best = { far, to: [x, z] };
    }
    return best?.to ?? [0.12, 0.12];
  }

  /** In a battle: when to let fly. A moment's thought before each. */
  fires(car) {
    const { mind, control } = car;
    if (mind.waits > 0) return;
    const { arms } = this;
    const sees = (reach, wide, more) => arms.aimed(car, reach, wide, more);
    const near = this.cars.filter((other) => other !== car && this.fair(other) && Math.hypot(other.p[0] - car.p[0], other.p[2] - car.p[2]) < 0.14).length;
    const when = {
      rockets: () => sees(0.38, 0.35), mines: () => sees(0.16, 0.8, { behind: true }), gun: () => sees(0.33, 0.22), fireworks: () => near >= 2, oil: () => sees(0.2, 0.6, { behind: true }),
      glove: () => sees(0.105, 0.35), magnet: () => near >= 1 && near <= 3,
    };
    const tricks = {
      bounce: () => near >= 1, pickles: () => sees(0.36, 0.7), knitting: () => sees(0.28, 0.3), steam: () => sees(0.075, Math.PI), cork: () => sees(0.34, 0.16), hook: () => sees(0.18, Math.PI),
      hose: () => sees(0.24, 0.5), lift: () => sees(0.17, 0.35), whirl: () => near >= 1,
    };
    if (car.item && when[car.item]()) { control.fire = !car.fired; mind.waits = 0.5 + this.random() * 0.9; return; }
    if (car.rests <= 0 && tricks[car.kind.trick]()) { control.trick = !car.tricked; mind.waits = 0.4 + this.random() * 1.2; return; }
    mind.waits = 0.12;
  }

  // ---------------------------------------------------------------- told

  state() {
    const { you } = this;
    return {
      phase: this.phase, mode: this.mode, clock: this.clock, left: Math.max(0, this.seconds - this.clock), running: this.running.length,
      out: you.out !== null, place: you.place, harm: Math.min(1, you.harm), lostParts: you.lostParts, nitro: you.nitro, burning: you.burning, speed: you.speed,
      item: you.item, uses: you.uses, trick: you.kind.trick, rests: you.rests, knocks: you.knocks, points: you.points,
      moving: you.mode, over: you.over > 0, hype: this.hype, lava: this.ground.lava,
    };
  }
}

/** Four rounds, and who has how many points. */
export class Cup {
  constructor(yours, seed = 1) {
    this.yours = yours;
    this.round = 0;
    this.points = Object.fromEntries(KINDS.map((_, k) => [k, 0]));
    // The same one sits out all four.
    const others = KINDS.map((_, k) => k).filter((k) => k !== yours);
    this.sits = others[((seed * 7919) % 2147483647) % others.length];
  }

  get next() { return CUP[this.round] ?? null; }

  /** A round is over: `order` its vehicles, first to last. */
  take(order) {
    order.forEach((car, k) => { this.points[car.id] += PRIZES[k]; });
    this.round += 1;
  }

  /** `[id, points]`, first to last. */
  get table() { return Object.entries(this.points).map(([id, points]) => [Number(id), points]).filter(([id]) => id !== this.sits).sort((a, b) => b[1] - a[1] || a[0] - b[0]); }
}

/** The last few seconds, kept to be shown again. */
export class Tape {
  constructor(seconds = 5, every = 1 / 40) { Object.assign(this, { seconds, every }); this.wipe(); }

  wipe() { this.frames = []; this.events = []; this.at = 0; this.since = 0; }

  /** In every frame of a bout, with what happened in it. */
  keep(bout, dt, events) {
    // (As far as the bout went: a long frame moves it no further than this.)
    this.at += Math.min(dt, LONGEST_FRAME_S);
    this.since += dt;
    for (const event of events) this.events.push({ ...event, when: this.at });
    if (this.since < this.every && this.frames.length) return;
    this.since = 0;
    const car = ({ id, kind, build, p, q, v, wheels, harm, lostParts, dents, out, mode, control, whirls, punch, steam, hose, wets, gun, magnet, plough, tangled, hook, burning, singed, safe, speed, lowers, steers, outFor, item, goes, rights }) => ({
      id, kind, build, p: [...p], q: [...q], v: [...v], wheels: wheels.map((w) => ({ ...w })), harm, lostParts, dents: [...dents], out, mode, control: { ...control }, whirls, punch: punch && { ...punch }, steam, hose, wets: wets && [...wets], gun, magnet, plough, tangled, hook: hook && { ...hook }, burning, singed, safe, speed, lowers, steers, outFor, item, goes, rights,
    });
    this.frames.push({
      when: this.at, cars: bout.cars.map(car), shots: bout.arms.shots.map((one) => ({ ...one, p: [...one.p], v: [...one.v] })), mines: bout.arms.mines.map((one) => ({ ...one, p: [...one.p] })),
      things: bout.ground.things.map((t) => ({ id: t.id, type: t.type, what: t.what, x: t.x, y: t.y, z: t.z, q: [...t.q], turn: t.turn, state: t.state, lean: t.lean, way: t.way })), lava: bout.ground.lava, crane: bout.crane && { ...bout.crane, p: [...bout.crane.p] },
      slicks: bout.ground.slicks.map((one) => ({ ...one })), waves: bout.arms.waves.map((one) => ({ ...one })),
    });
    const old = this.at - this.seconds;
    while (this.frames.length > 2 && this.frames[1].when < old) this.frames.shift();
    while (this.events.length && this.events[0].when < old) this.events.shift();
  }

  get begins() { return this.frames[0]?.when ?? 0; }
  get ends() { return this.frames[this.frames.length - 1]?.when ?? 0; }

  /** A part of it kept, however long the bout goes on. */
  cut(from, to) { return Object.assign(new Tape(this.seconds, this.every), { frames: this.frames.filter((one) => one.when >= from && one.when <= to), events: this.events.filter((one) => one.when >= from && one.when <= to) }); }

  /** As it was at a time: between the two frames about it. */
  show(when) {
    const { frames } = this;
    if (!frames.length) return null;
    let k = frames.findIndex((one) => one.when > when);
    if (k < 0) k = frames.length - 1;
    const [a, b] = [frames[Math.max(0, k - 1)], frames[k]];
    const t = clamp((when - a.when) / (b.when - a.when || 1), 0, 1);
    const mix = (p, q) => p.map((v, i) => v + (q[i] - v) * t);
    return {
      ...b,
      cars: b.cars.map((car, i) => { const was = a.cars[i]; if (was.mode !== car.mode && Math.hypot(was.p[0] - car.p[0], was.p[2] - car.p[2]) > 0.05) return car; return { ...car, p: mix(was.p, car.p), q: between(was.q, car.q, t), wheels: car.wheels.map((w, j) => ({ ...w, give: was.wheels[j].give + (w.give - was.wheels[j].give) * t, turn: was.wheels[j].turn + (w.turn - was.wheels[j].turn) * t })) }; }),
      shots: b.shots.map((one) => { const was = a.shots.find((o) => o.id === one.id); return was ? { ...one, p: mix(was.p, one.p) } : one; }),
    };
  }
}
void cross;
