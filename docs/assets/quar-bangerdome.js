/**
 * Bangerdome: eight vehicles in a dome on your table or your floor, by ramming
 * or with weapons, in four arenas. This puts together the dome, its viewers,
 * the vehicles, the effects and the light, follows a bout
 * (`quar-bangerdome-bout.js`) with them, and shows the best knock-out again,
 * slowly, when it is over. TestoRace's set is under it. A page hands its
 * Three.js in, puts `root` down, turns and sizes it; `world` holds the dusk.
 */
import { Crowd } from './quar-testorace-crowd.js?v=93b264cb8c';
import { TestoSet, edgeOf, seatsOf, stripsOn } from './quar-testorace.js?v=604403162d';
import { seen } from './quar-testorace-paint.js?v=bada7d695f';
import { Cars, parked } from './quar-bangerdome-cars.js?v=5b08582e67';
import { ARENAS, Bout, CUP, Cup, FINDS, Ground, KINDS, MODES, ORDER, RING, TRICKS, Tape, smooth } from './quar-bangerdome-bout.js?v=86260d01f4';
import { CROWN } from './quar-bangerdome-sets.js?v=e1d4562620';
import { Dome, REACH, ROUND, SUNK } from './quar-bangerdome-dome.js?v=53181f3425';
import { Havoc } from './quar-bangerdome-effects.js?v=64e6a3d23f';

export { ARENAS, Bout, CUP, Cup, FINDS, Ground, KINDS, MODES, ORDER, REACH, RING, TRICKS, parked, seatsOf };
export { BangerSounds } from './quar-bangerdome-sounds.js?v=f3d00419e4';

/** Placed before the engine knows sizes: as large as the dome would look from this far. */
export const VIEW_DISTANCE = 1.4;

/** Whose people sit where: four of the nine, their colours and what their boards say. */
const FANS = ['quar', 'tow', 'fire', 'plough'].map((id) => KINDS.findIndex((kind) => kind.id === id));
const SIGNS = [['GO QUAR!', 0], ['HOOK ’EM', 1], ['SOAK ’EM', 2], ['PLOUGH ON', 3], ['BANG!', 0], ['TIPPY!', 1], ['WET! WET!', 2], ['MOO', 3]];

const hexOf = (n) => `#${n.toString(16).padStart(6, '0')}`;
const rgbOf = (n) => [16, 8, 0].map((shift) => (((n >> shift) & 255) / 255) ** 2.2 * 1.8);
/** What the big screen says of how one went out. */
const HOW = { lava: 'cooked', fall: 'over the edge', crane: 'dropped', time: 'out of time' };

/** A knock-out shown again: how long before and after it, of how many frames at least, and how slowly. */
const BEFORE_S = 1.5, AFTER_S = 0.95, ENOUGH = 8;
const LONGEST_FRAME_S = 0.1;
const SLOWLY = (from) => (from < -0.5 ? 0.8 : from < 0.34 ? 0.24 : 0.55);

export class BangerSet extends TestoSet {
  /** `room` a picture of every direction (`CarRoom.picture`). `rest` awaited between its parts, so that the page stays alive. */
  static async make(THREE, { room = null, lite = false, rest = async () => {} } = {}) {
    const shared = seen(THREE, room);
    const cars = await Cars.make(THREE, { shared, lite, rest });
    const dome = new Dome(THREE, { shared, lite });
    await rest();
    const crowd = new Crowd(THREE, { round: ROUND, boards: SIGNS, fans: FANS.map((k) => KINDS[k].colour) });
    await rest();
    return new BangerSet(THREE, { shared, cars, dome, crowd, lite, effects: new Havoc(THREE, { cars, dome, lite }) });
  }

  constructor(THREE, { shared, cars, dome, crowd, lite, effects }) {
    dome.earth = dome.floor;
    super(THREE, { shared, trucks: cars, arena: dome, crowd, lite, effects, name: 'bangerdome', round: ROUND, reach: REACH, sunk: SUNK, casts: [0.64, 0.52] });
    Object.assign(this, { cars, dome });
    this.grounds = {};
    /** What just happened, kept; the best knock-out of a bout; what is being shown again. */
    this.tape = new Tape(5);
    this.best = null;
    this.replay = null;
    /** Where most looks go: the last hard knock. */
    this.hot = [0, 0];
    this.aims = Array.from({ length: 4 }, () => [0, 0]);
    this.yours.geometry.scale(1.15, 1.15, 1.15);
  }

  // -------------------------------------------------------------- what is fought

  ground(id) { return (this.grounds[id] ??= new Ground(id)); }

  /** The dome set out for an arena: `mode` 'derby' or 'battle', `yours` which of the nine. Gives the bout. */
  use(id, { mode = 'derby', yours = 0, seed = 1 } = {}) {
    const ground = this.ground(id);
    if (this.arenaId !== id) {
      this.arenaId = id;
      this.dome.lay(ground);
      this.effects.use(ground);
    }
    this.bout = new Bout(ground, { mode, yours, seed });
    this.effects.yoursIs = yours;
    this.yours.material.color.set(KINDS[yours].colour).lerp(new this.THREE.Color(1, 1, 1), 0.15);
    this.rest();
    return this.bout;
  }

  rest() {
    this.effects.rest();
    this.dome.floor.stale = true;
    this.dome.shows(null);
    this.tape.wipe();
    Object.assign(this, { message: null, shown: null, best: null, replay: null, asked: null });
    if (this.bout) for (const car of this.bout.cars) car.steers = 0;
  }

  // -------------------------------------------------------------- what happened

  /** What the bout told of, `dt` after the last. */
  react(events, dt = 1 / 60) {
    const { bout, tape, effects } = this;
    effects.react(events, this.live());
    if (bout.phase !== 'over') tape.keep(bout, dt, events);
    for (const event of events) this.heard(event);
    // The knock-out is on the tape as soon as what comes after it is too.
    if (this.asked && (tape.at >= this.asked.when + AFTER_S || bout.phase === 'over')) {
      const { when, ...what } = this.asked;
      const cut = tape.cut(when - BEFORE_S, when + AFTER_S);
      // (Drawn slowly, there may be too little of it to show: then the one before it stays.)
      if (cut.frames.length >= ENOUGH || !this.best) this.best = { ...what, hit: when, tape: cut };
      this.asked = null;
    }
  }

  heard(event) {
    const { bout, dome, crowd } = this;
    const { type } = event;
    const car = event.id === null ? null : bout.by(event.id);
    const colour = car ? hexOf(car.kind.colour) : '#ffffff';
    const tell = (title, words, lasts = 2, tint = colour) => { this.message = { title, words, colour: tint, lasts }; this.shown = null; };
    const cheer = (id, much) => { const k = FANS.indexOf(id); crowd.delight(k < 0 ? Math.floor(Math.random() * 4) : k, much); };
    if (['bang', 'out', 'burst', 'fallen', 'fell'].includes(type) && event.at) this.hot = [event.at[0], event.at[2]];
    if (type === 'light') dome.blaze([1.9, 0.12, 0.08], 0.5);
    else if (type === 'go') { dome.blaze([0.2, 1.9, 0.5], 1.2); crowd.startWave(); }
    else if (type === 'out') {
      const by = event.by === null ? null : bout.by(event.by);
      tell('OUT!', by ? `${car.kind.name}, by ${by.kind.name}` : `${car.kind.name}, ${HOW[event.how] ?? 'broken'}`, 2.4);
      dome.blaze(rgbOf(car.kind.colour), 1.1);
      dome.boardUniforms.flash.value = 1;
      if (by) cheer(by.id, 0.9);
      cheer(car.id, 0.3);
      // The last one in a derby is shown again; in a battle the last of yours, else of anybody's.
      const worth = bout.mode === 'derby' ? 0 : event.by === bout.yours ? 2 : event.id === bout.yours ? 1 : 0;
      if (bout.phase !== 'practice' && (!this.best || worth >= this.best.worth)) this.asked = { when: this.tape.at, worth, id: event.id, by: event.by };
    } else if (type === 'twice') { tell('TWICE THE DAMAGE', 'Finish it', 2.6, '#ff6a3a'); dome.blaze([1.9, 0.2, 0.05], 2.4); crowd.startWave(); }
    else if (type === 'last') { if (event.n <= 10) tell(String(event.n), 'seconds left', 0.95, '#ffd24a'); }
    else if (type === 'grabbed') tell('GOING UP', car.kind.name, 1.6);
    else if (type === 'fell') tell('MIND THE EDGE', car.kind.name, 1.8);
    else if (type === 'fallen' && event.what === 'tower') { tell('TIMBER!', 'There goes the clock tower', 2.4, '#ffd24a'); crowd.startWave(); }
    else if (type === 'won') { tell('WINNER', car.kind.name, 6); dome.blaze(rgbOf(car.kind.colour), 5); cheer(car.id, 1); crowd.startWave(); dome.boardUniforms.flash.value = 1.4; }
  }

  // -------------------------------------------------------------- shown again

  /** Whether there is a knock-out to be shown again, and enough of it on the tape. */
  get canShow() { return Boolean(this.best) && this.best.tape.frames.length >= ENOUGH; }

  /** The best knock-out once more, slowly. False where there is none. */
  showAgain() {
    const { best } = this;
    if (!this.canShow) return false;
    this.effects.rest();
    this.dome.floor.stale = true;
    this.replay = { ...best, at: best.tape.begins, told: 0 };
    this.message = null;
    this.shown = null;
    return true;
  }

  skip() {
    if (!this.replay) return;
    this.replay = null;
    this.shown = null;
    this.dome.shows(null);
    this.effects.rest();
  }

  /** How it was then; what happened since the last frame of it is in `told`, for the ears. */
  replays(dt) {
    const { replay } = this;
    const { tape, hit } = replay;
    replay.slow = SLOWLY(replay.at - hit);
    // (A frame that took long, as after a look at another app, moves it on no further than this: it is not missed.)
    replay.at += Math.min(dt, LONGEST_FRAME_S) * replay.slow;
    const view = tape.show(replay.at);
    const events = [];
    while (replay.told < tape.events.length && tape.events[replay.told].when <= replay.at) events.push(tape.events[replay.told++]);
    this.effects.react(events, view);
    this.told = events;
    const victim = view.cars.find((car) => car.id === replay.id);
    if (victim) this.hot = [victim.p[0], victim.p[2]];
    if (replay.at >= tape.ends) this.skip();
    return view;
  }

  /** What the big screen shows meanwhile: the two of them from near by, drawn small onto the canvas before the view itself is, and copied off it. */
  closeUp(renderer, view) {
    const { THREE, root, dome } = this;
    const { replay } = this;
    if (!replay || this.lite || renderer.xr.isPresenting || !root.parent) return;
    this.frame = (this.frame ?? 0) + 1;
    if (this.frame % 2) return;
    const scene = root.parent;
    const one = (id) => view.cars.find((car) => car.id === id);
    const victim = one(replay.id), other = one(replay.by) ?? victim;
    if (!victim) return;
    const [wide, high] = [512, 288], ratio = renderer.getPixelRatio();
    this.near ??= Object.assign(new THREE.PerspectiveCamera(34, wide / high, 0.004, 8), { matrixAutoUpdate: true });
    this.film ??= Object.assign(new THREE.FramebufferTexture(wide, high), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    // Half round them while it lasts, low, from the side of the one who watches.
    const middle = victim.p.map((v, k) => (v * 2 + other.p[k]) / 3), t = (replay.at - replay.hit + BEFORE_S) / (BEFORE_S + AFTER_S);
    const round = 1.2 + 1.1 * t, far = 0.2 - 0.05 * smooth(0.2, 0.7, t);
    const at = (this.v3 ??= new THREE.Vector3()).set(...middle);
    const aim = (this.nearAt ??= at.clone());
    if (t < 0.05) aim.copy(at); else aim.lerp(at, 0.16);
    const from = [aim.x + Math.cos(round) * far, Math.max(aim.y, 0.02) + 0.062, aim.z + Math.sin(round) * far];
    this.near.position.copy(this.content.localToWorld(at.set(...from)));
    this.near.up.set(0, 1, 0);
    this.near.lookAt(this.content.localToWorld(at.copy(aim)));
    this.near.updateMatrixWorld();
    const kept = { view: renderer.getViewport(new THREE.Vector4()), scissor: renderer.getScissor(new THREE.Vector4()), test: renderer.getScissorTest(), shadows: renderer.shadowMap.autoUpdate, clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), back: scene.background };
    renderer.setViewport(0, 0, wide / ratio, high / ratio);
    renderer.setScissor(0, 0, wide / ratio, high / ratio);
    renderer.setScissorTest(true);
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x1a1220, 1);
    renderer.clear();
    dome.hung.visible = this.under.visible = false;
    renderer.render(scene, this.near);
    dome.hung.visible = this.under.visible = true;
    renderer.copyFramebufferToTexture(this.film);
    renderer.setClearColor(kept.clear, kept.alpha);
    renderer.clear();
    renderer.setViewport(kept.view);
    renderer.setScissor(kept.scissor);
    renderer.setScissorTest(kept.test);
    renderer.shadowMap.autoUpdate = kept.shadows;
    dome.shows(this.film);
  }

  // -------------------------------------------------------------- the big screen

  screen(dt) {
    const { bout, dome, replay } = this;
    if (this.message) { this.message.lasts -= dt; if (this.message.lasts <= 0) { this.message = null; this.shown = null; } }
    const { phase, mode } = bout;
    const derby = mode === 'derby', left = (car) => `${Math.max(1, Math.round((1 - car.harm) * 100))}%`;
    const fights = ['on', 'ending', 'over'].includes(phase);
    const key = replay ? 'again' : this.message ? `m${this.message.title}${this.message.words}` : fights ? bout.order.map((car) => `${car.id}${derby ? left(car) + car.out : car.knocks}`).join() : phase === 'countdown' ? 'ready' : `t${bout.ground.id}`;
    if (key === this.shown) return;
    // (Painted at most four times a second.)
    if (!this.message && this.shown && this.time - (this.paintedAt ?? -1) < 0.25) return;
    this.shown = key;
    this.paintedAt = this.time;
    if (replay) dome.show({ title: 'ONCE MORE', words: 'Slowly', colour: hexOf(KINDS[replay.by ?? replay.id].colour) });
    else if (this.message) dome.show(this.message);
    else if (fights) dome.show({ rows: bout.order.map((car) => ({ name: car.kind.name, colour: hexOf(car.kind.colour), words: derby ? (car.out === null ? left(car) : 'out') : String(car.knocks), out: derby && car.out !== null })) });
    else if (phase === 'countdown') dome.show({ title: 'READY?', words: `${MODES[mode].name} on ${ARENAS[bout.ground.id].name}` });
    else dome.show({ title: 'BANGERDOME', words: ARENAS[bout.ground.id].name });
  }

  // -------------------------------------------------------------- each frame

  /** The bout as it is now. */
  live() {
    const { cars, ground, crane, arms } = this.bout;
    return { cars, things: ground.things, finds: ground.finds, lava: ground.lava, crane, shots: arms.shots, mines: arms.mines, slicks: ground.slicks };
  }

  update(dt, camera, renderer) {
    const { bout, dome, crowd, cars, effects } = this;
    this.passes(dt, camera, renderer);
    for (const car of bout.cars) car.steers = (car.steers ?? 0) + ((car.mode === 'drive' || car.mode === 'air' ? car.control.steer * 0.46 : 0) - (car.steers ?? 0)) * Math.min(1, dt * 11);
    this.told = null;
    const view = this.replay ? this.replays(dt) : this.live();
    const slow = this.replay ? dt * this.replay.slow : dt;
    cars.update(view.cars);
    dome.update(slow, view);
    const you = view.cars.find((car) => car.id === bout.yours) ?? view.cars[0];
    const { hot } = this;
    const watch = bout.phase === 'practice' || bout.phase === 'still' ? [you.p[0], you.p[2]] : [(you.p[0] + hot[0] * 2) / 3, (you.p[2] + hot[1] * 2) / 3];
    crowd.update(dt, { hype: this.replay ? 0.8 : bout.hype, watch });
    effects.update(slow, { view, renderer, floor: this.replay ? null : dome.floor, beams: this.beams(view), rows: this.rows, night: this.dark, bars: !this.replay && bout.phase !== 'still' });
    this.screen(dt);
    this.yours.visible = bout.phase !== 'still' && !this.replay && you.mode !== 'gone' && you.mode !== 'hoisted' && you.out === null;
    this.yours.position.set(you.p[0], you.p[1] + you.build.high * 0.62 + 0.026 + 0.0025 * Math.sin(this.time * 4), you.p[2]);
    this.yours.rotation.y = this.time * 1.8;
    if (renderer) this.closeUp(renderer, view);
  }

  /** At night four beams from the crown: on you, on the hottest place, on the next two. What goes off lights the ground by day too. */
  beams(view) {
    const { dome, bout, dark, effects } = this;
    const { spots, spotTint } = dome.floor.uniforms;
    for (const one of spots.value) one.w = 0;
    const flares = effects.glows;
    const beams = [];
    if (dark > 0.004) {
      const running = view.cars.filter((car) => car.out === null && car.mode !== 'gone');
      const you = view.cars.find((car) => car.id === bout.yours);
      const by = [...running].sort((a, b) => Math.hypot(a.p[0] - this.hot[0], a.p[2] - this.hot[1]) - Math.hypot(b.p[0] - this.hot[0], b.p[2] - this.hot[1])).filter((car) => car !== you);
      [you, ...by].slice(0, 4).forEach((car, k) => {
        if (!car) return;
        const at = this.aims[k];
        at[0] += (car.p[0] - at[0]) * 0.1;
        at[1] += (car.p[2] - at[1]) * 0.1;
        const c = spotTint.value[k].set(car.kind.colour).lerp(this.white ??= new this.THREE.Color(1, 1, 1), 0.68);
        spots.value[k].set(at[0], at[1], 0.075, 1.2 * dark);
        const a = 0.6 + k * 1.6;
        beams.push({ from: [CROWN.x + Math.cos(a) * CROWN.r, CROWN.y - 0.006, CROWN.z + Math.sin(a) * CROWN.r], to: [at[0], bout.ground.heightAt(at[0], at[1]), at[1]], power: 0.085 * dark, tint: [c.r, c.g, c.b], wide: 0.008, ends: 0.07 });
      });
    }
    flares.slice(-2).forEach((one, k) => { spotTint.value[3 - k].setRGB(1.7, 0.85, 0.35); spots.value[3 - k].set(one.p[0], one.p[2], 0.1 + 0.05 * one.power, 2.2 * one.power * (1 - one.for / one.lasts)); });
    return beams;
  }

  /** With everything in it called for at once, for the making ready. Gives what puts it back. */
  atItsMost(renderer) {
    const { effects, bout, dome } = this;
    dome.floor.paint(renderer);
    effects.marks.prime(renderer, dome.floor.marks);
    effects.lights.emit(0, 0.1, 0, 0, 0, 0, [1, 1, 1], 0.01, 9);
    effects.dust.emit(0, 0.1, 0, 0, 0, 0, [1, 1, 1], 0.01, 9);
    effects.party([0, 0.1, 0], 3);
    effects.fire(0.5);
    const [first, second] = bout.cars;
    Object.assign(first, { tangled: 1, safe: 1, magnet: 1, punch: { for: 0.1, out: 1 }, hook: { on: second.id, for: 1 }, harm: 0.9 });
    const from = bout.arms;
    for (const type of ['rocket', 'pickle', 'cork', 'net']) from.shots.push({ id: from.next++, type, by: second.id, p: [0, 0.1, 0], v: [0.3, 0, 0], for: 0.1, lasts: 1 });
    from.mines.push({ id: from.next++, by: second.id, p: [0.1, 0.05, 0.1], for: 1, v: [0, 0, 0] });
    bout.ground.slicks.push({ kind: 'oil', x: 0, z: 0.1, r: 0.03, left: 5, lasts: 6, by: 0, y: 0 });
    effects.say('boom', [0, 0.1, 0]);
    const hung = bout.cars[2];
    Object.assign(hung, { mode: 'hoisted', rights: 0.8, goes: null, from: { p: [...hung.p], q: [...hung.q] } });
    dome.setOf(bout.ground);
    this.dark = 0.5;
    this.update(1 / 60, null, null);
    this.dark = 0;
    this.root.updateMatrixWorld(true);
    bout.cars.slice(0, 2).forEach((car) => effects.fling(car, 'bonnet'));
    return () => { bout.reset(); this.rest(); this.lightUp(0); };
  }

  // -------------------------------------------------------------- its picture

  alone(only) { this.cars.update([parked(KINDS[only].id, 0, 0)]); }

  again() { this.cars.update(this.bout.cars); }

  dispose() {
    super.dispose();
    this.film?.dispose();
  }
}

/** The outline to aim with: the dome's edge and its floor, laid flat; dashed where the floor under it is only assumed. */
export function domeOutline(THREE, { dashed = false } = {}) {
  const { group, strip } = stripsOn(THREE);
  strip(edgeOf(ROUND), 0.004, 0xffffff, 0.95, dashed);
  const field = Array.from({ length: ROUND.sections * 6 }, (_, k) => { const p = ROUND.at(k / 6, -0.02); return [p.x, p.z]; });
  strip(field, 0.018, 0xff8a2a, dashed ? 0.34 : 0.55, false);
  return group;
}
