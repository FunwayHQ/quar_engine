/**
 * The leg in front of a shoe, found in the camera's picture: where it hides
 * the shoe drawn over the one underneath.
 *
 * The shoe says where the leg can be: up out of its opening. What the leg
 * looks like is learnt from the picture itself, afresh at every look: the
 * colours seen where the leg must be, against those of the shoe's front and
 * of the floor round it. Every pixel near the ankle is then asked which it
 * looks like. Where trousers and shoe look alike, the place alone decides,
 * and the leg is an average one.
 */

import type { Vec3 } from '../../session/types';
import { turned, undone, type Turn } from '../hands/fit';
import type { ShoeLens } from './detector';

/** A shoe as the picture was taken: its place and turn in the camera's space (X right, Y up, looking along -Z), and its size. */
export interface ShoeInView {
  /** The middle of its sole, on the ground side. */
  position: Vec3;
  /** Its X, Y (up) and Z (towards the toe), as columns. */
  turn: Turn;
  length: number;
  width: number;
}

/** A rectangle of the picture, in its pixels. */
export interface PictureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Planes across the leg, in lengths of the shoe above the sole. */
const HEIGHTS = [0.22, 0.28, 0.35, 0.43, 0.52, 0.64, 0.8, 1.0, 1.25] as const;
/** Ways a leg may lean, across and along the shoe, as slopes: upright first. The one whose colours stand out best is taken. */
const LEANS: ReadonlyArray<readonly [number, number]> = [[0, 0], [0.4, 0], [-0.4, 0], [0, -0.4], [0, 0.35], [0.45, -0.45], [-0.45, -0.45]];
/** How much better than the way it leant before (or than upright) another must do to be taken. */
const STEADY = 0.35;
/** How much of what the looks before made of each way of leaning, and of the colours, is kept at the next: one odd look changes nothing. */
const KEPT = 0.6;
/** Half the leg's width and depth, and how far behind the shoe's middle it stands, in lengths of the shoe. */
const HALF = [0.15, 0.19] as const;
const BEHIND = 0.265;

/** How many colours stand for the leg, the shoe and the floor. */
const COLOURS = [4, 4, 5] as const;
const LEG = 0;
const SHOE = 1;
const FLOOR = 2;

/** So far from every colour of the shoe and the floor, in squares of their spread over two, a pixel shows something else. */
const STRANGE = 8;

const smooth = (from: number, to: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The part of the picture that holds the shoe, the ankle and some of the floor; null where too little of it is in the picture. */
export function legRect(shoe: ShoeInView, lens: ShoeLens): PictureRect | null {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  const { length: l } = shoe;
  for (const x of [-0.36, 0.36]) for (const z of [-0.62, 0.62]) for (const y of [0, 1]) {
    const p = turned(shoe.turn, [x * l, y * l, (y > 0 ? Math.min(z, 0) : z) * l]);
    const at: Vec3 = [p[0] + shoe.position[0], p[1] + shoe.position[1], p[2] + shoe.position[2]];
    if (at[2] > -0.15 * l) continue;
    const [u, v] = [lens.cx + (lens.fx * at[0]) / -at[2], lens.cy - (lens.fy * at[1]) / -at[2]];
    [x0, x1, y0, y1] = [Math.min(x0, u), Math.max(x1, u), Math.min(y0, v), Math.max(y1, v)];
  }
  [x0, y0] = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0))];
  [x1, y1] = [Math.min(lens.width, Math.ceil(x1)), Math.min(lens.height, Math.ceil(y1))];
  return x1 - x0 > 16 && y1 - y0 > 16 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** Colours apart as the eye has them apart, near enough: lightness counting for less than hue, so that a fold's shade is still the same cloth. */
function opponent(data: ArrayLike<number>, count: number): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const [r, g, b] = [Math.sqrt(data[i * 4] / 255), Math.sqrt(data[i * 4 + 1] / 255), Math.sqrt(data[i * 4 + 2] / 255)];
    out[i * 3] = (r + g + b) / 3 * 0.8;
    out[i * 3 + 1] = (r - g) * 1.6;
    out[i * 3 + 2] = (g * 0.5 + r * 0.5 - b) * 1.3;
  }
  return out;
}

/** The few colours that stand for many: means, how far each spreads, and its share. */
function palette(colours: Float32Array, at: readonly number[], count: number): Array<{ mean: Vec3; base: number; sharp: number }> {
  if (at.length < 12) return [];
  const colour = (i: number): Vec3 => [colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2]];
  const far = (a: Vec3, b: Vec3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // Begun from colours far from one another.
  const stride = Math.max(1, Math.floor(at.length / 160));
  const means: Vec3[] = [colour(at[at.length >> 1])];
  while (means.length < count) {
    let [best, most] = [at[0], -1];
    for (let k = 0; k < at.length; k += stride) {
      const c = colour(at[k]);
      const d = Math.min(...means.map((m) => far(m, c)));
      if (d > most) [best, most] = [at[k], d];
    }
    means.push(colour(best));
  }
  let groups: number[][] = [];
  for (let round = 0; round < 6; round += 1) {
    groups = means.map(() => []);
    for (const i of at) {
      const c = colour(i);
      let near = 0;
      for (let m = 1; m < means.length; m += 1) if (far(means[m], c) < far(means[near], c)) near = m;
      groups[near].push(i);
    }
    groups.forEach((group, m) => {
      if (!group.length) return;
      const sum: Vec3 = [0, 0, 0];
      for (const i of group) for (let k = 0; k < 3; k += 1) sum[k] += colours[i * 3 + k];
      means[m] = [sum[0] / group.length, sum[1] / group.length, sum[2] / group.length];
    });
  }
  return means.flatMap((mean, m) => {
    const group = groups[m];
    if (group.length < 0.04 * at.length) return [];
    const spread = Math.sqrt(group.reduce((sum, i) => sum + far(mean, colour(i)), 0) / group.length / 3);
    const s = Math.max(0.028, spread);
    return [{ mean, base: Math.log(group.length / at.length) - 3 * Math.log(s), sharp: 1 / (2 * (s * s + 0.0006)) }];
  });
}

/** Means over squares of `2 * r + 1` pixels, in one pass each way. */
function blurred(values: Float32Array, width: number, height: number, r: number): Float32Array {
  const pass = (from: Float32Array, w: number, h: number): Float32Array => {
    // Turned over as it goes, so that twice is once each way.
    const to = new Float32Array(from.length);
    for (let y = 0; y < h; y += 1) {
      let [sum, n] = [0, 0];
      for (let x = 0; x < Math.min(w, r); x += 1) { sum += from[y * w + x]; n += 1; }
      for (let x = 0; x < w; x += 1) {
        if (x + r < w) { sum += from[y * w + x + r]; n += 1; }
        if (x - r - 1 >= 0) { sum -= from[y * w + x - r - 1]; n -= 1; }
        to[x * h + y] = sum / n;
      }
    }
    return to;
  };
  return pass(pass(values, width, height), height, width);
}

/** Values smoothed so that they change where the picture does (He's guided filter, on its lightness). */
function guided(values: Float32Array, guide: Float32Array, width: number, height: number, r: number, eps: number): Float32Array {
  const count = values.length;
  const both = new Float32Array(count);
  const square = new Float32Array(count);
  for (let i = 0; i < count; i += 1) { both[i] = values[i] * guide[i]; square[i] = guide[i] * guide[i]; }
  const [mv, mg, mb, ms] = [values, guide, both, square].map((one) => blurred(one, width, height, r));
  const a = new Float32Array(count);
  const b = new Float32Array(count);
  for (let i = 0; i < count; i += 1) { a[i] = (mb[i] - mv[i] * mg[i]) / (ms[i] - mg[i] * mg[i] + eps); b[i] = mv[i] - a[i] * mg[i]; }
  const [ma, mc] = [blurred(a, width, height, r), blurred(b, width, height, r)];
  const out = new Float32Array(count);
  for (let i = 0; i < count; i += 1) out[i] = ma[i] * guide[i] + mc[i];
  return out;
}

/** Whether the shoe is seen from above or from the front, 0 to 1: there its leg comes up towards the camera, and hides what lies behind it. */
const fromAbove = ({ eye }: Sights): number =>
  eye[1] > 0 ? (1 - smooth(0.45, 0.8, Math.abs(eye[0]) / eye[1])) * smooth(-0.15, 0, (eye[2] + BEHIND) / eye[1]) : 0;

/** Where each line of sight passes at the height of a hem, in the shoe's lengths: across it and along it. NaN where it looks up. */
function atTheHem({ eye, ways }: Sights, count: number): { across: Float32Array; along: Float32Array } {
  const [across, along] = [new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i += 1) {
    const t = ways[i * 3 + 1] < 0 ? (HEM - eye[1]) / ways[i * 3 + 1] : NaN;
    across[i] = eye[0] + ways[i * 3] * t;
    along[i] = eye[2] + ways[i * 3 + 2] * t;
  }
  return { across, along };
}

/** The height of a hem, in lengths of the shoe. */
const HEM = 0.12;
/** Strips along the shoe, across this much of its length either way, for `behindTheLeg`. */
const STRIPS = 32;
const ACROSS = 0.45;
/** A shoe's half width, and how far out from its middle its surroundings are asked for, for `beside`. */
const EDGE = 0.17;
const AROUND = [0.21, 0.36] as const;
/** So far from every colour of its surroundings, in squares of their spread over two, a place is not one of them. */
const APART = 5;
/** Over so much of the shoe's length, behind the hem, does it go in under the trousers; and a new shoe's half width at the most. */
const UNDER = 0.16;
const OUTMOST = 0.25;

/** How far towards the toe the leg reaches, strip by strip along the shoe; -9 where there is none. */
function frontOf(leg: Float32Array, across: Float32Array, along: Float32Array): Float32Array {
  const front = new Float32Array(STRIPS).fill(-9);
  for (let i = 0; i < leg.length; i += 1) {
    if (!(leg[i] > 0.6)) continue;
    const strip = Math.round((across[i] / ACROSS + 1) * 0.5 * (STRIPS - 1));
    if (strip >= 0 && strip < STRIPS) front[strip] = Math.max(front[strip], along[i]);
  }
  return front;
}

/**
 * Strip by strip along the shoe, what lies behind the front of the leg goes
 * with it. (A new shoe with a tall shaft would show its back between the
 * wearer's trousers and their lap otherwise.)
 */
function behindTheLeg(leg: Float32Array, across: Float32Array, along: Float32Array, front: Float32Array, facing: number): void {
  for (let i = 0; i < leg.length; i += 1) {
    const place = (across[i] / ACROSS + 1) * 0.5 * (STRIPS - 1);
    if (!(leg[i] < 1) || !(place >= 0 && place <= STRIPS - 1)) continue;
    const strip = Math.min(STRIPS - 2, Math.floor(place));
    const edge = front[strip] + (front[strip + 1] - front[strip]) * (place - strip);
    leg[i] = Math.max(leg[i], facing * smooth(0, 0.06, edge - along[i]) * smooth(0.1, 0.2, -along[i]));
  }
}

/**
 * Beside the leg, on the shoe's one side (-1) or the other (1): how much of
 * what is seen where its heel should show is only more of what lies round
 * it, 0 to 1. A carpet that goes on up to the trousers, or a hand that lies
 * over both, shows that there is no heel to be seen there; so does a leg
 * that covers all of it. Null where too little of it is in the picture.
 */
function beside(leg: Float32Array, across: Float32Array, along: Float32Array, colours: Float32Array, side: number): number | null {
  const [within, around]: [number[], number[]] = [[], []];
  let covered = 0;
  for (let i = 0; i < leg.length; i += 1) {
    const [x, z] = [across[i] * side, along[i]];
    if (!(z < -0.1 && z > -0.46)) continue;
    const [its, near] = [x > 0.02 && x < EDGE - 0.02, x > AROUND[0] && x < AROUND[1]];
    if (leg[i] > 0.3) covered += its ? 1 : 0;
    else if (its) within.push(i);
    else if (near) around.push(i);
  }
  if (covered + within.length < 40) return null;
  if (within.length < 0.12 * (covered + within.length)) return 1;
  if (around.length < 30) return null;
  const its = palette(colours, around, 6);
  let n = 0;
  for (const i of within) if (its.some(({ mean, sharp }) => ((colours[i * 3] - mean[0]) ** 2 + (colours[i * 3 + 1] - mean[1]) ** 2 + (colours[i * 3 + 2] - mean[2]) ** 2) * sharp < APART)) n += 1;
  return n / within.length;
}

/**
 * Where no heel is to be seen beside the leg, the new one goes in under the
 * trousers as well: narrower and narrower behind the hem. No further out
 * than a new shoe goes: the other foot's may stand there.
 */
function underTheLeg(leg: Float32Array, across: Float32Array, along: Float32Array, front: Float32Array, side: number, share: number): void {
  const stripAt = (x: number) => Math.round((x / ACROSS + 1) * 0.5 * (STRIPS - 1));
  // The hem, a little to this side of the shoe's middle. No trousers over the middle: a bare ankle, whose shoe shows round it.
  const hem = Math.min(0.1, Math.max(front[stripAt(0.03 * side)], front[stripAt(0.07 * side)]));
  if (hem < -0.2) return;
  for (let i = 0; i < leg.length; i += 1) {
    const x = across[i] * side;
    if (!(x > 0 && x < OUTMOST && along[i] < hem) || leg[i] >= 1) continue;
    // How far out the leg goes there, on this side.
    let out = 0;
    for (let strip = stripAt(0); strip >= 0 && strip < STRIPS && front[strip] > along[i]; strip += side) out = Math.abs((strip / (STRIPS - 1)) * 2 - 1) * ACROSS;
    const shows = 0.22 * (1 - smooth(0, UNDER, hem - along[i]));
    leg[i] = Math.max(leg[i], share * smooth(-0.012, 0.012, x - out - shows));
  }
}

/** Heights at which the middle of a leg is looked for, in lengths of the shoe, and how far it may lean, as slopes. */
const UP = [0.42, 0.55, 0.7, 0.85, 1.05] as const;
const STEEPEST = 1.5;
/** What a slope of one costs against the share of the leg's middle that lies on cloth: a leg is upright until it shows otherwise. */
const UPRIGHT = 0.07;

/**
 * Which way the leg goes from the ankle, as slopes across and along the shoe:
 * the way whose middle lies furthest in from the edges of what was found.
 * (Along a line of sight it cannot tell nearer from further; what the leg
 * hides is the same.)
 */
function wayOf(leg: Float32Array, width: number, height: number, rect: PictureRect, lens: ShoeLens, shoe: ShoeInView, eye: Vec3): [number, number] {
  const r = Math.max(2, Math.round(0.08 * Math.max(width, height)));
  const inside = blurred(blurred(leg, width, height, r), width, height, r);
  const { turn, position: p, length: l } = shoe;
  const heights = UP.filter((h) => h < eye[1] * 0.75);
  const score = (across: number, along: number): number => {
    let [sum, n] = [0, 0];
    for (const h of heights) {
      const at = turned(turn, [across * (h - 0.2) * l, h * l, (along * (h - 0.2) - BEHIND) * l]);
      const far = -(at[2] + p[2]);
      if (far < 0.05 * l) continue;
      const x = Math.floor(((lens.cx + (lens.fx * (at[0] + p[0])) / far - rect.x) / rect.width) * width);
      const y = Math.floor(((lens.cy - (lens.fy * (at[1] + p[1])) / far - rect.y) / rect.height) * height);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      sum += inside[y * width + x];
      n += 1;
    }
    return (n ? sum / n : 0) - UPRIGHT * (across * across + along * along);
  };
  let [best, most]: [[number, number], number] = [[0, 0], score(0, 0)];
  for (const step of [0.3, 0.1]) {
    const [a0, b0] = best;
    const reach = step === 0.3 ? 5 : 2;
    for (let i = -reach; i <= reach; i += 1) for (let j = -reach; j <= reach; j += 1) {
      const [a, b] = [a0 + i * step, b0 + j * step];
      if (Math.abs(a) > STEEPEST || Math.abs(b) > STEEPEST) continue;
      const s = score(a, b);
      if (s > most) [best, most] = [[a, b], s];
    }
  }
  return best;
}

/** What is kept of a foot's leg from one look to the next. */
export interface LegMemory {
  /** Which way it leans, of `LEANS`. */
  lean: number;
  /** Which way it was seen to go, as slopes across and along the shoe. */
  slopes: [number, number];
  /** How well each way of leaning has explained the pictures. */
  scores: number[];
  /** How well the colours have told the leg from the rest. */
  told: number;
  /** How surely no heel shows beside it, on the one side and the other. */
  hidden: [number, number];
}

export interface LegMask {
  width: number;
  height: number;
  /** How likely each pixel is to show the leg, 0 to 1, rows from the top. */
  leg: Float32Array;
  /** How far the leg's colours lie from the others', 0 (alike: the place alone decided) to 1. */
  told: number;
  /** Which way it goes up from the ankle, in the shoe's space, one long. */
  way: Vec3;
  /** Hand it to the next look at the same foot. */
  memory: LegMemory;
}

/** The lines of sight through the pixels of a part of the picture, as the shoe has them: the camera, then three numbers a pixel. */
interface Sights {
  eye: Vec3;
  ways: Float32Array;
}

function sightsOf(width: number, height: number, rect: PictureRect, lens: ShoeLens, shoe: ShoeInView): Sights {
  const back = undone(shoe.turn);
  const { length: l, position: p } = shoe;
  const at = turned(back, [-p[0], -p[1], -p[2]]);
  const ways = new Float32Array(width * height * 3);
  for (let j = 0, k = 0; j < height; j += 1) {
    const y = -(rect.y + ((j + 0.5) / height) * rect.height - lens.cy) / lens.fy;
    for (let i = 0; i < width; i += 1, k += 3) {
      const x = (rect.x + ((i + 0.5) / width) * rect.width - lens.cx) / lens.fx;
      ways[k] = back[0] * x + back[1] * y - back[2];
      ways[k + 1] = back[3] * x + back[4] * y - back[5];
      ways[k + 2] = back[6] * x + back[7] * y - back[8];
    }
  }
  return { eye: [at[0] / l, at[1] / l, at[2] / l], ways };
}

type Seeds = [number[], number[], number[]];

/** How near each line of sight passes to a leg's middle, in its own half widths, and the pixels that surely show leg, shoe or floor. */
function placeLeg({ eye, ways }: Sights, count: number, step: number, [across, along]: readonly [number, number], wide: number, facing: number): { place: Float32Array; seeds: Seeds } {
  const place = new Float32Array(count).fill(9);
  const seeds: Seeds = [[], [], []];
  const planes = HEIGHTS.filter((h) => h <= eye[1] * 0.92).map((h) => {
    const wider = 1 / (1 + 0.25 * h);
    return { h, x: across * (h - 0.2), z: along * (h - 0.2) - BEHIND, rx: wider / HALF[0], rz: wider / HALF[1] };
  });
  for (let k = 0; k < count; k += step) {
    const [wx, wy, wz] = [ways[k * 3], ways[k * 3 + 1], ways[k * 3 + 2]];
    let near = 81;
    let high = 81;
    for (const plane of planes) {
      const t = (plane.h - eye[1]) / wy;
      if (!(t > 0)) continue;
      const dx = (eye[0] + wx * t - plane.x) * plane.rx;
      const dz = (eye[2] + wz * t - plane.z) * plane.rz;
      const d = dx * dx + dz * dz;
      if (d < near) near = d;
      if (plane.h >= 0.35 && d < high) high = d;
    }
    near = Math.sqrt(near);
    place[k] = near;
    // (Ahead of the ankle a shoe may show as well: nothing there is surely the leg.)
    if (high < 0.36) { if (facing < 0.5 || eye[2] + (wz * (HEM - eye[1])) / wy < 0) seeds[LEG].push(k); }
    else if (near > 1.55) {
      const top = (0.2 - eye[1]) / wy;
      const [tx, tz] = [eye[0] + wx * top, eye[2] + wz * top];
      if (top > 0 && Math.abs(tx) < wide * 0.75 && tz > 0.02 && tz < 0.43) seeds[SHOE].push(k);
      else if (near > 1.9) {
        const ground = -eye[1] / wy;
        if (ground > 0 && (Math.abs(eye[0] + wx * ground) > wide + 0.09 || Math.abs(eye[2] + wz * ground) > 0.6)) seeds[FLOOR].push(k);
      }
    }
  }
  return { place, seeds };
}

type Palettes = Array<ReturnType<typeof palette>>;

function likeness(colours: Float32Array, palettes: Palettes, kind: number, i: number): number {
  let best = -30;
  const [a, b, c] = [colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2]];
  for (const one of palettes[kind]) {
    const { mean } = one;
    const d = (a - mean[0]) * (a - mean[0]) + (b - mean[1]) * (b - mean[1]) + (c - mean[2]) * (c - mean[2]);
    best = Math.max(best, one.base - d * one.sharp);
  }
  return best;
}

/** Whether a pixel looks like nothing of the shoe or the floor. */
function strange(colours: Float32Array, palettes: Palettes, i: number): boolean {
  const [a, b, c] = [colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2]];
  return [SHOE, FLOOR].every((kind) => palettes[kind].every(({ mean, sharp }) => ((a - mean[0]) ** 2 + (b - mean[1]) ** 2 + (c - mean[2]) ** 2) * sharp > STRANGE));
}

/** How much more a pixel looks like the leg than like anything else. */
const legLike = (colours: Float32Array, palettes: Palettes, i: number): number =>
  likeness(colours, palettes, LEG, i) - Math.max(likeness(colours, palettes, SHOE, i), likeness(colours, palettes, FLOOR, i));

/**
 * Where the leg is in a part of the picture.
 *
 * @param picture the part, at any size (110 pixels along its longer side do)
 * @param rect which part of the picture it is
 * @param before what the last look at the same foot kept (`LegMask.memory`)
 */
export function findLeg(picture: { width: number; height: number; data: ArrayLike<number> }, rect: PictureRect, lens: ShoeLens, shoe: ShoeInView, before: LegMemory | null = null): LegMask {
  const { width, height } = picture;
  const count = width * height;
  const sights = sightsOf(width, height, rect, lens, shoe);
  const wide = Math.max(0.3, shoe.width / shoe.length) / 2;
  const colours = opponent(picture.data, count);
  const facing = fromAbove(sights);

  // Which way it leans: tried on few pixels.
  const last = before?.lean ?? 0;
  let lean = last;
  let best = -Infinity;
  let shows = false;
  const scores = LEANS.map((slopes, n) => {
    /** What the looks before made of it counts too; a look that cannot judge it counts against it a little. */
    const withBefore = (score: number) => (before ? before.scores[n] * KEPT + score * (1 - KEPT) : score);
    const { seeds } = placeLeg(sights, count, 7, slopes, wide, facing);
    if (n === 0) shows = seeds[SHOE].length >= 12;
    // Seen from behind, even an upright leg hides the whole shoe: then only the floor is not it. Where the shoe should
    // show, a way of leaning that hides it all is not believed.
    const others = [SHOE, FLOOR].filter((kind) => seeds[kind].length >= 12);
    if (seeds[LEG].length < 12 || !others.length || (shows && seeds[SHOE].length < 12)) return withBefore(-2);
    const palettes = seeds.map((at, i) => palette(colours, at, COLOURS[i]));
    const mean = (kind: number, sign: number) => {
      const at = seeds[kind];
      return at.reduce((sum, i) => sum + Math.max(-3, Math.min(3, sign * legLike(colours, palettes, i))), 0) / at.length;
    };
    const score = withBefore(mean(LEG, 1) + (others.reduce((sum, kind) => sum + mean(kind, -1), 0) / others.length) * 2);
    const steady = score + (n === last ? STEADY : 0) + (n === 0 ? STEADY / 2 : 0);
    if (steady > best) [best, lean] = [steady, n];
    return score;
  });

  const { place, seeds } = placeLeg(sights, count, 1, LEANS[lean] ?? LEANS[0], wide, facing);
  const palettes = seeds.map((at, i) => palette(colours, at, COLOURS[i]));
  const known = palettes[LEG].length > 0 && palettes[SHOE].length + palettes[FLOOR].length > 0;
  // Asked of the seeds themselves: how well do the colours tell the leg from the shoe (from the floor, where no shoe shows)?
  let told = 0;
  if (known) {
    const other = palettes[SHOE].length ? SHOE : FLOOR;
    const right = (kind: number, isLeg: boolean) => {
      const at = seeds[kind];
      let n = 0;
      for (const i of at) if (likeness(colours, palettes, LEG, i) > likeness(colours, palettes, other, i) === isLeg) n += 1;
      return at.length ? n / at.length : 1;
    };
    told = smooth(0.62, 0.9, Math.min(right(LEG, true), right(other, false)));
    if (before && told < before.told) told = before.told * KEPT + told * (1 - KEPT);
  }
  const { across, along } = atTheHem(sights, count);
  // How far behind the shoe's middle a line of sight passes it, at the height of a hem.
  const behind = along.map((z) => (z === z ? smooth(-0.02, 0.2, -z) : 0));
  const says = new Float32Array(count);
  const guide = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const near = place[i];
    // By the place alone: surely the leg in its middle, surely not two widths out.
    const byPlace = 3.2 - 3.2 * (near / 1.02) ** 2;
    // Seen from above, the shoe's front is ahead of any leg: only cloth that is plainly not the shoe hides it.
    const ahead = along[i] === along[i] ? facing * smooth(0, 0.14, along[i]) : 0;
    // The colours may move the edge, out to loose trousers and in to a thin ankle.
    const loose = Math.max(-6, 1.9 - 1.7 * Math.max(0, near - 1) ** 1.2 * 2.4);
    let value = byPlace;
    if (known && told > 0) {
      let colour = Math.max(-5, Math.min(5, legLike(colours, palettes, i)));
      // Behind the hem comes the wearer: a lap, a shirt. They hide a heel as well.
      if (facing * behind[i] > 0.5 && colour < 3 && strange(colours, palettes, i)) colour = 3;
      // Over the heel, trousers may spread as wide as they like; over the toe, a dark shoe is no trouser leg.
      const wide = Math.max(Math.min(loose, byPlace + 2.6), -7 + 5.5 * behind[i] * facing);
      value = (byPlace - 6 * ahead) * (1 - told) + (colour * 1.1 + wide - (1.5 + 8 * (1 - told)) * ahead) * told;
    } else value -= 6 * ahead;
    says[i] = Math.max(-6, Math.min(6, near > 3.2 + 1.5 * behind[i] * facing ? -6 : value));
    guide[i] = colours[i * 3];
  }
  const smoothed = guided(says, guide, width, height, 3, 0.0009);
  // Only what hangs together with the leg's middle is the leg.
  const leg = new Float32Array(count);
  const queue = seeds[LEG].filter((i) => smoothed[i] > 0);
  const reached = new Uint8Array(count);
  for (const i of queue) reached[i] = 1;
  while (queue.length) {
    const i = queue.pop() as number;
    const x = i % width;
    for (const n of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (n >= 0 && n < count && !reached[n] && smoothed[n] > -0.6) { reached[n] = 1; queue.push(n); }
    }
  }
  // A hole in it is cloth all the same (a seam, a button): what the edge of the picture does not reach is filled.
  const outside = new Uint8Array(count);
  const spread = (i: number): void => {
    if (!outside[i] && !(reached[i] && smoothed[i] > 0)) { outside[i] = 1; queue.push(i); }
  };
  for (let x = 0; x < width; x += 1) { spread(x); spread(count - 1 - x); }
  for (let y = 0; y < height; y += 1) { spread(y * width); spread(y * width + width - 1); }
  while (queue.length) {
    const i = queue.pop() as number;
    const x = i % width;
    if (x > 0) spread(i - 1);
    if (x < width - 1) spread(i + 1);
    if (i >= width) spread(i - width);
    if (i + width < count) spread(i + width);
  }
  for (let i = 0; i < count; i += 1) leg[i] = !outside[i] ? Math.max(0.9, 1 / (1 + Math.exp(-2.2 * smoothed[i]))) : reached[i] ? 1 / (1 + Math.exp(-2.2 * smoothed[i])) : 0;
  // Ragged edges are drawn smooth. Behind the shoe's middle, a hem hangs a little out over it.
  const soft = blurred(blurred(leg, width, height, 1), width, height, 1);
  const round = blurred(blurred(leg, width, height, 2), width, height, 2);
  for (let i = 0; i < count; i += 1) {
    leg[i] = Math.max(smooth(0.25, 0.75, soft[i]), behind[i] * smooth(0.08, 0.34, round[i]));
  }
  const now = wayOf(leg, width, height, rect, lens, shoe, sights.eye);
  const slopes: [number, number] = before ? [before.slopes[0] * KEPT + now[0] * (1 - KEPT), before.slopes[1] * KEPT + now[1] * (1 - KEPT)] : now;
  const steep = Math.hypot(slopes[0], 1, slopes[1]);
  const hidden: [number, number] = [0, 0];
  if (told > 0.3 && facing > 0) {
    const front = frontOf(leg, across, along);
    behindTheLeg(leg, across, along, front, facing);
    [-1, 1].forEach((side, n) => {
      const share = beside(leg, across, along, colours, side);
      const now = share === null ? before?.hidden[n] ?? 0 : smooth(0.5, 0.75, share);
      hidden[n] = before ? before.hidden[n] * KEPT + now * (1 - KEPT) : now;
      underTheLeg(leg, across, along, front, side, facing * smooth(0.35, 0.65, hidden[n]));
    });
  }
  return { width, height, leg, told, way: [slopes[0] / steep, 1 / steep, slopes[1] / steep], memory: { lean, slopes, scores, told, hidden } };
}
