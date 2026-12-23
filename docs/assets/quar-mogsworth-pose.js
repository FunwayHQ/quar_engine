/* How Mogsworth stands: from where his body, his feet and his head are to a place and a turn for each bone. No Three.js here. */
import { mouthAt } from './quar-mogsworth-voice.js?v=7d02315182';
import { seeded } from './quar-mogsworth-life.js?v=7d02315182';
import { BONES, BONE, FLESH, REST, STANDS, TAIL, eyeAxes, restOf } from './quar-mogsworth-body.js?v=7d02315182';

// Vectors and turns ([x, y, z, w]).
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const long = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const l = long(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const turn = (q, v) => {
  const t = times(cross(q, v), 2);
  return add(add(v, times(t, q[3])), cross(q, t));
};
export const about = (axis, a) => [...times(axis, Math.sin(a / 2)), Math.cos(a / 2)];
const X = [1, 0, 0]; const Y = [0, 1, 0]; const Z = [0, 0, 1];
/** Nose down by `pitch`, to his left by `yaw`, over to his right by `roll`. */
export const euler = (pitch = 0, yaw = 0, roll = 0) => qmul(qmul(about(Y, yaw), about(X, pitch)), about(Z, roll));
const fromBasis = (x, y, z) => {
  const t = x[0] + y[1] + z[2];
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  else if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  else if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  else { const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; }
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
};
const mid = (a, b, t) => {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const q = a.map((v, i) => v * (1 - t) + b[i] * t * (d < 0 ? -1 : 1));
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
};
/** The turn that takes a bone's way and its joint's hinge at rest to where they are now. (The hinge, not which way it bends: folded right up, a thigh points the way its knee bends.) */
const frame = (way, hinge) => {
  const y = unit(way);
  const x = unit(sub(hinge, times(y, dot(hinge, y))));
  return fromBasis(x, y, cross(x, y));
};
const back = (q) => [-q[0], -q[1], -q[2], q[3]];
const swing = (way, hinge, way2, hinge2) => qmul(frame(way2, hinge2), back(frame(way, hinge)));

const mirrored = (p, side) => [p[0] * side, p[1], p[2]];

/**
 * Two bones from `from` to `to`, bending about a hinge: where the joint between them is.
 * (By its hinge and not by the way it bends: a leg folded right up, or stretched out behind, has no such way of its own.)
 * `down` is the way it hangs, for a leg folded so far that its ends nearly meet.
 */
function joint(from, to, a, b, hinge, down, splay = 0) {
  const way = sub(to, from);
  const far = Math.max(Math.abs(a - b) * 1.02 + 0.002, Math.min(long(way), (a + b) * 0.9985));
  const d = unit(add(way, times(down, Math.max(0, 0.03 - long(way)))));
  const along = (a * a - b * b + far * far) / (2 * far);
  const off = Math.sqrt(Math.max(0, a * a - along * along));
  const h0 = unit(sub(hinge, times(d, dot(hinge, d))));
  const h = splay ? add(times(h0, Math.cos(splay)), times(cross(d, h0), Math.sin(splay))) : h0;
  return { at: add(add(from, times(d, along)), times(cross(h, d), off)), end: add(from, times(d, far)), hinge: h };
}

/** What each eye's lids turn about: across the eye, from corner to corner. */
const LID = [1, -1].map((side) => { const { up, look } = eyeAxes(side); return unit(cross(up, look)); });

const LEGS = {
  fore: { top: 'scap', upper: 'hum', lower: 'rad', foot: 'paw', toe: 'toe', hinge: [1, 0, 0], hung: 'chest' },
  hind: { upper: 'fem', lower: 'tib', foot: 'met', toe: 'toeH', hinge: [-1, 0, 0.12], hung: 'pelvis' },
};
/** A pose at rest: standing square. Everything a pose may say. */
export const stand = () => ({
  at: [0, 0, 0], turn: [0, 0, 0],                       // his middle: moved, and pitch, yaw, roll
  spine: { chest: 0, loin: 0, chestSide: 0, loinSide: 0, twist: 0 },
  neck: { pitch: 0, side: 0 }, head: { pitch: 0, yaw: 0, roll: 0 }, jaw: 0,
  feet: { foreL: foot(), foreR: foot(), hindL: foot(), hindR: foot() },
  tail: Array.from({ length: TAIL.bones }, () => [0, 0]),
  ears: [0, 0, 0, 0],                                   // each: turned out, laid back (left, right)
  lids: [0, 0], breath: 0,
});
/** A foot: where its ball is, from where it is at rest; its heel up; turned out; its toes' lean; and how far its elbow or knee is swung outward about the leg. */
export function foot(at = [0, 0, 0], heel = 0, out = 0, toes = 0, splay = 0) { return { at, heel, out, toes, splay }; }

/** The flesh of his trunk, to tell an elbow beside it from one in it. */
const TRUNK = FLESH.filter((o) => ['chest', 'thorax', 'lumbar'].some((n) => o.bones[0] === BONE[n]) && o.a[0] === 0);
/** How far a place in his chest's axes (as at rest) is out of his trunk: under 0 inside. */
function clearOf([x, y, z]) {
  let least = 1;
  for (const o of TRUNK) {
    const dy = o.b[1] - o.a[1]; const dz = o.b[2] - o.a[2]; const l = Math.hypot(dy, dz);
    const t = Math.max(0, Math.min(1, ((y - o.a[1]) * dy + (z - o.a[2]) * dz) / (l * l)));
    least = Math.min(least, (Math.hypot(x / o.sx, y - o.a[1] - dy * t, z - o.a[2] - dz * t) - (o.ra + (o.rb - o.ra) * t)) * o.sx);
  }
  return least;
}
/** An elbow is 13 mm thick: well out of him it is left there, else it is drawn right in. */
const tucked = (clear) => (clear >= 0.012 ? clear : clear <= -0.02 ? clear : lerp(-0.02, 0.012, wave((clear - 0.002) / 0.01)));
/** A place and a turn for each bone (in `BONES`' order), in his own axes. */
export function solve(pose) {
  const out = new Array(BONES.length);
  const put = (name, at, q) => { out[BONE[name]] = { at, turn: q }; };
  const { spine } = pose;
  const q0 = euler(...pose.turn);
  const middle = add(REST.thorax, pose.at);
  put('thorax', middle, q0);
  // Forward: the chest, the neck, the head.
  const qc = qmul(q0, euler(spine.chest, spine.chestSide, spine.twist * 0.5));
  const chest = add(middle, turn(q0, sub(REST.chest, REST.thorax)));
  put('chest', chest, qc);
  const n1 = add(chest, turn(qc, sub(REST.neck, REST.chest)));
  const qn = qmul(qc, euler(pose.neck.pitch * 0.55, pose.neck.side * 0.5));
  put('neck', n1, qn);
  const n2 = add(n1, turn(qn, sub(REST.neck2, REST.neck)));
  const qn2 = qmul(qc, euler(pose.neck.pitch, pose.neck.side));
  put('neck2', n2, qn2);
  const h = add(n2, turn(qn2, sub(REST.head, REST.neck2)));
  const qh = euler(pose.head.pitch, pose.head.yaw, pose.head.roll);
  put('head', h, qh);
  const onHead = (name, q) => put(name, add(h, turn(qh, sub(restOf(name), REST.head))), qmul(qh, q));
  // (Shut, his chin is drawn up under his lip.)
  onHead('jaw', about(X, pose.jaw - 0.075));
  onHead('earL', qmul(about(Y, pose.ears[0]), about(X, -pose.ears[1])));
  onHead('earR', qmul(about(Y, -pose.ears[2]), about(X, -pose.ears[3])));
  for (const [i, s] of [[0, 'L'], [1, 'R']]) {
    onHead(`lidU${s}`, about(LID[i], pose.lids[i] * 1.1));
    onHead(`lidD${s}`, about(LID[i], -pose.lids[i] * 0.4));
  }
  // Backward: the loins, the pelvis, the tail.
  const ql = qmul(q0, euler(spine.loin * 0.5, spine.loinSide * 0.5));
  const lumbar = add(middle, turn(ql, sub(REST.lumbar, REST.thorax)));
  put('lumbar', lumbar, ql);
  const qp = qmul(q0, euler(spine.loin, spine.loinSide, -spine.twist * 0.5));
  const pelvis = add(lumbar, turn(qp, sub(REST.pelvis, REST.lumbar)));
  put('pelvis', pelvis, qp);
  let at = add(pelvis, turn(qp, sub(restOf('tail0'), REST.pelvis)));
  let qt = qp;
  for (let i = 0; i < TAIL.bones; i += 1) {
    const [p, y] = pose.tail[i];
    qt = qmul(qt, euler(p, y));
    put(`tail${i}`, at, qt);
    at = add(at, turn(qt, [0, 0, -TAIL.step]));
  }
  // The legs.
  for (const [name, leg] of Object.entries(LEGS)) for (const side of [1, -1]) {
    const s = side > 0 ? 'L' : 'R';
    const f = pose.feet[`${name}${s}`];
    const R = (n) => mirrored(REST[n], side);
    const toe = add(mirrored(STANDS[leg.toe], side), f.at);
    const qf = euler(0, f.out * side);
    const qFoot = qmul(qf, about(X, f.heel));
    const ankle = add(toe, turn(qFoot, sub(R(leg.foot), R(leg.toe))));
    const hung = out[BONE[leg.hung]];
    let top = add(hung.at, turn(hung.turn, sub(R(leg.upper), REST[leg.hung])));
    let qTop = hung.turn;
    if (leg.top) {
      // The shoulder blade slides and swings on the ribs with the leg under it.
      const blade = add(hung.at, turn(hung.turn, sub(R(leg.top), REST[leg.hung])));
      const reach = turn(back(hung.turn), sub(ankle, top));
      const rest = sub(R(leg.foot), R(leg.upper));
      const a = Math.max(-0.5, Math.min(0.5, -(reach[2] - rest[2]) * 2.4));
      const rise = Math.max(-0.012, Math.min(0.022, (reach[1] - rest[1]) * 0.42));
      qTop = qmul(hung.turn, about(X, a));
      const lifted = add(blade, turn(hung.turn, [0, rise, 0]));
      put(`${leg.top}${s}`, lifted, qTop);
      top = add(lifted, turn(qTop, sub(R(leg.upper), R(leg.top))));
    }
    const a = long(sub(REST[leg.lower], REST[leg.upper]));
    const b = long(sub(REST[leg.foot], REST[leg.lower]));
    // (The hinge lies across him: the same way for both sides, but for the splay of his knees.)
    const across = [leg.hinge[0], leg.hinge[1], leg.hinge[2] * side];
    const DOWN = [0, -1, 0];
    const hinge = turn(qmul(hung.turn, qf), across);
    let bent = joint(top, ankle, a, b, hinge, DOWN, (f.splay ?? 0) * side);
    if (name === 'fore') {
      // Folded up beside his ribs, an elbow is drawn in under his skin: half
      // in and half out of it, it showed as a crescent sliding along his side.
      const seen = (one) => { const e = add(turn(back(hung.turn), sub(one.at, hung.at)), REST.chest); return [clearOf(e), e[1] - REST.rad[1], e[2]]; };
      const [clear, lift, at] = seen(bent);
      const wanted = lerp(clear, tucked(clear), wave((lift - 0.012) / 0.02) * wave((0.115 - at) / 0.02));
      if (wanted < clear - 1e-4) {
        // Swung in no further than it takes, and never past the middle of him.
        let least = clear; let turned = 0;
        for (let swung = 0.1; swung < 1.15; swung += 0.1) {
          const [now] = seen(joint(top, ankle, a, b, hinge, DOWN, ((f.splay ?? 0) - swung) * side));
          if (now >= least) break;
          turned = now > wanted ? swung : swung - 0.1 * (wanted - now) / (least - now);
          least = now;
          if (now <= wanted) break;
        }
        bent = joint(top, ankle, a, b, hinge, DOWN, ((f.splay ?? 0) - turned) * side);
      }
    }
    const restHinge = joint(R(leg.upper), R(leg.foot), a, b, across, DOWN).hinge;
    const qUpper = swing(sub(R(leg.lower), R(leg.upper)), restHinge, sub(bent.at, top), bent.hinge);
    put(`${leg.upper}${s}`, top, qUpper);
    // The haunch goes half way with the thigh.
    if (name === 'hind') put(`haunch${s}`, top, mid(hung.turn, qUpper, 0.5));
    put(`${leg.lower}${s}`, bent.at, swing(sub(R(leg.foot), R(leg.lower)), restHinge, sub(bent.end, bent.at), bent.hinge));
    // (Out of reach, the foot goes with the leg.)
    const slip = sub(bent.end, ankle);
    put(`${leg.foot}${s}`, bent.end, qFoot);
    put(`${leg.toe}${s}`, add(toe, slip), qmul(qf, about(X, f.toes)));
  }
  return out;
}

const wave = (t) => { const s = Math.max(0, Math.min(1, t)); return s * s * (3 - 2 * s); };
/** A tail's bends from its root to its tip: down (or up) at the root, curling back the other way. */
export const tail = (root, curl, side = 0) => Array.from({ length: TAIL.bones }, (_, i) => {
  const t = i / (TAIL.bones - 1);
  return [i === 0 ? root * 0.6 : i === 1 ? root * 0.4 : curl * (0.05 + 0.3 * t), side * (0.1 + 0.25 * t)];
});

/** Standing at ease, looking ahead. */
export function atEase() {
  const p = stand();
  p.neck.pitch = 0.34;
  p.head.pitch = 0.1;
  p.tail = tail(-1.0, 0.62);
  return p;
}

/** Sitting up, his tail round his feet. */
export function sit() {
  const p = stand();
  p.at = [0, -0.073, 0.006];
  p.turn = [-0.72, 0, 0];
  p.spine.chest = -0.12; p.spine.loin = 0.02;
  p.neck.pitch = 0.78; p.head.pitch = 0.04;
  for (const s of ['L', 'R']) {
    const side = s === 'L' ? 1 : -1;
    p.feet[`fore${s}`] = foot([-0.011 * side, 0, 0.006], 0.05, 0.05);
    p.feet[`hind${s}`] = foot([0.018 * side, 0, 0.1], -0.98, 0.12);
  }
  p.tail = Array.from({ length: TAIL.bones }, (_, i) => (i === 0 ? [0.4, 0.3] : i === 1 ? [0.26, 0.42] : [0, i < 7 ? 0.42 : 0.2]));
  return p;
}

/** Walking on the spot, `phase` through a stride (0 to 1): each foot in turn, hind then fore on a side. */
export function walk(phase, { stride = 0.3, lift = 0.026, duty = 0.64 } = {}) {
  const p = atEase();
  const two = Math.PI * 2;
  const span = stride * duty;
  const step = (offset, fore) => {
    const t = (((phase + offset) % 1) + 1) % 1;
    const mid = fore ? 0.012 : 0.004;
    if (t < duty) {
      const s = t / duty;
      const late = wave((s - 0.62) / 0.38);
      return foot([0, 0.005 * late, mid + span * (0.5 - s)], (fore ? 0.62 : 0.55) * late - (fore ? 0.25 : 0.1) * wave(1 - s * 5), 0, 0.45 * late);
    }
    const s = (t - duty) / (1 - duty);
    const up = Math.sin(Math.PI * Math.min(1, s * 1.02)) ** 0.85;
    const heel = fore ? 0.62 * (1 - wave(s * 1.2)) + 1.25 * Math.sin(Math.PI * Math.min(1, s * 1.15)) ** 1.5 - 0.25 * wave((s - 0.75) * 4) : 0.55 * (1 - wave(s)) + 0.45 * Math.sin(Math.PI * s) - 0.1 * wave((s - 0.8) * 5);
    return foot([fore ? 0 : 0, lift * (fore ? 1.15 : 1) * up, mid + span * (-0.5 + wave(s))], heel, 0, 0.45 * (1 - wave(s * 1.4)) + 0.35 * up);
  };
  p.feet.hindL = step(0, false); p.feet.foreL = step(-0.22, true);
  p.feet.hindR = step(0.5, false); p.feet.foreR = step(0.28, true);
  for (const f of Object.values(p.feet)) f.at[0] = 0;
  p.feet.foreL.at[0] = -0.012; p.feet.foreR.at[0] = 0.012; p.feet.hindL.at[0] = -0.009; p.feet.hindR.at[0] = 0.009;
  const a = two * phase;
  p.at = [0.0035 * Math.sin(a + 0.6), -0.006 + 0.0028 * Math.cos(2 * a + 0.5), 0];
  p.turn = [0.012 * Math.sin(2 * a), 0, 0.03 * Math.sin(a + 0.4)];
  p.spine.loinSide = 0.09 * Math.sin(a + 0.2); p.spine.chestSide = 0.05 * Math.sin(a - 0.7);
  p.spine.twist = 0.07 * Math.sin(a + 0.9);
  p.neck.side = -0.05 * Math.sin(a - 0.7); p.neck.pitch = 0.42 + 0.025 * Math.sin(2 * a + 1);
  p.tail = tail(-0.75, 0.5, 0.35 * Math.sin(a - 0.8));
  return p;
}

/* What Mogsworth's body does for each thing his life has him do: a pose for the moment, eased from the last, with his gaze, ears, tail, eyes and mouth over it. No Three.js here. */

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t) => { const s = clamp(t); return s * s * (3 - 2 * s); };
const lerp = (a, b, t) => a + (b - a) * t;
const TWO = Math.PI * 2;
const FEET = ['foreL', 'foreR', 'hindL', 'hindR'];
const sides = (fn) => { fn('L', 1); fn('R', -1); };

/** One pose part way to another. */
export function mix(a, b, t) {
  if (Array.isArray(a)) return a.map((v, i) => mix(v, b[i], t));
  if (typeof a === 'object') { const o = {}; for (const k of Object.keys(a)) o[k] = mix(a[k], b[k], t); return o; }
  return a + (b - a) * t;
}
/** His body held with his hips at a height and a place, his back sloping up by `rise` (radians) towards his chest. */
const slope = (p, rise, hip, z) => { p.turn = [-rise, 0, 0]; p.at = [0, hip + 0.127 * Math.sin(rise) - 0.232, z + 0.127 * Math.cos(rise) - 0.015]; };

const POSES = {
  stand: () => atEase(),
  sit: () => sit(),
  /** Paws tucked under, elbows on the floor. */
  loaf() {
    const p = stand();
    p.at = [0, -0.131, 0]; p.turn = [-0.05, 0, 0]; p.spine.loin = -0.03;
    p.neck.pitch = -0.2; p.head.pitch = 0.08;
    sides((s, side) => { p.feet[`fore${s}`] = foot([-0.008 * side, -0.002, 0.052 + side * 0.006], -0.95, -0.12); p.feet[`hind${s}`] = foot([0.02 * side, -0.002, 0.046], -0.98, 0.2); });
    p.tail = Array.from({ length: TAIL.bones }, (_, i) => (i === 0 ? [-0.32, 0.35] : i === 1 ? [0.14, 0.45] : [0.02, i < 7 ? 0.4 : 0.2]));
    return p;
  },
  /** Curled round on himself, his chin on his paws and his tail over his nose. */
  sleep() {
    const p = POSES.loaf();
    p.at = [0, -0.124, 0]; p.turn = [-0.02, 0, 0.0];
    p.spine.chestSide = 0.62; p.spine.loinSide = -0.72; p.neck.side = 0.85; p.neck.pitch = 0.9; p.head = { pitch: 0.2, yaw: 1.75, roll: -0.3 };
    p.feet.foreL = foot([0.035, 0, -0.01], -0.95, 0.9); p.feet.foreR = foot([0.062, 0, -0.055], -0.95, -0.7, 0, 0.9);
    p.feet.hindL = foot([0.055, 0, 0.075], -0.98, 0.35); p.feet.hindR = foot([0.06, 0, 0.035], -0.98, -0.45);
    p.lids = [1, 1]; p.ears = [0.15, 0.2, 0.15, 0.2];
    p.tail = Array.from({ length: TAIL.bones }, (_, i) => (i === 0 ? [-0.3, -0.62] : i === 1 ? [0.16, -0.62] : [0.015, -0.42]));
    return p;
  },
  /** Head down to a bowl, elbows out. */
  eat(t) {
    const p = stand(); const nod = Math.sin(t * TWO * 2.35);
    p.at = [0, -0.062, 0.012]; p.turn = [0.13, 0, 0];
    p.neck.pitch = 1.28 + 0.03 * nod; p.head.pitch = 0.98 + 0.05 * nod; p.head.roll = 0.1 * Math.sin(t * 1.3); p.jaw = 0.13 + 0.13 * Math.sin(t * TWO * 2.35 + 1);
    p.lids = [0.45, 0.45]; p.tail = tail(-1.05, 0.62, 0.12 * Math.sin(t * 0.9));
    return p;
  },
  sniff(t) { const p = POSES.eat(0); p.neck.pitch = 1.05; p.head.pitch = 0.7 + 0.03 * Math.sin(t * TWO * 3); p.jaw = 0; p.lids = [0.1, 0.1]; return p; },
  /** Down on his haunches, looking at nothing in particular. */
  squat(t) {
    const p = stand(); slope(p, 0.42, 0.104, -0.082); const strain = 0.5 + 0.5 * Math.sin(t * 1.9);
    p.at[1] -= 0.004 * strain; p.spine.loin = -0.24 - 0.05 * strain; p.neck.pitch = 0.42; p.head.pitch = 0.05; p.lids = [0.25 + 0.2 * strain, 0.25 + 0.2 * strain]; p.ears = [0.2, 0.12, 0.2, 0.12];
    sides((s, side) => { p.feet[`fore${s}`] = foot([-0.006 * side, 0, -0.012]); p.feet[`hind${s}`] = foot([0.02 * side, 0, 0.108], -0.8, 0.28); });
    p.tail = tail(0.95, -0.32); return p;
  },
  /** One paw, then the other, raking back. */
  dig(t) {
    const p = atEase(); const a = t * TWO * 1.4;
    p.at = [0, -0.02, 0.004]; p.turn = [0.1, 0, 0.02 * Math.sin(a)]; p.neck.pitch = 0.98; p.head.pitch = 0.72;
    sides((s, side) => { const b = a + (side > 0 ? 0 : Math.PI); p.feet[`fore${s}`] = foot([-0.008 * side, 0.032 * Math.max(0, Math.sin(b)), 0.022 + 0.048 * Math.cos(b)], 0.35 * Math.max(0, -Math.cos(b)) + 0.4 * Math.max(0, Math.sin(b))); });
    p.tail = tail(-0.5, 0.45); return p;
  },
  /** Up on his hind legs, his paws on an edge `y` high and 20 cm ahead. */
  paws(t, { y = 0.42 } = {}) {
    const p = stand(); const hip = lerp(0.215, 0.246, clamp((y - 0.26) / 0.2)); const rise = Math.asin(clamp((Math.min(0.46, y + 0.06) - hip) / 0.2, 0.2, 0.97));
    // His shoulders stay this side of the edge, further off where it is high; his elbows go out to either side of it.
    const high = clamp((y - 0.4) / 0.14); const z = lerp(0.146, 0.118, high) - 0.229 * Math.cos(rise) - 0.054 * Math.sin(rise); slope(p, rise, hip, z);
    p.spine.loin = 0.12; p.spine.chest = 0.1; p.neck.pitch = 0.62 * rise; p.head.pitch = 0.12 + 0.04 * Math.sin(t * 0.7) - 0.25 * high;
    sides((s, side) => { p.feet[`fore${s}`] = foot([-0.004 * side, y + 0.004, 0.142 + (side > 0 ? 0.006 : 0)], 0.12 + 0.3 * high, 0, 0, 0.5 + 0.7 * high); p.feet[`hind${s}`] = foot([0.004 * side, 0, z + 0.085 + side * 0.008], -0.12); });
    p.tail = tail(-0.05, 0.3, 0.25 * Math.sin(t * 1.5)); p.ears = [-0.1, 0, -0.1, 0]; return p;
  },
  /** The same against a wall, raking it. */
  scratch(t) {
    const p = stand(); const rise = 1.0; slope(p, rise, 0.224, -0.062); const a = t * TWO * 1.14;
    p.at[1] += 0.004 * Math.sin(2 * a); p.turn[2] = 0.05 * Math.sin(a); p.spine.chest = -0.1; p.spine.loin = 0.16; p.neck.pitch = 0.5; p.head.pitch = -0.12; p.ears = [0.25, 0.3, 0.25, 0.3]; p.lids = [0.15, 0.15];
    sides((s, side) => {
      const b = a + (side > 0 ? 0 : Math.PI); const pull = 0.5 + 0.5 * Math.cos(b);
      // Down with his claws in, up again a little clear of the wall.
      p.feet[`fore${s}`] = foot([-0.004 * side, 0.425 + 0.075 * pull, 0.089 - 0.022 * Math.max(0, -Math.sin(b))], -2.05, 0, -1.4, 1.15); p.feet[`hind${s}`] = foot([0.006 * side, 0, 0.012 + side * 0.012]);
    });
    p.tail = tail(0.3, 0.35, 0.3 * Math.sin(t * 2.4)); return p;
  },
  /** Sitting, licking a paw and drawing it over his face. */
  wash(t) {
    const p = sit(); const round = (t % 4.2) / 4.2; const lick = round < 0.62; const over = lick ? 0 : Math.sin(Math.PI * (round - 0.62) / 0.38); const l = lick ? Math.sin(t * TWO * 1.9) : 0;
    p.neck.pitch = 1.02 + 0.05 * l; p.head = { pitch: 0.55 + 0.1 * l - 0.12 * over, yaw: 0.22, roll: -0.12 - 0.22 * over }; p.jaw = lick ? 0.12 + 0.09 * l : 0; p.lids = [0.55 + 0.45 * over, 0.45 + 0.2 * over];
    p.feet.foreL = foot([-0.02 + 0.012 * over, 0.212 + 0.009 * l + 0.05 * over, 0.092 - 0.012 * over], -1.75 - 0.25 * over, -0.3); return p;
  },
  /** Elbows down, rump up, and a yawn. */
  stretch(t) {
    const s = Math.sin(Math.PI * clamp(t / 2.4)); const p = atEase(); const q = stand();
    q.at = [0, -0.066, -0.03]; q.turn = [0.42, 0, 0]; q.spine.chest = 0.16; q.spine.loin = 0.1; q.neck.pitch = -0.55; q.head.pitch = -0.28; q.jaw = 0.62 * ease((t - 0.5) / 0.5) * ease((1.9 - t) / 0.5); q.lids = [0.9, 0.9]; q.ears = [0.3, 0.45, 0.3, 0.45];
    sides((f, side) => { q.feet[`fore${f}`] = foot([-0.004 * side, 0, 0.115 + side * 0.01], -0.5); q.feet[`hind${f}`] = foot([0, 0, -0.012]); }); q.tail = tail(0.75, -0.2);
    return mix(p, q, ease(s * 1.25));
  },
  /** Sinking back on his haunches before a jump. */
  gather(t) {
    const p = stand(); const w = Math.sin(t * TWO * 3.2) * clamp(t * 3) * 0.06; slope(p, 0.34, 0.118, -0.095); p.at[1] -= 0.012 * ease(t / 0.4); p.spine.loinSide = w; p.neck.pitch = 0.05; p.head.pitch = -0.42;
    sides((s, side) => { p.feet[`fore${s}`] = foot([-0.006 * side, 0, -0.012]); p.feet[`hind${s}`] = foot([0.008 * side, 0, 0.044], -0.45, 0.1); });
    p.tail = tail(0.12, 0.1, 0.25 * Math.sin(t * 9)); p.ears = [-0.12, 0, -0.12, 0]; return p;
  },
  jump(t, { seconds = 0.5, up = 0.4 } = {}) {
    const s = clamp(t / seconds); const climbing = up > 0; const p = stand();
    const off = ease(1 - s / 0.4); const down = ease((s - 0.55) / 0.45);
    p.turn = [climbing ? -1.05 * off - 0.35 * (1 - off) * (1 - down) - 0.05 * down : 0.32 * off + 0.62 * (1 - off), 0, 0]; p.at = [0, 0.012, 0.01];
    p.spine.loin = -0.3 * (1 - off) * (climbing ? 1 : 0.4); p.neck.pitch = climbing ? 0.2 + 0.4 * off : -0.3; p.head.pitch = climbing ? -0.3 * off : 0.32;
    sides((f, side) => {
      p.feet[`fore${f}`] = climbing ? foot([-0.01 * side, 0.135 * off + 0.09 * (1 - off) * (1 - down) + 0.012, 0.045 + 0.055 * down], 1.1 * (1 - down)) : foot([-0.012 * side, -0.03, 0.09], 0.35 * (1 - down));
      p.feet[`hind${f}`] = climbing ? foot([0, lerp(-0.012, 0.05, 1 - off) * (1 - down * 0.8), lerp(-0.1, 0.055, 1 - off)], 0.95 * off - 0.3 * (1 - off)) : foot([0, 0.075 + 0.03 * down, lerp(-0.11, 0.03, down)], 0.8 * (1 - down));
    });
    p.tail = tail(climbing ? -0.3 : 0.7, climbing ? 0.1 : -0.15); return p;
  },
  landed(t, { hard = 0.3 } = {}) {
    const give = Math.exp(-t * 9) * clamp(hard > 0 ? 0.45 + hard : 0.4); const p = atEase(); p.at = [0, -0.085 * give, 0.012 * give]; p.turn = [(hard > 0 ? 0.3 : -0.1) * give, 0, 0]; p.neck.pitch = 0.34 - 0.2 * give; return p;
  },
  /** Flat to the floor, then his hindquarters wriggle. */
  stalk(t) {
    const p = stand(); const w = ease((t - 0.4) / 0.4) * Math.sin(t * TWO * 2.6); p.at = [0.004 * w, -0.108, 0.004]; p.turn = [0.06, 0, 0]; p.spine.loinSide = 0.16 * w; p.spine.loin = 0.05; p.neck.pitch = 0.62; p.head.pitch = 0.02;
    sides((s, side) => { p.feet[`fore${s}`] = foot([0, 0, 0.022 + side * 0.014], 0.05); p.feet[`hind${s}`] = foot([0.014 * side, 0, 0.05 - side * 0.01 + 0.008 * w * side], -0.55, 0.12); });
    p.tail = Array.from({ length: TAIL.bones }, (_, i) => (i < 2 ? [-0.12, 0] : [0.02, i > 5 ? 0.35 * Math.sin(t * 8 - i * 0.5) : 0])); p.ears = [-0.18, 0, -0.18, 0]; return p;
  },
  /** Holding the toy down, and kicking at it. */
  bat(t) { const p = POSES.stalk(0); const a = t * TWO * 2.1; p.at[1] = -0.085; p.neck.pitch = 0.95; p.head.pitch = 0.62; p.jaw = 0.18; sides((s, side) => { p.feet[`fore${s}`] = foot([-0.01 * side, 0.035 * Math.max(0, Math.sin(a + (side > 0 ? 0 : Math.PI))), 0.055 + 0.02 * Math.cos(a + (side > 0 ? 0 : Math.PI))], 0.2); }); return p; },
  /** Sitting: a paw out to the cup, a push, and back. */
  tap(t) { const p = sit(); const out = Math.sin(Math.PI * clamp(t / 0.56)); p.neck.pitch = 0.92; p.head.pitch = 0.38; p.turn[2] = -0.06 * out; p.feet.foreR = foot([0.012 + 0.014 * out, 0.05 * ease(out * 1.6), 0.006 + 0.115 * out], 0.25 * out, 0); return p; },
  /** Leaning into a hand. */
  stroked(t) { const p = atEase(); const a = t * 1.7; p.at = [0.006 * Math.sin(a), 0.004, 0]; p.turn = [0.05, 0, 0.05 * Math.sin(a)]; p.spine.loin = 0.1; p.neck.pitch = 0.05; p.head = { pitch: -0.24, yaw: 0.2 * Math.sin(a), roll: 0.24 * Math.sin(a + 0.5) }; p.lids = [0.72, 0.72]; p.tail = tail(1.15, 0.12, 0.35 * Math.sin(t * 1.2)); return p; },
};
/** How long he takes to come into each. */
const INTO = { walk: 0.34, sit: 0.75, loaf: 0.95, sleep: 1.5, jump: 0.09, landed: 0.07, gather: 0.4, tap: 0.12, bat: 0.16, scratch: 0.7, paws: 0.75, squat: 0.8, wash: 0.8, stalk: 0.4, eat: 0.6, sniff: 0.5 };

export class Moves {
  constructor(seed = 3) { this.rand = seeded(seed); this.now = atEase(); this.from = null; this.act = 'stand'; this.into = 1; this.for = 0; this.blink = 2; this.gaze = [0, 0]; this.ears = [0, 0]; this.time = 0; this.trotting = 0; }

  /** His pose now. `life` is his life; `look` what he looks at, in his own axes ([x, y, z]), or null. */
  step(dt, life, look = null) {
    this.time += dt; this.for += dt;
    if (life.act !== this.act) { this.from = this.now; this.act = life.act; this.into = 0; }
    this.into = Math.min(1, this.into + dt / (INTO[this.act] ?? 0.5));
    let p;
    if (this.act === 'walk') {
      const quick = clamp((life.speed - 0.45) / 0.5); this.trotting += (quick - this.trotting) * Math.min(1, dt * 5);
      p = walk(life.gait, { stride: 0.2 + 0.36 * clamp(life.speed, 0, 1.2), lift: 0.022 + 0.022 * this.trotting, duty: lerp(0.66, 0.5, this.trotting) });
      if (life.detail.turning) for (const f of FEET) p.feet[f].at[2] *= 0.35;
      if (this.trotting > 0.3) p.tail = tail(-0.25, 0.25, 0.2 * Math.sin(life.gait * TWO));
      else if (life.trust > 0.6 && life.name === 'come') p.tail = tail(1.2, 0.18, 0.15 * Math.sin(this.time * 2));
    } else p = (POSES[this.act] ?? POSES.stand)(life.since, life.detail);
    if (this.from && this.into < 1) {
      const s = this.act === 'jump' || this.act === 'landed' ? this.into : ease(this.into);
      const mixed = mix(this.from, p, s);
      // A foot that has far to go is lifted there, one after another.
      const steps = !['walk', 'jump', 'landed', 'tap'].includes(this.act);
      const swings = !['jump', 'landed', 'tap', 'gather'].includes(this.act);
      FEET.forEach((f, i) => {
        const a = this.from.feet[f].at; const b = p.feet[f].at;
        const far = Math.hypot(a[0] - b[0], a[2] - b[2]);
        const lifted = steps && far > 0.012;
        const k = lifted ? clamp((this.into - 0.12 * i) / 0.64) : this.into;
        const e = ease(k);
        if (lifted) mixed.feet[f].at = [lerp(a[0], b[0], e), lerp(a[1], b[1], e) + Math.min(0.03, far * 0.4) * Math.sin(Math.PI * k), lerp(a[2], b[2], e)];
        // A forepaw that goes up or comes down far is swung forward on its way:
        // straight up or down, it passed so close under his shoulder that his
        // elbow had nowhere to go but up through his back.
        const up = Math.abs(a[1] - b[1]);
        if (swings && i < 2 && up > 0.06) mixed.feet[f].at[2] += Math.min(0.09, (up - 0.06) * 0.8) * Math.sin(Math.PI * e);
      });
      p = mixed;
    }
    this.now = p; // (What lies over it below is worked out afresh each frame.)
    p = mix(p, p, 0);
    const asleep = this.act === 'sleep'; const busy = ['eat', 'wash', 'sleep', 'bat', 'dig'].includes(this.act);
    // His gaze: the head goes most of the way, his neck a little.
    let yaw = 0; let pitch = 0;
    if (look && !busy) { yaw = clamp(Math.atan2(look[0], look[2]), -1.25, 1.25); pitch = clamp(-Math.atan2(look[1] - 0.3, Math.hypot(look[0], look[2])), -0.75, 0.6); }
    const k = 1 - Math.exp(-dt * 6); this.gaze[0] += (yaw - this.gaze[0]) * k; this.gaze[1] += (pitch - this.gaze[1]) * k;
    p.head.yaw += this.gaze[0] * 0.8; p.neck.side += this.gaze[0] * 0.32; p.head.pitch += this.gaze[1] * 0.85 - (look && !busy ? 0.05 : 0);
    // A blink now and then; half shut where he is pleased.
    this.blink -= dt; if (this.blink < -0.17) this.blink = 1.8 + 5 * this.rand();
    const shut = this.blink < 0 ? Math.sin(Math.PI * clamp(-this.blink / 0.17)) : 0; const pleased = asleep ? 1 : clamp(life.purring * 0.72 + (this.act === 'loaf' ? 0.35 : 0));
    p.lids = p.lids.map((l) => clamp(Math.max(l, shut, pleased)));
    // His ears turn to what he hears, and go flat where he is cross.
    const cross = life.upset > 0 ? clamp(life.upset / 1.5) : 0;
    if (this.rand() < dt * 0.5) this.twitch = { ear: this.rand() < 0.5 ? 0 : 2, left: 0.22 };
    if (this.twitch) { this.twitch.left -= dt; p.ears[this.twitch.ear] += 0.4 * Math.sin(Math.PI * clamp(this.twitch.left / 0.22)); if (this.twitch.left <= 0) this.twitch = null; }
    p.ears = p.ears.map((e, i) => e + cross * (i % 2 ? 0.95 : 0.75));
    if (cross) p.tail = p.tail.map(([a, b], i) => [a, b + cross * 0.3 * Math.sin(this.time * 7 - i * 0.6)]);
    // He breathes; purring, he trembles.
    const breath = Math.sin(this.time * TWO * (asleep ? 0.32 : 0.52)); p.breath = breath; p.at[1] += 0.0011 * breath + 0.0003 * life.purring * Math.sin(this.time * TWO * 25);
    if (life.call) { const open = mouthAt(life.call.kind, life.call.since); p.jaw = Math.max(p.jaw, open * (life.call.kind === 'trill' ? 0.12 : 0.5)); p.head.pitch -= 0.16 * open; }
    if (life.hissing > 0) { p.jaw = Math.max(p.jaw, 0.42); p.lids = [0.3, 0.3]; }
    return p;
  }
}
