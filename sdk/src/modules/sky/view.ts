/**
 * The sky in the camera's view, steadied from look to look.
 *
 * Each look gives, for every pixel of the model's picture, how likely it is
 * to be sky. From one look to the next the camera turns, so the last look's
 * values are first carried to where the same lines of sight fall in the new
 * picture (the sky is so far off that only the camera's turn moves it), then
 * the new look is mixed in. A pixel whose line of sight the last look did not
 * see takes the new look's value as it is. What moves in front of the sky
 * (a bird, a branch in the wind) is followed a look or two late; the edges
 * flicker less.
 *
 * The ground is kept the same way, from the class the model gives each pixel
 * (a road, grass, sand...). It is not so far off, so carried over by the turn
 * alone it is placed as well as the camera holds still between two looks: a
 * thirtieth of a second, mostly.
 */

import { angleBetween, relative, sameFraming, seenAt, sightsOf, type Framing } from './picture';
import type { SkyLook } from './types';

/**
 * The model's classes, in the order of its outputs (8th Wall's names for
 * them, `reality/engine/semantics/semantics-classifier.cc`).
 */
export const SKY_CLASSES = [
  'sky',
  'ground',
  'natural_ground',
  'artificial_ground',
  'water',
  'person',
  'building',
  'flower',
  'foliage',
  'tree_trunk',
  'pet',
  'sand',
  'grass',
  'tv',
  'dirt',
  'vehicle',
  'road',
  'food',
  'loungeable',
  'snow',
] as const;

/** The classes counted as ground: what a person stands on out of doors (not water). */
export const GROUND_CLASSES: readonly number[] = [1, 2, 3, 11, 12, 14, 16, 19];

const GROUND = new Uint8Array(256);
for (const c of GROUND_CLASSES) GROUND[c] = 1;

/** Looks further apart than this (milliseconds) are not mixed: the view may have changed in between. */
const GAP_MS = 500;

/** A turn faster than this between two looks (radians a second) is taken for the world starting afresh, not for the camera turning. */
const FASTEST_TURN = 12;

/** What one look gave: how likely each pixel is sky, the class of each (if the model gave them), and how the frame became the picture. */
export interface Look {
  sky: Float32Array;
  classes: Uint8Array | null;
  framing: Framing;
  time: number;
}

/** How much of a new look to take after `dt` milliseconds, for `smoothing` 0 to 1. */
export function shareOfNew(dt: number, smoothing: number): number {
  if (smoothing <= 0) return 1;
  // A time constant of up to 120 ms: half of it at 0.5, so that a look a
  // thirtieth of a second after the last takes 42% of the new.
  const tau = 120 * smoothing;
  return 1 - Math.exp(-Math.max(0, dt) / tau);
}

/** Bilinear sample of `values` (`width` by `height`, row by row) at (x, y) in pixel coordinates (middles at +0.5). */
export function sample(values: Float32Array, width: number, height: number, x: number, y: number): number {
  const fx = Math.min(width - 1, Math.max(0, x - 0.5));
  const fy = Math.min(height - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const ax = fx - x0;
  const ay = fy - y0;
  const top = values[y0 * width + x0] * (1 - ax) + values[y0 * width + x1] * ax;
  const bottom = values[y1 * width + x0] * (1 - ax) + values[y1 * width + x1] * ax;
  return top * (1 - ay) + bottom * ay;
}

/** The sky (and the ground) of the last look, steadied. */
export class SkyView implements SkyLook {
  sky = new Float32Array(0);
  ground = new Float32Array(0);
  classes = new Uint8Array(0);
  share = 0;
  time = -Infinity;
  /** How the last look's frame became the model's picture; null before the first look. */
  framing: Framing | null = null;
  /** Bumped with every look, so that what is drawn from the view knows when to change. */
  version = 0;

  private sights: Float32Array | null = null;
  private sightsFor: Framing | null = null;

  /** The model's picture's size in the last look. */
  get width(): number {
    return this.framing?.modelWidth ?? 0;
  }

  get height(): number {
    return this.framing?.modelHeight ?? 0;
  }

  /** Forget what was seen: the next look is taken as it is. */
  forget(): void {
    this.framing = null;
    this.share = 0;
    this.time = -Infinity;
    this.version += 1;
  }

  /** Take a look in: mixed with the last one, carried over by the camera's turn between them. */
  take(look: Look, smoothing: number): void {
    const { framing } = look;
    const count = framing.modelWidth * framing.modelHeight;
    if (look.sky.length !== count) throw new Error(`A look of ${look.sky.length} values for a picture of ${count} pixels.`);
    const before = this.framing;
    const dt = look.time - this.time;
    const steady = before !== null && Number.isFinite(dt) && dt > 0 && dt < GAP_MS && angleBetween(before.rotation, framing.rotation) / (dt / 1000) < FASTEST_TURN;
    const mix = steady ? shareOfNew(dt, smoothing) : 1;

    const oldSky = this.sky;
    const oldGround = this.ground;
    const sky = new Float32Array(count);
    const ground = new Float32Array(count);
    const classes = look.classes && look.classes.length === count ? look.classes : null;

    if (mix >= 1 || !before || !steady) {
      sky.set(look.sky);
      if (classes) for (let k = 0; k < count; k += 1) ground[k] = GROUND[classes[k]];
    } else {
      if (!this.sights || !this.sightsFor || !sameFraming(this.sightsFor, framing)) {
        this.sights = sightsOf(framing);
        this.sightsFor = framing;
      }
      const sights = this.sights;
      // From this look's camera to the last look's.
      const m = relative(before.rotation, framing.rotation);
      const oldWidth = before.modelWidth;
      const oldHeight = before.modelHeight;
      for (let k = 0, s = 0; k < count; k += 1, s += 3) {
        const x = sights[s];
        const y = sights[s + 1];
        const z = sights[s + 2];
        const fresh = look.sky[k];
        const freshGround = classes ? GROUND[classes[k]] : 0;
        const at = seenAt(before, m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z);
        if (at && at[0] >= 0 && at[1] >= 0 && at[0] <= oldWidth && at[1] <= oldHeight) {
          const was = sample(oldSky, oldWidth, oldHeight, at[0], at[1]);
          const wasGround = sample(oldGround, oldWidth, oldHeight, at[0], at[1]);
          sky[k] = was + mix * (fresh - was);
          ground[k] = wasGround + mix * (freshGround - wasGround);
        } else {
          sky[k] = fresh;
          ground[k] = freshGround;
        }
      }
    }

    let skyPixels = 0;
    for (let k = 0; k < count; k += 1) if (sky[k] > 0.5) skyPixels += 1;
    this.sky = sky;
    this.ground = ground;
    this.classes = classes ? classes.slice() : new Uint8Array(count);
    this.share = skyPixels / count;
    this.framing = framing;
    this.time = look.time;
    this.version += 1;
  }

  /** How likely the line of sight `direction` (in the world, any length) is sky, as the last look saw it: null where it did not see it. */
  skyAlong(direction: readonly [number, number, number]): number | null {
    const framing = this.framing;
    if (!framing) return null;
    const r = framing.rotation;
    const [dx, dy, dz] = direction;
    // Into the camera's axes: the rotation transposed.
    const x = r[0] * dx + r[3] * dy + r[6] * dz;
    const y = r[1] * dx + r[4] * dy + r[7] * dz;
    const z = r[2] * dx + r[5] * dy + r[8] * dz;
    const at = seenAt(framing, x, y, z);
    if (!at || at[0] < 0 || at[1] < 0 || at[0] > framing.modelWidth || at[1] > framing.modelHeight) return null;
    return sample(this.sky, framing.modelWidth, framing.modelHeight, at[0], at[1]);
  }
}
