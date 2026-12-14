/**
 * Things of known size seen in the camera's picture: a QR code, a registered
 * picture. `TargetAnchor` keeps one in the world the session tracks in;
 * `PictureWay` says which way up to look at the browser's camera picture.
 *
 * These came from the site's demos (the QR anchor and the image target),
 * which use them as they are here.
 */

import { turnedOver } from './picture';
import type { ARCameraPicture } from './types';
import { WAY_UP_KEY } from './webxr/wayUp';

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

/** `v` turned by the quaternion `q` = [x, y, z, w]. */
function rotate(q: ArrayLike<number>, v: ArrayLike<number>): Vec3 {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

function multiply(a: ArrayLike<number>, b: ArrayLike<number>): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function conjugate(q: ArrayLike<number>): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}

function distance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** A frame in which the target was seen, as `TargetAnchor` keeps it. */
export interface TargetSighting {
  /** Where the camera was, in the world's units. */
  camera: Vec3;
  /** Where the camera was as the target has it: in the target's own axes, in metres. */
  fromTarget: Vec3;
  /** How far the target was, in metres. */
  away: number;
}

/**
 * Keeps a target of known size (a QR code, a registered picture) in the
 * world the session tracks in, and works out how many of the world's units
 * make a metre.
 *
 * A detector says where the target is from the camera, in metres (its
 * printed size is known). The session says where the camera is in the
 * world, in units of its own on the engine (one camera cannot measure
 * distance; `units` is 'assumed'), in metres on the browser's own AR. One
 * sighting ties the two together in direction but not in size. Two
 * sightings from different places do both: the camera moved so many metres
 * by the target's account and so many units by the session's. With that
 * known, the target has a place in the world, and what stands on it can
 * stay there after the target has left the view.
 *
 * Everything here is in the scene's axes (X right, Y up, Z towards the
 * viewer), as the session's camera and a target's pose read once its Y and
 * Z are negated. Quaternions are [x, y, z, w].
 */
export class TargetAnchor {
  /** The units per metre given by `knowScale`, or null. */
  known: number | null = null;
  /** The sightings kept, a couple of centimetres apart, forty at most. */
  sightings: TargetSighting[] = [];
  /**
   * How many of the world's units make a metre; null until two sightings
   * far enough apart agree, unless it is known (`knowScale`).
   */
  unitsPerMetre: number | null = null;
  /**
   * The page's guess at the units per metre, used to place the target until
   * they are measured (null: one unit to the metre). A target placed by a
   * guess looks right from where it was seen, and slides against the
   * picture as the camera travels, by as much as the guess is wrong.
   */
  guess: number | null = null;
  /** Where the target is in the world (null until first seen). */
  position: Vec3 | null = null;
  /** How the target is turned in the world (null until first seen). */
  rotation: Quat | null = null;

  constructor() {
    this.forget();
  }

  /** Start over: the session has begun a new world. A scale given by `knowScale` stays. */
  forget(): void {
    this.sightings = [];
    this.unitsPerMetre = this.known ?? null;
    this.guess = null;
    this.position = null;
    this.rotation = null;
  }

  /**
   * The world's units are known (1: the browser's AR, in metres, or the
   * engine once it has put its world in metres), or, with null, are to be
   * measured again from sightings.
   */
  knowScale(unitsPerMetre: number | null): void {
    this.known = unitsPerMetre ?? null;
    this.unitsPerMetre = this.known;
  }

  /**
   * The target's size was changed. Its distance in metres was worked out
   * from the old size, and so was what was measured from it.
   */
  measureAgain(): void {
    this.sightings = [];
    this.unitsPerMetre = this.known;
  }

  /**
   * The world was made `factor` times larger about its origin (the engine
   * put it in metres: the session's `onRescale`). What was measured and
   * placed in its units goes with it. The target's own measure is kept: it
   * agrees with the target's size as set, and a size set wrong is then
   * still drawn right.
   */
  rescaled(factor: number): void {
    for (const sighting of this.sightings) sighting.camera = sighting.camera.map((v) => v * factor) as Vec3;
    if (this.unitsPerMetre !== null && this.known === null) this.unitsPerMetre *= factor;
    if (this.guess !== null) this.guess *= factor;
    if (this.position) this.position = this.position.map((v) => v * factor) as Vec3;
  }

  /** The units per metre the target is placed with: measured or known, else the guess, else 1. */
  units(): number {
    return this.unitsPerMetre ?? this.guess ?? 1;
  }

  /**
   * A frame in which the target was seen. `cameraPosition` and
   * `cameraRotation` are where the session had the camera; `targetPosition`
   * (metres) and `targetRotation` are the target as seen from the camera,
   * in a Three.js camera's axes. Returns whether the scale is known.
   */
  see(
    cameraPosition: ArrayLike<number>,
    cameraRotation: ArrayLike<number>,
    targetPosition: ArrayLike<number>,
    targetRotation: ArrayLike<number>,
  ): boolean {
    // Where the camera is as the target has it: in the target's own axes,
    // in metres.
    const back: Vec3 = [-targetPosition[0], -targetPosition[1], -targetPosition[2]];
    const fromTarget = rotate(conjugate(targetRotation), back);
    const away = Math.hypot(targetPosition[0], targetPosition[1], targetPosition[2]);
    const last = this.sightings[this.sightings.length - 1];
    // Sightings are kept a couple of centimetres apart, forty at most.
    if (!last || distance(last.fromTarget, fromTarget) >= 0.02) {
      this.sightings.push({ camera: [cameraPosition[0], cameraPosition[1], cameraPosition[2]], fromTarget, away });
      if (this.sightings.length > 40) this.sightings.shift();
      this.measure();
    }

    // The target's place in the world, by this sighting. Before the scale
    // is known any scale puts it in the right place on screen for this very
    // frame; a good guess keeps it near its place as the camera travels.
    const scale = this.units();
    const offset = rotate(cameraRotation, [targetPosition[0] * scale, targetPosition[1] * scale, targetPosition[2] * scale]);
    this.position = [cameraPosition[0] + offset[0], cameraPosition[1] + offset[1], cameraPosition[2] + offset[2]];
    this.rotation = multiply(cameraRotation, targetRotation);
    return this.unitsPerMetre !== null;
  }

  /**
   * How many of the world's units the camera travelled for each metre the
   * target saw it travel, over every pair of sightings far enough apart for
   * the difference to stand clear of the noise in either. The middle value
   * is taken, once there are a few and they agree.
   */
  measure(): void {
    if (this.known) return;
    const ratios: number[] = [];
    for (let i = 0; i < this.sightings.length; i += 1) {
      for (let j = i + 1; j < this.sightings.length; j += 1) {
        const a = this.sightings[i];
        const b = this.sightings[j];
        const metres = distance(a.fromTarget, b.fromTarget);
        if (metres < Math.max(0.04, 0.08 * Math.min(a.away, b.away))) continue;
        const units = distance(a.camera, b.camera);
        if (units > 0) ratios.push(units / metres);
      }
    }
    if (ratios.length < 3) return;
    ratios.sort((a, b) => a - b);
    const at = (share: number): number => ratios[Math.min(ratios.length - 1, Math.floor(share * ratios.length))];
    const middle = at(0.5);
    // The middle half of them within a third of the middle value: they agree.
    if (at(0.75) - at(0.25) <= 0.33 * middle) this.unitsPerMetre = middle;
  }
}

/** With the way kept and nothing found, every so many looks the other way is tried, in case the browser changed. */
export const PICTURE_WAY_PROBE_EVERY = 8;

/** Which way up the browser's camera picture comes, as far as `PictureWay` knows. */
export interface PictureWayState {
  /** Whether something found in a picture has told (now or on an earlier visit). */
  known: boolean;
  /** Whether the picture comes upside down (to be looked at `turnedOver`). */
  turned: boolean;
  /** Whether that was kept from an earlier visit. */
  remembered: boolean;
}

/** One look at a camera picture, as `PictureWay.look` chooses it. */
export interface PictureLook {
  /** The picture to look in: as it came, or turned over. */
  seen: ARCameraPicture;
  /** Whether `seen` is the picture turned over. */
  turned: boolean;
  /** Whether what is found in it counts without telling the way up itself. */
  trusted: boolean;
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    // Storage refused (some private windows).
    return null;
  }
}

/**
 * Which way up to look at the camera's picture. The browser's own AR does
 * not say which way up it hands its picture over (`orientationKnown`
 * false). Until something found in it has told (a code that reads, a
 * picture matched on many points), the picture is looked at one way and the
 * other by turns, and the way that told is kept on the device. With the way
 * kept and nothing found, every eighth look tries the other way. On the
 * engine the picture's way up is known, and it is looked at as it is; on
 * the browser's AR the session learns it from how the picture moves as the
 * phone turns, and from then on hands the picture over the right way up.
 */
export class PictureWay {
  way: PictureWayState;
  /** Looks so far in this world. */
  looks = 0;
  /** Looks in a row that found nothing. */
  unfound = 0;
  /** Whether the pictures come the right way up already (the session knows the way). */
  given = false;

  constructor() {
    this.way = PictureWay.remembered();
  }

  /** The way kept on this device by an earlier visit, if any (under `WAY_UP_KEY`, shared with the session). */
  static remembered(): PictureWayState {
    try {
      const kept = storage()?.getItem(WAY_UP_KEY);
      if (kept === 'as-read' || kept === 'turned-over') return { known: true, turned: kept === 'turned-over', remembered: true };
    } catch {
      // No storage here: found again each visit.
    }
    return { known: false, turned: false, remembered: false };
  }

  /** A new world: the looks are counted afresh (what was learned of the browser stays). */
  restart(): void {
    this.looks = 0;
    this.unfound = 0;
  }

  /** The picture to look in this time. */
  look(picture: ARCameraPicture): PictureLook {
    let turned = false;
    this.given = picture.orientationKnown;
    if (!picture.orientationKnown) {
      if (!this.way.known) turned = this.looks % 2 === 1;
      else turned = this.unfound > 0 && this.unfound % PICTURE_WAY_PROBE_EVERY === 0 ? !this.way.turned : this.way.turned;
    }
    this.looks += 1;
    return {
      seen: turned ? turnedOver(picture) : picture,
      turned,
      trusted: picture.orientationKnown || (this.way.known && turned === this.way.turned),
    };
  }

  /**
   * What the look found: `told`, whether something found said the picture
   * was the right way up (a code that reads, a picture matched on many
   * points).
   */
  found(picture: ARCameraPicture, turned: boolean, told: boolean): void {
    if (!told) {
      this.unfound += 1;
      return;
    }
    this.unfound = 0;
    if (picture.orientationKnown || (this.way.known && this.way.turned === turned)) return;
    this.way = { known: true, turned, remembered: false };
    try {
      storage()?.setItem(WAY_UP_KEY, turned ? 'turned-over' : 'as-read');
    } catch {
      // Not kept between visits, then.
    }
  }

  /** The way up in words, for a readout. */
  label(): string {
    if (!this.way.known) return this.given ? "Known from the phone's motion" : 'Not known yet';
    return `${this.way.turned ? 'Turned over' : 'As read'}${this.way.remembered ? ' (remembered)' : ''}`;
  }
}
