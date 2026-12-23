/**
 * Mogsworth's life: what he wants, what he does about it, and where he is while he does it. No Three.js here, so that Node can live a day of it.
 * Metres, y up; `heading` is the way he faces, about y, 0 along +z (as he is made).
 */
export const seeded = (seed) => { let s = (Math.floor(seed) * 48271 + 11) % 2147483647 || 1; return () => { s = (s * 48271) % 2147483647; return s / 2147483647; }; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const flat = (a, b) => Math.hypot(b[0] - a[0], b[2] - a[2]);
export const bearing = (a, b) => Math.atan2(b[0] - a[0], b[2] - a[2]);
export const turnTo = (from, to) => { let d = (to - from) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };
const ahead = (at, heading, far) => [at[0] + Math.sin(heading) * far, at[1], at[2] + Math.cos(heading) * far];

/** How fast each want grows while you are with him (the share of it in a second), and while you are away (in an hour). */
export const WANTS = {
  food: { here: 1 / 420, away: 1 / 9 }, sleep: { here: 1 / 520, away: 1 / 14 },
  play: { here: 1 / 260, away: 1 / 6 }, love: { here: 1 / 300, away: 1 / 8 },
  mischief: { here: 1 / 200, away: 1 / 10 }, scratch: { here: 1 / 240, away: 1 / 8 }, wash: { here: 1 / 170, away: 1 / 5 },
};
export const BOWL = { most: 5, helping: 1 };
/** The tray is clean at 0; he puts up with this many before he will not go in. */
/** `high`: how high he stands on the litter. */
export const TRAY = { standsFor: 3, wide: 0.42, deep: 0.32, high: 0.032 };
export const BODY = { long: 0.42, reach: 0.17, walk: 0.42, trot: 1.05, turn: 2.6 };
/** Furniture he can put his paws on standing, and furniture he can jump on to. */
/** What he is doing while he is off the ground, or about to be: nothing breaks into it. */
const LEAPING = ['gather', 'jump', 'landed'];
export const TOPS = { paws: [0.26, 0.56], jump: [0.2, 1.15] };
/** Furniture lower than this he goes round; under anything higher he walks. */
export const UNDER = 0.58;
/** How far ahead of him his paw reaches as he pushes something (metres, as measured on his skin), and half a cup. */
export const TAP = { near: 0.12, far: 0.234, cup: 0.041 };
export const LEAVES_AFTER = { poo: [50, 110], pee: [70, 150] };

const nearestOn = (p, a, b) => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = clamp(((p[0] - a[0]) * dx + (p[2] - a[1]) * dz) / (dx * dx + dz * dz || 1));
  return { at: [a[0] + dx * t, a[1] + dz * t], t, long: Math.hypot(dx, dz) };
};
export const insideOf = (outline, x, z) => {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [xi, zi] = outline[i]; const [xj, zj] = outline[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

export class Life {
  /** `kept`: what `keep()` gave on another visit, and `hours` since then. */
  constructor({ seed = 1, kept = null, hours = 0 } = {}) {
    this.rand = seeded(seed);
    this.wants = { food: 0.45, sleep: 0.2, play: 0.4, love: 0.35, mischief: 0.3, scratch: 0.3, wash: 0.3 };
    this.inside = []; // what he has eaten and has to leave: { kind, after }
    this.bowl = 3; this.tray = 0; this.mess = []; this.trust = 0.35; this.age = 0;
    this.room = { home: [0, 0, 0], reach: 1.5, floor: null, tops: [], walls: [], bowl: null, tray: null, cup: null };
    this.at = [0, 0, 0]; this.heading = 0; this.speed = 0; this.gait = 0; this.on = null;
    this.act = 'stand'; this.since = 0; this.detail = {}; this.look = null; this.call = null; this.purring = 0; this.stroked = 0;
    this.news = []; this.person = null; this.toy = null; this.script = null; this.name = 'arrive'; this.after = {};
    this.paused = false;
    if (kept) this.back(kept, hours);
  }

  say(kind, more = {}) { this.news.push({ kind, ...more }); }
  take() { const all = this.news; this.news = []; return all; }

  /** What outlives a visit. */
  keep() { return { version: 1, wants: { ...this.wants }, bowl: this.bowl, tray: this.tray, mess: this.mess.map((m) => ({ ...m })), trust: this.trust, age: this.age }; }
  back(kept, hours) {
    if (kept?.version !== 1) return;
    const h = clamp(Number(hours) || 0, 0, 72);
    for (const k of Object.keys(this.wants)) if (Number.isFinite(kept.wants?.[k])) this.wants[k] = clamp(kept.wants[k] + WANTS[k].away * h);
    this.bowl = clamp(Number(kept.bowl) || 0, 0, BOWL.most); this.tray = Math.max(0, Math.floor(Number(kept.tray) || 0));
    this.trust = clamp(Number(kept.trust) || 0); this.age = Math.max(0, Number(kept.age) || 0);
    this.mess = (Array.isArray(kept.mess) ? kept.mess : []).filter((m) => m && (m.kind === 'poo' || m.kind === 'pee') && Array.isArray(m.at) && m.at.length === 3 && m.at.every(Number.isFinite)).slice(0, 6);
    // While you were out he slept, ate what there was, and went where he had to.
    this.wants.sleep = clamp(this.wants.sleep - h * 0.12);
    const ate = Math.min(this.bowl, Math.floor(h / 4)); this.bowl -= ate;
    if (ate) this.wants.food = clamp(this.wants.food - ate * 0.45);
    this.tray += Math.min(3, ate + Math.floor(h / 6));
  }

  /** His mood in a word, the strongest want first. */
  mood() {
    if (this.act === 'sleep') return 'asleep';
    if (this.stroked > 0.3) return this.purring > 0.3 ? 'purring' : 'being stroked';
    if (this.upset > 0) return 'cross';
    if (this.wants.food > 0.75) return this.bowl > 0 ? 'hungry' : 'hungry, and his bowl is empty';
    if (this.tray >= TRAY.standsFor) return 'offended by his tray';
    const [name, much] = Object.entries(this.wants).sort((a, b) => b[1] - a[1])[0];
    if (much < 0.5) return 'content';
    return { food: 'peckish', sleep: 'sleepy', play: 'playful', love: 'after some company', mischief: 'up to something', scratch: 'itching to scratch', wash: 'tidying himself' }[name];
  }

  // What you do.
  fill() { const had = this.bowl; this.bowl = Math.min(BOWL.most, this.bowl + 3); if (this.bowl > had) { this.say('filled'); this.called = 'bowl'; } return this.bowl - had; }
  cleanTray() { const had = this.tray; this.tray = 0; if (had) { this.say('cleaned', { what: 'tray' }); this.trust = clamp(this.trust + 0.04); } return had; }
  cleanUp(index) { const [gone] = this.mess.splice(index, 1); if (gone) this.say('cleaned', { what: gone.kind }); return gone ?? null; }
  /** Called: he comes, if he feels like it (he is a cat). */
  callHim() { const comes = this.rand() < 0.35 + 0.5 * this.trust + (this.wants.love - 0.5) * 0.3 && !['tray', 'accident', 'sleep'].includes(this.name); this.say(comes ? 'coming' : 'ignores'); if (comes) this.begin('come'); return comes; }
  /** A hand (or a finger) on him: `where` 'head', 'back', 'belly' or 'tail'; `speed` how fast it goes, in metres a second. */
  stroke(where, dt, speed = 0.15) {
    if (this.act === 'jump') return 'no';
    const nice = where === 'head' ? 1 : where === 'back' ? 0.85 : where === 'tail' ? -0.5 : this.trust > 0.75 ? 0.5 : -0.8;
    const gently = speed < 0.7 ? 1 : -0.6;
    this.annoyed = clamp((this.annoyed ?? 0) + (Math.min(nice, gently) < 0 ? dt * 0.55 : -dt * 0.3));
    this.touched = { where, at: this.age };
    if (Math.min(nice, gently) < 0) {
      if (this.annoyed > 0.6) { this.annoyed = 0; this.upset = 6; this.stroked = 0; this.trust = clamp(this.trust - 0.05); this.say('hiss'); if (this.name !== 'tray') this.begin('leave'); return 'hiss'; }
      return 'minds';
    }
    this.stroked = clamp(this.stroked + dt * 1.6 * nice);
    this.wants.love = clamp(this.wants.love - dt * 0.06); this.trust = clamp(this.trust + dt * 0.0035);
    if (this.stroked > 0.35 && !['stroked', 'sleep', 'tray', 'accident', 'eat'].includes(this.name)) this.begin('stroked');
    return 'likes';
  }

  // Finding his way.
  /** Whether he may stand there: on the floor he knows, near home, clear of walls and of what stands on the floor. */
  free(x, z, clear = 0.14, but = null) {
    const { home, reach, floor, walls } = this.room;
    if (floor && floor.length > 2 ? !insideOf(floor, x, z) : Math.hypot(x - home[0], z - home[2]) > reach) return false;
    for (const w of walls) {
      const near = nearestOn([x, 0, z], w.a, w.b);
      const off = (x - w.a[0]) * w.out[0] + (z - w.a[1]) * w.out[1];
      if (Math.hypot(x - near.at[0], z - near.at[1]) < clear || (near.t > 0 && near.t < 1 && off < clear)) return false;
    }
    // A couch is solid; a table is not, to a cat.
    for (const top of this.room.tops) {
      if (top.y > UNDER) continue;
      if (insideOf(top.outline, x, z)) return false;
      for (let i = 0; i < top.outline.length; i += 1) { const near = nearestOn([x, 0, z], top.outline[i], top.outline[(i + 1) % top.outline.length]); if (Math.hypot(x - near.at[0], z - near.at[1]) < clear * 0.75) return false; }
    }
    for (const thing of this.things()) if (thing.name !== but && Math.hypot(x - thing.at[0], z - thing.at[2]) < thing.wide + clear * 0.55) return false;
    return true;
  }
  things() {
    const list = [];
    if (this.room.bowl) list.push({ name: 'bowl', at: this.room.bowl.at, wide: 0.08 });
    if (this.room.tray) list.push({ name: 'tray', at: this.room.tray.at, wide: 0.23 });
    for (const m of this.mess) list.push({ name: 'mess', at: m.at, wide: 0.07 });
    return list;
  }
  somewhere(near = null, within = 9) {
    for (let i = 0; i < 60; i += 1) {
      const [hx, , hz] = near ?? this.room.home; const r = Math.min(within, this.room.floor ? 3 : this.room.reach) * Math.sqrt(this.rand()); const a = this.rand() * Math.PI * 2;
      const [x, z] = [hx + r * Math.cos(a), hz + r * Math.sin(a)];
      if (this.free(x, z, 0.2)) return [x, 0, z];
    }
    return [...this.room.home];
  }
  /** Where to stand at a piece of furniture's edge, facing it; null where none of it can be reached. */
  edgeOf(top) {
    let best = null;
    for (let i = 0; i < top.outline.length; i += 1) {
      const [a, b] = [top.outline[i], top.outline[(i + 1) % top.outline.length]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (long < 0.2) continue;
      for (const t of [0.5, 0.3, 0.7]) {
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        let n = [(b[1] - a[1]) / long, -(b[0] - a[0]) / long];
        if (insideOf(top.outline, p[0] + n[0] * 0.03, p[1] + n[1] * 0.03)) n = [-n[0], -n[1]];
        const stand = [p[0] + n[0] * 0.2, 0, p[1] + n[1] * 0.2];
        if (!this.free(stand[0], stand[2], 0.1)) continue;
        const far = flat(this.at, stand) * (0.8 + 0.4 * this.rand());
        if (!best || far < best.far) best = { far, edge: [p[0], top.y, p[1]], stand, faces: Math.atan2(-n[0], -n[1]), top };
      }
    }
    return best;
  }
  /** Where to stand at a wall to scratch it. */
  wallSpot() {
    let best = null;
    for (const w of this.room.walls) {
      const long = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
      for (let i = 0; i < 6; i += 1) {
        const t = clamp(0.5 + (this.rand() - 0.5) * (1 - 0.3 / Math.max(long, 0.31)));
        const p = [w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t];
        const stand = [p[0] + w.out[0] * 0.19, 0, p[1] + w.out[1] * 0.19];
        if (!this.free(stand[0], stand[2], 0.12)) continue;
        const far = flat(this.at, stand);
        if (!best || far < best.far) best = { far, stand, wall: [p[0], 0, p[1]], faces: Math.atan2(-w.out[0], -w.out[1]) };
      }
    }
    return best;
  }

  // What he does: each is a script that runs until it ends or something better comes along.
  *hold(act, seconds, detail = {}) { this.act = act; this.since = 0; this.detail = detail; this.speed = 0; while (this.since < seconds) yield; }
  *turn(to) {
    if (Math.abs(turnTo(this.heading, to)) < 0.06) return;
    this.act = 'walk'; this.since = 0; this.detail = { turning: true };
    while (Math.abs(turnTo(this.heading, to)) > 0.03) {
      const d = turnTo(this.heading, to); const go = Math.sign(d) * Math.min(Math.abs(d), BODY.turn * this.dt * Math.min(1, 0.25 + Math.abs(d)));
      this.heading += go; this.speed = 0.12; this.gait += this.dt * 1.1; yield;
    }
    this.heading = to; this.speed = 0;
  }
  *go(to, { pace = BODY.walk, stop = 0.012, but = null, longest = 20 } = {}) {
    if (this.on) yield* this.down();
    this.act = 'walk'; this.since = 0; this.detail = {};
    let side = 0; let stuck = 0;
    while (this.since < longest) {
      const goal = typeof to === 'function' ? to() : to;
      const far = flat(this.at, goal);
      if (!goal || far < stop) break;
      let want = bearing(this.at, goal);
      // Something in the way: round it, by the side he has already chosen.
      const look = Math.min(far, 0.26);
      const clear = (way) => { const p = ahead(this.at, way, look); return this.free(p[0], p[2], 0.11, but); };
      if (far > 0.1 && !clear(want)) {
        let found = null;
        for (let k = 1; k <= 9 && found === null; k += 1) for (const s of side ? [side, -side] : [1, -1]) if (found === null && clear(want + s * k * 0.3)) { found = want + s * k * 0.3; side = s; }
        if (found === null) { stuck += this.dt; if (stuck > 1.2) break; } else want = found;
      } else side = 0;
      const d = turnTo(this.heading, want);
      this.heading += Math.sign(d) * Math.min(Math.abs(d), BODY.turn * (pace / BODY.walk) ** 0.4 * this.dt);
      const aim = pace * clamp(1.15 - Math.abs(d) * 0.9, 0.08, 1) * clamp(far / 0.16, 0.22, 1);
      this.speed += clamp(aim - this.speed, -3 * this.dt, 1.6 * this.dt);
      const step = Math.min(this.speed * this.dt, far);
      // The last few centimetres he shuffles straight there.
      const way = far < 0.05 ? want : this.heading;
      const to_ = [this.at[0] + Math.sin(way) * step, 0, this.at[2] + Math.cos(way) * step];
      // Never off the floor he knows, nor into a wall: he turns on the spot there instead.
      const { floor, walls } = this.room;
      if ((!floor || floor.length < 3 || insideOf(floor, to_[0], to_[2]) || !insideOf(floor, this.at[0], this.at[2])) && !walls.some((w) => { const near = nearestOn(to_, w.a, w.b); return near.t > 0 && near.t < 1 && (to_[0] - w.a[0]) * w.out[0] + (to_[2] - w.a[1]) * w.out[1] < 0.03; })) this.at = to_;
      else this.speed = 0;
      this.gait += step / strideOf(this.speed);
      yield;
    }
    this.speed = 0;
  }
  /** `to` a place, or a function giving it once he has gathered himself. */
  *jumpTo(where, y, seconds, gather = 0.55) {
    const from = [...this.at];
    yield* this.hold('gather', gather, { up: y - from[1] });
    const to = typeof where === 'function' ? where() : where;
    this.act = 'jump'; this.since = 0; this.detail = { from, to, seconds, up: y - from[1] }; this.say('jump', { up: y > from[1] });
    const top = Math.max(from[1], y) + (y > from[1] ? 0.1 : 0.05);
    while (this.since < seconds) {
      const s = this.since / seconds;
      // Up on one parabola and down on another, met at the top.
      const crest = y > from[1] ? 0.72 : 0.24;
      const h = s < crest ? from[1] + (top - from[1]) * (1 - (1 - s / crest) ** 2) : top - (top - y) * ((s - crest) / (1 - crest)) ** 2;
      this.at = [from[0] + (to[0] - from[0]) * s, h, from[2] + (to[2] - from[2]) * s];
      yield;
    }
    this.at = [to[0], y, to[2]];
    this.say('land', { hard: from[1] - y });
    yield* this.hold('landed', 0.32, { hard: from[1] - y });
  }
  *down() {
    const top = this.on; if (!top) return;
    let best = null;
    for (let i = 0; i < 24; i += 1) {
      const a = this.heading + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.26; const p = ahead(this.at, a, 0);
      for (let r = 0.1; r < 1.6; r += 0.05) { const q = ahead(p, a, r); if (!insideOf(top.outline, q[0], q[2])) { const land = ahead(p, a, r + 0.34); if (this.free(land[0], land[2], 0.12) && (!best || r + i * 0.02 < best.score)) best = { score: r + i * 0.02, a, edge: ahead(p, a, r - 0.09), land }; break; } }
    }
    if (!best) { const land = this.somewhere(); best = { a: bearing(this.at, land), edge: this.at, land }; }
    yield* this.turn(best.a);
    yield* this.across(best.edge);
    this.on = null;
    yield* this.jumpTo([best.land[0], 0, best.land[2]], 0, 0.3 + 0.16 * Math.sqrt(top.y));
  }
  /** A few steps on top of something. */
  *across(to) {
    this.act = 'walk'; this.since = 0; this.detail = {};
    while (flat(this.at, to) > 0.012 && this.since < 5) {
      const far = flat(this.at, to); const want = bearing(this.at, to); const d = turnTo(this.heading, want);
      this.heading += Math.sign(d) * Math.min(Math.abs(d), BODY.turn * this.dt);
      this.speed = 0.26 * clamp(1.15 - Math.abs(d), 0.06, 1) * clamp(far / 0.1, 0.25, 1);
      const step = Math.min(far, this.speed * this.dt); const way = far < 0.05 ? want : this.heading;
      this.at = [this.at[0] + Math.sin(way) * step, this.at[1], this.at[2] + Math.cos(way) * step]; this.gait += step / strideOf(this.speed);
      yield;
    }
    this.speed = 0;
  }
  *meow(kind) { this.call = { kind, since: 0 }; this.say('call', { call: kind }); yield* this.hold(this.act === 'sit' ? 'sit' : 'stand', 1.3); }

  *doArrive() { yield* this.hold('sit', 2.2); this.look = 'person'; this.call = { kind: 'trill', since: 0 }; this.say('call', { call: 'trill' }); yield* this.hold('sit', 1.8); }
  *doWander() { yield* this.go(this.somewhere()); this.look = this.rand() < 0.5 ? 'person' : null; yield* this.hold(this.rand() < 0.6 ? 'sit' : 'stand', 2 + 4 * this.rand()); }
  *doEat() {
    const bowl = this.room.bowl; const from = this.beside(bowl.at, 0.19, 'bowl');
    yield* this.go(from, { but: 'bowl', pace: this.wants.food > 0.7 ? 0.7 : BODY.walk }); yield* this.turn(bearing(this.at, bowl.at));
    if (this.bowl <= 0) {
      // Nothing there: he looks at it, then at you.
      yield* this.hold('sniff', 1.4); yield* this.hold('sit', 0.6); this.look = 'person'; yield* this.meow('plead'); this.say('empty');
      yield* this.hold('sit', 2.5); if (this.rand() < 0.5) yield* this.meow('meow'); this.after.eat = 25; return;
    }
    this.act = 'eat'; this.since = 0; this.detail = {}; let bite = 0;
    const seconds = 7 + 5 * this.rand();
    while (this.since < seconds) { bite -= this.dt; if (bite < 0) { bite = 0.42; this.say('crunch'); } yield; }
    this.bowl = Math.max(0, this.bowl - BOWL.helping); this.wants.food = clamp(this.wants.food - 0.7);
    const wait = ([a, b]) => a + (b - a) * this.rand();
    this.inside.push({ kind: 'pee', after: wait(LEAVES_AFTER.pee) }); if (this.rand() < 0.75) this.inside.push({ kind: 'poo', after: wait(LEAVES_AFTER.poo) });
    this.say('ate', { left: this.bowl }); this.wants.wash = clamp(this.wants.wash + 0.45);
    yield* this.hold('stand', 0.7);
  }
  /** A place this far from a thing, on the side he comes from, or as near to that as is free. */
  beside(at, far, but, from = bearing(at, this.at)) {
    for (let k = 0; k < 13; k += 1) { const a = from + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5; const p = ahead(at, a, far); if (this.free(p[0], p[2], 0.09, but)) return [p[0], 0, p[2]]; }
    const p = ahead(at, from, far); return [p[0], 0, p[2]];
  }
  *doTray() {
    const { at, turn = 0 } = this.room.tray; const kind = this.due()?.kind ?? 'pee';
    if (this.tray >= TRAY.standsFor) {
      yield* this.go(this.beside(at, 0.36, 'tray'), { but: 'tray', pace: 0.6 }); yield* this.turn(bearing(this.at, at)); yield* this.hold('sniff', 1.6);
      this.look = 'person'; yield* this.meow('yowl'); this.say('refuses'); yield* this.doAccident(); return;
    }
    yield* this.go(this.beside(at, 0.4, 'tray'), { but: 'tray', pace: 0.6 }); yield* this.turn(bearing(this.at, at));
    yield* this.jumpTo([at[0], 0, at[2]], TRAY.high, 0.36); yield* this.turn(this.heading + (Math.abs(turnTo(this.heading, turn)) < Math.PI / 2 ? turnTo(this.heading, turn) : turnTo(this.heading, turn + Math.PI)));
    yield* this.dig(1.6); yield* this.hold('squat', kind === 'poo' ? 4.6 : 3.4, { kind });
    this.leave(kind); this.tray += 1; this.say('went', { what: kind, where: 'tray', used: this.tray });
    yield* this.turn(this.heading + Math.PI * (this.rand() < 0.5 ? 0.8 : -0.8)); yield* this.dig(2.4);
    const out = this.beside(at, 0.46, 'tray', this.heading); yield* this.turn(bearing(this.at, out)); yield* this.jumpTo(out, 0, 0.36);
    yield* this.go(this.somewhere(at, 0.9), { but: 'tray', pace: kind === 'poo' && this.rand() < 0.5 ? BODY.trot : BODY.walk });
  }
  *dig(seconds) { this.act = 'dig'; this.since = 0; this.detail = {}; let next = 0.2; while (this.since < seconds) { if (this.since > next) { next += 0.36; this.say('dig'); } yield; } }
  *doAccident() {
    const kind = this.due()?.kind ?? 'pee';
    yield* this.go(this.somewhere(this.at, 1.2)); yield* this.hold('squat', kind === 'poo' ? 4.4 : 3.2, { kind });
    this.leave(kind); const at = ahead(this.at, this.heading, -0.12);
    this.mess.push({ kind, at: [at[0], 0, at[2]], turn: this.rand() * 6 }); this.say('went', { what: kind, where: 'floor' });
    // He walks off as if it were someone else's.
    yield* this.go(this.somewhere(this.at, 1.4), { pace: 0.6 }); this.look = null; yield* this.hold('sit', 3);
  }
  leave(kind) { const i = this.inside.findIndex((one) => one.kind === kind); if (i >= 0) this.inside.splice(i, 1); }
  due() { return this.inside.find((one) => one.after <= 0) ?? null; }
  *doSleep() {
    const high = this.room.tops.filter((t) => t.y > 0.2 && t.y < 0.7 && t.soft); const top = high.length && this.rand() < 0.75 ? high[Math.floor(this.rand() * high.length)] : null;
    if (top) yield* this.up(top); else yield* this.go(this.somewhere());
    yield* this.turn(this.heading + Math.PI * 1.4 * (this.rand() < 0.5 ? 1 : -1)); yield* this.hold('loaf', 3); this.say('sleeps');
    this.act = 'sleep'; this.since = 0; this.detail = {}; const seconds = 25 + 25 * this.rand();
    while (this.since < seconds && this.wants.sleep > 0.02) { this.wants.sleep = clamp(this.wants.sleep - this.dt / 45); yield; }
    this.say('wakes'); yield* this.hold('stretch', 2.6); this.wants.sleep = Math.min(this.wants.sleep, 0.1);
  }
  /** Up on to a piece of furniture; false if there is no way up. */
  *up(top) {
    const spot = this.on === top ? null : this.edgeOf(top);
    if (this.on === top) return true; if (!spot) return false;
    yield* this.go(spot.stand); yield* this.turn(spot.faces); this.look = 'up'; yield* this.hold('stand', 0.5);
    let on = ahead(spot.edge, spot.faces, 0.2); if (!insideOf(top.outline, on[0], on[2])) on = ahead(spot.edge, spot.faces, 0.1);
    yield* this.jumpTo(on, top.y, 0.34 + 0.24 * Math.sqrt(top.y)); this.on = top; this.look = null; this.say('up', { top: top.id }); return true;
  }
  *doClimb() {
    const top = this.pick(this.room.tops.filter((t) => t.y >= TOPS.jump[0] && t.y <= TOPS.jump[1] && this.edgeOf(t))); if (!top) return;
    if (!(yield* this.up(top))) return;
    const cup = this.room.cup; this.wants.mischief = clamp(this.wants.mischief - 0.35);
    if (cup && cup.top === top.id && !cup.fallen) { yield* this.push(cup); return; }
    const mid = middleOf(top.outline); yield* this.across([this.at[0] + (mid[0] - this.at[0]) * 0.5, 0, this.at[2] + (mid[1] - this.at[2]) * 0.5]);
    this.look = 'person'; yield* this.hold('sit', 3); yield* this.hold('loaf', 6 + 8 * this.rand());
  }
  *push(cup) {
    const way = Math.atan2(cup.out[0], cup.out[1]);
    yield* this.across(ahead(cup.at, way + Math.PI, 0.3)); yield* this.turn(bearing(this.at, cup.at)); yield* this.hold('sit', 1.2); this.look = 'cup'; yield* this.hold('sit', 1);
    // A push, a look at you, a shuffle after it, another push.
    for (let n = 0; n < 9 && !cup.fallen; n += 1) {
      const near = ahead(cup.at, way + Math.PI, TAP.far + TAP.cup - 0.02 - 0.028 * this.rand());
      if (flat(this.at, near) > 0.006) { yield* this.across(near); yield* this.turn(bearing(this.at, cup.at)); }
      this.look = n % 2 ? 'person' : 'cup'; yield* this.hold('sit', 0.7 + 0.9 * this.rand());
      this.act = 'tap'; this.since = 0; this.detail = {}; let met = false;
      while (this.since < 0.62) {
        // The cup goes where his paw pushes it, and no further.
        const paw = TAP.near + (TAP.far - TAP.near) * Math.sin(Math.PI * clamp(this.since / 0.56)) + TAP.cup; const more = paw - flat(this.at, cup.at);
        if (more > 0 && !cup.fallen) { if (!met) { met = true; this.say('tap'); } cup.at = [cup.at[0] + cup.out[0] * more, cup.at[1], cup.at[2] + cup.out[1] * more]; cup.slid = (cup.slid ?? 0) + more; if (cup.slid >= cup.toEdge) { cup.fallen = true; this.say('knocked', { at: [...cup.at] }); } }
        yield;
      }
    }
    this.look = 'cup'; yield* this.hold('sit', 1.6); this.look = 'person'; yield* this.hold('sit', 2); this.wants.mischief = 0.05;
  }
  *doPaws() {
    const spots = this.room.tops.filter((t) => t.y >= TOPS.paws[0] && t.y <= TOPS.paws[1]).map((t) => this.edgeOf(t)).filter(Boolean); const spot = this.pick(spots); if (!spot) return;
    yield* this.go(spot.stand); yield* this.turn(spot.faces); this.look = null;
    yield* this.hold('paws', 5 + 5 * this.rand(), { y: spot.top.y, edge: spot.edge }); this.say('paws', { top: spot.top.id });
    this.wants.mischief = clamp(this.wants.mischief - 0.3); yield* this.hold('stand', 0.6);
  }
  *doScratch() {
    const spot = this.wallSpot(); if (!spot) return;
    yield* this.go(spot.stand); yield* this.turn(spot.faces); this.act = 'scratch'; this.since = 0; this.detail = { wall: spot.wall };
    const seconds = 4 + 3 * this.rand(); let next = 0.7;
    while (this.since < seconds) { if (this.since > next) { next += 0.44; this.say('scratch', { at: spot.wall }); } yield; }
    this.wants.scratch = 0.05; yield* this.hold('stand', 0.6); yield* this.hold('stretch', 2.2);
  }
  *doWash() { if (!this.on) yield* this.go(this.somewhere(this.at, 0.6)); yield* this.hold('sit', 0.8); yield* this.hold('wash', 6 + 6 * this.rand()); this.wants.wash = 0.05; yield* this.hold('sit', 1); }
  *doCome() {
    const p = this.person; if (!p) return;
    yield* this.go(() => { const me = this.person ?? p; return this.beside([me[0], 0, me[2]], 0.55, null); }, { pace: 0.7, stop: 0.08 });
    this.look = 'person'; if (this.person) yield* this.turn(bearing(this.at, this.person)); if (this.rand() < 0.6) { this.call = { kind: 'trill', since: 0 }; this.say('call', { call: 'trill' }); }
    yield* this.hold('sit', 4 + 4 * this.rand()); if (this.wants.love > 0.6) yield* this.meow('mew');
    this.wants.love = clamp(this.wants.love - 0.22);
  }
  *doStroked() {
    this.look = null; const lying = this.act === 'loaf' || this.act === 'sit'; if (!lying) yield* this.hold('stand', 0.6);
    this.act = lying ? this.act : 'stroked'; this.since = 0; this.detail = {};
    while (this.stroked > 0.02) { if (this.act === 'stroked' && this.since > 7) { this.act = 'loaf'; this.since = 0; } yield; }
    yield* this.hold(this.act === 'loaf' ? 'loaf' : 'sit', 2);
  }
  *doLeave() { this.look = null; yield* this.go(this.somewhere(), { pace: BODY.trot }); yield* this.hold('sit', 4); }
  /** After the toy: he watches it, creeps, wriggles and springs. */
  *doHunt() {
    while (this.toy) {
      const toy = this.toy; this.look = 'toy'; const far = flat(this.at, toy.at);
      if (far > 0.55) { yield* this.go(() => { const t = this.toy ?? toy; const a = bearing(t.at, this.at); return ahead([t.at[0], 0, t.at[2]], a, 0.42); }, { pace: far > 1 ? BODY.trot : 0.3, stop: 0.07, longest: 3 }); continue; }
      yield* this.turn(bearing(this.at, toy.at)); yield* this.hold('stalk', 0.7 + 0.8 * this.rand()); if (!this.toy) break;
      const at = this.toy.at; if (flat(this.at, at) > 0.8 || at[1] > 0.55) continue;
      // He springs at where it will be, as he judges it: a slow one he seldom misses, a quick one often.
      const judged = 0.5 + 0.75 * this.rand();
      yield* this.jumpTo(() => { const t = this.toy?.at ?? at; const [u, w] = this.toyGoes ?? [0, 0]; const then = [t[0] + u * 0.32 * judged, 0, t[2] + w * 0.32 * judged]; const near = ahead(this.at, bearing(this.at, then), Math.min(0.95, Math.max(0.08, flat(this.at, then) - 0.14))); return this.free(near[0], near[2], 0.08) ? [near[0], 0, near[2]] : [...this.at]; }, 0, 0.3, 0.42);
      const caught = this.toy && flat(this.at, this.toy.at) < 0.24; this.say(caught ? 'pounced' : 'missed'); this.wants.play = clamp(this.wants.play - (caught ? 0.16 : 0.05)); if (caught) { this.toy.held = true; yield* this.hold('bat', 1.5); if (this.toy) this.toy.held = false; }
      if (this.wants.play < 0.04) { this.toyBores = 30; yield* this.hold('sit', 3); return; }
    }
  }
  pick(list) { return list.length ? list[Math.floor(this.rand() * list.length) % list.length] : null; }

  /** Something else to do, from now on; in the middle of a leap, once he has landed (broken off there, he dropped through the table). */
  begin(name) {
    if (this.script && LEAPING.includes(this.act)) { this.next = name; return; }
    this.next = null;
    this.name = name; this.call = null;
    this.script = this[`do${name[0].toUpperCase()}${name.slice(1)}`]();
  }
  /** What he would most like to do next. */
  choose() {
    const w = this.wants; const r = this.room; const list = [];
    const add = (name, score) => { if (!(this.after[name] > 0)) list.push([name, score * (0.75 + 0.5 * this.rand())]); };
    if (this.due()) return r.tray ? 'tray' : 'accident';
    if (r.bowl) add('eat', w.food > 0.35 ? w.food ** 1.5 * 1.7 : 0);
    add('sleep', w.sleep > 0.55 ? w.sleep ** 2 * 1.3 : 0); add('wash', w.wash ** 2 * 0.8); add('wander', 0.3);
    if (r.walls.length) add('scratch', w.scratch ** 2 * 1.05);
    if (r.tops.some((t) => t.y >= TOPS.paws[0] && t.y <= TOPS.paws[1])) add('paws', w.mischief ** 1.5 * 0.95);
    if (r.tops.some((t) => t.y >= TOPS.jump[0] && t.y <= TOPS.jump[1])) add('climb', w.mischief ** 1.5 * (r.cup && !r.cup.fallen ? 1.15 : 0.9));
    if (this.person) add('come', w.love ** 1.5 * (0.5 + 0.6 * this.trust));
    return list.sort((a, b) => b[1] - a[1])[0][0];
  }

  step(seconds) {
    if (this.paused || !(seconds > 0)) return;
    this.dt = Math.min(seconds, 0.1); const dt = this.dt; this.age += dt; this.since += dt;
    if (this.act !== 'sleep') for (const k of Object.keys(this.wants)) this.wants[k] = clamp(this.wants[k] + WANTS[k].here * dt);
    for (const one of this.inside) one.after -= dt;
    for (const k of Object.keys(this.after)) this.after[k] -= dt;
    this.upset = Math.max(0, (this.upset ?? 0) - dt); this.toyBores = Math.max(0, (this.toyBores ?? 0) - dt);
    if (!this.touched || this.age - this.touched.at > 0.35) this.stroked = clamp(this.stroked - dt * 0.7);
    this.purring = clamp(this.purring + dt * (this.stroked > 0.4 || (this.act === 'loaf' && this.trust > 0.6 && this.stroked > 0.05) ? 0.7 : -0.45));
    if (this.call) { this.call.since += dt; if (this.call.since > 1.8) this.call = null; }
    // Food in the bowl, or the toy moving, is worth leaving off for.
    if (this.called === 'bowl' && this.wants.food > 0.3 && !['eat', 'tray', 'accident', 'sleep'].includes(this.name)) this.begin('eat');
    if (this.called === 'bowl') { this.called = null; this.after.eat = 0; }
    // How fast the feather goes, for his spring.
    if (this.toy) { const [x, , z] = this.toy.at; if (this.toyWas) { const k = Math.min(1, dt * 9); const goes = this.toyGoes ?? [0, 0]; this.toyGoes = [goes[0] + ((x - this.toyWas[0]) / dt - goes[0]) * k, goes[1] + ((z - this.toyWas[1]) / dt - goes[1]) * k]; } this.toyWas = [x, z]; } else { this.toyWas = null; this.toyGoes = null; }
    if (this.toy && !this.toyBores && this.wants.play > 0.1 && (['wander', 'come', 'wash', 'paws', 'arrive', 'leave'].includes(this.name) || (this.name === 'stroked' && this.stroked < 0.15)) && !(this.upset > 0) && !this.on) this.begin('hunt');
    if (this.next && !LEAPING.includes(this.act)) this.begin(this.next);
    if (!this.script) this.begin(this.next ?? (this.name === 'arrive' ? 'arrive' : this.choose()));
    if (this.script.next().done) { this.after[this.name] = Math.max(this.after[this.name] ?? 0, { eat: 12, wander: 0, climb: 25, paws: 25, scratch: 30, wash: 20, come: 45 }[this.name] ?? 0); this.look = null; this.script = null; this.name = 'next'; }
  }
}
/** How far he goes in one round of his steps: longer the faster. */
export const strideOf = (speed) => 0.2 + 0.36 * clamp(speed, 0, 1.2);
const middleOf = (outline) => outline.reduce((s, p) => [s[0] + p[0] / outline.length, s[1] + p[1] / outline.length], [0, 0]);
