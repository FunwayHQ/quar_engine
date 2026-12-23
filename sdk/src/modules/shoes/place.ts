/**
 * A box round a shoe, seen in one picture, put into the world.
 *
 * The model gives its place, turn and proportions, and leaves its size open:
 * the same picture is made by a small shoe near by and a large one further
 * off. The floor settles it: the sole's middle lies where the camera's line
 * of sight through it meets the floor. That holds for a shoe on the floor
 * only. A raised foot is placed by the length its shoe was measured to have
 * while it stood there.
 */

import type { ARCameraFrame, Quat, Vec3 } from '../../session/types';
import { after, turned, type Turn } from '../hands/fit';
import type { RawShoe } from './detector';

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const smooth = (from: number, to: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** A look at one shoe, in the world. */
export interface PlacedShoe {
  /** The middle of the sole, on the ground side. */
  position: Vec3;
  /** Up out of the shoe, and towards its toe: unit vectors, square to one another. */
  up: Vec3;
  toe: Vec3;
  /** How long it is drawn to cover the one in the picture. */
  length: number;
  width: number;
  height: number;
  /** How surely it is off the floor, 0 (on it, as far as can be told) to 1; 0 where no floor is known. */
  raised: number;
  /** How far the look can be relied on, 0 to 1: a box much shorter or longer than the shoe is known to be holds another part of the picture. */
  trust: number;
  /** How long the shoe would be if it stood on the floor; null where no floor is known or the look runs too flat to it. */
  onFloor: number | null;
}

/**
 * How much nearer to the camera than the floor behind it a shoe must seem, by
 * its size, to be taken as raised: less may as well be the model's error, the
 * more so where trousers hide the heel.
 */
const NEARER = [0.26, 0.42] as const;
/** A sole tilted by less than this (sine) lies flat, as far as the model can tell. */
const TILT = [0.38, 0.62] as const;
/** The points of the box a shoe is held by, in half lengths from its middle: the toe is seen where trousers hide the heel. */
const TOE = 0.9;

/** The rows of a turn given as a quaternion. */
export function turnOf([x, y, z, w]: Quat): Turn {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

/** The quaternion whose Y is `up` and whose Z is `toe`. */
export function rotationFrom(up: Vec3, toe: Vec3): Quat {
  const z = unit(toe);
  const x = unit(cross(up, z));
  const y = cross(z, x);
  const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = [...x, ...y, ...z];
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
}

/**
 * Put a look into the world.
 *
 * On the floor it is held by its toe: the lines of sight through the box's
 * front and back meet the floor where the shoe begins and ends, whatever size
 * and tilt the model gives it, and the front is in view when trousers hide
 * the back.
 *
 * @param floor how high the floor lies, or null
 * @param measured how long the shoe is, as measured on the floor, or null
 * @param usual how long a shoe usually is, for where neither is known
 */
export function placeShoe(raw: RawShoe, frame: Pick<ARCameraFrame, 'position' | 'rotation'>, floor: number | null, measured: number | null, usual: number): PlacedShoe | null {
  const own = Array.from(raw.rotation) as unknown as Turn;
  const middle = Array.from(raw.translation) as Vec3;
  const [wide, high, long] = Array.from(raw.scale);
  if (!(long > 0) || !(high > 0) || !(wide > 0) || own.length !== 9 || ![...own, ...middle].every(Number.isFinite)) return null;
  const camera = turnOf(frame.rotation);
  const turn = after(camera, own);
  let up: Vec3 = unit([turn[1], turn[4], turn[7]]);
  let toe: Vec3 = unit([turn[2], turn[5], turn[8]]);
  /** From the camera to a point of the sole, `z` half lengths ahead of its middle, to the model's own scale. */
  const towards = (z: number): Vec3 => turned(camera, [0, 1, 2].map((i) => middle[i] - (own[i * 3 + 1] * high) / 2 + (own[i * 3 + 2] * z * long) / 2) as Vec3);
  const place = (ray: Vec3, times: number): Vec3 => [frame.position[0] + ray[0] * times, frame.position[1] + ray[1] * times, frame.position[2] + ray[2] * times];

  const centre = towards(0);
  let length = measured ?? usual;
  const bySize = length / long;
  let position = place(centre, bySize);
  let drawn = length;
  let raised = 0;
  let onFloor: number | null = null;
  let trust = 1;
  if (floor !== null) {
    const below = floor - frame.position[1];
    const ends = [towards(TOE), towards(-TOE)];
    // (A line of sight nearly level meets the floor anywhere.)
    if (below < 0 && ends.every((ray) => ray[1] < -0.2 * Math.hypot(...ray))) {
      const [front, back] = ends.map((ray) => place(ray, below / ray[1]));
      const along: Vec3 = [front[0] - back[0], 0, front[2] - back[2]];
      const seen = Math.hypot(...along) / TOE;
      if (seen > 1e-6) {
        onFloor = seen;
        const tilt = up[1] > 0 ? Math.sqrt(Math.max(0, 1 - up[1] * up[1])) : 1;
        // (Until it has been measured, its size says nothing: the world may not be in metres yet.)
        const nearer = measured === null ? 0 : 1 - (bySize * centre[1]) / below;
        raised = Math.max(smooth(NEARER[0], NEARER[1], nearer), smooth(TILT[0], TILT[1], tilt));
        if (measured === null) length = seen;
        else trust = Math.max(raised, smooth(0.62, 0.92, seen / length) * (1 - smooth(1.15, 1.5, seen / length)));
        const flat = unit(along);
        // Held by the toe, as long as the shoe is known to be.
        const standing: Vec3 = [front[0] - (flat[0] * TOE * length) / 2, floor, front[2] - (flat[2] * TOE * length) / 2];
        position = [0, 1, 2].map((i) => standing[i] * (1 - raised) + position[i] * raised) as Vec3;
        up = unit([up[0] * raised, up[1] * raised + (1 - raised), up[2] * raised]);
        const mixed: Vec3 = [flat[0] * (1 - raised) + toe[0] * raised, toe[1] * raised, flat[2] * (1 - raised) + toe[2] * raised];
        const off = dot(mixed, up);
        toe = unit([mixed[0] - off * up[0], mixed[1] - off * up[1], mixed[2] - off * up[2]]);
        // A foot a little off the floor is drawn on it, as much larger as it looks.
        drawn = seen * (1 - raised) + length * raised;
      }
    }
  }
  return { position, up, toe, length: drawn, width: (wide / long) * length, height: (high / long) * length, raised, trust, onFloor };
}
