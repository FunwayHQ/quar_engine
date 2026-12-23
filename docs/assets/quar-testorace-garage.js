/**
 * TestoRace's four trucks at their real size, one at a time, to walk round
 * and look into: their doors, bonnets and backs open on their hinges, their
 * cabins and engines are fitted out (`quar-testorace-inside.js`), their
 * lamps light, their engines start, rev and shake them, and each has a horn
 * of its own. A page hands its Three.js in.
 *
 * Axes: metres, the origin on the ground under the middle, y up, +z the
 * front, +x the left side.
 */
import { Standing, outlineOf } from './quar-standing.js?v=09936286a9';
import { geometryOf, paint, seen } from './quar-testorace-paint.js?v=c7b1e668a1';
import * as inside from './quar-testorace-inside.js?v=cdb4536140';
import { AXLE, OPENS, STEEL, gloss, inPieces, makeBody } from './quar-testorace-bodies.js?v=6816dcc2be';
import { HELD, RIMS, SPRINGS, axle, sheetOf, tyre } from './quar-testorace-trucks.js?v=f34d9ae804';
import { along, coil, finely, placed, tube } from './quar-testorace-shapes.js?v=e2b3543e4b';
import { Cloud } from './quar-testorace-cloud.js?v=040adedff9';
import { TestoSounds } from './quar-testorace-sounds.js?v=8286a88070';
import { TRUCKS } from './quar-testorace-race.js?v=b78067d727';

export { TRUCKS };

/** What opens on each, in the order of the buttons: its words, and the groups it is in. */
const DOORS = [{ id: 'left', name: 'Left door', parts: ['left'] }, { id: 'right', name: 'Right door', parts: ['right'] }];
export const OPENINGS = {
  quar: [...DOORS, { id: 'bonnet', name: 'Bonnet', parts: ['bonnet'] }, { id: 'back', name: 'Tailgate', parts: ['back'] }],
  dill: [...DOORS, { id: 'bonnet', name: 'Bonnet', parts: ['bonnet'] }, { id: 'back', name: 'Back doors', parts: ['back', 'back2'] }],
  granny: [...DOORS, { id: 'bonnet', name: 'Bonnet', parts: ['bonnet'] }, { id: 'back', name: 'Boot', parts: ['back'] }],
  kettle: [...DOORS, { id: 'bonnet', name: 'Bonnet', parts: ['bonnet', 'bonnet2'] }, { id: 'back', name: 'Boot', parts: ['back'] }],
};

/** Where each breathes out: the end of its left pipe (the right one is its mirror image), and which way. */
const PIPES = {
  quar: { at: [0.92, 1.4, -0.8], way: [0.35, -0.05, -1] },
  dill: { at: [1.0, 1.5, -0.12], way: [0.5, -0.05, -1] },
  granny: { at: [0.94, 1.42, -0.82], way: [0.35, -0.05, -1] },
  kettle: { at: [1.06, 1.44, -0.76], way: [0.35, -0.05, -1] },
};
/** The kettle's mouth, and where it steams to. */
const SPOUT = { at: [0, 3.27, 2.26], way: [0, 0.86, 0.5] };
/** What its lamps still show of themselves when they are off. */
const UNLIT = 0.05;
/** How high an engine runs left alone, and with the pedal down (0 to 1). */
const [IDLE, FLAT_OUT] = [0.1, 1];

export class Garage extends Standing {
  /** All four made, a little at a time; `rest` awaited between one step and the next, so that the page stays alive. */
  static async make(THREE, { room = null, rest = async () => {}, calm = false } = {}) {
    await document.fonts?.load?.('800 40px "Atkinson Hyperlegible Next", system-ui, sans-serif', 'QUAR').catch(() => {});
    const garage = new Garage(THREE, { room, calm });
    for (const { id } of TRUCKS) {
      garage.truck(id);
      await rest();
      garage.under(id);
      await rest();
    }
    garage.fitted();
    return garage;
  }

  /** `calm`: for someone who asked for less motion, an engine does not shake its truck. */
  constructor(THREE, { room, calm }) {
    super(THREE, 'monster truck');
    this.calm = calm;
    this.shared = seen(THREE, room);
    // No arena round it: the room it stands in, and a sun of its own.
    this.shared.inArena.value = 0;
    this.shared.floods.value = 0;
    this.shared.lit.value = UNLIT;
    this.plain = paint(THREE, this.shared);
    this.panes = paint(THREE, this.shared, { pane: true });
    this.trucks = {};
    this.engine = { on: false, revs: 0, pressed: false, puffs: 0, turn: 0 };
    this.wheel = finely(1.7, () => inPieces(tyre(false).map(([part, how]) => ({ part, how })))).map((piece) => geometryOf(THREE, piece));
  }

  /** A truck's body, and what opens on it. */
  truck(id) {
    const { THREE } = this;
    const { parts, hinges } = makeBody(id, inside);
    const group = new THREE.Group(), body = new THREE.Group();
    group.name = `truck ${id}`;
    body.name = `body ${id}`;
    group.visible = false;
    group.add(body);
    this.root.add(group);
    const material = paint(THREE, this.shared, { sheet: sheetOf(THREE, id, 2), drawnMetal: id === 'kettle' ? 0.8 : 0 });
    const holders = { body };
    for (const name of OPENS.slice(1)) {
      if (!hinges[name]) continue;
      const { at, axis, angle } = hinges[name];
      const [hinge, inner] = [new THREE.Group(), new THREE.Group()];
      hinge.name = `${name} hinge`;
      hinge.position.fromArray(at);
      inner.position.fromArray(at).negate();
      hinge.add(inner);
      body.add(hinge);
      holders[name] = inner;
      holders[`${name} leaf`] = { hinge, axis: new THREE.Vector3().fromArray(axis), angle };
    }
    for (const name of OPENS) {
      if (!holders[name]) continue;
      for (const [list, how, casts] of [[parts[name].solid, material, true], [parts[name].panes, this.panes, false]]) {
        for (const piece of list) {
          const mesh = new THREE.Mesh(geometryOf(THREE, piece), how);
          mesh.name = `${name}${casts ? '' : ' glass'}`;
          mesh.castShadow = casts;
          mesh.receiveShadow = casts;
          mesh.renderOrder = casts ? 0 : 3;
          holders[name].add(mesh);
        }
      }
    }
    const openings = Object.fromEntries(OPENINGS[id].map((one) => [one.id, { name: one.id, words: one.name, leaves: one.parts.map((part) => holders[`${part} leaf`]), open: 0, speed: 0, wanted: 0 }]));
    this.trucks[id] = { id, group, body, openings, solids: null };
  }

  /** What it stands on: wheels, axles, springs. They stay where they are while the body shakes. */
  under(id) {
    const { THREE } = this;
    const { group } = this.trucks[id];
    const list = [];
    const put = (parts, seat) => { for (const [part, how] of parts) list.push({ part: placed(part, seat), how }); };
    finely(1.5, () => {
      const rims = RIMS[id](), bar = axle();
      const spring = [[coil(0.13, 0.032, { turns: 6, each: 20, sides: 7 }), gloss(SPRINGS[id])], [tube([[0, 0, 0], [0, 0.55, 0]], 0.085, { sides: 10 }), STEEL], [tube([[0, 0.5, 0], [0, 1, 0]], 0.045, { sides: 8 }), STEEL]];
      const link = [[tube([[0, 0, 0], [0, 1, 0]], 0.045, { sides: 8 }), STEEL]];
      const span = (parts, from, to) => { const way = to.map((v, k) => v - from[k]); put(parts, { at: from, ...along(way), size: [1, Math.hypot(...way), 1] }); };
      for (const front of [1, -1]) {
        put(bar, { at: [0, AXLE.y, front * AXLE.z] });
        for (const left of [1, -1]) {
          const seat = { at: [left * AXLE.x, AXLE.y, front * AXLE.z], y: [left, 0, 0], x: [0, 0, -left] };
          put(rims, seat);
          for (const geometry of this.wheel) {
            const mesh = new THREE.Mesh(geometry, this.plain);
            mesh.name = 'tyre';
            mesh.position.fromArray(seat.at);
            mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -left), new THREE.Vector3(left, 0, 0), new THREE.Vector3(0, -1, 0)));
            mesh.castShadow = mesh.receiveShadow = true;
            group.add(mesh);
          }
          for (const [held, parts] of [...HELD.springs.map((one) => [one, spring]), ...HELD.bars.map((one) => [one, link])]) {
            span(parts, [held.axle[0] * left, AXLE.y + held.axle[1], front * (AXLE.z - held.axle[2])], [held.on[0] * left, held.on[1], front * (AXLE.z - held.on[2])]);
          }
        }
      }
    });
    for (const piece of inPieces(list)) {
      const mesh = new THREE.Mesh(geometryOf(THREE, piece), this.plain);
      mesh.name = 'under it';
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  /** Its sun, its shadow, its lamps' light on the floor, its smoke; and each truck's size. */
  fitted() {
    const { THREE } = this;
    const box = new THREE.Box3();
    this.root.updateMatrixWorld(true);
    for (const truck of Object.values(this.trucks)) {
      box.makeEmpty();
      truck.group.traverse((part) => { if (part.isMesh) box.expandByObject(part, true); });
      truck.box = { min: box.min.toArray(), max: box.max.toArray() };
      truck.size = box.getSize(new THREE.Vector3()).toArray();
    }
    const [across, tall, long] = [0, 1, 2].map((k) => Math.max(...Object.values(this.trucks).map((one) => one.size[k])));
    this.most = [across, tall, long];
    const tyres = [1, -1].flatMap((x) => [1, -1].map((z) => [x * AXLE.x, z * AXLE.z, AXLE.wide * 0.86, 0.95, 1]));
    this.makeShadow({ width: across, length: long, reach: 4.5, sun: [2.6, 7, 3.4], ground: 15, bright: 2.2, shade: 0.62, patches: [[0, 0, 2.2, long - 0.6, 0.55], ...tyres] });
    this.makeGlow({
      ahead: { wide: 5, long: 6, spots: [[0.33, 0.36, 0.3, 0.36], [0.67, 0.36, 0.3, 0.36], [0.5, 0.45, 0.5, 0.45]], at: long / 2 + 2.9 },
      behind: { wide: 3.4, long: 2, at: -long / 2 - 0.5 },
    });
    this.smoke = new Cloud(THREE, 90);
    this.smoke.points.name = 'smoke';
    this.root.add(this.smoke.points);
    this.choose(TRUCKS[0].id);
  }

  /** What it reflects: a picture of every direction round it (`CarRoom`'s), `bright` times as bright. */
  reflect(picture, bright = 1) { this.shared.room.value = picture; this.shared.bright.value = bright; }

  /** The truck to be seen, everything on it shut; its engine off. */
  choose(id) {
    const next = this.trucks[id] ?? this.trucks[TRUCKS[0].id];
    for (const truck of Object.values(this.trucks)) truck.group.visible = truck === next;
    this.chosen = next.id;
    this.number = TRUCKS.findIndex((one) => one.id === next.id);
    this.openings = next.openings;
    this.box = next.box;
    this.size = next.size;
    for (const opening of Object.values(next.openings)) { opening.wanted = opening.speed = 0; this.turn(opening, 0); }
    Object.assign(this.engine, { on: false, pressed: false, revs: 0 });
    this.smoke.clear();
  }

  hingesOf(opening) { return opening.leaves.map((one) => one.hinge); }

  partAlong(origin, direction) {
    const truck = this.trucks[this.chosen];
    this.solids = truck.solids ??= this.solidParts(truck.group);
    return super.partAlong(origin, direction);
  }

  turn(opening, share) {
    opening.open = share;
    for (const { hinge, axis, angle } of opening.leaves) hinge.quaternion.setFromAxisAngle(axis, angle * share);
  }

  setLights(on) {
    this.lights = Boolean(on);
    this.glow.visible = this.lights;
  }

  /** The engine started or stopped, and its pedal pressed or let go. */
  setEngine(on) {
    this.engine.on = Boolean(on);
    if (!on) this.engine.pressed = false;
  }

  rev(pressed) { this.engine.pressed = Boolean(pressed) && this.engine.on; }

  update(dt, camera = null, high = 0) {
    super.update(dt);
    const step = Math.min(dt, 0.1);
    const { engine, shared, smoke } = this;
    shared.lit.value += ((this.lights ? 1 : UNLIT) - shared.lit.value) * Math.min(1, step * 14);
    const wants = !engine.on ? 0 : engine.pressed ? FLAT_OUT : IDLE;
    engine.revs += (wants - engine.revs) * Math.min(1, step * (wants > engine.revs ? 5 : 2.6));
    if (!engine.on && engine.revs < 0.004) engine.revs = 0;
    // It shakes on its springs, more so slowly turning; a stab at the pedal leans it to the right.
    const { body } = this.trucks[this.chosen];
    const share = this.calm ? 0 : Math.min(1, engine.revs / IDLE);
    engine.turn += step * (46 + 90 * engine.revs);
    const rough = share * (1 - 0.6 * engine.revs);
    body.position.set(0, 0.0022 * rough * Math.sin(engine.turn * 1.31), 0);
    body.rotation.set(0.0006 * rough * Math.sin(engine.turn * 0.83 + 1), 0, 0.0016 * rough * Math.sin(engine.turn) - (this.calm ? 0 : 0.016 * Math.max(0, engine.revs - IDLE)));
    // Its breath, and the kettle's steam.
    if (engine.on) {
      engine.puffs += step * (7 + 26 * engine.revs);
      const at = PIPES[this.chosen], hard = 0.5 + 2.6 * engine.revs;
      const any = (much) => (Math.random() - 0.5) * much;
      while (engine.puffs >= 1) {
        engine.puffs -= 1;
        const s = Math.random() < 0.5 ? 1 : -1;
        if (this.chosen === 'kettle' && Math.random() < 0.55) smoke.emit(...SPOUT.at, any(0.2), SPOUT.way[1] * hard * 0.8 + any(0.2), SPOUT.way[2] * hard * 0.6, [0.95, 0.96, 1], 0.12, 1.3, { grow: 0.7, alpha: 0.3, drag: 1.1, fall: -0.35 });
        else smoke.emit(at.at[0] * s, at.at[1], at.at[2], at.way[0] * s * hard + any(0.25), at.way[1] * hard + any(0.2), at.way[2] * hard + any(0.25), [0.55, 0.55, 0.6], 0.1, 0.8 + 0.5 * Math.random(), { grow: 0.55, alpha: 0.1 + 0.16 * engine.revs, drag: 1.6, fall: -0.25 });
      }
    }
    if (camera && high) smoke.uniforms.scale.value = (high / 2) * camera.projectionMatrix.elements[5] * this.root.scale.x;
    smoke.update(step);
  }

  /** With everything in it called for at once, for the making ready. Gives what puts it back. */
  atItsMost() {
    this.smoke.emit(0, 1, 0, 0, 0, 0, [1, 1, 1], 0.1, 9);
    this.smoke.update(0.01);
    return () => this.smoke.clear();
  }

  /** Where one of them will stand: the outline of the largest. */
  outline() { return outlineOf(this.THREE, { width: this.most[0], length: this.most[2], name: 'truck outline' }); }

  /** One of them by itself, drawn into a 2D canvas (for its button, or the start screen, with what is in `open` open): the page's own renderer lends its hand. */
  picture(canvas, renderer, scene, id, { open = [], from = [8.2, 5.2, 9.2], to = [0, 1.85, 0], fov = 27 } = {}) {
    const { THREE, root } = this;
    const was = { chosen: this.chosen, visible: root.visible, lit: this.shared.lit.value, others: scene.children.map((one) => [one, one.visible]), size: renderer.getSize(new THREE.Vector2()), ratio: renderer.getPixelRatio(), position: root.position.clone(), turn: root.quaternion.clone(), scale: root.scale.x };
    for (const one of scene.children) if (one !== root && !one.isLight) one.visible = false;
    for (const truck of Object.values(this.trucks)) truck.group.visible = truck.id === id;
    for (const name of open) this.turn(this.trucks[id].openings[name], 1);
    root.visible = true;
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.scale.setScalar(1);
    this.fitShadow(1);
    this.shared.lit.value = 1;
    const camera = new THREE.PerspectiveCamera(fov, canvas.width / canvas.height, 0.5, 40);
    camera.position.set(...from);
    camera.lookAt(...to);
    renderer.setPixelRatio(1);
    renderer.setSize(canvas.width, canvas.height, false);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
    renderer.setPixelRatio(was.ratio);
    renderer.setSize(was.size.x, was.size.y, false);
    for (const [one, visible] of was.others) one.visible = visible;
    for (const name of open) this.turn(this.trucks[id].openings[name], 0);
    root.visible = was.visible;
    root.position.copy(was.position);
    root.quaternion.copy(was.turn);
    root.scale.setScalar(was.scale);
    this.shared.lit.value = was.lit;
    for (const truck of Object.values(this.trucks)) truck.group.visible = truck.id === was.chosen;
    renderer.shadowMap.needsUpdate = true;
  }
}

/** Their engines by themselves, their horns, and what their doors say. */
export class GarageSounds extends TestoSounds {
  /** Every frame: truck number `n`'s engine at its revs. */
  idle(n, { revs }, running) {
    if (!this.engine || this.context.state !== 'running') return;
    const { you } = this.engine;
    if (running && revs > 0.01) { this.run(you, n, revs); return; }
    for (const level of [you.level, you.whineLevel]) level.gain.setTargetAtTime(0, this.context.currentTime, 0.08);
  }

  /** The starter turns it over, and it catches. */
  start() { for (const [k, at] of [0, 0.13, 0.26].entries()) { this.tone('sawtooth', 82 + k * 6, 60, 0.1, 0.1, at); this.rush(700, 300, 0.1, 0.07, at); } this.rush(260, 900, 0.35, 0.16, 0.36); }

  stop() { this.tone('sawtooth', 58, 30, 0.35, 0.09); this.rush(500, 120, 0.3, 0.08); }

  /** A handle, then a hinge; or a door that shuts. */
  door(opens) {
    if (opens) { this.tone('triangle', 1500, 900, 0.04, 0.09); this.tone('triangle', 420, 300, 0.07, 0.08, 0.04); this.tone('sine', 170, 260, 0.35, 0.02, 0.1); return; }
    this.tone('sine', 140, 52, 0.16, 0.3, 0.42);
    this.rush(900, 240, 0.09, 0.12, 0.42);
    this.tone('triangle', 1250, 800, 0.04, 0.06, 0.47);
  }

  /** Each its own. */
  horn(n) {
    const chord = (notes, at, long, loud) => { for (const f of notes) { this.tone('sawtooth', f, f, long, loud, at); this.tone('square', f * 1.004, f * 1.004, long, loud * 0.4, at); } };
    if (n === 0) { chord([277, 349, 415], 0, 0.22, 0.09); chord([277, 349, 415, 554], 0.3, 0.75, 0.09); }
    // The van's: up, and down again, not pleased.
    if (n === 1) { this.tone('sawtooth', 150, 330, 0.3, 0.16); this.tone('sawtooth', 330, 120, 0.6, 0.16, 0.3); this.tone('square', 151, 332, 0.3, 0.06); this.tone('square', 332, 121, 0.6, 0.06, 0.3); }
    if (n === 2) { chord([523, 659], 0, 0.12, 0.07); chord([523, 659], 0.2, 0.12, 0.07); this.tone('sine', 2093, 2093, 0.5, 0.05, 0.42); }
    if (n === 3) { this.rush(1500, 3200, 0.8, 0.05); this.whistle(0.09); this.whistle(0.06); }
  }
}
