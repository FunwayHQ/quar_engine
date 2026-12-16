/**
 * Where a hand found by MediaPipe lies in front of the camera, and in the
 * session's world.
 *
 * MediaPipe gives each hand's 21 points twice: where it saw them in the
 * picture, and in metres about the hand's middle, in its own axes (x to the
 * right of the picture, y down it, z away from the camera). The points in
 * the picture are good (a few per cent of the palm's length on drawn hands);
 * the shape in metres is the model's guess, and it is least sure of depth:
 * a hand lying tilted away from the camera comes out turned towards it, and
 * flattened. `handInCamera` therefore trusts the picture and an average
 * palm more than the model's shape (see there). Each point is then put on
 * its own line of sight at the depth found for it, so that what is drawn on
 * a hand lies exactly over the picture, at the distance of an average hand.
 */

import type { ARCameraFrame } from '../../session/types';
import { after, bestTurn, NO_TURN, placeOnSight, slideOntoSight, turned, turnFromAhead, undone, type Sight, type Turn } from './fit';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** How many points MediaPipe gives a hand. */
export const HAND_POINTS = 21;

/**
 * MediaPipe's 21 points of a hand, in its order: the wrist, then each
 * finger from where it joins the hand to its tip (the thumb from its base,
 * by the wrist).
 */
export const HAND_JOINT_NAMES = [
  'wrist',
  'thumbBase',
  'thumbKnuckle',
  'thumbJoint',
  'thumbTip',
  'indexKnuckle',
  'indexMiddle',
  'indexEnd',
  'indexTip',
  'middleKnuckle',
  'middleMiddle',
  'middleEnd',
  'middleTip',
  'ringKnuckle',
  'ringMiddle',
  'ringEnd',
  'ringTip',
  'littleKnuckle',
  'littleMiddle',
  'littleEnd',
  'littleTip',
] as const;

export type HandJointName = (typeof HAND_JOINT_NAMES)[number];

/** The fingertips: thumb, index, middle, ring and little finger. */
export const FINGERTIPS: readonly number[] = [4, 8, 12, 16, 20];

/** Where the palm is: the wrist and the four knuckles. */
const PALM: readonly number[] = [0, 5, 9, 13, 17];

/**
 * How large a hand is taken to be: the four bones of its palm, from the
 * wrist to each knuckle, this long on average, in metres. It is the size
 * MediaPipe's model gives a hand it sees well (9.6 to 10.3 cm on a drawn
 * hand held palm on, turned, tilted and further off, 2026-12-15), and the
 * generic hands' of the WebXR input profiles from joint to joint. Seen from
 * the back, the same drawn hand came out half that size, which put it at
 * half its distance: a hand does not change size, so the model's points
 * are made one size before they are placed, that of the average palm as
 * the model marks it (`PALM_SHAPE`, 0.932 times this).
 */
export const HAND_SIZE = 0.098;

/** How large the hand of these points is: the average length of the four bones of its palm, from the wrist to each knuckle. */
export function handSize(points: ArrayLike<HandModelPoint>): number {
  if (points.length < 18) return 0;
  const wrist = points[0];
  let sum = 0;
  for (const knuckle of [5, 9, 13, 17]) {
    const k = points[knuckle];
    sum += Math.hypot(k.x - wrist.x, k.y - wrist.y, k.z - wrist.z);
  }
  return sum / 4;
}

/**
 * The palm of an average right hand as the model marks it, its wrist and
 * four knuckles (`PALM`), in the hand's own axes as `handAxes` gives them
 * (x across, towards the thumb; y from the wrist to the middle finger's
 * knuckle; z out of the palm), in metres. A left hand's palm is its mirror
 * image (x the other way). The palm bends little, so its shape is known
 * better than the model's guess of it.
 *
 * Made from the mean of the generic hands of the WebXR input profiles
 * (`@webxr-input-profiles/assets` 1.0.20, MIT; the left one mirrored),
 * `HAND_SIZE` large, with each point moved to where MediaPipe 0.10.35 marks
 * it on them: read off 770 looks at 44 poses of the drawn hands of the site
 * tests (2026-12-16), each mark taken back onto the palm's plane, weighed
 * by how squarely the palm faced the camera. The model marks the wrist
 * about 1.7 cm along the hand from the joint and the knuckles about 1 cm
 * towards the fingers, so the palm it sees is 7% smaller than its joints
 * (`HAND_SIZE` times 0.932) and shorter for its width: 1.37 times as long
 * from the wrist to the middle knuckle as the knuckles are wide, against
 * the joints' 1.50.
 *
 * Fitted to the joints' palm, the drawn hands came out 7% too far typically
 * (15% at the 90th percentile; a real hand photographed beside a card of
 * known size, 6%); fitted to this one, 2.8% (8%), and 3 to 4% at poses left
 * out of the reading. The palm's facing came out 8.2 degrees off typically,
 * against 9.2: 2 degrees nearer on hands tilted, 6 to 7 on hands turned
 * aside and on hands both tilted and turned (whose 90th percentile fell from
 * 26 to 15), 1 further on hands facing the camera or seen from the back. A
 * right hand turned 50 degrees aside is now read turned the other way, as
 * the left one was already (see `handPlacements`): the 90th percentile over
 * all the poses rose from 26 to 32 degrees by it.
 */
export const PALM_SHAPE: readonly Vec3[] = [
  [0, 0, 0],
  [0.02321, 0.09678, 0.00879],
  [0, 0.09224, 0],
  [-0.0215, 0.08495, 0.00148],
  [-0.04065, 0.07499, 0.00681],
];

/**
 * How large the model's own shape of a hand is made before it is placed:
 * the size of the average palm as the model marks it (`PALM_SHAPE`, 0.932
 * times `HAND_SIZE`), so that the fingers hang from its knuckles at their
 * length (see `handInCamera`, step 3).
 */
const MARKED_SIZE = [1, 2, 3, 4].reduce((sum, k) => sum + Math.hypot(...sub(PALM_SHAPE[k], PALM_SHAPE[0])), 0) / 4;

/**
 * Where each point's finger joins the palm, to hang it from: the thumb at
 * the wrist, each other finger at its knuckle (the palm's own points at
 * themselves).
 */
const JOINED_AT: readonly number[] = [0, 0, 0, 0, 0, 5, 5, 5, 5, 9, 9, 9, 9, 13, 13, 13, 13, 17, 17, 17, 17];

/**
 * How strongly the palm is kept to the model's own turn of it, against the
 * picture: per sine squared of the angle away from it, with the picture's
 * distances measured in average palms (`HAND_SIZE`) where the hand is (see
 * `placeOnSight`). Where the palm is seen tilted the picture outweighs it
 * many times over; where the palm faces the camera, a palm a little longer
 * or shorter than the average one looks like a palm tilted by a good many
 * degrees, and the model is the better guide. Chosen on 56 poses of drawn
 * hands, 2026-12-15, between 0.003 and 0.024, which did about as well; with
 * none, one pose came out 35 degrees off.
 */
const PALM_HELD = 0.012;

/** A point as the model gives it. */
export interface HandModelPoint {
  x: number;
  y: number;
  z: number;
}

/** The camera's lens, in the pixels of the picture the model looked at. */
export interface Lens {
  width: number;
  height: number;
  fx: number;
  fy: number;
  cx: number;
  cy: number;
}

/** A hand in front of the camera, in the camera's own axes (x right, y down, z ahead; metres). */
export interface HandInCamera {
  /** The 21 points, x, y and z of each in turn. */
  points: Float64Array;
  /** How far ahead the palm's middle is (along the camera's line of sight), in metres; the hand's middle, where it was only moved. */
  depth: number;
  /** How far the placed palm (or the whole hand, where its palm could not be placed) falls from where its points were seen: the root mean square, in pixels. */
  misfit: number;
  /** How the hand was placed: by its palm (`palm`), by the model's whole hand turned to fit (`hand`), or only moved (`moved`). */
  by: 'palm' | 'hand' | 'moved';
  /** The palm's turn as it was fitted, from the hand's own axes (as `handAxes` gives them) to the camera's; null where the hand was not placed by its palm. */
  turn: Quat | null;
}

/**
 * The two ways a hand's picture can be read (see `handPlacements`): as the
 * model has it, and its mirror image about the line of sight to the palm.
 */
export interface HandPlacements {
  /** The palm kept to the model's own turn of it: what `handInCamera` gives. */
  model: HandInCamera;
  /** The palm kept to the mirror image of the model's turn; null where the palm could not be placed so. */
  mirror: HandInCamera | null;
  /** How long the palm is seen, from the wrist to the middle finger's knuckle, in pixels. */
  palmPixels: number;
}

/**
 * The hand's points in front of the camera, from where the model saw them
 * (`landmarks`, 0 to 1 across and down the picture) and how they lie about
 * the hand's middle (`world`, metres, made the size of the average palm as
 * the model marks it first, `PALM_SHAPE`), for a hand
 * of `side`. Null where the hand would be behind the camera or the points
 * say nothing (too few of them, or all in one place).
 *
 * In three steps:
 * 1. The model's shape, seen as from along the line of sight to the palm
 *    (the model looks at the hand alone, as if it were straight ahead), is
 *    turned and moved to fall where the points were seen: how far off the
 *    hand is, roughly.
 * 2. An average palm (`PALM_SHAPE`), turned at first as the model's own
 *    palm is seen, is turned and moved to fall where the wrist and the four
 *    knuckles were seen, kept a little to the model's turn (`PALM_HELD`).
 *    The picture says how far the palm is tilted and how far off it is; the
 *    model says which way, where a palm, nearly flat, could be read as
 *    tilted one way or the other about as well. The model's shape alone
 *    came out turned 30 degrees towards the camera from a drawn hand that
 *    lay tilted away (76 at worst), and up to 55% too far.
 * 3. Each finger is hung from where it joins the palm (the thumb from the
 *    wrist), lying against the palm as it does in the model's shape, and
 *    turned with the palm as step 2 found it. Hung as step 1 turned the
 *    whole shape, the fingers of a drawn hand lying palm up once bent back
 *    away from the camera (step 1 had found the shape's mirror image), and
 *    their points came out 32% of the distance astray, the palm's 6%.
 * Each point is then put on its own line of sight at the depth found for it.
 */
export function handInCamera(landmarks: ArrayLike<HandModelPoint>, world: ArrayLike<HandModelPoint>, lens: Lens, side: HandSide): HandInCamera | null {
  return handPlacements(landmarks, world, lens, side)?.model ?? null;
}

/**
 * The hand placed as `handInCamera` places it, and also the other way its
 * picture can be read. A palm, nearly flat, tilted one way about the line
 * of sight to it is seen much as one tilted as far the other way, nearer or
 * further off; the picture tells the two apart only where the palm is seen
 * well tilted, and otherwise the model's own turn of the palm decides. On a
 * phone's video of a left hand turning over and back (2026-12-15), the
 * model's turn went over to the other reading for a twentieth to half a
 * second at a time, five times in 13 seconds, and the hand with it: tilted
 * the other way, its wrist a quarter further off or nearer. In those frames
 * the picture said the other reading, the one kept until then, was the
 * better (its palm 5 px off where it was seen, against 12 to 16 px). Which
 * reading to take from frame to frame is the follower's business (see
 * `HandFollower` in `steady.ts`).
 */
export function handPlacements(landmarks: ArrayLike<HandModelPoint>, world: ArrayLike<HandModelPoint>, lens: Lens, side: HandSide): HandPlacements | null {
  const count = Math.min(landmarks.length, world.length, HAND_POINTS);
  if (count < 4) return null;
  const size = count === HAND_POINTS ? handSize(world) : 0;
  const grow = size > 1e-4 ? MARKED_SIZE / size : 1;
  // Each point's line of sight: x and y over z.
  const sights: Sight[] = [];
  for (let i = 0; i < count; i += 1) {
    sights.push([(landmarks[i].x * lens.width - lens.cx) / lens.fx, (landmarks[i].y * lens.height - lens.cy) / lens.fy]);
  }
  const model: Vec3[] = [];
  for (let i = 0; i < count; i += 1) model.push([world[i].x * grow, world[i].y * grow, world[i].z * grow]);
  // Moved, not turned: where to begin, and all there is with fewer points than a hand's.
  const moved = slideOntoSight(model, sights);
  if (!moved || !(moved[2] > 0.01)) return null;
  const pixels = Math.sqrt(lens.fx * lens.fy);
  const palmPixels = count > 9 ? Math.hypot(lens.fx * (sights[9][0] - sights[0][0]), lens.fy * (sights[9][1] - sights[0][1])) : 0;
  const onSight = (depths: readonly number[]): Float64Array => {
    const points = new Float64Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const z = Math.max(0.01, depths[i]);
      points[i * 3] = sights[i][0] * z;
      points[i * 3 + 1] = sights[i][1] * z;
      points[i * 3 + 2] = z;
    }
    return points;
  };
  const placed = count === HAND_POINTS ? placeHand(model, sights, moved, side) : null;
  if (placed) {
    const asPlaced = (p: Placed): HandInCamera => ({
      points: onSight(p.depths),
      depth: p.depth,
      misfit: p.misfit * pixels,
      by: p.by,
      turn: p.turn ? quaternionOfTurn(p.turn) : null,
    });
    return { model: asPlaced(placed.model), mirror: placed.mirror ? asPlaced(placed.mirror) : null, palmPixels };
  }
  // Where the moved hand falls, against where it was seen.
  let misfit = 0;
  for (let i = 0; i < count; i += 1) {
    const [x, y, z] = model[i];
    const Z = Math.max(0.01, z + moved[2]);
    misfit += Math.hypot(lens.fx * ((x + moved[0]) / Z - sights[i][0]), lens.fy * ((y + moved[1]) / Z - sights[i][1])) ** 2;
  }
  const depths = model.map((p) => p[2] + moved[2]);
  return { model: { points: onSight(depths), depth: moved[2], misfit: Math.sqrt(misfit / count), by: 'moved', turn: null }, mirror: null, palmPixels };
}

/** A hand placed by `placeHand`: each point's depth, the palm's middle's, how far it falls from where it was seen (as x and y over z), how, and the palm's turn. */
interface Placed {
  depths: number[];
  depth: number;
  misfit: number;
  by: 'palm' | 'hand';
  turn: Turn | null;
}

/** Reflects depth along the camera's line of sight, and the palm out of its own plane. */
const DEPTH_FLIPPED: Turn = [1, 0, 0, 0, 1, 0, 0, 0, -1];

/**
 * Steps 1 to 3 of `handInCamera`, for the palm kept to the model's turn of
 * it and to that turn's mirror image about the line of sight to the palm;
 * null where no step comes to anything in front of the camera.
 */
function placeHand(model: Vec3[], sights: Sight[], moved: Vec3, side: HandSide): { model: Placed; mirror: Placed | null } | null {
  // Distances in the picture are weighed as shares of the hand's size where it is.
  let inHands = moved[2] / HAND_SIZE;
  // 1. The model's shape as seen along the line of sight to the palm, turned and moved to fit.
  const towards: Vec3 = [0, 0, 0];
  for (const i of PALM) {
    towards[0] += sights[i][0];
    towards[1] += sights[i][1];
    towards[2] += 1;
  }
  const alongSight = turnFromAhead(towards);
  const seen = model.map((p) => turned(alongSight, p));
  const start = slideOntoSight(seen, sights);
  const hand = start ? placeOnSight(seen, sights, { turn: NO_TURN.slice() as Turn, at: start }, { scale: inHands }) : null;
  if (!hand) return null;
  const posed = seen.map((p) => add(turned(hand.turn, p), hand.at));
  const byHand: Placed = { depths: posed.map((p) => p[2]), depth: middle(PALM.map((i) => posed[i]))[2], misfit: hand.misfit, by: 'hand', turn: null };
  // From here, where the whole hand was fitted (the model only moved can be well off).
  inHands = byHand.depth / HAND_SIZE;
  // 2. An average palm, turned at first as the model's own palm is seen, and kept a little to that turn.
  const shape = PALM_SHAPE.map((p): Vec3 => [side === 'left' ? -p[0] : p[0], p[1], p[2]]);
  const centre = middle(shape);
  const palmShape = shape.map((p) => sub(p, centre));
  const palmSights = PALM.map((i) => sights[i]);
  const asModelled = bestTurn(palmShape, PALM.map((i) => seen[i]));
  const palmFrom = (reference: Turn): Placed | null => {
    const at = slideOntoSight(palmShape.map((p) => turned(reference, p)), palmSights);
    const palm = at ? placeOnSight(palmShape, palmSights, { turn: reference, at }, { scale: inHands, heldTo: reference, hold: PALM_HELD }) : null;
    // A palm placed far from where the whole hand is is not believed.
    if (!palm || !(palm.at[2] > 0.4 * byHand.depth && palm.at[2] < 2.5 * byHand.depth)) return null;
    const fitted = palmShape.map((p) => add(turned(palm.turn, p), palm.at));
    // 3. Each finger from where it joins the palm, lying against the palm as the model has it, carried with the palm as fitted.
    const carried = after(palm.turn, undone(asModelled));
    const joints: Vec3[] = new Array(HAND_POINTS);
    PALM.forEach((i, k) => (joints[i] = fitted[k]));
    for (let i = 0; i < HAND_POINTS; i += 1) {
      if (joints[i]) continue;
      const base = JOINED_AT[i];
      joints[i] = add(joints[base], turned(carried, sub(seen[i], seen[base])));
    }
    return { depths: joints.map((p) => p[2]), depth: palm.at[2], misfit: palm.misfit, by: 'palm', turn: palm.turn };
  };
  // The mirror image of the model's turn about the line of sight to the palm: depth along that line reflected, and the palm out of its own plane.
  const mirrored = after(after(after(alongSight, DEPTH_FLIPPED), after(undone(alongSight), asModelled)), DEPTH_FLIPPED);
  return { model: palmFrom(asModelled) ?? byHand, mirror: palmFrom(mirrored) };
}

/** The quaternion [x, y, z, w] of a turn given row by row. */
export function quaternionOfTurn(R: readonly number[]): Quat {
  return quaternionFromAxes([R[0], R[3], R[6]], [R[1], R[4], R[7]], [R[2], R[5], R[8]]);
}

function middle(points: readonly Vec3[]): Vec3 {
  const m: Vec3 = [0, 0, 0];
  for (const p of points) {
    m[0] += p[0] / points.length;
    m[1] += p[1] / points.length;
    m[2] += p[2] / points.length;
  }
  return m;
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

/** `q` (x, y, z, w) turning `v`. */
export function turn(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  // t = 2 q.xyz x v; v' = v + w t + q.xyz x t
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

/**
 * The hand's points in the session's world, from where they lie in front of
 * the camera (its own axes, as `handInCamera` gives them) and where the
 * camera was (`frame.position`, `frame.rotation`: from a Three.js camera's
 * axes, X right, Y up, looking along -Z, to the world's).
 */
export function handInWorld(inCamera: Float64Array, frame: Pick<ARCameraFrame, 'position' | 'rotation'>, into = new Float32Array(inCamera.length)): Float32Array {
  const [px, py, pz] = frame.position;
  for (let i = 0; i < inCamera.length; i += 3) {
    // From the camera's own axes (y down, z ahead) to a Three.js camera's (y up, z back).
    const [x, y, z] = turn(frame.rotation, [inCamera[i], -inCamera[i + 1], -inCamera[i + 2]]);
    into[i] = x + px;
    into[i + 1] = y + py;
    into[i + 2] = z + pz;
  }
  return into;
}

/**
 * How far apart two of a hand's points are (`a` and `b`, by number), in
 * metres, as on an average hand: across, where the picture shows them, at
 * the distance they were placed at (`points`, in the camera's axes, each
 * on its line of sight, as `handInCamera` gives them); in depth, as the
 * model's own shape (`world`) has them, along the line of sight to the palm
 * (which the model's shape is seen along). The tips of the thumb and the
 * index finger touching read as touching, which the placed points alone
 * need not say: each finger hangs from its own place on the palm, and the
 * palm is an average one.
 */
export function pointsApart(points: ArrayLike<number>, world: ArrayLike<HandModelPoint>, a: number, b: number): number {
  const count = Math.min(Math.floor(points.length / 3), world.length);
  if (!(a < count && b < count)) return Infinity;
  const size = count === HAND_POINTS ? handSize(world) : 0;
  const grow = size > 1e-4 ? MARKED_SIZE / size : 1;
  // Into the axes the model's shape is in: along the line of sight to the palm (the camera's, with fewer points than a hand's).
  let back: Turn = NO_TURN;
  if (count === HAND_POINTS) {
    const towards: Vec3 = [0, 0, 0];
    for (const i of PALM) {
      const z = points[i * 3 + 2];
      if (!(z > 0)) return Infinity;
      towards[0] += points[i * 3] / z;
      towards[1] += points[i * 3 + 1] / z;
      towards[2] += 1;
    }
    back = undone(turnFromAhead(towards));
  }
  const pa = turned(back, [points[a * 3], points[a * 3 + 1], points[a * 3 + 2]]);
  const pb = turned(back, [points[b * 3], points[b * 3 + 1], points[b * 3 + 2]]);
  if (!(pa[2] > 0 && pb[2] > 0)) return Infinity;
  const middle = (pa[2] + pb[2]) / 2;
  const deeper = ((world[a].z - world[b].z) * grow) / 2;
  const [da, db] = [Math.max(0.01, middle + deeper), Math.max(0.01, middle - deeper)];
  return Math.hypot((pa[0] / pa[2]) * da - (pb[0] / pb[2]) * db, (pa[1] / pa[2]) * da - (pb[1] / pb[2]) * db, da - db);
}

/** Which hand: the model's word for it. */
export type HandSide = 'left' | 'right';

/**
 * The hand's own axes, as a quaternion [x, y, z, w] from them to the
 * world's: y along the hand, from the wrist to the middle finger's knuckle;
 * z out of the palm; x across, y times z (towards the thumb on a right hand,
 * the little finger on a left one). Null where the points do not say (a hand
 * seen edge on, its knuckles in one line with the wrist).
 */
export function handAxes(points: ArrayLike<number>, side: HandSide): Quat | null {
  const at = (i: number): Vec3 => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
  const wrist = at(0);
  const index = sub(at(5), wrist);
  const little = sub(at(17), wrist);
  const along = unit(sub(at(9), wrist));
  // The palm's side: on a right hand the turn from the index finger's
  // knuckle to the little finger's, about the wrist, is out of the palm.
  let out = cross(index, little);
  if (side === 'left') out = [-out[0], -out[1], -out[2]];
  if (!along) return null;
  // Out of the palm, square to the hand's length.
  const square = unit(sub(out, scale(along, dot(out, along))));
  if (!square) return null;
  const across = cross(along, square);
  return quaternionFromAxes(across, along, square);
}

/** Where the palm's middle is: the middle of the wrist and the four knuckles. */
export function palmMiddle(points: ArrayLike<number>): Vec3 {
  const middle: Vec3 = [0, 0, 0];
  for (const i of PALM) {
    middle[0] += points[i * 3] / PALM.length;
    middle[1] += points[i * 3 + 1] / PALM.length;
    middle[2] += points[i * 3 + 2] / PALM.length;
  }
  return middle;
}

/** How long the hand is from the wrist to the middle finger's knuckle (the palm's length), in the points' units. */
export function palmLength(points: ArrayLike<number>): number {
  return Math.hypot(points[27] - points[0], points[28] - points[1], points[29] - points[2]);
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function unit(a: Vec3): Vec3 | null {
  const length = Math.hypot(a[0], a[1], a[2]);
  return length > 1e-9 ? [a[0] / length, a[1] / length, a[2] / length] : null;
}

/** The quaternion [x, y, z, w] of the rotation whose columns are `x`, `y` and `z`. */
export function quaternionFromAxes(x: Vec3, y: Vec3, z: Vec3): Quat {
  const [r00, r10, r20] = x;
  const [r01, r11, r21] = y;
  const [r02, r12, r22] = z;
  const trace = r00 + r11 + r22;
  let q: Quat;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(r21 - r12) * s, (r02 - r20) * s, (r10 - r01) * s, 0.25 / s];
  } else if (r00 > r11 && r00 > r22) {
    const s = 2 * Math.sqrt(1 + r00 - r11 - r22);
    q = [0.25 * s, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s];
  } else if (r11 > r22) {
    const s = 2 * Math.sqrt(1 + r11 - r00 - r22);
    q = [(r01 + r10) / s, 0.25 * s, (r12 + r21) / s, (r02 - r20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + r22 - r00 - r11);
    q = [(r02 + r20) / s, (r12 + r21) / s, 0.25 * s, (r10 - r01) / s];
  }
  const length = Math.hypot(...q) || 1;
  return q.map((v) => v / length) as Quat;
}
