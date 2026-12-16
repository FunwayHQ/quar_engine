/**
 * Where the sky has been seen, all round: a map of the world's directions
 * (a degree of latitude and longitude each), each with how likely it is sky
 * and how lately it was seen.
 *
 * The sky is so far off that only the direction counts, so every look is
 * written into the map by the camera's turn, and the map tells where the sky
 * is in directions the last look did not see: the edge of the view that came
 * in while the camera turned since, or the sky behind the person. What is not
 * seen again fades in some seconds, since the world's directions drift a
 * little as tracking goes on.
 *
 * Directions: longitude from straight ahead at the session's start (-Z)
 * towards +X, latitude up from the horizon. Row 0 is straight up, column 0
 * straight behind.
 */

import { seenAt, sightThrough, type Framing } from './picture';
import { sample, type SkyView } from './view';

/** The map's columns (longitude) and rows (latitude): a degree each. */
export const MAP_WIDTH = 360;
export const MAP_HEIGHT = 180;

/** How long a direction stays known once it is out of view: its trust halves in this many milliseconds. */
const FADE_MS = 10000;

/** How much of a new look a direction seen lately takes. */
const RATE = 0.5;

/** The sine and cosine of each column's longitude and each row's latitude, at their middles. */
const COLUMN_SIN = new Float64Array(MAP_WIDTH);
const COLUMN_COS = new Float64Array(MAP_WIDTH);
const ROW_SIN = new Float64Array(MAP_HEIGHT);
const ROW_COS = new Float64Array(MAP_HEIGHT);
for (let c = 0; c < MAP_WIDTH; c += 1) {
  const lon = -Math.PI + ((c + 0.5) * 2 * Math.PI) / MAP_WIDTH;
  COLUMN_SIN[c] = Math.sin(lon);
  COLUMN_COS[c] = Math.cos(lon);
}
for (let r = 0; r < MAP_HEIGHT; r += 1) {
  const lat = Math.PI / 2 - ((r + 0.5) * Math.PI) / MAP_HEIGHT;
  ROW_SIN[r] = Math.sin(lat);
  ROW_COS[r] = Math.cos(lat);
}

/** The direction at the middle of a cell, in the world. */
export function cellDirection(column: number, row: number): [number, number, number] {
  return [ROW_COS[row] * COLUMN_SIN[column], ROW_SIN[row], -ROW_COS[row] * COLUMN_COS[column]];
}

/** The cell a direction falls in (any length; not zero). */
export function cellOf([x, y, z]: readonly [number, number, number]): [number, number] {
  const length = Math.hypot(x, y, z);
  const lon = Math.atan2(x, -z);
  const lat = Math.asin(Math.max(-1, Math.min(1, y / length)));
  const column = Math.min(MAP_WIDTH - 1, Math.max(0, Math.floor(((lon + Math.PI) / (2 * Math.PI)) * MAP_WIDTH)));
  const row = Math.min(MAP_HEIGHT - 1, Math.max(0, Math.floor(((Math.PI / 2 - lat) / Math.PI) * MAP_HEIGHT)));
  return [column, row];
}

export class SkyMap {
  /** How likely each direction is sky, 0 to 1, row by row. */
  readonly sky = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
  /** How lately each direction was seen: 1 in the last look, fading towards 0. */
  readonly seen = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
  /** Bumped with every change, so that what is drawn from the map knows when to change. */
  version = 0;
  private time = -Infinity;

  /** Forget everything seen. */
  forget(): void {
    this.sky.fill(0);
    this.seen.fill(0);
    this.time = -Infinity;
    this.version += 1;
  }

  /** Write the view's last look into the map. */
  take(view: SkyView): void {
    const framing = view.framing;
    if (!framing) return;
    this.fade(view.time);
    const r = framing.rotation;
    // Straight ahead in the world, and how far from it the picture reaches.
    const ahead: [number, number, number] = [-r[2], -r[5], -r[8]];
    const reach = reachOf(framing) + (2 * Math.PI) / 180;
    const lat = Math.asin(Math.max(-1, Math.min(1, ahead[1])));
    const lon = Math.atan2(ahead[0], -ahead[2]);
    const rowOf = (latitude: number) => ((Math.PI / 2 - latitude) / Math.PI) * MAP_HEIGHT;
    const firstRow = Math.max(0, Math.floor(rowOf(Math.min(Math.PI / 2, lat + reach))));
    const lastRow = Math.min(MAP_HEIGHT - 1, Math.ceil(rowOf(Math.max(-Math.PI / 2, lat - reach))));
    let columns: number[];
    if (Math.abs(lat) + reach >= Math.PI / 2 - 1e-6) {
      columns = Array.from({ length: MAP_WIDTH }, (_, c) => c);
    } else {
      const half = Math.asin(Math.min(1, Math.sin(reach) / Math.cos(lat)));
      const from = Math.floor(((lon - half + Math.PI) / (2 * Math.PI)) * MAP_WIDTH);
      const to = Math.ceil(((lon + half + Math.PI) / (2 * Math.PI)) * MAP_WIDTH);
      columns = [];
      for (let c = from; c <= to; c += 1) columns.push(((c % MAP_WIDTH) + MAP_WIDTH) % MAP_WIDTH);
    }
    const { modelWidth, modelHeight } = framing;
    let changed = false;
    for (let row = firstRow; row <= lastRow; row += 1) {
      const up = ROW_SIN[row];
      const out = ROW_COS[row];
      for (const column of columns) {
        const dx = out * COLUMN_SIN[column];
        const dy = up;
        const dz = -out * COLUMN_COS[column];
        const at = seenAt(framing, r[0] * dx + r[3] * dy + r[6] * dz, r[1] * dx + r[4] * dy + r[7] * dz, r[2] * dx + r[5] * dy + r[8] * dz);
        if (!at || at[0] < 0 || at[1] < 0 || at[0] > modelWidth || at[1] > modelHeight) continue;
        const k = row * MAP_WIDTH + column;
        const value = sample(view.sky, modelWidth, modelHeight, at[0], at[1]);
        const rate = Math.max(RATE, 1 - this.seen[k]);
        this.sky[k] += rate * (value - this.sky[k]);
        this.seen[k] = 1;
        changed = true;
      }
    }
    if (changed) this.version += 1;
  }

  /** How likely a direction is sky, where it was seen lately; null where it was not. */
  skyAt(direction: readonly [number, number, number], trusted = 0.3): number | null {
    const [column, row] = cellOf(direction);
    const k = row * MAP_WIDTH + column;
    return this.seen[k] >= trusted ? this.sky[k] : null;
  }

  /** The map as two bytes a direction (how likely sky, how lately seen), row by row, into `into` (MAP_WIDTH * MAP_HEIGHT * 2 bytes). */
  pack(into: Uint8Array): void {
    for (let k = 0, b = 0; k < this.sky.length; k += 1, b += 2) {
      into[b] = Math.round(Math.max(0, Math.min(1, this.sky[k])) * 255);
      into[b + 1] = Math.round(Math.max(0, Math.min(1, this.seen[k])) * 255);
    }
  }

  /** Let what was seen fade, by the time since the last look. */
  private fade(time: number): void {
    if (Number.isFinite(this.time) && time > this.time) {
      const keep = Math.pow(0.5, (time - this.time) / FADE_MS);
      for (let k = 0; k < this.seen.length; k += 1) this.seen[k] *= keep;
    }
    this.time = Math.max(this.time, time);
  }
}

/** How far from straight ahead the frame's corners are, in radians. */
export function reachOf(framing: Framing): number {
  let most = 0;
  for (const [i, j] of [
    [0, 0],
    [framing.modelWidth, 0],
    [0, framing.modelHeight],
    [framing.modelWidth, framing.modelHeight],
  ] as const) {
    const [x, y, z] = sightThrough(framing, i, j);
    most = Math.max(most, Math.acos(-z / Math.hypot(x, y, z)));
  }
  return most;
}
