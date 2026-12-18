/**
 * A QR code of known width, read in the camera's pictures, set against the
 * session's own distances: the live form of what `tools/replay.mjs
 * --code-size` does with a recording.
 *
 * Each picture in which the code is read is a sighting: lines of sight from
 * where the camera was, through where the code's four corners and its
 * middle were seen. Where the lines to a corner meet (in the least squares,
 * those further off than three times the typical angle left out once) the
 * corner has a place in the session's world. Two measures of the world's
 * metre against a true one follow, as the replay gives them:
 *
 * - the code's width there, the mean of its four sides (what a tape between
 *   its corners would read), against its printed width (`byWidth`);
 * - the camera's distance to its middle there against the distance its size
 *   in the picture gives, sighting by sighting (`byDistance`, the median of
 *   their ratios, with the tenth and the ninetieth percentile, `low` and
 *   `high`).
 *
 * Both are the world's metres for a true metre: 0.94 where its distances
 * read 6% short, 1.06 where they read 6% long. A lens taken a little too
 * wide or too narrow changes both distances of the second alike (they scale
 * with the focal length) and leaves the first as it is, so neither leans on
 * the lens being right.
 *
 * The code is placed from sightings in one world of one size: a page starts
 * the check afresh when the world is new (`forget`) and when it is made
 * larger or smaller (`rescaled`: the engine has put it in metres, measured
 * the part of its map the camera is on again, or sized it by how high the
 * phone is held).
 */

import type { ARCameraPicture } from './types';
import type { Vec3 } from './world';

/** At least this many sightings before the code is placed. */
export const CHECK_LEAST_SIGHTINGS = 10;
/** Their lines of sight to it opening at least this far (radians): three degrees. */
export const CHECK_LEAST_OPENING = (3 * Math.PI) / 180;
/** The sightings kept: the latest this many (forty seconds of a phone's thirty frames a second). */
export const CHECK_MOST_SIGHTINGS = 1200;
/** A line of sight further off the point than this many times the typical one is left out... */
const LEFT_OUT_TIMES = 3;
/** ...and further than this (radians, a tenth of a degree). */
const LEFT_OUT_LEAST = (0.1 * Math.PI) / 180;

/** Where a camera was and its lens, as a picture of the session's has them (`cameraPicture()`). */
export type PictureSeenFrom = Pick<ARCameraPicture, 'fx' | 'fy' | 'cx' | 'cy' | 'position' | 'rotation'>;

/** What the engine's QR reader says of a code (`QrDetectorHandle.detect`), as far as a check needs it. */
export interface QrReading {
  corner_tl_x: number;
  corner_tl_y: number;
  corner_tr_x: number;
  corner_tr_y: number;
  corner_br_x: number;
  corner_br_y: number;
  corner_bl_x: number;
  corner_bl_y: number;
  /** How many pixels across it was seen. */
  size_pixels: number;
  /** Where its middle is from the camera, in the reader's axes, in units of the size it was given (`set_qr_size`). */
  pose_tx: number;
  pose_ty: number;
  pose_tz: number;
  has_pose: boolean;
  decoded: boolean;
  /** Whether its fourth corner was measured (otherwise it was completed as a parallelogram). */
  tilt_measured: boolean;
  text: string;
}

/** A code seen in one picture. */
export interface SeenCode {
  /**
   * Where its corners were seen, in the picture's pixels: the top left, top
   * right, bottom right and bottom left of the code itself. A corner not
   * seen is null.
   */
  corners: ReadonlyArray<ArrayLike<number> | null>;
  /** Where its middle was seen; where its diagonals meet, unless given. */
  middle?: ArrayLike<number> | null;
  /** The camera's distance to its middle, by its size in the picture, in widths of the code. */
  widthsAway: number;
  /** How many pixels across it was seen. */
  px: number;
  /** What it says. */
  text: string;
}

/** What the sightings so far say. */
export interface DistanceMeasure {
  /** Sightings in the check. */
  sightings: number;
  /**
   * The widest angle between two lines of sight to the code's middle that
   * agree (radians): how far the camera has moved about it, against how far
   * off it is.
   */
  opening: number;
  /** Why the code has not been placed yet: too few sightings, or too little moving about it; null once placed. */
  waitingFor: 'sightings' | 'opening' | null;
  /** Its middle, placed in the session's world. */
  middle: Vec3 | null;
  /** Its corners placed (top left, top right, bottom right, bottom left); null until all four are. */
  corners: Vec3[] | null;
  /** The lengths of its four sides there, from the top left round; and their mean, its width in the world's units. */
  sides: number[] | null;
  width: number | null;
  /** Its width in the world against its printed width. */
  byWidth: number | null;
  /** The camera's distance to it in the world against the distance by its size: the median, and the tenth and ninetieth percentiles. */
  byDistance: number | null;
  low: number | null;
  high: number | null;
  /** How far the camera typically was from it, by its size (metres), and how many pixels across it was typically seen. */
  away: number | null;
  px: number | null;
}

/** A line of sight: from where, and which way (one long). */
interface Line {
  from: Vec3;
  along: Vec3;
}

interface Sighting {
  from: Vec3;
  corners: (Vec3 | null)[];
  middle: Vec3 | null;
  widthsAway: number;
  px: number;
}

/** The value below which a share `p` of `values` lie (as the replay takes it). */
export function percentile(values: readonly number[], p: number): number {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

/** Where the diagonals of a quadrilateral meet: the middle of a square seen in perspective. Null where they do not. */
export function diagonalsMeet(corners: ReadonlyArray<ArrayLike<number>>): [number, number] | null {
  const [a, b, c, d] = corners;
  const r = [c[0] - a[0], c[1] - a[1]];
  const q = [d[0] - b[0], d[1] - b[1]];
  const cross = r[0] * q[1] - r[1] * q[0];
  if (Math.abs(cross) < 1e-9) return null;
  const s = ((b[0] - a[0]) * q[1] - (b[1] - a[1]) * q[0]) / cross;
  return [a[0] + s * r[0], a[1] + s * r[1]];
}

/**
 * A code as the engine's QR reader gives it, for `DistanceCheck.see`; null
 * unless it was read with its tilt measured and a pose (as the replay takes
 * them). `readerWidth` is the size the reader was given (`set_qr_size`),
 * in whatever unit: the distance comes out in widths of the code.
 */
export function seenCode(reading: QrReading, readerWidth = 1): SeenCode | null {
  if (!reading.decoded || !reading.tilt_measured || !reading.has_pose) return null;
  const corners: [number, number][] = [
    [reading.corner_tl_x, reading.corner_tl_y],
    [reading.corner_tr_x, reading.corner_tr_y],
    [reading.corner_br_x, reading.corner_br_y],
    [reading.corner_bl_x, reading.corner_bl_y],
  ];
  const middle = diagonalsMeet(corners);
  const widthsAway = Math.hypot(reading.pose_tx, reading.pose_ty, reading.pose_tz) / readerWidth;
  if (!middle || !(widthsAway > 0) || !Number.isFinite(widthsAway)) return null;
  return { corners, middle, widthsAway, px: reading.size_pixels, text: reading.text };
}

function rotate(q: ArrayLike<number>, v: Vec3): Vec3 {
  const [x, y, z, w] = [q[0], q[1], q[2], q[3]];
  // v + 2 w (q x v) + 2 q x (q x v)
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

function between(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** The way from the camera through pixel `at` of its picture, in the world, one long. */
function sightThrough(picture: PictureSeenFrom, at: ArrayLike<number>): Vec3 | null {
  // In the camera's own axes: X right, Y up, looking along -Z; the picture's
  // pixels run from its left and from its top.
  const along = rotate(picture.rotation, [(at[0] - picture.cx) / picture.fx, -(at[1] - picture.cy) / picture.fy, -1]);
  const length = Math.hypot(along[0], along[1], along[2]);
  if (!(length > 0) || !Number.isFinite(length)) return null;
  return [along[0] / length, along[1] / length, along[2] / length];
}

function invert3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!(Math.abs(det) >= 1e-18)) return null;
  return [
    (e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det,
    (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det,
    (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det,
  ];
}

/** The point the lines pass nearest, in the least squares; null where they are too nearly parallel to meet. */
function nearestTo(lines: readonly Line[]): Vec3 | null {
  const a = new Array(9).fill(0);
  const b = [0, 0, 0];
  for (const { from, along } of lines) {
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        const p = (i === j ? 1 : 0) - along[i] * along[j];
        a[i * 3 + j] += p;
        b[i] += p * from[j];
      }
    }
  }
  const inverse = invert3(a);
  if (!inverse) return null;
  return [0, 1, 2].map((r) => inverse[r * 3] * b[0] + inverse[r * 3 + 1] * b[1] + inverse[r * 3 + 2] * b[2]) as Vec3;
}

/** The angle between a line and the way from its start to `point` (radians). */
function angleOff(point: Vec3, { from, along }: Line): number {
  const to = [point[0] - from[0], point[1] - from[1], point[2] - from[2]];
  const cos = (to[0] * along[0] + to[1] * along[1] + to[2] * along[2]) / Math.max(Math.hypot(to[0], to[1], to[2]), 1e-12);
  return Math.acos(Math.max(-1, Math.min(1, cos)));
}

/**
 * The point that lines of sight pass nearest, in the least squares, with
 * those that pass it further than three times the typical angle (and over
 * a tenth of a degree) left out once: `{ point, kept, opening }`, `opening`
 * the widest angle between two of the lines kept (radians, from the
 * directions furthest from their middle); null where the lines are too
 * nearly parallel to meet anywhere.
 */
export function whereLinesMeet(lines: ReadonlyArray<{ from: ArrayLike<number>; along: ArrayLike<number> }>): { point: Vec3; kept: number; opening: number } | null {
  const all: Line[] = lines.map(({ from, along }) => ({ from: [from[0], from[1], from[2]], along: [along[0], along[1], along[2]] }));
  const first = nearestTo(all);
  if (!first) return null;
  const typical = percentile(all.map((line) => angleOff(first, line)), 0.5);
  const kept = all.filter((line) => angleOff(first, line) <= Math.max(LEFT_OUT_TIMES * typical, LEFT_OUT_LEAST));
  const point = kept.length >= 2 ? nearestTo(kept) : null;
  if (!point) return null;
  const middle = [0, 1, 2].map((i) => kept.reduce((s, line) => s + line.along[i], 0));
  const m = Math.hypot(middle[0], middle[1], middle[2]);
  let least = 1;
  for (const { along } of kept) least = Math.min(least, (along[0] * middle[0] + along[1] * middle[1] + along[2] * middle[2]) / m);
  return { point, kept: kept.length, opening: 2 * Math.acos(Math.max(-1, Math.min(1, least))) };
}

/**
 * A QR code of known width checked against the session's distances, from
 * the pictures it is read in (see the top of this file).
 *
 *     const check = new DistanceCheck();
 *     // detector.set_qr_size(1): distances in widths of the code
 *     const seen = seenCode(reading);
 *     if (seen) check.see(picture, seen);
 *     const measure = check.measure(0.14); // the code is 14 cm wide
 *     if (measure.byDistance !== null) console.log(`Distances read ${measure.byDistance} m to a metre`);
 *     session.onRescale(() => check.rescaled());
 *     session.onReset(() => check.forget());
 */
export class DistanceCheck {
  /** What the code seen says; another code begins the check afresh. */
  text: string | null = null;
  readonly least: number;
  readonly leastOpening: number;
  readonly most: number;
  private kept: Sighting[] = [];

  constructor({ least = CHECK_LEAST_SIGHTINGS, leastOpening = CHECK_LEAST_OPENING, most = CHECK_MOST_SIGHTINGS } = {}) {
    this.least = least;
    this.leastOpening = leastOpening;
    this.most = most;
  }

  /** Sightings in the check. */
  get sightings(): number {
    return this.kept.length;
  }

  /** The code seen in a picture taken from where `picture` says (its lens and the camera's pose in the session's world). */
  see(picture: PictureSeenFrom, code: SeenCode): void {
    if (this.text !== null && code.text !== this.text) this.kept = [];
    this.text = code.text;
    const corners = [0, 1, 2, 3].map((k) => {
      const at = code.corners[k];
      return at ? sightThrough(picture, at) : null;
    });
    let middle = code.middle ?? null;
    if (!middle && code.corners.length === 4 && code.corners.every(Boolean)) middle = diagonalsMeet(code.corners as ArrayLike<number>[]);
    const position = picture.position;
    this.kept.push({
      from: [position[0], position[1], position[2]],
      corners,
      middle: middle ? sightThrough(picture, middle) : null,
      widthsAway: code.widthsAway,
      px: code.px,
    });
    if (this.kept.length > this.most) this.kept.splice(0, this.kept.length - this.most);
  }

  /**
   * The world was made larger or smaller (`onRescale`): the sightings so far
   * are in its units as they were, and are set aside. The check goes on from
   * the next.
   */
  rescaled(): void {
    this.kept = [];
  }

  /** A new world, or another place: everything seen is forgotten. */
  forget(): void {
    this.kept = [];
    this.text = null;
  }

  /** What the sightings say of the session's distances, for a code `width` metres wide. */
  measure(width: number): DistanceMeasure {
    const measure: DistanceMeasure = {
      sightings: this.kept.length,
      opening: 0,
      waitingFor: 'sightings',
      middle: null,
      corners: null,
      sides: null,
      width: null,
      byWidth: null,
      byDistance: null,
      low: null,
      high: null,
      away: null,
      px: null,
    };
    const seen = this.kept.filter((s): s is Sighting & { middle: Vec3 } => s.middle !== null);
    if (seen.length) {
      measure.away = percentile(seen.map((s) => s.widthsAway * width), 0.5);
      measure.px = percentile(seen.map((s) => s.px), 0.5);
    }
    if (seen.length < 2) return measure;
    const centre = whereLinesMeet(seen.map((s) => ({ from: s.from, along: s.middle })));
    measure.opening = centre ? centre.opening : 0;
    if (seen.length < this.least) return measure;
    if (!centre || centre.opening < this.leastOpening) {
      measure.waitingFor = 'opening';
      return measure;
    }
    measure.waitingFor = null;
    measure.middle = centre.point;
    const ratios = seen.map((s) => between(centre.point, s.from) / (s.widthsAway * width));
    measure.byDistance = percentile(ratios, 0.5);
    measure.low = percentile(ratios, 0.1);
    measure.high = percentile(ratios, 0.9);

    // Each corner from the sightings that saw it, on the same terms.
    const corners: Vec3[] = [];
    for (let k = 0; k < 4; k += 1) {
      const lines: Line[] = [];
      for (const s of this.kept) {
        const along = s.corners[k];
        if (along) lines.push({ from: s.from, along });
      }
      const met = lines.length >= this.least ? whereLinesMeet(lines) : null;
      if (!met || met.opening < this.leastOpening) return measure;
      corners.push(met.point);
    }
    measure.corners = corners;
    measure.sides = corners.map((corner, k) => between(corner, corners[(k + 1) % 4]));
    measure.width = measure.sides.reduce((s, v) => s + v, 0) / 4;
    measure.byWidth = measure.width / width;
    return measure;
  }
}
