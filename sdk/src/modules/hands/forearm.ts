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
 * be seen (`forearmLines`, `linesAlong`). Each edge has to run straight
 * through at least four of the lines, the two have to run nearly side by
 * side, and what lies between them has to be the colour of the palm: a
 * sleeve is not an arm (`measureForearm`). How far apart they are, against
 * the average arm's width, says how much wider or narrower to make the arm.
 * A hand's readings are weighed over the last two seconds (`ForearmGauge`).
 *
 * The arm need not go straight on from the hand: a wrist bends, and the
 * model's wrist point need not lie on the arm's middle line (on a drawn hand
 * lying palm up, the arm in the picture ran a half-width beside it). So
 * where the arm runs is found in the picture first (`findForearm`): the run
 * of the palm's colour on each line, a straight line through the middles of
 * the runs that agree (`locateForearm`), turned either way where nothing is
 * found straight on; the arm's line in space is then the one on the plane
 * through the camera and that line, bent from the hand's length as little
 * as the picture allows (`axisThrough`). The arm is measured along it, and
 * its line is taken again from the middle of its two edges. A hand's arm
 * line is followed in the hand's own axes from look to look (`ArmFollower`),
 * also once its width is set.
 */

import type { ARCameraFrame } from '../../session/types';
import { handAxes, turn, type HandModelPoint, type HandSide, type Lens, type Quat, type Vec3 } from './geometry';
import { multiply } from './steady';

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
export const SKIN_APART = 0.22;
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

/** A straight line in a picture: a point on it, and the way along it (a unit vector), in its pixels. */
export interface PictureLine {
  point: [number, number];
  direction: [number, number];
}

/** What `measureForearm` found. */
export interface ForearmReading {
  /** How wide the arm is seen, against an average arm where the hand is placed: the mean of its two half-widths over the average's. */
  ratio: number;
  /** Each edge's distance from the average arm's middle at `WIDTH_AT`, in shares of its half-width: the edge on the `-across` side, then the other. */
  edges: [number, number];
  /** How many of the lines each edge runs through. */
  lines: [number, number];
  /** The arm's middle line in the picture, halfway between its two edges as fitted, running away from the hand (null where it cannot be drawn). */
  middle: PictureLine | null;
}

/**
 * The forearm's own line, in the camera's axes (x right, y down, z ahead),
 * in metres, and its cross-section's axes: the hand's own x and z, turned
 * as the arm is turned from the hand's length.
 */
export interface ArmAxis {
  /** On the arm's middle line, where it passes the wrist joint as seen, at the wrist's depth. */
  origin: Vec3;
  /** Along the arm, away from the hand: a unit vector. */
  direction: Vec3;
  /** Across the arm, as the hand's x runs across the hand (a unit vector). */
  x: Vec3;
  /** Out of the arm on the palm's side, as the hand's z runs out of the palm (a unit vector). */
  z: Vec3;
}

/** How wide a forearm is drawn (`ForearmGauge.forearm`). */
export interface ForearmWidth {
  /** Its half-width across the hand and half-thickness out of the palm, in metres. */
  radii: [number, number];
  /** Whether `radii` come from the arm seen in the picture rather than an average arm. */
  measured: boolean;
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
  /** Whether `radii` come from this hand's arm seen in the picture rather than an average arm. */
  measured: boolean;
  /**
   * Where the arm's middle line passes the wrist, in the session's world: the
   * wrist itself until the arm has been seen in the picture (`seen`).
   */
  position: Vec3;
  /**
   * The arm's own axes, as a quaternion [x, y, z, w] from them to the
   * world's: y along the arm towards the hand, z out of it on the palm's
   * side, x across, as the hand's axes are on the hand. They are the hand's
   * own (`Hand.wrist.rotation`) until the arm has been seen running another
   * way: a bent wrist. Put what goes round the arm on these.
   */
  rotation: Quat;
  /**
   * Whether `position` and `rotation` come from the arm seen in the picture,
   * lately (the last two seconds), rather than straight on from the hand.
   */
  seen: boolean;
}

type Vec2 = [number, number];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

function unitOf(a: Vec3): Vec3 | null {
  const l = length3(a);
  return l > 1e-12 ? scale(a, 1 / l) : null;
}

/** `p` turned about the unit axis `k` by the angle whose cosine and sine are `c` and `s`. */
function turnedAbout(p: Vec3, k: Vec3, c: number, s: number): Vec3 {
  const kp = cross(k, p);
  const along = dot(k, p) * (1 - c);
  return [p[0] * c + kp[0] * s + k[0] * along, p[1] * c + kp[1] * s + k[1] * along, p[2] * c + kp[2] * s + k[2] * along];
}

/** Where `p` (camera axes) is seen through `lens`; null behind the camera or nearly beside it. */
function seenThrough(lens: Lens, p: Vec3): Vec2 | null {
  return p[2] > 1e-3 ? [lens.cx + (lens.fx * p[0]) / p[2], lens.cy + (lens.fy * p[1]) / p[2]] : null;
}

/**
 * The forearm taken to run straight on from a hand, along its length: from
 * its wrist joint at `wrist`, the hand's own axes (in the camera's) being
 * `handTurn`.
 */
export function straightArm(wrist: Vec3, handTurn: Quat): ArmAxis {
  const y = turn(handTurn, [0, 1, 0]);
  return { origin: [wrist[0], wrist[1], wrist[2]], direction: [-y[0], -y[1], -y[2]], x: turn(handTurn, [1, 0, 0]), z: turn(handTurn, [0, 0, 1]) };
}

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
  return linesAlong(straightArm([points[0], points[1], points[2]], axes), lens, radii);
}

/**
 * Lines across a forearm of `radii` (an average arm unless given) running
 * along `axis`, where they would be seen through `lens`: seven, from 1.5 to
 * 4.5 cm along it from where it passes the wrist. Lines that would lie
 * behind the camera, or that look along the arm, are left out.
 */
export function linesAlong(axis: ArmAxis, lens: Lens, radii: readonly [number, number] = FOREARM_RADII): ForearmLine[] {
  const { x, z } = axis;
  // Towards the hand along the arm, as the hand's own y runs on the hand.
  const y: Vec3 = [-axis.direction[0], -axis.direction[1], -axis.direction[2]];
  const wrist = axis.origin;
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
export function hueApart(a: readonly number[], b: readonly number[]): number {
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
  // The arm's middle: halfway between the two edges found on each line,
  // where both are clear (a faint change of colour where the hand covers an
  // edge is not one), the most of them that lie on one straight line.
  const clearest = [0, 1].map((side) => Math.max(...(side ? high : low).through.map((c) => (c ? c.strength : 0))));
  const middles: Array<{ point: Vec2; half: number }> = [];
  looks.forEach(({ line }, i) => {
    const from = low.through[i];
    const to = high.through[i];
    if (!from || !to || from.strength < CLEAR_EDGE * clearest[0] || to.strength < CLEAR_EDGE * clearest[1]) return;
    const shift = ((to.r - from.r) / 2) * line.half;
    middles.push({ point: [line.centre[0] + line.across[0] * shift, line.centre[1] + line.across[1] * shift], half: line.half });
  });
  const middle = lineThroughMost(middles, alongOf(looks.map((look) => look.line)), MIDDLE_WITHIN);
  return { ratio, edges: [rl, rh], lines: [low.count, high.count], middle };
}

/** Which way lines run along the arm, on the whole (their `along`, summed). */
function alongOf(lines: readonly ForearmLine[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const line of lines) {
    x += line.along[0];
    y += line.along[1];
  }
  return [x, y];
}

/**
 * The straight line that best fits `points` (pixels), running the way of
 * `along`; null where there are fewer than two, or they spread less than
 * `spread` pixels along it.
 */
function lineThrough(points: readonly Vec2[], along: Vec2, spread: number): PictureLine | null {
  const n = points.length;
  if (n < 2) return null;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x / n;
    cy += y / n;
  }
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [x, y] of points) {
    sxx += (x - cx) ** 2;
    sxy += (x - cx) * (y - cy);
    syy += (y - cy) ** 2;
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let direction: Vec2 = [Math.cos(angle), Math.sin(angle)];
  if (direction[0] * along[0] + direction[1] * along[1] < 0) direction = [-direction[0], -direction[1]];
  let least = Infinity;
  let most = -Infinity;
  for (const [x, y] of points) {
    const t = (x - cx) * direction[0] + (y - cy) * direction[1];
    least = Math.min(least, t);
    most = Math.max(most, t);
  }
  return most - least >= spread ? { point: [cx, cy], direction } : null;
}

// ------------------------------------------------------------ where the arm runs

/** How far out from each line's middle the arm is looked for when finding where it runs, in shares of an average arm's half-width. */
const LOCATE_REACH = 3.2;
/** A run of the palm's colour narrower than this, in shares of an average arm's half-width, is not an arm. */
const LOCATE_NARROWEST = 0.8;
/** Gaps in a run of skin up to this, in shares of the half-width, are closed (a highlight, a crease). */
const LOCATE_GAP = 0.1;
/** The middles of the runs agree where they lie within this share of a half-width of one straight line... */
const LOCATE_WITHIN = 0.15;
/** ...and the middles between the arm's edges, found more exactly, within this. */
const MIDDLE_WITHIN = 0.06;
/** An edge on a line counts for the arm's middle where it is at least this share as clear as the clearest on its side. */
const CLEAR_EDGE = 0.25;
/** The arm is looked for straight on from the hand, then turned this far either way in the picture (radians). */
const LOOK_TURNED = (35 * Math.PI) / 180;
/** An arm bent from the hand's length by more than this (radians) is not believed. */
const MOST_BENT = (80 * Math.PI) / 180;

/**
 * Where the forearm runs in the picture, roughly, looked for along `lines`
 * (laid across where an arm might be, in the pixels of `pixels`), the
 * palm's colour being `skin`: on each line, the run of the palm's colour
 * at least an arm's width that holds the line's middle, or else lies
 * nearest it, both its ends inside the line; then the straight line
 * through the middles of the runs that most agree, at least four. Null
 * where fewer agree. A run's middle lies on the arm's middle line whatever
 * the slant at which the line crosses it.
 */
export function locateForearm(pixels: Pixels, lines: readonly ForearmLine[], skin: readonly number[]): PictureLine | null {
  const middles: Array<{ point: Vec2; half: number }> = [];
  for (const line of lines) {
    const step = Math.max(0.5, line.half / 20);
    const values = profile(pixels, line, LOCATE_REACH * line.half, step);
    const centre = (values.length - 1) / 2;
    const gap = Math.max(1, Math.round((LOCATE_GAP * line.half) / step));
    const isSkin = (i: number): boolean => {
      const value = values[i];
      return value !== null && hueApart(value, skin) <= SKIN_APART;
    };
    // Runs of the palm's colour, gaps of up to `gap` samples closed, whose
    // two ends are seen: neither at the end of the line nor at the edge of
    // the picture (a sample outside it).
    const runs: Array<[number, number]> = [];
    for (let i = 0; i < values.length; ) {
      if (!isSkin(i)) {
        i += 1;
        continue;
      }
      const from = i;
      let to = i;
      let j = i + 1;
      while (j < values.length && values[j] !== null) {
        if (isSkin(j)) to = j;
        else if (j - to > gap) break;
        j += 1;
      }
      if (from > 0 && values[from - 1] !== null && to < values.length - 1 && values[to + 1] !== null) runs.push([from, to]);
      i = j;
    }
    let best: [number, number] | null = null;
    let nearest = Infinity;
    for (const [from, to] of runs) {
      if ((to - from + 1) * step < LOCATE_NARROWEST * line.half) continue;
      const apart = centre < from ? from - centre : centre > to ? centre - to : 0;
      if (apart < nearest) {
        nearest = apart;
        best = [from, to];
      }
    }
    if (!best) continue;
    const t = ((best[0] + best[1]) / 2 - centre) * step;
    middles.push({ point: [line.centre[0] + line.across[0] * t, line.centre[1] + line.across[1] * t], half: line.half });
  }
  return lineThroughMost(middles, alongOf(lines));
}

/**
 * The straight line through the most of `middles` (each within `within` of
 * its line's half-width of it, every pair of them tried), fitted to those
 * and running the way of `along`; null where fewer than four agree.
 */
function lineThroughMost(middles: ReadonlyArray<{ point: Vec2; half: number }>, along: Vec2, within = LOCATE_WITHIN): PictureLine | null {
  if (middles.length < AGREEING) return null;
  let agreeing: number[] = [];
  let spread = Infinity;
  for (let i = 0; i < middles.length; i += 1) {
    for (let j = i + 1; j < middles.length; j += 1) {
      const [ax, ay] = middles[i].point;
      const dx = middles[j].point[0] - ax;
      const dy = middles[j].point[1] - ay;
      const length = Math.hypot(dx, dy);
      if (length < 0.2 * Math.min(middles[i].half, middles[j].half)) continue;
      const nx = -dy / length;
      const ny = dx / length;
      const near: number[] = [];
      let off = 0;
      middles.forEach(({ point, half }, k) => {
        const d = Math.abs((point[0] - ax) * nx + (point[1] - ay) * ny);
        if (d <= within * half) {
          near.push(k);
          off += d / half;
        }
      });
      if (near.length > agreeing.length || (near.length === agreeing.length && off < spread)) {
        agreeing = near;
        spread = off;
      }
    }
  }
  if (agreeing.length < AGREEING) return null;
  const halves = agreeing.map((k) => middles[k].half);
  return lineThrough(
    agreeing.map((k) => middles[k].point),
    along,
    0.3 * (halves.reduce((sum, h) => sum + h, 0) / halves.length)
  );
}

/**
 * The forearm's line in space from its line in the picture (`line`, in the
 * pixels of `lens`), for a hand whose arm would run as `straight` has it
 * straight on: on the plane through the camera and the picture's line,
 * passing the wrist where the line passes it as seen, at the wrist's depth,
 * and running the way on that plane nearest to straight on from the hand
 * (the least bend that the picture allows). Null where it would run back
 * towards the hand, or bend more than 80 degrees.
 */
export function axisThrough(line: PictureLine, straight: ArmAxis, lens: Lens): ArmAxis | null {
  const ray = (p: Vec2): Vec3 => [(p[0] - lens.cx) / lens.fx, (p[1] - lens.cy) / lens.fy, 1];
  const wrist = straight.origin;
  const w = seenThrough(lens, wrist);
  if (!w) return null;
  // Where the line passes the wrist as seen.
  const t = (w[0] - line.point[0]) * line.direction[0] + (w[1] - line.point[1]) * line.direction[1];
  const passes: Vec2 = [line.point[0] + line.direction[0] * t, line.point[1] + line.direction[1] * t];
  const origin = scale(ray(passes), wrist[2]);
  // The plane through the camera and the line, and the way on it nearest straight on.
  const normal = unitOf(cross(ray(passes), ray([passes[0] + line.direction[0] * 10, passes[1] + line.direction[1] * 10])));
  if (!normal) return null;
  const v = straight.direction;
  const direction = unitOf(sub(v, scale(normal, dot(v, normal))));
  if (!direction) return null;
  const c = dot(v, direction);
  if (c < Math.cos(MOST_BENT)) return null;
  // Away from the hand, as the picture's line runs.
  const ahead = seenThrough(lens, add(origin, scale(direction, 0.01)));
  if (!ahead || (ahead[0] - passes[0]) * line.direction[0] + (ahead[1] - passes[1]) * line.direction[1] <= 0) return null;
  // The cross-section's axes, turned with the arm from straight on.
  const k = cross(v, direction);
  const s = length3(k);
  if (s < 1e-9) return { origin, direction, x: straight.x.slice() as Vec3, z: straight.z.slice() as Vec3 };
  const about = scale(k, 1 / s);
  return { origin, direction, x: turnedAbout(straight.x, about, c, s), z: turnedAbout(straight.z, about, c, s) };
}

/** The arm's line `straight`, turned in the picture by `angle` (radians) about where the wrist is seen. */
function turnedInPicture(straight: ArmAxis, angle: number, lens: Lens): ArmAxis | null {
  const from = seenThrough(lens, straight.origin);
  const to = seenThrough(lens, add(straight.origin, scale(straight.direction, 0.01)));
  if (!from || !to) return null;
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!(length > 1e-9)) return null;
  const [dx, dy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return axisThrough({ point: from, direction: [dx * c - dy * s, dx * s + dy * c] }, straight, lens);
}

/** Two of an arm's lines differ enough to measure again along the second: turned by this (radians), or moved by this share of an average arm's half-width. */
const MEASURE_AGAIN_TURN = (1.5 * Math.PI) / 180;
const MEASURE_AGAIN_MOVE = 0.1;
/** ...at most this many times over. */
const REFINE_ROUNDS = 3;

/** What `findForearm` found: how wide the arm is, and where it runs. */
export interface ForearmFound extends ForearmReading {
  /** The forearm's own line, in the camera's axes, along which it was measured. */
  axis: ArmAxis;
}

/**
 * The forearm in `pixels` (seen through `lens`), for a hand whose arm
 * would run as `straight` has it straight on, the palm's colour being
 * `skin`: where it runs (`locateForearm`), looked for straight on from the
 * hand, then turned 35 degrees either way in the picture, each line found
 * measured along (`measureForearm`) until one is, then measured once more
 * along its middle as its edges have it, where that differs; failing all
 * of them, measured straight on from the hand. Null where it cannot be
 * measured.
 */
export function findForearm(pixels: Pixels, lens: Lens, straight: ArmAxis, skin: readonly number[], radii: readonly [number, number] = FOREARM_RADII): ForearmFound | null {
  const tried: ArmAxis[] = [];
  const measureAlong = (first: ArmAxis): ForearmFound | null => {
    tried.push(first);
    const lines = linesAlong(first, lens, radii);
    let reading = lines.length >= AGREEING ? measureForearm(pixels, lines, skin) : null;
    if (!reading) return null;
    let axis = first;
    // Measured again along the middle of the edges found, until that stays put.
    for (let round = 0; round < REFINE_ROUNDS && reading.middle; round += 1) {
      const refined = axisThrough(reading.middle, straight, lens);
      if (!refined || !armsApart(refined, axis, radii)) break;
      const again = measureForearm(pixels, linesAlong(refined, lens, radii), skin);
      if (!again) break;
      reading = again;
      axis = refined;
    }
    return { ...reading, axis };
  };
  for (const angle of [0, LOOK_TURNED, -LOOK_TURNED]) {
    const guess = angle === 0 ? straight : turnedInPicture(straight, angle, lens);
    if (!guess) continue;
    const lines = linesAlong(guess, lens, radii);
    if (lines.length < AGREEING) continue;
    const located = locateForearm(pixels, lines, skin);
    const axis = located ? axisThrough(located, straight, lens) : null;
    if (!axis || tried.some((other) => !armsApart(axis, other, radii))) continue;
    const found = measureAlong(axis);
    if (found) return found;
  }
  return tried.some((other) => !armsApart(straight, other, radii)) ? null : measureAlong(straight);
}

function armsApart(a: ArmAxis, b: ArmAxis, radii: readonly [number, number]): boolean {
  const turned = Math.acos(Math.max(-1, Math.min(1, dot(a.direction, b.direction))));
  return turned > MEASURE_AGAIN_TURN || length3(sub(a.origin, b.origin)) > MEASURE_AGAIN_MOVE * radii[0];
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

  /** How wide the forearm is to be drawn: as it was set, an average arm until then. */
  forearm(): ForearmWidth {
    const ratio = this.setRatio ?? 1;
    return { radii: [FOREARM_RADII[0] * ratio, FOREARM_RADII[1] * ratio], measured: this.setRatio !== null };
  }
}

/** Where a forearm runs, in the hand's own axes: its middle line. */
export interface ArmLine {
  /** Where the arm's middle line passes the wrist, from the wrist joint, in metres. */
  offset: Vec3;
  /** Along the arm, away from the hand (a unit vector; straight on is [0, -1, 0]). */
  along: Vec3;
}

/** A reading is taken only once one of the last two, at most this long before it (milliseconds), agrees with it... */
const ARM_AGREES_MS = 1000;
/** ...within this (radians) and this (metres). */
const ARM_AGREES_TURN = (10 * Math.PI) / 180;
const ARM_AGREES_MOVE = 0.01;
/** How many of the readings before it a new one is compared with. */
const ARM_COMPARED = 2;
/** Two readings this far from the line kept (radians, or metres) replace it: the arm has moved. */
const ARM_JUMP_TURN = (12 * Math.PI) / 180;
const ARM_JUMP_MOVE = 0.02;
/** How much of two readings nearer the line than that is taken. */
const ARM_SHARE = 0.5;
/** How long the line takes to go over to what a reading made of it (milliseconds): readings come five times a second, and a step at each shows. */
const ARM_GLIDE_MS = 250;
/** The arm's line is kept this long after it was last seen (milliseconds)... */
const ARM_KEPT_MS = 2000;
/** ...then goes back to straight on from the hand over this long. */
const ARM_FADES_MS = 1000;

const STRAIGHT_ON: Vec3 = [0, -1, 0];
const STRAIGHT: ArmLine = { offset: [0, 0, 0], along: STRAIGHT_ON };

const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/** Between two lines, `t` of the way from `a` to `b`. */
function between(a: ArmLine, b: ArmLine, t: number): ArmLine {
  return {
    offset: add(a.offset, scale(sub(b.offset, a.offset), t)),
    along: unitOf(add(scale(a.along, 1 - t), scale(b.along, t))) ?? b.along,
  };
}

/** Whether two lines are within `turn` radians and `move` metres of each other. */
const near = (a: ArmLine, b: ArmLine, turn: number, move: number): boolean => angleBetween(a.along, b.along) <= turn && length3(sub(a.offset, b.offset)) <= move;

/**
 * Where one hand's forearm runs, followed in the hand's own axes from
 * reading to reading (a wrist bends, and the arm with it). A reading is
 * taken only where one of the two before it, from the last second, agrees
 * with it (10 degrees, 1 cm): one alone could be anything that looks like
 * an arm once, such as a stretch of skin and a rug the colour of skin.
 * The two together are then taken in by half, or whole where they are far
 * from the line kept (12 degrees, or 2 cm), and the line goes over to it
 * in a quarter of a second rather than at once. Kept two seconds after
 * the arm was last seen, then let go back to straight on from the hand
 * over a second. It goes on being read once the arm's width is set.
 */
export class ArmFollower {
  private kept: ArmLine | null = null;
  /** The line as it was shown when `kept` last changed: it goes over from there to `kept` (null: straight on). */
  private from: ArmLine | null = null;
  /** The last readings, with their times, which the next is compared with. */
  private recent: { line: ArmLine; time: number }[] = [];
  private seenAt = -Infinity;
  private lastTry = -Infinity;

  /** Whether it is time to look for the arm again (`every` ms after the last try). */
  due(time: number, every = MEASURE_EVERY_MS): boolean {
    return time - this.lastTry >= every || time < this.lastTry;
  }

  /** A look for the arm at `time` ms: where it was found (in the hand's axes), or null where it was not. */
  note(line: ArmLine | null, time: number): void {
    this.lastTry = time;
    if (!line) return;
    const along = unitOf(line.along);
    if (!along || !line.offset.every(Number.isFinite)) return;
    const reading: ArmLine = { offset: line.offset.slice() as Vec3, along };
    const recent = this.recent.filter((r) => time - r.time <= ARM_AGREES_MS && r.time <= time);
    this.recent = [...recent, { line: reading, time }].slice(-ARM_COMPARED);
    // The latest of those before it that agrees with it, if any.
    let partner: ArmLine | null = null;
    for (const r of recent) if (near(r.line, reading, ARM_AGREES_TURN, ARM_AGREES_MOVE)) partner = r.line;
    if (!partner) return;
    const pair = between(partner, reading, 0.5);
    const kept = this.faded(time);
    this.keep(kept && near(kept, pair, ARM_JUMP_TURN, ARM_JUMP_MOVE) ? between(kept, pair, ARM_SHARE) : pair, time);
  }

  /**
   * The arm's line at `time` ms, in the hand's axes, and whether it was seen
   * lately (rather than going back to straight on); null where it is taken
   * to go straight on from the hand.
   */
  line(time: number): (ArmLine & { seen: boolean }) | null {
    const shown = this.shown(time);
    if (!shown) return null;
    return { ...shown, seen: time - this.seenAt <= ARM_KEPT_MS };
  }

  /** A new line kept from `time` on, gone over to from the line shown then. */
  private keep(line: ArmLine, time: number): void {
    this.from = this.shown(time);
    this.kept = line;
    this.seenAt = time;
  }

  /** The line shown: going over from where it was to the line kept, and faded back towards straight on once it has not been seen for a while. */
  private shown(time: number): ArmLine | null {
    if (!this.kept) return null;
    const since = time - this.seenAt;
    if (since >= 0 && since < ARM_GLIDE_MS) {
      // Eased in and out, so that the line does not set off or stop with a jolt.
      const t = since / ARM_GLIDE_MS;
      return between(this.from ?? STRAIGHT, this.kept, t * t * (3 - 2 * t));
    }
    return this.faded(time);
  }

  /** The line kept, faded back towards straight on once it has not been seen for a while; null once it has gone. */
  private faded(time: number): ArmLine | null {
    if (!this.kept) return null;
    const unseen = time - this.seenAt;
    if (unseen <= ARM_KEPT_MS) return this.kept;
    const left = 1 - (unseen - ARM_KEPT_MS) / ARM_FADES_MS;
    if (!(left > 0)) {
      this.kept = null;
      this.from = null;
      return null;
    }
    return between(STRAIGHT, this.kept, left);
  }
}

/**
 * The arm's line read in the camera (`axis`, from `findForearm`) in the
 * axes of a hand whose wrist joint is at `wrist` and whose own axes are
 * `handTurn` (both in the camera's).
 */
export function armInHand(axis: ArmAxis, wrist: Vec3, handTurn: Quat): ArmLine {
  const back: Quat = [-handTurn[0], -handTurn[1], -handTurn[2], handTurn[3]];
  return { offset: turn(back, sub(axis.origin, wrist)), along: turn(back, axis.direction) };
}

/**
 * The forearm as a hand reports it: as wide as `width`, running as `line`
 * has it (in the hand's axes; straight on from the hand where null), from a
 * hand whose wrist joint is at `wrist` and whose own axes are `rotation`
 * (both in the session's world).
 */
export function forearmFrom(width: ForearmWidth, line: (ArmLine & { seen: boolean }) | null, wrist: Vec3, rotation: Quat): Forearm {
  const radii: [number, number] = [width.radii[0], width.radii[1]];
  if (!line) return { radii, measured: width.measured, position: [wrist[0], wrist[1], wrist[2]], rotation: [rotation[0], rotation[1], rotation[2], rotation[3]], seen: false };
  return { radii, measured: width.measured, position: add(wrist, turn(rotation, line.offset)), rotation: multiply(rotation, bendOf(line.along)), seen: line.seen };
}

/** The turn from the hand's axes to the arm's, for an arm running `along` (in the hand's axes): the least turn from straight on. */
export function bendOf(along: Vec3): Quat {
  const u = unitOf(along);
  if (!u) return [0, 0, 0, 1];
  // From [0, -1, 0] to u: about [0, -1, 0] x u = [-u.z, 0, u.x].
  const c = -u[1];
  const k: Vec3 = [-u[2], 0, u[0]];
  const s = length3(k);
  if (s < 1e-9) return c > 0 ? [0, 0, 0, 1] : [0, 0, 1, 0];
  const angle = Math.atan2(s, c);
  const h = Math.sin(angle / 2) / s;
  return [k[0] * h, k[1] * h, k[2] * h, Math.cos(angle / 2)];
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
 * The forearm in a camera frame: how wide it is, against an average arm
 * where the hand at `points` (camera axes, from `handInCamera`) is placed,
 * and where it runs (`findForearm`); null where it cannot be told.
 * `landmarks` are where the model saw the hand's points, for the palm's
 * colour; `handTurn` is the hand's own axes in the camera's (taken from
 * `points` unless given).
 */
export function forearmInFrame(
  frame: ARCameraFrame,
  picture: ForearmPicture,
  points: ArrayLike<number>,
  landmarks: readonly HandModelPoint[],
  side: HandSide,
  handTurn?: Quat
): ForearmFound | null {
  const turnOfHand = handTurn ?? handAxes(points, side);
  if (!turnOfHand) return null;
  const straight = straightArm([points[0], points[1], points[2]], turnOfHand);
  if (linesAlong(straight, frame).length < AGREEING) return null;
  const wrist: Vec2 = [landmarks[0].x * frame.width, landmarks[0].y * frame.height];
  const knuckle: Vec2 = [landmarks[9].x * frame.width, landmarks[9].y * frame.height];
  const palmLength = Math.hypot(knuckle[0] - wrist[0], knuckle[1] - wrist[1]);
  if (!(palmLength > 2)) return null;
  const palm: Vec2 = [wrist[0] + (knuckle[0] - wrist[0]) * PALM_ALONG, wrist[1] + (knuckle[1] - wrist[1]) * PALM_ALONG];
  const palmRadius = (PALM_DISC * palmLength) / 2;
  // What has to be read: wherever the arm is looked for (straight on from
  // the hand, and turned either way), as far out as it is looked for, and
  // the palm's disc.
  let box: [number, number, number, number] = [palm[0] - palmRadius, palm[1] - palmRadius, palm[0] + palmRadius, palm[1] + palmRadius];
  let widest = 0;
  for (const guess of [straight, turnedInPicture(straight, LOOK_TURNED, frame), turnedInPicture(straight, -LOOK_TURNED, frame)]) {
    if (!guess) continue;
    for (const line of linesAlong(guess, frame)) {
      widest = Math.max(widest, line.half);
      const reach = (LOCATE_REACH + 0.4) * line.half;
      const along = 0.15 * line.half;
      for (const s of [-1, 1]) {
        for (const t of [-1, 1]) {
          const x = line.centre[0] + line.across[0] * reach * s + line.along[0] * along * t;
          const y = line.centre[1] + line.across[1] * reach * s + line.along[1] * along * t;
          box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
        }
      }
    }
  }
  const read = picture.read(frame, box, Math.min(1, READ_HALF / Math.max(widest, 1e-6)));
  if (!read) return null;
  const { offset } = read;
  const shrink = read.scale;
  // The part read, as a camera of its own: the frame's lens, cropped and scaled.
  const lens: Lens = {
    width: read.pixels.width,
    height: read.pixels.height,
    fx: frame.fx * shrink,
    fy: frame.fy * shrink,
    cx: (frame.cx - offset[0]) * shrink,
    cy: (frame.cy - offset[1]) * shrink,
  };
  const skin = skinColour(read.pixels, [(palm[0] - offset[0]) * shrink, (palm[1] - offset[1]) * shrink], palmRadius * shrink);
  if (!skin) return null;
  return findForearm(read.pixels, lens, straight, skin);
}
