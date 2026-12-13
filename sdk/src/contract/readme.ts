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
  QuarEngine,
  createTracker6DoF,
  ARSession,
  IMUManager,
  HitTester,
  AnchorManager,
  createARSceneFactory,
  CameraManager,
  FrameCapture,
  ResolutionPresets,
  LightingManager,
  createThreeLightingCallbacks,
  WorkerBridge,
  DebugOverlay,
  CoordinateUtils,
  checkCompatibility,
} from '../index';

declare const wasm: typeof Engine;
declare const canvas: HTMLCanvasElement;
declare const video: HTMLVideoElement;
declare const context: CanvasRenderingContext2D;
declare const threeCamera: THREE.PerspectiveCamera;
declare const frame: ImageData;
declare const captureTime: number;
declare const geometry: THREE.BufferGeometry;
declare const material: THREE.Material;
declare const object3D: THREE.Object3D;
declare const viewWidth: number;
declare const viewHeight: number;

export async function theWholeThing(): Promise<void> {
  const engine = await QuarEngine.init({
    canvas,
    wasmUrl: new URL('./pkg/quar_engine.js', location.href),
    camera: { facing: 'environment', resolution: 'hd' },
    tracking: { enableIMU: true, fieldOfView: 70, sceneDistance: 1.5 },
  });

  if (engine.getLoadError()) {
    console.warn(engine.getLoadError()!.message);
  }

  engine.connectCamera(threeCamera);

  engine.on('pose', (pose) => {
    console.log(pose.x, pose.y, pose.z, pose.qx, pose.qy, pose.qz, pose.qw);
  });
  engine.start();

  console.log(engine.getTracker()?.gyroStatus);
}

export function theTrackerByItself(): void {
  const tracker = createTracker6DoF(wasm, { width: 640, height: 360 });

  window.addEventListener('devicemotion', (event) => {
    const r = event.rotationRate;
    if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) {
      tracker.pushRotationRate(event.timeStamp, r.alpha, r.beta, r.gamma, screen.orientation.angle);
    }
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
    void [where, turn, located];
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
  const members = [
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

export async function withThreeJs(): Promise<void> {
  const { scene, camera, renderer, arContent } = createARSceneFactory(THREE)({ canvas });
  void arContent;

  const session = new ARSession();
  session.setCamera(camera);
  session.setTracker(createTracker6DoF(wasm, { width: 640, height: 360 }));
  session.setHitTester(new HitTester(new wasm.PlaneDetectorHandle()));

  const imu = new IMUManager({ autoCalibrate: false });
  if (await imu.requestPermission()) {
    await imu.start();
    session.setIMU(imu);
  }

  session.on('trackingLost', () => console.log('lost'));
  session.start();

  const pose = session.update(frame, captureTime);
  void pose;
  const hit = session.hitTestCenter();
  if (hit) session.createAnchor(hit).attach(new THREE.Mesh(geometry, material));
  renderer.render(scene, camera);
}

export async function theCamera(): Promise<void> {
  const cameraManager = new CameraManager();
  await cameraManager.init({
    facingMode: 'environment',
    resolution: ResolutionPresets.hd,
    frameRate: 30,
  });

  const element = cameraManager.getVideoElement();
  const picture = cameraManager.getFrame();
  const grey = new FrameCapture().toGrayscale(picture);
  void [element, grey, ResolutionPresets.vga, ResolutionPresets.fhd];
}

export function hitTestingAndAnchors(): void {
  const tracker = createTracker6DoF(wasm, { width: 640, height: 360 });
  const hitTester = new HitTester(new wasm.PlaneDetectorHandle());
  hitTester.updatePlanes(tracker.getSettledMapPointsForThreeJS());

  const hit = hitTester.hitTest(0.5, 0.5, threeCamera, { planeType: 'horizontal' });

  const anchors = new AnchorManager();
  if (hit) {
    const anchor = anchors.createFromHitTest(hit);
    anchor.attach(object3D);
  }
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

export function debugging(tracker: ReturnType<typeof createTracker6DoF>, hitTester: HitTester): void {
  const overlay = new DebugOverlay({ showFPS: true, showStats: true, showPlanes: true });
  overlay.setTracker(tracker);
  overlay.setHitTester(hitTester);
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
