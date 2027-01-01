/**
 * How the sixteen animals and the bacterium of Speleorex AR move: their joints, frame by
 * frame, worked out from where they walk, not played from a recording. Taken
 * from the game Speleorex, where they walk over a cave's floor; here the
 * ground is a table, level, and at nought.
 *
 * An animal is about one unit long and looks along +Z of its own room; the
 * demo sizes that room. Its joints are written into `rig.joints`, twelve
 * numbers each (three rows of a matrix: across, up, ahead, place), which the
 * graphics chip reads as a picture. The page hands its Three.js in once,
 * with `wakeMoves`.
 */
import { BEETLE, DIPLURAN, PSEUDOSCORPION, SNAIL, SPELEOREX, SPIDER, WATER_SCORPION, WOODLOUSE } from './quar-speleorex-shapes.js?v=8ff0fcfc05';

let Vector3 = null;
const vector = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

/** An angle brought to between half a turn left and half a turn right. */
const within = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const clip = (x, low, high) => Math.min(high, Math.max(low, x));

// Used again and again within one frame, so that walking makes no garbage.
let UP, at, ax, ay, az, from, to, dir, across, end, one, two, three, before, after, normal, reach;

/** Hand in the page's Three.js, before the first animal is made. */
export function wakeMoves(THREE) {
  if (Vector3) return;
  ({ Vector3 } = THREE);
  UP = vector(0, 1, 0);
  [at, ax, ay, az, from, to, dir, across, end, one, two, three, before, after, normal, reach] = Array.from({ length: 16 }, () => vector());
}

/** An animal's joints. */
class Rig {
  constructor(joints) {
    this.joints = new Float32Array(joints * 12);
    /** Called when a frame's joints are all set. */
    this.commit = () => {};
  }

  /** Put a joint `at` a place, turned to the three directions, `size` times as large as drawn. */
  set(joint, at, x, y, z, size = 1) {
    const d = this.joints;
    const i = joint * 12;
    d[i] = x.x * size;
    d[i + 1] = y.x * size;
    d[i + 2] = z.x * size;
    d[i + 3] = at.x;
    d[i + 4] = x.y * size;
    d[i + 5] = y.y * size;
    d[i + 6] = z.y * size;
    d[i + 7] = at.y;
    d[i + 8] = x.z * size;
    d[i + 9] = y.z * size;
    d[i + 10] = z.z * size;
    d[i + 11] = at.z;
  }

  /** Put a joint at `start`, looking at `goal`, with `hint` about upwards. */
  aim(joint, start, goal, hint, size = 1) {
    const z = one.subVectors(goal, start).normalize();
    const x = two.crossVectors(hint, z);
    if (x.lengthSq() < 0.000001) x.set(1, 0, 0);
    x.normalize();
    this.set(joint, start, x, three.crossVectors(z, x), z, size);
  }
}

/** The way an animal's head has come, which its body follows: places a step apart, the newest first. */
class Trail {
  constructor(length, step) {
    this.step = step;
    this.n = Math.ceil(length / step) + 4;
    this.x = new Float32Array(this.n);
    this.z = new Float32Array(this.n);
    this.first = 0;
    this.used = this.n;
    this.headX = 0;
    this.headZ = 0;
  }

  /** Begin anew: a straight way that ends at a place, looking `yaw`. */
  lay(x, z, yaw) {
    this.first = 0;
    this.used = this.n;
    this.headX = x;
    this.headZ = z;
    for (let i = 0; i < this.n; i++) {
      this.x[i] = x - Math.sin(yaw) * this.step * i;
      this.z[i] = z - Math.cos(yaw) * this.step * i;
    }
  }

  /** The head has moved on to a place. */
  push(x, z) {
    this.headX = x;
    this.headZ = z;
    // Where it has turned back on itself, the newest steps are taken back.
    while (this.used > this.n * 0.7) {
      const a = this.first;
      const b = (a + 1) % this.n;
      if ((x - this.x[a]) * (this.x[a] - this.x[b]) + (z - this.z[a]) * (this.z[a] - this.z[b]) >= 0) break;
      this.first = b;
      this.used -= 1;
    }
    for (let i = 0; i < 40; i++) {
      const px = this.x[this.first];
      const pz = this.z[this.first];
      const far = Math.hypot(x - px, z - pz);
      if (far < this.step) break;
      this.first = (this.first - 1 + this.n) % this.n;
      this.used = Math.min(this.n, this.used + 1);
      this.x[this.first] = px + (x - px) / far * this.step;
      this.z[this.first] = pz + (z - pz) / far * this.step;
    }
  }

  /** Where the way was, `back` behind the head; its height is not touched. */
  at(back, out) {
    const { n, first } = this;
    const newest = Math.hypot(this.headX - this.x[first], this.headZ - this.z[first]);
    if (back <= 0) {
      out.x = this.headX;
      out.z = this.headZ;
      return out;
    }
    if (back < newest) {
      const share = back / newest;
      out.x = this.headX + (this.x[first] - this.headX) * share;
      out.z = this.headZ + (this.z[first] - this.headZ) * share;
      return out;
    }
    const steps = (back - newest) / this.step;
    const whole = Math.min(this.used - 2, Math.floor(steps));
    const share = steps - whole;
    const a = (first + whole) % n;
    const b = (first + whole + 1) % n;
    out.x = this.x[a] + (this.x[b] - this.x[a]) * share;
    out.z = this.z[a] + (this.z[b] - this.z[a]) * share;
    return out;
  }
}

/**
 * One animal, walking. `turn` is how fast it can turn (radians a second),
 * `pivot` how much of that standing still, `clear` how high its body is
 * carried, `stride` how far it gets in one round of its legs, `len` its length.
 */
class Creature {
  constructor(kind, joints, { turn = 3, pivot = 0.3, clear = 0.05, stride = 0.5, len = 1 } = {}) {
    Object.assign(this, { kind, turn, pivot, clear, stride });
    this.rig = new Rig(joints);
    this.pos = vector();
    this.yaw = 0;
    this.speed = 0;
    /** Where in their round the legs are. */
    this.phase = Math.random();
    this.t = Math.random() * 100;
    /** How wide its jaws, claws or fangs are open, from 0 to 1: they close by themselves. */
    this.bite = 0;
    this.turning = 0;
    /** How much it walks, from standing (0) to walking (1). */
    this.walk = 0;
    this.trail = new Trail(len * 1.5, 0.02);
    this.legs = [];
    this.head = vector();
    /** What the drawing has to know besides the joints: a millipede's feet move in waves. */
    this.feet = { wave: 0, step: 0 };
  }

  place(x, z, yaw) {
    this.yaw = yaw;
    this.speed = 0;
    this.pos.set(x, this.ground(), z);
    this.trail.lay(x, z, yaw);
    for (const leg of this.legs) leg.ok = false;
    this.pose(0);
    return this;
  }

  ground() {
    return this.clear;
  }

  /** One frame on: towards `yaw` (or straight on, without one) at up to `speed`. */
  move(dt, yaw, speed) {
    this.t += dt;
    this.speed += (speed - this.speed) * Math.min(1, dt * 7);
    if (yaw != null) {
      const most = this.turn * dt * (this.pivot + (1 - this.pivot) * Math.min(1, Math.abs(this.speed) / 0.5));
      const turned = clip(within(yaw - this.yaw), -most, most);
      this.yaw = within(this.yaw + turned);
      this.turning += (turned / Math.max(dt, 0.001) - this.turning) * Math.min(1, dt * 6);
    }
    const onward = this.speed * dt;
    if (onward > 1e-7) {
      this.pos.x += Math.sin(this.yaw) * onward;
      this.pos.z += Math.cos(this.yaw) * onward;
      this.phase += onward / this.stride;
    }
    this.walk += (Math.min(1, this.speed / 0.35) - this.walk) * Math.min(1, dt * 8);
    this.pos.y += (this.ground() - this.pos.y) * Math.min(1, dt * 14 + 0.02);
    this.advance();
    this.bite = Math.max(0, this.bite - dt * 2.4);
    this.pose(dt);
  }

  advance() {
    this.trail.push(this.pos.x, this.pos.z);
  }

  /** The way `back` behind the head: the place, and across, up and ahead there, taken over `span` either side. */
  frame(back, span, place, x, y, z) {
    const { trail } = this;
    trail.at(back, place);
    place.y = this.clear;
    trail.at(Math.max(0, back - span), before);
    before.y = 0;
    trail.at(back + span, after);
    after.y = 0;
    if (back < span) {
      before.x += Math.sin(this.yaw) * (span - back);
      before.z += Math.cos(this.yaw) * (span - back);
    }
    z.subVectors(before, after).normalize();
    x.crossVectors(UP, z).normalize();
    y.crossVectors(z, x);
  }

  /**
   * The places of a back of stiff parts that follows the way: each link lies
   * its own length behind the one before, and bends no tighter than a circle
   * of `bend`. `start` and `way` hold the first link where the body ends.
   */
  spine(places, bend, start, way) {
    const links = this.links ||= places.map(() => ({ p: vector(), x: vector(), y: vector(), z: vector(), d: vector() }));
    const { trail } = this;
    for (let i = 0; i < places.length; i++) {
      const link = links[i];
      const last = links[i - 1];
      if (!i) {
        this.frame(places[0], 0.06, link.p, link.x, link.y, link.z);
        if (start) {
          link.p.copy(start);
          link.d.copy(way);
        } else {
          link.d.copy(link.z);
        }
        continue;
      }
      const length = places[i] - places[i - 1];
      trail.at(places[i] + Math.max(length, 0.05) * 0.6, before);
      before.y = this.clear;
      link.d.subVectors(last.p, before).normalize();
      const most = length / bend;
      const along = link.d.dot(last.d);
      if (along < Math.cos(most)) {
        after.copy(link.d).addScaledVector(last.d, -along);
        if (after.lengthSq() < 1e-8) after.copy(last.y);
        after.normalize();
        link.d.copy(last.d).multiplyScalar(Math.cos(most)).addScaledVector(after, Math.sin(most));
      }
      link.p.copy(last.p).addScaledVector(link.d, -length);
      const lowest = this.clear * 0.35;
      if (link.p.y < lowest) {
        link.p.y = lowest;
        link.d.subVectors(last.p, link.p).normalize();
        link.p.copy(last.p).addScaledVector(link.d, -length);
      }
    }
    for (let i = 0; i < places.length; i++) {
      const link = links[i];
      link.z.copy(link.d);
      if (i + 1 < places.length && (i || !start)) link.z.add(links[i + 1].d).normalize();
      normal.copy(UP);
      if (i) normal.multiplyScalar(0.5).addScaledVector(links[i - 1].y, 0.5);
      link.x.crossVectors(normal, link.z).normalize();
      link.y.crossVectors(link.z, link.x);
    }
    return links;
  }

  link(i, place, x, y, z) {
    const link = this.links[i];
    place.copy(link.p);
    x.copy(link.x);
    y.copy(link.y);
    z.copy(link.z);
  }

  /** Where a foot is: it stands still on the ground while the body moves over it, then swings to `rest`, lifted by `lift`. */
  foot(leg, rest, phase, lift, dt) {
    const round = (phase % 1 + 1) % 1;
    if (!leg.ok) {
      leg.p = (leg.p || vector()).copy(rest);
      leg.from = (leg.from || vector()).copy(rest);
      leg.q = (leg.q || vector()).copy(rest);
      leg.ok = true;
      leg.up = false;
    }
    if (round < 0.34 && this.walk > 0.04) {
      if (!leg.up) {
        leg.up = true;
        leg.from.copy(leg.p);
      }
      const share = round / 0.34;
      const eased = share * share * (3 - 2 * share);
      const onward = this.stride * 0.3 * this.walk;
      leg.p.x = leg.from.x + (rest.x + Math.sin(this.yaw) * onward - leg.from.x) * eased;
      leg.p.z = leg.from.z + (rest.z + Math.cos(this.yaw) * onward - leg.from.z) * eased;
      leg.p.y = Math.sin(share * Math.PI) * lift;
    } else {
      leg.up = false;
      leg.p.y += (0 - leg.p.y) * Math.min(1, dt * 20 + 0.05);
      const x = rest.x - leg.p.x;
      const z = rest.z - leg.p.z;
      const far = Math.hypot(x, z);
      const most = this.stride * 0.62;
      if (far > most) {
        leg.p.x += x * ((far - most) / far);
        leg.p.z += z * ((far - most) / far);
      }
    }
    return leg.q.lerp(leg.p, Math.min(1, dt * 40 + +!dt));
  }

  /** A leg of two parts, `a` and `b` long, from its `root` to a `foot`, its knee towards `bend`. Gives back where it ends. */
  ik(upper, lower, root, foot, a, b, bend) {
    const way = before.subVectors(foot, root);
    let far = way.length();
    way.divideScalar(far || 1);
    far = clip(far, Math.abs(a - b) * 1.02, (a + b) * 0.995);
    const along = (a * a - b * b + far * far) / (2 * far);
    const out = Math.sqrt(Math.max(0, a * a - along * along));
    const aside = after.copy(bend).addScaledVector(way, -bend.dot(way)).normalize();
    const knee = normal.copy(root).addScaledVector(way, along).addScaledVector(aside, out);
    reach.copy(root).addScaledVector(way, far);
    this.rig.aim(upper, root, knee, UP);
    this.rig.aim(lower, knee, reach, UP);
    return reach;
  }
}

/** How many joints each has, as its shape says too. */
const JOINTS = {
  bacterium: 8, nematode: 28, rotifer: 11, copepod: 9, springtail: 4, snail: 9, pseudoscorpion: 26, beetle: 22, dipluran: 47,
  amphipod: 11, flatworm: 18, woodlouse: 64, spider: 34, millipede: 28, waterScorpion: 13, leech: 22, speleorex: 122,
};

/** How long a piece between two joints is, in the bodies made of equal ones. */
const PIECE = { bacterium: 0.25, nematode: 1 / 27, millipede: 1 / 25, leech: 1 / 21, flatworm: 1 / 17 };

/**
 * What walks on six legs, by its `plan`: the links of its tail and the joint
 * they begin at, where its legs are joined on, how far they reach and to where.
 * `rest` moves what it has besides.
 */
function sixLegs(kind, plan, rest) {
  const it = new Creature(kind, JOINTS[kind], { turn: plan.turn, clear: plan.clear, len: 1, stride: plan.stride, pivot: 0.5 });
  for (let i = 0; i < 6; i++) {
    it.legs.push({});
  }
  it.alarm = 0;
  for (const one of ['body', 'x', 'y', 'z', 'tailEnd', 'tailX', 'tailZ']) {
    it[one] = vector();
  }
  const hip = vector();
  const foot = vector();
  it.pose = function (dt) {
    const { rig, t: time } = this;
    const bob = Math.sin(this.phase * 12.56) * 0.006 * this.walk;
    this.frame(0.1, 0.14, at, ax, ay, az);
    this.trail.at(0, at);
    at.y = this.clear + bob;
    this.body.copy(at);
    this.x.copy(ax);
    this.y.copy(ay);
    this.z.copy(az);
    rig.set(1, at, ax, ay, az);
    dir.copy(az).addScaledVector(ax, Math.sin(time * 1.3) * 0.14).addScaledVector(ay, -0.1 + Math.sin(time * 1.9) * 0.06).normalize();
    across.crossVectors(ay, dir).normalize();
    to.crossVectors(dir, across);
    rig.set(0, at, across, to, dir);
    this.head.copy(at).addScaledVector(az, 0.16);
    end.copy(this.body).addScaledVector(this.z, -plan.tail[0]);
    const links = this.spine(plan.tail, 0.2, end, this.z);
    plan.tail.forEach((t, k) => {
      const next = plan.tail[k + 1];
      const link = links[Math.min(k + 1, plan.tail.length - 1)];
      az.copy(link.d);
      ax.crossVectors(links[k].y, az).normalize();
      ay.crossVectors(az, ax);
      if (plan.curl) {
        az.addScaledVector(ay, -Math.tan(Math.min(1.2, (0.1 + 0.42 * this.alarm) * (k + 1)))).normalize();
        ay.crossVectors(az, ax);
      }
      rig.set(plan.tailJoint + k, end, ax, ay, az);
      if (next) {
        end.addScaledVector(az, t - next);
      } else {
        this.tailEnd.copy(end).addScaledVector(az, -0.155);
        this.tailX.copy(ax);
        this.tailZ.copy(az);
      }
    });
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1;
        const joint = plan.legJoint + (i * 2 + j) * 2;
        const fan = plan.fan[i];
        hip.copy(this.body).addScaledVector(this.x, side * plan.legX).addScaledVector(this.z, plan.legZ[i]).addScaledVector(this.y, -0.02);
        to.copy(hip).addScaledVector(this.x, side * plan.reach * Math.cos(fan)).addScaledVector(this.z, plan.reach * Math.sin(fan));
        to.y = 0;
        foot.copy(this.foot(this.legs[i * 2 + j], to, this.phase + (i + j) % 2 * 0.5, 0.05, dt));
        dir.copy(UP).addScaledVector(this.x, side * 0.4);
        this.ik(joint, joint + 1, hip, foot, plan.leg.a, plan.leg.b, dir);
      }
    }
    rest.call(this, time);
    rig.commit();
  };
  return it;
}

/** A thread of cells, swaying in the water and turning slowly about itself. */
function bacterium() {
  const it = new Creature('bacterium', JOINTS.bacterium, { turn: 2.6, clear: 0.8, len: 2.1, stride: 1 });
  const piece = PIECE.bacterium;
  it.pose = function () {
    const { rig, t: time } = this;
    for (let i = 0; i < 8; i++) {
      this.frame(i * piece, piece, at, ax, ay, az);
      const sway = 0.045;
      at.y += Math.sin(time * 1.1 + i * 0.5) * sway;
      at.addScaledVector(ax, Math.sin(time * 0.9 - i * 0.55) * sway);
      const roll = time * 0.5;
      across.copy(ax).multiplyScalar(Math.cos(roll)).addScaledVector(ay, Math.sin(roll));
      dir.crossVectors(az, across);
      rig.set(i, at, across, dir, az);
      if (!i) {
        this.head.copy(at).addScaledVector(az, 0.15);
      }
    }
    rig.commit();
  };
  return it;
}

/** Winds its way forward, the body following each bend of the head. */
function nematode() {
  const it = new Creature('nematode', JOINTS.nematode, { turn: 3.4, clear: 0.1, len: 1, stride: 0.55, pivot: 0.12 });
  const piece = PIECE.nematode;
  it.advance = function () {
    const aside = Math.sin(this.phase * 6.283) * 0.062 * Math.min(1, this.walk + 0.15);
    const cosYaw = Math.cos(this.yaw);
    const sinYaw = -Math.sin(this.yaw);
    this.trail.push(this.pos.x + cosYaw * aside, this.pos.z + sinYaw * aside);
  };
  it.pose = function () {
    const { rig, t: time } = this;
    for (let i = 0; i < 28; i++) {
      this.frame(i * piece, piece * 1.2, at, ax, ay, az);
      if (i < 5) {
        const share = (5 - i) / 5;
        at.addScaledVector(ax, Math.sin(time * 2.3) * 0.012 * share * share);
        at.y += (Math.sin(time * 1.7) * 0.012 + 0.012 - this.bite * 0.03) * share * share;
      }
      rig.set(i, at, ax, ay, az);
      if (!i) {
        this.head.copy(at);
      }
    }
    rig.commit();
  };
  return it;
}

/** Stands on its foot, stretches and draws in; `open` (0 to 1) spreads the two crowns, which seem to turn. */
function rotifer() {
  const it = new Creature('rotifer', JOINTS.rotifer, { turn: 1.2, clear: 0, len: 0.2, pivot: 1 });
  it.open = 1;
  it.spin = 0;
  const crown = vector();
  it.pose = function (dt) {
    const { rig, t: time } = this;
    const open = this.open;
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);
    const piece = 1 / 8 * (0.3 + 0.7 * open);
    this.spin += dt * (2 + 9 * open);
    at.copy(this.pos);
    at.y = 0;
    for (let i = 0; i < 9; i++) {
      const s = i / 8;
      const lean = s ** 1.15 * (2.05 * open + 0.2) + Math.sin(time * 0.7) * 0.1 * s;
      const aside = Math.sin(time * 0.9 + s * 2) * 0.14 * s;
      az.set(sinYaw * Math.sin(lean) + cosYaw * aside, Math.cos(lean), cosYaw * Math.sin(lean) - sinYaw * aside).normalize();
      ax.set(cosYaw, 0, -sinYaw);
      ay.crossVectors(az, ax).normalize();
      ax.crossVectors(ay, az);
      rig.set(i, at, ax, ay, az);
      if (i < 8) {
        at.addScaledVector(az, piece);
      }
    }
    crown.copy(at);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const angle = this.spin * side;
      from.copy(crown).addScaledVector(ax, side * 0.088 * (0.35 + 0.65 * open)).addScaledVector(az, 0.012);
      to.copy(az).addScaledVector(ax, side * 0.38).normalize();
      across.crossVectors(ay, to).normalize();
      dir.crossVectors(to, across);
      const c = Math.cos(angle);
      const d = Math.sin(angle);
      one.copy(across).multiplyScalar(c).addScaledVector(dir, d);
      two.copy(dir).multiplyScalar(c).addScaledVector(across, -d);
      rig.set(9 + i, from, one, two, to, 0.12 + 0.88 * open);
    }
    this.head.copy(crown);
    rig.commit();
  };
  return it;
}

/** Hangs in the water, then kicks forward: `dart` (0 to 1) folds its feelers back. */
function copepod() {
  const it = new Creature('copepod', JOINTS.copepod, { turn: 7, clear: 0.3, len: 1, stride: 1, pivot: 1 });
  it.dart = 0;
  it.pit = 0;
  it.pose = function (dt) {
    const { rig, t: time } = this;
    const dart = this.dart;
    this.pit += ((dart > 0.05 ? 0.04 : 0.22 + 0.12 * Math.sin(time * 1.3)) - this.pit) * Math.min(1, dt * 6);
    at.copy(this.pos);
    at.y += Math.sin(time * 1.9) * 0.03;
    az.set(Math.sin(this.yaw) * Math.cos(this.pit), Math.sin(this.pit), Math.cos(this.yaw) * Math.cos(this.pit));
    ax.crossVectors(UP, az).normalize();
    ay.crossVectors(az, ax);
    rig.set(0, at, ax, ay, az);
    this.head.copy(at).addScaledVector(az, 0.34);
    from.copy(at).addScaledVector(az, -0.285);
    dir.copy(az).addScaledVector(ay, 0.1 * Math.sin(time * 2.2) + dart * 0.5).addScaledVector(ax, Math.sin(time * 1.1) * 0.06).normalize();
    across.crossVectors(ay, dir).normalize();
    to.crossVectors(dir, across);
    rig.set(1, from, across, to, dir);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      from.copy(at).addScaledVector(az, 0.285).addScaledVector(ax, side * 0.06).addScaledVector(ay, 0.01);
      for (let j = 0; j < 3; j++) {
        const spread = 0.95 + j * 0.34 + dart * (1.1 - j * 0.1) + Math.sin(time * 2.4 + j + i) * 0.06;
        to.copy(az).multiplyScalar(Math.cos(spread)).addScaledVector(ax, side * Math.sin(spread)).addScaledVector(ay, 0.1 - j * 0.05 + Math.sin(time * 3 + i * 2) * 0.04).normalize().multiplyScalar(0.46 / 3).add(from);
        rig.aim(2 + i * 3 + j, from, to, UP);
        from.copy(to);
      }
    }
    const kick = dart > 0.02 ? -1.1 * dart : Math.sin(time * 9) * 0.12;
    dir.copy(az).multiplyScalar(Math.cos(kick)).addScaledVector(ay, -Math.sin(kick));
    to.crossVectors(dir, ax);
    from.copy(at).addScaledVector(ay, -0.085).addScaledVector(to, 0.085);
    rig.set(8, from, ax, to, az);
    rig.commit();
  };
  return it;
}

/** `hop` (above 0) throws it head over heels, its fork struck down. */
function springtail() {
  const it = new Creature('springtail', JOINTS.springtail, { turn: 6, clear: 0, stride: 0.4, pivot: 1 });
  it.hop = 0;
  it.hv = vector();
  it.pose = function () {
    const { rig, t: time } = this;
    at.copy(this.pos);
    ay.copy(UP);
    az.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    if (this.hop > 0) {
      const over = this.hop * 9;
      ay.set(0, Math.cos(over), 0).addScaledVector(az, Math.sin(over));
      az.multiplyScalar(Math.cos(over)).addScaledVector(UP, -Math.sin(over));
    } else {
      az.addScaledVector(ay, -az.dot(ay));
    }
    az.normalize();
    ax.crossVectors(ay, az).normalize();
    ay.crossVectors(az, ax);
    rig.set(0, at, ax, ay, az);
    this.head.copy(at);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      from.copy(at).addScaledVector(az, 0.42).addScaledVector(ay, 0.2).addScaledVector(ax, side * 0.05);
      to.copy(from).addScaledVector(az, 1).addScaledVector(ax, side * (0.5 + 0.2 * Math.sin(time * 5 + i * 2))).addScaledVector(ay, 0.3 + 0.3 * Math.sin(time * 7 + i));
      rig.aim(1 + i, from, to, UP);
    }
    from.copy(at).addScaledVector(az, -0.38).addScaledVector(ay, 0.06);
    to.copy(from).addScaledVector(az, this.hop > 0 ? -1 : 1).addScaledVector(ay, this.hop > 0 ? -0.8 : -0.02);
    rig.aim(3, from, to, ay);
    rig.commit();
  };
  return it;
}

/** Glides on its foot, its shell swaying behind; `shut` (0 to 1) draws it into the shell and closes the lid. */
function snail() {
  const it = new Creature('snail', JOINTS.snail, { turn: 0.7, clear: 0.035, len: 0.9, stride: 0.6 });
  it.sway = 0;
  const mouth = vector();
  const axis = vector();
  const out = vector();
  const low = vector();
  const inside = vector();
  const laid = SNAIL;
  const places = Array.from({ length: 4 }, (t, k) => k * 0.27 + 0.16);
  it.pose = function (dt) {
    const { rig, t: time } = this;
    const shut = this.shut || 0;
    const drawnIn = shut * shut * (3 - 2 * shut);
    const small = 1 - 0.88 * drawnIn;
    const shell = 0.8;
    this.sway += (this.turning * 0.25 - this.sway) * Math.min(1, dt * 3);
    this.spine(places, 0.42);
    this.frame(0.42, 0.3, at, ax, ay, az);
    const tilt = 0.34 - 0.2 * drawnIn + Math.sin(time * 0.8) * 0.03;
    const turn = 0.2 + this.sway + Math.sin(time * 0.6) * 0.04;
    axis.copy(az).multiplyScalar(-Math.cos(tilt)).addScaledVector(ay, Math.sin(tilt)).addScaledVector(ax, -turn).normalize();
    dir.copy(ay).negate().addScaledVector(axis, axis.dot(ay)).normalize();
    across.crossVectors(axis, dir);
    low.copy(dir).multiplyScalar(Math.cos(0.62)).addScaledVector(across, -Math.sin(0.62));
    out.crossVectors(axis, low);
    from.copy(at).addScaledVector(ay, 0.225 - 0.12 * drawnIn).addScaledVector(az, 0.1);
    mouth.copy(from).addScaledVector(out, -laid.open * shell);
    rig.set(4, mouth, out, axis, low, shell);
    inside.copy(from).addScaledVector(low, -0.16 * shell).addScaledVector(axis, 0.04 * shell);
    for (let i = 0; i < 4; i++) {
      this.link(i, at, ax, ay, az);
      at.y += Math.sin(time * 2 - i * 1.4) * 0.005;
      at.lerp(inside, drawnIn);
      rig.set(i, at, ax, ay, az, small);
      if (i === 2) {
        to.copy(at).addScaledVector(ay, 0.092 * small);
        one.copy(ax);
        two.copy(ay);
        three.copy(az);
      }
    }
    dir.copy(from).addScaledVector(low, -0.015 * shell);
    to.lerp(dir, drawnIn);
    ay.copy(two).lerp(low, drawnIn).normalize();
    az.copy(three).lerp(axis.negate(), drawnIn);
    az.addScaledVector(ay, -az.dot(ay)).normalize();
    ax.crossVectors(ay, az);
    rig.set(8, to, ax, ay, az, shell * (0.42 + 0.58 * drawnIn));
    this.frame(0.02, 0.12, at, ax, ay, az);
    const nod = Math.sin(time * 2.6);
    at.addScaledVector(ay, 0.075).addScaledVector(ax, Math.sin(time * 0.9) * 0.03);
    az.addScaledVector(ay, -0.22 + nod * 0.1).addScaledVector(ax, Math.sin(time * 0.9) * 0.22).normalize();
    ax.crossVectors(ay, az).normalize();
    dir.crossVectors(az, ax);
    at.lerp(inside, drawnIn);
    rig.set(5, at, ax, dir, az, small);
    this.head.copy(at).addScaledVector(az, 0.22);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      from.copy(at).addScaledVector(ax, side * 0.062 * small).addScaledVector(dir, 0.052 * small).addScaledVector(az, 0.045 * small);
      to.copy(from).addScaledVector(ax, side * (0.5 + 0.2 * Math.sin(time * 1.3 + i))).addScaledVector(UP, 0.3 + 0.25 * Math.sin(time * 1.9 + i * 2)).addScaledVector(az, 0.7);
      rig.aim(6 + i, from, to, UP, small);
    }
    rig.commit();
  };
  return it;
}

/** Feels its way with its arms; `guard` (0 to 1) raises and opens them. */
function pseudoscorpion() {
  const it = new Creature('pseudoscorpion', JOINTS.pseudoscorpion, { turn: 2.4, clear: 0.13, len: 0.8, stride: 0.34, pivot: 0.8 });
  const body = vector();
  const x = vector();
  const y = vector();
  const z = vector();
  const hip = vector();
  const foot = vector();
  const laid = PSEUDOSCORPION;
  it.guard = 0;
  for (let i = 0; i < 8; i++) {
    it.legs.push({});
  }
  it.pose = function (dt) {
    const { rig, t: time } = this;
    const guard = this.guard;
    at.copy(this.pos);
    az.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    ay.copy(UP);
    az.addScaledVector(ay, -az.dot(ay) + guard * 0.22).normalize();
    ax.crossVectors(ay, az).normalize();
    ay.crossVectors(az, ax);
    rig.set(0, at, ax, ay, az);
    x.copy(ax);
    y.copy(ay);
    z.copy(az);
    body.copy(at);
    this.head.copy(at).addScaledVector(az, 0.3);
    from.copy(at).addScaledVector(az, -0.15);
    rig.set(1, from, ax, ay, az, 1 + Math.sin(time * 1.5) * 0.015);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const sway = Math.sin(time * 1.7 + i * 2.2) * 0.1;
      const joint = 2 + i * 4;
      from.copy(body).addScaledVector(x, side * 0.1).addScaledVector(z, 0.1).addScaledVector(y, 0.01);
      const arm = [[1.15 - guard * 0.5, 0.15 + guard * 0.55], [0.55 - guard * 0.35, 0.1 + guard * 0.35], [-0.25 - guard * 0.12, -0.02 + guard * 0.1]];
      for (let j = 0; j < 3; j++) {
        const spread = arm[j][0] + sway * (j + 1) * 0.5;
        const high = arm[j][1];
        to.copy(z).multiplyScalar(Math.cos(spread)).addScaledVector(x, side * Math.sin(spread)).addScaledVector(y, high).normalize().multiplyScalar(laid.palp[j]).add(from);
        rig.aim(joint + j, from, to, UP);
        if (j === 2) {
          dir.subVectors(to, from).normalize();
          from.addScaledVector(dir, laid.palp[2] * 0.44);
          across.copy(dir).addScaledVector(y, 0.28 + guard * 0.5 + 0.12 * Math.max(0, Math.sin(time * 2.3 + i * 3)) - this.bite * 0.6).add(from);
          rig.aim(joint + 3, from, across, UP);
        }
        from.copy(to);
      }
    }
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1;
        const joint = 10 + (i * 2 + j) * 2;
        const fan = [0.55, 0.12, -0.35, -0.8][i];
        const ahead = 0.04 - i * 0.075;
        hip.copy(body).addScaledVector(x, side * 0.1).addScaledVector(z, ahead).addScaledVector(y, -0.02);
        to.copy(hip).addScaledVector(x, side * 0.3 * Math.cos(fan)).addScaledVector(z, 0.3 * Math.sin(fan));
        to.y = 0;
        foot.copy(this.foot(this.legs[i * 2 + j], to, this.phase + [0, 0.5, 0.1, 0.6][i] + j * 0.5, 0.06, dt));
        dir.copy(UP).addScaledVector(x, side * 0.4);
        this.ik(joint, joint + 1, hip, foot, laid.a, laid.b, dir);
      }
    }
    rig.commit();
  };
  return it;
}

/** Six legs, three on the ground at a time; `alarm` (0 to 1) curls its tail up over its back. */
function beetle() {
  return sixLegs('beetle', { clear: 0.095, turn: 4.5, stride: 0.34, tail: [0.325, 0.445, 0.565, 0.685], tailJoint: 2, legJoint: 10, leg: BEETLE, legZ: [-0.05, -0.15, -0.27], legX: 0.075, reach: 0.19, fan: [0.7, 0, -0.75], curl: 1 }, function (time) {
    const { rig, body, x, y, z } = this;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      from.copy(body).addScaledVector(x, side * 0.06).addScaledVector(z, 0.19).addScaledVector(y, 0.015);
      for (let j = 0; j < 2; j++) {
        const spread = 0.7 - j * 0.25 + Math.sin(time * 4.4 + i * 2) * 0.15;
        to.copy(z).multiplyScalar(Math.cos(spread)).addScaledVector(x, side * Math.sin(spread)).addScaledVector(y, 0.25 - j * 0.35 + Math.sin(time * 5.7 + i * 1.7) * 0.15).normalize().multiplyScalar(0.135).add(from);
        const low = 0.01;
        if (to.y < low) {
          to.y = low;
        }
        rig.aim(6 + i * 2 + j, from, to, UP);
        from.copy(to);
      }
    }
  });
}

/** Six legs, two feelers and two tails, all feeling the way. */
function dipluran() {
  return sixLegs('dipluran', { clear: 0.105, turn: 6, stride: 0.42, tail: [0.255, 0.415, 0.575], tailJoint: 2, legJoint: 35, leg: DIPLURAN, legZ: [0, -0.085, -0.17], legX: 0.045, reach: 0.185, fan: [0.75, 0.05, -0.85] }, function (time) {
    const { rig } = this;
    const { body, x, y, z } = this;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      from.copy(body).addScaledVector(x, side * 0.035).addScaledVector(z, 0.13);
      for (let j = 0; j < 5; j++) {
        const spread = 0.42 + j * 0.1 + Math.sin(time * 5.2 + i * 1.9 - j * 0.6) * 0.2;
        const high = 0.3 - j * 0.17 + Math.sin(time * 6.4 + i * 2.7 - j * 0.5) * 0.16;
        to.copy(z).multiplyScalar(Math.cos(spread)).addScaledVector(x, side * Math.sin(spread)).addScaledVector(y, high).normalize().multiplyScalar(DIPLURAN.ant / 5).add(from);
        const low = 0.01;
        if (to.y < low) {
          to.y = low;
        }
        rig.aim(5 + i * 5 + j, from, to, UP);
        from.copy(to);
      }
      from.copy(this.tailEnd).addScaledVector(this.tailX, side * 0.022);
      for (let j = 0; j < DIPLURAN.cercs; j++) {
        const spread = 0.2 + j * 0.03 + Math.sin(time * 2.1 + i * 1.3 - j * 0.45) * (0.03 + j * 0.012);
        to.copy(this.tailZ).multiplyScalar(-Math.cos(spread)).addScaledVector(this.tailX, side * Math.sin(spread)).addScaledVector(UP, 0.28 - j * 0.065).normalize().multiplyScalar(DIPLURAN.cerc / DIPLURAN.cercs).add(from);
        const low = 0.01;
        if (to.y < low) {
          to.y = low;
        }
        rig.aim(15 + i * DIPLURAN.cercs + j, from, to, UP);
        from.copy(to);
      }
    }
  });
}

/** Swims, rocking, its swimming legs beating thirteen radians a second. */
function amphipod() {
  const it = new Creature('amphipod', JOINTS.amphipod, { turn: 2.2, clear: 0, len: 1, stride: 0.5, pivot: 0.5 });
  it.depth = -0.16;
  it.ground = function () {
    return this.depth;
  };
  it.pose = function () {
    const { rig, t: time } = this;
    const roll = 1.25 + Math.sin(time * 0.7) * 0.25;
    const beat = time * 13;
    at.copy(this.pos);
    at.y += Math.sin(time * 1.4) * 0.05;
    az.set(Math.sin(this.yaw), Math.sin(time * 1.4) * 0.12, Math.cos(this.yaw)).normalize();
    ax.crossVectors(UP, az).normalize();
    ay.crossVectors(az, ax);
    across.copy(ax).multiplyScalar(Math.cos(roll)).addScaledVector(ay, Math.sin(roll));
    dir.crossVectors(az, across);
    ax.copy(across);
    ay.copy(dir);
    rig.set(0, at, ax, ay, az);
    this.head.copy(at).addScaledVector(az, 0.3);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      from.copy(at).addScaledVector(az, 0.245).addScaledVector(ay, 0.235).addScaledVector(ax, side * 0.02);
      for (let j = 0; j < 3; j++) {
        const bend = 0.55 - j * 0.55 + Math.sin(time * 2.3 + i * 1.4 - j * 0.7) * 0.16;
        to.copy(az).multiplyScalar(Math.cos(bend)).addScaledVector(ay, Math.sin(bend)).addScaledVector(ax, side * (0.3 + j * 0.1)).normalize().multiplyScalar(0.55 / 3).add(from);
        rig.aim(1 + i * 3 + j, from, to, UP);
        from.copy(to);
      }
      from.copy(at).addScaledVector(az, 0.255).addScaledVector(ay, 0.205).addScaledVector(ax, side * 0.018);
      to.copy(from).addScaledVector(az, 1).addScaledVector(ay, -0.3 + 0.15 * Math.sin(time * 2.9 + i)).addScaledVector(ax, side * 0.35);
      rig.aim(7 + i, from, to, UP);
    }
    for (let i = 0; i < 2; i++) {
      const swing = Math.sin(beat + i * 1.8) * (i ? 0.2 : 0.1);
      dir.copy(az).multiplyScalar(Math.cos(swing)).addScaledVector(ay, Math.sin(swing));
      to.crossVectors(dir, ax);
      rig.set(9 + i, at, ax, to, dir);
    }
    rig.commit();
  };
  return it;
}

/** Glides, a slow ripple running down its edges. */
function flatworm() {
  const it = new Creature('flatworm', JOINTS.flatworm, { turn: 0.9, clear: 0.012, len: 1, stride: 0.5, pivot: 0.1 });
  const piece = PIECE.flatworm;
  it.pose = function () {
    const { rig, t: time } = this;
    for (let i = 0; i < 18; i++) {
      this.frame(i * piece, piece * 1.3, at, ax, ay, az);
      const front = Math.max(0, 1 - i / 3);
      at.y += (Math.sin(time * 2.1 - i * 0.75) * 0.0035 + 0.0035 + front * (0.012 + 0.01 * Math.sin(time * 1.1)));
      if (i < 4) {
        at.addScaledVector(ax, Math.sin(time * 0.9) * 0.02 * front);
      }
      const roll = Math.sin(time * 1.7 - i * 0.6) * 0.1;
      across.copy(ax).multiplyScalar(Math.cos(roll)).addScaledVector(ay, Math.sin(roll));
      dir.crossVectors(az, across);
      rig.set(i, at, across, dir, az);
      if (!i) {
        this.head.copy(at);
      }
    }
    rig.commit();
  };
  return it;
}

/** Fourteen legs in a wave from the front to the back, and two bent feelers tapping the ground. */
function woodlouse() {
  const it = new Creature('woodlouse', JOINTS.woodlouse, { turn: 3.2, clear: 0.085, len: 1, stride: 0.34 });
  const foot = vector();
  const hip = vector();
  for (let i = 0; i < 14; i++) {
    it.legs.push({});
  }
  it.pose = function (dt) {
    const { rig, t: time } = this;
    const laid = WOODLOUSE;
    const bob = Math.sin(this.phase * 12.56) * 0.006 * this.walk;
    this.spine(laid.z, 0.34);
    for (let i = 0; i < 14; i++) {
      this.link(i, at, ax, ay, az);
      at.y += bob;
      if (!i) {
        at.y += (Math.sin(time * 1.5) * 0.006 - 0.012);
        this.head.copy(at).addScaledVector(az, 0.02);
      }
      rig.set(i, at, ax, ay, az);
      if (i > 0 && i < 8) {
        for (let j = 0; j < 2; j++) {
          const side = j ? 1 : -1;
          const leg = this.legs[(i - 1) * 2 + j];
          const joint = 14 + ((i - 1) * 2 + j) * 3;
          const wide = laid.w[i];
          from.copy(at).addScaledVector(az, -0.045).addScaledVector(ax, side * wide * 0.58).addScaledVector(ay, -0.02);
          to.copy(at).addScaledVector(az, -0.045 + (4 - i) * 0.03).addScaledVector(ax, side * (wide + 0.085));
          to.y = 0;
          const step = this.foot(leg, to, this.phase + i * 0.16 + j * 0.5, 0.05, dt);
          dir.copy(ay).addScaledVector(ax, side * 0.7);
          hip.copy(from);
          foot.copy(step);
          const upper = laid.legA;
          const lower = laid.legB;
          this.ik(joint, joint + 1, hip, foot, upper, lower, dir);
          rig.joints.copyWithin((joint + 2) * 12, (joint + 1) * 12, (joint + 2) * 12);
          const last = (joint + 2) * 12;
          const far = lower * 0.6;
          rig.joints[last + 3] += rig.joints[last + 2] * far;
          rig.joints[last + 7] += rig.joints[last + 6] * far;
          rig.joints[last + 11] += rig.joints[last + 10] * far;
        }
      }
      if (!i) {
        for (let j = 0; j < 2; j++) {
          const side = j ? 1 : -1;
          from.copy(at).addScaledVector(ax, side * 0.05).addScaledVector(ay, 0.012).addScaledVector(az, 0.005);
          let high = 0.35;
          let spread = 0.75;
          const fast = Math.sin(time * 4.2 + j * 2.1);
          const slow = Math.sin(time * 2.7 + j * 1.3);
          for (let k = 0; k < 4; k++) {
            high += [0, 0.25, -0.62, -0.42][k] + (k > 1 ? fast * 0.16 : slow * 0.08);
            spread += [0, 0.25, -0.55, -0.35][k] + slow * 0.1 * k;
            to.copy(az).multiplyScalar(Math.cos(spread) * Math.cos(high)).addScaledVector(ax, side * Math.sin(spread) * Math.cos(high)).addScaledVector(ay, Math.sin(high)).multiplyScalar(laid.ant[k]).add(from);
            const low = 0.004;
            if (to.y < low) {
              to.y = low;
            }
            rig.aim(56 + j * 4 + k, from, to, UP);
            from.copy(to);
          }
        }
      }
    }
    rig.commit();
  };
  return it;
}

/** Eight legs, four on the ground at a time, the front ones raised as it bites. */
function spider() {
  const it = new Creature('spider', JOINTS.spider, { turn: 4.6, clear: 0.27, len: 0.9, stride: 0.95, pivot: 0.7 });
  const x = vector();
  const y = vector();
  const z = vector();
  const body = vector();
  const hip = vector();
  const ankle = vector();
  const foot = vector();
  for (let i = 0; i < 8; i++) {
    it.legs.push({});
  }
  it.abY = 0;
  it.pose = function (dt) {
    const { rig, t: time, pos } = this;
    const laid = SPIDER;
    this.trail.at(0, at);
    at.y = pos.y + Math.sin(this.phase * 12.56) * 0.012 * this.walk + Math.sin(time * 1.3) * 0.006;
    az.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    ay.copy(UP);
    const rear = this.bite * 0.35;
    az.addScaledVector(ay, -az.dot(ay)).normalize();
    az.addScaledVector(ay, rear).normalize();
    ax.crossVectors(ay, az).normalize();
    ay.crossVectors(az, ax);
    rig.set(0, at, ax, ay, az);
    this.head.copy(at).addScaledVector(az, 0.3);
    this.abY += (-this.turning * 0.1 - this.abY) * Math.min(1, dt * 5);
    x.copy(ax);
    y.copy(ay);
    z.copy(az);
    body.copy(at);
    from.copy(body).addScaledVector(z, -0.235).addScaledVector(y, 0.01);
    dir.copy(z).addScaledVector(x, this.abY).addScaledVector(y, -0.12 + Math.sin(time * 1.3 + 1) * 0.03).normalize();
    across.crossVectors(y, dir).normalize();
    to.crossVectors(dir, across);
    rig.set(1, from, across, to, dir, 0.94 + 0.1 * 0.5);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const bite = this.bite;
      from.copy(body).addScaledVector(z, 0.185).addScaledVector(x, side * 0.042).addScaledVector(y, 0.012);
      to.copy(from).addScaledVector(z, 0.5 + bite * 0.6).addScaledVector(y, -0.8 + bite * 0.5).addScaledVector(x, side * bite * 0.35);
      rig.aim(2 + i, from, to, z);
      dir.subVectors(to, from).normalize();
      from.addScaledVector(dir, 0.118);
      to.copy(from).addScaledVector(x, -side * (0.8 - bite * 1.1)).addScaledVector(y, -0.35 - bite * 0.6).addScaledVector(z, bite * 0.5 - 0.1);
      rig.aim(4 + i, from, to, z);
      from.copy(body).addScaledVector(z, 0.16).addScaledVector(x, side * 0.1);
      to.copy(from).addScaledVector(z, 0.13).addScaledVector(x, side * 0.04).addScaledVector(y, 0.05 + 0.02 * Math.sin(time * 3 + i));
      rig.aim(6 + i * 2, from, to, UP);
      dir.subVectors(to, from).normalize();
      from.addScaledVector(dir, 0.148);
      to.copy(from).addScaledVector(z, 0.1).addScaledVector(y, -0.13 + 0.05 * Math.sin(time * 5 + i * 2)).addScaledVector(x, -side * 0.02);
      rig.aim(7 + i * 2, from, to, UP);
    }
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1;
        const joint = 10 + (i * 2 + j) * 3;
        const reach = laid.reach[i] * 0.92;
        const fan = laid.fan[i];
        from.copy(body).addScaledVector(x, side * laid.hx).addScaledVector(z, laid.hz[i] - 0.02).addScaledVector(y, -0.012);
        to.copy(body).addScaledVector(x, side * reach * Math.cos(fan)).addScaledVector(z, reach * Math.sin(fan) * 1.15);
        to.y = 0;
        hip.copy(from);
        foot.copy(this.foot(this.legs[i * 2 + j], to, this.phase + [0, 0.5, 0.08, 0.58][i] + j * 0.5, 0.15, dt));
        if (i === 0 && this.bite > 0) {
          foot.y += this.bite * 0.5;
          foot.addScaledVector(z, this.bite * 0.3);
        }
        dir.subVectors(hip, foot);
        dir.y = 0;
        dir.normalize();
        ankle.copy(foot).addScaledVector(dir, laid.c * 0.42).addScaledVector(UP, laid.c * 0.905);
        dir.copy(UP).addScaledVector(x, side * 0.25);
        const knee = this.ik(joint, joint + 1, hip, ankle, laid.a, laid.b, dir);
        ankle.copy(knee);
        rig.aim(joint + 2, ankle, foot, UP);
      }
    }
    rig.commit();
  };
  return it;
}

/** Two pairs of legs to a ring, in waves (`feet`); `coil` (0 to 1) rolls it into a spiral. */
function millipede() {
  const it = new Creature('millipede', JOINTS.millipede, { turn: 1.5, clear: 0.031, len: 1, stride: 0.16, pivot: 0.1 });
  const piece = PIECE.millipede;
  it.coil = 0;
  const middle = vector();
  const curled = vector();
  it.pose = function () {
    const { rig, t: time } = this;
    const coil = this.coil;
    const c = coil * coil * (3 - 2 * coil);
    this.feet.step = this.phase * 6.283;
    this.feet.wave = 0.0095 * (1 - c);
    this.trail.at(0.18, middle);
    this.spine(this.places ||= Array.from({ length: 26 }, (t, k) => k * piece), 0.11);
    for (let i = 0; i < 26; i++) {
      this.link(i, at, ax, ay, az);
      if (c > 0.001) {
        const s = i / 25;
        const angle = 13.4 * (1 - s) + this.yaw;
        const r = (0.036 + 0.088 * (1 - s) * 0 + 0.088 * s);
        curled.set(middle.x + Math.sin(angle) * r, 0, middle.z + Math.cos(angle) * r);
        curled.y = this.clear;
        at.lerp(curled, c);
        to.set(Math.cos(angle), 0, -Math.sin(angle));
        az.lerp(to, c).normalize();
        ax.crossVectors(ay, az).normalize();
        ay.crossVectors(az, ax);
      }
      if (i < 3) {
        at.addScaledVector(ax, Math.sin(time * 1.6) * 0.008 * (3 - i) / 3 * (1 - c));
      }
      rig.set(i, at, ax, ay, az);
      if (!i) {
        this.head.copy(at);
        for (let j = 0; j < 2; j++) {
          const side = j ? 1 : -1;
          from.copy(at).addScaledVector(ax, side * 0.01).addScaledVector(az, 0.016).addScaledVector(ay, 0.006);
          to.copy(from).addScaledVector(az, 1).addScaledVector(ax, side * (0.7 + 0.25 * Math.sin(time * 5 + j * 2))).addScaledVector(ay, -0.15 + 0.4 * Math.sin(time * 6.3 + j * 3));
          rig.aim(26 + j, from, to, UP);
        }
      }
    }
    rig.commit();
  };
  return it;
}

/** Waits under the surface, its legs rowing; `strike` (0 to 1) throws its front legs out. */
function waterScorpion() {
  const it = new Creature('waterScorpion', JOINTS.waterScorpion, { turn: 1.8, clear: 0, len: 1, stride: 0.5, pivot: 1 });
  it.strike = 0;
  it.depth = -0.1;
  it.ground = function () {
    return this.depth;
  };
  it.pose = function () {
    const { rig, t: time } = this;
    const strike = this.strike;
    const drift = Math.sin(time * 0.9) * 0.012;
    at.copy(this.pos);
    at.y += drift + strike * 0.13;
    az.set(Math.sin(this.yaw), 0.12 + strike * 0.35, Math.cos(this.yaw)).normalize();
    at.addScaledVector(az, strike * 0.28);
    ax.crossVectors(UP, az).normalize();
    ay.crossVectors(az, ax);
    rig.set(0, at, ax, ay, az);
    this.head.copy(at).addScaledVector(az, 0.3);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      from.copy(at).addScaledVector(ax, side * 0.06).addScaledVector(az, 0.19);
      const spread = 0.95 - strike * 0.75;
      const high = 0.25 + 0.06 * Math.sin(time * 1.2 + i) - strike * 0.15;
      to.copy(from).addScaledVector(az, Math.cos(spread)).addScaledVector(ax, side * Math.sin(spread)).addScaledVector(ay, high);
      rig.aim(1 + i * 2, from, to, UP);
      dir.subVectors(to, from).normalize();
      from.addScaledVector(dir, WATER_SCORPION.a * 0.97);
      const fold = -2.35 + strike * 2;
      to.copy(from).addScaledVector(az, Math.cos(spread + fold)).addScaledVector(ax, side * Math.sin(spread + fold)).addScaledVector(ay, 0.1);
      rig.aim(2 + i * 2, from, to, UP);
    }
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 1 : -1;
      const way = i > 1 ? -1 : 1;
      const sweep = Math.sin(time * 1.6 + i * 1.7) * 0.15;
      from.copy(at).addScaledVector(ax, side * 0.12).addScaledVector(az, 0.06 - (i > 1 ? 0.16 : 0));
      to.copy(from).addScaledVector(ax, side).addScaledVector(az, way * 0.45 + sweep).addScaledVector(ay, 0.25);
      rig.aim(5 + i * 2, from, to, UP);
      dir.subVectors(to, from).normalize();
      from.addScaledVector(dir, 0.188);
      to.copy(from).addScaledVector(ax, side * 0.7).addScaledVector(az, way * 0.7 + sweep * 2).addScaledVector(ay, -0.7);
      rig.aim(6 + i * 2, from, to, UP);
    }
    rig.commit();
  };
  return it;
}

/** Swims, the body in waves from the front to the back. */
function leech() {
  const it = new Creature('leech', JOINTS.leech, { turn: 1.2, clear: 0, len: 1, stride: 0.7 });
  const piece = PIECE.leech;
  it.depth = -0.1;
  it.ground = function () {
    return this.depth;
  };
  it.pose = function () {
    const { rig, t: time } = this;
    for (let i = 0; i < 22; i++) {
      this.trail.at(i * piece, at);
      this.trail.at(Math.max(0, i - 1) * piece, before);
      this.trail.at((i + 1) * piece, after);
      const high = (t) => this.depth + Math.sin(time * 5 - t * 0.42) * 0.045 * (0.3 + t / 22);
      at.y = high(i);
      before.y = high(i - 1);
      after.y = high(i + 1);
      if (!i) {
        before.x += Math.sin(this.yaw) * piece;
        before.z += Math.cos(this.yaw) * piece;
      }
      az.subVectors(before, after).normalize();
      ax.crossVectors(UP, az).normalize();
      ay.crossVectors(az, ax);
      rig.set(i, at, ax, ay, az);
      if (!i) {
        this.head.copy(at);
      }
    }
    rig.commit();
  };
  return it;
}

/** Twenty-one pairs of legs in a wave that runs along the body; the feelers never rest; `lift` (0 to 1) raises its front. */
function speleorex() {
  const it = new Creature('speleorex', JOINTS.speleorex, { turn: 4.2, clear: 0.027, len: 1.05, stride: 0.15, pivot: 0.15 });
  const hip = vector();
  const foot = vector();
  const x2 = vector();
  const y2 = vector();
  const z2 = vector();
  const body = vector();
  const laid = SPELEOREX;
  for (let i = 0; i < 42; i++) {
    it.legs.push({});
  }
  it.lift = 0;
  it.antW = 1;
  it.pose = function (dt) {
    const { rig, t: time } = this;
    const lift = this.lift;
    this.spine(laid.at, 0.1);
    for (let i = 0; i <= 21; i++) {
      this.link(i, at, ax, ay, az);
      const up = i < 5 ? lift * 0.055 * ((5 - i) / 5) ** 1.6 : 0;
      at.y += up + Math.sin(this.phase * 6.28 - i * 0.8) * 0.0016 * this.walk;
      at.addScaledVector(ax, Math.sin(this.phase * 6.28 - i * 0.55) * 0.0045 * this.walk);
      if (i < 5 && lift) {
        az.addScaledVector(ay, lift * 0.22).normalize();
        ay.crossVectors(az, ax);
      }
      rig.set(i, at, ax, ay, az);
      x2.copy(ax);
      y2.copy(ay);
      z2.copy(az);
      body.copy(at);
      if (!i) {
        this.head.copy(at).addScaledVector(az, 0.01);
        this.antennae(rig, 1, body, x2, y2, z2, time);
      } else {
        for (let j = 0; j < 2; j++) {
          const side = j ? 1 : -1;
          const last = i === 21;
          const joint = laid.legBone(i, j);
          const long = last ? 1.75 : 0.92 + 0.2 * i / 21;
          const wide = laid.w(i);
          hip.copy(body).addScaledVector(x2, side * wide * 0.72).addScaledVector(y2, -0.004).addScaledVector(z2, -laid.dl * 0.5);
          if (last) {
            to.copy(hip).addScaledVector(z2, -0.13).addScaledVector(x2, side * (0.045 + 0.01 * Math.sin(time * 1.4 + j)));
            to.y = (0.012 + 0.01 * Math.sin(time * 1.1 + j * 2));
            foot.copy(to);
          } else {
            to.copy(hip).addScaledVector(x2, side * 0.066).addScaledVector(z2, 0.012 - 0.026 * i / 21);
            to.y = 0;
            foot.copy(this.foot(this.legs[(i - 1) * 2 + j], to, this.phase - i * 0.115 + j * 0.5, 0.017, dt));
            if (i < 4) {
              foot.y += up * 0.8;
            }
          }
          dir.copy(UP).addScaledVector(x2, side * 0.35);
          this.ik(joint, joint + 1, hip, foot, laid.legA * long, laid.legB * long, dir);
        }
      }
    }
    rig.commit();
  };
  it.antennae = function (rig, size, head, x, y, z, time) {
    const joints = laid.antB;
    const piece = laid.ant / joints;
    const pace = this.antW;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      from.copy(head).addScaledVector(x, side * 0.013).addScaledVector(y, 0.006).addScaledVector(z, 0.004);
      for (let j = 0; j < joints; j++) {
        const s = j / joints;
        const spread = 0.55 + s * (0.35 + 0.35 * Math.sin(time * 2.1 * pace + i * 2.4 - s * 2.2)) + 0.22 * Math.sin(time * 3.4 * pace + i * 1.7 - s * 3);
        const high = 0.42 - s * 0.95 + 0.3 * Math.sin(time * 2.9 * pace + i * 2.9 - s * 2.6);
        to.copy(z).multiplyScalar(Math.cos(spread) * Math.cos(high)).addScaledVector(x, side * Math.sin(spread) * Math.cos(high) - this.turning * 0.05 * s).addScaledVector(y, Math.sin(high)).normalize().multiplyScalar(piece).add(from);
        const low = 0.003;
        if (to.y < low) {
          to.y = low;
        }
        rig.aim(laid.antBone(i) + j, from, to, UP);
        from.copy(to);
      }
      const bite = this.bite;
      const fang = laid.fangBone(i);
      from.copy(head).addScaledVector(x, side * 0.02).addScaledVector(y, -0.009).addScaledVector(z, -0.03);
      to.copy(from).addScaledVector(z, 0.8).addScaledVector(x, side * (0.35 + bite * 0.9));
      rig.aim(fang, from, to, UP);
      dir.subVectors(to, from).normalize();
      from.addScaledVector(dir, 0.029);
      to.copy(from).addScaledVector(z, 1).addScaledVector(x, -side * (0.55 - bite * 1.2));
      rig.aim(fang + 1, from, to, UP);
    }
  };
  return it;
}

/** Each animal, by its name here: a function that makes one. */
export const MOVES = {
  bacterium, nematode, rotifer, copepod, springtail, snail, pseudoscorpion, beetle, dipluran,
  amphipod, flatworm, woodlouse, spider, millipede, waterScorpion, leech, speleorex,
};
