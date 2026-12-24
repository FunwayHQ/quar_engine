/**
 * TestoRace: monster trucks on your table or your floor. This puts together
 * the arena, its viewers, the four trucks, the effects and the light, by day
 * and by night, and follows a race (`quar-testorace-race.js`) with them. A
 * page hands its Three.js in, puts `root` down, turns and sizes it; `world`
 * holds the dusk that falls over the view.
 *
 * Everything under `root` is in the arena's own metres, about 1.18 by 0.88 m
 * over all, its front (the low stand) towards +z.
 */
import { Arena, MASTS, REACH, ROUND, SUNK } from './quar-testorace-arena.js?v=a1a6c7a5b3';
import { Crowd, FANS } from './quar-testorace-crowd.js?v=93b264cb8c';
import { Effects } from './quar-testorace-effects.js?v=0d1151cc85';
import { Trucks, parked } from './quar-testorace-trucks.js?v=4350648ed5';
import { seen } from './quar-testorace-paint.js?v=bada7d695f';
import { Course, FIELD, LAPS, Race, TRACKS, TRUCKS } from './quar-testorace-race.js?v=b78067d727';

export { Course, FANS, LAPS, Race, REACH, TRACKS, TRUCKS, parked };
export { FINDS, POINTS } from './quar-testorace-race.js?v=b78067d727';
export { TestoSounds } from './quar-testorace-sounds.js?v=1b34ac8e92';

/** Placed before the engine knows sizes: as large as the arena would look from this far. */
export const VIEW_DISTANCE = 1.35;

const lerp = (a, b, t) => a + (b - a) * t;
const hexOf = (n) => `#${n.toString(16).padStart(6, '0')}`;
/** What a stunt is called on the big screen. */
export const STUNTS = { backflip: 'Backflip', frontflip: 'Front flip', air: 'Big air', wheelie: 'Wheelie', car: 'Crushed' };

/** Where the viewers of a round of stands sit: `[x, y, z]` each. */
export function seatsOf({ sections, at, rowsAt, rowPlace }) {
  const rows = [];
  for (let s = 0; s < sections; s += 1) for (let row = 0; row < rowsAt(s); row += 1) for (let k = 0; k < 4; k += 1) { const { y, out } = rowPlace(row); const p = at(s + 0.2 + k * 0.2, out); rows.push([p.x, y, p.z]); }
  return rows;
}

export class TestoSet {
  /** `room` a picture of every direction (`CarRoom.picture`). `rest` awaited between its parts, so that the page stays alive. */
  static async make(THREE, { room = null, lite = false, rest = async () => {} } = {}) {
    const shared = seen(THREE, room);
    const trucks = await Trucks.make(THREE, { shared, lite, rest });
    const arena = new Arena(THREE, { shared, lite });
    await rest();
    const crowd = new Crowd(THREE);
    await rest();
    return new TestoSet(THREE, { shared, trucks, arena, crowd, lite });
  }

  /** `round` and `reach` of the stands it has, `sunk` how deep it goes into the table, `casts` how far shadows fall, for another arena than TestoRace's own. */
  constructor(THREE, { shared, trucks, arena, crowd, lite, effects = new Effects(THREE, { trucks, lite }), name = 'testorace', round = ROUND, reach = REACH, sunk = SUNK, casts = [0.56, 0.42] }) {
    Object.assign(this, { THREE, shared, trucks, arena, crowd, lite, effects, round, reach, casts });
    this.root = new THREE.Group();
    this.root.name = name;
    this.world = new THREE.Group();
    this.world.name = `${name}-dusk`;
    this.content = new THREE.Group();
    this.content.add(arena.group, crowd.group, trucks.group, this.effects.group);
    this.content.position.y = sunk;
    this.root.add(this.content);
    this.courses = {};
    this.races = {};
    this.time = 0;
    /** How dark it is, 0 to 1, and whether night is wanted. */
    this.dark = 0;
    this.night = false;
    this.message = null;
    this.rows = this.seats();
    this.light();
    this.shade();
    this.dusk();
    this.arrow();
    this.setDetail(lite);
  }

  /** Where the viewers sit, for their cameras. */
  seats() {
    return seatsOf(this.round);
  }

  light() {
    const { THREE, root } = this;
    this.sky = new THREE.HemisphereLight(0xffffff, 0x8a6a50, 0.8);
    this.sun = new THREE.DirectionalLight(0xfff4e6, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 2.5;
    root.add(this.sky, this.sun, this.sun.target);
  }

  /** The soft shade it leaves on what it stands on; at night its light. */
  shade() {
    const { THREE, reach } = this;
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(reach.x * 2 + 0.3, reach.z * 2 + 0.3).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { reach: { value: new THREE.Vector3(reach.x - 0.01, reach.z - 0.01, 0.2) }, night: { value: 0 } }, transparent: true, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 reach; uniform float night; varying vec2 at;
        void main() {
          vec2 w = abs(at) - reach.xy + reach.z;
          float far = length(max(w, 0.0)) + min(max(w.x, w.y), 0.0) - reach.z;
          float near = 1.0 - smoothstep(-0.05, 0.13, far);
          gl_FragColor = vec4(mix(vec3(0.02, 0.012, 0.03), vec3(0.24, 0.1, 0.5), night), near * near * mix(0.55, 0.5, night));
        }`,
    }));
    this.under.name = 'shade';
    this.under.position.y = 0.0006;
    this.under.renderOrder = -1;
    this.root.add(this.under);
  }

  /** Night over the camera's picture. Drawn among the solid things and first, so that the arena's lights lie over it. */
  dusk() {
    const { THREE } = this;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.veil = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { dark: { value: 0 } }, transparent: false, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, toneMapped: false,
      vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform float dark; varying vec2 at; void main() { float a = dark * (0.6 + 0.24 * smoothstep(0.35, 1.5, length(at))); gl_FragColor = vec4(vec3(0.012, 0.01, 0.035) * a, a); }',
    }));
    this.veil.frustumCulled = false;
    this.veil.renderOrder = -1000;
    this.veil.visible = false;
    this.world.add(this.veil);
  }

  /** The arrow over your truck. */
  arrow() {
    const { THREE } = this;
    this.yours = new THREE.Mesh(new THREE.ConeGeometry(0.0062, 0.0105, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ toneMapped: false }));
    this.yours.name = 'yours';
    this.content.add(this.yours);
  }

  // -------------------------------------------------------------- what is raced

  course(id) { return (this.courses[id] ??= new Course(TRACKS[id])); }

  /** The arena set out for a track, `truck` yours. Gives the race. */
  use(id, truck, seed = 1) {
    const course = this.course(id);
    if (this.track !== id) {
      this.track = id;
      this.arena.lay(course);
      this.effects.use(course);
    }
    this.race = this.races[id] ??= new Race(course, { seed });
    this.choose(truck);
    return this.race;
  }

  choose(truck) {
    this.race.drive(truck);
    this.yours.material.color.set(FANS[truck]).lerp(new this.THREE.Color(1, 1, 1), 0.15);
    this.rest();
  }

  /** As before anything happened: nothing in the air, no marks. */
  rest() {
    this.effects.rest();
    this.arena.earth.stale = true;
    this.arena.lamps(0, false);
    this.message = null;
    this.shown = null;
    for (const truck of this.race.trucks) truck.steers = truck.flame = 0;
  }

  setNight(on) { this.night = on; }

  /** Drawn lighter: fewer viewers, less in the air, coarser shadows. */
  setDetail(lite) {
    this.lite = lite;
    this.effects.lite = lite;
    this.crowd.people.geometry.instanceCount = Math.round(this.crowd.many * (lite ? 0.58 : 1));
    const size = lite ? 1024 : 2048;
    if (this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
  }

  // -------------------------------------------------------------- what happened

  react(events) {
    const { race, arena, crowd } = this;
    this.effects.react(events, race);
    for (const event of events) {
      const truck = race.trucks[event.bot];
      const tell = (title, words, lasts = 2.2) => { this.message = { title, words, colour: hexOf(FANS[event.bot]), lasts }; this.shown = null; };
      if (event.type === 'light') arena.lamps(event.n, false);
      else if (event.type === 'go') { arena.lamps(0, true); crowd.startWave(); }
      else if (event.type === 'stunt') {
        crowd.delight(event.bot, event.kind === 'wheelie' ? 0.4 : 0.9);
        arena.boardUniforms.flash.value = 1;
        tell(STUNTS[event.kind].toUpperCase(), `${truck.kind.name}  +${event.points}`);
      } else if (event.type === 'crush') crowd.delight(event.bot, 0.3);
      else if (event.type === 'wreck') { crowd.delight((event.bot + 1) % 4, 0.4); tell('OH NO!', truck.kind.name, 1.6); }
      else if (event.type === 'lap' && truck.place === 1) { if (event.lap === race.laps) { crowd.startWave(); tell('FINAL LAP', truck.kind.name); } }
      else if (event.type === 'finish' && event.place === 1) { crowd.delight(event.bot, 1); crowd.startWave(); arena.boardUniforms.flash.value = 1.4; tell('WINNER', truck.kind.name, 6); }
    }
  }

  /** The big screen: what just happened, else who leads. */
  screen(dt) {
    const { race, arena } = this;
    if (this.message) { this.message.lasts -= dt; if (this.message.lasts <= 0) { this.message = null; this.shown = null; } }
    const { phase } = race;
    const key = this.message ? `m${this.message.title}${this.message.words}` : phase === 'racing' || phase === 'finished' ? race.order.map((one) => `${one.id}${one.points}${one.laps}`).join() : phase === 'countdown' ? 'ready' : `t${this.track}`;
    if (key === this.shown) return;
    // (Painted at most four times a second.)
    if (!this.message && this.shown && this.time - (this.paintedAt ?? -1) < 0.25) return;
    this.shown = key;
    this.paintedAt = this.time;
    if (this.message) arena.show(this.message);
    else if (phase === 'racing' || phase === 'finished') arena.show({ rows: race.order.map((one) => ({ name: one.kind.name, colour: hexOf(FANS[one.id]), words: `${one.points}` })) });
    else if (phase === 'countdown') arena.show({ title: 'READY?', words: `${race.laps} laps of ${race.course.track.name}` });
    else arena.show({ title: 'TESTORACE', words: race.course.track.name });
  }

  // -------------------------------------------------------------- each frame

  /** The time, the light, how large a puff is drawn, the ground's paint. */
  passes(dt, camera, renderer) {
    const { THREE, effects } = this;
    this.time += dt;
    const wants = this.night ? 1 : 0;
    this.dark += Math.sign(wants - this.dark) * Math.min(Math.abs(wants - this.dark), dt / 1.6);
    this.lightUp(this.dark);
    this.fitShadow();
    if (!renderer || !camera) return;
    const height = renderer.getDrawingBufferSize(this.size ??= new THREE.Vector2()).y;
    const scale = this.root.getWorldScale(this.scaleNow ??= new THREE.Vector3()).x;
    effects.dust.uniforms.scale.value = effects.lights.uniforms.scale.value = (height / 2) * camera.projectionMatrix.elements[5] * scale;
    this.arena.earth.paint(renderer);
  }

  update(dt, camera, renderer) {
    const { race, arena, crowd, trucks, effects } = this;
    this.passes(dt, camera, renderer);
    for (const truck of race.trucks) truck.steers = (truck.steers ?? 0) + ((truck.mode === 'righting' ? 0 : truck.control.steer * 0.42) - (truck.steers ?? 0)) * Math.min(1, dt * 11);
    trucks.update(race.trucks);
    arena.update(dt);
    const [you, first] = [race.you.p, race.order[0].p];
    crowd.update(dt, { hype: race.hype, watch: race.phase === 'practice' || race.phase === 'still' ? [you[0], you[2]] : [(you[0] + first[0]) / 2, (you[2] + first[2]) / 2] });
    effects.update(dt, { race, renderer, earth: arena.earth, beams: this.beams(), rows: this.rows, night: this.dark });
    this.screen(dt);
    const { p } = race.you;
    this.yours.visible = race.phase !== 'still';
    this.yours.position.set(p[0], p[1] + 0.05 + 0.0025 * Math.sin(this.time * 4), p[2]);
    this.yours.rotation.y = this.time * 1.8;
  }

  /** Day and night: the lamps, the viewers, the dusk over the view. */
  lightUp(dark) {
    const { shared, crowd, sky, sun, arena } = this;
    sky.intensity = lerp(0.95, 0.2, dark);
    sun.intensity = lerp(2.5, 0.85, dark);
    sun.color.setRGB(lerp(1, 0.82, dark), lerp(0.95, 0.86, dark), lerp(0.88, 1, dark));
    shared.bright.value = lerp(1, 0.24, dark);
    shared.floods.value = lerp(0.55, 1.5, dark);
    const u = crowd.uniforms;
    u.night.value = dark;
    u.sky.value.setRGB(lerp(0.62, 0.2, dark), lerp(0.62, 0.17, dark), lerp(0.72, 0.34, dark));
    u.under.value.setRGB(lerp(0.3, 0.1, dark), lerp(0.24, 0.07, dark), lerp(0.24, 0.14, dark));
    u.sunTint.value.setRGB(lerp(0.75, 0.42, dark), lerp(0.72, 0.38, dark), lerp(0.66, 0.52, dark));
    arena.boardUniforms.bright.value = lerp(1, 1.15, dark);
    this.under.material.uniforms.night.value = dark;
    this.veil.visible = dark > 0.004;
    this.veil.material.uniforms.dark.value = dark;
  }

  /** At night each mast's beam follows a truck of its own, and their lamps light the ground before them. */
  beams() {
    const { arena, race, dark } = this;
    const { spots, spotTint } = arena.earth.uniforms;
    if (dark <= 0.004) { for (const one of spots.value) one.w = 0; return []; }
    this.aims ??= MASTS.map(() => [0, 0]);
    return MASTS.map((mast, k) => {
      const truck = race.trucks[k];
      const at = this.aims[k];
      at[0] += (truck.p[0] - at[0]) * 0.12;
      at[1] += (truck.p[2] - at[1]) * 0.12;
      const c = spotTint.value[k].set(FANS[k]).lerp(this.white ??= new this.THREE.Color(1, 1, 1), 0.72);
      spots.value[k].set(at[0], at[1], 0.07, 1.15 * dark);
      const y = this.race.course.heightAt(at[0], at[1]);
      return { from: [mast.x, mast.y + 0.012, mast.z], to: [at[0], y, at[1]], power: (mast.z > 0 ? 0.05 : 0.12) * dark, tint: [c.r, c.g, c.b], wide: 0.018, ends: 0.066 };
    });
  }

  /** The shadow's reach fitted to the arena at whatever size it is drawn. */
  fitShadow() {
    const scale = this.root.getWorldScale(this.scaleNow ??= new this.THREE.Vector3()).x;
    if (Math.abs(scale - (this.shadowScale ?? 0)) < 1e-6) return;
    this.shadowScale = scale;
    const { sun: { shadow }, casts: [x, z] } = this;
    this.sun.position.set(0.5, 1.2, 0.62);
    Object.assign(shadow.camera, { left: -x * scale, right: x * scale, top: z * scale, bottom: -z * scale, near: 0.4 * scale, far: 2.4 * scale });
    shadow.camera.updateProjectionMatrix();
    shadow.bias = -0.0004;
    shadow.normalBias = 0.0005 * scale;
  }

  /** Painted again: what was drawn on the graphics chip went with it. */
  repaint() { this.arena.earth.stale = true; }

  /** With everything in it called for at once, for the making ready. Gives what puts it back. */
  atItsMost(renderer) {
    const { effects, trucks, race, arena } = this;
    arena.earth.paint(renderer);
    effects.marks.prime(renderer, arena.earth.marks);
    effects.lights.emit(0, 0.1, 0, 0, 0, 0, [1, 1, 1], 0.01, 9);
    effects.dust.emit(0, 0.1, 0, 0, 0, 0, [1, 1, 1], 0.01, 9);
    effects.party([0, 0.1, 0], 3);
    effects.fire(0.5);
    for (const truck of race.trucks) for (const wheel of truck.wheels) wheel.on = true;
    trucks.update(race.trucks);
    this.root.updateMatrixWorld(true);
    race.trucks.slice(0, 2).forEach((truck) => effects.fling(truck, 'bonnet'));
    return () => { this.rest(); };
  }

  // -------------------------------------------------------------- its picture

  /**
   * Drawn into a 2D canvas: from `from` towards `to` (in the arena's metres),
   * `across` degrees wide, `only` a truck by itself, else all of it.
   */
  picture(canvas, renderer, scene, { from, to, across = 40, only = null }) {
    const { THREE, root } = this;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const wide = Math.floor(Math.min(size.x, (size.y * canvas.width) / canvas.height)), high = Math.floor((wide * canvas.height) / canvas.width);
    const camera = new THREE.PerspectiveCamera((2 * Math.atan(Math.tan((across * Math.PI) / 360) * (size.y / wide)) * 180) / Math.PI, size.x / size.y, 0.01, 10);
    camera.position.set(...from);
    camera.lookAt(...to);
    camera.updateMatrixWorld();
    const kept = { visible: root.visible, position: root.position.clone(), turn: root.quaternion.clone(), scale: root.scale.clone(), parent: root.parent };
    const hidden = [];
    const hide = (one) => { if (one.visible) { one.visible = false; hidden.push(one); } };
    try {
      if (!kept.parent) scene.add(root);
      root.visible = true;
      root.position.set(0, 0, 0);
      root.quaternion.identity();
      root.scale.setScalar(1);
      hide(this.under);
      if (only !== null) {
        for (const one of [this.arena.group, this.crowd.group, this.effects.group, this.yours]) hide(one);
        this.lightUp(0);
        this.fitShadow();
        this.alone(only, hide);
      } else this.update(0, camera, renderer);
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
      const g = canvas.getContext('2d');
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.drawImage(renderer.domElement, (size.x - wide) / 2, (size.y - high) / 2, wide, high, 0, 0, canvas.width, canvas.height);
    } finally {
      for (const one of hidden) one.visible = true;
      root.visible = kept.visible;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.turn);
      root.scale.copy(kept.scale);
      if (!kept.parent) root.removeFromParent();
      this.shadowScale = 0;
      this.again();
      renderer.clear();
    }
  }

  /** One of the trucks by itself, in the middle; and all of them where they are. */
  alone(only, hide) {
    const { trucks, race } = this;
    trucks.update(race.trucks.map((truck, k) => parked(0, k === only ? 0 : 9, 0)));
    trucks.trucks.forEach(({ whole }, k) => { if (k !== only) hide(whole); });
  }

  again() { this.trucks.update(this.race.trucks); }

  // -------------------------------------------------------------- in the room

  /** Where a place in the arena is in the room, and the other way round. */
  toWorld(at) { return this.content.localToWorld(new this.THREE.Vector3(...at)); }
  toSet(point) { return this.content.worldToLocal(point.clone()).toArray(); }

  dispose() { for (const one of [this.arena, this.crowd, this.effects, this.trucks]) one.dispose(); }
}

/** The outline to aim with: the arena's edge and the way round in it, laid flat; dashed where the floor under it is only assumed. */
export function arenaOutline(THREE, course, { dashed = false } = {}) {
  const { group, strip } = stripsOn(THREE);
  strip(edgeOf(ROUND), 0.004, 0xffffff, 0.95, dashed);
  strip(course.outline ? course.samples.filter((_, i) => i % 4 === 0).map((q) => [q.x, q.z]) : [], course.half * 0.82, 0x9a5cff, dashed ? 0.34 : 0.55, false);
  return group;
}

/** Where a round of stands ends, `[x, z]` each. */
export const edgeOf = (round) => Array.from({ length: round.sections * 6 }, (_, k) => { const u = k / 6; const p = round.at(u, round.wall.thick + round.rowsAt(Math.floor(u)) * round.row.deep); return [p.x, p.z]; });

/** Closed strips laid flat: `strip(points, half its width, colour, opacity, whether it is dashed)`. */
export function stripsOn(THREE) {
  const group = new THREE.Group();
  const strip = (points, half, colour, opacity, gaps) => {
    const position = [], index = [];
    const n = points.length;
    const far = [0];
    for (let k = 1; k <= n; k += 1) far.push(far[k - 1] + Math.hypot(points[k % n][0] - points[k - 1][0], points[k % n][1] - points[k - 1][1]));
    for (let k = 0; k <= n; k += 1) {
      const [a, b] = [points[(k + n - 1) % n], points[(k + 1) % n]], [x, z] = points[k % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [nx, nz] = [((b[1] - a[1]) / l) * half, (-(b[0] - a[0]) / l) * half];
      position.push(x + nx, 0, z + nz, x - nx, 0, z - nz);
      if (k && !(gaps && Math.floor(far[k] / 0.035) % 2)) { const i = k * 2; index.push(i - 2, i - 1, i, i, i - 1, i + 1); }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })));
  };
  return { group, strip };
}

/** A track drawn small, for its button. */
export function drawTrack(canvas, course) {
  const g = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const k = Math.min(w / (FIELD.x * 2 + 0.04), h / (FIELD.z * 2 + 0.04));
  const at = (x, z) => [w / 2 + x * k, h / 2 + z * k];
  const path = () => { g.beginPath(); course.samples.forEach((q, i) => { if (i % 4 === 0) g[i ? 'lineTo' : 'moveTo'](...at(q.x, q.z)); }); g.closePath(); };
  g.clearRect(0, 0, w, h);
  g.lineJoin = 'round';
  const colour = { dust: ['#7a4c2c', '#d9a066'], ember: ['#3a1d26', '#d0714e'], mud: ['#4b3522', '#a57a4c'], snow: ['#9db7dc', '#ffffff'] }[course.track.ground];
  g.fillStyle = colour[0];
  const [x0, z0] = at(-FIELD.x, -FIELD.z);
  g.beginPath();
  g.roundRect(x0, z0, FIELD.x * 2 * k, FIELD.z * 2 * k, FIELD.corner * k);
  g.fill();
  path();
  g.strokeStyle = colour[1];
  g.lineWidth = course.half * 1.7 * k;
  g.stroke();
  for (const car of course.cars) { const [x, y] = at(car.x, car.z); g.fillStyle = '#ff5a4a'; g.beginPath(); g.arc(x, y, 0.012 * k, 0, 7); g.fill(); }
  const s = course.at(0);
  const [x, y] = at(s.x, s.z);
  g.save();
  g.translate(x, y);
  g.rotate(Math.atan2(s.tz, s.tx));
  g.fillStyle = '#ffffff';
  g.fillRect(-1.5, -course.half * 0.85 * k, 3, course.half * 1.7 * k);
  g.restore();
}
