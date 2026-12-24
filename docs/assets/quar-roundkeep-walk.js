/**
 * Roundkeep: pictures of a real thing, taken by walking round it, with where the
 * camera was for each. The engine gives the places.
 *
 * First the surface the thing stands on is found and a ring is put round its
 * foot; then a picture is taken by itself whenever the camera is far enough
 * from where any was taken and stands still. Every picture's place is held
 * (`session.hold`), so as the tracker puts its map right the place goes with
 * it; all are read at the end, and what the map knows of the room is where the
 * first splats go.
 *
 * Handed the page's Three.js and its session, which runs on the engine: the
 * browser's own AR gives neither the camera's picture nor the map.
 */

import { compiled } from './quar-compile.js?v=4f7750d627';
import { Follow, Still } from './quar-roundkeep-still.js?v=c50f93a2ff';
import { greyPicture, Levels, LEVEL_LONG, stoodAt } from './quar-roundkeep-level.js?v=c37aa05828';

/** The longer side of a picture kept: as large as the camera gives them, since the sharpening cuts windows from them at that size. */
export const PICTURE_LONG = 1920;
/** The longer side of the small one that points are coloured from. */
const SMALL = 160;
/** So many pictures make a splat worth making, and no more than so many are taken. */
export const LEAST = 30;
export const MOST = 96;
/** Where the walk was cut off (a call, another app), so many are worth making one of as well. */
export const ENOUGH = 12;
/** The sides of the ring, each lit once it was seen. */
export const SIDES = 36;
/** A picture whenever the camera is this far from where any was taken, as a share of how far off the thing is: seven degrees round it. */
const APART = 0.122;
/**
 * And only a frame that is not smeared: how many pixels the picture may have
 * slid in a thirtieth of a second (`Still`). A hand always trembles, but
 * between one way and the other it stands still for a frame or two, and that
 * is the one taken: at once below `QUIET`, else the stillest within `HELD_MS`
 * of the first that will do. (Eight still ones in a row were asked for at
 * first: on an iPhone four pictures in fifty seconds.) A little more is allowed
 * after `PATIENCE_MS`, and more again after as many.
 */
const QUIET = 0.7;
const SMEAR = [1.5, 2.5, 4];
const PATIENCE_MS = 1300;
const HELD_MS = 300;
/** A frame must have about as many edges as the sharpest of the last moments: out and back between two frames looks still as well. */
const AS_SHARP = 0.8;
const SHARP_MS = 700;
/** The tracker has lost its place where its up is this many degrees off the one the phone feels. */
const LEANS = 9;
/** The ring is put back where the thing went this far from it within a moment, as a share of the ring's half; so many frames running. */
const ASTRAY = 0.5;
const ASTRAY_FRAMES = 8;
/** The ring, across half of it, in metres: from six centimetres across to four metres. */
const HALF_LEAST = 0.03;
const HALF_MOST = 2;

const DEG = 180 / Math.PI;
const LIT = 0xc8a5ff;
const UNLIT = 0x5a4a75;
const HERE = 0xffffff;

/** The middle one of some numbers. */
const middleOf = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

export class Walk {
  /**
   * `prepared`: `{ THREE, renderer, scene, camera, session }`. What it tells the
   * page, all of it optional:
   * - `tell(words)`: what to do now.
   * - `hold(state)`: 'stop' (a picture is due), 'still' (nearly), 'took',
   *   'gone' (the thing is out of the picture), or null.
   * - `changed(state)`: how far it has come (`state` below).
   * - `turned(angle)`: which side the camera is on, in radians round the ring, with every frame.
   * - `sized(half, metres)`, `raised(up)`: the ring's size and height, by hand or found.
   * - `keep(file, set, first)`: one more picture is ready, and all that is known of them.
   * - `note(line)`: for the report.
   */
  constructor(prepared, page, { least = LEAST, most = MOST } = {}) {
    Object.assign(this, prepared);
    this.page = { tell() {}, hold() {}, changed() {}, turned() {}, sized() {}, raised() {}, keep() {}, note() {}, ...page };
    this.least = least;
    this.most = most;
    /** Where on the screen one points: its middle. */
    this.aim = [0.5, 0.5];
    this.pictures = [];
    this.ready = [];
    this.sides = new Array(SIDES).fill(false);
    this.still = new Still();
    this.follow = new Follow();
    this.levels = new Levels(({ place }) => this.letGo(place));
    this.little = document.createElement('canvas');
    this.big = document.createElement('canvas');
    this.small = document.createElement('canvas');
    this.waits = [];
    this.moves = [];
    this.resetFinding();
    this.build();
    const { session } = this;
    session.onFrame((frame) => this.onFrame(frame));
    session.onReset(() => this.beginAgain());
    session.onRescale((factor) => this.rescale(factor));
    session.onError((error) => {
      this.page.note(`Camera error: ${error?.message ?? error}`);
      this.stopped();
    });
    session.onEnd(() => this.stopped());
  }

  // ------------------------------------------------------------- what is drawn

  /** The ring round the thing's foot, a bead for every side, and the mark that is left where a picture was taken. */
  build() {
    const { THREE, scene } = this;
    const flat = { transparent: true, side: THREE.DoubleSide, depthWrite: false };
    this.ring = new THREE.Group();
    this.ring.visible = false;
    // The ring keeps its place, and is made larger with the world where
    // metres come in; its own size is that of the part inside.
    this.disc = new THREE.Group();
    this.ring.add(this.disc);
    this.rim = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...flat, color: 0xffffff, opacity: 0.3 }));
    this.fill = new THREE.Mesh(new THREE.CircleGeometry(0.94, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...flat, color: LIT, opacity: 0.12 }));
    this.disc.add(this.fill, this.rim);
    const bead = new THREE.CircleGeometry(0.055, 20).rotateX(-Math.PI / 2);
    this.beads = this.sides.map((_, i) => {
      const angle = ((i + 0.5) * 2 * Math.PI) / SIDES;
      const mesh = new THREE.Mesh(bead, new THREE.MeshBasicMaterial({ color: UNLIT, side: THREE.DoubleSide }));
      mesh.position.set(1.12 * Math.sin(angle), 0.002, 1.12 * Math.cos(angle));
      this.disc.add(mesh);
      return mesh;
    });
    scene.add(this.ring);
    // Where a picture was taken: a small viewfinder, looking where the camera looked.
    const [w, h, d] = [0.36, 0.5, 0.42];
    const corners = [[-w, -h, -d], [w, -h, -d], [w, h, -d], [-w, h, -d]];
    const lines = corners.flatMap((corner, i) => [0, 0, 0, ...corner, ...corner, ...corners[(i + 1) % 4]]);
    this.markLines = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    this.markPaint = new THREE.LineBasicMaterial({ color: LIT, transparent: true, opacity: 0.9 });
    this.sheetPaint = new THREE.MeshBasicMaterial({ ...flat, color: 0x9b6bff, opacity: 0.22 });
    this.sheets = new Map();
  }

  /** Every shader compiled before the camera is asked for. */
  async makeReady() {
    const { renderer, scene, camera, ring } = this;
    const mark = this.newMark(1);
    scene.add(mark);
    ring.visible = true;
    await compiled(renderer, () => renderer.compile(scene, camera));
    ring.visible = false;
    scene.remove(mark);
  }

  newMark(size) {
    const mark = new this.THREE.LineSegments(this.markLines, this.markPaint);
    mark.scale.setScalar(size);
    return mark;
  }

  /** The level surfaces found so far, as the session outlines them. */
  drawSurfaces() {
    const { THREE, session, scene, sheets } = this;
    const there = new Set();
    for (const { id, upright, outline, changed } of session.surfaces) {
      if (upright || outline.length < 9) continue;
      there.add(id);
      let sheet = sheets.get(id);
      if (sheet?.changed === changed) continue;
      if (!sheet) {
        sheet = { mesh: new THREE.Mesh(new THREE.BufferGeometry(), this.sheetPaint) };
        sheet.mesh.frustumCulled = false;
        sheets.set(id, sheet);
        scene.add(sheet.mesh);
      }
      const corners = [];
      for (let k = 3; k + 5 < outline.length; k += 3) corners.push(...outline.slice(0, 3), ...outline.slice(k, k + 6));
      sheet.mesh.geometry.dispose();
      sheet.mesh.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
      sheet.changed = changed;
    }
    for (const [id, { mesh }] of sheets) {
      if (there.has(id)) continue;
      scene.remove(mesh);
      mesh.geometry.dispose();
      sheets.delete(id);
    }
  }

  showSurfaces(shown) {
    for (const { mesh } of this.sheets.values()) mesh.visible = shown;
  }

  // ------------------------------------------------------------------ its state

  /** From the tap itself: what the phone feels as down is heard from here on. */
  begin() {
    addEventListener('devicemotion', this.feel);
    this.reporting = setInterval(() => this.report(), 4000);
  }

  feel = ({ accelerationIncludingGravity: pull }) => {
    if (pull?.x == null) return;
    const now = [pull.x, pull.y, pull.z];
    const was = this.felt?.pull ?? now;
    this.felt = { at: performance.now(), pull: now.map((v, i) => 0.9 * was[i] + 0.1 * v) };
  };

  /** How it goes, a line every four seconds, for the report. */
  report() {
    const { session, pictures, due } = this;
    const { fps, engineMs, mapPoints } = session.details ?? {};
    const doing = !this.chosen ? `looking for the surface${this.hit ? ` (${this.hit.kind})` : ''}`
      : `${pictures.length} pictures${due ? `, one due for ${((performance.now() - due.since) / 1000).toFixed(1)} s, sliding ${middleOf(due.seen)?.toFixed(1) ?? '?'} px` : ''}`;
    this.page.note(`  ${session.tracking}, ${doing}, leans ${this.leans.toFixed(1)}°, ${session.units}, ${mapPoints} points, ${fps?.toFixed(0)} frames a second, engine ${engineMs?.toFixed(0)} ms`);
  }

  resetFinding() {
    this.chosen = false;
    this.aimed = false;
    this.found = null;
    this.hit = null;
    this.by = null;
    this.began = null;
    this.steady = 0;
    this.sureAt = -Infinity;
    this.due = null;
    this.leans = 0;
    this.slip = null;
    this.astray = 0;
    this.lastEye = null;
  }

  get state() {
    return {
      chosen: this.chosen, aimed: this.aimed, found: this.found, taken: this.pictures.length, sides: this.sides,
      cut: this.broken ?? false, lost: this.lost ?? false, enough: this.enough || Boolean(this.broken),
    };
  }

  changed() {
    this.page.changed(this.state);
  }

  letGo(thing) {
    if (!thing) return;
    this.session.release(thing);
    this.scene.remove(thing);
  }

  /** The tracker began a new world: nothing taken so far has a place in it. */
  beginAgain() {
    if (this.done || this.cutOff()) return;
    const lost = this.pictures.length;
    for (const { mark } of this.pictures) this.letGo(mark);
    this.pictures = [];
    this.sides.fill(false);
    this.levels.clear();
    this.resetFinding();
    this.still.forget();
    this.follow.forget();
    this.ring.visible = false;
    this.page.hold(null);
    this.page.raised(0);
    this.showSurfaces(true);
    if (lost) this.page.tell('The place was lost, so it starts again. Point at the foot of the thing.');
    this.changed();
  }

  /** The session ended, and not by `finish`: a call, another app, an error. */
  stopped() {
    if (this.done || this.lost || this.cutOff()) return;
    this.lost = true;
    this.page.hold(null);
    this.page.tell('The camera stopped. Start the walk again.');
    this.changed();
  }

  /** So many pictures, or some fewer that see it from nearly all round. */
  get enough() {
    const taken = this.pictures.length;
    return taken >= this.least || (taken >= 0.7 * this.least && this.sides.filter(Boolean).length >= 0.75 * SIDES);
  }

  /** The camera or the place was lost for good: what was taken is kept as it was, and is enough or not. */
  cutOff() {
    if (this.done || this.broken) return Boolean(this.broken);
    if (!this.last || this.last.files.length < ENOUGH) return false;
    this.broken = true;
    this.due = null;
    this.page.hold(null);
    this.page.note(`The walk was cut off after ${this.last.files.length} pictures`);
    this.page.tell(`The walk was cut off, but your ${this.last.files.length} pictures are kept. Press Done to go on with them.`);
    this.changed();
    return true;
  }

  /** The world was put in metres: all that is kept in its units goes with it. */
  rescale(factor) {
    if (!this.chosen && this.sizedByHand) this.size(this.half * factor);
    if (this.by) {
      this.by.from *= factor;
      this.by.up *= factor;
    }
    this.eye?.multiplyScalar(factor);
    this.lastEye?.multiplyScalar(factor);
    this.follow.rescale(factor);
    this.levels.rescale(factor);
    this.resized = true;
  }

  // ------------------------------------------------------------- frame by frame

  onFrame({ tracked }) {
    if (!tracked || this.done || this.broken) return;
    const { session, ring, camera } = this;
    if (this.resized) {
      this.resized = false;
      this.page.sized(this.half, session.units === 'metres');
    }
    if (!this.chosen) {
      this.find();
      return;
    }
    // Not shown to a camera that comes back through it, where it filled the screen.
    const near = 0.4 * ring.position.distanceTo(camera.position);
    for (const { mark } of this.pictures) mark.visible = mark.position.distanceTo(camera.position) > near;
    this.showSide(camera.position);
    if (this.pictures.length >= this.most || session.tracking !== 'tracking') return;
    const copy = this.copy();
    const frame = session.cameraFrame();
    if (!frame || this.slipped(performance.now())) return;
    this.followThing(copy, frame);
    this.watchFor(copy, frame);
  }

  /** Takes a picture where one is due and the camera stands still. */
  watchFor(copy, frame) {
    const { THREE, ring, page } = this;
    const from = new THREE.Vector3(...frame.position);
    const far = from.distanceTo(ring.position);
    const now = performance.now();
    // Where the middle of the thing is in the picture.
    const middle = ring.position.clone();
    middle.y += this.half;
    middle.sub(from).applyQuaternion(new THREE.Quaternion(...frame.rotation).invert());
    const u = frame.cx - (frame.fx * middle.x) / middle.z;
    const v = frame.cy + (frame.fy * middle.y) / middle.z;
    if (middle.z > -0.02 || u < 0 || v < 0 || u > frame.width || v > frame.height) {
      this.due = null;
      this.still.forget();
      page.hold('gone');
      return;
    }
    if (this.pictures.some(({ mark }) => mark.position.distanceTo(from) / far < APART)) {
      this.due = null;
      page.hold(null);
      return;
    }
    const { slid, edges } = this.still.look(copy ?? frame.image, frame.width, frame.height, u, v, frame.time);
    this.due ??= { since: now, best: null, seen: [], sharp: [] };
    const { due } = this;
    if (slid === null) return;
    if (Number.isFinite(slid)) due.seen.push(slid);
    // As sharp as the sharpest of the last moments, not of all the time it is
    // waited for: on the way to another view it kept the edges of the one
    // before, and took nothing for 25 seconds.
    due.sharp = [...due.sharp, { edges, at: now }].filter((one) => now - one.at < SHARP_MS);
    const sharpest = Math.max(...due.sharp.map((one) => one.edges));
    if (due.best && due.best.edges < AS_SHARP * sharpest) due.best = null;
    const allowed = SMEAR[Math.min(SMEAR.length - 1, Math.floor((now - due.since) / PATIENCE_MS))];
    if (slid <= allowed && edges >= AS_SHARP * sharpest && (!due.best || slid < 0.75 * due.best.smear)) {
      due.best = { ...this.grab(frame), smear: slid, edges, at: due.best?.at ?? now };
    }
    if (!due.best) {
      page.hold('stop');
      return;
    }
    page.hold('still');
    if (due.best.smear > QUIET && now - due.best.at < HELD_MS) return;
    this.waits.push({ ms: now - due.since, usual: middleOf(due.seen) });
    this.due = null;
    this.take(due.best);
    page.hold('took');
    this.lookRound();
  }

  /** The tracker's own small copy of the camera's picture: read once already, so that looking at it costs nothing. */
  copy() {
    const grabber = this.session.backendInUse?.grabber;
    if (!grabber?.grab) return null;
    if (this.watched !== grabber) {
      this.watched = grabber;
      this.copied = null;
      const grab = grabber.grab.bind(grabber);
      grabber.grab = () => (this.copied = grab());
    }
    return this.copied;
  }

  // ----------------------------------------------- the tracker slipped or jumped

  /**
   * By how many degrees the tracker's up is off the one the phone feels. A
   * tracker that lost its place and took another for it leans: on an iPhone
   * the ring stood on its edge, and every picture taken from then on had a
   * wrong place. (Which way the phone counts does not matter.)
   */
  leanNow(now) {
    const { felt, THREE, camera } = this;
    if (!felt || now - felt.at > 500) return 0;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion.clone().invert());
    const long = Math.hypot(...felt.pull) || 1;
    return Math.acos(Math.min(1, Math.abs(up.x * felt.pull[0] + up.y * felt.pull[1] + up.z * felt.pull[2]) / long)) * DEG;
  }

  /** Whether the tracker leans by more than `LEANS` for a good half second. Says so, and when it stands again. */
  slipped(now) {
    const { page, pictures } = this;
    this.leans = 0.9 * this.leans + 0.1 * this.leanNow(now);
    const slipped = this.leans > (this.slip ? 0.6 : 1) * LEANS;
    if (slipped !== Boolean(this.slip)) {
      this.slip = slipped ? { since: now } : null;
      page.note(slipped ? `The tracker slipped: it leans by ${this.leans.toFixed(0)}°, after ${pictures.length} pictures` : 'The tracker stands upright again');
      this.due = null;
      page.hold(null);
      if (!slipped) {
        this.lost = false;
        this.lookRound();
      }
    }
    if (!slipped) return false;
    if (this.enough) page.tell(`The place slipped, but ${pictures.length} pictures are enough. Press Done.`);
    else if (now - this.slip.since < 6000) page.tell('The place slipped. Go back to where the last picture was taken, and hold still.');
    else if (!this.lost) {
      this.lost = true;
      page.tell('The place is lost. Start the walk again.');
      this.changed();
    }
    return true;
  }

  /** The ring stays with the thing, not with the tracker, where the tracker jumps (`Follow`); all that was taken before goes with it. */
  followThing(copy, frame) {
    if (!copy || !this.ring.visible) return;
    const { THREE, ring, follow, page, half } = this;
    const k = copy.width / frame.width;
    const eye = new THREE.Vector3(...frame.position);
    const turn = new THREE.Quaternion(...frame.rotation);
    const back = turn.clone().invert();
    const seenFrom = (from) => (point) => {
      const p = point.clone().sub(from).applyQuaternion(back);
      return p.z > -0.02 ? null : [k * (frame.cx - (frame.fx * p.x) / p.z), k * (frame.cy + (frame.fy * p.y) / p.z)];
    };
    // Its foot: all that is seen there, the thing's lowest part and what it
    // stands on, is as far off as the ring. Higher up the room behind shows,
    // and slides another way.
    const middle = ring.position.clone();
    middle.y += 0.1 * half;
    const near = eye.clone().sub(middle).setY(0).setLength(0.25 * half).add(middle);
    const far = eye.distanceTo(middle);
    const off = follow.look(copy, frame.time, { to: seenFrom(eye), turned: seenFrom(this.lastEye ?? eye), middle, near });
    this.lastEye = eye;
    if (!off) {
      this.astray = 0;
      return;
    }
    const by = (Math.hypot(...off) / (k * frame.fx)) * far;
    this.astray = by > ASTRAY * half ? this.astray + 1 : 0;
    if (this.astray < ASTRAY_FRAMES) return;
    this.astray = 0;
    // Has the thing gone, or only the piece of the picture that is followed?
    // Where that cannot be told, only for a jump as long as the ring's half.
    const which = follow.against(copy);
    if (which === 'ring' || (!which && by < half)) {
      if (which) follow.forget();
      return;
    }
    // Where the thing's foot is seen, at the height it stands at; or as far
    // off as it was, for an eye nearly as low as the thing.
    const [x, y] = follow.at;
    const way = new THREE.Vector3((x / k - frame.cx) / frame.fx, -(y / k - frame.cy) / frame.fy, -1).normalize().applyQuaternion(turn);
    const long = way.y < -0.2 ? (middle.y - eye.y) / way.y : far;
    const move = way.multiplyScalar(long).add(eye).sub(middle).setY(0);
    follow.forget();
    if (!(move.length() < 2 * far)) return;
    this.shift(move);
    this.moves.push({ after: this.pictures.length, by: move.toArray() });
    page.note(`The tracker jumped after ${this.pictures.length} pictures: the ring was put back by ${(100 * move.length()).toFixed(0)} cm`);
  }

  /** The ring, and the places of all the pictures taken so far, moved by so much. */
  shift(move) {
    for (const thing of [this.ring, ...this.pictures.map(({ mark }) => mark)]) {
      this.session.release(thing);
      thing.position.add(move);
      this.session.hold(thing);
    }
    this.due = null;
  }

  // --------------------------------------------------- the surface and the ring

  /**
   * First the surface the thing stands on: what is found is drawn, and the
   * ring is lit once it lies on one. A smooth table top may never be found:
   * after ten seconds the points near it will do, and after fifteen what the
   * camera looks at.
   */
  find() {
    const { session, ring, rim } = this;
    const now = performance.now();
    const hit = this.standing(session.hitTest(...this.aim));
    const flat = hit !== null && !hit.upright;
    this.began ??= now;
    const known = flat && hit.kind !== 'points' && hit.kind !== 'beyond';
    this.steady = known && (hit.kind === 'surface' || hit.kind === 'hand' || now - this.began > 5000) ? this.steady + 1 : 0;
    this.hit = flat ? hit : null;
    ring.visible = flat;
    if (flat) {
      ring.position.fromArray(hit.position);
      ring.scale.setScalar(1);
      if (!this.sizedByHand) this.size(0.22 * hit.distance, false);
    }
    if (this.steady > 8) this.sureAt = now;
    // A small one comes and goes as it is looked at: for a second and a half it still counts.
    const sure = flat && now - this.sureAt < 1500;
    rim.material.color.set(sure ? 0xb98cff : 0xffffff);
    rim.material.opacity = sure ? 0.95 : 0.35;
    this.drawSurfaces();
    const aimed = sure || now - this.began > (flat ? 10_000 : 15_000);
    const found = sure ? 'sure' : !aimed ? 'looking' : flat ? 'unsure' : 'none';
    if (found === this.found) return;
    this.found = found;
    this.aimed = aimed;
    this.changed();
  }

  /**
   * On what the thing stands that one points at. First by the height at which
   * the pictures agree (`Levels`): a stool with a pale cloth is found so, where
   * the tracker knows only the rug under it. Then by the points that stand
   * before that rug. By hand it is as high as the person says.
   */
  standing(hit) {
    const { THREE, camera, levels } = this;
    const eye = camera.position;
    const way = new THREE.Vector3(this.aim[0] * 2 - 1, 1 - this.aim[1] * 2, 0.5).unproject(camera).sub(eye).normalize();
    if (way.y > -0.2) {
      levels.forgetHeight();
      return hit;
    }
    const at = (y, kind) => {
      const distance = (y - eye.y) / way.y;
      return distance > 0 ? { kind, surface: null, upright: false, distance, position: eye.clone().addScaledVector(way, distance).toArray() } : null;
    };
    if (!levels.busy(4)) this.lookForLevel(hit, eye, way);
    if (this.by) return at(this.by.from + this.by.up, 'hand') ?? hit;
    const { height } = levels;
    // A surface that is known counts for more, unless what is seen stands well above it.
    if (height !== null && (!hit || hit.upright || hit.kind !== 'surface' || height > hit.position[1] + 0.12 * hit.distance)) {
      if (!hit || hit.upright || Math.abs(height - hit.position[1]) > 0.03 * hit.distance) return at(height, 'level') ?? hit;
      const before = this.before(hit);
      return before.kind === 'before' ? before : { ...hit, kind: 'level' };
    }
    return this.before(hit);
  }

  /** One more picture for `Levels`, and another look at the heights, where it is time for either. */
  lookForLevel(hit, eye, way) {
    const { THREE, session, camera, levels, scene } = this;
    const { floor } = session;
    const frame = (session.turnRate ?? 0) > 24 ? null : session.cameraFrame();
    if (!frame) return;
    const far = hit?.distance ?? (floor ? (floor.centre[1] - eye.y) / way.y : 1);
    const wanted = levels.wants(frame.position, far, frame.time);
    const time = performance.now() - (this.lookedAt ?? -Infinity) > 300;
    if (!wanted && !time) return;
    const picture = this.greys(frame);
    if (wanted) {
      // Held, as all that is placed: the tracker puts its room right a second
      // or two after it began, and the pictures' places go with it.
      const place = new THREE.Object3D();
      place.position.fromArray(frame.position);
      place.quaternion.fromArray(frame.rotation);
      scene.add(place);
      session.hold(place);
      picture.place = place;
      levels.keep(picture, far);
    }
    if (!time) return;
    for (const kept of levels.pictures) {
      if (kept !== picture) stoodAt(kept, kept.place.position.toArray(), kept.place.quaternion.toArray());
    }
    const down = eye.y - (floor ? floor.centre[1] : eye.y - 1.7);
    const ahead = way.clone().applyQuaternion(camera.quaternion.clone().invert());
    const { c, f } = picture;
    levels.begin(picture, c[0] - (f[0] * ahead.x) / ahead.z, c[1] + (f[1] * ahead.y) / ahead.z, {
      from: eye.y - 1.05 * down, to: eye.y - 0.15 * down, reach: 0.13 * f[0], far,
    });
    this.lookedAt = performance.now();
  }

  /** A camera frame, small and grey, with where it was taken. */
  greys({ image, width, height, fx, fy, cx, cy, position, rotation, time }) {
    const { little } = this;
    const k = LEVEL_LONG / Math.max(width, height);
    const [w, h] = [Math.round(width * k), Math.round(height * k)];
    if (little.width !== w || little.height !== h) Object.assign(little, { width: w, height: h });
    const context = little.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, w, h);
    return greyPicture(context.getImageData(0, 0, w, h).data, w, h, { f: [fx * k, fy * k], c: [cx * k, cy * k], position, rotation, time });
  }

  /** The points the tracker's map is sure of, in the session's world. */
  mapPoints() {
    const { tracker } = this.session.details ?? {};
    if (!tracker) return [];
    const flat = tracker.get_settled_map_points();
    const { levelling } = this.session.backendInUse;
    const points = [];
    for (let i = 0; i < flat.length; i += 3) points.push(new this.THREE.Vector3(...levelling.fromEngine([flat[i], flat[i + 1], flat[i + 2]])));
    return points;
  }

  /**
   * What stands before the surface that is met. A table with a plain cloth is
   * never found as a surface, and the ring went through it onto the rug:
   * points the map is sure of, well before that surface and close to where one
   * points, are the thing itself, and the ring goes to them.
   */
  before(hit) {
    if (!hit || hit.upright) return hit;
    const now = performance.now();
    if (!this.known || now - this.knownAt > 300) {
      this.knownAt = now;
      this.known = this.mapPoints();
    }
    const { THREE } = this;
    const eye = this.camera.position;
    const way = new THREE.Vector3(...hit.position).sub(eye);
    const far = way.length();
    way.divideScalar(far);
    const to = new THREE.Vector3();
    const depths = [];
    for (const point of this.known) {
      to.copy(point).sub(eye);
      const along = to.dot(way);
      // Above the surface, that is: its own points lie nearer and further too, where it is seen aslant.
      if (along > 0.1 * far && along < far && point.y > hit.position[1] + 0.05 * far && to.addScaledVector(way, -along).length() < 0.1 * along) depths.push(along);
    }
    if (depths.length < 4) return hit;
    const distance = middleOf(depths);
    if (distance > 0.92 * far) return hit;
    return { ...hit, kind: 'before', surface: null, distance, position: eye.clone().addScaledVector(way, distance).toArray() };
  }

  /** How large the ring is, across half of it, in the session's units. */
  get half() {
    return this.disc.scale.x * this.ring.scale.x;
  }

  /** The ring's size. By the person's own hand it stays that large, however far off one points. */
  size(half, byHand = true) {
    const now = Math.min(HALF_MOST, Math.max(HALF_LEAST, half));
    this.sizedByHand ||= byHand;
    this.disc.scale.setScalar(now / this.ring.scale.x);
    this.page.sized(now, this.session.units === 'metres');
  }

  /** The ring so much higher or lower than it was found, by the person's own hand; null, and it is found again. */
  raise(up) {
    const { ring, eye, page } = this;
    if (up === null || (!this.by && !ring.visible)) {
      this.by = null;
      page.raised(0);
      return;
    }
    this.by ??= { from: ring.position.y };
    this.by.up = up;
    page.raised(up);
    if (!this.chosen) return;
    // Along the line one looked along as it was put there: it stays where one pointed.
    const k = (this.by.from + up - eye.y) / (ring.position.y - eye.y);
    if (!(k > 0.05)) return;
    ring.position.sub(eye).multiplyScalar(k).add(eye);
    this.session.hold(ring);
  }

  /** The thing stands where the middle of the screen points. */
  choose() {
    if (!this.aimed || this.chosen) return;
    const { ring, camera, session } = this;
    this.chosen = true;
    this.stoodOn = this.hit?.kind ?? 'none';
    this.eye = camera.position.clone();
    if (!this.hit) {
      ring.position.set(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
      ring.scale.setScalar(1);
      if (!this.sizedByHand) this.size(0.22, false);
      ring.visible = false;
    }
    session.hold(ring);
    this.follow.forget();
    this.showSurfaces(false);
    this.page.note(`The ring: ${(200 * this.half).toFixed(0)} cm across, on ${this.stoodOn}`);
    if (this.pictures.length) this.lookRound();
    this.changed();
  }

  /** The ring once more, where it lies wrong: the pictures taken stay. */
  ringAgain() {
    this.session.release(this.ring);
    this.resetFinding();
    this.levels.clear();
    this.page.raised(0);
    this.page.hold(null);
    this.showSurfaces(true);
    this.changed();
  }

  // ------------------------------------------------------------- the pictures

  /** Which side of the ring a place is on, in radians. */
  angleOf({ x, z }) {
    return Math.atan2(x - this.ring.position.x, z - this.ring.position.z);
  }

  sideOf(angle) {
    return Math.floor((((angle / (2 * Math.PI)) + 1) % 1) * SIDES);
  }

  /** The bead before the camera is white: this is where one stands. */
  showSide(eye) {
    const angle = this.angleOf(eye);
    const here = this.sideOf(angle);
    this.page.turned(angle);
    if (here === this.here) return;
    this.here = here;
    this.paintBeads();
  }

  paintBeads() {
    this.beads.forEach((bead, i) => {
      bead.material.color.set(i === this.here ? HERE : this.sides[i] ? LIT : UNLIT);
      bead.scale.setScalar(i === this.here ? 1.35 : 1);
    });
  }

  /** The sides seen so far, and what is best done next. */
  lookRound() {
    const { pictures, sides, page } = this;
    if (this.stoodOn === 'none') this.aimByPictures();
    sides.fill(false);
    for (const { mark } of pictures) sides[this.sideOf(this.angleOf(mark.position))] = true;
    this.paintBeads();
    const taken = pictures.length;
    const seen = sides.filter(Boolean).length;
    if (taken >= this.most) page.tell('That is all it needs. Press Done.');
    else if (!this.enough) page.tell(`${taken} of ${this.least} pictures. A small step on, then stop again.`);
    else if (seen < SIDES * 0.75) page.tell(`${taken} pictures, but not from every side yet: go on round it until all the dots are lit.`);
    else page.tell(`${taken} pictures, from all round. Press Done, or go round once more from higher up for a better one.`);
    this.changed();
  }

  /**
   * Only where nothing was known to put the ring on: it goes to what the
   * camera keeps looking at, the point nearest to every picture's middle
   * line, once the pictures look from sides far enough apart.
   */
  aimByPictures() {
    const { THREE, pictures, ring, session } = this;
    const ways = pictures.map(({ mark }) => new THREE.Vector3(0, 0, -1).applyQuaternion(mark.quaternion));
    if (ways.length < 4 || Math.min(...ways.map((way) => way.dot(ways[0]))) > Math.cos(20 / DEG)) return;
    const A = new Array(9).fill(0);
    const b = new THREE.Vector3();
    ways.forEach((way, i) => {
      const v = way.toArray();
      const p = pictures[i].mark.position.toArray();
      const across = [0, 1, 2].map((r) => [0, 1, 2].map((c) => (r === c ? 1 : 0) - v[r] * v[c]));
      for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) A[r * 3 + c] += across[r][c];
      b.add(new THREE.Vector3(...across.map((row) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2])));
    });
    const at = b.applyMatrix3(new THREE.Matrix3().set(...A).invert());
    const far = at.distanceTo(pictures.at(-1).mark.position);
    ring.position.set(at.x, this.levelUnder(at, far), at.z);
    ring.visible = true;
    session.hold(ring);
  }

  /** How high a thing stands that is looked at from so far: on a level surface close under it, or a little below what is looked at. */
  levelUnder(at, far) {
    const under = this.session.surfaces
      .filter(({ upright, centre: [x, y, z], area }) => !upright && at.y - y > 0.03 * far && at.y - y < 0.25 * far && Math.hypot(at.x - x, at.z - z) < 1.2 * Math.sqrt(area))
      .map(({ centre }) => centre[1]);
    return under.length ? Math.max(...under) : at.y - 0.12 * far;
  }

  /** The camera's picture as it is now, and where from. */
  grab(frame) {
    const { big, small } = this;
    const k = Math.min(1, PICTURE_LONG / Math.max(frame.width, frame.height));
    const [w, h] = [Math.round(frame.width * k), Math.round(frame.height * k)];
    if (big.width !== w || big.height !== h) {
      const s = SMALL / Math.max(w, h);
      Object.assign(big, { width: w, height: h });
      Object.assign(small, { width: Math.round(w * s), height: Math.round(h * s) });
    }
    big.getContext('2d').drawImage(frame.image, 0, 0, w, h);
    return { frame: { ...frame, image: null }, w, h };
  }

  /** And kept: it is in `big` still. */
  take({ frame, w, h, smear }) {
    const { big, small, scene, session, ring } = this;
    const context = small.getContext('2d', { willReadFrequently: true });
    context.drawImage(big, 0, 0, small.width, small.height);
    const mark = this.newMark(1);
    mark.position.fromArray(frame.position);
    mark.quaternion.fromArray(frame.rotation);
    mark.scale.setScalar(0.09 * mark.position.distanceTo(ring.position));
    scene.add(mark);
    session.hold(mark);
    const picture = {
      name: `${String(this.pictures.length).padStart(4, '0')}.jpg`,
      mark, w, h, smear, file: null,
      f: [(frame.fx * w) / frame.width, (frame.fy * h) / frame.height],
      c: [(frame.cx * w) / frame.width, (frame.cy * h) / frame.height],
      colours: context.getImageData(0, 0, small.width, small.height),
    };
    this.pictures.push(picture);
    this.ready.push(new Promise((done) => {
      big.toBlob((blob) => {
        if (blob) picture.file = new File([blob], picture.name, { type: 'image/jpeg' });
        done();
        this.keep(picture);
      }, 'image/jpeg', 0.92);
    }));
  }

  /** One more is ready: it is put by at once, with the places of all as they are now, so that a walk that is cut off is not lost. */
  keep(picture) {
    if (this.done || this.broken || !picture.file || !this.pictures.includes(picture)) return;
    const first = !this.last;
    this.last = this.gathered();
    this.page.keep(picture.file, this.last.set, first);
  }

  /** The points of the map within `reach`, from `centre`, each with its colour in the picture that sees it nearest its middle. */
  colouredPoints(centre, reach) {
    const { THREE } = this;
    const whole = new THREE.Vector3(1, 1, 1);
    const eyes = this.pictures.map(({ mark, f, c, w, h, colours }) => ({
      to: new THREE.Matrix4().compose(mark.position, mark.quaternion, whole).invert(), f, c, w, h, colours,
    }));
    const points = [];
    const p = new THREE.Vector3();
    for (const at of this.mapPoints()) {
      if (at.distanceTo(centre) > reach) continue;
      let colour = null;
      let least = Infinity;
      for (const { to, f, c, w, h, colours: { data, width, height } } of eyes) {
        p.copy(at).applyMatrix4(to);
        if (p.z > -0.05) continue;
        const x = c[0] - (f[0] * p.x) / p.z;
        const y = c[1] + (f[1] * p.y) / p.z;
        const off = Math.hypot(x - c[0], y - c[1]);
        if (x < 0 || y < 0 || x >= w || y >= h || off >= least) continue;
        least = off;
        const k = (Math.floor((y * height) / h) * width + Math.floor((x * width) / w)) * 4;
        colour = [data[k], data[k + 1], data[k + 2]];
      }
      if (colour) points.push([at.x - centre.x, at.y - centre.y, at.z - centre.z, ...colour]);
    }
    return points;
  }

  /** The pictures that are ready, and all that is known about them, as the trainer wants it: the thing's foot at the origin. */
  gathered() {
    const { THREE, session, ring } = this;
    const pictures = this.pictures.filter(({ file }) => file);
    const centre = ring.position.clone();
    const [{ w, h, f, c }] = pictures;
    const whole = new THREE.Vector3(1, 1, 1);
    const frames = pictures.map(({ name, mark, smear }) => {
      const m = new THREE.Matrix4().compose(mark.position.clone().sub(centre), mark.quaternion, whole).elements;
      return { file_path: name, smear: Number(smear.toFixed(2)), transform_matrix: [0, 1, 2, 3].map((r) => [m[r], m[r + 4], m[r + 8], m[r + 12]]) };
    });
    const far = middleOf(pictures.map(({ mark }) => mark.position.distanceTo(centre)));
    const byHand = Boolean(this.sizedByHand);
    return {
      files: pictures.map(({ file }) => file),
      set: {
        cameras: { w, h, fl_x: f[0], fl_y: f[1], cx: c[0], cy: c[1], frames },
        points: this.colouredPoints(centre, far * 4),
        own: true,
        metres: session.units === 'metres',
        sides: [...this.sides],
        look: [0, 0.18 * far, 0],
        far: far * 1.1,
        crop: {
          at: [0, 0],
          round: byHand ? this.half : 0.35 * far,
          from: this.stoodOn === 'surface' ? 0.008 * far : -0.05 * far,
          to: byHand ? Math.min(0.8 * far, 4 * this.half) : 0.8 * far,
        },
      },
    };
  }

  /** What was taken; then the camera and the graphics are given back: the training wants all of them. */
  async finish() {
    if (this.done) return null;
    this.done = true;
    await Promise.all(this.ready);
    const got = this.broken ? this.last : this.gathered();
    this.session.end();
    this.giveBack();
    return got;
  }

  /** The graphics are given back, whether a walk was begun or not. */
  giveBack() {
    this.done = true;
    clearInterval(this.reporting);
    removeEventListener('devicemotion', this.feel);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
