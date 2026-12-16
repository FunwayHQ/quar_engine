/**
 * The engine's world sized by how high the phone is held (`phoneHeight`).
 *
 * One camera cannot measure distances. Until the engine has measured them
 * from the phone's motion (its accelerometer, over a few seconds of moving
 * side to side), its world is in units of its own: the typical point of the
 * scene is taken to be 1.5 of them away. A page that knows, or guesses, how
 * high the phone was held above the floor when the session started has a
 * better guess than that once the engine has found the floor: the world is
 * made larger or smaller so that the floor lies that far below where the
 * phone started. Sizes are then as right as the height, and no better: the
 * world is still not in metres, and the measure from the phone's motion goes
 * on and replaces the guess.
 *
 * This decides when, and by how much. The engine back end tells the tracker
 * (`set_scale`) just before its next frame, and the page hears of it with
 * that frame (`onRescale`), as it does when the engine puts its world in
 * metres.
 */

import type { ARSurface } from '../types';
import type { Vec3 } from '../world';

/**
 * Once the world is sized, the same floor at the same height sizes it again
 * only where it has come this far from the height, as a share: a floor
 * fitted again to more points moves a little, and each sizing restarts the
 * measure from the phone's motion that is under way (two seconds of it).
 */
export const HEIGHT_DRIFT = 0.1;
/** A world within this share of the size the height says needs no sizing. */
export const SIZED_WITHIN = 0.01;
/** A floor that would make the world more than this many times larger, or smaller, is not believed. */
export const MOST_RESIZE = 4;

/** A floor the engine has found, as the sizing sees it. */
export interface FloorSeen {
  /** The surface's number. */
  id: number;
  /** How far below where the phone started it lies, in the world's units as they are. */
  below: number;
}

/**
 * The floor among the surfaces found, and how far below the world's origin
 * (where the phone started) its middle lies, along `up`; null where no floor
 * has been found, or it does not lie below the origin.
 *
 * Measured as `ARSession.aboveFloor` measures heights, so that once the
 * world is sized, where the phone started reads as high above the floor as
 * the page said. Not along the floor's own normal: in the site tests'
 * made-up room the floor was fitted 1.6 degrees off level, and its middle
 * lay 1.21 below where the phone started along up, 1.29 along its normal.
 */
export function floorSeen(surfaces: readonly ARSurface[], up: Vec3): FloorSeen | null {
  const floor = surfaces.find((surface) => surface.floor && !surface.upright);
  const length = Math.hypot(up[0], up[1], up[2]);
  if (!floor || !(length > 0)) return null;
  const c = floor.centre;
  const below = -(c[0] * up[0] + c[1] * up[1] + c[2] * up[2]) / length;
  return below > 0 ? { id: floor.id, below } : null;
}

/** A height in metres, or null where it is not one. */
export function heightOf(metres: number | null | undefined): number | null {
  return typeof metres === 'number' && Number.isFinite(metres) && metres > 0 ? metres : null;
}

export class HeightSizing {
  private told: number | null;
  /** The floor and the height the world was last sized by; null before it was. */
  private by: { floor: number; height: number } | null = null;

  constructor(height?: number | null) {
    this.told = heightOf(height);
  }

  /** How high the phone was held above the floor when the session started, in metres; null where the page has not said. */
  get height(): number | null {
    return this.told;
  }

  /** A new height (a positive number of metres); anything else leaves sizing aside from now on. */
  set height(metres: number | null) {
    this.told = heightOf(metres);
  }

  /** Whether the world has been sized by the height (or found to be as large as it says). */
  get sized(): boolean {
    return this.by !== null;
  }

  /** A new world: nothing has sized it. */
  reset(): void {
    this.by = null;
  }

  /**
   * After a frame, with the floor found (if any): how many times larger the
   * world is to be made for the floor to lie as far below where the phone
   * started as the height says, or 0 for no change. The first floor sizes
   * the world; another floor (the real one, where a table top was taken for
   * it) or another height sizes it again; the same floor at the same height
   * only where it has come `HEIGHT_DRIFT` from it.
   */
  update(floor: FloorSeen | null): number {
    const height = this.told;
    if (height === null || !floor || !(floor.below > 0)) return 0;
    const factor = height / floor.below;
    if (!(factor > 1 / MOST_RESIZE && factor < MOST_RESIZE)) return 0;
    const by = this.by;
    const same = by !== null && by.floor === floor.id && by.height === height;
    this.by = { floor: floor.id, height };
    return Math.abs(factor - 1) > (same ? HEIGHT_DRIFT : SIZED_WITHIN) ? factor : 0;
  }
}
