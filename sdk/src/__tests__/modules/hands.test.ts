/**
 * The hands module: where a hand's points land in front of the camera and in
 * the session's world, the hands driven by a stand-in for MediaPipe on a
 * stand-in session, the hand drawn into the depth, and the A-Frame
 * components as A-Frame would call them.
 *
 * MediaPipe itself runs in the site's tests, in headless Chromium, on a hand
 * drawn from the WebXR input profiles' generic hand.
 */

import * as THREE from 'three';
import { aframeHands, HANDS_AFRAME_COMPONENTS, registerHandsAFrame } from '../../modules/hands/aframe';
import { after, angleOf, bestTurn, placeOnSight, slideOntoSight, turnAbout, turned, turnFromAhead, undone, type Turn } from '../../modules/hands/fit';
import { FOREARM_RADII, forearmLines, type ForearmLine } from '../../modules/hands/forearm';
import {
  FINGERTIPS,
  HAND_JOINT_NAMES,
  HAND_POINTS,
  HAND_SIZE,
  handAxes,
  handInCamera,
  handInWorld,
  handPlacements,
  handSize,
  PALM_SHAPE,
  palmLength,
  palmMiddle,
  pointsApart,
  quaternionFromAxes,
  turn,
  type HandModelPoint,
  type HandPlacements,
  type HandSide,
  type Lens,
  type Quat,
  type Vec3,
} from '../../modules/hands/geometry';
import { cameraToWorld, HandFollower, inverse, multiply, turnBetween, turnOf, type CameraPose } from '../../modules/hands/steady';
import { Hands, opennessOf } from '../../modules/hands/Hands';
import type { HandLandmarker, HandLandmarkerOptions, HandModelResult } from '../../modules/hands/landmarker';
import { HandOccluder } from '../../modules/hands/occluder';
import type { Hand, HandsFrame } from '../../modules/hands/types';
import type { ModelLoading } from '../../modules/mediapipe';
import { keepSceneSession, type AFrameLike } from '../../session/aframeScene';
import { ARSessionError } from '../../session/errors';
import type { ARCameraFrame } from '../../session/types';
import { armAlong, drawArm } from './drawnArm';

// ---------------------------------------------------------------- a hand

/**
 * An open right hand, its palm to the camera and its fingers up, in the
 * camera's axes (x right, y down, z away), in metres about its middle: what
 * MediaPipe's world points are like. Its palm is the module's average palm
 * (`PALM_SHAPE`, as the model marks one), so it is placed exactly.
 */
const OPEN_RIGHT: Vec3[] = centred(
  handOn(PALM_SHAPE, [
    // The thumb's four points, from the wrist.
    [
      [0.03, -0.02, -0.005],
      [0.05, -0.04, -0.01],
      [0.065, -0.06, -0.012],
      [0.078, -0.078, -0.014],
    ],
    // Each finger's middle, end and tip, from its knuckle: index, middle, ring, little.
    [
      [0.003, -0.04, 0],
      [0.005, -0.065, 0],
      [0.006, -0.085, 0],
    ],
    [
      [0, -0.045, 0],
      [0, -0.073, 0],
      [0, -0.095, 0],
    ],
    [
      [-0.002, -0.04, 0],
      [-0.003, -0.065, 0],
      [-0.004, -0.085, 0],
    ],
    [
      [-0.005, -0.028, 0],
      [-0.008, -0.045, 0],
      [-0.01, -0.062, 0],
    ],
  ])
);

/**
 * A hand of 21 points in the camera's axes, its palm to the camera and its
 * fingers up: `palm` in the hand's own axes (x across towards the thumb, y
 * along the hand, z out of the palm), the thumb from the wrist and each
 * finger from its knuckle in the camera's.
 */
function handOn(palm: readonly Vec3[], [thumb, ...fingers]: Vec3[][]): Vec3[] {
  const [wrist, ...knuckles] = palm.map(([x, y, z]): Vec3 => [x, -y, -z]);
  const from = (base: Vec3, step: Vec3): Vec3 => [base[0] + step[0], base[1] + step[1], base[2] + step[2]];
  return [wrist, ...thumb.map((step) => from(wrist, step)), ...knuckles.flatMap((knuckle, f) => [knuckle, ...fingers[f].map((step) => from(knuckle, step))])];
}

/** The same hand with its four fingers curled into the palm: a fist. */
const FIST_RIGHT: Vec3[] = centred(
  OPEN_RIGHT.map((p, i): Vec3 => {
    const finger = [5, 9, 13, 17].find((knuckle) => i > knuckle && i <= knuckle + 3);
    if (finger === undefined) return p;
    const k = OPEN_RIGHT[finger];
    // Middle, end and tip folded towards the camera and back down.
    const fold: Vec3[] = [
      [0.002, -0.025, -0.02],
      [0.002, -0.01, -0.035],
      [0.001, 0.005, -0.025],
    ];
    const step = fold[i - finger - 1];
    return [k[0] + step[0], k[1] + step[1], k[2] + step[2]];
  })
);

function centred(points: Vec3[]): Vec3[] {
  const middle = [0, 1, 2].map((axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length);
  return points.map((p) => [p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]]);
}

/** The left hand: the right one mirrored across. */
function mirrored(points: Vec3[]): Vec3[] {
  return points.map((p) => [-p[0], p[1], p[2]]);
}

/**
 * What the model makes of a hand tilted towards or away from the camera:
 * its shape about its middle, as seen along its line of sight from `at`,
 * with its depth there only `share` of the truth. MediaPipe's own shape,
 * on drawn hands, came out turned towards the camera and flattened so.
 */
function flattened(shape: Vec3[], at: Vec3, share: number): HandModelPoint[] {
  const back = undone(turnFromAhead(at));
  return centred(shape).map((p) => {
    const [x, y, z] = turned(back, p);
    return { x, y, z: z * share };
  });
}

/** Which way the palm faces, by the hand's axes, its points in the camera's axes. */
function outOfPalm(points: ArrayLike<number>, side: HandSide): THREE.Vector3 {
  return axes(handAxes(handInWorld(points, { position: [0, 0, 0], rotation: [0, 0, 0, 1] }), side) as Quat).z;
}

function degreesBetween(a: THREE.Vector3, b: THREE.Vector3): number {
  return (a.angleTo(b) * 180) / Math.PI;
}

const LENS: Lens = { width: 640, height: 480, fx: 500, fy: 500, cx: 320, cy: 240 };

/**
 * What the model says of `shape` at `at` (camera axes): where each point is
 * seen, and the shape as seen along the line of sight to the palm, as the
 * model gives it (it looks at the hand alone, as if it were straight ahead).
 */
function seenAt(shape: Vec3[], at: Vec3, lens: Lens = LENS): { landmarks: HandModelPoint[]; world: HandModelPoint[] } {
  const towards: Vec3 = [0, 0, 0];
  for (const i of [0, 5, 9, 13, 17]) {
    towards[0] += (shape[i][0] + at[0]) / (shape[i][2] + at[2]);
    towards[1] += (shape[i][1] + at[1]) / (shape[i][2] + at[2]);
    towards[2] += 1;
  }
  const back = undone(turnFromAhead(towards));
  const world = shape.map((p) => {
    const [x, y, z] = turned(back, p);
    return { x, y, z };
  });
  const landmarks = shape.map(([x, y, z]) => {
    const X = x + at[0];
    const Y = y + at[1];
    const Z = z + at[2];
    return { x: (lens.fx * (X / Z) + lens.cx) / lens.width, y: (lens.fy * (Y / Z) + lens.cy) / lens.height, z: 0 };
  });
  return { landmarks, world };
}

function close(a: ArrayLike<number>, b: ArrayLike<number>, within: number): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i += 1) expect(Math.abs(a[i] - b[i])).toBeLessThan(within);
}

/** A quaternion's axes. */
function axes(q: Quat): { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 } {
  const quaternion = new THREE.Quaternion(...q);
  return {
    x: new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion),
    y: new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion),
    z: new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion),
  };
}

describe('a hand in front of the camera', () => {
  it('names 21 points, five of them fingertips', () => {
    expect(HAND_JOINT_NAMES).toHaveLength(HAND_POINTS);
    expect(FINGERTIPS.map((i) => HAND_JOINT_NAMES[i])).toEqual(['thumbTip', 'indexTip', 'middleTip', 'ringTip', 'littleTip']);
  });

  it('is put where its points were seen, as far off as a hand of that size would be', () => {
    const at: Vec3 = [0.06, -0.03, 0.42];
    const { landmarks, world } = seenAt(OPEN_RIGHT, at);
    const found = handInCamera(landmarks, world, LENS, 'right');
    if (!found) throw new Error('not found');
    expect(found.by).toBe('palm');
    const truth = OPEN_RIGHT.flatMap((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]]);
    expect(found.depth).toBeCloseTo(palmMiddle(truth)[2], 6);
    expect(found.misfit).toBeLessThan(1e-4);
    close(found.points, truth, 1e-7);
  });

  it('keeps each point on its own line of sight, where the shape and the picture disagree', () => {
    const at: Vec3 = [0, 0, 0.5];
    const { landmarks, world } = seenAt(OPEN_RIGHT, at);
    // The model's shape a little off: the picture is still what it is.
    const off = world.map((p, i) => ({ x: p.x + (i % 3) * 0.002, y: p.y - (i % 2) * 0.002, z: p.z + 0.001 * (i % 4) }));
    const found = handInCamera(landmarks, off, LENS, 'right');
    if (!found) throw new Error('not found');
    for (let i = 0; i < HAND_POINTS; i += 1) {
      const [x, y, z] = [found.points[i * 3], found.points[i * 3 + 1], found.points[i * 3 + 2]];
      expect((LENS.fx * x) / z + LENS.cx).toBeCloseTo(landmarks[i].x * LENS.width, 6);
      expect((LENS.fy * y) / z + LENS.cy).toBeCloseTo(landmarks[i].y * LENS.height, 6);
    }
    expect(found.depth).toBeGreaterThan(0.48);
    expect(found.depth).toBeLessThan(0.52);
  });

  it('takes every hand for an average one, whatever size the model gives it', () => {
    const at: Vec3 = [0.03, 0.02, 0.45];
    const { landmarks, world } = seenAt(OPEN_RIGHT, at);
    // An average hand as the model marks it: its palm 7% smaller than its joints.
    expect(handSize(world) / HAND_SIZE).toBeCloseTo(0.932, 3);
    // Half the size, as the model once gave the back of a drawn hand: the
    // same distance, and the same points.
    const half = world.map((p) => ({ x: p.x / 2, y: p.y / 2, z: p.z / 2 }));
    const found = handInCamera(landmarks, half, LENS, 'right');
    if (!found) throw new Error('not found');
    const truth = OPEN_RIGHT.flatMap((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]]);
    expect(found.depth).toBeCloseTo(palmMiddle(truth)[2], 6);
    close(found.points, truth, 1e-7);
  });

  it('is put at its tilt and its distance where the model sees it turned towards the camera and flattened', () => {
    const deg = Math.PI / 180;
    // Turned about the camera's axes: about y first (yaw), then x (pitch: the fingers away from the camera below 0), then z (roll).
    const posed = (shape: Vec3[], yaw: number, pitch: number, roll: number) => {
      const q = new THREE.Quaternion()
        .setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll * deg)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch * deg))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw * deg));
      return centred(shape).map((p) => new THREE.Vector3(...p).applyQuaternion(q).toArray() as Vec3);
    };
    const cases: Array<{ side: HandSide; shape: Vec3[]; at: Vec3 }> = [
      // A left hand lying on a bed, its back up, looked down on at a slant, the arm in from the lower left.
      { side: 'left', shape: posed(mirrored(OPEN_RIGHT), 180, -55, -30), at: [0.04, 0.03, 0.32] },
      { side: 'left', shape: posed(mirrored(OPEN_RIGHT), 180, -60, 0), at: [0, -0.02, 0.3] },
      // A right hand's palm turned up to hold a flame, in a corner of the picture.
      { side: 'right', shape: posed(OPEN_RIGHT, 0, -50, 20), at: [-0.06, -0.06, 0.3] },
      // A palm tipped towards the camera.
      { side: 'right', shape: posed(OPEN_RIGHT, 0, 45, 0), at: [0.02, 0, 0.35] },
    ];
    for (const { side, shape, at } of cases) {
      const { landmarks } = seenAt(shape, at);
      const world = flattened(shape, at, 0.5);
      const truth = new Float64Array(shape.flatMap((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]]));
      const found = handInCamera(landmarks, world, LENS, side);
      if (!found) throw new Error('not found');
      expect(found.by).toBe('palm');
      expect(degreesBetween(outOfPalm(found.points, side), outOfPalm(truth, side))).toBeLessThan(5);
      expect(Math.abs(found.depth / palmMiddle(truth)[2] - 1)).toBeLessThan(0.03);
      // The fingers lie against the palm as in the model's shape, turned
      // with the palm as fitted: their tips at their depths within 2%
      // (within 1% when this was written; hung as the whole shape was
      // fitted, flattened, they came out 4 to 7% off).
      for (const tip of [8, 12, 16, 20]) expect(Math.abs(found.points[tip * 3 + 2] / truth[tip * 3 + 2] - 1)).toBeLessThan(0.02);
      // The model's shape only moved, as hands were placed until 2026-12-15 (and still are with fewer points than a hand's), is turned well towards the camera.
      const moved = handInCamera(landmarks.slice(0, 20), world.slice(0, 20), LENS, side);
      if (!moved) throw new Error('not found');
      expect(moved.by).toBe('moved');
      expect(degreesBetween(outOfPalm(moved.points, side), outOfPalm(truth, side))).toBeGreaterThan(12);
    }
  });

  it('reads two fingertips the model has touching as touching, however the hand is tilted', () => {
    const deg = Math.PI / 180;
    // The thumb's tip just in front of the index finger's: a pinch, 6.3 mm between their middles.
    const touch: Vec3 = [0.002, 0, -0.006];
    const pinching = centred(
      OPEN_RIGHT.map((p, i): Vec3 => {
        const tip = OPEN_RIGHT[8];
        if (i === 4) return [tip[0] + touch[0], tip[1] + touch[1], tip[2] + touch[2]];
        if (i === 3) return [(OPEN_RIGHT[2][0] + tip[0]) / 2, (OPEN_RIGHT[2][1] + tip[1]) / 2, (OPEN_RIGHT[2][2] + tip[2]) / 2 - 0.01];
        return p;
      })
    );
    for (const pitch of [0, -50, 40]) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch * deg);
      const shape = pinching.map((p) => new THREE.Vector3(...p).applyQuaternion(q).toArray() as Vec3);
      const at: Vec3 = [0.03, -0.02, 0.32];
      const { landmarks } = seenAt(shape, at);
      const found = handInCamera(landmarks, flattened(shape, at, 0.5), LENS, 'right');
      if (!found) throw new Error('not found');
      // The placed tips themselves came out 3, 25 and 15 mm apart here
      // (2026-12-15): each finger hangs from its own place on an average
      // palm, and the thumb from the wrist.
      const apart = pointsApart(found.points, flattened(shape, at, 0.5), 4, 8);
      expect(Math.abs(apart - Math.hypot(...touch))).toBeLessThan(0.003);
    }
  });

  it('is only moved, with fewer points than a hand has', () => {
    const at: Vec3 = [0.02, 0.01, 0.4];
    const { landmarks } = seenAt(OPEN_RIGHT, at);
    // The shape as the camera sees it, so that moving it is all it takes.
    const world = OPEN_RIGHT.map(([x, y, z]) => ({ x, y, z }));
    const found = handInCamera(landmarks.slice(0, 10), world.slice(0, 10), LENS, 'right');
    if (!found) throw new Error('not found');
    expect(found.by).toBe('moved');
    expect(found.depth).toBeCloseTo(at[2], 6);
    expect(found.misfit).toBeLessThan(1e-6);
    close(found.points, OPEN_RIGHT.slice(0, 10).flatMap((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]]), 1e-9);
  });

  it('says nothing of a hand that would be behind the camera, or of too few points', () => {
    const { landmarks, world } = seenAt(OPEN_RIGHT, [0, 0, 0.4]);
    expect(handInCamera(landmarks.slice(0, 3), world.slice(0, 3), LENS, 'right')).toBeNull();
    // Every point in one place: the distance cannot be told.
    const heap = world.map(() => ({ x: 0, y: 0, z: 0 }));
    expect(handInCamera(landmarks.map(() => ({ x: 0.5, y: 0.5, z: 0 })), heap, LENS, 'right')).toBeNull();
  });

  it('is read both ways about its line of sight: as the model has it, and its mirror image', () => {
    // The fingers tipped 35 degrees away from the camera.
    const tipped = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (-35 * Math.PI) / 180);
    const shape = centred(OPEN_RIGHT).map((p) => new THREE.Vector3(...p).applyQuaternion(tipped).toArray() as Vec3);
    const at: Vec3 = [0.02, -0.01, 0.35];
    const { landmarks } = seenAt(shape, at);
    const truth = new Float64Array(shape.flatMap((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]]));
    const middle = palmMiddle(truth);
    // Towards the camera, in the axes `outOfPalm` gives (a Three.js camera's: y up, z back).
    const towards = new THREE.Vector3(-middle[0], middle[1], middle[2]).normalize();
    const facing = (points: ArrayLike<number>) => degreesBetween(outOfPalm(points, 'right'), towards);
    const read = (world: HandModelPoint[]) => handPlacements(landmarks, world, LENS, 'right') as HandPlacements;
    const both = read(flattened(shape, at, 0.5));
    if (!both.mirror) throw new Error('no mirror image');
    // The model's way is the hand's (31 degrees from facing the camera). Its mirror image is turned the
    // other way about the line of sight, as far as the picture lets it: held to the mirror of the
    // model's turn, the palm is pulled back by the picture, seen this near (40 degrees from the hand,
    // 13 from facing the camera the other way, when this was written; 29 and 2 with the palm of the
    // joints, before the palm as the model marks it).
    expect(degreesBetween(outOfPalm(both.model.points, 'right'), outOfPalm(truth, 'right'))).toBeLessThan(5);
    expect(degreesBetween(outOfPalm(both.mirror.points, 'right'), outOfPalm(truth, 'right'))).toBeGreaterThan(20);
    expect(facing(both.mirror.points)).toBeLessThan(facing(truth) - 15);
    // Both palms lie where the palm was seen, within a few pixels of a palm 150 pixels long: the picture hardly tells them apart (0.5 and 3.5).
    expect(both.model.misfit).toBeLessThan(2);
    expect(both.mirror.misfit).toBeLessThan(5);
    // The turn each palm was fitted with is the hand's, by its axes.
    for (const placed of [both.model, both.mirror]) {
      expect(placed.by).toBe('palm');
      expect(turnBetween(placed.turn as Quat, handAxes(placed.points, 'right') as Quat)).toBeLessThan((8 * Math.PI) / 180);
    }
    const seenPalm = Math.hypot((landmarks[9].x - landmarks[0].x) * LENS.width, (landmarks[9].y - landmarks[0].y) * LENS.height);
    expect(both.palmPixels).toBeCloseTo(seenPalm, 9);
    // The model gone over to the mirror image (its shape reflected in depth about the line of sight): the two
    // readings change places. Held to turns that are mirror images of each other only roughly, the two readings
    // of the side the hand is not on come out apart (13 degrees, 5 with the palm of the joints); the reading of
    // the side it is on stays with the hand (5 degrees).
    const flipped = read(flattened(shape, at, -0.5));
    if (!flipped.mirror) throw new Error('no mirror image');
    expect(degreesBetween(outOfPalm(flipped.model.points, 'right'), outOfPalm(both.mirror.points, 'right'))).toBeLessThan(16);
    expect(degreesBetween(outOfPalm(flipped.mirror.points, 'right'), outOfPalm(truth, 'right'))).toBeLessThan(8);
  });

  it('is carried into the world by where the camera was, and seen there where it was seen', () => {
    const at: Vec3 = [0.02, 0.01, 0.38];
    const { landmarks, world } = seenAt(OPEN_RIGHT, at);
    const found = handInCamera(landmarks, world, LENS, 'right');
    if (!found) throw new Error('not found');
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(1, 2, 3);
    camera.quaternion.setFromEuler(new THREE.Euler(0.3, -0.5, 0.1));
    camera.updateMatrixWorld();
    const frame = { position: camera.position.toArray() as Vec3, rotation: camera.quaternion.toArray() as Quat };
    const joints = handInWorld(found.points, frame);
    for (let i = 0; i < HAND_POINTS; i += 1) {
      // Back into the camera's own axes (y down, z ahead), through the lens (to a thousandth of a pixel: the joints are 32-bit).
      const p = new THREE.Vector3().fromArray(joints, i * 3).applyMatrix4(camera.matrixWorldInverse);
      expect((LENS.fx * p.x) / -p.z + LENS.cx).toBeCloseTo(landmarks[i].x * LENS.width, 3);
      expect((LENS.fy * -p.y) / -p.z + LENS.cy).toBeCloseTo(landmarks[i].y * LENS.height, 3);
    }
    // turn() turns as Three.js does.
    const v: Vec3 = [0.3, -0.2, 0.9];
    close(turn(frame.rotation, v), new THREE.Vector3(...v).applyQuaternion(camera.quaternion).toArray(), 1e-12);
  });

  it('has its own axes: along the hand, out of the palm, and across', () => {
    const { landmarks, world } = seenAt(OPEN_RIGHT, [0, 0, 0.4]);
    const found = handInCamera(landmarks, world, LENS, 'right');
    if (!found) throw new Error('not found');
    // In the world of a camera at the origin, unturned: its palm to the camera, fingers up.
    const joints = handInWorld(found.points, { position: [0, 0, 0], rotation: [0, 0, 0, 1] });
    const right = axes(handAxes(joints, 'right') as Quat);
    expect(right.y.y).toBeGreaterThan(0.99);
    expect(right.z.z).toBeGreaterThan(0.95);
    // Across towards the thumb, on the right of the picture.
    expect(right.x.x).toBeGreaterThan(0.95);
    const left = seenAt(mirrored(OPEN_RIGHT), [0, 0, 0.4]);
    const leftFound = handInCamera(left.landmarks, left.world, LENS, 'left');
    if (!leftFound) throw new Error('not found');
    const leftAxes = axes(handAxes(handInWorld(leftFound.points, { position: [0, 0, 0], rotation: [0, 0, 0, 1] }), 'left') as Quat);
    expect(leftAxes.y.y).toBeGreaterThan(0.99);
    expect(leftAxes.z.z).toBeGreaterThan(0.95);
    // Across towards the little finger, on the right of the picture again.
    expect(leftAxes.x.x).toBeGreaterThan(0.95);
    // Points in a line say nothing of which way the palm faces.
    expect(handAxes(new Float32Array(63), 'right')).toBeNull();
    // The average palm is the hand's own axes, and an average hand's palm as the model marks it: 7% smaller than its joints.
    const palm = new Float64Array(63);
    [0, 5, 9, 13, 17].forEach((point, k) => palm.set(PALM_SHAPE[k], point * 3));
    const own = axes(handAxes(palm, 'right') as Quat);
    expect(own.x.x).toBeCloseTo(1, 6);
    expect(own.y.y).toBeCloseTo(1, 6);
    expect(handSize(Array.from({ length: 21 }, (_, i) => ({ x: palm[i * 3], y: palm[i * 3 + 1], z: palm[i * 3 + 2] }))) / HAND_SIZE).toBeCloseTo(0.932, 3);
  });

  it('finds the middle and length of the palm, and how open the hand is', () => {
    const joints = OPEN_RIGHT.flat();
    const middle = palmMiddle(joints);
    for (let axis = 0; axis < 3; axis += 1) expect(middle[axis]).toBeCloseTo([0, 5, 9, 13, 17].reduce((sum, i) => sum + OPEN_RIGHT[i][axis], 0) / 5, 12);
    expect(palmLength(joints)).toBeCloseTo(Math.hypot(OPEN_RIGHT[9][0] - OPEN_RIGHT[0][0], OPEN_RIGHT[9][1] - OPEN_RIGHT[0][1]), 12);
    const points = (shape: Vec3[]) => shape.map(([x, y, z]) => ({ x, y, z }));
    expect(opennessOf(points(OPEN_RIGHT))).toBeGreaterThan(0.95);
    expect(opennessOf(points(FIST_RIGHT))).toBeLessThan(0.05);
  });

  it('makes a quaternion of three axes as Three.js does', () => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(2.5, -1.2, 0.4));
    const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
    const x = new THREE.Vector3();
    const y = new THREE.Vector3();
    const z = new THREE.Vector3();
    m.extractBasis(x, y, z);
    const made = quaternionFromAxes(x.toArray() as Vec3, y.toArray() as Vec3, z.toArray() as Vec3);
    const same = Math.abs(new THREE.Quaternion(...made).dot(q));
    expect(same).toBeCloseTo(1, 9);
  });
});

describe('fitting a shape to where it was seen', () => {
  const deg = Math.PI / 180;
  const shape: Vec3[] = [
    [0, 0, 0],
    [0.02, 0.1, 0.01],
    [0, 0.1, 0],
    [-0.02, 0.09, 0.002],
    [-0.04, 0.08, 0.007],
    [0.03, 0.04, 0.025],
  ];
  const sightsOf = (R: Turn, at: Vec3): Array<[number, number]> =>
    shape.map((p) => {
      const [x, y, z] = turned(R, p);
      return [(x + at[0]) / (z + at[2]), (y + at[1]) / (z + at[2])];
    });

  it('turns the line of sight straight ahead onto any other, and back', () => {
    for (const d of [
      [0, 0, 1],
      [0.3, -0.2, 1],
      [-1, 0.5, 0.2],
      [0, 0, -1],
    ] as Vec3[]) {
      const ahead = turned(turnFromAhead(d), [0, 0, 1]);
      const length = Math.hypot(...d);
      close(ahead, d.map((v) => v / length), 1e-12);
      close(after(turnFromAhead(d), undone(turnFromAhead(d))), [1, 0, 0, 0, 1, 0, 0, 0, 1], 1e-12);
    }
  });

  it('finds the turn that lays one set of points on another, however far it turns', () => {
    for (const w of [
      [0.1, -0.2, 0.3],
      [2.5, 0.3, -0.4],
      [0, Math.PI - 1e-6, 0],
    ] as Vec3[]) {
      const R = turnAbout(w);
      const moved = shape.map((p) => turned(R, p).map((v, i) => v + [1, 2, 3][i]) as Vec3);
      expect(angleOf(after(bestTurn(shape, moved), undone(R)))).toBeLessThan(1e-7);
    }
  });

  it('moves an unturned shape onto its lines of sight', () => {
    const at: Vec3 = [0.05, -0.04, 0.5];
    close(slideOntoSight(shape, sightsOf(turnAbout([0, 0, 0]), at)) as Vec3, at, 1e-12);
  });

  it('turns and moves a shape onto its lines of sight from a start well off', () => {
    const R = turnAbout([-50 * deg, 20 * deg, 10 * deg]);
    const at: Vec3 = [-0.04, 0.03, 0.35];
    const start = { turn: turnAbout([-20 * deg, 0, 0]), at: [0, 0, 0.4] as Vec3 };
    const fitted = placeOnSight(shape, sightsOf(R, at), start, { scale: at[2] / HAND_SIZE });
    if (!fitted) throw new Error('not fitted');
    expect(angleOf(after(fitted.turn, undone(R)))).toBeLessThan(1e-6);
    close(fitted.at, at, 1e-8);
    expect(fitted.misfit).toBeLessThan(1e-9);
    // Held to another turn, it gives way towards it, and the more the harder it is held.
    const heldTo = turnAbout([-40 * deg, 20 * deg, 10 * deg]);
    const gently = placeOnSight(shape, sightsOf(R, at), start, { scale: at[2] / HAND_SIZE, heldTo, hold: 0.01 });
    const firmly = placeOnSight(shape, sightsOf(R, at), start, { scale: at[2] / HAND_SIZE, heldTo, hold: 100 });
    if (!gently || !firmly) throw new Error('not fitted');
    const off = (fit: { turn: Turn }) => angleOf(after(fit.turn, undone(heldTo))) / deg;
    expect(off(gently)).toBeGreaterThan(8);
    expect(off(firmly)).toBeLessThan(1);
    // Nothing in front of the camera to start from: nothing.
    expect(placeOnSight(shape, sightsOf(R, at), { turn: start.turn, at: [0, 0, -1] })).toBeNull();
  });
});

describe('a followed hand, kept steady', () => {
  const deg = Math.PI / 180;
  const focal = Math.sqrt(LENS.fx * LENS.fy);
  /** The open right hand with its fingers tipped 35 degrees away from the camera, about its middle. */
  const TIPPED: Vec3[] = (() => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -35 * deg);
    return centred(OPEN_RIGHT).map((p) => new THREE.Vector3(...p).applyQuaternion(q).toArray() as Vec3);
  })();
  /** In the world (a Three.js camera's axes at the origin, unturned), 35 cm ahead and a little aside. */
  const IN_WORLD: Vec3[] = TIPPED.map((p) => [p[0] + 0.02, -(p[1] - 0.01), -(p[2] + 0.35)]);

  /** The hand's points in the camera's own axes (x right, y down, z ahead), for a camera at `camera`. */
  function inCamera(camera: CameraPose): Vec3[] {
    const back = inverse(cameraToWorld(camera.rotation as Quat));
    return IN_WORLD.map((p) => turn(back, [p[0] - camera.position[0], p[1] - camera.position[1], p[2] - camera.position[2]]));
  }

  /** What would be made of the model's word on those points (`flip`: its shape gone over to the mirror image, as on a phone's video for a moment now and then). */
  function placedFrom(points: Vec3[], flip = false): { placements: HandPlacements; wristSeen: [number, number] } {
    const middle = palmMiddle(new Float64Array(points.flat()));
    const shape = points.map((p): Vec3 => [p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]]);
    const { landmarks } = seenAt(shape, middle);
    const placements = handPlacements(landmarks, flattened(shape, middle, flip ? -0.5 : 0.5), LENS, 'right');
    if (!placements) throw new Error('not placed');
    return { placements, wristSeen: [landmarks[0].x * LENS.width, landmarks[0].y * LENS.height] };
  }

  /** Where a point in the camera's own axes is seen, in pixels. */
  const seenWhere = (p: ArrayLike<number>): [number, number] => [(LENS.fx * p[0]) / p[2] + LENS.cx, (LENS.fy * p[1]) / p[2] + LENS.cy];
  const truthTurn = handAxes(new Float32Array(IN_WORLD.flat()), 'right') as Quat;

  it('keeps to its reading while the model goes over to the mirror image for a moment', () => {
    const follower = new HandFollower();
    const camera: CameraPose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
    const points = inCamera(camera);
    let before = { turn: [0, 0, 0, 1] as Quat, depth: 0 };
    for (let i = 0; i < 40; i += 1) {
      const flip = i >= 20 && i < 25;
      const { placements } = placedFrom(points, flip);
      const steady = follower.follow(placements, 'right', camera, focal, i * 33);
      if (!steady) throw new Error('not followed');
      if (i < 10) continue;
      // The model's own reading, while it has gone over: turned far from the hand.
      if (flip) expect(turnBetween(multiply(cameraToWorld(camera.rotation as Quat), placements.model.turn as Quat), truthTurn) / deg).toBeGreaterThan(20);
      expect(steady.reading).toBe(flip ? 'mirror' : 'model');
      // Its turn and its distance as before the model went over (each reading is fitted to the model's shape of the moment, a few degrees apart).
      if (i === 10) before = { turn: steady.rotation, depth: steady.points[2] };
      expect(turnBetween(steady.rotation, truthTurn) / deg).toBeLessThan(8);
      expect(turnBetween(steady.rotation, before.turn) / deg).toBeLessThan(4);
      expect(Math.abs(steady.points[2] / before.depth - 1)).toBeLessThan(0.015);
    }
  });

  it('keeps a still hand on its picture, at the same share of its distance, while the phone comes nearer', () => {
    const follower = new HandFollower();
    const shares: number[] = [];
    const placedShares: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const t = i / 30;
      // Fifteen centimetres nearer in a second: the wrist from 29 cm to 14.
      const camera: CameraPose = { position: [0, 0, -0.15 * t], rotation: [0, 0, 0, 1] };
      const { placements, wristSeen } = placedFrom(inCamera(camera));
      const steady = follower.follow(placements, 'right', camera, focal, t * 1000);
      if (!steady) throw new Error('not followed');
      const shown = seenWhere(steady.points);
      expect(Math.hypot(shown[0] - wristSeen[0], shown[1] - wristSeen[1])).toBeLessThan(1.5);
      if (i < 10) continue;
      const away = (p: ArrayLike<number>) => Math.hypot(p[0] - camera.position[0], p[1] - camera.position[1], p[2] - camera.position[2]);
      shares.push(away(steady.wrist) / away(IN_WORLD[0]));
      placedShares.push(Math.hypot(placements.model.points[0], placements.model.points[1], placements.model.points[2]) / away(IN_WORLD[0]));
    }
    // Put as far off as the placing puts it (an average palm: 4.3 to 4.7% further than this one), the same share of the distance
    // all the way (4.6 to 5.0%): what is worn there keeps its size against the wrist in the picture.
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThan(0.01);
    for (let k = 0; k < shares.length; k += 1) expect(Math.abs(shares[k] - placedShares[k])).toBeLessThan(0.005);
  });

  it('is not moved by the phone turning', () => {
    const follower = new HandFollower();
    const wrists: Vec3[] = [];
    for (let i = 0; i < 30; i += 1) {
      const t = i / 30;
      // Turned from ten degrees to one side to ten to the other, in a second.
      const camera: CameraPose = { position: [0, 0, 0], rotation: turnOf([0, (-10 + 20 * t) * deg, 0]) };
      const { placements, wristSeen } = placedFrom(inCamera(camera));
      const steady = follower.follow(placements, 'right', camera, focal, t * 1000);
      if (!steady) throw new Error('not followed');
      wrists.push(steady.wrist);
      expect(turnBetween(steady.rotation, truthTurn) / deg).toBeLessThan(6);
      const shown = seenWhere(steady.points);
      expect(Math.hypot(shown[0] - wristSeen[0], shown[1] - wristSeen[1])).toBeLessThan(1.5);
    }
    for (let k = 0; k < 3; k += 1) {
      const along = wrists.map((w) => w[k]);
      expect(Math.max(...along) - Math.min(...along)).toBeLessThan(0.003);
    }
  });
});

// ---------------------------------------------------------------- the hands

/** A stand-in for MediaPipe's hand landmarker, which finds `result()` in every frame. */
function standIn(result: () => HandModelResult, failOn: 'gpu' | 'cpu' | null = null) {
  const made: HandLandmarkerOptions[] = [];
  const looks: Array<{ delegate: string; time: number; source: unknown }> = [];
  const closed: string[] = [];
  const factory = jest.fn(async (options: HandLandmarkerOptions): Promise<HandLandmarker> => {
    made.push(options);
    return {
      delegate: options.delegate,
      detect: (source, time) => {
        looks.push({ delegate: options.delegate, time, source });
        if (failOn === options.delegate) throw new Error('The context was lost');
        return result();
      },
      close: () => closed.push(options.delegate),
    };
  });
  return { factory, made, looks, closed };
}

/** What the model says of hands `shapes` at `places`, the first the likeliest of its side. */
function result(hands: Array<{ shape: Vec3[]; at: Vec3; side: 'Left' | 'Right'; score?: number }>): HandModelResult {
  const seen = hands.map((hand) => seenAt(hand.shape, hand.at));
  return {
    landmarks: seen.map((hand) => hand.landmarks),
    worldLandmarks: seen.map((hand) => hand.world),
    handedness: hands.map((hand) => [{ categoryName: hand.side, score: hand.score ?? 0.97 }]),
  };
}

const FILES = { bundle: 'mp/vision_bundle.js', loader: 'mp/vision_wasm_internal.js', wasm: 'mp/vision_wasm_internal.wasm' };

/** A session that hands over a camera frame when told to draw one: the camera's video (not yet playing), or a picture it is shown. */
function sessionStandIn() {
  const callbacks = new Set<(frame: unknown) => void>();
  const resets = new Set<() => void>();
  let frame: ARCameraFrame | null = null;
  const video = document.createElement('video');
  let picture: ImageData | null = null;
  return {
    onFrame: jest.fn((callback: (frame: unknown) => void) => {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    }),
    onReset: (callback: () => void) => {
      resets.add(callback);
      return () => resets.delete(callback);
    },
    /** The world begun afresh, as the AR session's is when tracking starts again. */
    reset() {
      for (const callback of [...resets]) callback();
    },
    /** Whether the world has been levelled (undefined: a session that does not say). */
    levelled: undefined as boolean | undefined,
    cameraFrame: () => frame,
    /** What the camera's frames show from now on, as the browser's AR hands its picture over (null: the video). */
    show(image: ImageData | null) {
      picture = image;
    },
    /** A frame drawn, with a new camera frame taken at `time` from `at` (or none). */
    draw(time: number | null, at: { position?: Vec3; rotation?: Quat } = {}) {
      frame =
        time === null
          ? null
          : { image: picture ?? video, ...LENS, position: at.position ?? [0, 0, 0], rotation: at.rotation ?? [0, 0, 0, 1], time };
      for (const callback of [...callbacks]) callback({ time });
      frame = null;
    },
    get listening() {
      return callbacks.size;
    },
  };
}

async function handsWith(mediapipe: ReturnType<typeof standIn>, extra: Record<string, unknown> = {}) {
  const session = sessionStandIn();
  const hands = await Hands.create({ session, mediapipe: FILES, model: 'models/hand.task', landmarker: mediapipe.factory, delegate: 'cpu', smoothing: 0, every: 0, ...extra });
  await hands.prepare();
  return { session, hands };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([7, 8, 9]).buffer }));
});

afterEach(() => {
  delete (globalThis as unknown as { OffscreenCanvas?: unknown }).OffscreenCanvas;
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

describe('Hands', () => {
  it('finds the hands in each new camera frame and puts them in the session\'s world', async () => {
    const at: Vec3 = [0.05, -0.02, 0.45];
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at, side: 'Right', score: 0.93 }]));
    const { session, hands } = await handsWith(mediapipe);
    expect(hands.ready).toBe(true);
    expect(mediapipe.made[0]).toMatchObject({ delegate: 'cpu', hands: 2, files: FILES });
    expect(Array.from(mediapipe.made[0].model)).toEqual([7, 8, 9]);

    const frames: HandsFrame[] = [];
    hands.onFrame((frame) => frames.push(frame));
    const camera = { position: [1, 2, 3] as Vec3, rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.4, 0)).toArray() as Quat };
    session.draw(100, camera);
    expect(frames).toHaveLength(1);
    expect(frames[0].looked).toBe(true);
    const hand = hands.hand() as Hand;
    expect(hand).toBe(frames[0].hands[0]);
    expect(hand.side).toBe('right');
    expect(hand.sideScore).toBe(0.93);
    expect(hand.distance).toBeCloseTo(palmMiddle(OPEN_RIGHT.flatMap((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]]))[2], 6);
    expect(hand.openness).toBeGreaterThan(0.95);
    // Each point where the camera saw it, the camera having stood at (1, 2, 3), turned.
    const expected = OPEN_RIGHT.flatMap(([x, y, z]) => {
      const p = new THREE.Vector3(x + at[0], -(y + at[1]), -(z + at[2])).applyQuaternion(new THREE.Quaternion(...camera.rotation));
      return [p.x + 1, p.y + 2, p.z + 3];
    });
    close(hand.joints, expected, 1e-6);
    close(hand.wrist.position, expected.slice(0, 3), 1e-6);
    close(hand.palm.position, palmMiddle(expected), 1e-6);
    expect(hand.pinch).toBeCloseTo(Math.hypot(...[0, 1, 2].map((axis) => OPEN_RIGHT[4][axis] - OPEN_RIGHT[8][axis])), 6);
    expect(hands.hand('right')).toBe(hand);
    expect(hands.hand('left')).toBeNull();
    expect(hands.details).toMatchObject({ delegate: 'cpu', found: 1 });

    // A frame drawn without a new camera frame: the hands of the last look, not looked for again.
    session.draw(null);
    expect(frames[1]).toMatchObject({ looked: false });
    expect(frames[1].hands[0]).toBe(hand);
    expect(mediapipe.looks).toHaveLength(1);
    expect(mediapipe.looks[0].source).toBeInstanceOf(HTMLVideoElement);
  });

  it('follows each hand from look to look under one number, the one followed longest first', async () => {
    let now = result([{ shape: OPEN_RIGHT, at: [0.1, 0, 0.4], side: 'Right' }]);
    const mediapipe = standIn(() => now);
    const { session, hands } = await handsWith(mediapipe);
    session.draw(100);
    const first = hands.hand() as Hand;
    // The model gives them the other way round, and the right hand has moved a little.
    now = result([
      { shape: mirrored(OPEN_RIGHT), at: [-0.12, 0, 0.4], side: 'Left' },
      { shape: OPEN_RIGHT, at: [0.11, 0.01, 0.4], side: 'Right' },
    ]);
    session.draw(133);
    expect(hands.hands.map((hand) => [hand.id, hand.side])).toEqual([
      [first.id, 'right'],
      [first.id + 1, 'left'],
    ]);
    expect(hands.hand('left')?.id).toBe(first.id + 1);
    // Lost, then found again: a new number.
    now = result([]);
    session.draw(166);
    expect(hands.hands).toEqual([]);
    now = result([{ shape: OPEN_RIGHT, at: [0.11, 0.01, 0.4], side: 'Right' }]);
    session.draw(200);
    expect(hands.hand()?.id).toBe(first.id + 2);
    // Where the model names two new hands of one side, the likelier is that side's.
    now = result([]);
    session.draw(233);
    now = result([
      { shape: OPEN_RIGHT, at: [0.11, 0.01, 0.4], side: 'Right', score: 0.6 },
      { shape: OPEN_RIGHT, at: [-0.11, 0.01, 0.4], side: 'Right', score: 0.9 },
    ]);
    session.draw(4000);
    expect(hands.hands.map((hand) => hand.sideScore)).toEqual([0.6, 0.9]);
    expect(hands.hand('right')?.sideScore).toBe(0.9);
  });

  it('keeps a hand\'s side while the model changes its mind for a moment, and takes the other once the model is sure', async () => {
    const left = mirrored(OPEN_RIGHT);
    const at: Vec3 = [0.05, 0, 0.4];
    let now = result([{ shape: left, at, side: 'Left', score: 0.9 }]);
    const mediapipe = standIn(() => now);
    const { session, hands } = await handsWith(mediapipe);
    let time = 100;
    for (; time < 400; time += 33) session.draw(time);
    const first = hands.hand() as Hand;
    expect(first.side).toBe('left');
    const facing = outOfPalm(first.joints, 'left');
    // Half a second of the model calling it a right hand, unsure: what it did on a phone's video while a left hand turned over.
    now = result([{ shape: left, at, side: 'Right', score: 0.65 }]);
    for (const end = time + 500; time < end; time += 33) {
      session.draw(time);
      expect(hands.hand()).toMatchObject({ id: first.id, side: 'left' });
      // Placed as the hand it is, so it faces the same way (placed as a right hand, it would face the other).
      expect(degreesBetween(outOfPalm((hands.hand() as Hand).joints, 'left'), facing)).toBeLessThan(1);
    }
    const unsure = (hands.hand() as Hand).sideScore;
    expect(unsure).toBeLessThan(0.9);
    expect(unsure).toBeGreaterThan(0.5);
    expect(hands.hand('left')?.id).toBe(first.id);
    // The model sure of it for a second: the other hand, under the same number.
    now = result([{ shape: left, at, side: 'Right', score: 0.97 }]);
    for (const end = time + 1000; time < end; time += 33) session.draw(time);
    expect(hands.hand()).toMatchObject({ id: first.id, side: 'right' });
    expect(hands.hand('left')).toBeNull();
  });

  it('gives a hand found again where one was lost a moment ago that hand\'s side, with a new number', async () => {
    const left = mirrored(OPEN_RIGHT);
    let now = result([{ shape: left, at: [0.05, 0, 0.4], side: 'Left', score: 0.95 }]);
    const mediapipe = standIn(() => now);
    const { session, hands } = await handsWith(mediapipe);
    session.draw(100);
    session.draw(133);
    const first = hands.hand() as Hand;
    // Lost for a third of a second, then found again nearby, the model unsure and saying the other hand.
    now = result([]);
    session.draw(166);
    session.draw(466);
    expect(hands.hands).toEqual([]);
    now = result([{ shape: left, at: [0.06, 0.01, 0.4], side: 'Right', score: 0.7 }]);
    session.draw(500);
    expect(hands.hand()).toMatchObject({ id: first.id + 1, side: 'left' });
    // A hand found where none was lost: the model's word.
    now = result([
      { shape: left, at: [0.06, 0.01, 0.4], side: 'Left', score: 0.95 },
      { shape: OPEN_RIGHT, at: [-0.15, 0, 0.4], side: 'Right', score: 0.7 },
    ]);
    session.draw(533);
    expect(hands.hands.map((hand) => [hand.id, hand.side, hand.sideScore])).toEqual([
      [first.id + 1, 'left', expect.any(Number)],
      [first.id + 2, 'right', 0.7],
    ]);
    // Found again where it was lost, but long after: the model's word.
    now = result([]);
    session.draw(566);
    now = result([{ shape: left, at: [0.06, 0.01, 0.4], side: 'Right', score: 0.7 }]);
    session.draw(4000);
    expect(hands.hand()).toMatchObject({ id: first.id + 3, side: 'right', sideScore: 0.7 });
  });

  it('measures each hand\'s forearm in the picture, and gives it the width of the arm seen', async () => {
    const at: Vec3 = [0.02, -0.06, 0.42];
    const there = result([{ shape: OPEN_RIGHT, at, side: 'Right' }]);
    let now = there;
    const mediapipe = standIn(() => now);
    const { session, hands } = await handsWith(mediapipe);
    // The camera's video not yet playing: nothing to read, an average arm.
    session.draw(100);
    const unseen = (hands.hand() as Hand).forearm;
    expect(unseen).toMatchObject({ radii: [...FOREARM_RADII], measured: false, seen: false });
    // Taken to run straight on from the hand: from the wrist, turned as the hand is.
    expect(unseen.position).toEqual((hands.hand() as Hand).wrist.position);
    expect(unseen.rotation).toEqual((hands.hand() as Hand).wrist.rotation);
    // A picture of the hand with an arm 1.15 times as wide as an average arm would be seen where the hand is placed.
    const seen = seenAt(OPEN_RIGHT, at);
    const placed = handInCamera(seen.landmarks, seen.world, LENS, 'right');
    if (!placed) throw new Error('not placed');
    const lines = forearmLines(placed.points, LENS, 'right') as ForearmLine[];
    const wrist = seen.landmarks[0];
    const knuckle = seen.landmarks[9];
    const hand = { centre: [((wrist.x + knuckle.x) / 2) * 640, ((wrist.y + knuckle.y) / 2) * 480] as [number, number], radius: 0.6 * Math.hypot((knuckle.x - wrist.x) * 640, (knuckle.y - wrist.y) * 480) };
    const drawn = drawArm(640, 480, armAlong(lines, 1.15, { hand }));
    session.show(new ImageData(new Uint8ClampedArray(drawn.data), 640, 480));
    // Two seconds: measured as often as measuring here allows (less often on a busy machine), and set.
    for (let time = 200; time <= 2200; time += 100) session.draw(time);
    const forearm = (hands.hand() as Hand).forearm;
    expect(forearm.measured).toBe(true);
    expect(forearm.radii[0] / FOREARM_RADII[0]).toBeGreaterThan(1.1);
    expect(forearm.radii[0] / FOREARM_RADII[0]).toBeLessThan(1.2);
    expect(forearm.radii[1] / forearm.radii[0]).toBeCloseTo(FOREARM_RADII[1] / FOREARM_RADII[0], 9);
    // Seen running straight on from the hand, as drawn.
    expect(forearm.seen).toBe(true);
    expect(degreesBetween(axes(forearm.rotation).y, axes((hands.hand() as Hand).wrist.rotation).y)).toBeLessThan(2);
    const width = { radii: forearm.radii, measured: true };
    // Set once: an arm of another width in the picture changes nothing.
    session.show(new ImageData(new Uint8ClampedArray(drawArm(640, 480, armAlong(lines, 0.95, { hand })).data), 640, 480));
    for (let time = 2300; time <= 3500; time += 100) session.draw(time);
    expect((hands.hand() as Hand).forearm).toMatchObject(width);
    // The arm out of sight (a sleeve, say): the width set stays, and two seconds on it is taken to run straight on again.
    session.show(null);
    for (let time = 3600; time <= 5000; time += 100) session.draw(time);
    expect((hands.hand() as Hand).forearm).toMatchObject(width);
    for (let time = 5100; time <= 7000; time += 100) session.draw(time);
    expect((hands.hand() as Hand).forearm).toMatchObject({ ...width, seen: false });
    expect((hands.hand() as Hand).forearm.rotation).toEqual((hands.hand() as Hand).wrist.rotation);
    // The hand lost for a second and found again where it was: the same hand, with its width.
    now = result([]);
    for (let time = 7100; time <= 8000; time += 100) session.draw(time);
    expect(hands.hands).toEqual([]);
    now = there;
    session.draw(8100);
    expect((hands.hand() as Hand).forearm).toMatchObject(width);
    // Gone for longer than three seconds: a new hand, an average arm until its own is measured.
    now = result([]);
    for (let time = 8200; time <= 11800; time += 100) session.draw(time);
    now = there;
    session.draw(11900);
    expect((hands.hand() as Hand).forearm).toMatchObject({ radii: [...FOREARM_RADII], measured: false, seen: false });
    // With \`forearm: false\`, nothing is measured.
    const { session: other, hands: unmeasured } = await handsWith(standIn(() => result([{ shape: OPEN_RIGHT, at, side: 'Right' }])), { forearm: false });
    other.show(new ImageData(new Uint8ClampedArray(drawn.data), 640, 480));
    for (let time = 200; time <= 1200; time += 100) other.draw(time);
    expect((unmeasured.hand() as Hand).forearm).toMatchObject({ radii: [...FOREARM_RADII], measured: false, seen: false });
  });

  it('follows the forearm where the wrist is bent, and puts what is attached to it there', async () => {
    const at: Vec3 = [0.02, -0.06, 0.42];
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at, side: 'Right' }]));
    const { session, hands } = await handsWith(mediapipe);
    const band = new THREE.Group();
    hands.attach(band, { hand: 'right', at: 'forearm' });
    session.draw(100);
    const seen = seenAt(OPEN_RIGHT, at);
    const placed = handInCamera(seen.landmarks, seen.world, LENS, 'right');
    if (!placed) throw new Error('not placed');
    const lines = forearmLines(placed.points, LENS, 'right') as ForearmLine[];
    const wrist = seen.landmarks[0];
    const knuckle = seen.landmarks[9];
    const hand = { centre: [((wrist.x + knuckle.x) / 2) * 640, ((wrist.y + knuckle.y) / 2) * 480] as [number, number], radius: 0.6 * Math.hypot((knuckle.x - wrist.x) * 640, (knuckle.y - wrist.y) * 480) };
    // The arm drawn turned 30 degrees in the picture from the hand's length, its middle a third of its width to one side of the wrist.
    const straightOn = lines[0].along;
    const turnBy = (30 * Math.PI) / 180;
    const along: [number, number] = [straightOn[0] * Math.cos(turnBy) - straightOn[1] * Math.sin(turnBy), straightOn[0] * Math.sin(turnBy) + straightOn[1] * Math.cos(turnBy)];
    const across: [number, number] = [along[1], -along[0]];
    const wristSeen: [number, number] = [wrist.x * 640, wrist.y * 480];
    const half = lines[0].half;
    const centre: [number, number] = [wristSeen[0] + across[0] * 0.35 * half, wristSeen[1] + across[1] * 0.35 * half];
    const drawn = drawArm(640, 480, { centre, along, half: 1.1 * half, from: 0, hand });
    session.show(new ImageData(new Uint8ClampedArray(drawn.data), 640, 480));
    for (let time = 200; time <= 2200; time += 100) session.draw(time);
    const found = hands.hand() as Hand;
    expect(found.forearm.seen).toBe(true);
    // In the picture (the camera at the origin, looking down -z), the arm's line runs along the drawn arm's middle.
    const project = (p: ArrayLike<number>): [number, number] => [LENS.cx + (LENS.fx * p[0]) / -p[2], LENS.cy - (LENS.fy * p[1]) / -p[2]];
    const from = project(found.forearm.position);
    const runs = axes(found.forearm.rotation).y.negate();
    const to = project([found.forearm.position[0] + runs.x * 0.03, found.forearm.position[1] + runs.y * 0.03, found.forearm.position[2] + runs.z * 0.03]);
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    expect((Math.acos(Math.min(1, ((to[0] - from[0]) * along[0] + (to[1] - from[1]) * along[1]) / length)) * 180) / Math.PI).toBeLessThan(3);
    expect(Math.abs((from[0] - centre[0]) * along[1] - (from[1] - centre[1]) * along[0]) / half).toBeLessThan(0.12);
    // Bent from the hand by about as much as it is turned in the picture (the hand faces the camera).
    expect(Math.abs(degreesBetween(axes(found.forearm.rotation).y, axes(found.wrist.rotation).y) - 30)).toBeLessThan(5);
    // What is attached to the forearm sits there, turned as it runs.
    expect(band.visible).toBe(true);
    close(band.position.toArray(), found.forearm.position, 1e-6);
    close(band.quaternion.toArray(), found.forearm.rotation, 1e-6);
    expect(() => hands.attach(new THREE.Group(), { at: 'elbow' as never })).toThrow(/forearm/);
  });

  it('keeps a thing asked to stay where its hand was lost while the arm is still seen there, and lets it go once it is not', async () => {
    const at: Vec3 = [0.02, -0.06, 0.42];
    const there = result([{ shape: OPEN_RIGHT, at, side: 'Right' }]);
    let now = there;
    const mediapipe = standIn(() => now);
    const { session, hands } = await handsWith(mediapipe);
    let clock = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    const draw = (time: number, place: { position?: Vec3; rotation?: Quat } = {}) => {
      clock = time;
      session.draw(time, place);
    };
    const watch = new THREE.Group();
    const ring = new THREE.Group();
    hands.attach(watch, { hand: 'right', at: 'forearm', whenLost: 'stay' });
    hands.attach(ring, { hand: 'right', at: 'wrist' });
    expect(() => hands.attach(new THREE.Group(), { whenLost: 'fade' as never })).toThrow(/'stay'/);
    // The picture: the hand, and its arm running straight on from it.
    const seen = seenAt(OPEN_RIGHT, at);
    const placed = handInCamera(seen.landmarks, seen.world, LENS, 'right');
    if (!placed) throw new Error('not placed');
    const lines = forearmLines(placed.points, LENS, 'right') as ForearmLine[];
    const wrist = seen.landmarks[0];
    const knuckle = seen.landmarks[9];
    const hand = { centre: [((wrist.x + knuckle.x) / 2) * 640, ((wrist.y + knuckle.y) / 2) * 480] as [number, number], radius: 0.6 * Math.hypot((knuckle.x - wrist.x) * 640, (knuckle.y - wrist.y) * 480) };
    const withArm = new ImageData(new Uint8ClampedArray(drawArm(640, 480, armAlong(lines, 1, { hand })).data), 640, 480);
    const bare = new ImageData(640, 480);
    for (let i = 0; i < bare.data.length; i += 4) bare.data.set([92, 104, 120, 255], i);
    session.show(withArm);
    for (let time = 100; time <= 1000; time += 100) draw(time);
    expect(watch.visible).toBe(true);
    const wasAt = watch.position.toArray();
    const wasTurned = watch.quaternion.toArray();

    // The model loses the hand (its fingers out of view, say) while its arm is still there: the
    // watch stays where it was, for as long as that lasts; the ring, not asked to stay, goes.
    now = result([]);
    for (let time = 1100; time <= 4000; time += 100) draw(time);
    expect(hands.hands).toEqual([]);
    expect(hands.hand('right')).toBeNull();
    expect(hands.keptHand('right')).not.toBeNull();
    expect(hands.keptHand('left')).toBeNull();
    expect(hands.keptHand()).toBe(hands.keptHand('right'));
    expect(watch.visible).toBe(true);
    expect(ring.visible).toBe(false);
    close(watch.position.toArray(), wasAt, 1e-12);
    close(watch.quaternion.toArray(), wasTurned, 1e-12);

    // The arm gone from there: let go at the second look that finds it gone (a look every quarter
    // second at most while it is seen, a tenth of a second after one that does not see it).
    session.show(bare);
    draw(4100);
    expect(watch.visible).toBe(true);
    draw(4200);
    expect(watch.visible).toBe(false);
    expect(hands.keptHand('right')).toBeNull();

    // Found again: on the hand once more (a new hand after so long, its arm taken straight on until it is seen); lost again, kept again.
    session.show(withArm);
    now = there;
    draw(4500);
    expect(watch.visible).toBe(true);
    close(watch.position.toArray(), wasAt, 0.003);
    for (let time = 4600; time <= 5200; time += 100) draw(time);
    now = result([]);
    for (let time = 5300; time <= 6000; time += 100) draw(time);
    expect(watch.visible).toBe(true);
    // The camera moved 6 cm to one side: the arm is not where the kept hand would be seen now.
    for (let time = 6100; time <= 6700; time += 100) draw(time, { position: [0.06, 0, 0] });
    expect(watch.visible).toBe(false);

    // Kept again, then the world begun afresh: let go at once.
    now = there;
    for (let time = 6800; time <= 7400; time += 100) draw(time);
    now = result([]);
    draw(7500);
    expect(hands.keptHand('right')).not.toBeNull();
    session.reset();
    draw(7600);
    expect(watch.visible).toBe(false);
    expect(hands.keptHand('right')).toBeNull();

    // Kept again, then the world levelled (the engine, once it knows which way is up): let go.
    session.levelled = false;
    now = there;
    for (let time = 7700; time <= 8300; time += 100) draw(time);
    now = result([]);
    draw(8400);
    expect(hands.keptHand('right')).not.toBeNull();
    session.levelled = true;
    draw(8500);
    expect(hands.keptHand('right')).toBeNull();

    // Kept again, then no camera frame for over half a second (a page held up): still kept, and
    // its arm compared again once frames come back; none for two seconds: nothing to look for the
    // arm in, so let go.
    now = there;
    for (let time = 8600; time <= 9200; time += 100) draw(time);
    now = result([]);
    draw(9300);
    expect(hands.keptHand('right')).not.toBeNull();
    clock = 9900;
    session.draw(null);
    expect(hands.keptHand('right')).not.toBeNull();
    expect(watch.visible).toBe(true);
    close(watch.position.toArray(), wasAt, 0.003);
    for (let time = 10_000; time <= 10_400; time += 100) draw(time);
    expect(hands.keptHand('right')).not.toBeNull();
    expect(watch.visible).toBe(true);
    clock = 12_500;
    session.draw(null);
    expect(hands.keptHand('right')).toBeNull();
    expect(watch.visible).toBe(false);

    // Followed, then no camera frame for over half a second: the hand is let go (nothing to follow
    // it in) but kept, as when the model loses it, and the watch stays; the frames back, the hand
    // found again.
    now = there;
    for (let time = 12_600; time <= 13_200; time += 100) draw(time);
    expect(hands.hand('right')).not.toBeNull();
    const followedAt = watch.position.toArray();
    clock = 13_800;
    session.draw(null);
    expect(hands.hand('right')).toBeNull();
    expect(hands.keptHand('right')).not.toBeNull();
    expect(watch.visible).toBe(true);
    close(watch.position.toArray(), followedAt, 1e-12);
    draw(13_900);
    expect(hands.hand('right')).not.toBeNull();
    expect(hands.keptHand('right')).toBeNull();
    expect(watch.visible).toBe(true);
  });

  it('keeps no hand that nothing asks to keep', async () => {
    let now = result([{ shape: OPEN_RIGHT, at: [0.02, -0.06, 0.42], side: 'Right' }]);
    const mediapipe = standIn(() => now);
    const { session, hands } = await handsWith(mediapipe);
    let clock = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    const ring = new THREE.Group();
    hands.attach(ring, { hand: 'right', at: 'wrist' });
    const skin = new ImageData(640, 480);
    for (let i = 0; i < skin.data.length; i += 4) skin.data.set([214, 160, 138, 255], i);
    session.show(skin);
    for (let time = 100; time <= 1000; time += 100) {
      clock = time;
      session.draw(time);
    }
    now = result([]);
    clock = 1100;
    session.draw(1100);
    // Nothing attached asked to stay, and no one asked for kept hands while it was followed.
    expect(hands.keptHand('right')).toBeNull();
    expect(ring.visible).toBe(false);
  });

  it('times its looks as MediaPipe needs them: later each time', async () => {
    const mediapipe = standIn(() => result([]));
    const { session } = await handsWith(mediapipe);
    session.draw(100);
    session.draw(100);
    session.draw(90);
    session.draw(150);
    expect(mediapipe.looks.map((look) => look.time)).toEqual([100, 101, 102, 150]);
  });

  it('keeps a thing on a hand, turned as the hand is, and hides it without one', async () => {
    let now = result([{ shape: OPEN_RIGHT, at: [0, 0, 0.4], side: 'Right' }]);
    const mediapipe = standIn(() => now);
    const { session, hands } = await handsWith(mediapipe);
    const watch = new THREE.Group();
    const flame = new THREE.Group();
    const tip = new THREE.Group();
    const leftWatch = new THREE.Group();
    hands.attach(watch, { hand: 'right', at: 'wrist' });
    hands.attach(flame);
    hands.attach(tip, { at: 'indexTip' });
    hands.attach(leftWatch, { hand: 'left', at: 0 });
    expect(watch.visible).toBe(false);
    session.draw(100);
    const hand = hands.hand() as Hand;
    expect(watch.visible).toBe(true);
    close(watch.position.toArray(), hand.wrist.position, 1e-7);
    close(watch.quaternion.toArray(), hand.palm.rotation, 1e-7);
    close(flame.position.toArray(), hand.palm.position, 1e-7);
    close(tip.position.toArray(), Array.from(hand.joints.subarray(24, 27)), 1e-7);
    expect(leftWatch.visible).toBe(false);
    expect(hands.attaches(watch)).toBe(true);

    now = result([]);
    session.draw(133);
    expect([watch.visible, flame.visible, tip.visible]).toEqual([false, false, false]);
    hands.detach(watch);
    expect(hands.attaches(watch)).toBe(false);

    expect(() => hands.attach(watch, { at: 21 })).toThrow(ARSessionError);
    expect(() => hands.attach(watch, { at: 'pinkyTip' as never })).toThrow(/has no point 'pinkyTip'/);
    expect(() => hands.attach(watch, { hand: 'middle' as never })).toThrow(ARSessionError);
  });

  it('lets the hands go when no camera frame has come for half a second', async () => {
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at: [0, 0, 0.4], side: 'Right' }]));
    const { session, hands } = await handsWith(mediapipe);
    let clock = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    session.draw(100);
    expect(hands.hands).toHaveLength(1);
    clock = 1400;
    session.draw(null);
    expect(hands.hands).toHaveLength(1);
    clock = 1600;
    session.draw(null);
    expect(hands.hands).toHaveLength(0);
  });

  it('smooths a still hand\'s jitter, and follows it when it moves', async () => {
    let at: Vec3 = [0, 0, 0.4];
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at, side: 'Right' }]));
    const { session, hands } = await handsWith(mediapipe, { smoothing: 0.5 });
    const wristX = () => (hands.hand() as Hand).joints[0];
    const jitter: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      at = [0.002 * (i % 2 ? 1 : -1), 0, 0.4];
      session.draw(100 + i * 33);
      if (i > 10) jitter.push(wristX());
    }
    const spread = Math.max(...jitter) - Math.min(...jitter);
    // Of the 4 mm the points jump from frame to frame, little is left.
    expect(spread).toBeLessThan(0.0015);
    // A hand that moves 10 cm is followed within a few frames.
    at = [0.1, 0, 0.4];
    for (let i = 30; i < 36; i += 1) session.draw(100 + i * 33);
    const target = (hands.hand() as Hand).joints[0];
    const raw = OPEN_RIGHT[0][0] + 0.1;
    expect(Math.abs(target - raw)).toBeLessThan(0.005);
  });

  it('says how far loading has come, and hands MediaPipe the bytes it fetched', async () => {
    const mediapipe = standIn(() => result([]));
    const session = sessionStandIn();
    const hands = await Hands.create({ session, mediapipe: { ...FILES, wasmSize: 3 }, model: 'models/hand.task', modelSize: 3, landmarker: mediapipe.factory, delegate: 'cpu', hands: 1 });
    const told: ModelLoading[] = [];
    hands.onLoading((loading) => told.push(loading));
    await hands.prepare();
    expect(told[0].stage).toBe('fetching');
    expect(told.map((loading) => loading.stage).filter((stage, i, all) => stage !== all[i - 1])).toEqual(['fetching', 'starting', 'ready']);
    expect(hands.loading).toEqual({ stage: 'ready', received: 6, total: 6, share: 1 });
    expect(mediapipe.made[0].hands).toBe(1);
    expect(Array.from(mediapipe.made[0].wasm ?? [])).toEqual([7, 8, 9]);
    const fetch = (globalThis as unknown as { fetch: jest.Mock }).fetch;
    expect(fetch.mock.calls.map(([address]) => address)).toEqual(['models/hand.task', 'mp/vision_wasm_internal.wasm']);
  });

  it('says which file could not be fetched, and looks for no hands', async () => {
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async (address: string) =>
      address.endsWith('.task') ? { ok: false, status: 404 } : { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer }
    );
    const mediapipe = standIn(() => result([]));
    const session = sessionStandIn();
    const hands = await Hands.create({ session, mediapipe: FILES, model: 'models/hand.task', landmarker: mediapipe.factory });
    const errors: unknown[] = [];
    hands.onError((err) => errors.push(err));
    await expect(hands.prepare()).rejects.toThrow('The hand model could not be fetched (404 for models/hand.task).');
    await settle();
    expect(hands.loading.stage).toBe('failed');
    expect(hands.error).toBeInstanceOf(ARSessionError);
    expect(errors).toHaveLength(1);
    session.draw(100);
    expect(mediapipe.factory).not.toHaveBeenCalled();
  });

  it('moves to the processor when the graphics chip fails, where it chose the chip', async () => {
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = class {
      getContext() {
        return { getExtension: () => null };
      }
    };
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at: [0, 0, 0.4], side: 'Right' }]), 'gpu');
    const { session, hands } = await handsWith(mediapipe, { delegate: 'auto' });
    expect(hands.details.delegate).toBe('gpu');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    session.draw(100);
    await settle();
    expect(warn).toHaveBeenCalled();
    expect(hands.details.delegate).toBe('cpu');
    expect(mediapipe.closed).toEqual(['gpu']);
    session.draw(133);
    expect(mediapipe.looks.map((look) => look.delegate)).toEqual(['gpu', 'cpu']);
    expect(hands.hands).toHaveLength(1);
  });

  it('leaves the page a third of its time, however long a look takes', async () => {
    let clock = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    const found = result([{ shape: OPEN_RIGHT, at: [0, 0, 0.4], side: 'Right' }]);
    // A look takes 100 ms, as on a slow phone; the first, which sets the model up, a second.
    let first = true;
    const mediapipe = standIn(() => {
      clock += first ? 1000 : 100;
      first = false;
      return found;
    });
    const { session, hands } = await handsWith(mediapipe, { every: undefined });
    const began = clock;
    for (let i = 0; clock < began + 4000; i += 1) {
      clock += 33;
      session.draw(clock);
    }
    // The first says nothing of the next; from the third look on, one in 150 ms or a little more.
    const times = mediapipe.looks.map((look) => look.time);
    expect(times.length).toBeGreaterThan(15);
    expect(times.length).toBeLessThan(23);
    expect(hands.details.modelMs).toBeCloseTo(100, 6);
    // In between, the hand found is still there.
    expect(hands.hands).toHaveLength(1);
  });

  it('gives up, and says why, when the model fails where it was asked to run', async () => {
    const mediapipe = standIn(() => result([]), 'cpu');
    const { session, hands } = await handsWith(mediapipe);
    const errors: unknown[] = [];
    hands.onError((err) => errors.push(err));
    session.draw(100);
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe('The hand model stopped working. Reload the page to try again.');
    expect(hands.error).toBe(errors[0]);
    expect(hands.loading.stage).toBe('failed');
    session.draw(133);
    expect(mediapipe.looks).toHaveLength(1);
  });

  it('lets go of the hands it followed when the model fails for good', async () => {
    let broken = false;
    const mediapipe = standIn(() => {
      if (broken) throw new Error('The context was lost');
      return result([{ shape: OPEN_RIGHT, at: [0, 0, 0.4], side: 'Right' }]);
    });
    const { session, hands } = await handsWith(mediapipe);
    hands.onError(() => undefined);
    const watch = new THREE.Group();
    hands.attach(watch, { whenLost: 'stay' });
    session.draw(100);
    expect(watch.visible).toBe(true);
    broken = true;
    session.draw(133);
    expect(hands.hands).toEqual([]);
    expect(hands.keptHand()).toBeNull();
    expect(watch.visible).toBe(false);
  });

  it('stops listening to the session, and lets the model go, when closed', async () => {
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at: [0, 0, 0.4], side: 'Right' }]));
    const { session, hands } = await handsWith(mediapipe);
    const watch = new THREE.Group();
    hands.attach(watch);
    session.draw(100);
    expect(watch.visible).toBe(true);
    expect(session.listening).toBe(1);
    hands.close();
    expect(session.listening).toBe(0);
    expect(mediapipe.closed).toEqual(['cpu']);
    expect(watch.visible).toBe(false);
    expect(hands.hands).toEqual([]);
    expect(hands.attaches(watch)).toBe(false);
  });

  it('looks in whichever of several sessions runs, and follows no hand from one camera to the other', async () => {
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at: [0, 0, 0.4], side: 'Right' }]));
    const back = sessionStandIn();
    const front = sessionStandIn();
    const hands = await Hands.create({ session: [back, front], mediapipe: FILES, model: 'm.task', landmarker: mediapipe.factory, delegate: 'cpu', smoothing: 0 });
    await hands.prepare();
    expect(back.listening).toBe(1);
    expect(front.listening).toBe(1);
    back.draw(100, { position: [0, 0, 5] });
    const first = hands.hand() as Hand;
    expect(first.wrist.position[2]).toBeLessThan(5);
    back.draw(133, { position: [0, 0, 5] });
    expect((hands.hand() as Hand).id).toBe(first.id);
    // The other camera: its own world, and a new hand.
    front.draw(500);
    const second = hands.hand() as Hand;
    expect(second.id).not.toBe(first.id);
    expect(second.wrist.position[2]).toBeLessThan(0);
    expect(mediapipe.looks.map((look) => look.time)).toEqual([100, 133, 500]);
    hands.close();
    expect(back.listening + front.listening).toBe(0);
  });

  it('needs a session with a camera, and where MediaPipe and the model are', async () => {
    const mediapipe = standIn(() => result([]));
    await expect(Hands.create({ session: {} as never, mediapipe: FILES, model: 'm.task', landmarker: mediapipe.factory })).rejects.toThrow(ARSessionError);
    await expect(Hands.create({ session: [], mediapipe: FILES, model: 'm.task', landmarker: mediapipe.factory })).rejects.toThrow(ARSessionError);
    await expect(Hands.create({ session: sessionStandIn(), mediapipe: FILES, model: '', landmarker: mediapipe.factory })).rejects.toThrow(/hand model/);
  });
});

// ---------------------------------------------------------------- the hand in the depth

describe('HandOccluder', () => {
  async function handAt(at: Vec3): Promise<Hand> {
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at, side: 'Right' }]));
    const { session, hands } = await handsWith(mediapipe);
    session.draw(100);
    return hands.hand() as Hand;
  }

  it('hides what is behind the hand, drawing nothing, before everything else', async () => {
    const occluder = new HandOccluder(THREE);
    expect(occluder.object.visible).toBe(false);
    const hand = await handAt([0, 0, 0.4]);
    occluder.update(hand);
    expect(occluder.object.visible).toBe(true);
    const parts = occluder.object.children as THREE.Mesh[];
    expect(parts).toHaveLength(4);
    for (const part of parts) {
      expect((part.material as THREE.Material).colorWrite).toBe(false);
      expect(part.renderOrder).toBe(-1);
    }
    occluder.update(null);
    expect(occluder.object.visible).toBe(false);
    occluder.dispose();
    expect(new HandOccluder(THREE, { forearm: 0 }).object.children).toHaveLength(3);
  });

  it('lays a bone between each pair of points, and the palm and forearm about the hand', async () => {
    const hand = await handAt([0.03, 0.02, 0.4]);
    const occluder = new HandOccluder(THREE);
    occluder.update(hand);
    const [bones, ends, palm, forearm] = occluder.object.children as [THREE.InstancedMesh, THREE.InstancedMesh, THREE.Mesh, THREE.Mesh];
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const turned = new THREE.Quaternion();
    const size = new THREE.Vector3();
    // The index finger's middle bone, from point 6 to point 7.
    bones.getMatrixAt(5, matrix);
    matrix.decompose(position, turned, size);
    const from = new THREE.Vector3().fromArray(hand.joints, 18);
    const to = new THREE.Vector3().fromArray(hand.joints, 21);
    close(position.toArray(), from.clone().add(to).multiplyScalar(0.5).toArray(), 1e-6);
    expect(size.y).toBeCloseTo(from.distanceTo(to), 6);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(turned).dot(to.clone().sub(from).normalize())).toBeCloseTo(1, 6);
    // A ball at every point.
    ends.getMatrixAt(8, matrix);
    matrix.decompose(position, turned, size);
    close(position.toArray(), Array.from(hand.joints.subarray(24, 27)), 1e-6);
    // The palm's slab lies about the palm, as thick as an average palm.
    const slab = (palm.geometry.getAttribute('position') as THREE.BufferAttribute).array;
    const top = new THREE.Vector3(slab[0], slab[1], slab[2]);
    const bottom = new THREE.Vector3(slab[21], slab[22], slab[23]);
    close(top.clone().add(bottom).multiplyScalar(0.5).toArray(), hand.palm.position, 1e-6);
    expect(top.distanceTo(bottom)).toBeCloseTo(0.026, 6);
    // The forearm goes back from the wrist, away from the fingers, as wide as the hand's forearm.
    const towardsFingers = new THREE.Vector3().fromArray(hand.joints, 27).sub(new THREE.Vector3().fromArray(hand.wrist.position));
    expect(forearm.position.clone().sub(new THREE.Vector3().fromArray(hand.wrist.position)).dot(towardsFingers)).toBeLessThan(0);
    expect([forearm.scale.x, forearm.scale.z]).toEqual(hand.forearm.radii);
    occluder.update({ ...hand, forearm: { ...hand.forearm, radii: [0.04, 0.03], measured: true } });
    expect([forearm.scale.x, forearm.scale.z]).toEqual([0.04, 0.03]);
    // A bent wrist: the forearm goes back from where the arm passes the wrist, along the arm.
    const bend = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.5);
    const armTurn = new THREE.Quaternion().fromArray(hand.wrist.rotation).multiply(bend);
    const armAt = new THREE.Vector3().fromArray(hand.wrist.position).add(new THREE.Vector3(0.01, 0, 0));
    occluder.update({ ...hand, forearm: { ...hand.forearm, position: armAt.toArray() as Vec3, rotation: armTurn.toArray() as Quat, seen: true } });
    close(forearm.quaternion.toArray(), armTurn.toArray(), 1e-9);
    close(forearm.position.toArray(), armAt.clone().add(new THREE.Vector3(0, -0.125, 0).applyQuaternion(armTurn)).toArray(), 1e-9);
    const grown = new HandOccluder(THREE, { grow: 0.005 });
    grown.update({ ...hand, forearm: { ...hand.forearm, radii: [0.04, 0.03], measured: true } });
    const grownArm = grown.object.children[3] as THREE.Mesh;
    expect(grownArm.scale.x).toBeCloseTo(0.045, 9);
    expect(grownArm.scale.z).toBeCloseTo(0.035, 9);
  });
});

// ---------------------------------------------------------------- A-Frame

type Definition = Record<string, any>;

function aframeStandIn(): AFrameLike & { components: Record<string, Definition>; registerComponent: jest.Mock } {
  const components: Record<string, Definition> = {};
  return {
    components,
    registerComponent: jest.fn((name: string, definition: Definition) => {
      components[name] = definition;
    }),
    THREE: THREE as unknown as AFrameLike['THREE'],
  };
}

function entity(tag = 'a-entity', object: THREE.Object3D = new THREE.Group()): any {
  const el = document.createElement(tag) as any;
  el.object3D = object;
  el.hasLoaded = true;
  el.emit = jest.fn((name: string, detail: unknown) => el.dispatchEvent(new CustomEvent(name, { detail })));
  el.setObject3D = jest.fn((type: string, child: THREE.Object3D) => object.add(child));
  el.removeObject3D = jest.fn();
  return el;
}

function component(aframe: ReturnType<typeof aframeStandIn>, name: string, el: any, data: Record<string, unknown> = {}): any {
  const definition = aframe.components[name];
  const defaults: Record<string, unknown> = {};
  for (const [key, property] of Object.entries((definition.schema ?? {}) as Record<string, { default: unknown }>)) defaults[key] = property.default;
  const made = Object.assign(Object.create(definition), { el, data: { ...defaults, ...data } });
  made.init?.();
  made.update?.();
  return made;
}

describe('the hands components for A-Frame', () => {
  it('registers three components, once', () => {
    const aframe = aframeStandIn();
    registerHandsAFrame(aframe, { mediapipe: FILES, model: 'm.task' });
    registerHandsAFrame(aframe, { mediapipe: FILES, model: 'm.task' });
    expect(Object.keys(aframe.components)).toEqual([...HANDS_AFRAME_COMPONENTS]);
    expect(aframe.registerComponent).toHaveBeenCalledTimes(3);
    expect(aframe.components['quar-hands'].sceneOnly).toBe(true);
  });

  it('looks for hands in the camera of the scene\'s session, once it is made, and keeps things on them', async () => {
    const aframe = aframeStandIn();
    const mediapipe = standIn(() => result([{ shape: OPEN_RIGHT, at: [0, 0, 0.4], side: 'Right' }]));
    registerHandsAFrame(aframe, { mediapipe: FILES, model: 'm.task', landmarker: mediapipe.factory, delegate: 'cpu', smoothing: 0 });
    const scene = new THREE.Scene();
    const sceneEl = entity('a-scene', scene);
    sceneEl.sceneEl = sceneEl;
    sceneEl.setAttribute('quar-face', '');
    const handsComponent = component(aframe, 'quar-hands', sceneEl, { hands: 1 });
    // The session comes later: quar-face says so.
    const session = sessionStandIn();
    keepSceneSession(sceneEl, session);
    sceneEl.emit('quar-ready', { session }, false);
    const hands = await aframeHands(sceneEl);
    expect(hands).toBeInstanceOf(Hands);
    expect(handsComponent.hands).toBe(hands);
    expect(mediapipe.made).toHaveLength(0);
    await hands.prepare();
    expect(mediapipe.made[0].hands).toBe(1);

    const handEl = entity();
    handEl.sceneEl = sceneEl;
    scene.add(handEl.object3D);
    const onHand = component(aframe, 'quar-hand', handEl, { hand: 'right', at: 'indexTip' });
    const occluderEl = entity();
    occluderEl.sceneEl = sceneEl;
    scene.add(occluderEl.object3D);
    const occluder = component(aframe, 'quar-hand-occluder', occluderEl);
    onHand.tick();
    occluder.tick();
    session.draw(100);
    const hand = hands.hand() as Hand;
    expect(handEl.object3D.visible).toBe(true);
    close(handEl.object3D.position.toArray(), Array.from(hand.joints.subarray(24, 27)), 1e-7);
    expect((occluder.occluder as HandOccluder).object.visible).toBe(true);

    // A name it does not know is warned about, and the palm taken.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    onHand.data.at = 'pinkyTip';
    onHand.tick();
    expect(warn).toHaveBeenCalled();
    session.draw(133);
    close(handEl.object3D.position.toArray(), hand.palm.position, 1e-6);
    onHand.remove();
    expect(hands.attaches(handEl.object3D)).toBe(false);
    occluder.remove();

    handsComponent.remove();
    expect(session.listening).toBe(0);
  });

  it('keeps what is on a lost hand where it was, and its hider, with whenLost: stay', async () => {
    const aframe = aframeStandIn();
    const at: Vec3 = [0.02, -0.06, 0.42];
    const there = result([{ shape: OPEN_RIGHT, at, side: 'Right' }]);
    let now = there;
    const mediapipe = standIn(() => now);
    registerHandsAFrame(aframe, { mediapipe: FILES, model: 'm.task', landmarker: mediapipe.factory, delegate: 'cpu', smoothing: 0 });
    const scene = new THREE.Scene();
    const sceneEl = entity('a-scene', scene);
    sceneEl.sceneEl = sceneEl;
    sceneEl.setAttribute('quar-face', '');
    const session = sessionStandIn();
    keepSceneSession(sceneEl, session);
    component(aframe, 'quar-hands', sceneEl, {});
    const hands = await aframeHands(sceneEl);
    await hands.prepare();
    let clock = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    const draw = (time: number) => {
      clock = time;
      session.draw(time);
    };
    // The hand and its arm in the picture.
    const seen = seenAt(OPEN_RIGHT, at);
    const placed = handInCamera(seen.landmarks, seen.world, LENS, 'right');
    if (!placed) throw new Error('not placed');
    const lines = forearmLines(placed.points, LENS, 'right') as ForearmLine[];
    const wrist = seen.landmarks[0];
    const knuckle = seen.landmarks[9];
    const hand = { centre: [((wrist.x + knuckle.x) / 2) * 640, ((wrist.y + knuckle.y) / 2) * 480] as [number, number], radius: 0.6 * Math.hypot((knuckle.x - wrist.x) * 640, (knuckle.y - wrist.y) * 480) };
    session.show(new ImageData(new Uint8ClampedArray(drawArm(640, 480, armAlong(lines, 1, { hand })).data), 640, 480));

    const watchEl = entity();
    watchEl.sceneEl = sceneEl;
    scene.add(watchEl.object3D);
    const watch = component(aframe, 'quar-hand', watchEl, { hand: 'right', at: 'forearm', whenLost: 'stay' });
    const hiderEl = entity();
    hiderEl.sceneEl = sceneEl;
    scene.add(hiderEl.object3D);
    const hider = component(aframe, 'quar-hand-occluder', hiderEl, { hand: 'right', whenLost: 'stay' });
    const tipEl = entity();
    tipEl.sceneEl = sceneEl;
    scene.add(tipEl.object3D);
    const tip = component(aframe, 'quar-hand', tipEl, { hand: 'right', at: 'indexTip', whenLost: 'linger' });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    watch.tick();
    hider.tick();
    tip.tick();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/quar-hand: whenLost is 'hide' or 'stay'/));
    for (let time = 100; time <= 1000; time += 100) draw(time);
    expect([watchEl.object3D.visible, (hider.occluder as HandOccluder).object.visible, tipEl.object3D.visible]).toEqual([true, true, true]);

    // Lost, its arm still in view: the watch and the hider stay, the tip (taken as 'hide') goes.
    now = result([]);
    for (let time = 1100; time <= 2000; time += 100) draw(time);
    expect([watchEl.object3D.visible, (hider.occluder as HandOccluder).object.visible, tipEl.object3D.visible]).toEqual([true, true, false]);
  });

  it('takes the session at once where the scene has one already', async () => {
    const aframe = aframeStandIn();
    registerHandsAFrame(aframe, { mediapipe: FILES, model: 'm.task', landmarker: standIn(() => result([])).factory });
    const sceneEl = entity('a-scene', new THREE.Scene());
    sceneEl.sceneEl = sceneEl;
    sceneEl.setAttribute('quar-ar', '');
    const session = sessionStandIn();
    keepSceneSession(sceneEl, session);
    component(aframe, 'quar-hands', sceneEl);
    await expect(aframeHands(sceneEl)).resolves.toBeInstanceOf(Hands);
    expect(session.listening).toBe(1);
  });

  it('refuses a scene without a session', async () => {
    const aframe = aframeStandIn();
    registerHandsAFrame(aframe, { mediapipe: FILES, model: 'm.task' });
    const sceneEl = entity('a-scene', new THREE.Scene());
    sceneEl.sceneEl = sceneEl;
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    component(aframe, 'quar-hands', sceneEl);
    await expect(aframeHands(sceneEl)).rejects.toThrow(/give the scene quar-ar/);
    expect(sceneEl.emit).toHaveBeenCalledWith('quar-error', expect.anything(), false);
    expect(error).toHaveBeenCalled();
  });
});
