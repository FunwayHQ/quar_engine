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
- **Version 0.4.0** (crate and SDK; git tag `v0.4.0`, 2026-12-12). Nothing is published on crates.io or npm. Changes since go under `[Unreleased]` in CHANGELOG.md.
- **6DoF tracking works and is verified against ground truth** (`tests/`) and on recordings from an iPhone. WASM is ~489KB uncompressed, ~205KB gzipped.
- 578 unit tests + 49 ground-truth tests (Rust), 540 SDK tests (TypeScript)
- **Connected to the tracker**: FAST-9 + grid NMS, pyramidal Lucas-Kanade, five-point essential matrix in MSAC with nonlinear refinement, keyframe-relative pose, a map of triangulated points with the pose fitted to it (`map.rs`, `map_pose.rs`, `tracker_6dof/mapping.rs`), and the gyroscope for rotation (`src/tracker/gyro.rs`)
- **Present as modules with unit tests but NOT connected to the tracker**: bundle adjustment, loop closure, VIO / IMU preintegration (accelerometer), Kalman filter, position stabilizer, `robust.rs`. (The plane detector is not in the tracker either, but the hit-testing and rocket demos use it on the tracker's map: `LevelFinder` in `docs/assets/quar-demo.js`.) A local bundle adjustment over the last five keyframes was tried at each new keyframe on 2026-12-12 and left out: no measurable gain on the simulated room or the recordings, and unbounded it once let the map run away. The tracker and its handle no longer carry any wiring for them (removed 2026-12-11: it was never reached by `process_frame`), and neither does the 2D tracker (`TrackerHandle`), which is gone with `flow_compensation.rs` and `rotation.rs`.
- QR codes are found, read (versions 1 to 6) and located with their tilt; image targets (ORB + homography + planar pose) work; see limits below
- Pure-Rust linear algebra (no external math dependencies)
- **TypeScript SDK** in `/sdk/` (builds to ES/CJS modules; not on npm; does not contain the engine, which it is given by `wasmUrl` or `engineModule`). `npm run typecheck`, `npm run lint` (no warnings allowed) and `npm test` pass. It wraps the engine's real interface as of 2026-12-12. **`sdk/src/contract/` keeps it that way**: `engine.ts` fails the type check if a wrapper's idea of an engine handle no longer fits `docs/pkg/quar_engine.d.ts` (rebuild `docs/pkg` first when the engine's interface changes), and `readme.ts` compiles every example of `sdk/README.md` (change both together). Jest does not type-check the tests (`isolatedModules`), so hand-written stand-ins prove nothing about the engine's interface; the contract does

### Tracker Contract (do not break)
- **Pose** returned by `Tracker6DoFHandle::process_frame` is the camera's orientation and position **in the world** (camera-to-world), CV axes. The world frame is the first frame's camera frame.
- **Composition** from a keyframe: `R_wc = R_wc_kf * R^T`, `C = C_kf + R_wc_kf * (-R^T t) * baseline`, where `(R, t)` maps keyframe-camera coordinates to current-camera coordinates.
- **Scale**: one camera cannot measure distance. Positions are scaled so that the median scene point is `scale` units away (`DEFAULT_SCENE_DEPTH = 1.5`). `set_scale` / `get_scale` mean this assumed scene distance, not "meters per unit".
- **Thresholds** in config are pixels (`ransac_threshold_px`), converted to normalized units with the focal length. `sampson_distance` returns the *squared* distance.
- **Default intrinsics**: 70 degree field of view along the *longer* side of the frame (`DEFAULT_FIELD_OF_VIEW_DEG`), square pixels. Feed frames at the camera's own aspect ratio (never stretch to 640x480).
- **The field of view has to be about right** (`set_field_of_view(degrees)`, `set_intrinsics`; both restart tracking). Assuming a lens narrower than the real one is the costly mistake: in simulation a true 70 against an assumed 60 makes the pose about seven times shakier, while assuming 10 degrees too wide costs little. On an iPhone (recordings of 2026-12-11) the camera's turning matches the gyroscope's at about 70-72 degrees and the pose is steadiest at 67.5-72.5; with 60 assumed, the rotation error against the gyroscope was three to five times larger. The demos keep one value per device (`cameraFieldOfView()` in `quar-demo.js`, a slider in the 6DoF demo) and pass it to every tracker they create (`newTracker`).
- **Turning without travelling** is fitted as a rotation only (`src/tracker/rotation_fit.rs`): each frame the tracker fits both a pure rotation (three unknowns) and the full essential-matrix solution (five), and takes the rotation when it explains at least 90% of the matches the full solution does. With no real travel the full solution lets a turn error pass as a sideways step, which made the pose wobble.
- **Tracks that disagree with the motion three frames running are dropped** (`track_misses`). A match counts against its track only if it fits neither the rotation nor the full solution, so near points showing parallax are kept.
- **Smoothing is off by default and applied to the output only** (`src/tracker/pose_filter.rs`, a "1 euro" speed-adaptive low-pass; `set_smoothing(0..1)`). Do not turn the default back on without measuring: on the iPhone recordings every strength made virtual objects slide more against the picture (a hand never holds still, and a smoothed pose trails it). The estimate itself stays unfiltered. With the gyroscope in use a smoothed orientation is carried forward by the gyroscope's turn. It assumes about 30 frames per second.
- **The gyroscope is given raw and is not trusted on arrival.** `push_rotation_rate(time_ms, alpha, beta, gamma, screen_angle)` takes `devicemotion.rotationRate` exactly as the browser reports it; frames must come through `process_frame_at(rgba, w, h, time_ms)` (capture time, same clock), otherwise the gyroscope is ignored. `src/tracker/gyro.rs` scores every axis order (standard or WebKit) and frame delay (-20 to 150 ms) against the camera's own turning over 10-frame windows, and uses the gyroscope only when one accounts for at least 80% of the camera's turning and beats the other axis order by 20 points (`gyro_status()`: none / checking / used / rejected). Evidence fades, so the delay keeps settling and a gyroscope that stops agreeing is dropped. Never convert or reorder the rates in JavaScript.
- **What the gyroscope does once used**: its turn since the keyframe is an independent witness. A turn of the picture beyond it is travel (a camera passing a flat or distant scene looks like a camera turning); the pose is a mixture of the "turned" and "turned and travelled" explanations while that travel is between half of `min_parallax` and `min_parallax` (plus a timing allowance), so there is no step. While travelling, the rotation is refined from the gyroscope's value with a prior (`refine_with_rotation_prior`), and the travel direction comes from a two-point solver with the rotation known (`travel_given_rotation`). With no usable picture the orientation follows the gyroscope. A contradicted gyroscope changes nothing: tracking is then bit-identical to camera only (tested).
- **Orientation and position must belong to the same explanation of the picture.** Wherever travel is only partly taken up (`travel_share`), both are mixed with the same share. Scaling the position alone makes objects slide.
- **`frame_report()`** says what was decided for the last frame (mode, inlier counts, parallax, travel share, gyroscope gap, what the gyroscope was checked against, mapped points in use / found again / held). Use it when a recording misbehaves. `QUAR_TRACE=1 cargo test --test tracker_ground_truth <name> -- --nocapture` prints it per frame for a simulated session.
- **Translation needs parallax**: while the rotation-only fit explains the matches (and, with the gyroscope, agrees with it), and below about half of `min_parallax` otherwise, the tracker reports the keyframe's position, so pure rotation does not produce fake translation.
- **Once a map exists, the pose comes from it.** A track is placed in the map when its two sight lines (first sighting and now) open 1.5 degrees and meet within 2 px, and placed again when the angle has grown 1.6 times. With 12 mapped points in view, spread over a quarter of the frame each way (8 to keep going), the pose is fitted to them (`pose_from_map`: robust Gauss-Newton, then again on the points that fit), started from the keyframe estimate and with the rotation held to it, or to the gyroscope's where that is in use (0.15 degrees). A fit that leaves most points out, or lands far from where it started, is refused and the keyframe estimate stands. A few mapped points left to themselves would trade a turn for a step: do not drop the rotation prior from the pose.
- **Points that left the view stay in the map** with an 11x11 patch and are taken up again by a track that sits where they should appear and looks like them (correlation 0.85, clearly better than the runner-up). This, not anything global, is what keeps drift from growing. After the picture was lost, the search is wider, runs every frame, and the first pose back on the map starts a new keyframe and discards sightings noted from the mistaken pose.
- **The scale is set once**, when the map begins; travel between keyframes is then measured against the mapped points' distances (`baseline_from_map`), not against the scene-distance assumption again. `set_scale` rescales map, poses and sightings together.
- **What the gyroscope is checked against**: the mapped points' own account of the orientation (the same fit with no prior, when 30 points spread over half the frame fit), otherwise the chain of keyframe matches (`picture_keyframe_orientation`, which the map and the gyroscope never touch). When the witness changes, the frames under comparison are carried over through a frame both saw (`Gyro::carry_comparison_to`); never restart the comparison there, and never show the gyroscope an orientation that leaned on it.
- **Features are topped up below 100** (`min_features`), up to 150. Fewer and a phone tracks on 30 to 50 points, which showed as glitches while travelling.

### Recordings from a real device
- `docs/record.html` (+ `docs/assets/quar-record.js`) saves a session as a zip: `session.json` (frame times, the engine's live answers, raw `devicemotion` / `deviceorientation` readings, settings) plus every frame as a `.pgm` grey image. The grey is computed with the engine's own formula, whose weights sum to 256, so a replayed frame is bit-identical to what the engine saw. Format version 2 also says which gyroscope readings the engine had been given before each frame (`motionSeq` per frame; `seq`, `fedTime`, `screenAngle` per reading; `motionSeqAtStart`), which is what makes a session with the gyroscope replay exactly. Call `recorder.addFrame` straight after the engine has processed the frame, and `recorder.begin()` straight after creating the tracker.
- `node tools/replay.mjs recording.zip` replays it and must report "Matches the poses recorded on the device exactly" when run with the same engine build. It also compares the camera's turning with the gyroscope's (delay, axis correspondence) and `--fov-search` finds the lens. Options: `--smoothing`, `--scale`, `--fov`, `--gyro on|off`, `--slide`, `--floor` (level surfaces in the map, as the demos look for them), `--csv` (per frame, with the engine's `frame_report`).
- **`--slide` is the measure that matters for what a person sees.** It follows points of the picture through the recording by appearance alone (independently of the engine), pins a virtual object to each at the distance that suits the poses best, and reports how far the objects shift together against the picture per frame and how far they end up from their points. `QUAR_SLIDE_FRAMES=12` lists the worst frames with the engine's own account of each. Judge a tracking change by this on the recordings, not by the gyroscope comparison (which is circular once the engine uses the gyroscope).
- On the four iPhone recordings of 2026-12-11 (360x640, px per frame, as shown; before = smoothing 0.5, no gyroscope): still 0.36 -> 0.04, turning 1.81 -> 0.28, sideways 2.65 -> 0.26, floor tilt 0.71 -> 0.08. Camera only: 0.04, 0.42, 0.28, 0.08. (With the gyroscope but before the map and the weighted turn fit: 0.08, 0.31, 0.39, 0.15.) A map forms in "sideways" and "floor tilt" only; in "turning" the camera does not travel.
- Level surfaces on those recordings (`--floor`): "sideways" finds the desk top (the middle of the picture lands on it in 75 of 241 frames, where the desk is under it); "floor tilt" finds a cabinet top but not the floor, which is seen only while the phone tilts without travelling, so the ring never lands on a mapped surface there and the demos use the set distance.
- Recordings contain camera pictures: never commit them.
- What real recordings have shown so far (iPhone, iOS 18, Safari): 360x640 processing frames at 30 per second; the engine takes about 3 ms a frame on the device; `requestVideoFrameCallback` gives a regular `captureTime` (the callback time itself wanders by 10 ms and more); frames are stamped about 40 ms after the motion they show, by the gyroscope's clock (the engine finds 37 to 44 ms; `devicemotion` events are stamped when delivered, 60 a second); **WebKit names the gyroscope rates in X, Y, Z order** (`alpha` about X, `beta` about Y, `gamma` about Z) where the standard says Z, X, Y; `accelerationIncludingGravity` has the opposite sign to the standard and `interval` is in seconds.

### Tests of what is shipped
- `node --test tests/wasm/engine.test.mjs` runs the built WASM package (`docs/pkg`, or `QUAR_PKG=dir`): loading, settings, the landing page's simulated room within drift bounds, three rounds of it without a restart (drift must not build up), determinism, QR codes found, read and located, the gyroscope checked then used (both axis orders), a synthetic recording replayed exactly with a known gyroscope delay recovered, and one made with the gyroscope replayed exactly reading by reading.
- `cd tests/site && npx playwright test` (Node, `@playwright/test` pinned to 1.60.0) serves `docs/` and checks the landing page and every demo with Chromium's fake camera: no errors, readings shown, version tags on every request. QR and image-target detection are tested by replacing `getUserMedia` with a canvas showing `assets/qr-landing.svg` / `assets/demo-target.jpg`. A new demo page must be added to `DEMOS` in `tests/site/site.spec.mjs` and linked from the landing page (a test compares the two).
- Both run in CI (WASM job and "Site Tests").

### Ground-Truth Tests (the tests that matter)
- `tests/solver_ground_truth.rs` - solvers on exact and noisy correspondences
- `tests/tracker_ground_truth.rs` - renders a synthetic scene along a known camera path and runs the whole tracker (`cargo test --test tracker_ground_truth -- --ignored --nocapture report` prints a diagnostic table)
- `tests/common/mod.rs` - scene, renderer, helpers
- `tests/qr_ground_truth.rs` - QR codes written by segno, an encoder that shares no code with the engine (`tests/data/qr_codes.txt`, made by `tests/data/make_qr_codes.py`; needs `pip install segno` in a scratch environment to regenerate): read as grids, with damage, and drawn into pictures as a camera at a known pose would see them. `-- --ignored --nocapture qr_report` lists how every code fares in every view; `qr_one` (with `QUAR_CODE`, `QUAR_VIEW`) looks at one; `qr_timing` times it
- Unit tests alone are not evidence that tracking works: the project once had 543 passing tests while the tracker returned the identity pose for every input. A change to tracking math needs a ground-truth test.

### Known Limits
- **Drift**: held down by the map while the camera stays near what it has mapped (simulated room: 2.5 to 2.9 px over six rounds, where it used to reach 12.4). No relocalization from scratch and no loop closure: after wandering far, or after losing the picture and moving a long way, tracking goes on from wherever it thinks it is.
- **The map's scale is whatever the first keyframes gave it.** In the simulated room reported travel is 6 to 12% long against the room's own convention for the scene distance; this is not an error a camera could see, but it shows as about 1.5 px of the landing page's drift reading.
- **A surface is mapped only while the camera travels.** Tilting down to a floor on the spot does not map it.
- **Planar scenes** (a floor only) have the usual two-solution ambiguity for small motions.
- **QR**: read up to version 6 (41 modules a side), digits / capitals / bytes; no kanji, no larger versions. A code that is not read is outlined with its fourth corner completed as a parallelogram (pose of a code facing the camera; `tilt_measured` false), and only if its finder patterns sit as those of a code facing the camera. Reading has been checked on drawn pictures and the landing page's code through a canvas, not on a phone. A version 1 code costs about 3 ms more per frame than others (its grid is focused, having no alignment pattern).
- **Image targets**: a template is described at its own size and at smaller sizes (pyramid, factor 1.2), on a smoothed image. It is found from about a fifth of the frame up to filling it, but not when it appears *larger* than the registered image, so register it at about the frame's size.
- **Real-phone evidence is four recordings from one iPhone** (Safari, 2026-12-11), replayed; besides that, simulated scenes, Node, and headless desktop Chromium with a fake camera. Android is untested, including how its browsers name and time the gyroscope (the engine's own check decides per device).
- **The gyroscope is assumed free of bias**, as iOS and Android deliver it (0.05 degrees per second measured on the iPhone). A browser handing out raw, biased rates would show as slow position drift while standing still.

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
# the pages that load it (all three: `make site`; the pages alone: `make pages`)
wasm-pack build --target web --release --out-dir docs/pkg
gzip -9 -c docs/pkg/quar_engine_bg.wasm > docs/pkg/quar_engine_bg.wasm.gz
python3 scripts/build-site.py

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
- `src/tracker/tracker_6dof.rs` - The 6DoF tracker: state, settings and the frame loop. Its two child modules hold the steps: `tracker_6dof/keyframe.rs` (motion since the keyframe: turn or turn-and-travel, travel share, what the gyroscope adds) and `tracker_6dof/mapping.rs` (pose from the map, finding lost points again, placing new ones)
- `src/tracker/track.rs` - A followed point: where it is, where the keyframe had it, its map point, its first sighting
- `src/tracker/map.rs` - The map: points with a position and a patch of picture to know them by; `meeting_point` of two sight lines
- `src/tracker/map_pose.rs` - `pose_from_map`: the pose that makes mapped points fall where they are seen (robust, optional rotation prior)
- `src/tracker/essential_pure.rs` - Pure-Rust Essential matrix (8-point, MSAC, decomposition, pose selection, nonlinear refinement)
- `src/tracker/five_point.rs` - Nister five-point solver and its MSAC wrapper (what the tracker uses)
- `src/tracker/triangulation.rs` - DLT triangulation, depth validation
- `src/tracker/linalg.rs` - Pure-Rust linear algebra (Vec2, Vec3, Mat3, SVD, eigensolvers)
- `src/tracker/robust.rs` - RANSAC flow filtering, feature quality, tracking confidence, grid distribution (library code; the tracker does not use it)
- `src/tracker/gyro.rs` - The gyroscope as the 6DoF tracker uses it: raw readings, the check against the camera (axis order, delay), integration between frame times
- `src/tracker/rotation_fit.rs` - Rotation-only fit between two views (Kabsch on bearing vectors, RANSAC with each hypothesis refitted on its support, then a weighted polish so that matches dragged a little count for little)
- `src/tracker/pose_filter.rs` - Output smoothing (off by default)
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
- `src/qr_target/mod.rs` - QrDetectorHandle WASM bindings; candidates are tried best-looking first and reading decides; pose from corners
- `src/qr_target/finder.rs` - QR finder pattern detection (1:1:3:1:1 ratio), clustering, triples that pass for a symbol (`facing` marks those that would pass for one seen square on)
- `src/qr_target/grid.rs` - from the picture to the grid of modules: each finder pattern measured for itself (`measure_finder`), the grid through all measured points (`grid_through`), the alignment pattern for versions 2 and up, focusing (`focus_grid`) for version 1
- `src/qr_target/decode.rs` - from the grid to text: format information, masks, codeword order, blocks, segments (versions 1 to 6)
- `src/qr_target/reed_solomon.rs` - GF(256) Reed-Solomon correction (and the check codewords, for tests)

**Homography:**
- `src/tracker/homography.rs` - DLT algorithm, RANSAC, decomposition to R/t, `pose_from_planar_homography` (pose of a known planar target; use this, not the two-view decomposition, for QR codes and image targets)

**Memory & Performance:**
- `src/memory/arena.rs` - Arena allocator, FixedVec
- `src/memory/frame_pool.rs` - Frame buffer pool
- `src/adaptive/mod.rs` - Adaptive quality controller
- `src/profiling/mod.rs` - Performance timing

**Landing page and demos (`/docs/`, served by GitHub Pages from `main`):**
- `docs/index.html` + `assets/quar-site.css` + `assets/quar-hero.js` - landing page; the hero runs the real tracker on a simulated room (`assets/quar-sim.js`, in `assets/hero-worker.js`), round and round the same path without restarting it
- `docs/assets/quar.css` - design tokens (palette from the logo), buttons, viewfinder brackets, demo chrome
- `docs/assets/quar-demo.js` - shared demo helpers: camera start, `FrameGrabber` (frames at the camera's aspect ratio), cover-fit mapping, `applyPose`, readout, `watchGravity` (which way is up, from the orientation sensor; the tracker's world is aligned with the *screen* at start, so anything level needs it), `watchMotion` (hands the gyroscope to every tracker made with `newTracker`), `trackFrame` (a frame with its capture time), `TargetAnchor` (a QR code or image target of known size, seen from two places a few centimetres apart, gives the tracker's units per metre and the target a place in the tracker's world; scene axes throughout; `forget()` it with every new tracker) and `LevelFinder` (level surfaces in the tracker's map: the heights at which mapped points gather, each confirmed by the engine's plane detector; `under(origin, direction)` gives the surface a line of sight lands on, only where that surface's own points are; it needs "up" as it was when the tracker was created, not the live reading). `watchMotion` / `watchGravity` must be the first awaits in the start handler: iOS grants the sensors only from a tap, and both go through one `requestSensorAccess()`
- `docs/assets/tracker-worker.js` - tracker in a module worker (worker demo)
- `docs/rocket-demo.html` + `docs/assets/quar-rocket.js` - the toy rocket: floor hit test to place the pad (as in `hit-testing.html`: on a mapped level surface where the ring lands on one, otherwise a set distance below the phone; the site is sized by that distance, never by `set_scale`, which would rescale the tracker's world), then a flight (`Flight`: countdown, climb, parachute, landing) of a rocket built from Three.js shapes (`buildLaunchSite`). The site brings its own light and casts shadows on the real floor through a `ShadowMaterial` plane; the page must switch the renderer's shadow map on. `Flight.update(dt)` walks long gaps between drawn frames in short steps, so the flight keeps real time on a slow device. `tests/site` runs the whole flow.
- Every demo page uses the same chrome: start screen with the logo, readout bar, brackets coloured by tracking state. Copy is plain sentence case and does not claim what is not measured.
- **The demo pages in `docs/` are built, not written**: `scripts/build-site.py` puts `site/layout.html` (the shell every demo shares) together with `site/demos/<name>.html` (fields `title`, `lede`, `note`, optional `heading`, `button`, `three: yes`; blocks `<stage>`, `<script>`, optional `<style>`, `<start>`). Edit the source and run the script; a hand edit of a built page is overwritten, and `--check` (in CI) fails on it. `docs/index.html` is hand-written. A page in `docs/` without a source is an error.
- `examples/*.html` are copies of three demos with `../docs/assets/` paths, written by the same script
- **Three.js is hosted with the site** (`docs/assets/vendor/three.module.min.js`, release 160, with its licence); the import map of every page that uses it points there. No page loads anything from another server.
- **Version tags**: every reference to a script, stylesheet or the engine in `docs/` carries `?v=<hash>` (written by `scripts/build-site.py`, checked in CI). GitHub Pages caches files for ten minutes, and an untagged page can be paired with a stale script or engine ("set_smoothing is not a function", or a start button that does nothing). Run the script after any change to `docs/pkg`, `docs/assets` or `site/`; in a source, write a new reference with `?v=0`.

**TypeScript SDK (`/sdk/src/`):**
- `index.ts` - `QuarEngine`: camera, engine, gyroscope and a Three.js camera put together. Frames go to the tracker at the camera's own aspect ratio (a canvas of its own, not the page's), with `performance.now()` as their time; the connected camera gets the pose and a field of view that matches the picture as the canvas shows it (`coverFieldOfViewY`)
- `ar/Tracker6DoF.ts` - the tracker wrapper: `processFrame(frame, timeMs?)`, `pushRotationRate`, gyroscope status, `frameReport()`, `sceneDistance` / `smoothing` / `fieldOfView`, the map, `applyToCamera()`
- `ar/HitTesting.ts` - Hit test API, screen-to-ray conversion, plane intersection. The engine's result objects are freed after reading; 64-bit plane ids (BigInt) become numbers
- `ar/Anchor.ts` - World-locked anchors, Object3D integration, persistence
- `imu/IMUManager.ts` - DeviceMotion access. `feedTracker(tracker)` hands the gyroscope over raw; its own readings are in device axes under an axis order (`standard` or `webkit`) that `ARSession.setIMU` sets from what the tracker found
- `three/ARHelpers.ts` - ARSession (tracker + IMU + hit tester + anchors), PlacementReticle, createARSceneFactory
- `worker/` - `WorkerBridge` (frames with capture times, gyroscope readings and tracker settings to the worker), `AetherWorker`, frame buffers
- `lighting/LightingEstimator.ts` - WASM wrapper, temporal smoothing
- `lighting/LightingManager.ts` - Three.js light integration, auto-updates
- `debug/DebugOverlay.ts` - FPS counter, tracking stats, plane visualization
- `utils/CoordinateSystem.ts` - CV-to-Three.js conversions, `deviceToCameraAccel` (the engine's own conversion for a screen angle), `coverFieldOfViewY`, matrix/quaternion ops
- `contract/` - compile-time checks only (see Current Status)

### Performance Targets
- Tracking loop: <16ms (60 FPS) on high-end devices
- WASM binary: <3MB gzipped (currently ~205KB)
- Measured: `process_frame` takes about 7-16 ms on a laptop (480x360 to 640x480); 3-4 ms on an iPhone at 360x640 in recordings made before the gyroscope work (not re-measured since)
- Motion-to-photon latency: <30ms

## API Design

### WASM Bindings (Rust)
```rust
// 6DoF Tracker (rotation + translation)
let tracker = Tracker6DoFHandle::new(width, height);
let pose = tracker.process_frame(&rgba_data, width, height);
// With the gyroscope: readings as the browser gives them, frames with their capture time
tracker.push_rotation_rate(time_ms, alpha, beta, gamma, screen_angle);
let pose = tracker.process_frame_at(&rgba_data, width, height, time_ms);
let scale = tracker.get_scale();
tracker.set_scale(2.0); // assumed distance to the typical scene point (default 1.5)
```

### JavaScript Usage
```javascript
import init, { Tracker6DoFHandle, version } from './pkg/quar_engine.js';

await init();
console.log('QUAR Engine:', version());

const tracker = new Tracker6DoFHandle(640, 480);

// The gyroscope, exactly as the browser reports it (the engine checks it
// against the camera before using it):
window.addEventListener('devicemotion', (e) => {
  const r = e.rotationRate;
  if (r && r.alpha !== null) tracker.push_rotation_rate(e.timeStamp, r.alpha, r.beta, r.gamma, screen.orientation.angle);
});

// Per camera frame (requestVideoFrameCallback), with its capture time:
const pose = tracker.process_frame_at(imageData.data, 640, 480, metadata.captureTime ?? now);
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
