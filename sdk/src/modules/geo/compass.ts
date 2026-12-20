/**
 * The compass, as browsers hand it over, set against the session's own
 * orientation.
 *
 * Two ways of being told where north is:
 *
 * - **Absolute orientation** (`deviceorientationabsolute`, Chrome on
 *   Android, or a `deviceorientation` event marked `absolute`): the phone's
 *   whole orientation against the Earth (x east, y north, z up), from which
 *   the heading of any of its axes follows.
 * - **Safari's compass heading** (`webkitCompassHeading`, on an iPhone): one
 *   number, in degrees clockwise from magnetic north, with its own accuracy
 *   (`webkitCompassAccuracy`, -1 where the compass is not calibrated).
 *   Apple's documentation does not say which axis of the phone it is the
 *   heading of when the phone is not lying flat: most likely the back (where
 *   the camera looks) when the phone is held up, and the top when it lies
 *   flat. So every likely way of reading it is weighed against the session's
 *   own orientation as the phone turns, as the engine weighs the gyroscope,
 *   and the way whose readings agree best is used; the back unless another
 *   is clearly better.
 *
 * Either way a reading says how far the session's world is turned from
 * north: the heading of an axis of the phone (from the compass) less the
 * heading of the same axis in the session's world (from the tracking). That
 * difference should be the same in every reading; its scatter says how far
 * to trust it. Readings taken while the phone turns quickly count for less
 * (a compass lags), and so do readings of an axis that points up or down.
 */

import { wrap180, wrap360 } from './earth';

/** A vector in the session's world, or the Earth's (east, north, up). */
export type Vec3 = [number, number, number];

const RAD = Math.PI / 180;

/** How long a reading keeps counting: half its weight after about 20 s. */
export const COMPASS_MEMORY_MS = 30000;

/** No compass is trusted to better than this, however many readings agree (a building's steel, a car, the phone's own case). */
export const COMPASS_FLOOR_DEG = 5;

/** Turning faster than this (degrees a second) a reading counts for half. */
export const COMPASS_TURNING_DEG_S = 45;

/** An accuracy this good (degrees) counts in full; worse counts for less. */
const GOOD_ACCURACY_DEG = 10;

/** Where Safari gives no accuracy, or says the compass is not calibrated. */
const UNKNOWN_ACCURACY_DEG = 30;

/** Readings' weight before the compass is believed at all (about six good ones). */
const LEAST_WEIGHT = 6;

/** How much more consistent another reading of Safari's heading must be than the back before it is used. */
const CLEARLY_BETTER = 0.03;

/** A compass reading as it came. */
export type CompassReading =
  | { kind: 'absolute'; time: number; alpha: number; beta: number; gamma: number }
  | { kind: 'webkit'; time: number; heading: number; accuracy: number | null };

/** The phone's axes in the session's world when a reading came. */
export interface PhoneAxes {
  /** Out of the back, where the camera looks. */
  back: Vec3;
  /** Towards the top of the phone. */
  top: Vec3;
  /** Towards its right side. */
  right: Vec3;
  /** How fast the phone was turning, in degrees a second. */
  turning: number;
}

/** The phone's axes in the Earth's frame (east, north, up) from absolute alpha, beta and gamma. */
export function axesOnEarth(alpha: number, beta: number, gamma: number): { back: Vec3; top: Vec3; right: Vec3 } {
  const ca = Math.cos(alpha * RAD);
  const sa = Math.sin(alpha * RAD);
  const cb = Math.cos(beta * RAD);
  const sb = Math.sin(beta * RAD);
  const cg = Math.cos(gamma * RAD);
  const sg = Math.sin(gamma * RAD);
  // R = Rz(alpha) Rx(beta) Ry(gamma), from the phone's axes to the Earth's.
  const right: Vec3 = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const top: Vec3 = [-sa * cb, ca * cb, sb];
  const out: Vec3 = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
  return { back: [-out[0], -out[1], -out[2]], top, right };
}

/** Degrees clockwise from north of a vector on the Earth (east, north, up). */
export function headingOnEarth(v: Vec3): number {
  return wrap360(Math.atan2(v[0], v[1]) / RAD);
}

/** Degrees clockwise from the world's -Z, seen from above, of a vector in the session's world (y up). */
export function yawInWorld(v: Vec3): number {
  return wrap360(Math.atan2(v[0], -v[2]) / RAD);
}

/** How level a vector in the session's world lies: the square of its length across the floor (1 level, 0 straight up or down). */
export function levelShare(v: Vec3): number {
  return v[0] * v[0] + v[2] * v[2];
}

/** The phone's top and right in the world, from the screen's up and right and how far the screen is turned (degrees). */
export function phoneAxesFromScreen(screenUp: Vec3, screenRight: Vec3, screenAngle: number): { top: Vec3; right: Vec3 } {
  const a = screenAngle * RAD;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return {
    top: [c * screenUp[0] - s * screenRight[0], c * screenUp[1] - s * screenRight[1], c * screenUp[2] - s * screenRight[2]],
    right: [c * screenRight[0] + s * screenUp[0], c * screenRight[1] + s * screenUp[1], c * screenRight[2] + s * screenUp[2]],
  };
}

/** One way of reading the compass, and its readings' running sums. */
class Way {
  cos = 0;
  sin = 0;
  weight = 0;
  squares = 0;
  readings = 0;
  last = 0;

  constructor(readonly name: string) {}

  add(time: number, offset: number, weight: number): void {
    if (this.last) {
      const keep = Math.exp(-Math.max(0, time - this.last) / COMPASS_MEMORY_MS);
      this.cos *= keep;
      this.sin *= keep;
      this.weight *= keep;
      this.squares *= keep * keep;
    }
    this.last = time;
    if (!(weight > 0)) return;
    this.cos += weight * Math.cos(offset * RAD);
    this.sin += weight * Math.sin(offset * RAD);
    this.weight += weight;
    this.squares += weight * weight;
    this.readings += 1;
  }

  /** How closely the readings agree, 0 to 1 (1: all the same). */
  get agreement(): number {
    return this.weight > 0 ? Math.hypot(this.cos, this.sin) / this.weight : 0;
  }

  get offset(): number {
    return wrap360(Math.atan2(this.sin, this.cos) / RAD);
  }

  /** How far the mean offset may be out, in degrees: the readings' scatter over the root of how many count, and the floor. */
  get spread(): number {
    const r = Math.min(Math.max(this.agreement, 1e-9), 1);
    const scatter = Math.sqrt(-2 * Math.log(r)) / RAD;
    const count = this.squares > 0 ? (this.weight * this.weight) / this.squares : 0;
    const ofTheMean = count > 0 ? scatter / Math.sqrt(count) : 180;
    return Math.hypot(ofTheMean, COMPASS_FLOOR_DEG);
  }
}

/** What the compass says of the session's world. */
export interface CompassEstimate {
  /** The heading of the world's -Z by the compass: degrees clockwise from magnetic north. */
  offset: number;
  /** How far it may be out, in degrees. */
  spread: number;
  /** Which compass: Chrome's absolute orientation, or Safari's heading. */
  source: 'absolute' | 'webkit';
  /** Which way of reading it is used: 'absolute', or for Safari's heading 'back', 'top' or 'either'. */
  reading: string;
  /** Readings that counted. */
  readings: number;
}

/**
 * The compass's readings set against the phone's axes in the world, every
 * likely way of reading them kept apart.
 */
export class CompassWeigher {
  private readonly ways = new Map<string, Way>();
  private source: 'absolute' | 'webkit' | null = null;

  /** Forget everything (the session's world began again, or was turned). */
  reset(): void {
    this.ways.clear();
    this.source = null;
  }

  /** Take in a reading, with the phone's axes in the world at its time. */
  add(reading: CompassReading, axes: PhoneAxes): void {
    if (this.source && this.source !== reading.kind) {
      // Absolute orientation wins over Safari's heading where both come.
      if (this.source === 'absolute') return;
      this.reset();
    }
    this.source = reading.kind;
    const turning = 1 / (1 + (axes.turning / COMPASS_TURNING_DEG_S) ** 2);
    if (reading.kind === 'absolute') {
      // The most level axis of the phone, on the Earth and in the world alike.
      const earth = axesOnEarth(reading.alpha, reading.beta, reading.gamma);
      let best: 'back' | 'top' | 'right' = 'back';
      for (const axis of ['top', 'right'] as const) if (levelShare(axes[axis]) > levelShare(axes[best])) best = axis;
      const offset = headingOnEarth(earth[best]) - yawInWorld(axes[best]);
      this.way('absolute').add(reading.time, offset, levelShare(axes[best]) * turning);
      return;
    }
    const accuracy = reading.accuracy !== null && reading.accuracy > 0 ? reading.accuracy : UNKNOWN_ACCURACY_DEG;
    const trust = Math.min(1, (GOOD_ACCURACY_DEG / accuracy) ** 2) * turning;
    const either = levelShare(axes.back) >= levelShare(axes.top) ? axes.back : axes.top;
    for (const [name, axis] of [['back', axes.back], ['top', axes.top], ['either', either]] as const) {
      this.way(name).add(reading.time, reading.heading - yawInWorld(axis), levelShare(axis) * trust);
    }
  }

  /** What the compass says so far, or null while it has not said enough. */
  estimate(): CompassEstimate | null {
    if (!this.source) return null;
    let chosen: Way | undefined;
    if (this.source === 'absolute') chosen = this.ways.get('absolute');
    else {
      chosen = this.ways.get('back');
      for (const name of ['either', 'top']) {
        const other = this.ways.get(name);
        if (other && chosen && other.weight >= LEAST_WEIGHT && other.agreement > chosen.agreement + CLEARLY_BETTER) chosen = other;
      }
    }
    if (!chosen || chosen.weight < LEAST_WEIGHT) return null;
    return { offset: chosen.offset, spread: chosen.spread, source: this.source, reading: chosen.name, readings: chosen.readings };
  }

  /** Every way of reading the compass, for a readout: its offset, agreement and weight. */
  wayReadings(): { name: string; offset: number; agreement: number; weight: number }[] {
    return [...this.ways.values()].map((w) => ({ name: w.name, offset: wrap180(w.offset), agreement: w.agreement, weight: w.weight }));
  }

  private way(name: string): Way {
    let way = this.ways.get(name);
    if (!way) {
      way = new Way(name);
      this.ways.set(name, way);
    }
    return way;
  }
}
