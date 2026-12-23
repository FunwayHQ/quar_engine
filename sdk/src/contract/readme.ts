/**
 * The examples of `sdk/README.md`, compiled.
 *
 * The README once showed a dozen calls that did not exist. Each example
 * there has its counterpart here, so that `npm run typecheck` fails when
 * the two part ways. Nothing in this file runs, and nothing imports it.
 */

import * as THREE from 'three';
import type * as Engine from '../../../docs/pkg/quar_engine';
import {
  ARSession,
  SurfaceOutlines,
  preferenceFromAddress,
  threadFromAddress,
  serveTracker,
  createTracker6DoF,
  IMUManager,
  LightingManager,
  createThreeLightingCallbacks,
  WorkerBridge,
  DebugOverlay,
  CoordinateUtils,
  checkCompatibility,
  setCameraFieldOfView,
  CameraBackdrop,
  backdropFromAddress,
  onVideoFrame,
  trackFrame,
  FrameGrabber,
} from '../index';
import type { ARHit, ARSurface, ARFrame, ARCapabilities, ARLight, EngineDetails, ARCameraPicture } from '../index';
import { turnedOver, Coaching, COACHING_SETTLE_MS, adviceFor, coachingState } from '../index';
import { FrameRate, SettledAdvice, slowDownAdvice, TOO_FAST_DEG_PER_S, TurnMeter, tooFastFor, watchMotion } from '../index';
import type { CoachingAdvice, CoachingTopic } from '../index';
import { VIDEO_TYPES, canRecord, WAY_UP_KEY } from '../index';
import type { ARPhotoOptions, ARRecording, ARRecordingOptions } from '../index';
import { AFRAME_COMPONENTS, aframeSession, registerAFrame } from '../index';
import type { AFrameLike, EngineModule } from '../index';
import { PointerRay, RoomOccluder, ROOM_EMPTY_AFTER_MS, ROOM_OCCLUDER_ORDER, XRPanel } from '../index';
import type { ARBox, ARKeptThing, ARMesh } from '../index';
import { Gestures, GESTURE_QUIET_MS, GRAB_MARGIN_PX, SIZE_CATCH, SIZE_LEAST, SIZE_MOST } from '../index';
import type { ARSightLine, GestureChange, GestureKind, GestureSizeFrom } from '../index';
import { PictureWay, TargetAnchor } from '../index';
import { DistanceCheck, seenCode } from '../index';
import type { QrReading } from '../index';
import type { ARPointer, PointerRayOptions } from '../index';
import { FaceSession, FaceMesh, FaceOccluder, HEAD_SHAPE, registerFaceAFrame, aframeFaceSession, FACE_AFRAME_COMPONENTS } from '../modules/face';
import type { MediaPipeFiles } from '../modules/face';
import { Hands, HandOccluder, HAND_JOINT_NAMES, HAND_SIZE, registerHandsAFrame, aframeHands, HANDS_AFRAME_COMPONENTS } from '../modules/hands';
import type { Hand, HandJointName, HandsCamera } from '../modules/hands';
import { Sky, SkyLayer, SkyMask, SKY_GLSL, registerSkyAFrame, aframeSky, aframeSkyMask, SKY_AFRAME_COMPONENTS } from '../modules/sky';
import {
  Geo, ASSUMED_PHONE_HEIGHT, distanceBetween, bearingBetween, placeAlong, declination, magneticField, sunPosition,
} from '../modules/geo';
import type { GeoDetails, GeoHere, GeoPlacing, GeoState, GeoHeadingFrom } from '../modules/geo';
import type { SkyDetails, SkyFrame } from '../modules/sky';
import type { ARCameraFrame, BackdropMode, WasmTracker6DoF } from '../index';

declare const wasm: typeof Engine;
declare const canvas: HTMLCanvasElement;
declare const video: HTMLVideoElement;
declare const context: CanvasRenderingContext2D;
declare const threeCamera: THREE.PerspectiveCamera;
declare const frame: ImageData;
declare const captureTime: number;
declare const geometry: THREE.BufferGeometry;
declare const material: THREE.Material;
declare const startButton: HTMLButtonElement;
declare const startError: HTMLElement;
declare const placeButton: HTMLButtonElement;
declare const object3D: THREE.Object3D;
declare const viewWidth: number;
declare const viewHeight: number;
declare const stage: HTMLElement;
declare const marker: THREE.Object3D;
declare const readout: HTMLElement;
declare const hint: HTMLElement;
declare const shutter: HTMLButtonElement;
declare const recordButton: HTMLButtonElement;
declare const preview: HTMLImageElement;
declare const progress: HTMLProgressElement;
declare const AFRAME: AFrameLike;
declare const loadEngine: () => Promise<EngineModule>;
declare const placeMarker: (hit: ARHit) => void;
declare const mediapipe: MediaPipeFiles;
declare const model: string;
declare const sizeLabel: HTMLElement;
declare const chair: THREE.Object3D;
declare const realSizeButton: HTMLButtonElement;
declare const largerButton: HTMLButtonElement;
declare const turnLeftButton: HTMLButtonElement;

/** The README's fingers on a placed thing. */
export function gestures(session: ARSession, scene: THREE.Scene): void {
  const gestures = new Gestures(session); // things that stand on floors and tables
  gestures.onGesture(({ phase, share, caught, sizeFrom }) => {
    if (phase === 'end') return;
    const size = caught ? 'Real size' : `${Math.round(share * 100)}% of real size`;
    sizeLabel.textContent = sizeFrom === 'guess' ? `${size}, a guess` : size;
  });

  placeButton.onclick = () => {
    const hit = session.hitTest();
    if (!hit) return;
    chair.position.fromArray(hit.position); // its origin at its base
    scene.add(chair);
    session.hold(chair);
    gestures.take(chair); // from now on the fingers move, turn and size it
  };
  realSizeButton.onclick = () => gestures.setShare(1);
  // The same without a pinch or a twist, a press at a time (WCAG 2.5.1).
  largerButton.onclick = () => gestures.sizeBy(1.25);
  turnLeftButton.onclick = () => gestures.turnBy(15);

  // What the list and the paragraph after it name.
  const hung = new Gestures(session, { on: 'upright', realScale: 1, guessScale: () => 0.8, least: 0.5, most: 2, gap: 0.01 });
  const stop: () => void = hung.onGesture((change: GestureChange) => {
    const kind: GestureKind = change.kind;
    const from: GestureSizeFrom = change.sizeFrom;
    const along: 'surface' | 'plane' | null = change.along;
    const object: THREE.Object3D = change.object;
    void [kind, from, along, object];
  });
  const now: GestureKind | null = gestures.active;
  const taken: THREE.Object3D | null = gestures.object;
  const share: number = gestures.share;
  gestures.measure();
  gestures.drop();
  hung.detach();
  stop();
  const limits: number[] = [SIZE_LEAST, SIZE_MOST, SIZE_CATCH, GRAB_MARGIN_PX, GESTURE_QUIET_MS];
  // The session's lines of sight.
  const sight: ARSightLine | null = session.lineOfSight(0.5, 0.5);
  const seen: [number, number] | null = session.seenAt([0, 0, -1]);
  const stage: HTMLElement = session.stage;
  void [now, taken, share, limits, sight, seen, stage];
}

export function coaching(session: ARSession): void {
  const coaching = new Coaching(session, { surfaces: 'level', metres: true });
  session.onFrame(() => {
    const advice = coaching.update();
    hint.hidden = !advice;
    if (advice) hint.textContent = advice.words;
  });
  // What the table and the paragraph after it say.
  const advice: CoachingAdvice | null = coaching.advice;
  if (advice) {
    const topic: CoachingTopic = advice.topic;
    const progress: number | null = advice.progress;
    void [topic, progress];
  }
  const topics: CoachingTopic[] = ['tooFast', 'detail', 'slowly', 'lookBack', 'depth', 'surfaces', 'room', 'metres'];
  const settle: number = COACHING_SETTLE_MS.lookBack;
  const turning: number | null = session.turnRate;
  const framesTracked: number | null = session.trackingRate;
  const tooFast: boolean = turning !== null && turning >= tooFastFor(framesTracked);
  const most: number = TOO_FAST_DEG_PER_S;
  void [turning, tooFast, most];
  coaching.options = { depth: false, surfaces: 'upright', words: { lookBack: 'Point the camera back at the picture.' } };
  coaching.options.surfaces = 'any';
  const now: CoachingAdvice | null = adviceFor(coachingState(session), coaching.options);
  void [topics, settle, now];
}

/** The README's page that drives the engine itself, asking to slow down. */
export async function slowingDownWithoutTheSession(): Promise<void> {
  const motion = await watchMotion(); // first thing in the tap's handler
  const settled = new SettledAdvice();
  const tracked = new FrameRate();
  // With each frame the engine has tracked: tracked.add(performance.now());
  function slowDown() {
    // Once a frame: the advice to slow down, or null.
    const now = performance.now();
    const framesPerSecond = tracked.perSecond();
    return settled.settle(slowDownAdvice(motion.turning(now), { framesPerSecond }), now);
  }
  tracked.add(performance.now());
  const advice: CoachingAdvice | null = slowDown();
  const asBefore: CoachingAdvice | null = slowDownAdvice(motion.turning(performance.now()), 'Slower, please.');
  void asBefore;
  // Rates or orientations of the page's own.
  const turns = new TurnMeter();
  turns.addRates(performance.now(), 10, 20, 30);
  turns.addOrientation(performance.now(), [0, 0, 0, 1]);
  const held: number | null = turns.held();
  void [advice, held];
}

export async function theSession(): Promise<void> {
  const stage = document.getElementById('stage')!;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);

  const session = await ARSession.create({
    renderer, scene, camera, stage,
    engine: async () => {
      const engine = await import('../../../docs/pkg/quar_engine');
      await engine.default();
      return engine;
    },
    prefer: preferenceFromAddress(),
  });

  const outlines = new SurfaceOutlines(THREE);
  scene.add(outlines.group);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.1, 32), new THREE.MeshBasicMaterial());
  scene.add(ring);

  session.onFrame(({ tracked }) => {
    if (!tracked) return;
    outlines.update(session.surfaces);
    const hit = session.hitTest();
    ring.visible = hit !== null;
    if (hit) {
      ring.position.fromArray(hit.position);
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3().fromArray(hit.normal));
    }
  });

  startButton.onclick = () => session.start();

  placeButton.onclick = () => {
    const marker = new THREE.Mesh(geometry, material);
    marker.position.copy(ring.position);
    scene.add(marker);
    session.hold(marker);
  };

  session.onEnd(() => {
    // The person left the browser's AR view, or the page called session.end().
  });

  // What the table says of the session.
  const options = {
    renderer, scene, camera, stage, prefer: 'engine' as const, fieldOfView: 70, processingSize: 640,
    cameraPicture: 'wanted' as const, pictureSize: 960,
    engine: await import('../../../docs/pkg/quar_engine'),
    engineWorker: new URL('./tracker-worker.js', location.href), engineThread: threadFromAddress(),
  };
  const another = await ARSession.create(options);
  const webxr: boolean = await ARSession.supportsWebXR();
  const backend: 'engine' | 'webxr' | 'preview' | 'vr' = another.backend;
  const units: 'metres' | 'assumed' = another.units;
  const can: ARCapabilities = another.can;
  const { surfaces, anchors, light, cameraPicture, overlay } = can;
  const tracking: 'starting' | 'tracking' | 'limited' | 'lost' = another.tracking;
  const up: [number, number, number] = another.up;
  const hit: ARHit | null = another.hitTest(0.25, 0.75);
  if (hit) {
    const kind: 'surface' | 'points' | 'beyond' = hit.kind;
    void [kind, hit.position, hit.normal, hit.upright, hit.distance, hit.surface, hit.points];
  }
  const found: ARSurface[] = another.surfaces;
  const floor: ARSurface | null = another.floor;
  for (const surface of found) {
    const label: string | null = surface.label;
    void [surface.id, surface.upright, surface.floor, surface.centre, surface.normal, surface.outline, surface.area, surface.changed, label];
  }
  const held: boolean = another.hold(ring);
  another.release(ring);
  another.releaseAll();
  const holds: boolean = another.holds(ring);
  const everything: THREE.Object3D[] = another.held;
  const located: boolean = another.located(ring);
  const lit: ARLight | null = another.light;
  if (lit) void [lit.direction, lit.intensity, lit.harmonics];
  const details: EngineDetails | null = another.details;
  if (details) {
    const thread: 'page' | 'worker' = details.thread;
    const rate = details.sensorRate;
    if (rate) void [rate.perSecond, rate.longestGap];
    const metric: 'metres' | 'assumed' = details.units;
    void [details.points, details.engineMs, details.fps, details.gyro, details.mapPoints, details.scale, thread, details.tracker?.get_scale(), metric, details.metresWaitingFor, details.metresProgress];
  }
  const picture: ARCameraPicture | null = another.cameraPicture();
  if (picture) {
    const other: ARCameraPicture = turnedOver(picture);
    void [other.data, picture.width, picture.height, picture.fx, picture.fy, picture.cx, picture.cy, picture.position, picture.rotation, picture.orientationKnown, picture.readMs];
  }
  const stops = [
    another.onFrame((frame: ARFrame) => void [frame.time, frame.delta, frame.tracked]),
    another.onEnd(() => undefined),
    another.onReset(() => undefined),
    another.onRescale((factor: number) => void factor),
    another.onSelect(() => undefined),
    another.onError((err: unknown) => console.error(err)),
  ];
  stops.forEach((stop) => stop());
  const running: boolean = another.running;
  const levelled: boolean = another.levelled;
  await another.start();
  await another.end();
  setCameraFieldOfView(70);
  void [webxr, backend, units, surfaces, anchors, light, cameraPicture, overlay, tracking, up, floor, held, holds, everything, located, running, levelled];
}

/** "The engine off the page's main thread": the worker script, and the session given it. */
export async function theTrackerInAWorker(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, stage: HTMLElement): Promise<void> {
  // tracker-worker.js
  const engine = await import('../../../docs/pkg/quar_engine');
  serveTracker(engine.default().then(() => engine));

  const session = await ARSession.create({
    renderer, scene, camera, stage, engine: async () => engine,
    engineWorker: new URL('./tracker-worker.js', location.href),
  });
  void session;
}

/** "Photos and video". */
export async function photosAndVideo(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);
  const engine = wasm;
  const session = await ARSession.create({ renderer, scene, camera, stage, engine, capture: true });

  shutter.onclick = async () => {
    const photo = await session.photo();
    preview.src = URL.createObjectURL(photo);
  };

  recordButton.onclick = async () => {
    if (!session.recording) {
      session.record();
      return;
    }
    const video = await session.recording.stop();
    await navigator.share?.({ files: [new File([video], 'ar.mp4', { type: video.type })] });
  };

  // What the paragraphs after it say.
  const photoOptions: ARPhotoOptions = { longest: 1920, type: 'image/jpeg', quality: 0.92 };
  const videoOptions: ARRecordingOptions = { longest: 1280, frameRate: 30, bitsPerSecond: 4_000_000, type: VIDEO_TYPES[0] };
  const recording: ARRecording = session.record(videoOptions);
  const seconds: number = recording.seconds;
  const going: boolean = recording.recording;
  const type: string = recording.type;
  const can: boolean = session.can.photo && session.can.video && canRecord();
  const key: string = WAY_UP_KEY;
  void [session.photo(photoOptions), seconds, going, type, can, key];
}

/** "Headsets". */
export function headsets(session: ARSession, scene: THREE.Scene): void {
  const ray = new PointerRay(THREE);
  scene.add(ray.object);
  session.onFrame(() => ray.update(session));
  session.onSelect(() => {
    if (session.can.overlay) return;
    const hit = session.hitTest();
    if (hit) placeMarker(hit);
  });

  // What the table says.
  const pointer: ARPointer | null = session.pointer();
  const hand: 'left' | 'right' | 'none' | undefined = pointer?.hand;
  const options: PointerRayOptions = { colour: 0xffffff, opacity: 0.65, reach: 3, thickness: 0.003 };
  const aside: ARHit | null = session.hitTest(0.25);
  ray.dispose();
  void [hand, options, aside, pointer?.origin, pointer?.direction];
}

/** "The page's controls in the view". */
export function panelInTheView(session: ARSession, scene: THREE.Scene): void {
  const panel = new XRPanel(THREE, session, { from: '.hint, .actions, [data-xr-panel]' });
  scene.add(panel.object);

  // What the text and the tables say.
  const worldSpace: boolean = session.can.worldSpace;
  const pointers: ARPointer[] = session.pointers();
  const id: number | undefined = pointers[0]?.id;
  const met: number | null = pointers[0] ? session.metAlong(pointers[0]) : null;
  const stop = session.takePresses({ pressStart: () => false, pressEnd: () => undefined });
  stop();
  panel.pinned = true;
  panel.folded = false;
  const shown: boolean = panel.shown;
  panel.dispose();
  void [worldSpace, id, met, shown];
}

/** "The headset's own room". */
export function theHeadsetsOwnRoom(session: ARSession, scene: THREE.Scene, setUpButton: HTMLButtonElement): void {
  const room = new RoomOccluder(THREE); // real things hide yours
  scene.add(room.object);
  session.onFrame(() => room.update(session));

  setUpButton.onclick = () => session.setUpRoom();
  session.onFrame(() => {
    setUpButton.hidden = !(session.can.roomSetup && session.roomEmpty);
  });

  // What the text says.
  const meshes: ARMesh[] = session.meshes();
  const first = meshes[0];
  const box: ARBox | null = first ? first.box : null;
  const label: string | null = first ? first.label : null;
  const fields = first ? [first.id, first.room, first.position, first.rotation, first.vertices, first.indices, first.changed] : [];
  const can: boolean[] = [session.can.meshes, session.can.roomSetup, session.can.keep];
  room.push = 0.04;
  const order: number = ROOM_OCCLUDER_ORDER;
  const after: number = ROOM_EMPTY_AFTER_MS;
  void [box?.centre, box?.rotation, box?.size, label, fields, can, order, after, room.pieces];
}

/** "Kept between visits". */
export async function keptBetweenVisits(session: ARSession, chair: THREE.Object3D): Promise<void> {
  // Placed: kept for next time, with its colour.
  session.hold(chair);
  if (session.can.keep) session.keep(chair, 'chair', { colour: 'teal' });

  // The next visit, once the session runs.
  const kept = session.keptThings().find((thing) => thing.name === 'chair');
  if (kept && (await session.bringBack(chair, 'chair'))) {
    chair.visible = false; // until the browser finds it in the room
    session.onFrame(() => {
      chair.visible = session.located(chair);
    });
  }

  // Moved away for good.
  await session.forget('chair');

  // What the text says.
  const things: ARKeptThing[] = session.keptThings();
  const changed: boolean = session.setKeptData('chair', { colour: 'sage' });
  void [things, changed];
}

/** "At a desk: the made-up room". */
export async function atADesk(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, stage: HTMLElement): Promise<void> {
  const session = await ARSession.create({
    renderer, scene, camera, stage,
    prefer: 'preview', // or preferenceFromAddress(), with ?tracking=preview
  });
  const backend: 'preview' | 'engine' | 'webxr' | 'vr' = session.backend;
  void backend;
}

/** "In VR: the made-up room all round". */
export async function inVR(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, stage: HTMLElement): Promise<void> {
  const inVR = await ARSession.supportsVR(); // say "Start in VR" before the tap
  const session = await ARSession.create({
    renderer, scene, camera, stage,
    prefer: 'vr', // or 'auto': VR by itself where the browser has no AR
  });
  const transient: boolean | undefined = session.pointer()?.transient;
  void [inVR, transient];
}

/** "A-Frame". */
export async function aframe(): Promise<void> {
  registerAFrame(AFRAME, { engine: loadEngine, prefer: preferenceFromAddress() });

  const sceneEl = document.querySelector('a-scene')!;
  const session = await aframeSession(sceneEl);
  startButton.onclick = () => session.start();

  placeButton.onclick = () => {
    const hit = session.hitTest();
    if (!hit) return;
    const box = document.createElement('a-box');
    box.setAttribute('position', hit.position.join(' '));
    box.setAttribute('quar-hold', '');
    sceneEl.appendChild(box);
  };

  // What the table and the paragraphs after it say.
  const names: readonly string[] = AFRAME_COMPONENTS;
  const paged = await ARSession.create({ renderer: {} as THREE.WebGLRenderer, scene: new THREE.Scene(), camera: threeCamera, stage, loop: 'page' });
  const drawn: boolean = paged.beforeDraw(performance.now(), null);
  paged.afterDraw(performance.now());
  void [names, drawn];
}

export async function theCameraPicture(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);
  const engine = wasm;

  const session = await ARSession.create({ renderer, scene, camera, stage, engine, cameraPicture: 'needed' });
  const detector = new engine.QrDetectorHandle();
  detector.set_qr_size(0.05);

  session.onFrame(({ tracked }) => {
    const picture = tracked ? session.cameraPicture() : null;
    if (!picture) return;
    detector.set_intrinsics(picture.fx, picture.fy, picture.cx, picture.cy);
    const code = (detector.detect(picture.data, picture.width, picture.height) ?? []).find((c: { has_pose: boolean; decoded: boolean }) => c.has_pose && c.decoded);
    if (!code) return;
    const seen = new THREE.Vector3(code.pose_tx, -code.pose_ty, -code.pose_tz);
    seen.applyQuaternion(new THREE.Quaternion().fromArray(picture.rotation));
    marker.position.fromArray(picture.position).add(seen);
  });
}

export async function thingsOfKnownSize(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);
  const engine = wasm;
  const session = await ARSession.create({ renderer, scene, camera, stage, engine, cameraPicture: 'needed' });
  const detector = new engine.QrDetectorHandle();

  const anchor = new TargetAnchor();
  const way = new PictureWay();
  function afresh() {
    anchor.knowScale(session.units === 'metres' ? 1 : null);
    anchor.forget();
  }
  startButton.addEventListener('click', async () => {
    await session.start();
    afresh();
  });
  session.onReset(afresh);
  session.onRescale((factor) => anchor.rescaled(factor));

  session.onFrame(({ tracked }) => {
    const picture = tracked ? session.cameraPicture() : null;
    if (!picture) return;
    const { seen, turned } = way.look(picture);
    detector.set_intrinsics(picture.fx, picture.fy, picture.cx, picture.cy);
    const code = (detector.detect(seen.data, seen.width, seen.height) ?? [])
      .find((c: { has_pose: boolean; decoded: boolean }) => c.has_pose && c.decoded);
    way.found(picture, turned, Boolean(code));
    if (!code) return;
    anchor.see(
      picture.position,
      picture.rotation,
      [code.pose_tx, -code.pose_ty, -code.pose_tz],
      [code.pose_qx, -code.pose_qy, -code.pose_qz, code.pose_qw],
    );
    marker.position.fromArray(anchor.position!);
    marker.quaternion.fromArray(anchor.rotation!);
    marker.scale.setScalar(anchor.units());
  });
}

export async function checkingDistances(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);
  const engine = wasm;
  const session = await ARSession.create({ renderer, scene, camera, stage, engine, cameraPicture: 'needed' });
  const detector = new engine.QrDetectorHandle();

  detector.set_qr_size(1);
  const check = new DistanceCheck({ least: 30 });
  session.onRescale(() => check.rescaled());
  session.onReset(() => check.forget());

  session.onFrame(({ tracked }) => {
    const picture = tracked ? session.cameraPicture() : null;
    if (!picture) return;
    detector.set_intrinsics(picture.fx, picture.fy, picture.cx, picture.cy);
    const codes: QrReading[] = detector.detect(picture.data, picture.width, picture.height) ?? [];
    const reading = codes.find((c) => c.decoded && c.has_pose);
    const seen = reading ? seenCode(reading) : null;
    if (seen) check.see(picture, seen);
    const { byWidth, byDistance } = check.measure(0.14);
    if (byWidth !== null && byDistance !== null && session.units === 'metres') {
      readout.textContent = `${(byWidth * 14).toFixed(1)} cm wide, distances ${byDistance.toFixed(3)} m to a metre`;
    }
  });
}

export function theTrackerByItself(): void {
  const tracker = createTracker6DoF(wasm, { width: 640, height: 360 });

  window.addEventListener('devicemotion', (event) => {
    const r = event.rotationRate;
    if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) {
      tracker.pushRotationRate(event.timeStamp, r.alpha, r.beta, r.gamma, screen.orientation.angle);
    }
    const a = event.acceleration;
    const g = event.accelerationIncludingGravity;
    tracker.pushAcceleration(
      event.timeStamp,
      a?.x ?? NaN, a?.y ?? NaN, a?.z ?? NaN,
      g?.x ?? NaN, g?.y ?? NaN, g?.z ?? NaN,
      screen.orientation.angle,
    );
  });

  window.addEventListener('deviceorientation', (event) => {
    tracker.pushOrientation(event.timeStamp, event.alpha, event.beta, event.gamma, screen.orientation.angle);
  });

  video.requestVideoFrameCallback((now, metadata) => {
    context.drawImage(video, 0, 0, 640, 360);
    const picture = context.getImageData(0, 0, 640, 360);
    const pose = tracker.processFrame(picture, metadata.captureTime ?? now);
    if (pose) tracker.applyToCamera(threeCamera, pose);

    const landing = tracker.hitTestForThreeJS(640 / 2, 360 / 2);
    if (landing) {
      object3D.position.fromArray(landing.position);
      object3D.visible = true;
    }
  });

  for (const surface of tracker.getSurfacesForThreeJS()) {
    const kind = surface.upright ? 'upright' : surface.floor ? 'the floor' : 'level';
    console.log(surface.id, kind, surface.outline.length / 3, 'corners');
  }

  const placed = object3D.clone();
  const turned = placed.quaternion.clone();
  const { x, y, z } = placed.position;
  const anchor = tracker.placeAnchorForThreeJS([x, y, z]);

  const kept = anchor === null ? null : tracker.getAnchorForThreeJS(anchor);
  if (kept) {
    placed.position.fromArray(kept.position);
    placed.quaternion.fromArray(kept.rotation).multiply(turned);
  }

  // What the table says an anchor holds.
  if (kept) {
    const where: [number, number, number] = kept.position;
    const turn: [number, number, number, number] = kept.rotation;
    const located: boolean = kept.located;
    const larger: number = kept.scale;
    void [where, turn, located, larger];
  }

  // What the table says a surface and a landing hold.
  const [surface] = tracker.getSurfaces();
  const held: [number, boolean, boolean, number[], number[], number[], number, number, number, number, number[]] = [
    surface.id, surface.upright, surface.floor, surface.centre, surface.normal, surface.outline,
    surface.area, surface.points, surface.thickness, surface.changed, surface.took_over,
  ];
  const landed = tracker.hitTest(320, 180);
  if (landed) {
    const kind: 'surface' | 'points' | 'beyond' = landed.kind;
    const on: number | null = landed.surface;
    void [kind, on, landed.position, landed.normal, landed.distance, landed.upright, landed.points];
  }
  void held;

  // The members the README's table lists.
  const units: 'assumed' | 'metres' = tracker.units;
  const waiting: 'readings' | 'times' | 'motion' | 'tracking' | null = tracker.metresWaitingFor;
  const metresPerUnit: number | null = tracker.metresPerUnit;
  const members = [
    tracker.pushAcceleration(0, 0.1, NaN, 0, 0, -9.8, 0, 0),
    units,
    waiting,
    tracker.metresProgress,
    metresPerUnit,
    tracker.gyroStatus,
    tracker.gyroAgreement,
    tracker.gyroDelayMs,
    tracker.gyroAxisOrder,
    tracker.gyroReading,
    tracker.setGyroReading({ axisOrder: 'webkit', delayMs: 38 }),
    tracker.frameReport(),
    tracker.sceneDistance,
    tracker.smoothing,
    tracker.fieldOfView,
    tracker.setFieldOfView(70),
    tracker.setIntrinsics(457, 457, 320, 180),
    tracker.getMapPoints(),
    tracker.getMapPointsForThreeJS(),
    tracker.getSettledMapPoints(),
    tracker.getSettledMapPointsForThreeJS(),
    tracker.getMapPointCount(),
    tracker.clearMapPoints(),
    tracker.pushOrientation(0, null, 80, 0, 0),
    tracker.up,
    tracker.getUpForThreeJS(),
    tracker.upSource,
    tracker.setUp(0, -1, 0),
    tracker.getSurfaces(),
    tracker.getSurfacesForThreeJS(),
    tracker.getSurfaceCount(),
    tracker.hitTest(320, 180),
    tracker.hitTestForThreeJS(320, 180),
    tracker.hitTestRay([0, 0, 0], [0, 0.5, 1]),
    tracker.placeAnchor([0, 1.2, 2]),
    tracker.placeAnchorForThreeJS([0, -1.2, -2]),
    tracker.getAnchor(0),
    tracker.getAnchorForThreeJS(0),
    tracker.removeAnchor(0),
    tracker.getAnchorCount(),
    tracker.getStats(),
    tracker.confidence,
    tracker.getTrackedPointCount(),
    tracker.getPoseForThreeJS(),
    tracker.reset(),
    tracker.destroy(),
  ];
  void members;
}

export async function theMotionSensors(): Promise<void> {
  const tracker = createTracker6DoF(wasm, { width: 640, height: 360 });
  const imu = new IMUManager({ sampleRate: 60, enableFiltering: true });

  if (await imu.requestPermission()) {
    await imu.start();
  }

  const stopFeed = imu.feedTracker(tracker);

  imu.onReading((reading) => {
    console.log(reading.rotationRate, reading.accelerationIncludingGravity);
  });

  const order = tracker.gyroAxisOrder;
  if (order) imu.setAxisOrder(order);
  stopFeed();

  // The members the README lists for the orientation sensor.
  const stopListening = imu.onRawOrientation((raw) => {
    tracker.pushOrientation(raw.timeMs, raw.alpha, raw.beta, raw.gamma, raw.screenAngle);
  });
  stopListening();
  const stopAcceleration = imu.onRawAcceleration((raw) => {
    tracker.pushAcceleration(raw.timeMs, raw.x, raw.y, raw.z, raw.gx, raw.gy, raw.gz, raw.screenAngle);
  });
  stopAcceleration();
}

export function lighting(scene: THREE.Scene): void {
  const manager = new LightingManager(createThreeLightingCallbacks(THREE), {
    smoothing: 0.8,
    minConfidence: 0.3,
  });
  manager.init(wasm);
  scene.add(manager.ambientLight as THREE.Light, manager.directionalLight as THREE.Light);
  manager.update(frame);
}

export async function theWorker(imu: IMUManager): Promise<void> {
  const bridge = new WorkerBridge({
    wasmPath: new URL('./pkg/quar_engine.js', location.href).href,
    width: 640,
    height: 360,
    workerConfig: { fieldOfView: 70, smoothing: 0 },
  });
  bridge.onPose(({ pose, trackedPoints, gyroStatus }) => {
    void [pose, trackedPoints, gyroStatus];
  });
  await bridge.init();

  const stopFeed = imu.feedTracker(bridge);
  bridge.submitFrame(frame, captureTime);
  bridge.updateConfig({ sceneDistance: 2 });
  stopFeed();
}

export function debugging(tracker: ReturnType<typeof createTracker6DoF>): void {
  const overlay = new DebugOverlay({ showFPS: true, showStats: true, showSurfaces: true });
  overlay.setTracker(tracker);
  overlay.setSurfaceCount(() => tracker.getSurfaceCount());
  document.body.appendChild(overlay.element);
  overlay.startAutoUpdate();
}

export function utilities(): void {
  const position = CoordinateUtils.cvToThreePosition({ x: 1, y: 2, z: 3 });
  const fovY = CoordinateUtils.coverFieldOfViewY(640, 360, viewWidth, viewHeight, 70);
  void [position, fovY];

  const { supported, camera, wasm: hasWasm, imu, worker, sharedBuffer } = checkCompatibility();
  void [supported, camera, hasWasm, imu, worker, sharedBuffer];
}

/** "Faces: an optional module". */
export async function theFaceModule(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(63, 1, 0.01, 20);

  const session = await FaceSession.create({
    THREE, renderer, scene, camera, stage,
    mediapipe: {
      bundle: 'mediapipe/vision_bundle.js',
      loader: 'mediapipe/vision_wasm_internal.js',
      wasm: 'mediapipe/vision_wasm_internal.wasm',
    },
    model: 'models/face_landmarker-float16-1.task',
    capture: true,
  });

  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(0.012),
    new THREE.MeshBasicMaterial({ color: 'red' }),
  );
  scene.add(nose);
  session.attach(nose, { point: 4 });

  const makeup = new THREE.TextureLoader().load('makeup.png');
  makeup.colorSpace = THREE.SRGBColorSpace;
  const paint = new FaceMesh(THREE, {
    material: new THREE.MeshBasicMaterial({ map: makeup, transparent: true }),
  });
  scene.add(paint.object);

  const hider = new FaceOccluder(THREE);
  scene.add(hider.object);

  session.onFrame(({ faces }) => {
    const face = faces[0] ?? null;
    paint.update(face);
    hider.update(face);
    if (face) nose.scale.setScalar(1 + face.expressions.jawOpen);
  });

  session.onLoading(({ share }) => {
    progress.value = share ?? 0;
  });

  startButton.onclick = () => session.start();

  // What the paragraphs after it say.
  const { stage: loadingStage, received, total, share } = session.loading;
  const sized = await FaceSession.create({ THREE, renderer, scene, camera, mediapipe: { ...mediapipe, wasmSize: 11153617 }, model, modelSize: 3758596 });
  void [loadingStage === 'fetching' || loadingStage === 'starting' || loadingStage === 'ready' || loadingStage === 'failed', received, total, share, sized];
  const first = session.face(0);
  void [first?.position, first?.rotation, first?.points, first?.landmarks, first?.expressions.browInnerUp];
  const mirrored: boolean = session.mirrored;
  const photo: Promise<Blob> = session.photo();
  const recording = session.can.video ? session.record() : null;
  const { delegate, modelMs, fps } = session.details;
  const paged = await FaceSession.create({ THREE, renderer, scene, camera, mediapipe, model, loop: 'page', delegate: 'auto', mirror: true });
  const drawn: boolean = paged.beforeDraw(performance.now());
  paged.afterDraw(performance.now());
  const covered = new FaceMesh(THREE, { closeEyes: true, closeMouth: true, lift: 0.003 });
  const faceOnly = new FaceOccluder(THREE, { head: false });
  void [mirrored, photo, recording, delegate, modelMs, fps, drawn, covered, faceOnly, HEAD_SHAPE.radii];
}

/** "Faces: an optional module", in A-Frame. */
export async function theFaceModuleInAFrame(): Promise<void> {
  registerFaceAFrame(AFRAME, { mediapipe, model });

  const faceSession = await aframeFaceSession(document.querySelector('a-scene')!);
  startButton.onclick = () => faceSession.start();

  const names: readonly string[] = FACE_AFRAME_COMPONENTS;
  void names;
}

/** "Hands: an optional module". */
export async function theHandsModule(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);

  const session = await ARSession.create({
    renderer, scene, camera, stage, engine: loadEngine,
    cameraPicture: 'needed',
    pictureSize: 640,
  });

  const hands = await Hands.create({
    session,
    mediapipe: {
      bundle: 'mediapipe/vision_bundle.js',
      loader: 'mediapipe/vision_wasm_internal.js',
      wasm: 'mediapipe/vision_wasm_internal.wasm',
    },
    model: 'models/hand_landmarker-float16-1.task',
  });

  const tip = new THREE.Mesh(
    new THREE.SphereGeometry(0.008),
    new THREE.MeshStandardMaterial({ color: 'gold' }),
  );
  scene.add(tip);
  hands.attach(tip, { hand: 'any', at: 'indexTip' });

  const hider = new HandOccluder(THREE);
  scene.add(hider.object);

  hands.onFrame(({ hands: found }) => {
    const hand = found[0] ?? null;
    hider.update(hand);
    tip.scale.setScalar(hand && hand.pinch < 0.02 ? 2 : 1);
  });

  startButton.onclick = () => session.start();

  // What the paragraphs after it say.
  const front = await FaceSession.create({ THREE, renderer, scene, camera, stage, faces: 0 });
  const both = await Hands.create({ session: [session, front], mediapipe, model, modelSize: 7819105, hands: 2, smoothing: 0.5, delegate: 'auto' });
  const cameras: HandsCamera[] = [session, front];
  const frames: Array<ARCameraFrame | null> = [session.cameraFrame(), front.cameraFrame()];
  const left: Hand | null = both.hand('left');
  if (left) {
    const side: 'left' | 'right' = left.side;
    void [side, left.sideScore, left.joints, left.wrist.position, left.wrist.rotation, left.palm.position, left.palm.rotation];
    void [left.distance, left.openness, left.pinch, left.landmarks, left.worldLandmarks, left.id];
  }
  const names: readonly HandJointName[] = HAND_JOINT_NAMES;
  both.attach(object3D, { hand: 'right', at: 'wrist' });
  both.attach(object3D, { hand: 'left', at: 4 });
  const roomier = new HandOccluder(THREE, { grow: 0.002, forearm: 0 });
  const { delegate, modelMs, looksPerSecond, found } = both.details;
  const { stage: loadingStage, share } = both.loading;
  both.onLoading(({ received, total }) => void [received, total]);
  both.close();
  void [cameras, frames, names, HAND_SIZE, roomier, delegate, modelMs, looksPerSecond, found, loadingStage, share];
}

/** "Hands: an optional module", in A-Frame. */
export async function theHandsModuleInAFrame(): Promise<void> {
  registerAFrame(AFRAME, { engine: loadEngine, cameraPicture: 'needed' });
  registerHandsAFrame(AFRAME, { mediapipe, model });

  const found = await aframeHands(document.querySelector('a-scene')!);
  found.onFrame(({ hands }) => console.log(hands.length, 'hands'));

  const names: readonly string[] = HANDS_AFRAME_COMPONENTS;
  void names;
}

/** "The sky: an optional module". */
export async function theSkyModule(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 1000);

  const session = await ARSession.create({
    renderer, scene, camera, stage, engine: loadEngine,
    cameraPicture: 'needed',
    pictureSize: 384,
  });

  const sky = await Sky.create({
    session,
    mediapipe: {
      bundle: 'mediapipe/vision_bundle.js',
      loader: 'mediapipe/vision_wasm_internal.js',
      wasm: 'mediapipe/vision_wasm_internal.wasm',
    },
    model: 'models/sky_segmenter-8thwall-float16-1.tflite',
  });
  const mask = new SkyMask(THREE, sky);

  const night = new SkyLayer(THREE, mask, {
    fragment: `
      vec4 skyColour(vec3 d) {
        return vec4(mix(vec3(0.1, 0.1, 0.3), vec3(0.0, 0.0, 0.1), d.y), 1.0);
      }
      vec4 groundColour(vec3 d, float ground) {
        return vec4(0.0, 0.0, 0.02, 0.5);
      }`,
  });
  scene.add(night.object);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(25),
    new THREE.MeshBasicMaterial({ color: '#f2ecdc' }),
  );
  moon.position.set(0, 171, -470);
  mask.apply(moon.material);
  scene.add(moon);

  startButton.onclick = () => session.start();

  // What the paragraphs after it say.
  const front = await FaceSession.create({ THREE, renderer, scene, camera, stage, faces: 0 });
  const either = await Sky.create({ session: [session, front], mediapipe, model, modelSize: 2528624, delegate: 'auto', smoothing: 0.5, every: 100 });
  const ready: boolean = either.ready;
  const share: number = either.share;
  const there: number | null = either.skyAt([0, 1, 0]);
  either.onFrame((frame: SkyFrame) => void [frame.looked, frame.share, frame.time]);
  const { delegate, modelMs, looksPerSecond, turn }: SkyDetails = either.details;
  const { stage: loadingStage } = either.loading;
  either.onLoading(({ received, total }) => void [received, total]);
  either.onError((err) => console.warn(err));
  either.forget();
  const harder = new SkyMask(THREE, either, { edges: [0.45, 0.55] });
  const glsl: string = harder.glsl === SKY_GLSL ? SKY_GLSL : '';
  const timed = new SkyLayer(THREE, harder, {
    fragment: 'uniform float uTime; vec4 skyColour(vec3 d) { return vec4(vec3(0.5 + 0.5 * sin(uTime)), 1.0); }',
    uniforms: { uTime: { value: 0 } },
  });
  const objects: THREE.Object3D[] = [timed.object];
  timed.material.uniforms.uTime.value = 1;
  timed.dispose();
  harder.dispose();
  either.close();
  void [ready, share, there, delegate, modelMs, looksPerSecond, turn, loadingStage, glsl, objects];
}

/** "The sky: an optional module", in A-Frame. */
export async function theSkyModuleInAFrame(): Promise<void> {
  registerAFrame(AFRAME, { engine: loadEngine, cameraPicture: 'needed' });
  registerSkyAFrame(AFRAME, { mediapipe, model });

  const found = await aframeSky(document.querySelector('a-scene')!);
  found.onFrame(({ share }) => console.log(Math.round(share * 100), '% sky'));

  const sceneMask: SkyMask = await aframeSkyMask(document.querySelector('a-scene')!);
  const names: readonly string[] = SKY_AFRAME_COMPONENTS;
  void [sceneMask, names];
}

/** "The camera's picture, drawn in step", in a page that drives the engine itself. */
export function theCameraPictureInStep(
  tracker: WasmTracker6DoF,
  grabber: FrameGrabber,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): void {
  const backdrop = new CameraBackdrop();
  if (backdrop.works) video.after(backdrop.canvas);

  onVideoFrame(video, (at, metadata) => {
    const taken = backdrop.take(video); // the frame the tracker is given
    const pose = trackFrame(tracker, grabber.grab(), at, metadata);
    if (pose) {
      const [x, y, z, w] = pose.rotation;
      const [tx, ty, tz] = pose.translation;
      camera.quaternion.set(x, -y, -z, w);
      camera.position.set(tx, -ty, -tz);
    }
    backdrop.show(taken); // drawn from the next frame drawn on
  });

  renderer.setAnimationLoop(() => {
    backdrop.draw(); // first, in the same frame as the scene
    renderer.render(scene, camera);
  });

  const mode: BackdropMode | undefined = backdropFromAddress();
  const session = null as unknown as ARSession;
  const shown: BackdropMode | undefined = session.details?.backdrop;
  void ARSession.create({ renderer, scene, camera, stage, engine: loadEngine, backdrop: mode ?? 'frame' });
  void shown;
}

/** "Places on a map: an optional module". */
export async function placesOnAMap(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);

  const session = await ARSession.create({
    renderer, scene, camera, stage, engine: loadEngine,
    phoneHeight: 1.4,
  });

  const geo = await Geo.create({
    session,
    standIn: { latitude: 51.47787, longitude: -0.00147, heading: 25 },
  });

  const flag = new THREE.Mesh(
    new THREE.ConeGeometry(0.1, 0.4),
    new THREE.MeshStandardMaterial({ color: '#9a4fd8' }),
  );
  scene.add(flag);
  geo.place(flag, { latitude: 51.4779, longitude: -0.0015, above: 0.2 });

  startButton.onclick = async () => {
    const started = session.start();
    geo.start();
    try {
      await started;
    } catch (err) {
      geo.stop();
      startError.textContent = (err as Error).message;
    }
  };

  session.onFrame(() => {
    if (!geo.ready) return;
    const north = geo.north;
    const far = geo.distanceTo({ latitude: 51.4779, longitude: -0.0015 });
    console.log(north, far);
  });

  // What the paragraphs after it say.
  const state: GeoState = geo.state;
  const stopChanges = geo.onChange(() => undefined);
  const here: GeoHere | null = geo.here;
  const turn = geo.northTurn;
  if (turn) flag.quaternion.fromArray(turn);
  const facing: number | null = geo.worldHeading ?? geo.heading;
  const east = geo.directionOf(90);
  const bearing: number | null = geo.bearingOf([1, 0, 0]);
  const spreads = [geo.headingSpread, geo.placeSpread, geo.metresPerUnit];
  const from: GeoHeadingFrom = geo.headingFrom;
  const there = geo.toWorld({ latitude: 51.4779, longitude: -0.0015 }, { above: 1 });
  const back = geo.toPlace([0, -1.4, -2]);
  const way = [geo.bearingTo({ latitude: 40.7128, longitude: -74.006 }), geo.directionTo({ latitude: 40.7128, longitude: -74.006 })];
  const placing: GeoPlacing = geo.place(new THREE.Group(), { latitude: 51.478, longitude: -0.0014, whenUnknown: 'stay' });
  placing.moveTo({ latitude: 51.4781, longitude: -0.0014 }, 0.5);
  placing.remove();
  const { compassOverruled, walked, fixesKept }: GeoDetails = geo.details;
  const eased = await Geo.create({ session, ease: 0.3 });
  eased.stop();
  eased.close();
  stopChanges();
  const greatCircle = [
    distanceBetween({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }),
    bearingBetween({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 }),
    placeAlong({ latitude: 0, longitude: 0 }, 90, 1000).latitude,
    declination(51.5, 0, new Date()),
    magneticField(51.5, 0).declination,
    sunPosition(51.5, 0, new Date()).elevation,
    ASSUMED_PHONE_HEIGHT,
  ];
  void [state, here, facing, east, bearing, spreads, from, there, back, way, compassOverruled, walked, fixesKept, greatCircle];
}
