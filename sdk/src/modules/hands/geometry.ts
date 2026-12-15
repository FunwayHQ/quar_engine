/**
 * Where a hand found by MediaPipe lies in front of the camera, and in the
 * session's world.
 *
 * MediaPipe gives each hand's 21 points twice: where it saw them in the
 * picture, and in metres about the hand's middle, in the camera's axes (x
 * to the right of the picture, y down it, z away from the camera). The
 * second set is made the size of an average hand (`HAND_SIZE`: the model's
 * own sizes change with the view), then moved, not turned, until it falls
 * where the first was seen, through the camera's lens: that says how far
 * off the hand is. Each point is then put on its own line of sight at the
 * depth found for it, so that what is drawn on a hand lies exactly over the
 * picture, at the distance of an average hand.
 */

import type { ARCameraFrame } from '../../session/types';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** How many points MediaPipe gives a hand. */
export const HAND_POINTS = 21;

/**
 * MediaPipe's 21 points of a hand, in its order: the wrist, then each
 * finger from where it joins the hand to its tip (the thumb from its base,
 * by the wrist).
 */
export const HAND_JOINT_NAMES = [
  'wrist',
  'thumbBase',
  'thumbKnuckle',
  'thumbJoint',
  'thumbTip',
  'indexKnuckle',
  'indexMiddle',
  'indexEnd',
  'indexTip',
  'middleKnuckle',
  'middleMiddle',
  'middleEnd',
  'middleTip',
  'ringKnuckle',
  'ringMiddle',
  'ringEnd',
  'ringTip',
  'littleKnuckle',
  'littleMiddle',
  'littleEnd',
  'littleTip',
] as const;

export type HandJointName = (typeof HAND_JOINT_NAMES)[number];

/** The fingertips: thumb, index, middle, ring and little finger. */
export const FINGERTIPS: readonly number[] = [4, 8, 12, 16, 20];

/** Where the palm is: the wrist and the four knuckles. */
const PALM: readonly number[] = [0, 5, 9, 13, 17];

/**
 * How large a hand is taken to be: the four bones of its palm, from the
 * wrist to each knuckle, this long on average, in metres. It is the size
 * MediaPipe's model gives a hand it sees well (9.6 to 10.3 cm on a drawn
 * hand held palm on, turned, tilted and further off, 2026-12-15). Seen from
 * the back, the same drawn hand came out half that size, which put it at
 * half its distance: a hand does not change size, so its points are made
 * this size before they are placed.
 */
export const HAND_SIZE = 0.098;

/** How large the hand of these points is: the average length of the four bones of its palm, from the wrist to each knuckle. */
export function handSize(points: ArrayLike<HandModelPoint>): number {
  if (points.length < 18) return 0;
  const wrist = points[0];
  let sum = 0;
  for (const knuckle of [5, 9, 13, 17]) {
    const k = points[knuckle];
    sum += Math.hypot(k.x - wrist.x, k.y - wrist.y, k.z - wrist.z);
  }
  return sum / 4;
}

/** A point as the model gives it. */
export interface HandModelPoint {
  x: number;
  y: number;
  z: number;
}

/** The camera's lens, in the pixels of the picture the model looked at. */
export interface Lens {
  width: number;
  height: number;
  fx: number;
  fy: number;
  cx: number;
  cy: number;
}

/** A hand in front of the camera, in the camera's own axes (x right, y down, z ahead; metres). */
export interface HandInCamera {
  /** The 21 points, x, y and z of each in turn. */
  points: Float64Array;
  /** How far ahead the hand's middle is (along the camera's line of sight), in metres. */
  depth: number;
  /** How far, on average, the moved hand falls from where the points were seen, in pixels. */
  misfit: number;
}

/**
 * The hand's points in front of the camera, from where the model saw them
 * (`landmarks`, 0 to 1 across and down the picture) and how they lie about
 * the hand's middle (`world`, metres, made `HAND_SIZE` first). Null where
 * the hand would be behind the camera or the points say nothing (too few of
 * them, or all in one place).
 */
export function handInCamera(landmarks: ArrayLike<HandModelPoint>, world: ArrayLike<HandModelPoint>, lens: Lens): HandInCamera | null {
  const count = Math.min(landmarks.length, world.length, HAND_POINTS);
  if (count < 4) return null;
  const size = count === HAND_POINTS ? handSize(world) : 0;
  const grow = size > 1e-4 ? HAND_SIZE / size : 1;
  // Each point's line of sight: x and y over z.
  const rays = new Float64Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    rays[i * 2] = (landmarks[i].x * lens.width - lens.cx) / lens.fx;
    rays[i * 2 + 1] = (landmarks[i].y * lens.height - lens.cy) / lens.fy;
  }
  // Move the hand by t so that each point lies on its line of sight:
  // (W + t).x = rx (W + t).z and the same for y, by least squares in t.
  let a00 = 0;
  let a02 = 0;
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < count; i += 1) {
    const rx = rays[i * 2];
    const ry = rays[i * 2 + 1];
    const x = world[i].x * grow;
    const y = world[i].y * grow;
    const z = world[i].z * grow;
    // Rows [1, 0, -rx] t = rx z - x and [0, 1, -ry] t = ry z - y.
    const ex = rx * z - x;
    const ey = ry * z - y;
    a00 += 1;
    a02 -= rx;
    a11 += 1;
    a12 -= ry;
    a22 += rx * rx + ry * ry;
    b0 += ex;
    b1 += ey;
    b2 -= rx * ex + ry * ey;
  }
  const t = solveSymmetric3(a00, 0, a02, a11, a12, a22, b0, b1, b2);
  if (!t || !(t[2] > 0.01)) return null;
  const points = new Float64Array(count * 3);
  let misfit = 0;
  for (let i = 0; i < count; i += 1) {
    const rx = rays[i * 2];
    const ry = rays[i * 2 + 1];
    const w = world[i];
    const z = Math.max(0.01, w.z * grow + t[2]);
    // Where the moved point falls, against where it was seen.
    misfit += Math.hypot(lens.fx * ((w.x * grow + t[0]) / z - rx), lens.fy * ((w.y * grow + t[1]) / z - ry));
    points[i * 3] = rx * z;
    points[i * 3 + 1] = ry * z;
    points[i * 3 + 2] = z;
  }
  return { points, depth: t[2], misfit: misfit / count };
}

/** The solution of a symmetric 3x3 system given by its upper triangle, or null where it has none. */
function solveSymmetric3(
  a00: number, a01: number, a02: number,
  a11: number, a12: number, a22: number,
  b0: number, b1: number, b2: number
): Vec3 | null {
  const c00 = a11 * a22 - a12 * a12;
  const c01 = a02 * a12 - a01 * a22;
  const c02 = a01 * a12 - a02 * a11;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (!(Math.abs(det) > 1e-12)) return null;
  const c11 = a00 * a22 - a02 * a02;
  const c12 = a01 * a02 - a00 * a12;
  const c22 = a00 * a11 - a01 * a01;
  return [
    (c00 * b0 + c01 * b1 + c02 * b2) / det,
    (c01 * b0 + c11 * b1 + c12 * b2) / det,
    (c02 * b0 + c12 * b1 + c22 * b2) / det,
  ];
}

/** `q` (x, y, z, w) turning `v`. */
export function turn(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  // t = 2 q.xyz x v; v' = v + w t + q.xyz x t
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

/**
 * The hand's points in the session's world, from where they lie in front of
 * the camera (its own axes, as `handInCamera` gives them) and where the
 * camera was (`frame.position`, `frame.rotation`: from a Three.js camera's
 * axes, X right, Y up, looking along -Z, to the world's).
 */
export function handInWorld(inCamera: Float64Array, frame: Pick<ARCameraFrame, 'position' | 'rotation'>, into = new Float32Array(inCamera.length)): Float32Array {
  const [px, py, pz] = frame.position;
  for (let i = 0; i < inCamera.length; i += 3) {
    // From the camera's own axes (y down, z ahead) to a Three.js camera's (y up, z back).
    const [x, y, z] = turn(frame.rotation, [inCamera[i], -inCamera[i + 1], -inCamera[i + 2]]);
    into[i] = x + px;
    into[i + 1] = y + py;
    into[i + 2] = z + pz;
  }
  return into;
}

/** Which hand: the model's word for it. */
export type HandSide = 'left' | 'right';

/**
 * The hand's own axes, as a quaternion [x, y, z, w] from them to the
 * world's: y along the hand, from the wrist to the middle finger's knuckle;
 * z out of the palm; x across, y times z (towards the thumb on a right hand,
 * the little finger on a left one). Null where the points do not say (a hand
 * seen edge on, its knuckles in one line with the wrist).
 */
export function handAxes(points: ArrayLike<number>, side: HandSide): Quat | null {
  const at = (i: number): Vec3 => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
  const wrist = at(0);
  const index = sub(at(5), wrist);
  const little = sub(at(17), wrist);
  const along = unit(sub(at(9), wrist));
  // The palm's side: on a right hand the turn from the index finger's
  // knuckle to the little finger's, about the wrist, is out of the palm.
  let out = cross(index, little);
  if (side === 'left') out = [-out[0], -out[1], -out[2]];
  if (!along) return null;
  // Out of the palm, square to the hand's length.
  const square = unit(sub(out, scale(along, dot(out, along))));
  if (!square) return null;
  const across = cross(along, square);
  return quaternionFromAxes(across, along, square);
}

/** Where the palm's middle is: the middle of the wrist and the four knuckles. */
export function palmMiddle(points: ArrayLike<number>): Vec3 {
  const middle: Vec3 = [0, 0, 0];
  for (const i of PALM) {
    middle[0] += points[i * 3] / PALM.length;
    middle[1] += points[i * 3 + 1] / PALM.length;
    middle[2] += points[i * 3 + 2] / PALM.length;
  }
  return middle;
}

/** How long the hand is from the wrist to the middle finger's knuckle (the palm's length), in the points' units. */
export function palmLength(points: ArrayLike<number>): number {
  return Math.hypot(points[27] - points[0], points[28] - points[1], points[29] - points[2]);
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function unit(a: Vec3): Vec3 | null {
  const length = Math.hypot(a[0], a[1], a[2]);
  return length > 1e-9 ? [a[0] / length, a[1] / length, a[2] / length] : null;
}

/** The quaternion [x, y, z, w] of the rotation whose columns are `x`, `y` and `z`. */
export function quaternionFromAxes(x: Vec3, y: Vec3, z: Vec3): Quat {
  const [r00, r10, r20] = x;
  const [r01, r11, r21] = y;
  const [r02, r12, r22] = z;
  const trace = r00 + r11 + r22;
  let q: Quat;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(r21 - r12) * s, (r02 - r20) * s, (r10 - r01) * s, 0.25 / s];
  } else if (r00 > r11 && r00 > r22) {
    const s = 2 * Math.sqrt(1 + r00 - r11 - r22);
    q = [0.25 * s, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s];
  } else if (r11 > r22) {
    const s = 2 * Math.sqrt(1 + r11 - r00 - r22);
    q = [(r01 + r10) / s, 0.25 * s, (r12 + r21) / s, (r02 - r20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + r22 - r00 - r11);
    q = [(r02 + r20) / s, (r12 + r21) / s, 0.25 * s, (r10 - r01) / s];
  }
  const length = Math.hypot(...q) || 1;
  return q.map((v) => v / length) as Quat;
}
