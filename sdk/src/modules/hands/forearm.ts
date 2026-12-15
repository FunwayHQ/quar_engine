/**
 * The forearm as the camera's picture shows it, so that what goes round it
 * (a watch's strap) and what hides behind it (the hand's hider) are as wide
 * as the arm in the picture.
 *
 * A hand is placed as an average hand would be (`HAND_SIZE`), and an
 * average forearm drawn at its wrist is as wide as an average arm would be
 * seen there. A person's hand and arm are not an average's, and a hand's
 * tilt is read from the picture less well than its place in it (see
 * `geometry.ts`): on a phone's video of one person's left hand, held palm
 * up, the arm in the picture was 1.2 to 1.35 times as wide as the average
 * arm drawn at the wrist.
 *
 * So the arm's two edges are looked for in the picture, along seven lines
 * across it from 1.5 to 4.5 cm behind the wrist, where an average arm would
 * be seen (`forearmLines`). Each edge has to run straight through at least
 * four of the lines, the two have to run nearly side by side, and what lies
 * between them has to be the colour of the palm: a sleeve is not an arm
 * (`measureForearm`). How far apart they are, against the average arm's
 * width, says how much wider or narrower to make the arm. A hand's readings
 * are weighed over the last two seconds (`ForearmGauge`).
 */

import type { ARCameraFrame } from '../../session/types';
import { handAxes, turn, type HandModelPoint, type HandSide, type Lens, type Vec3 } from './geometry';

/**
 * The forearm's half-width across the hand and half-thickness out of the
 * palm, in metres: an average arm's, a little behind the wrist.
 */
export const FOREARM_RADII: readonly [number, number] = [0.029, 0.021];

/** The arm is looked for along lines across it, from this far behind the wrist joint to this far, in metres. */
const NEAREST = 0.015;
const FURTHEST = 0.045;
const LINES = 7;
/** Where along the arm its width is taken, in metres behind the wrist joint: where a watch's strap goes round it. */
export const WIDTH_AT = 0.03;

/** An edge is looked for between these shares of an average arm's half-width from its middle. */
const NARROWEST = 0.45;
const WIDEST = 2.4;
/** How much lightness counts against colour in telling the arm from what lies beside it. */
const LIGHTNESS = 0.35;
/** An edge runs straight where each line's edge lies within this share of the half-width of where the straight edge would have it... */
const STRAIGHT_WITHIN = 0.08;
/** ...on this many of the lines at least. */
const AGREEING = 4;
/** A colour (its two shares of hue) this far from the palm's is not skin. */
const SKIN_APART = 0.22;
/** What lies between the two edges has to be skin in at least this share. */
const SKIN_BETWEEN = 0.75;
/** The two edges' middle may be off the average arm's middle by this share of the arm's half-width at most. */
const OFF_MIDDLE = 0.5;
/** Over the lines' stretch, the arm's width may change by this share of an average arm's half-width at most, and its direction by this. */
const WIDENS = 0.35;
const VEERS = 0.5;

/** How wide an arm may be found, against an average arm. */
const LEAST_RATIO = 0.6;
const MOST_RATIO = 1.8;

/** A line across the forearm, in the picture's pixels. */
export interface ForearmLine {
  /** Where the line through the middle of an average arm crosses it. */
  centre: [number, number];
  /** Across the arm, a unit vector: an edge lies on either side of the middle along it. */
  across: [number, number];
  /** Along the arm, away from the hand, a unit vector. */
  along: [number, number];
  /** How far from the middle an average arm's edge would be seen, in pixels. */
  half: number;
  /** How far behind the wrist joint, in metres. */
  at: number;
}

/** A picture's pixels: RGBA, rows from the top. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** What `measureForearm` found. */
export interface ForearmReading {
  /** How wide the arm is seen, against an average arm where the hand is placed: the mean of its two half-widths over the average's. */
  ratio: number;
  /** Each edge's distance from the average arm's middle at `WIDTH_AT`, in shares of its half-width: the edge on the `-across` side, then the other. */
  edges: [number, number];
  /** How many of the lines each edge runs through. */
  lines: [number, number];
}

/** The forearm as a hand reports it. */
export interface Forearm {
  /**
   * Its half-width across the hand and half-thickness out of the palm, in
   * metres, at the hand's distance as placed: wide enough to cover the arm
   * in the picture where it was measured, otherwise an average arm's
   * (`FOREARM_RADII`).
   */
  radii: [number, number];
  /** Whether `radii` come from the arm seen in the picture (this hand's, or lately the same side's) rather than an average arm. */
  measured: boolean;
}

type Vec2 = [number, number];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Lines across the forearm, where an arm of `radii` (an average arm unless
 * given) would be seen behind the wrist of a hand at `points` (in the
 * camera's axes, x right, y down, z ahead, as `handInCamera` gives them):
 * the arm taken to run straight on from the hand, along its length. Null
 * where the hand's axes cannot be told; lines that would lie behind the
 * camera, or that look along the arm, are left out.
 */
export function forearmLines(points: ArrayLike<number>, lens: Lens, side: HandSide, radii: readonly [number, number] = FOREARM_RADII): ForearmLine[] | null {
  const axes = handAxes(points, side);
  if (!axes) return null;
  const x = turn(axes, [1, 0, 0]);
  const y = turn(axes, [0, 1, 0]);
  const z = turn(axes, [0, 0, 1]);
  const wrist: Vec3 = [points[0], points[1], points[2]];
  const seen = (p: Vec3): Vec2 => [lens.cx + (lens.fx * p[0]) / p[2], lens.cy + (lens.fy * p[1]) / p[2]];
  const lines: ForearmLine[] = [];
  for (let k = 0; k < LINES; k += 1) {
    const at = NEAREST + ((FURTHEST - NEAREST) * k) / (LINES - 1);
    const middle = sub(wrist, scale(y, at));
    if (middle[2] < 0.03) continue;
    const length = Math.hypot(...middle);
    const sight = scale(middle, 1 / length);
    // The line of sight in the arm's cross-section, an ellipse of radii[0] along x and radii[1] along z: the arm is seen as wide as the ellipse is square to it.
    let dx = dot(sight, x);
    let dz = dot(sight, z);
    const inSection = Math.hypot(dx, dz);
    if (inSection < 0.2) continue;
    dx /= inSection;
    dz /= inSection;
    const half = Math.sqrt((radii[0] * dz) ** 2 + (radii[1] * dx) ** 2);
    const square = cross(y, sight);
    const squareLength = Math.hypot(...square);
    if (squareLength < 1e-9) continue;
    const out = scale(square, half / squareLength);
    const a = seen(add(middle, out));
    const b = seen(sub(middle, out));
    const centre = seen(middle);
    const further = seen(sub(middle, scale(y, 0.005)));
    const acrossX = (a[0] - b[0]) / 2;
    const acrossY = (a[1] - b[1]) / 2;
    const halfPx = Math.hypot(acrossX, acrossY);
    const alongLength = Math.hypot(further[0] - centre[0], further[1] - centre[1]);
    if (!(halfPx > 1e-6) || !(alongLength > 1e-9)) continue;
    lines.push({
      centre,
      across: [acrossX / halfPx, acrossY / halfPx],
      along: [(further[0] - centre[0]) / alongLength, (further[1] - centre[1]) / alongLength],
      half: halfPx,
      at,
    });
  }
  return lines;
}

/** The colour at (x, y), bilinearly between pixels, into `out` (r, g, b); false outside the picture. */
function colourAt(pixels: Pixels, x: number, y: number, out: number[]): boolean {
  const { width, height, data } = pixels;
  if (!(x >= 0 && y >= 0 && x <= width - 1 && y <= height - 1)) return false;
  const x0 = Math.min(width - 2, Math.floor(x));
  const y0 = Math.min(height - 2, Math.floor(y));
  const fx = x - x0;
  const fy = y - y0;
  const i00 = (y0 * width + x0) * 4;
  const i10 = i00 + 4;
  const i01 = i00 + width * 4;
  const i11 = i01 + 4;
  for (let c = 0; c < 3; c += 1) {
    out[c] = (data[i00 + c] * (1 - fx) + data[i10 + c] * fx) * (1 - fy) + (data[i01 + c] * (1 - fx) + data[i11 + c] * fx) * fy;
  }
  return true;
}

/** What a colour is taken as: its two shares of hue (red and blue against green), and its lightness, weighed less. */
function feature(r: number, g: number, b: number): [number, number, number] {
  return [Math.log((r + 6) / (g + 6)), Math.log((b + 6) / (g + 6)), LIGHTNESS * Math.log(r + g + b + 18)];
}

/** How far apart two colours' hues are (lightness aside). */
function hueApart(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function apart(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * The palm's colour: what `feature` makes of the average colour in a disc
 * about `centre` of `radius` pixels. Null where the disc is out of the
 * picture.
 */
export function skinColour(pixels: Pixels, centre: Vec2, radius: number): [number, number, number] | null {
  const out = [0, 0, 0];
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let j = -2; j <= 2; j += 1) {
    for (let i = -2; i <= 2; i += 1) {
      if (i * i + j * j > 5) continue;
      if (!colourAt(pixels, centre[0] + (i * radius) / 2, centre[1] + (j * radius) / 2, out)) continue;
      r += out[0];
      g += out[1];
      b += out[2];
      count += 1;
    }
  }
  return count >= 10 ? feature(r / count, g / count, b / count) : null;
}

/** The colour along a line, `step` pixels apart from `-reach` to `reach` across it, each the average of five samples along the arm; null outside the picture. */
function profile(pixels: Pixels, line: ForearmLine, reach: number, step: number): Array<[number, number, number] | null> {
  const out = [0, 0, 0];
  const spacing = Math.max(1, 0.06 * line.half);
  const count = Math.round(reach / step);
  const values: Array<[number, number, number] | null> = [];
  for (let k = -count; k <= count; k += 1) {
    const t = k * step;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let a = -2; a <= 2; a += 1) {
      const x = line.centre[0] + line.across[0] * t + line.along[0] * a * spacing;
      const y = line.centre[1] + line.across[1] * t + line.along[1] * a * spacing;
      if (!colourAt(pixels, x, y, out)) continue;
      r += out[0];
      g += out[1];
      b += out[2];
      n += 1;
    }
    values.push(n >= 3 ? feature(r / n, g / n, b / n) : null);
  }
  return values;
}

function meanOf(values: ReadonlyArray<readonly number[] | null>, from: number, to: number): [number, number, number] | null {
  if (from < 0 || to >= values.length || to < from) return null;
  const mean: [number, number, number] = [0, 0, 0];
  for (let i = from; i <= to; i += 1) {
    const v = values[i];
    if (!v) return null;
    mean[0] += v[0];
    mean[1] += v[1];
    mean[2] += v[2];
  }
  const n = to - from + 1;
  return [mean[0] / n, mean[1] / n, mean[2] / n];
}

/** A likely edge: how far out from the middle, in shares of the half-width, and how clear. */
interface Candidate {
  r: number;
  strength: number;
}

/** One line's look: its colours, and the likely edges on each side of its middle (the `-across` side first). */
interface LineLook {
  line: ForearmLine;
  values: Array<[number, number, number] | null>;
  middle: number;
  step: number;
  sides: [Candidate[], Candidate[]];
}

/** Where the arm's edges may be along a line: where the colour changes from like the arm's middle to unlike it. */
function lookAlong(pixels: Pixels, line: ForearmLine, skin: readonly number[]): LineLook | null {
  const step = Math.max(0.5, line.half / 40);
  const reach = (WIDEST + 0.3) * line.half;
  const values = profile(pixels, line, reach, step);
  const middle = Math.round(reach / step);
  const window = Math.max(2, Math.round((0.12 * line.half) / step));
  const near = Math.max(1, Math.round((0.3 * line.half) / step));
  const centre = meanOf(values, middle - near, middle + near);
  // A line whose middle is not on skin is not on the arm.
  if (!centre || hueApart(centre, skin) > SKIN_APART) return null;
  const first = Math.ceil((NARROWEST * line.half) / step);
  const last = Math.floor((WIDEST * line.half) / step);
  const sides: [Candidate[], Candidate[]] = [[], []];
  [-1, 1].forEach((sign, side) => {
    const strength: number[] = [];
    for (let d = first; d <= last; d += 1) {
      const i = middle + sign * d;
      const inside = sign > 0 ? meanOf(values, i - window, i - 1) : meanOf(values, i + 1, i + window);
      const outside = sign > 0 ? meanOf(values, i + 1, i + window) : meanOf(values, i - window, i - 1);
      if (!inside || !outside) {
        strength.push(0);
        continue;
      }
      // Like the arm's middle within, less like it without.
      const change = apart(inside, outside);
      const likeness = apart(outside, centre) - apart(inside, centre);
      strength.push(likeness > 0 ? Math.min(change, likeness) : 0);
    }
    const found: Candidate[] = [];
    for (let k = 1; k < strength.length - 1; k += 1) {
      const s = strength[k];
      if (s < 0.03) continue;
      let peak = true;
      for (let j = Math.max(0, k - window); j <= Math.min(strength.length - 1, k + window) && peak; j += 1) {
        if (strength[j] > s || (strength[j] === s && j < k)) peak = false;
      }
      if (peak) found.push({ r: ((first + k) * step) / line.half, strength: s });
    }
    found.sort((a, b) => b.strength - a.strength);
    sides[side] = found.slice(0, 3);
  });
  return { line, values, middle, step, sides };
}

/** An edge running straight across the lines: `r = a + b * at` (r in shares of each line's half-width, at in metres behind the wrist). */
interface StraightEdge {
  a: number;
  b: number;
  /** Which candidate of each look it runs through (null where none). */
  through: Array<Candidate | null>;
  count: number;
}

/** The straightest, clearest edge through one side's candidates. */
function straightEdge(looks: readonly LineLook[], side: 0 | 1): StraightEdge | null {
  const hypotheses: Array<[number, number]> = [];
  looks.forEach((look, i) => {
    for (const c of look.sides[side]) {
      hypotheses.push([c.r, 0]);
      for (let j = i + 1; j < looks.length; j += 1) {
        const span = looks[j].line.at - look.line.at;
        if (Math.abs(span) < 1e-6) continue;
        for (const e of looks[j].sides[side]) {
          const b = (e.r - c.r) / span;
          hypotheses.push([c.r - b * look.line.at, b]);
        }
      }
    }
  });
  let best: { score: number; through: Array<Candidate | null>; count: number } | null = null;
  for (const [a, b] of hypotheses) {
    let score = 0;
    let count = 0;
    const through = looks.map((look) => {
      const want = a + b * look.line.at;
      const within = Math.max(STRAIGHT_WITHIN, 1.5 / look.line.half);
      let pick: Candidate | null = null;
      for (const c of look.sides[side]) if (Math.abs(c.r - want) < within && (!pick || c.strength > pick.strength)) pick = c;
      if (pick) {
        score += pick.strength;
        count += 1;
      }
      return pick;
    });
    if (count >= AGREEING && (!best || score > best.score)) best = { score, through, count };
  }
  if (!best) return null;
  // The line through the candidates it runs through, fitted.
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  best.through.forEach((c, i) => {
    if (!c) return;
    const x = looks[i].line.at;
    n += 1;
    sx += x;
    sy += c.r;
    sxx += x * x;
    sxy += x * c.r;
  });
  const den = n * sxx - sx * sx;
  const b = Math.abs(den) > 1e-12 ? (n * sxy - sx * sy) / den : 0;
  return { a: (sy - b * sx) / n, b, through: best.through, count: best.count };
}

/**
 * The forearm's width in `pixels`, against an average arm's, along `lines`
 * (from `forearmLines`, in the same pixels), the palm's colour being
 * `skin` (`skinColour`). Null where the arm's two edges cannot both be
 * found running straight through at least four lines, side by side about
 * the middle, with skin between them.
 */
export function measureForearm(pixels: Pixels, lines: readonly ForearmLine[], skin: readonly number[]): ForearmReading | null {
  const looks: LineLook[] = [];
  for (const line of lines) {
    const look = lookAlong(pixels, line, skin);
    if (look) looks.push(look);
  }
  if (looks.length < AGREEING) return null;
  const low = straightEdge(looks, 0);
  const high = straightEdge(looks, 1);
  if (!low || !high) return null;
  const rl = low.a + low.b * WIDTH_AT;
  const rh = high.a + high.b * WIDTH_AT;
  if (rl < 0.8 * NARROWEST || rh < 0.8 * NARROWEST) return null;
  // Side by side about the middle, running along the arm.
  if (Math.abs(rh - rl) > OFF_MIDDLE * (rl + rh)) return null;
  const stretch = FURTHEST - NEAREST;
  if (Math.abs(low.b + high.b) * stretch > WIDENS || (Math.abs(high.b - low.b) / 2) * stretch > VEERS) return null;
  // Skin between them: not a sleeve, nor the floor beyond an arm missed.
  let skinCount = 0;
  let count = 0;
  looks.forEach((look, i) => {
    const from = low.through[i];
    const to = high.through[i];
    if (!from || !to) return;
    const first = look.middle - Math.floor((0.9 * from.r * look.line.half) / look.step);
    const last = look.middle + Math.floor((0.9 * to.r * look.line.half) / look.step);
    for (let k = first; k <= last; k += 1) {
      const v = look.values[k];
      if (!v) continue;
      count += 1;
      if (hueApart(v, skin) <= SKIN_APART) skinCount += 1;
    }
  });
  if (count === 0 || skinCount < SKIN_BETWEEN * count) return null;
  const ratio = (rl + rh) / 2;
  if (ratio < LEAST_RATIO || ratio > MOST_RATIO) return null;
  return { ratio, edges: [rl, rh], lines: [low.count, high.count] };
}

// ------------------------------------------------------------ over time

/** A hand's arm is measured once in this long at most. */
export const MEASURE_EVERY_MS = 200;
/**
 * ...or 20 times as long as the last measure took, where that is longer,
 * up to this: four readings must fit in the two seconds kept, or a device
 * on which a measure takes over 33 ms would never set the arm.
 */
const MEASURE_LONGEST_MS = 600;
/** Readings are weighed over the last this long. */
const READINGS_KEPT_MS = 2000;
/** A width is set once this many readings agree... */
const AGREE = 4;
/** ...within this share of their middle... */
const AGREE_WITHIN = 0.1;
/** ...taken over this long at least (milliseconds). */
const AGREE_OVER_MS = 500;
/**
 * The width set is kept between these, against an average arm's. On the
 * phone's video (2026-12-15) the arm read 1.19 to 1.33 times an average
 * one with the palm to the camera, and 1.47 to 1.73 with its back, where
 * a card of known size in a photo of the same wrist made it about 1.1: the
 * lines nearest the hand caught the wrist widening into it, and a loose
 * sleeve over the rest of the arm left only those. A watch made for the
 * wider reading stood off the wrist.
 */
const SET_LEAST = 0.8;
const SET_MOST = 1.25;

/** How long to wait between measures of an arm, when the last took `costMs` (milliseconds). */
export function measureEvery(costMs: number): number {
  return Math.min(MEASURE_LONGEST_MS, Math.max(MEASURE_EVERY_MS, 20 * (Number.isFinite(costMs) ? costMs : 0)));
}

/**
 * One hand's forearm, measured in the picture and then set: the middle of
 * the readings that agree, once four of the last two seconds, taken over
 * half a second at least, agree within a tenth of their middle, kept
 * between 0.8 and 1.25 times an average arm's width; until then an
 * average arm. Once set it stays while the hand is followed, and is not
 * measured again (asked for on 2026-12-15, "Once it is set, it's scale
 * should not change": a watch made as wide as the arm grew and shrank with
 * each new measure, and on the phone's video the measures went from 1.2 to
 * 1.7 times an average arm as the hand turned over, since how far off the
 * hand is placed changes with its turn).
 */
export class ForearmGauge {
  private readings: Array<{ time: number; ratio: number }> = [];
  private setRatio: number | null = null;
  private lastTry = -Infinity;

  /** Whether it is time to measure (`every` ms after the last try, and not yet set). */
  due(time: number, every = MEASURE_EVERY_MS): boolean {
    return this.setRatio === null && (time - this.lastTry >= every || time < this.lastTry);
  }

  /** A reading (a ratio, or null where the arm was not found), at `time` ms. */
  note(ratio: number | null, time: number): void {
    if (this.setRatio !== null) return;
    this.lastTry = time;
    if (ratio !== null && Number.isFinite(ratio)) this.readings.push({ time, ratio });
    this.readings = this.readings.filter((reading) => time - reading.time <= READINGS_KEPT_MS && reading.time <= time);
    if (this.readings.length < AGREE) return;
    const sorted = this.readings.map((reading) => reading.ratio).sort((a, b) => a - b);
    const middle = sorted[Math.floor(sorted.length / 2)];
    const agreeing = this.readings.filter((reading) => Math.abs(reading.ratio - middle) <= AGREE_WITHIN * middle);
    if (agreeing.length < AGREE) return;
    const times = agreeing.map((reading) => reading.time);
    if (Math.max(...times) - Math.min(...times) < AGREE_OVER_MS) return;
    const ratios = agreeing.map((reading) => reading.ratio).sort((a, b) => a - b);
    this.setRatio = Math.min(SET_MOST, Math.max(SET_LEAST, ratios[Math.floor(ratios.length / 2)]));
    this.readings = [];
  }

  /** The width set, against an average arm's, once readings have agreed; else null. */
  get settled(): number | null {
    return this.setRatio;
  }

  /** The forearm to draw: as wide as it was set, an average arm until then. */
  forearm(): Forearm {
    const ratio = this.setRatio ?? 1;
    return { radii: [FOREARM_RADII[0] * ratio, FOREARM_RADII[1] * ratio], measured: this.setRatio !== null };
  }
}

// ------------------------------------------------------------ the picture

/** The arm is read at about this many pixels from its middle to its edge (an average arm's): enough to see its edges, and little to read. */
const READ_HALF = 40;

/** Where the palm's colour is taken: this share of the way from the wrist to the middle finger's knuckle, in a disc this share of that distance across. */
const PALM_ALONG = 0.4;
const PALM_DISC = 0.15;

/**
 * Reads the part of a camera frame the arm is looked for in. A picture
 * already read (`ImageData`, from the browser's AR) is looked at as it is;
 * a video is drawn, that part only and scaled down to what is needed, onto
 * a canvas of its own and read back.
 */
export class ForearmPicture {
  private canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  private context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null = null;
  private broken = false;

  /**
   * The pixels of `frame` in `box` (its pixels: left, top, right, bottom),
   * at `scale` of their size, and how to carry the frame's pixels to them:
   * `(p - offset) * scale`. Null where they cannot be read.
   */
  read(frame: ARCameraFrame, box: [number, number, number, number], scale: number): { pixels: Pixels; offset: Vec2; scale: number } | null {
    const image = frame.image;
    if (typeof ImageData !== 'undefined' && image instanceof ImageData) {
      return { pixels: image, offset: [0, 0], scale: image.width / frame.width };
    }
    if (this.broken) return null;
    const video = image as HTMLVideoElement;
    if (!(video.readyState >= 2) || !video.videoWidth || !video.videoHeight) return null;
    const left = Math.max(0, Math.floor(box[0]));
    const top = Math.max(0, Math.floor(box[1]));
    const right = Math.min(video.videoWidth, Math.ceil(box[2]));
    const bottom = Math.min(video.videoHeight, Math.ceil(box[3]));
    if (right - left < 4 || bottom - top < 4) return null;
    const width = Math.max(4, Math.ceil((right - left) * scale));
    const height = Math.max(4, Math.ceil((bottom - top) * scale));
    try {
      if (!this.context) {
        this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
        this.context = this.canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
        if (!this.context) throw new Error('No 2D context');
      }
      const canvas = this.canvas as OffscreenCanvas | HTMLCanvasElement;
      if (canvas.width < width) canvas.width = width;
      if (canvas.height < height) canvas.height = height;
      this.context.drawImage(video, left, top, right - left, bottom - top, 0, 0, width, height);
      const read = this.context.getImageData(0, 0, width, height);
      return { pixels: read, offset: [left, top], scale: width / (right - left) };
    } catch (err) {
      // A picture that cannot be read (a tainted canvas, no 2D context) is not tried again.
      this.broken = true;
      console.warn('The forearm cannot be measured in this camera picture.', err);
      return null;
    }
  }
}

/**
 * The forearm's width in a camera frame, against an average arm where the
 * hand at `points` (camera axes, from `handInCamera`) is placed; null where
 * it cannot be told. `landmarks` are where the model saw the hand's points,
 * for the palm's colour.
 */
export function forearmInFrame(
  frame: ARCameraFrame,
  picture: ForearmPicture,
  points: ArrayLike<number>,
  landmarks: readonly HandModelPoint[],
  side: HandSide
): ForearmReading | null {
  const lines = forearmLines(points, frame, side);
  if (!lines || lines.length < AGREEING) return null;
  const wrist: Vec2 = [landmarks[0].x * frame.width, landmarks[0].y * frame.height];
  const knuckle: Vec2 = [landmarks[9].x * frame.width, landmarks[9].y * frame.height];
  const palmLength = Math.hypot(knuckle[0] - wrist[0], knuckle[1] - wrist[1]);
  if (!(palmLength > 2)) return null;
  const palm: Vec2 = [wrist[0] + (knuckle[0] - wrist[0]) * PALM_ALONG, wrist[1] + (knuckle[1] - wrist[1]) * PALM_ALONG];
  const palmRadius = (PALM_DISC * palmLength) / 2;
  // What has to be read: each line as far out as an edge is looked for, and the palm's disc.
  let box: [number, number, number, number] = [palm[0] - palmRadius, palm[1] - palmRadius, palm[0] + palmRadius, palm[1] + palmRadius];
  let widest = 0;
  for (const line of lines) {
    widest = Math.max(widest, line.half);
    const reach = (WIDEST + 0.4) * line.half;
    const along = 0.15 * line.half;
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        const x = line.centre[0] + line.across[0] * reach * s + line.along[0] * along * t;
        const y = line.centre[1] + line.across[1] * reach * s + line.along[1] * along * t;
        box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
      }
    }
  }
  const read = picture.read(frame, box, Math.min(1, READ_HALF / Math.max(widest, 1e-6)));
  if (!read) return null;
  const { offset, scale } = read;
  const into = (p: Vec2): Vec2 => [(p[0] - offset[0]) * scale, (p[1] - offset[1]) * scale];
  const skin = skinColour(read.pixels, into(palm), palmRadius * scale);
  if (!skin) return null;
  const moved = lines.map((line) => ({ ...line, centre: into(line.centre), half: line.half * scale }));
  return measureForearm(read.pixels, moved, skin);
}
