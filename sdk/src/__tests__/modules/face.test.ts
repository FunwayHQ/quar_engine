/**
 * The face module: where a face's points and pose land in the session's
 * world, the session driven by a stand-in for MediaPipe, what a page draws
 * on a face with, and the A-Frame components as A-Frame would call them.
 *
 * MediaPipe itself runs in the site's tests, in headless Chromium, on a face
 * drawn from MediaPipe's own mean face.
 */

import * as THREE from 'three';
import {
  CANONICAL_POSITIONS,
  CANONICAL_UVS,
  EYE_TRIANGLES,
  FACE_PARTS,
  FACE_POINTS,
  FACE_POINTS_WITH_IRISES,
  FACE_TRIANGLES,
  MOUTH_TRIANGLES,
} from '../../modules/face/canonical';
import { FACE_AFRAME_COMPONENTS, aframeFaceSession, registerFaceAFrame } from '../../modules/face/aframe';
import { FaceSession } from '../../modules/face/FaceSession';
import { canonicalPoint, canonicalUv, coverCrop, facePoints, MEDIAPIPE_FIELD_OF_VIEW, poseFromMatrix, stageFieldOfView } from '../../modules/face/geometry';
import { lengthToRead, type Landmarker, type LandmarkerOptions, type ModelPoint, type ModelResult } from '../../modules/face/landmarker';
import { FaceMesh, FaceOccluder, HEAD_SHAPE } from '../../modules/face/paint';
import type { Face, FaceLoading } from '../../modules/face/types';
import type { AFrameLike } from '../../session/aframeScene';
import { ARSessionError } from '../../session/errors';

const TAN_Y = Math.tan((MEDIAPIPE_FIELD_OF_VIEW * Math.PI) / 360);

/** MediaPipe's matrix for a face turned and placed so (column-major, centimetres). */
function poseMatrix(yaw: number, pitch: number, roll: number, t: [number, number, number]): number[] {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
  m.setPosition(t[0], t[1], t[2]);
  return m.toArray();
}

/** Point `i` of the mean face posed by `matrix`, in centimetres. */
function posed(matrix: number[], i: number): THREE.Vector3 {
  return new THREE.Vector3(CANONICAL_POSITIONS[i * 3], CANONICAL_POSITIONS[i * 3 + 1], CANONICAL_POSITIONS[i * 3 + 2]).applyMatrix4(new THREE.Matrix4().fromArray(matrix));
}

/** Where MediaPipe's camera sees a point (centimetres, its own space), across and down the frame. */
function seen(p: THREE.Vector3, aspect: number): ModelPoint {
  const depth = -p.z;
  return { x: 0.5 + p.x / (depth * TAN_Y * aspect) / 2, y: 0.5 - p.y / (depth * TAN_Y) / 2, z: 0 };
}

/** The model's points for the mean face posed by `matrix`: 468 on the face, the irises in the middle of each eye. */
function landmarksFor(matrix: number[], aspect: number): ModelPoint[] {
  const points: ModelPoint[] = [];
  for (let i = 0; i < FACE_POINTS; i += 1) points.push(seen(posed(matrix, i), aspect));
  for (const ring of [FACE_PARTS.rightEye, FACE_PARTS.leftEye]) {
    const middle = new THREE.Vector3();
    for (const i of ring) middle.add(posed(matrix, i));
    middle.divideScalar(ring.length);
    for (let k = 0; k < 5; k += 1) points.push(seen(middle, aspect));
  }
  return points;
}

describe('the mean face', () => {
  it('has its points, triangles and outlines, all in range', () => {
    expect(CANONICAL_POSITIONS).toHaveLength(FACE_POINTS * 3);
    expect(CANONICAL_UVS).toHaveLength(FACE_POINTS * 2);
    expect(FACE_POINTS_WITH_IRISES).toBe(478);
    expect(FACE_TRIANGLES).toHaveLength(852 * 3);
    expect(EYE_TRIANGLES).toHaveLength(28 * 3);
    expect(MOUTH_TRIANGLES).toHaveLength(18 * 3);
    for (const i of [...FACE_TRIANGLES, ...EYE_TRIANGLES, ...MOUTH_TRIANGLES]) expect(i >= 0 && i < FACE_POINTS).toBe(true);
    for (const outline of Object.values(FACE_PARTS)) for (const i of outline) expect(i >= 0 && i < FACE_POINTS_WITH_IRISES).toBe(true);
    for (const v of CANONICAL_UVS) expect(v >= 0 && v <= 1).toBe(true);
  });

  it('faces out: its triangles turn away from the middle of the head', () => {
    // A rough test (the sides of the nose and the folds by the nostrils lie
    // across it), so nearly all rather than all.
    const middle = new THREE.Vector3(0, 0, -0.03);
    let out = 0;
    for (let k = 0; k < FACE_TRIANGLES.length; k += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => new THREE.Vector3(...canonicalPoint(FACE_TRIANGLES[k + j])));
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      if (normal.dot(a.clone().add(b).add(c).divideScalar(3).sub(middle)) > 0) out += 1;
    }
    expect(out).toBeGreaterThanOrEqual(840);
  });

  it('is in metres and centred as MediaPipe has it: the tip of the nose 7.6 cm in front of the origin', () => {
    const tip = canonicalPoint(4);
    expect(tip[0]).toBeCloseTo(0, 6);
    expect(tip[2]).toBeCloseTo(0.0759, 3);
    expect(() => canonicalPoint(468)).toThrow(RangeError);
    // In the texture layout the forehead is at the top, the face's left on the right.
    expect(canonicalUv(10)[1]).toBeLessThan(canonicalUv(152)[1]);
    expect(canonicalUv(263)[0]).toBeGreaterThan(canonicalUv(33)[0]);
  });
});

describe('a face in the world', () => {
  const aspect = 720 / 1280;
  const matrix = poseMatrix(0.35, -0.2, 0.1, [3, -2, -45]);

  it('takes the pose from MediaPipe\'s matrix, in metres', () => {
    const pose = poseFromMatrix(matrix);
    expect(pose.position).toEqual([0.03, -0.02, -0.45].map((v) => expect.closeTo(v, 9)));
    const turned = new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion(...pose.rotation));
    expect(turned.x).toBeCloseTo(matrix[0], 6);
    expect(turned.y).toBeCloseTo(matrix[1], 6);
    expect(turned.z).toBeCloseTo(matrix[2], 6);
    const inMetres = new THREE.Matrix4().fromArray(pose.matrix);
    const p = new THREE.Vector3(...canonicalPoint(10)).applyMatrix4(inMetres);
    const q = posed(matrix, 10).divideScalar(100);
    expect(p.distanceTo(q)).toBeLessThan(1e-6);
  });

  it('puts each point on its line of sight, as deep as the posed mean face', () => {
    const points = facePoints(landmarksFor(matrix, aspect), matrix, aspect);
    let worst = 0;
    for (let i = 0; i < FACE_POINTS; i += 1) {
      const p = new THREE.Vector3(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
      worst = Math.max(worst, p.distanceTo(posed(matrix, i).divideScalar(100)));
    }
    expect(worst).toBeLessThan(1e-6);
    // An iris is as deep as its eye's outline.
    const ring = FACE_PARTS.rightEye;
    const depth = ring.reduce((sum, i) => sum - posed(matrix, i).z, 0) / ring.length / 100;
    expect(points[468 * 3 + 2]).toBeCloseTo(-depth, 6);
  });

  it('sees as MediaPipe\'s camera does, as much of the frame as the stage shows', () => {
    // A stage taller than the frame shows its whole height: MediaPipe's 63 degrees.
    expect(stageFieldOfView(720, 1280, 390, 844)).toBeCloseTo(63, 9);
    expect(stageFieldOfView(1280, 720, 390, 844)).toBeCloseTo(63, 9);
    // A wide one cuts the top and bottom off.
    const focal = 360 / Math.tan((31.5 * Math.PI) / 180);
    expect(stageFieldOfView(1280, 720, 1000, 400)).toBeCloseTo((2 * Math.atan(256 / focal) * 180) / Math.PI, 9);
    expect(coverCrop(1280, 720, 1000, 400)).toEqual({ offset: [0, expect.closeTo(0.1444, 3)], repeat: [1, expect.closeTo(0.7111, 3)] });
    expect(coverCrop(1280, 720, 390, 844)).toEqual({ offset: [expect.closeTo(0.3700, 3), 0], repeat: [expect.closeTo(0.2599, 3), 1] });
  });
});

// ---------------------------------------------------------------- the session

/** A stand-in for MediaPipe's landmarker, which finds `result()` in every frame. */
function standIn(result: () => ModelResult, failOn: 'gpu' | 'cpu' | null = null) {
  const made: LandmarkerOptions[] = [];
  const looks: Array<{ delegate: string; time: number }> = [];
  const factory = jest.fn(async (options: LandmarkerOptions): Promise<Landmarker> => {
    made.push(options);
    return {
      delegate: options.delegate,
      detect: (_source, time) => {
        looks.push({ delegate: options.delegate, time });
        if (failOn === options.delegate) throw new Error('The context was lost');
        return result();
      },
      close: jest.fn(),
    };
  });
  return { factory, made, looks };
}

const MATRIX = poseMatrix(0.2, 0.1, 0, [2, 1, -40]);
const ASPECT = 1280 / 720;
const FOUND: ModelResult = {
  faceLandmarks: [landmarksFor(MATRIX, ASPECT)],
  facialTransformationMatrixes: [{ data: MATRIX }],
  faceBlendshapes: [{ categories: [{ categoryName: 'jawOpen', score: 0.6 }, { categoryName: 'mouthSmileLeft', score: 0.25 }] }],
};
const NOTHING: ModelResult = { faceLandmarks: [], facialTransformationMatrixes: [], faceBlendshapes: [] };

const FILES = { bundle: 'mp/vision_bundle.js', loader: 'mp/vision_wasm_internal.js', wasm: 'mp/vision_wasm_internal.wasm' };

let frameCallbacks: Array<(now: number, metadata: { captureTime?: number }) => void> = [];
let tracks: Array<EventTarget & { stop: jest.Mock; kind: string; readyState: string }> = [];

/** The camera delivers a frame, captured 5 ms before the page is told. */
function cameraFrame(at: number): void {
  for (const callback of frameCallbacks.splice(0)) callback(at, { captureTime: at - 5 });
}

beforeEach(() => {
  frameCallbacks = [];
  tracks = [];
  (HTMLVideoElement.prototype as unknown as Record<string, unknown>).requestVideoFrameCallback = function (callback: (now: number, metadata: object) => void) {
    frameCallbacks.push(callback);
    return frameCallbacks.length;
  };
  (HTMLVideoElement.prototype as unknown as Record<string, unknown>).cancelVideoFrameCallback = () => undefined;
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      getUserMedia: jest.fn(async () => {
        const track = Object.assign(new EventTarget(), { stop: jest.fn(), kind: 'video', readyState: 'live', muted: false });
        tracks.push(track);
        return { getTracks: () => [track], getVideoTracks: () => [track] };
      }),
    },
    configurable: true,
  });
  (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([7, 8, 9]).buffer }));
});

afterEach(() => {
  delete (HTMLVideoElement.prototype as unknown as Record<string, unknown>).requestVideoFrameCallback;
  delete (HTMLVideoElement.prototype as unknown as Record<string, unknown>).cancelVideoFrameCallback;
  delete (globalThis as unknown as { OffscreenCanvas?: unknown }).OffscreenCanvas;
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

/** A page's stage, its renderer's canvas in it, and Three.js's scene and camera. */
function page(width = 390, height = 844) {
  const stage = document.createElement('div');
  Object.defineProperty(stage, 'clientWidth', { value: width });
  Object.defineProperty(stage, 'clientHeight', { value: height });
  document.body.append(stage);
  const canvas = document.createElement('canvas');
  stage.append(canvas);
  const renderer = { domElement: canvas, setSize: jest.fn(), setAnimationLoop: jest.fn(), render: jest.fn() };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1, 2, 3);
  return { stage, canvas, renderer, scene, camera };
}

async function sessionWith(factory: ReturnType<typeof standIn>['factory'], extra: Record<string, unknown> = {}) {
  const view = page();
  const session = await FaceSession.create({
    THREE,
    renderer: view.renderer as unknown as THREE.WebGLRenderer,
    scene: view.scene,
    camera: view.camera,
    mediapipe: FILES,
    model: 'models/face.task',
    landmarker: factory,
    loop: 'page',
    delegate: 'cpu',
    ...extra,
  });
  return { session, ...view };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Wait (a little) until `check` holds: the browser's own steps, such as compiling WebAssembly, take more than a turn. */
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 1));
}

/** A response whose body comes when the test sends it, with the server's headers as given. */
function arriving(headers: Record<string, string> = {}) {
  type Read = { done: boolean; value?: Uint8Array };
  const waiting: Array<(read: Read) => void> = [];
  const queued: Read[] = [];
  const give = (read: Read) => {
    const reader = waiting.shift();
    if (reader) reader(read);
    else queued.push(read);
  };
  const response = {
    ok: true,
    status: 200,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    body: {
      getReader: () => ({
        read: () => new Promise<Read>((resolve) => {
          const next = queued.shift();
          if (next) resolve(next);
          else waiting.push(resolve);
        }),
      }),
    },
  };
  return { response, send: (bytes: number[]) => give({ done: false, value: new Uint8Array(bytes) }), finish: () => give({ done: true }) };
}

/** Fetch answered by `model` for the model and `wasm` for the WebAssembly. */
function serving(model: { response: unknown }, wasm: { response: unknown }): jest.Mock {
  const fetch = jest.fn(async (address: string) => (address.endsWith('.task') ? model.response : wasm.response));
  (globalThis as unknown as { fetch: unknown }).fetch = fetch;
  return fetch;
}

describe('FaceSession', () => {
  it('finds the face in each new camera frame and puts it in the world', async () => {
    const mediapipe = standIn(() => FOUND);
    const { session, stage, canvas, scene, camera } = await sessionWith(mediapipe.factory, { capture: true });
    await session.prepare();
    expect(session.loaded).toBe(true);
    expect(mediapipe.made[0]).toMatchObject({ files: FILES, delegate: 'cpu', faces: 1, expressions: true });
    expect(Array.from(mediapipe.made[0].model)).toEqual([7, 8, 9]);
    expect(session.state).toBe('idle');

    await session.start();
    expect(session.running).toBe(true);
    expect(session.state).toBe('searching');
    // The camera's picture is drawn behind the scene, as the stage shows it,
    // and the view is mirrored on the screen only.
    const video = stage.querySelector('video');
    expect(video).not.toBeNull();
    expect(scene.background).toBeInstanceOf(THREE.VideoTexture);
    const picture = scene.background as THREE.VideoTexture;
    expect(picture.image).toBe(video);
    expect(picture.colorSpace).toBe(THREE.SRGBColorSpace);
    const crop = coverCrop(1280, 720, 390, 844);
    expect(picture.offset.toArray()).toEqual(crop.offset);
    expect(picture.repeat.toArray()).toEqual(crop.repeat);
    expect(canvas.style.transform).toBe('scaleX(-1)');
    expect(video!.style.transform).toBe('scaleX(-1)');
    expect(session.mirrored).toBe(true);
    // The camera stands where the camera that took the picture is, and sees as MediaPipe's does.
    expect(camera.position.toArray()).toEqual([0, 0, 0]);
    expect(camera.fov).toBeCloseTo(stageFieldOfView(1280, 720, 390, 844), 9);
    expect(camera.aspect).toBeCloseTo(390 / 844, 9);

    // No new frame, nothing looked at.
    expect(session.beforeDraw(10)).toBe(true);
    expect(mediapipe.looks).toHaveLength(0);
    const frames: Array<{ detected: boolean; faces: number }> = [];
    session.onFrame((frame) => frames.push({ detected: frame.detected, faces: frame.faces.length }));

    cameraFrame(100);
    const before = picture.version;
    session.beforeDraw(116);
    expect(picture.version).toBeGreaterThan(before);
    expect(mediapipe.looks).toEqual([{ delegate: 'cpu', time: 95 }]);
    expect(session.state).toBe('found');
    const face = session.face() as Face;
    expect(face.position).toEqual([0.02, 0.01, -0.4].map((v) => expect.closeTo(v, 9)));
    expect(face.points).toHaveLength(478 * 3);
    const nose = new THREE.Vector3(face.points[12], face.points[13], face.points[14]);
    expect(nose.distanceTo(posed(MATRIX, 4).divideScalar(100))).toBeLessThan(1e-6);
    expect(face.landmarks[0]).toBeCloseTo(FOUND.faceLandmarks[0][0].x, 6);
    expect(face.expressions).toEqual({ jawOpen: 0.6, mouthSmileLeft: 0.25 });

    // A frame captured at the same moment is still looked at later than the last.
    cameraFrame(100);
    session.beforeDraw(132);
    expect(mediapipe.looks[1].time).toBe(96);
    session.beforeDraw(148);
    expect(frames).toEqual([{ detected: true, faces: 1 }, { detected: true, faces: 1 }, { detected: false, faces: 1 }]);
    expect(session.details).toMatchObject({ delegate: 'cpu', frame: { width: 1280, height: 720 } });
    expect(session.details.fps).toBe(2);
  });

  it('keeps a thing on the face, or on a point of it, and hides it with no face', async () => {
    let result = FOUND;
    const mediapipe = standIn(() => result);
    const { session, scene } = await sessionWith(mediapipe.factory);
    await session.prepare();
    const hat = new THREE.Group();
    const nose = new THREE.Group();
    scene.add(hat, nose);
    session.attach(hat);
    session.attach(nose, { point: 4 });
    expect(session.attaches(hat)).toBe(true);
    expect(hat.visible).toBe(false);
    expect(() => session.attach(new THREE.Group(), { point: 478 })).toThrow(ARSessionError);

    await session.start();
    cameraFrame(100);
    session.beforeDraw(116);
    const face = session.face() as Face;
    expect(hat.visible).toBe(true);
    expect(hat.position.toArray()).toEqual(face.position);
    expect(hat.quaternion.toArray()).toEqual(face.rotation.map((v) => expect.closeTo(v, 6)));
    expect(nose.position.toArray()).toEqual(Array.from(face.points.subarray(12, 15)));

    result = NOTHING;
    cameraFrame(133);
    session.beforeDraw(150);
    expect(session.state).toBe('searching');
    expect(session.face()).toBeNull();
    expect(hat.visible).toBe(false);
    expect(nose.visible).toBe(false);

    session.detach(nose);
    expect(session.attaches(nose)).toBe(false);
  });

  it('moves to the processor when the graphics chip fails, where the session chose the chip', async () => {
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = class {
      getContext() {
        return { getExtension: () => null };
      }
    };
    const mediapipe = standIn(() => FOUND, 'gpu');
    const { session } = await sessionWith(mediapipe.factory, { delegate: 'auto' });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await session.prepare();
    expect(session.details.delegate).toBe('gpu');
    await session.start();
    cameraFrame(100);
    session.beforeDraw(116);
    expect(session.running).toBe(true);
    await settle();
    expect(warn).toHaveBeenCalled();
    expect(session.details.delegate).toBe('cpu');
    cameraFrame(133);
    session.beforeDraw(150);
    expect(mediapipe.looks.map((look) => look.delegate)).toEqual(['gpu', 'cpu']);
    expect(session.state).toBe('found');
  });

  it('stops, and says why, when the model fails where it was asked to run', async () => {
    const mediapipe = standIn(() => FOUND, 'gpu');
    const { session } = await sessionWith(mediapipe.factory, { delegate: 'gpu' });
    const errors: unknown[] = [];
    let ended = 0;
    session.onError((err) => errors.push(err));
    session.onEnd(() => (ended += 1));
    await session.start();
    await session.prepare();
    cameraFrame(100);
    expect(session.beforeDraw(116)).toBe(false);
    expect(session.running).toBe(false);
    expect(errors).toHaveLength(1);
    expect(ended).toBe(1);
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it('says so when the browser cannot run the model, and stops the camera', async () => {
    jest.spyOn(WebAssembly, 'instantiate').mockRejectedValue(new Error('SIMD'));
    const mediapipe = standIn(() => FOUND);
    const { session, stage } = await sessionWith(mediapipe.factory);
    await expect(session.prepare()).rejects.toThrow(/SIMD/);
    await expect(session.start()).rejects.toBeInstanceOf(ARSessionError);
    expect(session.running).toBe(false);
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(stage.querySelector('video')).toBeNull();
    expect(mediapipe.factory).not.toHaveBeenCalled();
  });

  it('says how far loading has come: both files at once, counted as they come, then the model started', async () => {
    const model = arriving();
    const wasm = arriving({ 'content-encoding': 'gzip', 'content-length': '2' });
    const fetch = serving(model, wasm);
    const mediapipe = standIn(() => FOUND);
    const { session } = await sessionWith(mediapipe.factory, { modelSize: 4, mediapipe: { ...FILES, wasmSize: 6 } });
    const told: FaceLoading[] = [];
    session.onLoading((loading) => told.push(loading));
    // Told at once, before anything has come.
    expect(told).toEqual([{ stage: 'fetching', received: 0, total: null, share: null }]);
    // A page's callback that throws does not stop the loading.
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    session.onLoading((loading) => {
      if (loading.received) throw new Error('The page tripped');
    });

    // Both are asked for before either has come.
    await until(() => fetch.mock.calls.length === 2);
    expect(fetch.mock.calls.map(([address]) => address)).toEqual(['models/face.task', 'mp/vision_wasm_internal.wasm']);
    await until(() => session.loading.total === 10);
    // The sizes given are taken: the server's length for the compressed WebAssembly is not what the page reads.
    expect(session.loading).toEqual({ stage: 'fetching', received: 0, total: 10, share: 0 });
    model.send([1, 2]);
    await until(() => session.loading.received === 2);
    expect(session.loading).toEqual({ stage: 'fetching', received: 2, total: 10, share: 0.2 });
    wasm.send([5, 6, 7]);
    wasm.send([8, 9, 10]);
    model.send([3, 4]);
    await until(() => session.loading.received === 10);
    expect(session.loading.share).toBe(1);
    expect(session.loading.stage).toBe('fetching');
    expect(mediapipe.factory).not.toHaveBeenCalled();

    model.finish();
    wasm.finish();
    await session.prepare();
    expect(session.loading).toEqual({ stage: 'ready', received: 10, total: 10, share: 1 });
    expect(told.map((loading) => loading.stage).filter((stage, i, all) => stage !== all[i - 1])).toEqual(['fetching', 'starting', 'ready']);
    expect(told.map((loading) => loading.received)).toEqual([...told.map((loading) => loading.received)].sort((a, b) => a - b));
    expect(error).toHaveBeenCalled();
    // MediaPipe is handed the bytes as they came, and does not fetch them again.
    expect(Array.from(mediapipe.made[0].model)).toEqual([1, 2, 3, 4]);
    expect(Array.from(mediapipe.made[0].wasm ?? [])).toEqual([5, 6, 7, 8, 9, 10]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('takes a file\'s size from the server where it sends the file as it is, and guesses none where it compresses it', async () => {
    expect(lengthToRead({ headers: { get: (name: string) => ({ 'content-length': '4' })[name] ?? null } } as unknown as Response)).toBe(4);
    expect(lengthToRead({ headers: { get: (name: string) => ({ 'content-length': '4', 'content-encoding': 'identity' })[name] ?? null } } as unknown as Response)).toBe(4);
    expect(lengthToRead({ headers: { get: (name: string) => ({ 'content-length': '2', 'content-encoding': 'br' })[name] ?? null } } as unknown as Response)).toBeNull();
    expect(lengthToRead({ headers: { get: () => null } } as unknown as Response)).toBeNull();

    const model = arriving({ 'content-length': '4' });
    const wasm = arriving({ 'content-encoding': 'gzip', 'content-length': '2' });
    serving(model, wasm);
    const mediapipe = standIn(() => FOUND);
    const { session } = await sessionWith(mediapipe.factory);
    model.send([1, 2, 3, 4]);
    wasm.send([5, 6, 7]);
    await until(() => session.loading.received === 7);
    // How much is to come is not known while the WebAssembly comes compressed.
    expect(session.loading).toEqual({ stage: 'fetching', received: 7, total: null, share: null });
    model.finish();
    wasm.finish();
    await session.prepare();
    expect(session.loading).toEqual({ stage: 'ready', received: 7, total: 7, share: 1 });
  });

  it('says which file could not be fetched, and that loading failed', async () => {
    const model = arriving();
    const fetch = serving(model, { response: { ok: false, status: 404 } });
    const mediapipe = standIn(() => FOUND);
    const { session } = await sessionWith(mediapipe.factory);
    model.send([1]);
    model.finish();
    await expect(session.prepare()).rejects.toThrow('What runs the face model could not be fetched (404 for mp/vision_wasm_internal.wasm).');
    expect(session.loading.stage).toBe('failed');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(mediapipe.factory).not.toHaveBeenCalled();
    // And the camera is not left running when the page starts the session.
    await expect(session.start()).rejects.toBeInstanceOf(ARSessionError);
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it('puts the page back as it was when it ends', async () => {
    const mediapipe = standIn(() => FOUND);
    const { session, stage, canvas, scene } = await sessionWith(mediapipe.factory);
    const before = new THREE.Color(0x123456);
    scene.background = before;
    canvas.style.transform = 'translateX(1px)';
    const hat = new THREE.Group();
    scene.add(hat);
    session.attach(hat);
    let ended = 0;
    session.onEnd(() => (ended += 1));
    await session.prepare();
    await session.start();
    cameraFrame(100);
    session.beforeDraw(116);
    expect(hat.visible).toBe(true);
    await session.end();
    expect(session.running).toBe(false);
    expect(session.state).toBe('idle');
    expect(scene.background).toBe(before);
    expect(canvas.style.transform).toBe('translateX(1px)');
    expect(stage.querySelector('video')).toBeNull();
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(hat.visible).toBe(false);
    expect(session.faces).toEqual([]);
    expect(ended).toBe(1);
    expect(session.beforeDraw(200)).toBe(false);
    // And it starts again.
    await session.start();
    expect(session.running).toBe(true);
    expect(stage.querySelectorAll('video')).toHaveLength(1);
  });

  it('ended while the camera is being asked for, lets it go as soon as it is granted', async () => {
    const { session, stage } = await sessionWith(standIn(() => FOUND).factory);
    const started = session.start();
    await session.end();
    await expect(started).rejects.toThrow('ended before it had started');
    expect(tracks).toHaveLength(1);
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(session.running).toBe(false);
    expect(stage.querySelector('video')).toBeNull();
    // Nothing of that is left for the next start.
    await session.start();
    expect(session.running).toBe(true);
  });

  it('says so when the camera is taken away while it runs', async () => {
    const { session } = await sessionWith(standIn(() => FOUND).factory);
    const errors: unknown[] = [];
    session.onError((err) => errors.push(err));
    await session.start();
    tracks[0].readyState = 'ended';
    tracks[0].dispatchEvent(new Event('ended'));
    expect(errors).toHaveLength(1);
    expect(session.running).toBe(false);
  });

  it('gives the model back when closed, one that comes afterwards included, and starts no more', async () => {
    const mediapipe = standIn(() => FOUND);
    const { session } = await sessionWith(mediapipe.factory);
    await session.prepare();
    await session.start();
    await session.close();
    expect(session.running).toBe(false);
    const landmarker = (await mediapipe.factory.mock.results[0].value) as Landmarker;
    expect(landmarker.close).toHaveBeenCalledTimes(1);
    await expect(session.start()).rejects.toThrow('closed');

    const late = standIn(() => FOUND);
    const other = (await sessionWith(late.factory)).session;
    const coming = other.prepare();
    await other.close();
    await coming;
    expect(((await late.factory.mock.results[0].value) as Landmarker).close).toHaveBeenCalledTimes(1);
  });

  it('says why at the next start, when neither the graphics chip nor the processor runs the model', async () => {
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = class {
      getContext() {
        return { getExtension: () => null };
      }
    };
    const mediapipe = standIn(() => FOUND, 'gpu');
    const make = mediapipe.factory.getMockImplementation() as (options: LandmarkerOptions) => Promise<Landmarker>;
    mediapipe.factory.mockImplementation((options: LandmarkerOptions) => (options.delegate === 'cpu' ? Promise.reject(new Error('no memory')) : make(options)));
    const { session } = await sessionWith(mediapipe.factory, { delegate: 'auto' });
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errors: unknown[] = [];
    session.onError((err) => errors.push(err));
    await session.prepare();
    await session.start();
    cameraFrame(100);
    session.beforeDraw(116);
    await settle();
    expect(errors).toHaveLength(1);
    expect(session.running).toBe(false);
    await expect(session.start()).rejects.toThrow('no memory');
    expect(tracks[tracks.length - 1].stop).toHaveBeenCalled();
  });

  it('runs its own loop unless the page does, and keeps the two apart', async () => {
    const mediapipe = standIn(() => FOUND);
    const own = await sessionWith(mediapipe.factory, { loop: 'session' });
    expect(() => own.session.beforeDraw(0)).toThrow(ARSessionError);
    expect(() => own.session.afterDraw(0)).toThrow(ARSessionError);
    await own.session.start();
    expect(own.renderer.setAnimationLoop).toHaveBeenCalledWith(expect.any(Function));
    const loop = own.renderer.setAnimationLoop.mock.calls[0][0] as (time: number) => void;
    loop(16);
    expect(own.renderer.render).toHaveBeenCalledWith(own.scene, own.camera);
    await own.session.end();
    expect(own.renderer.setAnimationLoop).toHaveBeenLastCalledWith(null);

    const theirs = await sessionWith(mediapipe.factory);
    await theirs.session.start();
    expect(theirs.renderer.setAnimationLoop).not.toHaveBeenCalled();
  });

  it('takes photos and videos only where asked for, and only while running', async () => {
    const mediapipe = standIn(() => FOUND);
    const none = await sessionWith(mediapipe.factory);
    expect(none.session.can).toEqual({ photo: false, video: false });
    await expect(none.session.photo()).rejects.toThrow(/camera has not started/);
    await none.session.start();
    await expect(none.session.photo()).rejects.toThrow(/capture: true/);
    expect(() => none.session.record()).toThrow(/capture: true/);
    const asked = await sessionWith(mediapipe.factory, { capture: true });
    expect(asked.session.can.photo).toBe(true);
  });

  it('needs Three.js, a renderer, a scene, a camera, and where MediaPipe is', async () => {
    const view = page();
    const base = { THREE, renderer: view.renderer as unknown as THREE.WebGLRenderer, scene: view.scene, camera: view.camera, mediapipe: FILES, model: 'm.task' };
    await expect(FaceSession.create({ ...base, THREE: undefined as unknown as typeof THREE })).rejects.toThrow(ARSessionError);
    await expect(FaceSession.create({ ...base, model: '' })).rejects.toThrow(/model/);
  });
});

// ---------------------------------------------------------------- drawing on a face

describe('FaceMesh and FaceOccluder', () => {
  const face = (): Face => {
    const pose = poseFromMatrix(MATRIX);
    return { index: 0, ...pose, points: facePoints(landmarksFor(MATRIX, ASPECT), MATRIX, ASPECT), landmarks: new Float32Array(0), expressions: {} };
  };

  it('lays the face\'s surface on the face, with MediaPipe\'s texture layout', () => {
    const mesh = new FaceMesh(THREE);
    expect(mesh.object.visible).toBe(false);
    expect(mesh.object.frustumCulled).toBe(false);
    const geometry = mesh.object.geometry;
    expect(geometry.getIndex()!.count).toBe(FACE_TRIANGLES.length);
    expect(geometry.getAttribute('uv').getY(10)).toBeCloseTo(1 - CANONICAL_UVS[21], 6);
    const f = face();
    mesh.update(f);
    expect(mesh.object.visible).toBe(true);
    expect(Array.from(geometry.getAttribute('position').array)).toEqual(Array.from(f.points.subarray(0, FACE_POINTS * 3)));
    mesh.update(null);
    expect(mesh.object.visible).toBe(false);
    expect(new FaceMesh(THREE, { closeEyes: true, closeMouth: true }).object.geometry.getIndex()!.count).toBe(
      FACE_TRIANGLES.length + EYE_TRIANGLES.length + MOUTH_TRIANGLES.length
    );
  });

  it('stands a lifted surface out from the face', () => {
    const f = face();
    const flat = new FaceMesh(THREE);
    const lifted = new FaceMesh(THREE, { lift: 0.003 });
    flat.update(f);
    lifted.update(f);
    const at = (mesh: FaceMesh, i: number) => new THREE.Vector3().fromBufferAttribute(mesh.object.geometry.getAttribute('position') as THREE.BufferAttribute, i);
    // The tip of the nose comes 3 mm towards the camera, which looks at the face.
    expect(at(lifted, 4).distanceTo(at(flat, 4))).toBeCloseTo(0.003, 6);
    expect(at(lifted, 4).length()).toBeLessThan(at(flat, 4).length());
  });

  it('hides what is behind the head, drawing nothing, before everything else', () => {
    const occluder = new FaceOccluder(THREE);
    const parts = occluder.object.children as THREE.Mesh[];
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect((part.material as THREE.Material).colorWrite).toBe(false);
      expect(part.renderOrder).toBe(-1);
    }
    const f = face();
    occluder.update(f);
    const head = parts[1];
    expect(head.visible).toBe(true);
    expect(head.position.toArray()).toEqual(f.position);
    occluder.update(null);
    expect(head.visible).toBe(false);
    expect(new FaceOccluder(THREE, { head: false }).object.children).toHaveLength(1);
  });

  it('keeps the head behind the face, so that the face hides what is in front', () => {
    const [cx, cy, cz] = HEAD_SHAPE.centre;
    const [rx, ry, rz] = HEAD_SHAPE.radii;
    for (let i = 0; i < FACE_POINTS; i += 1) {
      const [x, y, z] = canonicalPoint(i);
      const s = 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2;
      if (s <= 0) continue;
      expect(cz + rz * Math.sqrt(s)).toBeLessThan(z - 0.004);
    }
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
  el.emit = jest.fn();
  el.setObject3D = jest.fn((type: string, child: THREE.Object3D) => object.add(child));
  el.removeObject3D = jest.fn();
  return el;
}

function aframeScene() {
  const view = page();
  const sceneEl = entity('a-scene', view.scene);
  sceneEl.sceneEl = sceneEl;
  sceneEl.renderer = view.renderer;
  const cameraEl = entity();
  cameraEl.setAttribute('look-controls', '');
  cameraEl.object3D.position.set(0, 1.6, 0);
  (view.camera as any).el = cameraEl;
  cameraEl.object3D.add(view.camera);
  sceneEl.camera = view.camera;
  sceneEl.append(cameraEl);
  view.stage.append(sceneEl);
  return { ...view, sceneEl, cameraEl };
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

describe('the face components for A-Frame', () => {
  it('registers four components, once, the face session first in every frame', () => {
    const aframe = aframeStandIn();
    registerFaceAFrame(aframe, { mediapipe: FILES, model: 'm.task' });
    registerFaceAFrame(aframe, { mediapipe: FILES, model: 'm.task' });
    expect(Object.keys(aframe.components)).toEqual([...FACE_AFRAME_COMPONENTS]);
    expect(aframe.registerComponent).toHaveBeenCalledTimes(4);
    for (const name of FACE_AFRAME_COMPONENTS.slice(1)) expect(aframe.components[name].after).toEqual(['quar-face']);
  });

  it('makes the face session from the scene\'s renderer, scene and camera, for A-Frame\'s loop, and draws on the face', async () => {
    const aframe = aframeStandIn();
    const mediapipe = standIn(() => FOUND);
    registerFaceAFrame(aframe, { mediapipe: FILES, model: 'm.task', landmarker: mediapipe.factory, delegate: 'cpu' });
    const { sceneEl, cameraEl, camera, stage, scene } = aframeScene();
    const face = component(aframe, 'quar-face', sceneEl, { capture: true });
    const session = await aframeFaceSession(sceneEl);
    expect(session).toBeInstanceOf(FaceSession);
    expect(face.session).toBe(session);
    expect(sceneEl.emit).toHaveBeenCalledWith('quar-ready', { session }, false);
    expect(cameraEl.hasAttribute('look-controls')).toBe(false);
    expect(cameraEl.object3D.position.toArray()).toEqual([0, 0, 0]);
    expect(session.can.photo).toBe(true);
    expect(() => face.tick()).not.toThrow();

    const anchorEl = entity();
    scene.add(anchorEl.object3D);
    anchorEl.sceneEl = sceneEl;
    const anchor = component(aframe, 'quar-face-anchor', anchorEl, { point: 4 });
    const paintEl = entity();
    scene.add(paintEl.object3D);
    paintEl.sceneEl = sceneEl;
    const paint = component(aframe, 'quar-face-paint', paintEl, { blend: 'multiply', opacity: 0.8 });
    const occluderEl = entity();
    scene.add(occluderEl.object3D);
    occluderEl.sceneEl = sceneEl;
    const occluder = component(aframe, 'quar-face-occluder', occluderEl);

    await session.prepare();
    await session.start();
    expect(stage.querySelector('video')).not.toBeNull();
    cameraFrame(100);
    face.tick();
    anchor.tick();
    paint.tick();
    occluder.tick();
    face.tock();
    expect(session.state).toBe('found');
    // The anchor stands on the tip of the nose.
    expect(session.attaches(anchorEl.object3D)).toBe(true);
    face.tick();
    expect(anchorEl.object3D.visible).toBe(true);
    expect(anchorEl.object3D.position.toArray()).toEqual(Array.from((session.face() as Face).points.subarray(12, 15)));
    // The paint multiplies the camera's picture of the face.
    const mesh = paint.mesh as FaceMesh;
    expect(mesh.object.visible).toBe(true);
    const material = mesh.object.material as THREE.MeshBasicMaterial;
    expect(material.blending).toBe(THREE.MultiplyBlending);
    expect(material.premultipliedAlpha).toBe(true);
    expect(material.opacity).toBe(0.8);
    expect(occluder.occluder).toBeInstanceOf(FaceOccluder);

    // The anchor moves to another point when told.
    anchor.data.point = -1;
    anchor.tick();
    face.tick();
    expect(anchorEl.object3D.position.toArray()).toEqual((session.face() as Face).position);
    anchor.remove();
    expect(session.attaches(anchorEl.object3D)).toBe(false);
    paint.remove();
    expect(paint.mesh).toBeNull();

    face.remove();
    expect(session.running).toBe(false);
    void camera;
  });

  it('refuses a scene that has the AR session too', async () => {
    const aframe = aframeStandIn();
    registerFaceAFrame(aframe, { mediapipe: FILES, model: 'm.task', landmarker: standIn(() => FOUND).factory });
    const { sceneEl } = aframeScene();
    sceneEl.setAttribute('quar-ar', '');
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    component(aframe, 'quar-face', sceneEl);
    await expect(aframeFaceSession(sceneEl)).rejects.toThrow(/quar-face or quar-ar/);
    expect(sceneEl.emit).toHaveBeenCalledWith('quar-error', expect.anything(), false);
    expect(error).toHaveBeenCalled();
  });
});
