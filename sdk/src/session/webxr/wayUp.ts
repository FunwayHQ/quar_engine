/**
 * Which way up the browser's AR hands its camera picture over, told from how
 * the picture moves as the phone turns.
 *
 * The browser does not say which way up its camera texture is. Read as WebGL
 * draws (its first row the bottom of the picture), the picture is either the
 * right way up or upside down. When the phone tilts, what is straight ahead
 * moves down the picture or up it, by as much as the turn between the two
 * views says (the browser knows the views' poses): in a picture the right way
 * up it moves the way the turn says, in one upside down the other way. A
 * small grey copy of the picture is kept, and once the view has turned
 * enough since it, a new copy is compared with it; each pair in which the
 * shift is clear counts for one way or the other. Sideways the two ways
 * agree, which checks the shift was measured right. While the phone is held
 * still nothing is read.
 *
 * What is found is kept on the device, under the key the demos' `PictureWay`
 * uses for what it finds by reading QR codes and pictures: the same fact.
 */

import type { Quat } from '../world';

/** Where what was found is kept on the device. */
export const WAY_UP_KEY = 'quar-camera-picture';
/** The longer side of the small grey copies, in pixels. */
export const WAY_UP_LONGEST = 128;
/** The largest shift looked for, in the small copy's pixels. */
export const WAY_UP_REACH = 12;
/** The least shift that the turn has to make up and down for a pair to count, in the small copy's pixels. */
export const WAY_UP_LEAST_SHIFT = 2;
/** Pairs for one way it takes to decide, with the other way at most a sixth of them. */
export const WAY_UP_VOTES = 6;
/** How clear a shift has to be to count (`shiftBetween`'s `clear`, at most). */
export const WAY_UP_CLEAR = 0.7;
/**
 * Looks for which the copy kept waits for the view to turn enough: about
 * half a second at the back end's pace. Then it is taken afresh, so that a
 * phone carried about while turning slowly is not compared over a long walk.
 */
export const WAY_UP_HOLD = 15;

/** A small grey copy of a picture, rows from the top as it was read. */
export interface GreyPicture {
  data: Uint8Array;
  width: number;
  height: number;
}

/** A shift of a picture's content, in pixels (x to the right, y down). */
export interface Shift {
  dx: number;
  dy: number;
}

/** The small grey copy of an RGBA picture (the mean of red, green and blue). */
export function greyOf(rgba: Uint8Array, width: number, height: number): GreyPicture {
  const data = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < data.length; i += 1, j += 4) data[i] = (rgba[j] + rgba[j + 1] + rgba[j + 2]) / 3;
  return { data, width, height };
}

/** Half the size, each pixel the mean of four. */
function halved(picture: GreyPicture): GreyPicture {
  const width = picture.width >> 1;
  const height = picture.height >> 1;
  const data = new Uint8Array(width * height);
  const from = picture.data;
  const row = picture.width;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = 2 * y * row + 2 * x;
      data[y * width + x] = (from[i] + from[i + 1] + from[i + row] + from[i + row + 1]) / 4;
    }
  }
  return { data, width, height };
}

/**
 * How unlike `before` is to `after` with its content shifted by (dx, dy): the
 * mean difference where the two overlap, or Infinity where they overlap in
 * less than half the picture.
 */
function unlikeness(before: GreyPicture, after: GreyPicture, dx: number, dy: number): number {
  const { width, height } = before;
  const x0 = Math.max(0, -dx);
  const x1 = Math.min(width, width - dx);
  const y0 = Math.max(0, -dy);
  const y1 = Math.min(height, height - dy);
  const area = (x1 - x0) * (y1 - y0);
  if (x1 <= x0 || y1 <= y0 || area < (width * height) / 2) return Infinity;
  let sum = 0;
  for (let y = y0; y < y1; y += 1) {
    const a = y * width;
    const b = (y + dy) * width + dx;
    for (let x = x0; x < x1; x += 1) sum += Math.abs(before.data[a + x] - after.data[b + x]);
  }
  return sum / area;
}

/** The minimum of a parabola through three values at -1, 0 and 1, within half a step either way. */
function between(left: number, middle: number, right: number): number {
  const curve = left - 2 * middle + right;
  if (!(curve > 0) || !Number.isFinite(left) || !Number.isFinite(right)) return 0;
  return Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curve)));
}

/**
 * How far the content of `before` has moved in `after` (two grey pictures of
 * one size): the shift within `reach` pixels each way that makes them most
 * alike, found on pictures of half the size first, then to a fraction of a
 * pixel. `clear` says how clearly it is the one: the least difference over
 * the least among shifts at least 4 pixels from it. Near 0 where one shift
 * is clearly right; near 1 where the pictures have nothing to tell shifts
 * apart (a plain wall), or something that repeats (tiles), which matches
 * one repeat along as well as where it is. Null where nothing could be
 * compared.
 */
export function shiftBetween(before: GreyPicture, after: GreyPicture, reach = WAY_UP_REACH): (Shift & { clear: number }) | null {
  if (before.width !== after.width || before.height !== after.height || before.width < 8 || before.height < 8) return null;
  const smallBefore = halved(before);
  const smallAfter = halved(after);
  const half = Math.ceil(reach / 2);
  const tried: Array<{ dx: number; dy: number; cost: number }> = [];
  let best = { dx: 0, dy: 0, cost: Infinity };
  for (let dy = -half; dy <= half; dy += 1) {
    for (let dx = -half; dx <= half; dx += 1) {
      const cost = unlikeness(smallBefore, smallAfter, dx, dy);
      if (!Number.isFinite(cost)) continue;
      tried.push({ dx, dy, cost });
      if (cost < best.cost) best = { dx, dy, cost };
    }
  }
  if (!Number.isFinite(best.cost) || tried.length < 9) return null;
  // The best elsewhere: two pixels or more from it at half size.
  let elsewhere = Infinity;
  for (const other of tried) {
    if (Math.max(Math.abs(other.dx - best.dx), Math.abs(other.dy - best.dy)) >= 2) elsewhere = Math.min(elsewhere, other.cost);
  }
  const clear = elsewhere > 0 && Number.isFinite(elsewhere) ? best.cost / elsewhere : 1;

  // At full size, about twice the shift found at half size.
  let fine = { dx: 2 * best.dx, dy: 2 * best.dy, cost: Infinity };
  for (let dy = 2 * best.dy - 2; dy <= 2 * best.dy + 2; dy += 1) {
    for (let dx = 2 * best.dx - 2; dx <= 2 * best.dx + 2; dx += 1) {
      const cost = unlikeness(before, after, dx, dy);
      if (cost < fine.cost) fine = { dx, dy, cost };
    }
  }
  if (!Number.isFinite(fine.cost)) return null;
  const across = between(unlikeness(before, after, fine.dx - 1, fine.dy), fine.cost, unlikeness(before, after, fine.dx + 1, fine.dy));
  const down = between(unlikeness(before, after, fine.dx, fine.dy - 1), fine.cost, unlikeness(before, after, fine.dx, fine.dy + 1));
  return { dx: fine.dx + across, dy: fine.dy + down, clear };
}

/** `v` turned by the unit quaternion `q` ([x, y, z, w]). */
function rotate(q: Quat, v: [number, number, number]): [number, number, number] {
  const [x, y, z, w] = q;
  // t = 2 (q.xyz × v); v' = v + w t + q.xyz × t
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/**
 * The shift of a picture the right way up between a view turned `before` and
 * one turned `now` (each from the camera's axes, X right, Y up, looking along
 * -Z, to the world's), for focal lengths `fx`, `fy` in its pixels: where what
 * is straight ahead now was in the picture before, seen from where it is now.
 * Null for a turn of more than 60 degrees.
 */
export function shiftFromTurn(before: Quat, now: Quat, fx: number, fy: number): Shift | null {
  // The turn from the view now to the view before: conj(before) * now.
  const [bx, by, bz, bw] = before;
  const [nx, ny, nz, nw] = now;
  const relative: Quat = [
    bw * nx - bx * nw - by * nz + bz * ny,
    bw * ny + bx * nz - by * nw - bz * nx,
    bw * nz - bx * ny + by * nx - bz * nw,
    bw * nw + bx * nx + by * ny + bz * nz,
  ];
  // Straight ahead now, in the view before.
  const [x, y, z] = rotate(relative, [0, 0, -1]);
  if (z > -0.5) return null;
  // It was (fx x / -z) right of the middle and (fy y / -z) above it; it is
  // in the middle now, so the picture moved the other way (and down is +y).
  return { dx: -(fx * x) / -z, dy: (fy * y) / -z };
}

/** How a pair of pictures counts: for the picture as read, for it turned over, or not at all. */
export function vote(measured: (Shift & { clear: number }) | null, turn: Shift | null): 'as-read' | 'turned-over' | null {
  if (!measured || !turn || measured.clear > WAY_UP_CLEAR) return null;
  if (Math.abs(turn.dy) < WAY_UP_LEAST_SHIFT) return null;
  const within = (a: number, b: number) => Math.abs(a - b) <= 1 + 0.35 * Math.abs(b);
  // Sideways, either way up moves alike: the shift has to be the turn's.
  if (!within(measured.dx, turn.dx)) return null;
  if (within(measured.dy, turn.dy)) return 'as-read';
  if (within(measured.dy, -turn.dy)) return 'turned-over';
  return null;
}

type Way = 'as-read' | 'turned-over';

function remembered(): Way | null {
  try {
    const kept = typeof localStorage !== 'undefined' ? localStorage.getItem(WAY_UP_KEY) : null;
    return kept === 'as-read' || kept === 'turned-over' ? kept : null;
  } catch {
    return null;
  }
}

/** The way up of the browser's camera picture, as far as it is known, and what is being learned of it. */
export class WayUp {
  private way: Way | null;
  /** Where the way known came from. */
  private source: 'motion' | 'remembered' | null;
  private votes = { 'as-read': 0, 'turned-over': 0 };
  private last: { picture: GreyPicture; rotation: Quat; looks: number } | null = null;
  private lookedAt = -Infinity;

  constructor() {
    this.way = remembered();
    this.source = this.way ? 'remembered' : null;
  }

  /** Whether the way up is known (from the motion, or remembered on this device). */
  get known(): boolean {
    return this.way !== null;
  }

  /** Whether the picture, read as WebGL draws, is upside down (false while not known: read as WebGL draws). */
  get turnedOver(): boolean {
    return this.way === 'turned-over';
  }

  /** Whether the motion is still to be watched: until it has told the way up in this session. */
  get learning(): boolean {
    return this.source !== 'motion';
  }

  /** Where the way up known came from: 'motion', 'remembered', or null. */
  get from(): 'motion' | 'remembered' | null {
    return this.source;
  }

  /**
   * Look on the device again for what something else has found (the demos
   * read QR codes and pictures both ways up while the way is not known), at
   * most once a second.
   */
  recall(now: number): void {
    if (this.way !== null || now - this.lookedAt < 1000) return;
    this.lookedAt = now;
    this.way = remembered();
    if (this.way) this.source = 'remembered';
  }

  /**
   * Whether this frame's picture is worth a copy, given the view's turn and
   * its focal lengths in the copy's pixels: there is no copy kept, the one
   * kept has waited long enough, or the view has turned since it far enough
   * for the picture to have moved `WAY_UP_LEAST_SHIFT` up or down. A copy is
   * read back from the graphics chip, which holds the page up, so a phone
   * held still costs nothing.
   */
  wants(rotation: Quat, fx: number, fy: number): boolean {
    if (!this.learning) return false;
    const last = this.last;
    if (!last) return true;
    last.looks += 1;
    if (last.looks >= WAY_UP_HOLD) return true;
    const turn = shiftFromTurn(last.rotation, rotation, fx, fy);
    return !turn || Math.abs(turn.dy) >= WAY_UP_LEAST_SHIFT;
  }

  /**
   * A small grey copy of this frame's picture, read as WebGL draws, with the
   * view's turn and its focal lengths in the copy's pixels: compared with
   * the copy kept, and kept in its place.
   */
  note(picture: GreyPicture, rotation: Quat, fx: number, fy: number): void {
    const last = this.last;
    this.last = { picture, rotation, looks: 0 };
    if (!this.learning || !last || last.picture.width !== picture.width || last.picture.height !== picture.height) return;
    const turn = shiftFromTurn(last.rotation, rotation, fx, fy);
    // Too little to tell, or too far for the shift to be found within reach.
    if (!turn || Math.abs(turn.dy) < WAY_UP_LEAST_SHIFT || Math.max(Math.abs(turn.dx), Math.abs(turn.dy)) > WAY_UP_REACH - 2) return;
    const counted = vote(shiftBetween(last.picture, picture), turn);
    if (!counted) return;
    this.votes[counted] += 1;
    const other = counted === 'as-read' ? 'turned-over' : 'as-read';
    if (this.votes[counted] < WAY_UP_VOTES || this.votes[other] > this.votes[counted] / 6) return;
    this.way = counted;
    this.source = 'motion';
    this.last = null;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(WAY_UP_KEY, counted);
    } catch {
      // Not kept between visits, then.
    }
  }

  /** The pairs counted so far, for a readout. */
  get counted(): { asRead: number; turnedOver: number } {
    return { asRead: this.votes['as-read'], turnedOver: this.votes['turned-over'] };
  }
}
