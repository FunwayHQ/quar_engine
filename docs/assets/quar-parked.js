/**
 * Something as large as a car put down in the room at its real size, on the
 * pages that have one (the car, TestoRace's garage): an outline aimed at
 * level ground, near end first, so that it stands in front of the person and
 * never round them; held there; its doors opened by a tap, or by a headset's
 * trigger; and kept for the next visit where a headset keeps things.
 */
import { landingOn } from './quar-demo.js?v=151edbbf50';
import { isTap, isThePages } from './quar-sdk.js?v=a87f08df81';

/** It stands turned this far from facing the phone, so that its front and its side are seen together. */
const THREE_QUARTER = (35 * Math.PI) / 180;
/** A headset's trigger on a door is taken before the fingers' helper would take it to drag the thing: met this much nearer. */
const PRESS_AHEAD_DEG = 3;

export class Parked {
  /**
   * `thing` a `Standing` (`quar-standing.js`), its root in the scene, hidden;
   * `outline` where it will stand; `gestures` the SDK's, `sizes` the page's
   * `SizeControls`. `least` and `most` how small and large it goes, as shares
   * of its real size; `viewDistance`: on the engine, before sizes are known,
   * it is drawn as large as it would be if the outline's near end were this
   * far away. `keptAs` its name for the next visit, `data()` what is kept with
   * it and `restore(data)` that put back. `shown()` after it is put down or
   * taken up, `opened(id)` after a part is asked to open or close. `first()`
   * the share of its real size it begins a session at.
   */
  constructor({ THREE, session, camera, thing, outline, gestures, sizes, least, most, viewDistance, keptAs, data, restore, shown, opened, first = () => 1 }) {
    Object.assign(this, { THREE, session, camera, thing, outline, gestures, sizes, least, most, viewDistance, keptAs, data, restore, shown, opened, first });
    /** Where the outline is: `{ position, distance, centre, turn, size, towards }`. */
    this.hit = null;
    /** What it lands on, in words. */
    this.lands = 'Nothing level yet';
    this.placed = false;
    /** The share of its real size chosen, kept for placing it again. */
    this.kept = 1;
    /** Brought back from the last visit, shown once the headset has found where it stood. */
    this.comingBack = false;
    /** What was last kept with it, to keep again when it changes. */
    this.keptData = '';
    /** A headset's press on something that opens: `{ id, opening }`. */
    this.pressed = null;
    this.presses();
  }

  canPlace() {
    return Boolean(this.hit) && (this.session.tracking === 'tracking' || this.session.tracking === 'limited');
  }

  /** How large to draw it: its real size where sizes are known, else a guess from its distance. */
  sizeFor(distance) {
    if (this.session.scaleFrom !== 'scene') return 1;
    return Math.min(this.most, Math.max(this.least, distance / this.viewDistance));
  }

  /**
   * The level way from `at` towards the phone: seen from straight above,
   * towards the bottom of the screen, where the person holding it stands.
   */
  towardsThePhone(at) {
    const { THREE, session, camera } = this;
    const up = new THREE.Vector3().fromArray(session.up);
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

  /** Which way it faces where it stands: its front turned a little from facing the phone, so that the front and the near side are seen together. */
  facing(towards) {
    const { THREE } = this;
    const up = new THREE.Vector3().fromArray(this.session.up);
    const front = towards.clone().applyAxisAngle(up, THREE_QUARTER);
    const right = new THREE.Vector3().crossVectors(up, front);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, front));
  }

  /** Every frame until it stands: the outline, its near end on level ground under the middle of the view, the thing beyond it. */
  aim() {
    const { THREE, session, outline } = this;
    const landing = session.hitTest();
    const ground = landing && !landing.upright ? landing : null;
    this.lands = ground ? landingOn(session, ground).words : landing ? 'A wall' : 'Nothing level yet';
    if (!ground) {
      this.hit = null;
      outline.visible = false;
      return;
    }
    const at = new THREE.Vector3().fromArray(ground.position);
    const size = this.sizeFor(ground.distance);
    // Drawn, and stood back from the phone, as large as it will be.
    const reached = size * this.kept;
    const towards = this.towardsThePhone(at);
    const turn = this.facing(towards);
    const up = new THREE.Vector3().fromArray(session.up);
    const away = towards.clone().negate();
    // How far it reaches towards the phone from its middle, turned as it stands.
    const along = new THREE.Vector3(0, 0, 1).applyQuaternion(turn);
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(turn);
    const [width, , length] = this.thing.size;
    const reach = (length / 2) * Math.abs(along.dot(away)) + (width / 2) * Math.abs(side.dot(away));
    const centre = at.clone().addScaledVector(away, reach * reached);
    this.hit = { position: at, distance: ground.distance, centre, turn, size, towards };
    outline.visible = true;
    outline.position.copy(centre).addScaledVector(up, 0.003 * reached);
    outline.quaternion.copy(turn);
    outline.scale.setScalar(reached);
  }

  /** Put down where the outline is, and held there. */
  place() {
    if (this.placed || this.comingBack || !this.canPlace()) return;
    const { thing: { root, box }, hit, gestures } = this;
    root.position.copy(hit.centre);
    root.quaternion.copy(hit.turn);
    root.scale.setScalar(hit.size);
    root.visible = true;
    this.session.hold(root);
    gestures.take(root, box);
    this.placed = true;
    this.sizes.touched = 0;
    this.outline.visible = false;
    if (this.kept !== 1) gestures.setShare(this.kept);
    this.shown();
    this.keep();
  }

  /** The thing has become another of another size (another truck): in the same place, its share of its real size kept. */
  changed() {
    if (!this.placed) return;
    this.gestures.take(this.thing.root, this.thing.box);
    this.sizes.show();
  }

  /** Taken up, to be put down again: as large as it was made. */
  takeUp() {
    const { thing, gestures, session } = this;
    if (this.placed) this.kept = gestures.share;
    this.placed = false;
    this.pressed = null;
    gestures.drop();
    session.release(thing.root);
    thing.root.visible = false;
    this.shown();
  }

  /** The person takes it up: not kept for the next visit either. */
  move() {
    if (this.placed && this.session.can.keep) this.session.forget(this.keptAs);
    this.comingBack = false;
    this.takeUp();
  }

  /** The tracking began anew: nothing is where it was. */
  forget() {
    this.hit = null;
    this.outline.visible = false;
    this.takeUp();
  }

  /** A session begins: at its first size, and where it stood on the last visit if the headset kept it. */
  begin() {
    this.kept = this.first();
    this.comingBack = false;
    this.forget();
    return this.bringBack();
  }

  /** What is kept with it for the next visit. */
  keptNow() { return { ...this.data(), share: this.gestures.share }; }

  /** Kept for the next visit, where the headset keeps things. */
  keep() {
    if (!this.session.can.keep || !this.placed) return;
    const data = this.keptNow();
    this.keptData = JSON.stringify(data);
    this.session.keep(this.thing.root, this.keptAs, data);
  }

  /** What is kept with it, again, once it has changed. */
  keepChanges() {
    if (!this.placed || this.comingBack || !this.session.can.keep) return;
    const data = this.keptNow();
    const now = JSON.stringify(data);
    if (now === this.keptData) return;
    this.keptData = now;
    this.session.setKeptData(this.keptAs, data);
  }

  /** What was kept on the last visit, put where it stood, as it was. */
  async bringBack() {
    const { session, thing, gestures } = this;
    if (!session.can.keep) return;
    const kept = session.keptThings().find((each) => each.name === this.keptAs);
    if (!kept) return;
    const data = kept.data ?? {};
    this.restore(data);
    // Sizes are metres on a headset: its real size times the share chosen.
    thing.root.scale.setScalar(Number.isFinite(data.share) ? Math.min(this.most, Math.max(this.least, data.share)) : 1);
    this.comingBack = true;
    const back = await session.bringBack(thing.root, this.keptAs);
    if (!back || !session.running) {
      this.comingBack = false;
      return;
    }
    this.placed = true;
    this.sizes.touched = 0;
    this.hit = null;
    this.outline.visible = false;
    gestures.take(thing.root, thing.box);
    this.keptData = JSON.stringify(this.keptNow());
    this.shown();
  }

  /** Every frame: what is brought back is shown once the headset has found where it stood. */
  look() {
    if (!this.comingBack || !this.placed || !this.session.located(this.thing.root)) return;
    this.comingBack = false;
    this.thing.root.visible = true;
  }

  /** Open or close one part. */
  toggle(id) {
    if (!this.placed) return;
    this.thing.toggle(id);
    this.sizes.touched += 1;
    this.opened(id);
  }

  /**
   * A tap on it opens or closes what it lands on: a door (its window too),
   * the bonnet. A drag or a pinch is never a tap. Timed by the finger's own
   * clock: a frame slow to draw between its two ends made a quick tap a long
   * press. On a headset, a trigger pulled on what opens does it when let go;
   * anywhere else on it, the fingers' helper takes it, to drag the thing.
   */
  presses() {
    const { session, thing } = this;
    const { stage } = session;
    let press = null;
    stage.addEventListener('pointerdown', (event) => {
      press = isThePages(event.target) ? null : { x: event.clientX, y: event.clientY, at: event.timeStamp, id: event.pointerId };
    });
    stage.addEventListener('pointerup', (event) => {
      const was = press;
      press = null;
      if (!was || was.id !== event.pointerId || !this.placed || !session.running) return;
      if (!isTap(Math.hypot(event.clientX - was.x, event.clientY - was.y), event.timeStamp - was.at)) return;
      const rect = stage.getBoundingClientRect();
      const sight = session.lineOfSight((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
      if (!sight) return;
      const met = thing.partAlong(sight.origin, sight.direction);
      if (met && met.opening) this.toggle(met.opening);
    });
    session.takePresses({
      meets: (ray) => {
        if (!this.placed || !session.running) return null;
        const met = thing.partAlong(ray.origin, ray.direction);
        if (!met || !met.opening) return null;
        const margin = met.distance * Math.tan((PRESS_AHEAD_DEG * Math.PI) / 180) + 0.02;
        const entry = thing.boxAlong(ray.origin, ray.direction, margin);
        // From inside it (sitting in it), the door itself.
        return entry === null || entry === 0 ? met.distance : Math.min(met.distance, entry);
      },
      pressStart: (ray) => {
        const met = this.placed ? thing.partAlong(ray.origin, ray.direction) : null;
        if (!met || !met.opening) return false;
        this.pressed = { id: ray.id, opening: met.opening };
        return true;
      },
      pressEnd: (id, ray, completed) => {
        const was = this.pressed;
        this.pressed = null;
        if (was && was.id === id && completed) this.toggle(was.opening);
      },
    });
  }

  /** Where a point in its own axes and metres is in the world, as it stands now. */
  pointOf(local) {
    this.thing.root.updateMatrixWorld(true);
    return new this.THREE.Vector3(...local).applyMatrix4(this.thing.root.matrixWorld).toArray();
  }

  /** What the line of sight from the camera through a point of the world meets on it first: an opening's id, 'body', or null. */
  metAt(point) {
    const { THREE, camera } = this;
    camera.updateMatrixWorld();
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const met = this.thing.partAlong(eye.toArray(), new THREE.Vector3(...point).sub(eye).normalize().toArray());
    return met ? met.opening ?? 'body' : null;
  }

  /** All of it as it is now, for the tests. */
  now() {
    const { thing: { root, box, openings, lights }, gestures, session, outline, hit } = this;
    root.updateMatrixWorld(true);
    const each = (what) => Object.fromEntries(Object.entries(openings).map(([id, opening]) => [id, opening[what]]));
    return {
      placed: this.placed,
      holds: session.holds(root),
      located: this.placed ? session.located(root) : null,
      at: root.position.toArray(),
      turn: root.quaternion.toArray(),
      scale: root.scale.x,
      share: gestures.share,
      caught: gestures.caught,
      kept: this.kept,
      comingBack: this.comingBack,
      visible: root.visible,
      sizeFrom: gestures.sizeFrom,
      active: gestures.active,
      gestured: this.sizes.touched,
      open: each('open'),
      wanted: each('wanted'),
      lights,
      outline: outline.visible ? { at: outline.position.toArray(), turn: outline.quaternion.toArray(), scale: outline.scale.x } : null,
      aim: hit ? hit.position.toArray() : null,
      towards: hit ? hit.towards.toArray() : null,
      box,
    };
  }
}

/** A length in words: metres, or centimetres below one. */
export const lengthWords = (metres) => (metres >= 1 ? `${metres.toFixed(2)} m` : `${Math.round(metres * 100)} cm`);
