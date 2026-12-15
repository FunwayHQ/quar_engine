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
import {
  FINGERTIPS,
  HAND_JOINT_NAMES,
  HAND_POINTS,
  HAND_SIZE,
  handAxes,
  handInCamera,
  handInWorld,
  handSize,
  palmLength,
  palmMiddle,
  quaternionFromAxes,
  turn,
  type HandModelPoint,
  type Lens,
  type Quat,
  type Vec3,
} from '../../modules/hands/geometry';
import { Hands, opennessOf } from '../../modules/hands/Hands';
import type { HandLandmarker, HandLandmarkerOptions, HandModelResult } from '../../modules/hands/landmarker';
import { HandOccluder } from '../../modules/hands/occluder';
import type { Hand, HandsFrame } from '../../modules/hands/types';
import type { ModelLoading } from '../../modules/mediapipe';
import { keepSceneSession, type AFrameLike } from '../../session/aframeScene';
import { ARSessionError } from '../../session/errors';
import type { ARCameraFrame } from '../../session/types';

// ---------------------------------------------------------------- a hand

/**
 * An open right hand, its palm to the camera and its fingers up, in the
 * camera's axes (x right, y down, z away), in metres about its middle: what
 * MediaPipe's world points are like. It is an average hand's size
 * (`HAND_SIZE`), as the hands are placed.
 */
const OPEN_RIGHT: Vec3[] = averageSized([
  [0, 0, 0],
  [0.03, -0.02, -0.005],
  [0.05, -0.04, -0.01],
  [0.065, -0.06, -0.012],
  [0.078, -0.078, -0.014],
  [0.025, -0.09, 0],
  [0.028, -0.13, 0],
  [0.03, -0.155, 0],
  [0.031, -0.175, 0],
  [0.003, -0.095, 0],
  [0.003, -0.14, 0],
  [0.003, -0.168, 0],
  [0.003, -0.19, 0],
  [-0.018, -0.09, 0],
  [-0.02, -0.13, 0],
  [-0.021, -0.155, 0],
  [-0.022, -0.175, 0],
  [-0.037, -0.08, 0],
  [-0.042, -0.108, 0],
  [-0.045, -0.125, 0],
  [-0.047, -0.142, 0],
]);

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

/** The points about their middle, made an average hand's size. */
function averageSized(points: Vec3[]): Vec3[] {
  const grow = HAND_SIZE / handSize(points.map(([x, y, z]) => ({ x, y, z })));
  return centred(points).map((p) => [p[0] * grow, p[1] * grow, p[2] * grow]);
}

function centred(points: Vec3[]): Vec3[] {
  const middle = [0, 1, 2].map((axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length);
  return points.map((p) => [p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]]);
}

/** The left hand: the right one mirrored across. */
function mirrored(points: Vec3[]): Vec3[] {
  return points.map((p) => [-p[0], p[1], p[2]]);
}

const LENS: Lens = { width: 640, height: 480, fx: 500, fy: 500, cx: 320, cy: 240 };

/** What the model says of `shape` at `at` (camera axes): where each point is seen, and the shape itself. */
function seenAt(shape: Vec3[], at: Vec3, lens: Lens = LENS): { landmarks: HandModelPoint[]; world: HandModelPoint[] } {
  const world = shape.map(([x, y, z]) => ({ x, y, z }));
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

  it('is put where the points were seen, as far off as a hand of that size would be', () => {
    const at: Vec3 = [0.06, -0.03, 0.42];
    const { landmarks, world } = seenAt(OPEN_RIGHT, at);
    const found = handInCamera(landmarks, world, LENS);
    expect(found).not.toBeNull();
    if (!found) return;
    expect(found.depth).toBeCloseTo(at[2], 6);
    expect(found.misfit).toBeLessThan(1e-6);
    close(found.points, OPEN_RIGHT.flatMap((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]]), 1e-9);
  });

  it('keeps each point on its own line of sight, where the shape and the picture disagree', () => {
    const at: Vec3 = [0, 0, 0.5];
    const { landmarks, world } = seenAt(OPEN_RIGHT, at);
    // The model's shape a little off: the picture is still what it is.
    const off = world.map((p, i) => ({ x: p.x + (i % 3) * 0.002, y: p.y - (i % 2) * 0.002, z: p.z + 0.001 * (i % 4) }));
    const found = handInCamera(landmarks, off, LENS);
    if (!found) throw new Error('not found');
    expect(found.misfit).toBeGreaterThan(0.1);
    for (let i = 0; i < HAND_POINTS; i += 1) {
      const [x, y, z] = [found.points[i * 3], found.points[i * 3 + 1], found.points[i * 3 + 2]];
      expect((LENS.fx * x) / z + LENS.cx).toBeCloseTo(landmarks[i].x * LENS.width, 6);
      expect((LENS.fy * y) / z + LENS.cy).toBeCloseTo(landmarks[i].y * LENS.height, 6);
    }
    expect(found.depth).toBeGreaterThan(0.45);
    expect(found.depth).toBeLessThan(0.55);
  });

  it('takes every hand for an average one, whatever size the model gives it', () => {
    const at: Vec3 = [0.03, 0.02, 0.45];
    const { landmarks, world } = seenAt(OPEN_RIGHT, at);
    expect(handSize(world)).toBeCloseTo(HAND_SIZE, 12);
    // Half the size, as the model once gave the back of a drawn hand: the
    // same distance, and the same points.
    const half = world.map((p) => ({ x: p.x / 2, y: p.y / 2, z: p.z / 2 }));
    const found = handInCamera(landmarks, half, LENS);
    if (!found) throw new Error('not found');
    expect(found.depth).toBeCloseTo(at[2], 6);
    expect(found.misfit).toBeLessThan(1e-6);
    close(found.points, OPEN_RIGHT.flatMap((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]]), 1e-9);
  });

  it('says nothing of a hand that would be behind the camera, or of too few points', () => {
    const { landmarks, world } = seenAt(OPEN_RIGHT, [0, 0, 0.4]);
    expect(handInCamera(landmarks.slice(0, 3), world.slice(0, 3), LENS)).toBeNull();
    // Every point in one place: the distance cannot be told.
    const heap = world.map(() => ({ x: 0, y: 0, z: 0 }));
    expect(handInCamera(landmarks.map(() => ({ x: 0.5, y: 0.5, z: 0 })), heap, LENS)).toBeNull();
  });

  it('is carried into the world by where the camera was, and seen there where it was seen', () => {
    const at: Vec3 = [0.02, 0.01, 0.38];
    const { landmarks, world } = seenAt(OPEN_RIGHT, at);
    const found = handInCamera(landmarks, world, LENS);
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
    const found = handInCamera(landmarks, world, LENS);
    if (!found) throw new Error('not found');
    // In the world of a camera at the origin, unturned: its palm to the camera, fingers up.
    const joints = handInWorld(found.points, { position: [0, 0, 0], rotation: [0, 0, 0, 1] });
    const right = axes(handAxes(joints, 'right') as Quat);
    expect(right.y.y).toBeGreaterThan(0.99);
    expect(right.z.z).toBeGreaterThan(0.95);
    // Across towards the thumb, on the right of the picture.
    expect(right.x.x).toBeGreaterThan(0.95);
    const left = seenAt(mirrored(OPEN_RIGHT), [0, 0, 0.4]);
    const leftFound = handInCamera(left.landmarks, left.world, LENS);
    if (!leftFound) throw new Error('not found');
    const leftAxes = axes(handAxes(handInWorld(leftFound.points, { position: [0, 0, 0], rotation: [0, 0, 0, 1] }), 'left') as Quat);
    expect(leftAxes.y.y).toBeGreaterThan(0.99);
    expect(leftAxes.z.z).toBeGreaterThan(0.95);
    // Across towards the little finger, on the right of the picture again.
    expect(leftAxes.x.x).toBeGreaterThan(0.95);
    // Points in a line say nothing of which way the palm faces.
    expect(handAxes(new Float32Array(63), 'right')).toBeNull();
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

/** A session that hands over a camera frame when told to draw one. */
function sessionStandIn() {
  const callbacks = new Set<(frame: unknown) => void>();
  let frame: ARCameraFrame | null = null;
  const video = document.createElement('video');
  return {
    onFrame: jest.fn((callback: (frame: unknown) => void) => {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    }),
    cameraFrame: () => frame,
    /** A frame drawn, with a new camera frame taken at `time` from `at` (or none). */
    draw(time: number | null, at: { position?: Vec3; rotation?: Quat } = {}) {
      frame =
        time === null
          ? null
          : { image: video, ...LENS, position: at.position ?? [0, 0, 0], rotation: at.rotation ?? [0, 0, 0, 1], time };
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
  const hands = await Hands.create({ session, mediapipe: FILES, model: 'models/hand.task', landmarker: mediapipe.factory, delegate: 'cpu', smoothing: 0, ...extra });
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
    expect(hand.distance).toBeCloseTo(at[2], 6);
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
    // Where the model names two of one side, the likelier is that side's.
    now = result([
      { shape: OPEN_RIGHT, at: [0.11, 0.01, 0.4], side: 'Right', score: 0.6 },
      { shape: OPEN_RIGHT, at: [-0.11, 0.01, 0.4], side: 'Right', score: 0.9 },
    ]);
    session.draw(233);
    expect(hands.hand('right')?.sideScore).toBe(0.9);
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

  it('gives up, and says why, when the model fails where it was asked to run', async () => {
    const mediapipe = standIn(() => result([]), 'cpu');
    const { session, hands } = await handsWith(mediapipe);
    const errors: unknown[] = [];
    hands.onError((err) => errors.push(err));
    session.draw(100);
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe('The hand model stopped working. Reload the page to try again.');
    session.draw(133);
    expect(mediapipe.looks).toHaveLength(1);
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
    // The forearm goes back from the wrist, away from the fingers.
    const towardsFingers = new THREE.Vector3().fromArray(hand.joints, 27).sub(new THREE.Vector3().fromArray(hand.wrist.position));
    expect(forearm.position.clone().sub(new THREE.Vector3().fromArray(hand.wrist.position)).dot(towardsFingers)).toBeLessThan(0);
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
