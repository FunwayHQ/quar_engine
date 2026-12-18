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
 * What is drawn from the map (`pack`) also guesses the directions not seen
 * lately, from what was seen beside them at the same height and below them:
 * at a turn's leading edge, what comes into view before the model has looked
 * at it is drawn as the sky beside it, not left as the day showing through a
 * night. A guess is never taken for a sight: `skyAt` says nothing of it.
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

/**
 * How far a guess reaches from what was seen, in degrees: its trust falls
 * by e over this many (a guess is drawn in full to about 12 degrees, the
 * shader's `smoothstep(0.15, 0.45, trust)`, and not at all from about 28).
 * A turn of 30 degrees a second takes the view 9 degrees past the last look
 * in the 0.3 s a slow phone may take between two looks.
 */
export const GUESS_REACH_DEG = 15;

/** Trust below this is nothing: a row no more trusted than this is not guessed along. */
const NOTHING = 1e-3;

/** The sine and cosine of each column's longitude and each row's latitude, at their middles. */
const COLUMN_SIN = new Float64Array(MAP_WIDTH);
const COLUMN_COS = new Float64Array(MAP_WIDTH);
const ROW_SIN = new Float64Array(MAP_HEIGHT);
const ROW_COS = new Float64Array(MAP_HEIGHT);
/** How much of a guess's trust is left one column further along each row: a column is cos(latitude) degrees there. */
const ROW_DECAY = new Float64Array(MAP_HEIGHT);
/** How much is left one row further up. */
const UP_DECAY = Math.exp(-1 / GUESS_REACH_DEG);
for (let c = 0; c < MAP_WIDTH; c += 1) {
  const lon = -Math.PI + ((c + 0.5) * 2 * Math.PI) / MAP_WIDTH;
  COLUMN_SIN[c] = Math.sin(lon);
  COLUMN_COS[c] = Math.cos(lon);
}
for (let r = 0; r < MAP_HEIGHT; r += 1) {
  const lat = Math.PI / 2 - ((r + 0.5) * Math.PI) / MAP_HEIGHT;
  ROW_SIN[r] = Math.sin(lat);
  ROW_COS[r] = Math.cos(lat);
  ROW_DECAY[r] = Math.exp(-ROW_COS[r] / GUESS_REACH_DEG);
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
  /** The most any cell of each row is trusted (or a little more): rows trusted no more than `NOTHING` are not guessed along. */
  private readonly rowTrust = new Float32Array(MAP_HEIGHT);
  /**
   * The map as drawn: how far each direction is trusted (seen or guessed),
   * and how likely it is sky times that trust (so that the blend weighs it).
   */
  private readonly drawnTrust = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
  private readonly drawnWeighed = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
  /** Rows of the blend, blended across (how likely sky weighed, then how far trusted), and the sky carried up each column. */
  private readonly rowAbove = new Float32Array(2 * MAP_WIDTH);
  private readonly rowHere = new Float32Array(2 * MAP_WIDTH);
  private readonly rowBelow = new Float32Array(2 * MAP_WIDTH);
  private readonly carried = new Float32Array(MAP_WIDTH);

  /** Forget everything seen. */
  forget(): void {
    this.sky.fill(0);
    this.seen.fill(0);
    this.rowTrust.fill(0);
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
        this.rowTrust[row] = 1;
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

  /**
   * The map as it is drawn, two bytes a direction (how likely sky, and how
   * far that is trusted), row by row, into `into` (MAP_WIDTH * MAP_HEIGHT * 2
   * bytes). Where a direction was seen, what was seen, as lately as it was;
   * where it was not seen lately, what its neighbours say (`guess`), trusted
   * as far as they are and less with the distance from them. Each cell is
   * then blended with its neighbours (`blend`), so that the edges between
   * what is sky and what is not, and between what was seen and what is
   * guessed, do not show the map's degree steps.
   */
  pack(into: Uint8Array): void {
    // Nothing below the lowest row seen is guessed, and the blend reaches one row further.
    let lowest = MAP_HEIGHT - 1;
    while (lowest >= 0 && this.rowTrust[lowest] <= NOTHING) lowest -= 1;
    const rows = lowest < 0 ? 0 : Math.min(MAP_HEIGHT, lowest + 2);
    this.guess(rows);
    this.blend(rows);
    const weighed = this.drawnWeighed;
    const trust = this.drawnTrust;
    // Rounded, and kept between 0 and 255, as they are written.
    const bytes = new Uint8ClampedArray(into.buffer, into.byteOffset, into.length);
    const end = rows * MAP_WIDTH;
    for (let k = 0, b = 0; k < end; k += 1, b += 2) {
      const t = trust[k];
      bytes[b] = t > 1e-6 ? (weighed[k] / t) * 255 : 0;
      bytes[b + 1] = t * 255;
    }
    bytes.fill(0, 2 * end);
  }

  /**
   * What each direction of the first `rows` rows is likely to be, and how far
   * that is trusted (`drawnWeighed`, `drawnTrust`): what was seen there, and
   * where it was not seen lately, what was seen beside it at the same height
   * (both ways round, the nearest first) and below it (sky goes on up;
   * nothing else does, and what is seen not to be sky stops it). A guess is
   * trusted as far as what it comes from, by e less over `GUESS_REACH_DEG`,
   * so it fades as the map does.
   */
  private guess(rows: number): void {
    const { sky, seen, rowTrust, carried } = this;
    // The guess's value, until it is put together with what was seen.
    const value = this.drawnWeighed;
    const trust = this.drawnTrust;
    const width = MAP_WIDTH;
    for (let row = 0; row < rows; row += 1) {
      const base = row * width;
      if (rowTrust[row] <= NOTHING) {
        value.fill(0, base, base + width);
        trust.fill(0, base, base + width);
        continue;
      }
      const decay = ROW_DECAY[row];
      // Once round each way from the row's most trusted cell, which nothing
      // carried to it can outweigh: the guess from the left of each cell,
      // and then from its right (the cell itself left out of both), the
      // nearest seen counting most.
      let most = base;
      for (let k = base + 1; k < base + width; k += 1) if (seen[k] > seen[most]) most = k;
      const end = base + width;
      let t = seen[most];
      let v = sky[most];
      for (let k = most + 1; ; k += 1) {
        if (k === end) k = base;
        t *= decay;
        value[k] = v;
        trust[k] = t;
        if (k === most) break;
        if (seen[k] > t) {
          t = seen[k];
          v = sky[k];
        }
      }
      t = seen[most];
      v = sky[most];
      for (let k = most - 1; ; k -= 1) {
        if (k < base) k = end - 1;
        t *= decay;
        const left = trust[k];
        const both = left + t;
        value[k] = both > 0 ? (value[k] * left + v * t) / both : 0;
        trust[k] = left > t ? left : t;
        if (k === most) break;
        if (seen[k] > t) {
          t = seen[k];
          v = sky[k];
        }
      }
    }
    // Row by row from the lowest up: the sky carried up each column from
    // below, then put together with what was seen, which counts for as
    // much as it is trusted, the guess filling in the rest (the value
    // weighed by the trust, for the blend). A direction is trusted as far
    // as the more trusted of the two: a guess adds nothing to what was
    // seen as lately as what it comes from.
    carried.fill(0);
    for (let row = rows - 1; row >= 0; row -= 1) {
      const base = row * width;
      for (let c = 0; c < width; c += 1) {
        const k = base + c;
        const up = carried[c] * UP_DECAY;
        let g = trust[k];
        let guessed = value[k];
        if (up > NOTHING) {
          guessed = (guessed * g + up) / (g + up);
          g = g > up ? g : up;
        }
        const s = seen[k];
        const v = sky[k];
        const both = s > g ? s : g;
        const weights = s + g * (1 - s);
        value[k] = weights > 0 ? ((v * s + guessed * g * (1 - s)) / weights) * both : 0;
        trust[k] = both;
        // Sky seen here goes on up, no more trusted than it was seen; what
        // is seen not to be sky stops what came from below, as far as it
        // is trusted.
        const skyHere = s * v;
        const through = up * (1 - s + skyHere);
        carried[c] = skyHere > through ? skyHere : through;
      }
    }
  }

  /**
   * The first `rows` rows blended, [1 2 1] across (the row's ends meeting)
   * and down (the top row with itself beyond the pole, and nothing below
   * the last row drawn), how likely sky weighed by how far it is trusted,
   * so that what is not trusted does not darken what is. Each row is
   * blended across as it is reached, and written once the row below it has
   * been.
   */
  private blend(rows: number): void {
    const weighed = this.drawnWeighed;
    const trust = this.drawnTrust;
    const width = MAP_WIDTH;
    let above = this.rowAbove;
    let here = this.rowHere;
    let below = this.rowBelow;
    if (rows === 0) return;
    this.across(0, here);
    above.set(here);
    for (let row = 0; row < rows; row += 1) {
      if (row + 1 < rows) this.across(row + 1, below);
      else if (row === MAP_HEIGHT - 1) below.set(here);
      else below.fill(0);
      const base = row * width;
      for (let c = 0; c < width; c += 1) {
        weighed[base + c] = (above[c] + 2 * here[c] + below[c]) * 0.25;
        trust[base + c] = (above[width + c] + 2 * here[width + c] + below[width + c]) * 0.25;
      }
      const spare = above;
      above = here;
      here = below;
      below = spare;
    }
  }

  /** A row blended [1 2 1] across, its ends meeting, into `out`: how likely sky weighed, then how far trusted. */
  private across(row: number, out: Float32Array): void {
    const weighed = this.drawnWeighed;
    const trust = this.drawnTrust;
    const width = MAP_WIDTH;
    const base = row * width;
    const last = base + width - 1;
    out[0] = (weighed[last] + 2 * weighed[base] + weighed[base + 1]) * 0.25;
    out[width] = (trust[last] + 2 * trust[base] + trust[base + 1]) * 0.25;
    for (let c = 1; c < width - 1; c += 1) {
      const k = base + c;
      out[c] = (weighed[k - 1] + 2 * weighed[k] + weighed[k + 1]) * 0.25;
      out[width + c] = (trust[k - 1] + 2 * trust[k] + trust[k + 1]) * 0.25;
    }
    out[width - 1] = (weighed[last - 1] + 2 * weighed[last] + weighed[base]) * 0.25;
    out[2 * width - 1] = (trust[last - 1] + 2 * trust[last] + trust[base]) * 0.25;
  }

  /** Let what was seen fade, by the time since the last look. */
  private fade(time: number): void {
    if (Number.isFinite(this.time) && time > this.time) {
      const keep = Math.pow(0.5, (time - this.time) / FADE_MS);
      for (let k = 0; k < this.seen.length; k += 1) this.seen[k] *= keep;
      for (let row = 0; row < MAP_HEIGHT; row += 1) this.rowTrust[row] *= keep;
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
