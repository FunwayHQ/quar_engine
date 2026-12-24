/**
 * What Bangerdome's vehicles do to each other in a battle: nine tricks, one
 * to each, and what is picked up. Numbers only, no Three.js. The bout
 * (`quar-bangerdome-bout.js`) calls `use` and `trick` when they are asked
 * for, and `Arms.tick` in every step.
 *
 * Harm is in points: a vehicle takes as many as it is `tough`.
 */
import { SMALL, dot, turned } from './quar-bangerdome-drive.js?v=a152df3aa7';

/** What is picked up. `uses` how many times, `auto` at once. The first are the classics, the rest are not. */
export const FINDS = {
  rockets: { name: 'Rockets', use: 'Fire a rocket', uses: 3 },
  mines: { name: 'Mines', use: 'Drop a mine', uses: 3 },
  gun: { name: 'Gun', use: 'Fire the gun', uses: 1 },
  fireworks: { name: 'Fireworks', use: 'Light the fireworks', uses: 1 },
  oil: { name: 'Oil', use: 'Spill the oil', uses: 2 },
  glove: { name: 'Glove', use: 'Punch with the glove', uses: 2 },
  magnet: { name: 'Magnet', use: 'Switch on the magnet', uses: 1 },
  nitro: { name: 'Nitro', use: 'A full tank', auto: true },
  repair: { name: 'Repair', use: 'Mended', auto: true },
};
/** The nine tricks: what each is called, what it does, and how long until it can be done again. */
export const TRICKS = {
  bounce: { name: 'Big Bounce', use: 'Bounce, and shake the ground', rests: 9 },
  pickles: { name: 'Pickle Mortar', use: 'Lob three pickles', rests: 9 },
  knitting: { name: 'Knitting', use: 'Throw a net of knitting', rests: 9 },
  steam: { name: 'Boiling Over', use: 'Let off steam', rests: 10 },
  cork: { name: 'Champagne', use: 'Pop the cork', rests: 8 },
  hook: { name: 'Tow Hook', use: 'Hook the nearest one', rests: 9 },
  hose: { name: 'Water Cannon', use: 'Turn the hose on them', rests: 9 },
  lift: { name: 'Plough On', use: 'Plough them over', rests: 9 },
  whirl: { name: 'Whirl', use: 'Spin like a top', rests: 9 },
};

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const FALL = 0.7;

export class Arms {
  constructor(bout) {
    this.bout = bout;
    this.reset();
  }

  reset() {
    /** What flies: `{ id, type, by, p, v, for, lasts }`; what lies in wait: mines. */
    this.shots = [];
    this.mines = [];
    this.waves = [];
    this.next = 1;
  }

  // ---------------------------------------------------------------- finding whom

  /** Which way a vehicle faces, level. */
  facing(car) { const f = turned(car.q, [1, 0, 0]); const l = Math.hypot(f[0], f[2]) || 1; return [f[0] / l, f[2] / l]; }

  /** The nearest other within `reach`, no further off its nose than `wide` (radians); in `behind` off its tail. */
  aimed(car, reach, wide, { behind = false } = {}) {
    const [fx, fz] = this.facing(car).map((v) => (behind ? -v : v));
    let best = null;
    for (const other of this.bout.cars) {
      if (other === car || !this.bout.fair(other)) continue;
      const [dx, dz] = [other.p[0] - car.p[0], other.p[2] - car.p[2]];
      const far = Math.hypot(dx, dz);
      if (far > reach) continue;
      const off = Math.abs(Math.atan2(fz * dx - fx * dz, fx * dx + fz * dz));
      if (off > wide) continue;
      const cost = far * (1 + off);
      if (!best || cost < best.cost) best = { car: other, far, off, cost };
    }
    return best;
  }

  /** Everyone but `car` within `reach` of a place: `each(other, how near 0 to 1, way out)`. */
  about(p, reach, by, each) {
    for (const other of this.bout.cars) {
      if (other.id === by || !this.bout.fair(other)) continue;
      const [dx, dy, dz] = [other.p[0] - p[0], other.p[1] - p[1], other.p[2] - p[2]];
      const far = Math.max(0, Math.hypot(dx, dy * 0.6, dz) - other.build.wide / 2);
      if (far > reach) continue;
      const l = Math.hypot(dx, dz) || 1;
      each(other, 1 - far / reach, [dx / l, dz / l]);
    }
  }

  /** Shoved: `way` level, `much` for a weight of 1, `up` with it, and set turning over by `roll`. */
  shove(car, way, much, up = 0, roll = 0) {
    const m = car.kind.heavy;
    car.v[0] += (way[0] * much) / m;
    car.v[2] += (way[1] * much) / m;
    car.v[1] += up / m ** 0.6;
    if (!roll) return;
    // Over the way it is pushed.
    car.w[0] += (way[1] * roll) / m;
    car.w[2] += (-way[0] * roll) / m;
  }

  /** Something goes off at a place. */
  blast(p, { by, reach, harm, push, up, how, roll = 0 }) {
    this.bout.tell('burst', by, { how, at: [...p], reach });
    this.about(p, reach, null, (other, near, way) => {
      const own = other.id === by;
      this.shove(other, way, push * (0.35 + 0.65 * near) * (own ? 0.4 : 1), up * near, roll * near);
      if (!own) this.bout.hurt(other, harm * (0.4 + 0.6 * near), { by, how, at: p });
    });
    this.bout.shake(p, reach * 1.4, push);
  }

  // ---------------------------------------------------------------- what was picked up

  /** The one it holds, used once. */
  use(car) {
    const { bout } = this;
    const what = car.item;
    if (!what || !FINDS[what]) return false;
    const [fx, fz] = this.facing(car);
    const nose = car.build.long / 2;
    const at = (on, up = 0.004) => [car.p[0] + fx * on, car.p[1] + up, car.p[2] + fz * on];
    if (what === 'rockets') this.fly('rocket', car, at(nose), [fx * 0.55 + car.v[0] * 0.4, 0.02, fz * 0.55 + car.v[2] * 0.4], 1.5);
    else if (what === 'mines') this.mines.push({ id: this.next++, by: car.id, p: at(-nose - 0.012, 0), for: 0, v: [car.v[0] * 0.2, 0.1, car.v[2] * 0.2] });
    else if (what === 'gun') car.gun = 2.4;
    else if (what === 'fireworks') for (let k = 0; k < 11; k += 1) {
      const t = (k / 11) * Math.PI * 2 + 0.2;
      this.fly('firework', car, at(0, 0.03), [Math.cos(t) * 0.3, 0.2 + 0.05 * (k % 3), Math.sin(t) * 0.3], 0.55 + 0.05 * (k % 4));
    } else if (what === 'oil') for (const [on, aside] of [[-nose - 0.02, 0], [-nose - 0.05, 0.02], [-nose - 0.052, -0.02]]) bout.spill('oil', at(on)[0] + fz * aside, at(on)[2] - fx * aside, 0.032, 11, car.id);
    else if (what === 'glove') car.punch = { for: 0, hit: [] };
    else if (what === 'magnet') car.magnet = 2.6;
    bout.tell('use', car, { what, at: [...car.p] });
    car.uses -= 1;
    if (car.uses <= 0) { car.item = null; car.uses = 0; }
    return true;
  }

  fly(type, car, p, v, lasts, more = {}) { this.shots.push({ id: this.next++, type, by: car.id, p: [...p], v: [...v], for: 0, lasts, ...more }); }

  // ---------------------------------------------------------------- the tricks

  trick(car) {
    const { bout } = this;
    const { trick } = car.kind;
    if (car.rests > 0) return false;
    car.rests = TRICKS[trick].rests;
    const [fx, fz] = this.facing(car);
    const nose = car.build.long / 2;
    const at = (on, up = 0.006) => [car.p[0] + fx * on, car.p[1] + up, car.p[2] + fz * on];
    bout.tell('trick', car, { what: trick, at: [...car.p] });
    if (trick === 'bounce') { car.v[1] += 0.4; car.bounce = 0.01; }
    else if (trick === 'pickles') car.mortar = { left: 3, in: 0 };
    else if (trick === 'knitting') this.fly('net', car, at(nose), [fx * 0.62 + car.v[0] * 0.4, 0.05, fz * 0.62 + car.v[2] * 0.4], 0.62, { had: [] });
    else if (trick === 'steam') car.steam = 1.7;
    else if (trick === 'cork') {
      this.fly('cork', car, at(nose, 0.008), [fx * 0.85 + car.v[0] * 0.3, 0.05, fz * 0.85 + car.v[2] * 0.3], 0.7);
      bout.spill('foam', at(-nose - 0.02)[0], at(-nose - 0.02)[2], 0.03, 6, car.id);
      this.shove(car, [fx, fz], 0.09 * car.kind.heavy);
    } else if (trick === 'hook') {
      const seen = this.aimed(car, 0.24, Math.PI);
      if (seen) {
        car.hook = { on: seen.car.id, for: 0 };
        bout.hurt(seen.car, 6, { by: car.id, how: 'hook', at: seen.car.p });
        bout.tell('hooked', car, { other: seen.car.id, at: [...seen.car.p] });
      } else { car.hook = { on: null, for: 0 }; car.rests = 3; }
    } else if (trick === 'hose') car.hose = 1.9;
    else if (trick === 'lift') { car.plough = 2.3; car.had = []; }
    else if (trick === 'whirl') { car.whirls = 2.5; car.had = []; }
    return true;
  }

  // ---------------------------------------------------------------- in every step

  tick(h) {
    for (const car of this.bout.cars) if (this.bout.fair(car, true)) this.works(car, h);
    this.flights(h);
    this.traps(h);
    for (const wave of this.waves) wave.for += h;
    this.waves = this.waves.filter((wave) => wave.for < 0.5);
  }

  /** What a vehicle has going. */
  works(car, h) {
    const { bout } = this;
    const [fx, fz] = this.facing(car);
    const nose = car.build.long / 2;
    car.rests = Math.max(0, car.rests - h);
    if (car.gun > 0) {
      const was = Math.floor(car.gun / 0.085);
      car.gun = Math.max(0, car.gun - h);
      if (Math.floor(car.gun / 0.085) !== was) {
        const seen = this.aimed(car, 0.42, 0.2);
        const from = [car.p[0] + fx * nose * 0.4, car.p[1] + 0.02, car.p[2] + fz * nose * 0.4];
        const spread = (bout.random() - 0.5) * 0.16;
        const to = seen ? seen.car.p.map((v, k) => v + (k === 1 ? 0.004 : (bout.random() - 0.5) * 0.02)) : [from[0] + (fx - fz * spread) * 0.42, car.p[1] - 0.01, from[2] + (fz + fx * spread) * 0.42];
        bout.tell('shot', car, { from, to, hit: seen ? seen.car.id : null });
        if (seen) { bout.hurt(seen.car, 1.35, { by: car.id, how: 'gun', at: to }); this.shove(seen.car, [fx, fz], 0.008); }
      }
    }
    if (car.mortar) {
      car.mortar.in -= h;
      if (car.mortar.in <= 0) {
        const seen = this.aimed(car, 0.42, 1.0);
        // Lobbed to come down where the other will be.
        const time = 0.62;
        const spread = () => (bout.random() - 0.5) * 0.05;
        const goal = seen ? [seen.car.p[0] + seen.car.v[0] * time * 0.7, seen.car.p[2] + seen.car.v[2] * time * 0.7] : [car.p[0] + fx * 0.26, car.p[2] + fz * 0.26];
        const from = [car.p[0], car.p[1] + 0.03, car.p[2]];
        this.fly('pickle', car, from, [(goal[0] + spread() - from[0]) / time, 0.5 * FALL * time - 0.03, (goal[1] + spread() - from[2]) / time], 2, { falls: true });
        car.mortar.left -= 1;
        car.mortar.in = 0.2;
        if (!car.mortar.left) car.mortar = null;
      }
    }
    if (car.bounce > 0) {
      car.bounce += h;
      if (car.bounce > 0.25 && (car.on >= 2 || car.bounce > 1.6)) {
        car.bounce = 0;
        this.waves.push({ p: [...car.p], for: 0, reach: 0.17 });
        bout.tell('burst', car.id, { how: 'bounce', at: [...car.p], reach: 0.17 });
        this.about(car.p, 0.17, car.id, (other, near, way) => { this.shove(other, way, 0.42 * near, 0.3 * near + 0.05, 5 * near); bout.hurt(other, 7 + 15 * near, { by: car.id, how: 'bounce', at: other.p }); });
        bout.shake(car.p, 0.17, 0.4);
      }
    }
    if (car.steam > 0) {
      car.steam = Math.max(0, car.steam - h);
      this.about(car.p, 0.075, car.id, (other, near, way) => { this.shove(other, way, 1.5 * h * near); bout.hurt(other, 15 * h * (0.5 + 0.5 * near), { by: car.id, how: 'steam', at: other.p, soft: true }); other.slowed = Math.max(other.slowed, 0.3); });
    }
    if (car.hose > 0) {
      car.hose = Math.max(0, car.hose - h);
      const seen = this.aimed(car, 0.3, 0.75);
      car.wets = seen ? [...seen.car.p] : [car.p[0] + fx * 0.22, car.p[1] - car.build.middle, car.p[2] + fz * 0.22];
      if (seen) {
        const [dx, dz] = [seen.car.p[0] - car.p[0], seen.car.p[2] - car.p[2]], l = Math.hypot(dx, dz) || 1;
        this.shove(seen.car, [dx / l, dz / l], 1.25 * h, 0, 14 * h);
        bout.hurt(seen.car, 8 * h, { by: car.id, how: 'hose', at: seen.car.p, soft: true });
        seen.car.soaked = 0.6;
      }
      if (Math.floor(car.hose / 0.35) !== Math.floor((car.hose + h) / 0.35)) bout.spill('water', car.wets[0], car.wets[2], 0.026, 5, car.id);
    } else car.wets = null;
    if (car.magnet > 0) {
      car.magnet = Math.max(0, car.magnet - h);
      this.about(car.p, 0.26, car.id, (other, near, way) => { this.shove(other, [-way[0], -way[1]], 1.5 * h * (0.4 + near)); other.slowed = Math.max(other.slowed, 0.2); });
      // What lies about comes too.
      for (const thing of bout.ground.things) if (!thing.what.holds && thing.state !== 'gone') { const [dx, dz] = [car.p[0] - thing.x, car.p[2] - thing.z], l = Math.hypot(dx, dz); if (l < 0.2 && l > 0.03) { thing.state = 'rolls'; thing.v[0] += (dx / l) * 1.6 * h; thing.v[2] += (dz / l) * 1.6 * h; } }
    }
    if (car.punch) {
      car.punch.for += h;
      const out = car.punch.for < 0.1 ? car.punch.for / 0.1 : 1 - (car.punch.for - 0.1) / 0.35;
      car.punch.out = clamp(out, 0, 1);
      const [x, z] = [car.p[0] + fx * (nose + 0.075 * car.punch.out), car.p[2] + fz * (nose + 0.075 * car.punch.out)];
      if (car.punch.for < 0.2) this.about([x, car.p[1], z], 0.022, car.id, (other) => {
        if (car.punch.hit.includes(other.id)) return;
        car.punch.hit.push(other.id);
        this.shove(other, [fx, fz], 0.62, 0.2, 7);
        bout.hurt(other, 17, { by: car.id, how: 'glove', at: [x, car.p[1], z] });
        bout.tell('burst', car.id, { how: 'glove', at: [x, car.p[1], z], reach: 0.03 });
      });
      if (car.punch.for > 0.45) car.punch = null;
    }
    if (car.hook) this.pulls(car, h);
    if (car.plough > 0) {
      car.plough = Math.max(0, car.plough - h);
      const [x, z] = [car.p[0] + fx * nose, car.p[2] + fz * nose];
      this.about([x, car.p[1], z], 0.022, car.id, (other) => {
        if (car.had.includes(other.id)) return;
        car.had.push(other.id);
        const side = bout.random() > 0.5 ? 1 : -1;
        this.shove(other, [fx - fz * side * 0.5, fz + fx * side * 0.5], 0.22, 0.4, 12);
        bout.hurt(other, 20, { by: car.id, how: 'lift', at: [x, car.p[1], z] });
      });
    }
    if (car.whirls > 0) {
      car.whirls = Math.max(0, car.whirls - h);
      for (const one of [...car.had]) if (!this.bout.by(one) || Math.hypot(this.bout.by(one).p[0] - car.p[0], this.bout.by(one).p[2] - car.p[2]) > 0.09) car.had.splice(car.had.indexOf(one), 1);
      this.about(car.p, 0.03, car.id, (other, near, way) => {
        if (car.had.includes(other.id)) return;
        car.had.push(other.id);
        this.shove(other, way, 0.42, 0.1, 5);
        this.shove(car, [-way[0], -way[1]], 0.1);
        bout.hurt(other, 12, { by: car.id, how: 'whirl', at: other.p });
        bout.tell('bang', car, { other: other.id, strength: 0.25, at: [...other.p] });
      });
    }
  }

  /** The tow truck's chain: whoever hangs on it comes along, and is flung when it lets go. */
  pulls(car, h) {
    const { bout } = this;
    const { hook } = car;
    hook.for += h;
    const other = hook.on === null ? null : bout.by(hook.on);
    if (!other || hook.for > 2.6 || !bout.fair(other)) {
      if (other && bout.fair(other)) { const l = Math.hypot(other.v[0], other.v[2]) || 1; this.shove(other, [other.v[0] / l, other.v[2] / l], 0.2, 0.12, 6); }
      if (hook.for > 2.6 || other !== null || hook.for > 0.5) car.hook = null;
      return;
    }
    const [fx, fz] = this.facing(car);
    const from = [car.p[0] - (fx * car.build.long) / 2, car.p[1], car.p[2] - (fz * car.build.long) / 2];
    const d = [0, 1, 2].map((k) => other.p[k] - from[k]);
    const far = Math.hypot(...d) || 1;
    const long = Math.max(0.05, 0.12 - hook.for * 0.2);
    other.slowed = Math.max(other.slowed, 0.15);
    other.loose = Math.max(other.loose, 0.1);
    if (far <= long) return;
    const pull = clamp((far - long) * 26, 0, 2.4) * h;
    const [a, b] = [car.kind.heavy, other.kind.heavy];
    for (let k = 0; k < 3; k += 1) {
      const along = (d[k] / far) * (k === 1 ? 0.3 : 1);
      other.v[k] -= (along * pull * 1.5 * a) / (a + b) * 1.4;
      car.v[k] += (along * pull * 0.45 * b) / (a + b);
    }
  }

  // ---------------------------------------------------------------- what flies

  flights(h) {
    const { bout } = this;
    for (const one of this.shots) {
      one.for += h;
      const { p, v } = one;
      if (one.type === 'rocket') {
        // It leans after the nearest before it.
        const speed = Math.min(0.85, Math.hypot(v[0], v[2]) + h * 0.9);
        let [x, z] = [v[0], v[2]];
        let best = null;
        for (const other of bout.cars) {
          if (other.id === one.by || !bout.fair(other)) continue;
          const [dx, dz] = [other.p[0] - p[0], other.p[2] - p[2]], far = Math.hypot(dx, dz), l = Math.hypot(x, z) || 1;
          const on = (dx * x + dz * z) / (far * l || 1);
          if (on > 0.72 && far < 0.4 && (!best || far < best.far)) best = { dx, dz, far };
        }
        if (best) { const l = Math.hypot(x, z) || 1, turn = Math.min(1, h * 5.5); x += ((best.dx / best.far) * l - x) * turn; z += ((best.dz / best.far) * l - z) * turn; }
        const l = Math.hypot(x, z) || 1;
        const wants = bout.ground.heightAt(p[0], p[2]) + 0.017;
        one.v = [(x / l) * speed, clamp((wants - p[1]) * 9, -0.4, 0.5), (z / l) * speed];
      } else if (one.type === 'net') v[1] -= 0.12 * h;
      else if (one.type === 'cork') v[1] -= 0.16 * h;
      else v[1] -= (one.type === 'firework' ? 0.35 : FALL) * h;
      for (let k = 0; k < 3; k += 1) p[k] += one.v[k] * h;
      const met = this.met(one);
      const floor = bout.ground.heightAt(p[0], p[2]);
      const wall = bout.blocked(p);
      if (one.type === 'net') {
        if (met && !one.had.includes(met.id)) {
          one.had.push(met.id);
          met.tangled = 3.2;
          bout.hurt(met, 5, { by: one.by, how: 'knitting', at: p });
          bout.tell('tangled', met, { by: one.by, at: [...met.p] });
        }
        if (one.for > one.lasts || wall || p[1] < floor - 0.004) one.done = true;
        continue;
      }
      if (!met && !wall && p[1] > floor + 0.003 && one.for < one.lasts) continue;
      one.done = true;
      if (one.type === 'rocket') this.blast(p, { by: one.by, reach: 0.055, harm: 17, push: 0.34, up: 0.2, roll: 5, how: 'rocket' });
      else if (one.type === 'pickle') { this.blast(p, { by: one.by, reach: 0.052, harm: 12, push: 0.24, up: 0.14, roll: 3, how: 'pickle' }); bout.spill('vinegar', p[0], p[2], 0.027, 6, one.by); }
      else if (one.type === 'firework') this.blast(p, { by: one.by, reach: 0.06, harm: 7, push: 0.12, up: 0.05, how: 'firework' });
      else if (one.type === 'cork') {
        if (!met) { bout.tell('burst', one.by, { how: 'cork', at: [...p], reach: 0.02 }); continue; }
        const l = Math.hypot(v[0], v[2]) || 1;
        this.shove(met, [v[0] / l, v[2] / l], 0.55, 0.16, 7);
        bout.hurt(met, 21, { by: one.by, how: 'cork', at: p });
        bout.tell('burst', one.by, { how: 'cork', at: [...p], reach: 0.03 });
      }
    }
    this.shots = this.shots.filter((one) => !one.done);
  }

  /** Whom something that flies has met. */
  met(one) {
    if (one.for < 0.03) return null;
    const wide = one.type === 'net' ? 0.024 : 0.004;
    for (const car of this.bout.cars) {
      if (car.id === one.by || !this.bout.fair(car)) continue;
      const [dx, dy, dz] = [one.p[0] - car.p[0], one.p[1] - car.p[1], one.p[2] - car.p[2]];
      if (Math.abs(dx) > 0.09 || Math.abs(dz) > 0.09 || Math.abs(dy) > car.build.high * 0.7 + wide) continue;
      const f = turned(car.q, [1, 0, 0]), s = turned(car.q, [0, 0, 1]);
      if (Math.abs(dot(f, [dx, dy, dz])) < car.build.long / 2 + wide && Math.abs(dot(s, [dx, dy, dz])) < car.build.wide / 2 + wide) return car;
    }
    return null;
  }

  /** Mines: they fall, they wait, they go off. */
  traps(h) {
    const { bout } = this;
    for (const mine of this.mines) {
      mine.for += h;
      const floor = bout.ground.heightAt(mine.p[0], mine.p[2]) + 0.003;
      if (mine.p[1] > floor || mine.v[1] > 0) { mine.v[1] -= FALL * h; for (let k = 0; k < 3; k += 1) mine.p[k] += mine.v[k] * h; }
      if (mine.p[1] < floor) { mine.p[1] = floor; mine.v = [0, 0, 0]; }
      if (mine.for < 0.6) continue;
      let near = mine.for > 25;
      for (const car of bout.cars) {
        if (!bout.fair(car) || (car.id === mine.by && mine.for < 2)) continue;
        if (Math.hypot(car.p[0] - mine.p[0], car.p[2] - mine.p[2]) < car.build.wide / 2 + 0.01 && Math.abs(car.p[1] - mine.p[1]) < 0.045) near = true;
      }
      if (!near) continue;
      mine.done = true;
      this.blast(mine.p, { by: mine.by, reach: 0.055, harm: 21, push: 0.22, up: 0.4, roll: 8, how: 'mine' });
    }
    this.mines = this.mines.filter((mine) => !mine.done);
  }
}
export { SMALL };
