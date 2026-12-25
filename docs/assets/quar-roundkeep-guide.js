/**
 * Roundkeep's guide round a thing: phones of glass in the room, where one's own
 * is to be held. Small ones all over the dome, one for every tile of the globe
 * (`quar-roundkeep-globe.js`), and a larger one at the place to go to next,
 * upright as one holds it and looking at the thing. It goes ahead as one walks,
 * and climbs and bends down where one is to look from higher up.
 *
 * It stands on the line from the thing to that place, nearer to the thing: at
 * the place itself it would be beside whoever holds the real one, out of the
 * picture. Its size is chosen by how far it is, so that it always looks about
 * as large. Lengths are in halves of the ring, as the dome has them; where the
 * dome is drawn out for a tall thing (`tall`), it stands before the dome's side
 * and looks straight at it.
 */

import { lookedFrom, onDome } from './quar-roundkeep-globe.js?v=98b3f30725';

/** A phone's width, for a height of one, and how round its corners are. */
const WIDE = 0.49;
const ROUND = 0.075;
/** The rim's width. */
const RIM = 0.035;
/** How high the guide is, as a share of how far one stands from it; and how far from the thing, as a share of how far one stands from that. */
const HIGH = 0.4;
const NEAR = 0.45;
/** It goes most of its way in a third of a second, and from further off than this (radians) it does not go, but comes up there. */
const HASTE = 7;
const FAR = 1.6;
/** Closer than this to where it is wanted it is hardly seen: it would stand before the thing. In radians. */
const THERE = [0.06, 0.2];
/** The arrows on the way to it, by how much of the way; none where it is shorter than that. */
const ARROWS = [0.22, 0.38, 0.54];
const SHORT = 0.24;

const clamp = (v) => Math.min(1, Math.max(0, v));

/** A phone's outline round the middle, `high` high, and `less` inside it. */
function outline(THREE, high, less = 0, Path = THREE.Shape) {
  const [w, h, r] = [(WIDE * high) / 2 - less, high / 2 - less, Math.max(0.001, ROUND * high - less)];
  const path = new Path();
  path.moveTo(-w + r, -h);
  path.lineTo(w - r, -h).absarc(w - r, -h + r, r, -Math.PI / 2, 0);
  path.lineTo(w, h - r).absarc(w - r, h - r, r, 0, Math.PI / 2);
  path.lineTo(-w + r, h).absarc(-w + r, h - r, r, Math.PI / 2, Math.PI);
  path.lineTo(-w, -h + r).absarc(-w + r, -h + r, r, Math.PI, 1.5 * Math.PI);
  return path;
}

/** A phone's front, whole or only its rim. */
export function phoneShape(THREE, high, rim = 0) {
  const shape = outline(THREE, high);
  if (rim) shape.holes.push(outline(THREE, high, rim, THREE.Path));
  return new THREE.ShapeGeometry(shape, 5);
}

/** Turned to look along `way`, upright; where it looks straight up, its top is `above`. */
export function upright(THREE, way, above = null) {
  const back = way.clone().normalize();
  const up = Math.abs(back.y) > 0.985 && above ? above.clone() : new THREE.Vector3(0, 1, 0);
  const right = up.cross(back).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, back.clone().cross(right), back));
}

export class Guide {
  /** `dome`: what it hangs on, its middle the ring's; `radius`: of the dome. */
  constructor(THREE, dome, { radius, colour, calm = false }) {
    Object.assign(this, { THREE, dome, radius, calm });
    const paint = (opacity) => {
      const material = new THREE.MeshBasicMaterial({ color: colour, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity });
      material.userData.plain = opacity;
      return material;
    };
    this.phone = new THREE.Group();
    // The rim, the glass, and the slot at its top that makes it a phone.
    this.phone.add(
      new THREE.Mesh(phoneShape(THREE, 1, RIM), paint(1)),
      new THREE.Mesh(phoneShape(THREE, 1), paint(0.16)),
      new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.09, 3, 8).rotateZ(Math.PI / 2).scale(1, 1, 0.01).translate(0, 0.5 - RIM - 0.035, 0), paint(0.9)),
    );
    const arrow = new THREE.Shape([[-0.5, -0.5], [0.05, 0], [-0.5, 0.5], [-0.15, 0.5], [0.4, 0], [-0.15, -0.5]].map(([x, y]) => new THREE.Vector2(x, y)));
    const arrows = new THREE.ShapeGeometry(arrow);
    this.arrows = ARROWS.map(() => new THREE.Mesh(arrows, paint(0.9)));
    this.group = new THREE.Group();
    this.group.add(this.phone, ...this.arrows);
    this.group.visible = false;
    dome.add(this.group);
    /** How high the dome is, in halves of its width. */
    this.tall = 1;
    this.way = null;
    this.seen = 0;
  }

  /** Where one way (a unit vector) leads to: on the dome where `near` is its radius, nearer to its middle line where it is less; and which way it looks from there. */
  place(way, near) {
    const { THREE, tall, radius } = this;
    const { at, way: out, foot } = onDome({ turn: Math.atan2(way.x, way.z), rise: Math.asin(Math.max(-1, Math.min(1, way.y))) }, tall);
    const from = new THREE.Vector3(0, foot * radius, 0);
    const place = new THREE.Vector3(...at).multiplyScalar(radius).sub(from).multiplyScalar(near / radius);
    return { long: place.length(), at: place.add(from), out: new THREE.Vector3(...out) };
  }

  /** Nowhere to go. */
  hide() {
    this.group.visible = false;
    this.way = null;
    this.seen = 0;
  }

  /**
   * On its way to `to` (a tile's `way`), for a camera at
   * `camera`; `dt` in seconds. `flat`: the phone is held on its side.
   */
  show(to, camera, dt, flat = false) {
    const { THREE, group, phone, dome } = this;
    dome.updateWorldMatrix(true, false);
    const eye = dome.worldToLocal(camera.position.clone());
    const stood = lookedFrom(eye.x, eye.y, eye.z, { round: this.radius, high: this.radius * this.tall });
    const off = eye.distanceTo(new THREE.Vector3(0, onDome(stood, this.tall).foot * this.radius, 0));
    if (!(off > 0.05)) return this.hide();
    const target = new THREE.Vector3(...to);
    if (!this.way || this.way.angleTo(target) > FAR) {
      this.way = target.clone();
      this.seen = 0;
    } else {
      this.way.lerp(target, this.calm ? 1 : 1 - Math.exp(-HASTE * dt)).normalize();
    }
    this.seen = clamp(this.seen + dt * 3);
    const { way } = this;
    const near = Math.min(this.radius, NEAR * off);
    const there = this.place(way, near);
    const size = HIGH * Math.max(0.2 * off, off - there.long);
    // Over the thing its top points away from whoever holds it.
    const away = new THREE.Vector3(-eye.x, 0, -eye.z);
    phone.position.copy(there.at);
    phone.quaternion.copy(upright(THREE, there.out, away.lengthSq() > 1e-6 ? away.normalize() : new THREE.Vector3(0, 0, -1)));
    if (flat) phone.rotateZ(Math.PI / 2);
    phone.scale.setScalar(size);
    const mine = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - stood.rise, stood.turn);
    const apart = mine.angleTo(way);
    // Hardly there where one stands right: the thing is behind it.
    const plain = clamp((apart - THERE[0]) / (THERE[1] - THERE[0]));
    for (const { material } of phone.children) material.opacity = material.userData.plain * this.seen * (0.3 + 0.7 * plain);
    this.arrows.forEach((arrow, i) => {
      arrow.visible = apart > SHORT && apart < 2.8;
      if (!arrow.visible) return;
      const { at, out: back } = this.place(this.between(mine, way, ARROWS[i], apart), near);
      const on = this.place(this.between(mine, way, ARROWS[i] + 0.02, apart), near).at.sub(at);
      const along = on.addScaledVector(back, -on.dot(back)).normalize();
      arrow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, back.clone().cross(along), back));
      arrow.position.copy(at);
      arrow.scale.setScalar(0.09 * size);
      const beat = this.calm ? 1 : 0.55 + 0.45 * Math.sin(performance.now() / 160 - 1.3 * i);
      arrow.material.opacity = 0.95 * this.seen * beat;
    });
    group.visible = true;
    return apart;
  }

  /** So much of the way round from one unit vector to another. */
  between(a, b, share, apart) {
    const s = Math.sin(apart);
    return a.clone().multiplyScalar(Math.sin((1 - share) * apart) / s).addScaledVector(b, Math.sin(share * apart) / s);
  }
}
