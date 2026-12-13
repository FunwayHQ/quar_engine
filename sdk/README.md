# QUAR SDK

TypeScript wrappers around the [QUAR Engine](../README.md), with helpers for
Three.js: the camera, the 6DoF tracker with the phone's gyroscope, hit
testing, anchors, lighting, and a worker pipeline.

The package is **not published on npm**. It is built from this repository,
and it does not contain the engine itself: the engine is a WebAssembly module
built separately, and the SDK is told where it is.

The demos on the [project site](https://funwayhq.github.io/quar_engine/) do
not use this SDK; they call the engine directly through a small helper
script. The SDK is for applications written in TypeScript.

## Building

```bash
# The engine: writes quar_engine.js and quar_engine_bg.wasm
wasm-pack build --target web --release --out-dir pkg

# The SDK: writes dist/quar-sdk.esm.js, dist/quar-sdk.cjs and dist/quar-sdk.d.ts
cd sdk
npm install
npm run build
```

Checks: `npm test` (Jest), `npm run typecheck`, `npm run lint`. The type
check includes `src/contract/`, which holds the SDK's idea of the engine's
interface against the declarations the engine build writes
(`docs/pkg/quar_engine.d.ts`), and compiles the examples in this file.

## Four things to know first

- **Axes.** The engine speaks computer vision axes: X right, Y down, Z
  forward. Three.js has Y up and Z towards the viewer, so Y and Z change sign
  on the way. `Tracker6DoF.applyToCamera`, `getPoseForThreeJS` and
  `CoordinateUtils.cvToThree*` do it.
- **Scale.** One camera cannot measure distance. Positions are in units in
  which the typical scene point is `sceneDistance` away (1.5 unless set), not
  in metres.
- **The gyroscope** is given to the engine exactly as the browser reports it,
  and frames then have to come with their capture time. Browsers disagree
  about the axes and devices about the timing, so the engine weighs every
  way of reading the gyroscope against the picture and uses it only once one
  of them clearly explains how the picture's points have moved:
  `tracker.gyroStatus` is `none`, `checking`, `used` or `rejected`. That
  takes the first second or so of a session. What it finds is about the
  device, so it is worth keeping: `tracker.gyroReading` gives it, the
  `gyroReading` option hands it to the next tracker, and `QuarEngine` does
  both by itself (in `localStorage`, unless `tracking.rememberGyroscope` is
  false). The gyroscope is then in use from the first frame, which matters
  most over a floor: until it is, a camera carried past a flat scene takes
  its own travel for turning.
- **Which way is up, and surfaces.** The tracker's world starts out aligned
  with the screen, however the phone is held. Given the orientation sensor's
  readings, raw like the gyroscope's (`tracker.pushOrientation`), the engine
  learns which way is really up in that world (`tracker.up`). With that it
  finds the flat parts of the scene in its map, level ones (a floor, a table
  top) and upright ones (a wall), each with an outline and a number that it
  keeps (`tracker.getSurfaces()`), and says what a line of sight lands on
  (`tracker.hitTest(x, y)`). A surface is found once the camera has
  travelled a little while looking at it, and only where it has something on
  it to see: a bare white wall gives the tracker nothing to hold on to.
- **Anchors.** The tracker revises its own past. When it finds its way back
  to a part of its map that it had drifted away from (after looking
  elsewhere for a while, or after a swing of the arm that smeared the
  picture), what it mapped in between is moved by the drift that is taken
  out, and a thing placed in between has to move with it, or it ends up
  beside the wall it was hung on. So a place that something is put on is
  given to the engine (`tracker.placeAnchor`) and read again with every
  frame (`tracker.getAnchor`): the engine carries its anchors along.

## Quick start

### The whole thing: `QuarEngine`

Opens the camera, loads the engine, feeds it frames and the gyroscope, and
keeps a Three.js camera in step.

```typescript
import { QuarEngine } from '@quar/sdk';

// From a tap: an iPhone only grants the motion sensor inside one.
const engine = await QuarEngine.init({
  canvas, // the camera picture is drawn here
  wasmUrl: new URL('./pkg/quar_engine.js', location.href),
  camera: { facing: 'environment', resolution: 'hd' },
  // All optional. Smoothing is off unless asked for.
  tracking: { enableIMU: true, fieldOfView: 70, sceneDistance: 1.5 },
});

if (engine.getLoadError()) {
  // The engine did not load: the camera shows, nothing is tracked.
  console.warn(engine.getLoadError()!.message);
}

// Pose, field of view and aspect ratio are applied to this camera.
engine.connectCamera(threeCamera);

engine.on('pose', (pose) => {
  // In the engine's axes; the connected camera already has it converted.
  console.log(pose.x, pose.y, pose.z, pose.qx, pose.qy, pose.qz, pose.qw);
});
engine.start();

// The tracker itself, once the first frame is in.
console.log(engine.getTracker()?.gyroStatus);
```

Frames go to the tracker at the camera's own aspect ratio, scaled to 640
pixels on the longer side (`tracking.processingSize`), whatever shape the
canvas has.

### The tracker by itself: `Tracker6DoF`

```typescript
import init, * as wasm from './pkg/quar_engine.js';
import { createTracker6DoF } from '@quar/sdk';

await init();
const tracker = createTracker6DoF(wasm, { width: 640, height: 360 });

// The gyroscope, raw. Do not convert or reorder the rates.
window.addEventListener('devicemotion', (event) => {
  const r = event.rotationRate;
  if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) {
    tracker.pushRotationRate(event.timeStamp, r.alpha, r.beta, r.gamma, screen.orientation.angle);
  }
});

// The orientation sensor, raw too: it tells the engine which way is up.
window.addEventListener('deviceorientation', (event) => {
  tracker.pushOrientation(event.timeStamp, event.alpha, event.beta, event.gamma, screen.orientation.angle);
});

// Per camera frame, with the time it was captured (same clock).
video.requestVideoFrameCallback((now, metadata) => {
  context.drawImage(video, 0, 0, 640, 360);
  const frame = context.getImageData(0, 0, 640, 360);
  const pose = tracker.processFrame(frame, metadata.captureTime ?? now);
  if (pose) tracker.applyToCamera(threeCamera, pose); // flips Y and Z

  // What the middle of the picture lands on: a floor, a table top, a wall.
  const landing = tracker.hitTestForThreeJS(640 / 2, 360 / 2);
  if (landing) {
    object3D.position.fromArray(landing.position);
    object3D.visible = true;
  }
});

// The surfaces found so far, for drawing: each has an outline.
for (const surface of tracker.getSurfacesForThreeJS()) {
  const kind = surface.upright ? 'upright' : surface.floor ? 'the floor' : 'level';
  console.log(surface.id, kind, surface.outline.length / 3, 'corners');
}

// To leave a thing where it is, give its place to the engine as an anchor,
// and read the anchor again with every frame: the engine moves its anchors
// along when it puts its map right.
const placed = object3D.clone();
const turned = placed.quaternion.clone(); // as it was turned when placed
const { x, y, z } = placed.position;
const anchor = tracker.placeAnchorForThreeJS([x, y, z]);

// Then per frame, after `processFrame`:
const kept = anchor === null ? null : tracker.getAnchorForThreeJS(anchor);
if (kept) {
  placed.position.fromArray(kept.position);
  placed.quaternion.fromArray(kept.rotation).multiply(turned);
}
```

An iPhone hands a page its motion and orientation sensors only if the page
asks from inside a tap (`DeviceMotionEvent.requestPermission()` and
`DeviceOrientationEvent.requestPermission()`); `IMUManager` below does the
asking and the feeding.

| Member | What it is |
|---|---|
| `processFrame(frame, timeMs?)` | The camera's pose in the world, or null. Without a time the gyroscope is not used. |
| `pushRotationRate(timeMs, alpha, beta, gamma, screenAngle)` | A `devicemotion` reading, as reported. |
| `gyroStatus`, `gyroAgreement`, `gyroDelayMs`, `gyroAxisOrder` | Where the check of the gyroscope stands and what it found. |
| `gyroWaitingFor` | While it is being checked, what the check is waiting for: `turning` (the phone has to turn a little), `readings` (they reach the engine more than a tenth of a second apart, as on a page too busy with each frame), `matches` (too few points in view), `times` (frames come without their capture time); null otherwise. |
| `gyroReading`, `setGyroReading(reading)` | How the gyroscope is read once it is in use (`{ axisOrder, delayMs }`), and handing a reading kept from an earlier session to a new tracker. |
| `frameReport()` | What the tracker made of the last frame: turned, travelled or held, inlier counts, parallax, mapped points in use. |
| `sceneDistance`, `smoothing`, `fieldOfView` / `setFieldOfView()`, `setIntrinsics()` | Settings. Changing the lens restarts tracking; changing the scene distance rescales the world. |
| `getMapPoints()`, `getMapPointsForThreeJS()`, `getMapPointCount()`, `clearMapPoints()` | The map: points placed in the world, each once. |
| `getSettledMapPoints()`, `getSettledMapPointsForThreeJS()` | The mapped points whose place is known well (seen from far enough apart): the ones to fit surfaces through. |
| `pushOrientation(timeMs, alpha, beta, gamma, screenAngle)` | A `deviceorientation` reading, as reported (null where the browser gives none). |
| `up`, `getUpForThreeJS()`, `upSource`, `setUp(x, y, z)` | Which way is up in the tracker's world; on whose word (`assumed`: the top of the first picture, `sensor`, or `told`); and saying so for a page that has no sensor to pass on. |
| `getSurfaces()`, `getSurfacesForThreeJS()`, `getSurfaceCount()` | The flat parts of the scene found in the map: `{ id, upright, floor, centre, normal, outline, area, points, thickness, changed, took_over }`. `floor` marks the lowest level surface below the camera; `changed` is another number whenever the surface is; `took_over` lists surfaces that turned out to be part of this one. |
| `hitTest(x, y)`, `hitTestForThreeJS(x, y)`, `hitTestRay(origin, direction)` | What a line of sight lands on (`x`, `y` in pixels of the frames given): `{ kind, surface, position, normal, distance, upright, points }` or null. `kind` is `surface` (within a surface's outline), `points` (mapped points that lie level together but are no surface yet) or `beyond` (a floor or a wall continued past what is mapped of it). |
| `placeAnchor(position)`, `placeAnchorForThreeJS(position)` | Ask the engine to keep a place of the world where it is; gives the anchor's number, or null for a position that is not one. |
| `getAnchor(id)`, `getAnchorForThreeJS(id)` | Where the anchor is now: `{ position, rotation, located }` or null. `rotation` is how the world has been turned under it since it was placed (none, as a rule): turn what stands on it by the same. `located` is false while the tracker stands on a part of its map that it has not tied to the anchor's (the position is then its best guess). |
| `removeAnchor(id)`, `getAnchorCount()` | Let an anchor go; how many are kept. They last until removed or until tracking starts afresh. |
| `getStats()`, `confidence`, `getTrackedPointCount()` | Readings for a status display. |
| `applyToCamera(camera, pose?)`, `getPoseForThreeJS(pose?)` | The pose in Three.js axes. |
| `reset()`, `destroy()` | Start afresh (settings kept); free the engine's memory. |

The field of view has to be about right: 70 degrees along the longer side
suits a phone's main camera. Assuming a lens ten degrees too narrow makes
the pose several times shakier.

### With Three.js: `ARSession`

Puts a tracker, the motion sensors, a hit tester and anchors together.

```typescript
import * as THREE from 'three';
import {
  ARSession, IMUManager, HitTester, createTracker6DoF, createARSceneFactory,
} from '@quar/sdk';

const { scene, camera, renderer, arContent } = createARSceneFactory(THREE)({ canvas });

const session = new ARSession();
session.setCamera(camera);
session.setTracker(createTracker6DoF(wasm, { width: 640, height: 360 }));
session.setHitTester(new HitTester(new wasm.PlaneDetectorHandle()));

// From a tap, on an iPhone.
const imu = new IMUManager({ autoCalibrate: false });
if (await imu.requestPermission()) {
  await imu.start();
  session.setIMU(imu); // every gyroscope reading now goes to the tracker
}

session.on('trackingLost', () => console.log('lost'));
session.start();

// Per camera frame:
const pose = session.update(frame, captureTime); // also moves the camera
const hit = session.hitTestCenter();
if (hit) session.createAnchor(hit).attach(new THREE.Mesh(geometry, material));
renderer.render(scene, camera);
```

Planes are looked for among the tracker's map points, in Three.js axes as
the tracker's world has them. That world is aligned with the screen at the
first frame, so "up" is the screen's up at that moment, not gravity's.

## Modules

### Camera (`camera/`)

```typescript
import { CameraManager, FrameCapture, ResolutionPresets } from '@quar/sdk';

const cameraManager = new CameraManager();
await cameraManager.init({
  facingMode: 'environment',
  resolution: ResolutionPresets.hd, // 1280x720
  frameRate: 30,
});

const video = cameraManager.getVideoElement();
const frame = cameraManager.getFrame(); // ImageData at the camera's resolution
const grey = new FrameCapture().toGrayscale(frame);
```

- `CameraManager` - the camera stream: `init`, `getFrame`, `getFrameData`,
  `getResolution`, `switchCamera`, `pause`, `resume`, `destroy`
- `FrameCapture` - `toGrayscale`, `buildPyramid`, frame timing
- `ResolutionPresets` - `vga`, `hd`, `fhd`

### AR (`ar/`)

```typescript
import { HitTester, AnchorManager } from '@quar/sdk';

const hitTester = new HitTester(new wasm.PlaneDetectorHandle());
// The well-placed points: a freshly mapped point's distance is a rough guess.
hitTester.updatePlanes(tracker.getSettledMapPointsForThreeJS());

// Screen coordinates run 0 to 1, from the top left.
const hit = hitTester.hitTest(0.5, 0.5, threeCamera, { planeType: 'horizontal' });

const anchors = new AnchorManager();
if (hit) {
  const anchor = anchors.createFromHitTest(hit);
  anchor.attach(object3D);
}
```

`HitTester` wraps the engine's earlier plane detector, which looks for
planes in whatever points it is handed and takes +Y for up. It knows nothing
of the surfaces the tracker finds for itself; for those, with which way is
up taken from the phone, use `tracker.getSurfaces()` and `tracker.hitTest()`
above. Likewise `AnchorManager` keeps the poses it is given and knows
nothing of the engine's anchors, which move with the map when the tracker
puts itself right: for a thing that has to stay where it was put, use
`tracker.placeAnchor()` and `tracker.getAnchor()` above.

- `Tracker6DoF`, `createTracker6DoF` - see above
- `HitTester` - `hitTest`, `hitTestCenter`, `getDetectedPlanes`,
  `getFloorPlane`, `updatePlanes`, `clearPlanes`, `destroy`
- `AnchorManager` - `createAnchor`, `createFromHitTest`, `getAnchor`,
  `getAllAnchors`, `removeAnchor`, `clearAnchors`, and persistence in local
  storage (`savePersistentAnchors`, `loadPersistentAnchors`)
- `Anchor` - `pose`, `state`, `attach`, `detach`, `updatePose`, `serialize`

### IMU (`imu/`)

```typescript
import { IMUManager } from '@quar/sdk';

const imu = new IMUManager({ sampleRate: 60, enableFiltering: true });

// On iOS 13+, from a user gesture.
if (await imu.requestPermission()) {
  await imu.start();
}

// For the tracker: the gyroscope as the browser reports it, and the
// orientation sensor, from which it learns which way is up.
const stopFeed = imu.feedTracker(tracker);

// For anything else: device axes, SI units, filtered, bias taken off.
imu.onReading((reading) => {
  console.log(reading.rotationRate, reading.accelerationIncludingGravity);
});
```

Browsers disagree about which axis each rotation rate is about. The standard
has `alpha` about Z, `beta` about X and `gamma` about Y; WebKit (every
browser on an iPhone) reports them about X, Y and Z, and gives
`accelerationIncludingGravity` the opposite sign. `IMUManager` reads them as
the standard has them until it is told otherwise: `imu.setAxisOrder(order)`,
with what the tracker found (`tracker.gyroAxisOrder`). `ARSession.setIMU`
does that by itself.

`requestPermission` asks for the motion sensor and, in the same tap, for
the orientation sensor; what it returns is about the motion sensor.

- `IMUManager` - `requestPermission`, `start`, `stop`, `calibrate`,
  `onReading`, `onRawRotationRate`, `onRawOrientation`, `feedTracker`,
  `setAxisOrder`, `getLatestReading`, `getBuffer`, `destroy`
- `LowPassFilter`, `Vector3Filter`, `IMUFilter`, `ComplementaryFilter`,
  `RingBuffer`, `IMURingBuffer`

### Lighting (`lighting/`)

```typescript
import * as THREE from 'three';
import { LightingManager, createThreeLightingCallbacks } from '@quar/sdk';

const lighting = new LightingManager(createThreeLightingCallbacks(THREE), {
  smoothing: 0.8,
  minConfidence: 0.3,
});
lighting.init(wasm);
// The manager makes an ambient and a directional light; they go in the scene.
scene.add(lighting.ambientLight as THREE.Light, lighting.directionalLight as THREE.Light);

// Per camera frame: both lights follow the picture.
lighting.update(frame);
```

- `LightingManager` - lights in a scene that follow the estimate
- `LightingEstimator` - the estimate alone: `analyzeFrame`, `getEstimate`
- `colorTemperatureToRgb`, `rgbToHex`

### Worker (`worker/`)

The tracker in a Web Worker, with frames passed through a
`SharedArrayBuffer` where the page is cross-origin isolated and as
transferred buffers otherwise.

```typescript
import { WorkerBridge } from '@quar/sdk';

const bridge = new WorkerBridge({
  wasmPath: new URL('./pkg/quar_engine.js', location.href).href,
  width: 640,
  height: 360,
  workerConfig: { fieldOfView: 70, smoothing: 0 }, // the tracker's settings
});
bridge.onPose(({ pose, trackedPoints, gyroStatus }) => {
  // pose is in the engine's axes: CoordinateUtils.cvToThreePosition / Quaternion
});
await bridge.init();

const stopFeed = imu.feedTracker(bridge); // the bridge takes gyroscope readings too
bridge.submitFrame(frame, captureTime);   // false if the worker is still busy
bridge.updateConfig({ sceneDistance: 2 }); // settings can change while it runs
```

- `WorkerBridge` - `init`, `submitFrame`, `pushRotationRate`, `updateConfig`,
  `reset`, `terminate`, `onPose`, `onError`, `onMetrics`
- `SharedFrameBuffer`, `TransferableFrameBuffer`, `isWorkerPipelineAvailable`

### Performance (`performance/`)

- `FrameTimer` - per-stage timing of a frame, with statistics
- `AdaptiveQuality` - steps a quality level down and up with the frame time
- `PerformanceDashboard` - an on-page panel fed by the two

### Debug (`debug/`)

```typescript
import { DebugOverlay } from '@quar/sdk';

const overlay = new DebugOverlay({ showFPS: true, showStats: true, showPlanes: true });
overlay.setTracker(tracker);
overlay.setHitTester(hitTester);
document.body.appendChild(overlay.element);
overlay.startAutoUpdate();
```

Shows the frame rate, tracked points, mapped points in use, how the last
frame was explained, the gyroscope's status and the scene distance.

### Utilities (`utils/`, exported as `CoordinateUtils`)

```typescript
import { CoordinateUtils } from '@quar/sdk';

const position = CoordinateUtils.cvToThreePosition({ x: 1, y: 2, z: 3 }); // { x: 1, y: -2, z: -3 }

// Vertical field of view for a Three.js camera over a camera frame that
// fills a view the way CSS `object-fit: cover` does.
const fovY = CoordinateUtils.coverFieldOfViewY(640, 360, viewWidth, viewHeight, 70);
```

Also `threeToCv*`, `deviceToCameraAccel` / `deviceToCameraGyro` (device axes
to camera axes for a given screen angle), and small vector, quaternion and
4x4 matrix helpers.

## Compatibility

```typescript
import { checkCompatibility } from '@quar/sdk';

const { supported, camera, wasm, imu, worker, sharedBuffer } = checkCompatibility();
```

`supported` means the camera and WebAssembly are there. The motion sensor,
Web Workers and `SharedArrayBuffer` are used where available. The camera and
the motion sensor need HTTPS (or localhost).

## Requirements

- Node.js 18 or newer to build and test
- Three.js 0.150 or newer (a peer dependency; only its types are used at
  build time)

## License

MIT
