/**
 * Putting a thing down: where the middle of the view lands on level ground,
 * the outline that shows it, how the thing is turned and how large it is
 * drawn. Nearly every demo does this, and each had a copy of its own until
 * 2026-12-23. The page hands its Three.js in.
 */

import { landingOn, setText, waitsForSizes } from './quar-demo.js?v=c5060c1b9c';
import { isTap, isThePages } from './quar-sdk.js?v=42bb890cbe';

/** On the engine, where no level ground has been found yet: a floor this far below where the phone started, in the session's units. */
const ASSUMED_FLOOR = 1.2;

/** A thing's turn with its front (+z) along `front` and its top along `up`, both of length one and square to each other. */
export function turnedTo(THREE, up, front) {
  const right = new THREE.Vector3().crossVectors(up, front);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, front));
}

/** The way along the ground from `at` to the phone; seen from nearly straight above, towards the bottom of the screen. */
export function towardsThePhone(THREE, camera, at, up) {
  camera.updateMatrixWorld();
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const towards = eye.clone().sub(at).projectOnPlane(up);
  if (towards.length() < 0.2 * eye.distanceTo(at)) {
    const bottom = new THREE.Vector3(0, -1, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())).projectOnPlane(up);
    if (bottom.lengthSq() > 1e-6) towards.copy(bottom);
  }
  if (towards.lengthSq() < 1e-8) towards.set(0, 0, 1).projectOnPlane(up);
  return towards.normalize();
}

/**
 * How large a thing is drawn: at its real size (1) where the session's units
 * are metres or sized by the phone's height; before that, so that it looks as
 * it should from `view` metres away, wherever it is, within bounds.
 */
export function sizeByEye(session, distance, view, { least = 0.3, most = 3 } = {}) {
  return session.scaleFrom !== 'scene' ? 1 : Math.min(most, Math.max(least, distance / view));
}

/**
 * The place aimed at, on level ground: found by the session, or, on the
 * engine before it has found any, on a floor taken to be there (`assumed`).
 * `ring` is the outline laid where the thing would go, `solid` and `dashed`
 * its two forms, dashed on a floor taken to be there.
 *
 * `look()`, in every frame while nothing is placed, does it all; a page that
 * moves the place first (onto the middle of a table) calls `find()`, changes
 * `hit`, and then `lay()`. `hit` is `{ position, distance, surface }`, with
 * `turn` and `size` where the page has given them, or null.
 *
 * - `sizeFor(distance)`: how large the outline is drawn (1).
 * - `below`: how far below the start the floor is taken to be; null for a
 *   thing that waits until real ground is found.
 * - `reach`: how far off a floor taken to be there still counts, in units.
 * - `accepts(landing)`: whether level ground will do (a cat goes on the floor
 *   alone).
 * - `flat`: the outline is a round one, and is not turned to the phone.
 * - `tell(words, landing, assumed)`: says what is aimed at ("More", `#aim`).
 */
export class GroundAim {
  constructor(THREE, {
    session, camera, ring = null, solid = null, dashed = null, sizeFor = () => 1, below = ASSUMED_FLOOR, reach = 8,
    accepts = () => true, flat = false, tell = (words) => setText('aim', words),
  }) {
    Object.assign(this, { THREE, session, camera, ring, solid, dashed, sizeFor, below, reach, accepts, flat, tell });
    this.up = new THREE.Vector3(0, 1, 0);
    this.hit = null;
    this.assumed = false;
    this.floor = new THREE.Plane(this.up.clone(), below ?? 0);
    this.sight = new THREE.Raycaster();
    this.middle = new THREE.Vector2(0, 0);
  }

  look() {
    this.find();
    this.lay();
    return this;
  }

  find() {
    const { THREE, session, camera, up, floor, sight } = this;
    up.fromArray(session.up);
    const landing = session.hitTest();
    this.hit = null;
    this.assumed = false;
    if (landing && !landing.upright && this.accepts(landing)) {
      this.hit = { position: new THREE.Vector3().fromArray(landing.position), distance: landing.distance, surface: landing.surface ?? null };
    } else if (this.below !== null && session.backend === 'engine') {
      camera.updateMatrixWorld();
      sight.setFromCamera(this.middle, camera);
      floor.normal.copy(up);
      floor.constant = this.below;
      const at = sight.ray.intersectPlane(floor, new THREE.Vector3());
      const distance = at ? at.distanceTo(sight.ray.origin) : Infinity;
      if (distance < this.reach && !waitsForSizes(session)) {
        this.hit = { position: at, distance, surface: null };
        this.assumed = true;
      }
    }
    this.tell(this.assumed ? 'A floor taken to be there' : landing ? landingOn(session, landing).words : 'Nothing level yet', landing, this.assumed);
    return this;
  }

  /** The outline where the thing would go, a little above the ground, or none. */
  lay() {
    const { THREE, hit, ring, up, assumed } = this;
    if (hit) {
      const size = hit.size ?? this.sizeFor(hit.distance);
      ring.position.copy(hit.position).addScaledVector(up, 0.002 * size);
      if (this.flat) ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      else ring.quaternion.copy(hit.turn ?? this.facing(hit.position));
      ring.scale.setScalar(size);
    }
    if (this.solid) this.solid.visible = !assumed;
    if (this.dashed) this.dashed.visible = assumed;
    ring.visible = Boolean(hit);
  }

  /** The turn of a thing at `at` that faces the phone. */
  facing(at) {
    return turnedTo(this.THREE, this.up, towardsThePhone(this.THREE, this.camera, at, this.up));
  }

  /** Nothing aimed at any more: the session has ended, or the world begins again. */
  forget() {
    this.hit = null;
    if (this.ring) this.ring.visible = false;
  }
}

/**
 * On a table whose edge the browser knows: the thing squared up with it,
 * moved in from its edge and made as large as fits, up to `share` of its full
 * size. (The engine's outlines end where it stopped seeing points, not at the
 * edge.) `aim` is the page's GroundAim, once it has found where it points;
 * `half` half the thing's footprint, { x, z } in metres. Gives `{ position,
 * turn, size }`, or null where there is no such table, or none where it would
 * be at least `least` of its size.
 */
export function onTheTable(aim, { half, share, least }) {
  const { THREE, session, up, hit } = aim;
  if (session.backend === 'engine' || !hit?.surface) return null;
  const surface = session.surfaces.find((one) => one.id === hit.surface);
  if (!surface || surface.upright || surface.floor || (surface.label && surface.label === 'floor')) return null;
  const edge = [];
  for (let i = 0; i + 2 < surface.outline.length; i += 3) edge.push([surface.outline[i], surface.outline[i + 2]]);
  if (edge.length < 3) return null;
  const inside = (x, z) => {
    let is = false;
    for (let i = 0, j = edge.length - 1; i < edge.length; j = i, i += 1) {
      const [ax, az] = edge[i];
      const [bx, bz] = edge[j];
      if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) is = !is;
    }
    return is;
  };
  const at = hit.position;
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(aim.facing(at));
  let way = Math.atan2(front.x, front.z);
  // Along its longest edge, by the quarter turn nearest to facing the phone.
  let long = 0;
  let along = 0;
  let around = 0;
  edge.forEach(([ax, az], i) => {
    const [bx, bz] = edge[(i + 1) % edge.length];
    const l = Math.hypot(bx - ax, bz - az);
    around += l;
    if (l > long) { long = l; along = Math.atan2(bx - ax, bz - az); }
  });
  if (long > around * 0.2) way = along + Math.round((way - along) / (Math.PI / 2)) * (Math.PI / 2);
  const [s, c] = [Math.sin(way), Math.cos(way)];
  const fits = (x, z, size) => [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].every(([u, v]) => {
    const [a, b] = [u * half.x * size, v * half.z * size];
    return inside(x + a * c + b * s, z - a * s + b * c);
  });
  const largest = (x, z) => {
    if (fits(x, z, share)) return share;
    let [low, high] = [0, share];
    for (let k = 0; k < 9; k += 1) { const middle = (low + high) / 2; if (fits(x, z, middle)) low = middle; else high = middle; }
    return low;
  };
  const spots = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => { const x = at.x + (surface.centre[0] - at.x) * t; const z = at.z + (surface.centre[2] - at.z) * t; return { x, z, size: largest(x, z) }; });
  const best = Math.max(...spots.map((spot) => spot.size));
  if (best < least) return null;
  const spot = spots.find((one) => one.size >= best * 0.96);
  return { position: new THREE.Vector3(spot.x, at.y, spot.z), turn: turnedTo(THREE, up, new THREE.Vector3(s, 0, c)), size: spot.size };
}

/**
 * Taps on the view, told from drags and from the page's own controls. While
 * nothing is down (`placed()`), a tap calls `place()`, where the page is shown
 * over the camera by itself (the browser's AR reports taps as a select);
 * after that `tap([origin, direction])`, along the line of sight under it.
 * `leave(event)`: a press that is not for this, such as one on more controls.
 */
export function wireTaps(session, { placed, place, tap, leave = () => false }) {
  const { stage } = session;
  let press = null;
  stage.addEventListener('pointerdown', (event) => {
    if (isThePages(event.target) || !event.isPrimary || leave(event)) return;
    press = { id: event.pointerId, at: performance.now(), x: event.clientX, y: event.clientY };
  }, true);
  stage.addEventListener('pointerup', (event) => {
    if (!press || event.pointerId !== press.id) return;
    const done = press;
    press = null;
    if (!session.running || !isTap(Math.hypot(event.clientX - done.x, event.clientY - done.y), performance.now() - done.at)) return;
    if (!placed()) {
      if (session.backend === 'engine' || session.backend === 'preview') place();
      return;
    }
    const rect = stage.getBoundingClientRect();
    tap(session.lineOfSight((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height));
  }, true);
  stage.addEventListener('pointercancel', () => { press = null; }, true);
}
