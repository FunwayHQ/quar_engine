# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**QUAR Engine** is a Rust-based WebAR SLAM engine targeting 60FPS markerless 6DoF tracking in the browser. It uses Rust compiled to WebAssembly for computer vision, with a TypeScript SDK for Three.js/Babylon.js integration.

## Current Progress

### Completed Sprints
- **Sprint 1: Project Foundation** - Rust/WASM scaffold, build pipeline, TypeScript SDK structure
- **Sprint 2: Camera Access** - CameraManager, frame capture, iOS Safari support, grayscale conversion
- **Sprint 3: Feature Detection** - FAST-9 corner detector with NMS, keypoint scoring
- **Sprint 4: Optical Flow** - Lucas-Kanade tracker with image pyramids
- **Sprint 5: 3DoF Tracking** - Rotation-only pose estimation via homography
- **Sprint 6: Camera Intrinsics** - Camera model, intrinsic matrix, point normalization
- **Sprint 7: Essential Matrix** - 8-point algorithm, SVD, epipolar constraint
- **Sprint 8: RANSAC** - Robust estimation with outlier rejection, Sampson distance
- **Sprint 9: Pose Decomposition** - Essential matrix decomposition, chirality check
- **Sprint 10: Triangulation** - DLT triangulation, depth validation, parallax computation
- **Sprint 11: 6DoF Tracker** - Full 6DoF pose estimation (rotation + translation)
- **Sprint 12: Memory & Performance** - Arena allocator, frame pool, adaptive quality
- **Sprint 13: Pure-Rust Linear Algebra** - Replaced nalgebra with WASM-compatible pure-Rust implementations
- **Sprint 14: ORB Descriptors** - 256-bit binary descriptors, patch orientation, Hamming distance matching, cross-check, ratio test
- **Sprint 15: Keyframe Management** - KeyFrame struct, MapPoint, Map with covisibility graph, keyframe selection criteria
- **Sprint 20: Gyro-Compensated Flow** - Gyro-based rotation prediction, flow compensation to isolate translation, gyro buffer with interpolation
- **Sprint 21: Robust Feature Tracking** - RANSAC flow outlier rejection, feature quality scoring, tracking confidence levels, grid-based distribution
- **Sprint 22: Kalman Filter** - Extended Kalman filter for position/velocity state, Mahalanobis gating, motion model adaptation
- **Sprint 23: Accelerometer-Aided Translation** - ZUPT detection, gravity removal, accelerometer integration with drift mitigation
- **Sprint 24: Position Stabilization** - Multi-sensor stationary detection, position anchoring, drift decay, visual anchors
- **Sprint 8 (VIO): IMU Preintegration** - Full accelerometer+gyro fusion, IMU preintegration (Forster et al.), scale estimation from IMU, gravity estimation, bias correction
- **Sprint 19: Plane Detection & Hit Testing** - RANSAC plane fitting, plane classification (horizontal/vertical), ray-plane intersection, hit testing API
- **Sprint 5 (Web Workers)** - TypeScript SDK with Web Worker architecture, SharedArrayBuffer zero-copy transfer, WorkerBridge, AetherWorker, worker-demo.html
- **Sprint 16: Local Bundle Adjustment** - Levenberg-Marquardt optimizer, Jacobians, reprojection residuals, Huber robust cost, structure/motion optimization (39 tests)
- **Sprint 18: Loop Closure** - LSH visual vocabulary, Bag of Words, TF-IDF weighting, place recognition database, pose graph optimization (38 tests)
- **Sprint 9: Three.js SDK** - ARSession, HitTester, AnchorManager, Tracker6DoF wrapper, DebugOverlay, CoordinateUtils (440 SDK tests)
- **Sprint 11: Lighting Estimation** - Histogram-based ambient analysis, directional light from luminance gradient, color temperature via McCamy's approximation, LightingManager for Three.js (67 Rust tests, 54 SDK tests)
- **Sprint 12: Production Hardening** - README.md, sdk/README.md, CHANGELOG.md, examples directory, documentation polish
- **Sprint 13: Image Target & QR Detection** - Homography DLT/RANSAC/decomposition, image target detection with ORB matching, QR finder pattern detection (1:1:3:1:1 ratio), pose estimation from planar targets (39 tests)

### Current Status
- **6DoF tracking from the camera alone works and is verified against ground truth** (`tests/`). WASM is ~419KB uncompressed, ~175KB gzipped.
- 569 unit tests + 29 ground-truth tests (Rust), 494 SDK tests (TypeScript)
- **Connected to the tracker**: FAST-9 + grid NMS, pyramidal Lucas-Kanade, five-point essential matrix in MSAC with nonlinear refinement, keyframe-relative pose, triangulated map points
- **Present as modules with unit tests but NOT connected to the tracker**: bundle adjustment, loop closure, VIO / IMU preintegration, Kalman filter, position stabilizer. The handle methods for them exist, but `process_frame` does not use them.
- QR detection (finder patterns, symbol corners, distance, in-plane rotation) and image targets (ORB + homography + planar pose) work; see limits below
- Pure-Rust linear algebra (no external math dependencies)
- **TypeScript SDK** in `/sdk/` (builds to ES/CJS modules). `npm run typecheck`, `npm run lint` (about 35 warnings, config in `sdk/.eslintrc.cjs`) and `npm test` pass

### Tracker Contract (do not break)
- **Pose** returned by `Tracker6DoFHandle::process_frame` is the camera's orientation and position **in the world** (camera-to-world), CV axes. The world frame is the first frame's camera frame.
- **Composition** from a keyframe: `R_wc = R_wc_kf * R^T`, `C = C_kf + R_wc_kf * (-R^T t) * baseline`, where `(R, t)` maps keyframe-camera coordinates to current-camera coordinates.
- **Scale**: one camera cannot measure distance. Positions are scaled so that the median scene point is `scale` units away (`DEFAULT_SCENE_DEPTH = 1.5`). `set_scale` / `get_scale` mean this assumed scene distance, not "meters per unit".
- **Thresholds** in config are pixels (`ransac_threshold_px`), converted to normalized units with the focal length. `sampson_distance` returns the *squared* distance.
- **Default intrinsics**: 70 degree field of view along the *longer* side of the frame (`DEFAULT_FIELD_OF_VIEW_DEG`), square pixels. Feed frames at the camera's own aspect ratio (never stretch to 640x480).
- **The field of view has to be about right** (`set_field_of_view(degrees)`, `set_intrinsics`; both restart tracking). Assuming a lens narrower than the real one is the costly mistake: in simulation a true 70 against an assumed 60 makes the pose about seven times shakier, while assuming 10 degrees too wide costs little. On an iPhone (recordings of 2026-12-11) the camera's turning matches the gyroscope's at about 70-72 degrees and the pose is steadiest at 67.5-72.5; with 60 assumed, the rotation error against the gyroscope was three to five times larger. The demos keep one value per device (`cameraFieldOfView()` in `quar-demo.js`, a slider in the 6DoF demo) and pass it to every tracker they create (`newTracker`).
- **Turning without travelling** is fitted as a rotation only (`src/tracker/rotation_fit.rs`): each frame the tracker fits both a pure rotation (three unknowns) and the full essential-matrix solution (five), and takes the rotation when it explains at least 90% of the matches the full solution does. With no real travel the full solution lets a turn error pass as a sideways step, which made the pose wobble.
- **Tracks that disagree with the motion three frames running are dropped** (`track_misses`). A match counts against its track only if it fits neither the rotation nor the full solution, so near points showing parallax are kept.
- **Smoothing is applied to the output only** (`src/tracker/pose_filter.rs`, a "1 euro" speed-adaptive low-pass; `set_smoothing(0..1)`, default 0.5). The estimate itself stays unfiltered, and the ground-truth tests run with smoothing 0. It assumes about 30 frames per second.
- **Translation needs parallax**: while the rotation-only fit explains the matches, and below about half of `min_parallax` otherwise, the tracker reports the keyframe's position, so pure rotation does not produce fake translation.

### Recordings from a real device
- `docs/record.html` (+ `docs/assets/quar-record.js`) saves a session as a zip: `session.json` (frame times, the engine's live answers, raw `devicemotion` / `deviceorientation` readings, settings) plus every frame as a `.pgm` grey image. The grey is computed with the engine's own formula, whose weights sum to 256, so a replayed frame is bit-identical to what the engine saw.
- `node tools/replay.mjs recording.zip` replays it and must report "Matches the poses recorded on the device exactly" when run with the same engine build. It also compares the camera's turning with the gyroscope's (delay, axis correspondence) and `--fov-search` finds the lens. Options: `--smoothing`, `--scale`, `--fov`, `--csv`.
- Recordings contain camera pictures: never commit them.
- What real recordings have shown so far (iPhone, iOS 18, Safari): 360x640 processing frames at 30 per second; the engine takes about 3 ms a frame on the device; `requestVideoFrameCallback` gives a regular `captureTime` (the callback time itself wanders by 10 ms and more); frames reach the page about 30 ms after the motion they show; **WebKit names the gyroscope rates in X, Y, Z order** (`alpha` about X, `beta` about Y, `gamma` about Z) where the standard says Z, X, Y; `accelerationIncludingGravity` has the opposite sign to the standard and `interval` is in seconds.

### Tests of what is shipped
- `node --test tests/wasm/engine.test.mjs` runs the built WASM package (`docs/pkg`, or `QUAR_PKG=dir`): loading, settings, the landing page's simulated room within drift bounds, determinism, a synthetic recording replayed exactly with a known gyroscope delay recovered.
- `cd tests/site && npx playwright test` (Node, `@playwright/test` pinned to 1.60.0) serves `docs/` and checks the landing page and every demo with Chromium's fake camera: no errors, readings shown, version tags on every request. QR and image-target detection are tested by replacing `getUserMedia` with a canvas showing `assets/qr-landing.svg` / `assets/demo-target.jpg`. A new demo page must be added to `DEMOS` in `tests/site/site.spec.mjs` and linked from the landing page (a test compares the two).
- Both run in CI (WASM job and "Site Tests").

### Ground-Truth Tests (the tests that matter)
- `tests/solver_ground_truth.rs` - solvers on exact and noisy correspondences
- `tests/tracker_ground_truth.rs` - renders a synthetic scene along a known camera path and runs the whole tracker (`cargo test --test tracker_ground_truth -- --ignored --nocapture report` prints a diagnostic table)
- `tests/common/mod.rs` - scene, renderer, helpers
- Unit tests alone are not evidence that tracking works: the project once had 543 passing tests while the tracker returned the identity pose for every input. A change to tracking math needs a ground-truth test.

### Known Limits
- **Drift**: no relocalization or loop closure in the loop; error accumulates over long sessions, fastest with combined rotation and translation.
- **Planar scenes** (a floor only) have the usual two-solution ambiguity for small motions.
- **QR**: the fourth corner is completed as a parallelogram, so tilt is not measured and distance is a little off for tilted codes.
- **Image targets**: a template is described at its own size and at smaller sizes (pyramid, factor 1.2), on a smoothed image. It is found from about a fifth of the frame up to filling it, but not when it appears *larger* than the registered image, so register it at about the frame's size.
- **3DoF tracker** (`src/tracker/rotation.rs`) mixes up its axes; the demos use the 6DoF tracker instead.
- **Real phones and Safari are untested** with the current tracker; verification so far is simulated scenes, Node, and headless desktop Chromium with a fake camera.

### CV-to-Three.js Coordinate Conversion (Critical)
When applying poses from WASM tracker to Three.js, coordinate conversion is required:
- **CV coordinates**: X right, Y down, Z forward (into scene)
- **Three.js coordinates**: X right, Y up, Z backward (toward viewer)

**Translation conversion:**
```javascript
camera.position.set(t[0], -t[1], -t[2]);  // Flip Y and Z
```

**Quaternion conversion:**
```javascript
const quat = new THREE.Quaternion(q[0], -q[1], -q[2], q[3]);  // Negate Y and Z
```

**World-locked objects**: Add directly to `scene`, NOT to any transformed group. Objects in `arGroup` that gets transformed will follow the camera.

## Technology Stack

- **Core Language:** Rust (Stable)
- **Target:** WebAssembly via `wasm-bindgen` and `wasm-pack`
- **Math:** Pure-Rust linear algebra (`src/tracker/linalg.rs`) - Vec2, Vec3, Mat3, SVD, eigenvalue decomposition
- **Serialization:** `serde` + `serde-wasm-bindgen` for WASM-JS data passing
- **Frontend SDK:** TypeScript with adapters for Three.js, Babylon.js, PlayCanvas

## Build Commands

```bash
# Build WASM module (release)
wasm-pack build --target web

# Build the module the demos and GitHub Pages load, its gzip copy, and
# re-tag the pages that load it (all three: `make site`)
wasm-pack build --target web --release --out-dir docs/pkg
gzip -9 -c docs/pkg/quar_engine_bg.wasm > docs/pkg/quar_engine_bg.wasm.gz
python3 scripts/stamp-assets.py

# Build WASM module (development)
wasm-pack build --target web --dev

# Run Rust tests (unit tests + ground-truth tests in tests/)
cargo test

# Check formatting
cargo fmt --check

# Run lints
cargo clippy -- -D warnings

# Start dev server (requires python3)
python3 -m http.server 8080
```

## Architecture

Based on ORB-SLAM3 (Campos et al., IEEE T-RO 2021) - see `docs/ORB-SLAM3-REFERENCE.md` for details.

### Core Pipeline
1. **Camera Handler (JS):** Captures video via `navigator.mediaDevices.getUserMedia`
2. **Frame Transfer:** Video frames passed to WASM as RGBA byte array
3. **WASM Processing:** Rust performs feature detection, optical flow, pose estimation
4. **Pose Output:** Returns quaternion rotation + translation to JS
5. **Rendering:** Three.js camera updated with pose data

### Key Modules (Implemented)

**Core:**
- `src/lib.rs` - WASM entry point, Pose3D, EngineConfig exports
- `src/error.rs` - QuarError types
- `src/camera.rs` - CameraIntrinsics, projection, normalization

**Features:**
- `src/features/fast.rs` - FAST-9 corner detector
- `src/features/nms.rs` - Non-maximum suppression, grid-based NMS
- `src/features/grayscale.rs` - RGBA to grayscale conversion

**Tracker:**
- `src/tracker/optical_flow.rs` - Lucas-Kanade optical flow tracker
- `src/tracker/pyramid.rs` - Image pyramids for multi-scale tracking
- `src/tracker/rotation.rs` - 3DoF rotation estimation
- `src/tracker/tracker_6dof.rs` - Full 6DoF tracker with Essential matrix
- `src/tracker/essential_pure.rs` - Pure-Rust Essential matrix (8-point, MSAC, decomposition, pose selection, nonlinear refinement)
- `src/tracker/five_point.rs` - Nister five-point solver and its MSAC wrapper (what the tracker uses)
- `src/tracker/triangulation.rs` - DLT triangulation, depth validation
- `src/tracker/linalg.rs` - Pure-Rust linear algebra (Vec2, Vec3, Mat3, SVD, eigensolvers)
- `src/tracker/robust.rs` - RANSAC flow filtering, feature quality, tracking confidence, grid distribution
- `src/tracker/flow_compensation.rs` - Gyro-based rotation prediction, flow compensation, gyro buffer
- `src/tracker/kalman.rs` - Extended Kalman filter (6D state: position+velocity), Mahalanobis gating
- `src/tracker/imu_preintegration.rs` - IMU preintegration (Forster et al.), bias correction, rotation matrices
- `src/tracker/scale_estimator.rs` - Metric scale estimation from IMU, gravity estimation

**Lighting:**
- `src/lighting/mod.rs` - LightingEstimator, WASM bindings
- `src/lighting/histogram.rs` - Luminance histogram, statistics
- `src/lighting/analyzer.rs` - Ambient and directional light estimation
- `src/lighting/color_temp.rs` - Color temperature via McCamy's approximation

**Image Target:**
- `src/image_target/mod.rs` - ImageTargetDetectorHandle WASM bindings
- `src/image_target/template.rs` - Template storage with FAST/ORB features
- `src/image_target/detector.rs` - Detection pipeline, descriptor matching, pose estimation

**QR Target:**
- `src/qr_target/mod.rs` - QrDetectorHandle WASM bindings, pose from corners
- `src/qr_target/finder.rs` - QR finder pattern detection (1:1:3:1:1 ratio), triplet validation

**Homography:**
- `src/tracker/homography.rs` - DLT algorithm, RANSAC, decomposition to R/t, `pose_from_planar_homography` (pose of a known planar target; use this, not the two-view decomposition, for QR codes and image targets)

**Memory & Performance:**
- `src/memory/arena.rs` - Arena allocator, FixedVec
- `src/memory/frame_pool.rs` - Frame buffer pool
- `src/adaptive/mod.rs` - Adaptive quality controller
- `src/profiling/mod.rs` - Performance timing

**Landing page and demos (`/docs/`, served by GitHub Pages from `main`):**
- `docs/index.html` + `assets/quar-site.css` + `assets/quar-hero.js` - landing page; the hero runs the real tracker on a simulated room (`assets/quar-sim.js`, in `assets/hero-worker.js`)
- `docs/assets/quar.css` - design tokens (palette from the logo), buttons, viewfinder brackets, demo chrome
- `docs/assets/quar-demo.js` - shared demo helpers: camera start, `FrameGrabber` (frames at the camera's aspect ratio), cover-fit mapping, `applyPose`, readout, `watchGravity` (which way is up, from the orientation sensor; the tracker's world is aligned with the *screen* at start, so anything level needs it)
- `docs/assets/tracker-worker.js` - tracker in a module worker (worker demo)
- Every demo page uses the same chrome: start screen with the logo, readout bar, brackets coloured by tracking state. Copy is plain sentence case and does not claim what is not measured.
- `examples/*.html` are copies of three demos with `../docs/assets/` paths
- **Version tags**: every reference to a script, stylesheet or the engine in `docs/` carries `?v=<hash>` (written by `scripts/stamp-assets.py`, checked in CI). GitHub Pages caches files for ten minutes, and an untagged page can be paired with a stale script or engine ("set_smoothing is not a function", or a start button that does nothing). Run the script after any change to `docs/pkg` or `docs/assets`; when adding a new script reference, write it with `?v=0` and let the script fill it in.

**TypeScript SDK (`/sdk/src/`):**
- `ar/Tracker6DoF.ts` - WASM tracker wrapper with VIO, applyToCamera()
- `ar/HitTesting.ts` - Hit test API, screen-to-ray conversion, plane intersection
- `ar/Anchor.ts` - World-locked anchors, Object3D integration, persistence
- `three/ARHelpers.ts` - ARSession, PlacementReticle, createARSceneFactory
- `lighting/LightingEstimator.ts` - WASM wrapper, temporal smoothing
- `lighting/LightingManager.ts` - Three.js light integration, auto-updates
- `debug/DebugOverlay.ts` - FPS counter, tracking stats, plane visualization
- `utils/CoordinateSystem.ts` - CV-to-Three.js conversions, matrix/quaternion ops

### Performance Targets
- Tracking loop: <16ms (60 FPS) on high-end devices
- WASM binary: <3MB gzipped (currently ~175KB with VIO, BA, loop closure, image targets)
- Measured: `process_frame` takes about 7-16 ms on a laptop (480x360 to 640x480); phones not yet measured
- Motion-to-photon latency: <30ms

## API Design

### WASM Bindings (Rust)
```rust
// 3DoF Tracker (rotation only)
let tracker = TrackerHandle::new();
let pose = tracker.process_frame(&rgba_data, width, height);

// 6DoF Tracker (rotation + translation)
let tracker = Tracker6DoFHandle::new(width, height);
let pose = tracker.process_frame(&rgba_data, width, height);
let scale = tracker.get_scale();
tracker.set_scale(2.0); // assumed distance to the typical scene point (default 1.5)
```

### JavaScript Usage
```javascript
import init, { Tracker6DoFHandle, version } from './pkg/quar_engine.js';

await init();
console.log('QUAR Engine:', version());

const tracker = new Tracker6DoFHandle(640, 480);

// In render loop:
const pose = tracker.process_frame(imageData.data, 640, 480);
if (pose) {
  const q = pose.rotation; // [x, y, z, w] quaternion
  const t = pose.translation; // [x, y, z]

  // Apply CV-to-Three.js coordinate conversion (Y and Z negated)
  camera.quaternion.set(q[0], -q[1], -q[2], q[3]);
  camera.position.set(t[0], -t[1], -t[2]);
}
```

## Development Guidelines

### Memory Safety
- Use strict RAII patterns - critical for preventing WASM memory leaks
- Arena allocator for per-frame allocations
- Frame pool for reusing image buffers

### WASM Compatibility
- Avoid nalgebra and other libraries with complex generics
- Use pure-Rust implementations for linear algebra
- **Never export a `#[wasm_bindgen]` free function under a libm name** (`log`, `exp`, `pow`, `sin`, ...). The export replaces the math library's symbol in the binary, and as soon as any reachable code calls `f64::ln()` etc. the module fails validation with "type mismatch: expected i32, found f64". Use `#[wasm_bindgen(js_name = ...)]` (see the console helpers in `src/lib.rs`). This, not closures, was the cause of the "WASM type mismatch" errors seen earlier in the project.
- Use deterministic RNG instead of thread_rng for RANSAC

### iOS Safari Considerations
- DeviceMotion requires explicit user permission via tap interaction
- Handle camera permission quirks specific to Safari
- HTTPS required for sensor access

## Related Projects

This engine is designed to integrate with **QUAR Dashboard** (`../QUAR_DASHBOARD/`), a B2B SaaS platform for 3D AR model management that uses Google Model Viewer for preview.
