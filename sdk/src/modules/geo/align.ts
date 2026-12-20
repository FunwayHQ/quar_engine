/**
 * How the session's world lies on the map: the heading of its -Z, where its
 * origin is, and how many metres one of its units is. Fitted to everything
 * known at once:
 *
 * - **The compass** says the heading, to within its spread.
 * - **GPS fixes**, each paired with where the camera was in the world when
 *   it was taken, say where the world is and, once the phone has travelled,
 *   which way it lies and how large it is: a walk of 30 m with fixes good to
 *   5 m gives the heading to within about 10 degrees, and better as it goes
 *   on. The tracking says how the phone moved between fixes far better than
 *   GPS can, so fixes are never used to move the camera, only to lay the
 *   whole walk on the map.
 * - **The session's own measure**: one unit is a metre on the browser's AR,
 *   and on QUAR's engine once it has measured metres (to within about a
 *   tenth); sized by the phone's height, less certain; otherwise unknown.
 *
 * A least-squares fit of the four (heading, east, north and the logarithm of
 * the size) with each fix weighed by its accuracy, fixes far off the others
 * counting for less (Huber), and older fixes fading over five minutes (the
 * tracking drifts on a long walk, and GPS errors come and go). Where the
 * walk alone says the heading well, and the compass plainly disagrees with
 * it (a steel bridge, a car parked beside the phone), the compass is left
 * out.
 */

import { LocalFrame, type GeoPlace } from './earth';

const RAD = Math.PI / 180;

/** Fixes fade over this long. */
export const FIX_MEMORY_MS = 300000;
/** A fix is kept for the fit this long after the last kept, or once the camera has gone this far (metres) since; others only stand in for a worse one. */
export const FIX_EVERY_MS = 4000;
export const FIX_EVERY_M = 2;
/** At most this many fixes are kept. */
export const MOST_FIXES = 240;
/** A fix is taken to be this far out at least (metres), whatever the browser says of it. */
export const FIX_LEAST_SPREAD_M = 2;
/** Fixes further out than this many times their spread count for less. */
const HUBER = 2.5;
/** The walk alone must give the heading this well (degrees) before it can overrule the compass. */
export const WALK_OVERRULES_DEG = 12;

/** A GPS fix, with where the camera was in the session's world when it was taken. */
export interface PairedFix {
  time: number;
  place: GeoPlace;
  /** The browser's accuracy, in metres. */
  accuracy: number;
  /** The camera's place in the world, across the floor: x and z. */
  x: number;
  z: number;
}

interface Kept {
  time: number;
  east: number;
  north: number;
  spread: number;
  x: number;
  z: number;
}

/** How the world lies on the map, and how well that is known. */
export interface Lie {
  /** The heading of the world's -Z, degrees clockwise from true north. */
  heading: number;
  /** How far the heading may be out, in degrees; null while nothing says. */
  headingSpread: number | null;
  /** Metres east and north of the local frame's origin of the world's origin. */
  east: number;
  north: number;
  /** How far the world's place may be out, in metres; null before a fix. */
  placeSpread: number | null;
  /** Metres in one unit of the world. */
  scale: number;
  /** What says the heading. */
  from: 'compass' | 'walk' | 'both' | 'none';
  /** Whether the compass was left out for disagreeing with the walk. */
  compassOverruled: boolean;
  /** How far the camera has gone across the floor over the fixes kept (the spread of their places), in metres. */
  walked: number;
}

/** The fit's four unknowns: heading (radians), east, north, and the logarithm of the scale. */
type Params = [number, number, number, number];

function solve4(h: number[][], b: number[]): number[] | null {
  const m = h.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < 4; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < 4; r += 1) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    if (!(Math.abs(m[pivot][c]) > 1e-300)) return null;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    for (let r = 0; r < 4; r += 1) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 5; k += 1) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[4] / row[i]);
}

function inverse4(h: number[][]): number[][] | null {
  const out: number[][] = [];
  for (let c = 0; c < 4; c += 1) {
    const e = [0, 0, 0, 0];
    e[c] = 1;
    const col = solve4(h, e);
    if (!col) return null;
    out.push(col);
  }
  // Symmetric: columns are rows.
  return out;
}

function wrapPi(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class Alignment {
  /** The map's frame: metres east and north of the first fix. */
  frame: LocalFrame | null = null;
  private kept: Kept[] = [];
  private params: Params = [0, 0, 0, 0];
  private compass: { heading: number; spread: number } | null = null;
  private scaleSpread = 1;
  private solved: Lie | null = null;

  /**
   * Lay the world on the map exactly: its origin at a place, its -Z at a
   * heading (degrees from true north), one unit a metre. For a stand-in
   * where there is neither GPS nor a compass (the desktop preview).
   */
  standIn(place: GeoPlace, heading: number): void {
    this.reset();
    this.frame = new LocalFrame(place);
    this.params = [heading * RAD, 0, 0, 0];
    this.solved = {
      heading: ((heading % 360) + 360) % 360, headingSpread: 0, east: 0, north: 0, placeSpread: 0,
      scale: 1, from: 'compass', compassOverruled: false, walked: 0,
    };
  }

  /** Begin again (a new world). */
  reset(): void {
    this.frame = null;
    this.kept = [];
    this.params = [0, 0, 0, 0];
    this.compass = null;
    this.solved = null;
  }

  /** The compass's word on the heading of the world's -Z (degrees from true north), or null for none. */
  setCompass(heading: number | null, spread = 10): void {
    this.compass = heading === null ? null : { heading: heading * RAD, spread: spread * RAD };
  }

  /** How sure the session is of its own size: the spread of the logarithm of metres per unit (0.02 for a tenth of a percent or so, 1 for nothing known). */
  setScaleSpread(spread: number): void {
    this.scaleSpread = Math.max(spread, 1e-3);
  }

  /** The world was made `factor` times larger: what is kept goes with it. */
  rescale(factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    for (const k of this.kept) {
      k.x *= factor;
      k.z *= factor;
    }
    this.params[3] -= Math.log(factor);
  }

  /** Take in a fix. Returns whether it was kept for the fit. */
  addFix(fix: PairedFix): boolean {
    if (!this.frame) {
      this.frame = new LocalFrame(fix.place);
      const s = Math.exp(this.params[3]);
      const [e, n] = this.rotate(fix.x, fix.z, this.params[0], s);
      this.params[1] = -e;
      this.params[2] = -n;
    }
    const [east, north] = this.frame.toLocal(fix.place);
    const spread = Math.max(FIX_LEAST_SPREAD_M, fix.accuracy / 2);
    const entry: Kept = { time: fix.time, east, north, spread, x: fix.x, z: fix.z };
    const last = this.kept[this.kept.length - 1];
    const metres = Math.exp(this.params[3]);
    if (last && fix.time - last.time < FIX_EVERY_MS && Math.hypot(fix.x - last.x, fix.z - last.z) * metres < FIX_EVERY_M) {
      if (spread < last.spread) this.kept[this.kept.length - 1] = entry;
      return false;
    }
    this.kept.push(entry);
    if (this.kept.length > MOST_FIXES) this.kept.shift();
    return true;
  }

  /** How many fixes the fit uses. */
  get fixes(): number {
    return this.kept.length;
  }

  /** The fit as it stands (solve first). */
  get lie(): Lie | null {
    return this.solved;
  }

  /**
   * Fit the world to the map with everything known now. Returns how it lies,
   * or null while nothing is known (no compass and no fix).
   */
  solve(now: number): Lie | null {
    if (!this.frame && !this.compass) return (this.solved = null);
    const walked = this.walked();
    const withCompass = this.fit(now, true);
    let lie = withCompass;
    if (this.compass && this.kept.length >= 3) {
      const walk = this.fit(now, false);
      if (walk.headingSpread !== null && walk.headingSpread < WALK_OVERRULES_DEG) {
        const apart = Math.abs(((walk.heading - this.compass.heading / RAD + 540) % 360) - 180);
        const allowed = 3 * Math.hypot(walk.headingSpread, this.compass.spread / RAD);
        if (apart > allowed) lie = { ...walk, compassOverruled: true };
      }
    }
    this.params = [lie.heading * RAD, lie.east, lie.north, Math.log(lie.scale)];
    lie.walked = walked;
    return (this.solved = lie);
  }

  /** A place in the world (x and z across the floor) as metres east and north in the map's frame. */
  toMap(x: number, z: number): [number, number] {
    const [phi, te, tn, ls] = this.params;
    const [e, n] = this.rotate(x, z, phi, Math.exp(ls));
    return [e + te, n + tn];
  }

  /** Metres east and north in the map's frame as a place in the world (x and z across the floor). */
  toWorld(east: number, north: number): [number, number] {
    const [phi, te, tn, ls] = this.params;
    const s = Math.exp(ls);
    const de = east - te;
    const dn = north - tn;
    const x = (Math.cos(phi) * de - Math.sin(phi) * dn) / s;
    const y = (Math.sin(phi) * de + Math.cos(phi) * dn) / s;
    return [x, -y];
  }

  private rotate(x: number, z: number, phi: number, s: number): [number, number] {
    const y = -z;
    return [s * (x * Math.cos(phi) + y * Math.sin(phi)), s * (-x * Math.sin(phi) + y * Math.cos(phi))];
  }

  /** The rms distance of the kept fixes' camera places from their middle, in metres. */
  private walked(): number {
    if (this.kept.length < 2) return 0;
    const s = Math.exp(this.params[3]);
    let mx = 0;
    let mz = 0;
    for (const k of this.kept) {
      mx += k.x;
      mz += k.z;
    }
    mx /= this.kept.length;
    mz /= this.kept.length;
    let sum = 0;
    for (const k of this.kept) sum += (k.x - mx) ** 2 + (k.z - mz) ** 2;
    return Math.sqrt(sum / this.kept.length) * s;
  }

  private fit(now: number, useCompass: boolean): Lie {
    const compass = useCompass ? this.compass : null;
    const q: Params = [...this.params];
    // Without the compass, a start for the heading from the walk itself
    // (the rotation that best lays the camera's places on the fixes').
    if (!compass && this.kept.length >= 2) {
      const start = this.procrustes(now);
      if (start !== null) q[0] = start;
    } else if (compass && !this.solved) q[0] = compass.heading;
    if (this.frame && this.kept.length && !this.solved) {
      const k = this.kept[this.kept.length - 1];
      const [e, n] = this.rotate(k.x, k.z, q[0], Math.exp(q[3]));
      q[1] = k.east - e;
      q[2] = k.north - n;
    }
    let h: number[][] = [];
    for (let round = 0; round < 10; round += 1) {
      h = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
      const b = [0, 0, 0, 0];
      const s = Math.exp(q[3]);
      for (const k of this.kept) {
        const fade = Math.exp(-Math.max(0, now - k.time) / FIX_MEMORY_MS);
        const [re, rn] = this.rotate(k.x, k.z, q[0], s);
        const pe = re + q[1];
        const pn = rn + q[2];
        const de = k.east - pe;
        const dn = k.north - pn;
        const off = Math.hypot(de, dn) / k.spread;
        let w = fade / (k.spread * k.spread);
        if (off > HUBER) w *= HUBER / off;
        const rows: [number[], number][] = [
          [[rn, 1, 0, re], de],
          [[-re, 0, 1, rn], dn],
        ];
        for (const [j, r] of rows) {
          for (let a = 0; a < 4; a += 1) {
            b[a] += w * j[a] * r;
            for (let c = 0; c < 4; c += 1) h[a][c] += w * j[a] * j[c];
          }
        }
      }
      if (compass) {
        const v = compass.spread * compass.spread;
        h[0][0] += 1 / v;
        b[0] += wrapPi(compass.heading - q[0]) / v;
      }
      const vs = this.scaleSpread * this.scaleSpread;
      h[3][3] += 1 / vs;
      b[3] += -q[3] / vs;
      // Keep the unknowns nothing speaks for where they are.
      h[0][0] += 1e-8;
      h[1][1] += 1e-10;
      h[2][2] += 1e-10;
      const step = solve4(h, b);
      if (!step) break;
      q[0] = wrapPi(q[0] + step[0]);
      q[1] += step[1];
      q[2] += step[2];
      q[3] += Math.max(-1, Math.min(1, step[3]));
      if (Math.abs(step[0]) < 1e-7 && Math.hypot(step[1], step[2]) < 1e-5 && Math.abs(step[3]) < 1e-7) break;
    }
    const cov = inverse4(h);
    const headingSpread = cov && cov[0][0] > 0 ? Math.sqrt(cov[0][0]) / RAD : null;
    const known = (compass ? 1 : 0) + (headingSpread !== null && headingSpread < 45 ? 1 : 0);
    const walkSays = this.kept.length >= 2 && headingSpread !== null && (!compass || headingSpread < compass.spread / RAD / 1.5);
    let from: Lie['from'] = 'none';
    if (compass && walkSays) from = 'both';
    else if (compass) from = 'compass';
    else if (walkSays && known) from = 'walk';
    let placeSpread: number | null = null;
    const last = this.kept[this.kept.length - 1];
    if (last && cov) {
      // How far the place of the camera at the last fix may be out, by the fit.
      const s = Math.exp(q[3]);
      const [re, rn] = this.rotate(last.x, last.z, q[0], s);
      const along = (j: number[]): number => j.reduce((sum, a, i) => sum + a * j.reduce((t, b, k) => t + cov[i][k] * b, 0), 0);
      const fitted = Math.sqrt(Math.max(0, (along([rn, 1, 0, re]) + along([-re, 0, 1, rn])) / 2));
      // GPS errors hang together over minutes: no fit is better than half the best fix lately.
      const recent = this.kept.slice(-5).reduce((least, k) => Math.min(least, k.spread), Infinity);
      placeSpread = Math.max(fitted, recent / 2);
    }
    const heading = ((q[0] / RAD) % 360 + 360) % 360;
    return {
      heading,
      headingSpread: from === 'none' ? null : headingSpread,
      east: q[1],
      north: q[2],
      placeSpread,
      scale: Math.exp(q[3]),
      from,
      compassOverruled: false,
      walked: 0,
    };
  }

  /** The heading that best lays the camera's places on the fixes' (weighted), or null where they are all in one place. */
  private procrustes(now: number): number | null {
    let sw = 0;
    let mx = 0;
    let my = 0;
    let me = 0;
    let mn = 0;
    for (const k of this.kept) {
      const w = Math.exp(-Math.max(0, now - k.time) / FIX_MEMORY_MS) / (k.spread * k.spread);
      sw += w;
      mx += w * k.x;
      my += w * -k.z;
      me += w * k.east;
      mn += w * k.north;
    }
    if (!(sw > 0)) return null;
    mx /= sw;
    my /= sw;
    me /= sw;
    mn /= sw;
    let cross = 0;
    let dot = 0;
    for (const k of this.kept) {
      const w = Math.exp(-Math.max(0, now - k.time) / FIX_MEMORY_MS) / (k.spread * k.spread);
      const px = k.x - mx;
      const py = -k.z - my;
      const ge = k.east - me;
      const gn = k.north - mn;
      cross += w * (px * gn - py * ge);
      dot += w * (px * ge + py * gn);
    }
    if (Math.hypot(cross, dot) < 1e-9) return null;
    // The fit's rotation turns the world the other way from the usual sense.
    return -Math.atan2(cross, dot);
  }
}
