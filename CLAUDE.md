# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**QUAR Engine** is a Rust-based WebAR SLAM engine targeting 60FPS markerless 6DoF tracking in the browser. It uses Rust compiled to WebAssembly for computer vision, with a TypeScript SDK for Three.js integration.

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
- **Sprint 9: Three.js SDK** - ARSession, HitTester, AnchorManager, Tracker6DoF wrapper, DebugOverlay, CoordinateUtils (440 SDK tests; the session, HitTester and AnchorManager were replaced in 2026-12 by the AR session of phase 2)
- **Sprint 11: Lighting Estimation** - Histogram-based ambient analysis, directional light from luminance gradient, color temperature via McCamy's approximation, LightingManager for Three.js (67 Rust tests, 54 SDK tests)
- **Sprint 12: Production Hardening** - README.md, sdk/README.md, CHANGELOG.md, examples directory, documentation polish
- **Sprint 13: Image Target & QR Detection** - Homography DLT/RANSAC/decomposition, image target detection with ORB matching, QR finder pattern detection (1:1:3:1:1 ratio), pose estimation from planar targets (39 tests)

### Current Status
- **Version 0.4.0** (crate and SDK; git tag `v0.4.0`, 2026-12-12). Nothing is published on crates.io or npm. Changes since go under `[Unreleased]` in CHANGELOG.md.
- **6DoF tracking works and is verified against ground truth** (`tests/`) and on recordings from an iPhone. WASM is ~618KB uncompressed, ~255KB gzipped (release build: LTO, opt-level 3, wasm-pack's wasm-opt pass; GitHub Pages sends it gzipped).
- 589 unit tests + 70 ground-truth tests (Rust), 468 SDK tests (TypeScript), 40 site tests (Playwright), 16 tests of the built package (Node)
- **Connected to the tracker**: FAST-9 + grid NMS, pyramidal Lucas-Kanade, five-point essential matrix in MSAC with nonlinear refinement, keyframe-relative pose, a map of triangulated points with the pose fitted to it (`map.rs`, `map_pose.rs`, `tracker_6dof/mapping.rs`), the gyroscope for rotation (`src/tracker/gyro.rs`), which way is up from the orientation sensor (`src/tracker/up.rs`), and the floors, table tops and walls found in the map, with hit tests on them (`src/tracker/surfaces.rs`)
- **Present as modules with unit tests but NOT connected to the tracker**: bundle adjustment, loop closure, VIO / IMU preintegration (accelerometer), Kalman filter, position stabilizer, `robust.rs`. (The earlier plane detector, `src/plane/`, was removed on 2026-12-13 with the SDK's `HitTester`, its last user: the tracker finds surfaces itself.) A local bundle adjustment over the last five keyframes was tried at each new keyframe on 2026-12-12 and left out: no measurable gain on the simulated room or the recordings, and unbounded it once let the map run away. The tracker and its handle no longer carry any wiring for them (removed 2026-12-11: it was never reached by `process_frame`), and neither does the 2D tracker (`TrackerHandle`), which is gone with `flow_compensation.rs` and `rotation.rs`.
- QR codes are found, read (versions 1 to 6) and located with their tilt; image targets (ORB + homography + planar pose) work; see limits below
- Pure-Rust linear algebra (no external math dependencies)
- **TypeScript SDK** in `/sdk/` (builds to ES/CJS modules; not on npm; does not contain the engine, which it is handed). At its top is one AR session (`ARSession`, `sdk/src/session/`) with two back ends, the engine and the browser's own AR (WebXR); see "The AR session" below. The site's placing demos run on it through `docs/assets/quar-sdk.js` (`npm run build:site`). `npm run typecheck`, `npm run lint` (no warnings allowed) and `npm test` pass. It wraps the engine's real interface as of 2026-12-12. **`sdk/src/contract/` keeps it that way**: `engine.ts` fails the type check if a wrapper's idea of an engine handle no longer fits `docs/pkg/quar_engine.d.ts` (rebuild `docs/pkg` first when the engine's interface changes), and `readme.ts` compiles every example of `sdk/README.md` (change both together). Jest does not type-check the tests (`isolatedModules`), so hand-written stand-ins prove nothing about the engine's interface; the contract does

### Tracker Contract (do not break)
- **Pose** returned by `Tracker6DoFHandle::process_frame` is the camera's orientation and position **in the world** (camera-to-world), CV axes. The world frame is the first frame's camera frame.
- **Composition** from a keyframe: `R_wc = R_wc_kf * R^T`, `C = C_kf + R_wc_kf * (-R^T t) * baseline`, where `(R, t)` maps keyframe-camera coordinates to current-camera coordinates.
- **Scale**: one camera cannot measure distance. Positions are scaled so that the median scene point is `scale` units away (`DEFAULT_SCENE_DEPTH = 1.5`). `set_scale` / `get_scale` mean this assumed scene distance, not "meters per unit".
- **Thresholds** in config are pixels (`ransac_threshold_px`), converted to normalized units with the focal length. `sampson_distance` returns the *squared* distance.
- **Default intrinsics**: 70 degree field of view along the *longer* side of the frame (`DEFAULT_FIELD_OF_VIEW_DEG`), square pixels. Feed frames at the camera's own aspect ratio (never stretch to 640x480).
- **The field of view has to be about right** (`set_field_of_view(degrees)`, `set_intrinsics`; both restart tracking). Assuming a lens narrower than the real one is the costly mistake: in simulation a true 70 against an assumed 60 makes the pose about seven times shakier, while assuming 10 degrees too wide costs little. On an iPhone (recordings of 2026-12-11) the camera's turning matches the gyroscope's at about 70-72 degrees and the pose is steadiest at 67.5-72.5; with 60 assumed, the rotation error against the gyroscope was three to five times larger. The demos keep one value per device (`cameraFieldOfView()` in `quar-demo.js`, a slider in the 6DoF demo) and pass it to every tracker they create (`newTracker`).
- **Turning without travelling** is fitted as a rotation only (`src/tracker/rotation_fit.rs`): each frame the tracker fits both a pure rotation (three unknowns) and the full essential-matrix solution (five), and takes the rotation when it explains at least 90% of the matches the full solution does. With no real travel the full solution lets a turn error pass as a sideways step, which made the pose wobble.
- **Tracks that disagree with the motion three frames running are dropped** (`Track::misses`, `MAX_TRACK_MISSES`). A match counts against its track only if it fits neither the rotation nor the full solution, so near points showing parallax are kept.
- **Smoothing is off by default and applied to the output only** (`src/tracker/pose_filter.rs`, a "1 euro" speed-adaptive low-pass; `set_smoothing(0..1)`). Do not turn the default back on without measuring: on the iPhone recordings every strength made virtual objects slide more against the picture (a hand never holds still, and a smoothed pose trails it). The estimate itself stays unfiltered. With the gyroscope in use a smoothed orientation is carried forward by the gyroscope's turn. It assumes about 30 frames per second.
- **The gyroscope is given raw and is not trusted on arrival.** `push_rotation_rate(time_ms, alpha, beta, gamma, screen_angle)` takes `devicemotion.rotationRate` exactly as the browser reports it; frames must come through `process_frame_at(rgba, w, h, time_ms)` (capture time, same clock), otherwise the gyroscope is ignored. `src/tracker/gyro.rs` keeps, for every way of reading it (axis order standard or WebKit, frame delay -20 to 150 ms: 28 in all), a record of the turn since the keyframe, and every frame weighs each against the matches between the keyframe and the current frame that the tracker's own explanation accepted: does that turn explain them, alone or with a direction of travel fitted to it (`weigh_matches`)? A reading is used once it has explained 90% of the matches over ten frames' worth of turning, failed in at most 15% of the frames, and the other axis order is clearly worse; it is dropped under 85% or over 15% (`gyro_status()`: none / checking / used / rejected). The delay is the one that costs least, with a preference for the usual 40 ms that fades as evidence comes in. Evidence fades too, so the delay keeps settling and a gyroscope that stops agreeing is dropped. Never convert or reorder the rates in JavaScript.
- **The gyroscope is checked against the matches, never against an orientation.** Until 2026-12-12 it was held to the camera's own account of its turning. A camera sliding past a flat or distant scene reads its travel as a turn, so a gyroscope that rightly reported no turn was rejected (the desk recording: "1% of the camera's turning accounted for"), and camera-only tracking then leapt 20 to 73 px for eight frames. The witnesses that check needed (`picture_keyframe_orientation`, the map's fit without a prior, `Gyro::carry_comparison_to`) are gone; do not bring them back. `sliding_past_a_wall_does_not_turn_the_gyroscope_away` holds this.
- **A reading can be remembered.** `set_gyro_reading(axis_order, delay_ms)`, given before the first reading, puts the gyroscope to use from the first frame. It stays on trial: a wrong one is dropped within half a second and the right one found. The demos keep what the engine found in `localStorage` (`quar-gyro-reading`: `rememberedGyroReading`, `noteGyroReading`, handed over by `newTracker`), the SDK's AR session does the same (`rememberedGyroReading` / `noteGyroReading` in `session/engine/tracker.ts`), and a recording says what its tracker was given (`settings.gyroReading`).
- **`gyro_waiting_for()` says why the gyroscope is still being checked**: "turning" (the phone has hardly turned since the keyframe, so every reading says the same), "readings" (no reading's record of the turn reaches from the keyframe to the frame: readings more than 100 ms apart, `HOLE_MS`, leave a hole), "matches" (fewer than 20), "times" (frames without their capture time); "" when frames are weighed. It is the commonest outcome of the last ten frames or so (`Gyro::note`, `Weighing`). The demos put it in words beside "Checking" (`watchMotion().label(tracker)`). A page handed readings fewer than about ten times a second never gets a verdict: on an iPhone recording replayed that way the status stays "checking" for good.
- **When the gyroscope comes into use, orientation and position are put right together** (within the first 300 frames, which is as long as the gyroscope's record since the first frame can be vouched for). If the camera's own orientation is more than half a degree from that record it is replaced, and the position moves to where the scene's typical point straight ahead is seen where it was: the turn taken back was travel (or, after a wrong reading, the travel was a turn). A new keyframe starts and a map built so far is forgotten. Replacing the orientation alone made everything placed so far step across the picture (19.8 px in simulation, 7.7 px on the desk recording).
- **What the gyroscope does once used**: its turn since the keyframe is an independent witness. A turn of the picture beyond it is travel (a camera passing a flat or distant scene looks like a camera turning); the pose is a mixture of the "turned" and "turned and travelled" explanations while that travel is between a sixth and a half of `min_parallax` (plus a timing allowance: 3 ms of the change in turn rate since the keyframe), so there is no step. While travelling, the rotation is refined from the gyroscope's value with a prior of 0.03 degrees (`refine_with_rotation_prior`; it was 0.15, and the orientation wandered up to 4.6 degrees from the gyroscope's own record over a recording, now under 0.2), and the travel direction comes from a two-point solver with the rotation known (`travel_given_rotation`). With no usable picture the orientation follows the gyroscope. A contradicted gyroscope changes nothing: tracking is then bit-identical to camera only (tested).
- **Orientation and position must belong to the same explanation of the picture.** Wherever travel is only partly taken up (`travel_share`), both are mixed with the same share. Scaling the position alone makes objects slide.
- **`frame_report()`** says what was decided for the last frame (mode: first / turned / travelled / held / unmatched / restarted; inlier counts, parallax, travel share, gyroscope gap, whether the gyroscope was weighed against this frame's matches (`gyro_evidence`), mapped points in use / found again / held). Use it when a recording misbehaves. `QUAR_TRACE=1 cargo test --test tracker_ground_truth <name> -- --nocapture` prints it per frame for a simulated session.
- **Translation needs parallax**: while the rotation-only fit explains the matches (and, with the gyroscope, agrees with it), and below about half of `min_parallax` otherwise, the tracker reports the keyframe's position, so pure rotation does not produce fake translation.
- **An estimate that leaps is held back.** A pose further from the last one than the recent step plus 3% of the scene distance is not taken (mode `held`: the last pose stands) unless it lands in the same place three frames running; a map fit that leaps is refused. Two views of a flat or distant scene can be read in more than one way, and the wrong reading puts the camera far from where it was a frame ago.
- **Once a map exists, the pose comes from it.** A track is placed in the map when its two sight lines (first sighting and now) open 1.5 degrees and meet within 2 px, and placed again when the angle has grown 1.6 times; a point remembers how far its sight lines had opened (`MapPoint::opened`). With 12 mapped points in view, spread over a quarter of the frame each way (8 to keep going), the pose is fitted to them (`pose_from_map`: robust Gauss-Newton, then again on the points that fit), each point counting for as much as it is well placed (a fifth for one just placed, in full from 5 degrees). The fit starts from the keyframe estimate (camera only and already on the map: also from the last pose, and the better fit is taken) with the rotation held to the gyroscope's where that is in use (0.03 degrees), otherwise to the keyframe estimate (0.15 degrees; 1.5 where 30 mapped points spread over half the frame can say better; 3 after the picture was lost). A fit that leaves most points out (with the gyroscope: fewer than 20 fitting), lands far from where it started or leaps is refused, and the keyframe estimate stands. A few mapped points left to themselves would trade a turn for a step: do not drop the rotation prior from the pose.
- **Points that left the view stay in the map** (up to 1500 points, `MAX_MAP_POINTS`; the longest unseen go first) with a piece of the picture, and are taken up again by a track that sits where they should appear and looks like them (correlation 0.85 over an 11x11 patch, clearly better than any runner-up that would have the point somewhere else: two lost points predicted within 2.5 px of each other, `SAME_SPOT_PX`, are one place). **The point is drawn again as it should look from where the camera is now** (`Looks::as_seen` in `map.rs`): it keeps a 25x25 piece of picture with the distance and the camera's X axis it was seen with, and the 11x11 patch is resampled for the present distance (from 2.2 times further off to twice as near) and the turn about the line of sight (`turned_about`). Compared as it was cut, a patch seen from 1.6 times further off matches nothing, and a wall that had been out of view was never recognised again from further back. This, not anything global, is what keeps drift from growing. After the picture was lost, the search is wider, runs every frame, and the first pose back on the map starts a new keyframe and discards sightings noted from the mistaken pose. Only a pose that comes onto the map from off it counts as found again: while the pose is taken from the map frame after frame, a keyframe estimate that differs from it is just the less informed of the two (treating that as "found again" started a new keyframe every frame, and the map could not grow).
- **A pose that has been off the map is let back onto it** (`Tracker6DoF::adrift`, 2026-12-13). After the picture was lost, or after ten frames running (`ADRIFT_AFTER`) in which the pose could not be taken from the map although it once was, the pose may have drifted from the map: lost points are then looked for within 12% of the frame's longer side (`REFIND_REACH_AFTER_LOSS`) on every frame, and a pose taken from the map is not refused for leaping. Before this the correction that took the drift back out was itself refused as a leap, and whatever had been placed stayed displaced.
- **The map has parts, and the pose is fitted to one part at a time** (`MapPoint::island`, `Tracker6DoF::island`). **A part is what was mapped in one unbroken stretch** (`begin_a_part`): a new one begins when the pose comes adrift, when a frame cannot be matched while the pose is off the map (a swing of the arm that smeared the picture: nothing says how far the camera travelled in it, so what is mapped after it is not tied to what was mapped before it by a guess), and when tracking begins again from nothing. What a drifted pose maps agrees with that pose and with itself, and weighed together with the older points it outvoted them or tied with them, so that neither set was believed. `take_pose_from_map` uses the points of the tracker's own part; `meet_another_part` looks at the followed points that sit on another part (each in turn, the one with most of them first: at least 12, spread over a quarter of the frame), fits the pose to them alone (`pose_by_another_part`: from the pose so far and from the pose a step to the side makes of it, whichever more points agree with; most must agree, or 20 with the gyroscope holding the orientation), and if they do puts the two parts together, **the younger carried over into the older** (`Map::carry_over`: a rigid move, from the pose so far to the pose found, or the other way about if the tracker stands on the older). What was placed on the older part therefore stays put. Parts that are never seen together stay apart, and the tracker stands on one at a time. Points of another part are always looked for at the wide reach, wait 45 frames (`PATIENCE_WITH_ANOTHER_PART`) for their fellows and are then let go; they are still used for the baseline (`baseline_from_map`) and for surfaces. Do not go back to fitting all mapped points together.
- **A part of the map that is not where the pose expects it is looked for anywhere in the picture** (`look_for_the_map_elsewhere`, while at least 12 unfollowed points of another part, or of the tracker's own while adrift, may be within 0.6 of a frame of the view: every 6 frames, `ELSEWHERE_INTERVAL`, after a part has begun, and after each look that finds nothing half as often, down to every 24, `ELSEWHERE_LONGEST`; a look costs 3 to 4 ms on a laptop, most of it the search of the picture for corners). After a smeared swing a part left behind can be a third of the picture from where it is expected. Up to 60 of its points, drawn as they should look now, are compared with the 600 strongest corners of the picture (FAST, one to a 4 px square; at a glance first, `Glance`, then in full); every find at 0.85 says what step of the camera would account for it, and where at least 4 finds of one part say the same step (within 5% of the scene distance) the camera's place is fitted to them (`pose_from_map`, the orientation held as elsewhere) and tried out: every lost point of that part is looked for among all the corners within 6 px of where it would then be, and if at least 12 are found, and a quarter of those that should be in view, they are taken up (by the followed point that sits there, or a new one, at most 60 new). The pose then follows through `meet_another_part` or the fit to the tracker's own part. **Do not go back to comparing lost points with the followed points only**: after a swing those sit wherever the smear left them (in one simulated room 60 of 75 old points were plainly in the picture, and a followed point sat on 3).
- **Followed points are held to what their map points look like** (`hold_to_their_looks`, in every picture that has moved no more than 2 px since the frame before). Optical flow follows whatever is under a point; in a picture smeared by a jolt the followed points slip, each by its own amount, and were then followed faithfully from where they slipped to, with the pose out by the slip for good. Each followed point with a place in the map is compared with its map point as that should look from here (`MapPoint::as_seen`, drawn again only when the view has changed by 4% in distance or 0.03 rad in roll). One that looks less like it by 0.25 than at the last look, no more than 10 frames ago, has slipped: the map point is looked for within 8 px, and the followed point is put back on it where the picture looks nearly as much like it as before (within 0.1, clear of any runner-up elsewhere), or else parted from it (the map point is then free to be found again). The comparison is with the last look and not with a fixed mark, because a true point seen from twice as far looks only 0.8 like its patch, and one in ten 0.5. If 5 or more, and over a quarter of those looked at, seem to have slipped at once and the picture shows less than three quarters of the fine detail it had at the last look (`fine_detail`), the picture is doubted instead (out of focus, shaken within one frame) and nothing is done. `frame_report()` counts both (`map_reseated`, `map_parted`).
- **Points that come back from out of view are heeded** (`heed_what_came_back`). Drift that builds up while the tracker stays on its map (a walk along another wall with footfalls) is built into everything mapped on the way, and when the camera turns back the old points, which are right, were outvoted by the newer ones, which are more: what had been hung stayed 5 px beside its place for good in two of six simulated rooms. A map point unseen for 45 frames (`LONG_UNSEEN`) when it is taken up again is marked (`Track::returned`) and not let go for 45 frames for failing to fit. When 12 such agree on a pose that fewer than half of the followed points mapped since (`MapPoint::born`) fit, what was mapped since the last of them was lost, and what was anchored since, is made a part of its own (`Map::part_off`) with the tracker standing on it, and `meet_another_part` then carries it over into the older part in the usual way.
- **What is placed is kept on anchors** (`Tracker6DoF::place_anchor`; on the handle `place_anchor(x, y, z)` gives a number or undefined, `anchor_pose(id)` gives `{ position, rotation: [x, y, z, w], located }` or null, `remove_anchor(id)`, `anchor_count()`). The tracker revises its own past (a part carried over, drift taken out, the orientation put right as the gyroscope comes into use, `set_scale`), and a thing left at a fixed position ends up beside the wall it was hung on: 12 to 21 px in three of six simulated rooms where its anchor stays within 1 px. An anchor belongs to the part of the map the tracker stood on when it was placed and moves with that part; `rotation` is how the world has been turned under it since (turn what stands on it by the same). `located` is false while the tracker stands on another part: the position is then a best guess. Anchors go at `reset()`, and a number is not given out twice. Every demo that places things uses them through `Anchors` in `quar-demo.js`.
- **A frame that cannot be matched to its keyframe at all becomes the keyframe** (`estimate_pose_with_keyframe`, step 4). A keyframe taken while a swing of the arm smeared the picture notes its points where the smear put them; nothing sharp fits that, its matches stay and its picture does not shift, so it used to stand until it was old (45 frames), every frame "unmatched" with a hundred points followed and the position kept. `after_a_smeared_swing_the_tracker_does_not_sit_out_what_follows` holds this.
- **The scale is set once**, when the map begins; travel between keyframes is then measured against the mapped points' distances (`baseline_from_map`), not against the scene-distance assumption again. Where no mapped point is in view the scene is taken to be as far as the map's typical point has been lately (`scene_depth_lately`), not the nominal distance. `set_scale` rescales map, poses and sightings together.
- **`get_settled_map_points()`** gives the points whose sight lines had opened 3 degrees when they were placed; `get_map_points()` gives all. A point just placed is known in direction far better than in distance, so anything that measures surfaces goes by the settled ones first.
- **Which way is up is the engine's business** (`src/tracker/up.rs`). `push_orientation(time_ms, alpha, beta, gamma, screen_angle)` takes `deviceorientation` readings raw, like the gyroscope's: never convert them in JavaScript. Each reading says which way is up as the camera sees it (`up_as_the_camera_sees_it`); the tracker's own orientation for the frame carries it into the world, and the readings of about ten seconds are put together (`HORIZON` 300 frames), one taken while the phone turns counting for less (`1 / (1 + (rate / 0.5 rad/s)^2)`). The latest reading before a frame is the one taken in with it. `get_up()` is a unit vector in the engine's axes (a phone held upright at the start: about `[0, -1, 0]`); `up_source()` is "assumed" (the top of the first picture), "sensor" or "told" (`set_up(x, y, z)`, for pages without the sensor; it holds until `reset()`). When the orientation is put right as the gyroscope comes into use, the balance begins again. Which way is up never changes a pose.
- **Surfaces are found in the tracker's own map** (`src/tracker/surfaces.rs`; every 6 frames, `SURFACES_INTERVAL`; all lengths in it are shares of `scale`). `surfaces()` gives `{ id, upright, floor, centre, normal, outline, area, points, thickness, changed, took_over }`, `surface_count()` how many. How it goes: surfaces already known take up their points again first, oldest first (points within the surface's own thickness of its plane and within `REACH` of its outline); what is left may begin new ones, from points about a well-placed one that share a height (`level_beginning`) or stand in one line as seen from above (`upright_beginning`); a plane is fitted (free for level ones, exactly plumb for upright ones) and grown by its outline (`grow`); `finish` accepts it if it rests on enough support (`SUPPORT` 10, a roughly placed point counting half, at least `WELL_PLACED` 6 well placed; up to `THICK_NEEDS` 2.5 times as much for a thick layer), is wide both ways (`WIDTH`) and has its points gathered at the plane (`GATHERED`, `ABOVE_CHANCE`, `CLEAR_IN_FRONT`). Level is within 7 degrees of level, upright within 15 of plumb; anything else is not reported. A known surface is kept on easier terms (`TO_KEEP`). Do not go back to beginning surfaces from the plane that best fits whatever is near (a few points of a table top and of the floor beside it lie on a slope together), nor to growing by neighbouring points (it fragments), nor to a wider `REACH` (0.4 let a table top take a strip of the wall behind it): each was tried.
- **A surface keeps its number.** Two that turn out to lie in one plane become one under the older number (`one_plane`, `took_over`); one that loses its support is gone, and if the same place is found again in the same look it inherits the number. `changed` is the frame in which the surface last changed in outline or support: redraw by it. The floor is the lowest level surface seen from above at least `FLOOR_BELOW` (a tenth of the scene distance) below the camera; one camera cannot tell a table seen from near from a floor seen from further off, so until the real floor is mapped a table top carries the mark.
- **Hit tests**: `hit_test(x, y)` (pixels of the frames given, from the pose last returned) and `hit_test_ray(ox, oy, oz, dx, dy, dz)` give `{ kind, surface, position, normal, distance, upright, points }` or null: the nearest surface met within its outline ("surface"); a level patch of mapped points about the line where no surface has formed, or where one lies clearly nearer than the surface behind it ("points", `patch_under`: 5 well-placed points at one height near where the line comes down, 10 where roughly placed ones have to be counted); failing both, a surface's plane continued ("beyond": a floor for a line that meets it within 3 scene distances, a wall within one scene distance of its outline, anything else by a hand's width).
- **A place mapped several times counts once** for surfaces (`each_place_once`, `SAME_PLACE`): three or four places each mapped a few times over would otherwise pass for a dozen points in a plane.
- **Features are topped up below 100** (`min_features`), up to 150, from every corner found (not only the strongest 150, which left parts of the picture empty). Fewer and a phone tracks on 30 to 50 points, which showed as glitches while travelling. A picture smeared by motion places points less exactly: 5% of the median flow since the last frame is added to the match threshold (`BLUR_SHARE`).

### The AR session (`sdk/src/session/`, do not break)
- **One world on both back ends**: Y up along gravity, the origin where the phone was when the session started, -Z the way it faced then, levelled. WebXR: the `local` reference space as it is, in metres (`units: 'metres'`, `levelled` always true). Engine: the tracker's world with Y and Z flipped (`flipYZ`), turned by `Levelling.turn` so that the engine's `get_up()` is +Y once `up_source()` is no longer "assumed"; the way the first frame's camera faced (the top of its picture if it faced along up) is chosen once as ahead, so the heading cannot jump; the turn is made again whenever up changes, and everything reported in a frame goes through the same turn. Units are the tracker's own (`units: 'assumed'`).
- **Held objects**: on the engine `hold` calls `place_anchor(levelling.toEngine(p))` and keeps `turned = levelling.toScene(q)`; each tracked frame `position = fromEngine(anchor.position)` and `q = fromScene(flipYZQuat(anchor.rotation) * turned)` (`EngineAnchors`). On WebXR `relative = inverse(anchor's first pose) * placed pose`, and each frame `object = anchor pose * relative`; an anchor asked for outside a frame is made in the next, and without the `anchors` feature an object just stays (`located` true). An object has to sit in the scene itself: its own position is taken for its place.
- **The session owns the loop**: `renderer.setAnimationLoop` is set before the back end starts (Three r160 then runs it from the XR frames), and `onFrame` callbacks run before `renderer.render`. `tracked` is true on every WebXR frame, and on the engine only after a camera frame was tracked (the screen draws at its own rate); work that follows the tracker skips the others.
- **Nothing may be awaited before the tap's grant**: `start()` goes straight to `requestSession` (WebXR) or `watchMotion` / `requestSensorAccess` (engine; iOS's `requestPermission`). Pages make everything before the tap (`prepareSession` in `quar-demo.js`: renderer, scene, camera and the session), and `wireSessionStart` keeps the start button disabled until that is ready.
- **Choice and fallback**: `prefer` 'auto' takes WebXR where `isSessionSupported('immersive-ar')` says so; `?tracking=engine|webxr` (`preferenceFromAddress`) overrides; on 'auto' a WebXR start that fails (refused, or no hit test) runs the engine instead, so read `backend` after `start()`.
- **WebXR**: `requiredFeatures: ['hit-test']`; anchors, plane-detection, light-estimation and dom-overlay optional (`domOverlay: { root: stage }`); `can.overlay` comes from `session.domOverlayState`. `beforexrselect` is prevented on the page's controls (buttons, links, inputs, `[data-xr-ui]`); a tap on the AR view where the page is not shown over it is `onSelect`, and the demos act on it. Hit tests: a source for the middle of the view from the start, others through a ray from the inverse projection, answered from the next frame. Planes become surfaces with ids that stay; `changed` moves when the plane's `lastChangedTime` changes or it moves more than 1 mm or 5e-4 rad; the floor is the plane labelled "floor", else the lowest upward level one at least 0.3 m below the start. The browser (and IWER) moves the canvas during the session; it is back in `stage` afterwards.
- **`docs/assets/quar-sdk.js` is generated** from `sdk/src/session/index.ts` (`npm run build:site`, in `make site` and `make pages`): never edit it; CI builds it again and fails on a difference. Its exports are what the demos and the site tests import (`Levelling`, `surfacesInWorld`, `landingInWorld`, `SurfaceOutlines`, `EngineAnchors`, `flipYZ`, the camera, frame, sensor and tracker helpers).
- **What IWER does not cover, left to a phone**: the page over the AR view, taps on the view, light estimation, camera access, Three r160's WebXR layers path (Chrome 147 and later), and ARCore itself. QR codes and image targets stay on the engine: camera access is untested, and it crashed the tab in Chrome 147 and 148 with r160 (three.js issue 33404).

### Recordings from a real device
- `docs/record.html` (+ `docs/assets/quar-record.js`) saves a session as a zip: `session.json` (frame times, the engine's live answers, raw `devicemotion` / `deviceorientation` readings, settings) plus every frame as a `.pgm` grey image. The grey is computed with the engine's own formula, whose weights sum to 256, so a replayed frame is bit-identical to what the engine saw. Format version 2 also says which gyroscope readings the engine had been given before each frame (`motionSeq` per frame; `seq`, `fedTime`, `screenAngle` per reading; `motionSeqAtStart`), which is what makes a session with the gyroscope replay exactly; `settings.gyroReading` is the remembered reading the page gave its tracker, or null. Format version 3 (2026-12-13) says the same of the orientation readings (`orientationSeq` per frame; `seq`, `fedTime`, `screenAngle` per reading; `orientationSeqAtStart`) and notes per frame what the engine took to be up and how many surfaces it had (`up`, `surfaces`), so a replay can say whether those come out the same. The seven recordings in hand are versions 1 and 2: their orientation readings are given to the engine as they arrived, which is close but not exact. Call `recorder.addFrame` straight after the engine has processed the frame, and `recorder.begin()` straight after creating the tracker.
- `node tools/replay.mjs recording.zip` replays it and must report "Matches the poses recorded on the device exactly" when run with the same engine build. It also compares the camera's turning with the gyroscope's (delay, axis correspondence) and `--fov-search` finds the lens. Options: `--smoothing`, `--scale`, `--fov`, `--gyro on|off`, `--gyro-reading none|order:ms` (work the reading out afresh, or start from a given one), `--slide`, `--surfaces` (the floors, table tops and walls the engine finds, and what the middle of the picture lands on; `QUAR_SURFACE_FRAMES=1` lists every frame; `--floor` is the older name for it), `--csv` (per frame, with the engine's `frame_report`).
- **`--slide` is the measure that matters for what a person sees.** It follows points of the picture through the recording by appearance alone (independently of the engine), pins a virtual object to each at the distance that suits the poses best, and reports how far the objects shift together against the picture per frame and how far they end up from their points. Points whose objects keep stepping differently from the others followed at the same time (in 30% of at least ten frames) are left out as moving by themselves: the holder's feet, a curtain. `QUAR_SLIDE_FRAMES=12` lists the worst frames with the engine's own account of each. Judge a tracking change by this on the recordings, not by the gyroscope comparison (which is circular once the engine uses the gyroscope).
- On the seven iPhone recordings (360x640; px per frame, rms over the recording with the worst frame in brackets; `--slide` as it is now, one start each; the four of 2026-12-11 replayed with `--fov 70 --gyro on --smoothing 0`), 0.4.0 -> now: still 0.04 (0.1) -> 0.04 (0.1), turning 0.29 (1.4) -> 0.26 (1.2), sideways 0.23 (1.5) -> 0.21 (1.1), floor tilt 0.08 (0.3) -> 0.07 (0.3), over a floor 0.80 (6.3) -> 0.58 (5.7), round a shelf 0.46 (3.2) -> 0.38 (1.7), past a desk 3.27 (34.5) -> 0.43 (4.8). These swing with the frame a session starts at: over five starts (first 0, 3, 6, 9, 12 frames left out) the floor recording gave 0.63 typically for 0.4.0 and 0.86 for this round's engine, each up to about 1, so no gain can be claimed there by this measure; past the desk it was 1.23 (worst start 3.27) against 0.15 (0.40). Judge a change over several starts, never one. The figures in the changelog's 0.4.0 entry were made with the measure as it was then (no points left out) and are not comparable. A map forms in every recording in which the camera travels; in "still" and "turning" it does not. With the engine of the anchors round (2026-12-13, typical of five starts): unchanged everywhere but sideways, 0.25 for 0.23, where at one start points that had been out of view come back and are heeded (`heed_what_came_back`) and the pose steps 2.2 px in one frame. **`--slide` counts a correction as a slide**: it follows a point for a second or so and cannot tell drift being taken out from drift being put in. Followed points are put back on their map points once in all seven recordings and parted from them never.
- Surfaces on those recordings (`--surfaces`, 2026-12-13; frames, of about 241, in which the middle of the picture lands on a surface / on a level patch of points / on a floor or wall continued; in brackets what the demos' old JavaScript finder managed): still and turning none (no map forms); sideways 78 / 48 / 74 (115), with 2 level and 2 upright surfaces; floor tilt 0 / 89 / 48 (86); over a floor 150 / 6 / 38 (123), the floor on 327 points and a lace cloth at the side as an upright one; round a shelf 203 / 0 / 8 (203), the floor on 323 points and the shelf front; past a desk 19 / 137 / 3 (163), the desk top (taken for the floor: the real one is not in view) and a monitor, with two more surfaces that did not last. In the other frames the demos use the set distance. Tracking is not touched by any of it: every recording replays to the same poses, digit for digit, with and without the surfaces code.
- Recordings contain camera pictures: never commit them.
- What real recordings have shown so far (iPhone, iOS 18, Safari): 360x640 processing frames at 30 per second; the engine takes typically 3 to 5 ms a frame on the device (0.4.0, gyroscope and map in use); `requestVideoFrameCallback` gives a regular `captureTime` (the callback time itself wanders by 10 ms and more); frames are stamped about 40 ms after the motion they show, by the gyroscope's clock (the engine finds 27 to 42 ms; `devicemotion` events are stamped when delivered, 60 a second); **WebKit names the gyroscope rates in X, Y, Z order** (`alpha` about X, `beta` about Y, `gamma` about Z) where the standard says Z, X, Y; `accelerationIncludingGravity` has the opposite sign to the standard and `interval` is in seconds.
- The three recordings of 2026-12-12 (format version 2, made with 0.4.0: looking straight down at a floor while stepping sideways, with the holder's feet and a swaying curtain in view; walking round a shelf unit; sliding past a desk with hardly any turning) are what showed that the gyroscope must be checked against the matches, and that the slide measure has to leave out things that move by themselves. The record page does not look for QR codes, and at 360x640 the code in the desk recording is about 65 px wide: these recordings say nothing about the QR demos.

### Tests of what is shipped
- `node --test tests/wasm/engine.test.mjs` runs the built WASM package (`docs/pkg`, or `QUAR_PKG=dir`): loading, settings, the landing page's simulated room within drift bounds, three rounds of it without a restart (drift must not build up), determinism, QR codes found, read and located, the gyroscope checked then used (both axis orders), a remembered reading used from the first frame and a wrong one dropped, which way is up from orientation readings, a floor and a wall found in a room made for the purpose with hit tests on them and an anchor hung on the wall (the landing page's own room shows no surface: its camera sways a quarter of a metre in a room six metres deep, so only 23 of the 180 points it maps are placed well, four of them on the floor, and a surface wants six), anchors kept until they are let go or tracking starts afresh (numbers not given out twice), the map's well-placed points, a synthetic recording replayed exactly with a known gyroscope delay recovered, one made with the gyroscope and the orientation sensor replayed exactly reading by reading ("up" included), and one made with a remembered reading.
- `cd tests/site && npx playwright test` (Node, `@playwright/test` pinned to 1.60.0) serves `docs/` and checks the landing page and every demo with Chromium's fake camera: no errors, readings shown, version tags on every request. QR and image-target detection are tested by replacing `getUserMedia` with a canvas showing `assets/qr-landing.svg` / `assets/demo-target.jpg`. A camera in a made-up room (`cameraInRoom`: the simulation's renderer on a canvas, a floor and a wall, the orientation sensor saying how the phone is held) runs the wall demo (a wall found, a picture hung), hit testing (surfaces outlined, the wall 4 m away read as 3.5 to 4.5 m once the floor has said what a metre is) and the rocket on a floor the engine found, all on the session's engine back end; the SDK's pieces of the engine path (`Levelling`, `surfacesInWorld`, `landingInWorld`, `SurfaceOutlines`, `wallAxes`, and `EngineAnchors`: an object held, moved when the engine moves its anchor, turned when the world is turned under it, also in a levelled world) are tested on the real engine in the page; the recorder's orientation log replays to the same "up"; and the remembered gyroscope reading goes through `newTracker`. **The placing demos also run on the browser's own AR**, with IWER 2.9.2 and `@iwer/sem` (devDependencies of `tests/site`) installed as a phone in the `office_small` room (`phoneWithWebXR`, `holdPhone`, `press`; the floor 1.55 m below the start, a table, walls): hit tests in metres, surfaces with labels, a marker held while the phone walks, the session ended by the browser (`window.xrSession.end()`) and started again, a picture 40 cm wide, the rocket at its real size, `?tracking=engine`, and the engine when the browser's AR is refused. Buttons are pressed with `element.click()` there (IWER's view covers the page; it has no DOM overlay and no taps). The session demos put `window.quarDemo` (`{ THREE, renderer, scene, camera, session }`) on the page for the tests and the console. A new demo page must be added to `DEMOS` in `tests/site/site.spec.mjs` and linked from the landing page (a test compares the two).
- Both run in CI (WASM job and "Site Tests").

### Ground-Truth Tests (the tests that matter)
- `tests/solver_ground_truth.rs` - solvers on exact and noisy correspondences
- `tests/tracker_ground_truth.rs` - renders a synthetic scene along a known camera path and runs the whole tracker (`cargo test --test tracker_ground_truth -- --ignored --nocapture report` prints a diagnostic table)
- `tests/surfaces_ground_truth.rs` - a room with a floor, a table and two walls, walked in one unbroken sweep with a gyroscope and an orientation sensor: up, each surface where it is and how it lies, the table apart from the floor, hit tests, numbers that stay, and no surface in a heap of scattered points (`-- --ignored --nocapture report` prints what was found)
- `tests/placed_ground_truth.rs` - what is placed has to stay where it was put: a thing is hung on a wall (or stood on a floor) where the middle of the picture lands, and its distance in the picture from that place is followed while the holder walks backwards (smoothly, or with footfalls that jolt the phone), turns away to another wall and back, glances aside with a swing that smears the picture, or swings to a wall and back twice; in some sessions a second thing is hung on the way on an anchor and looked at again later, with what the tracker says of that anchor (`located`) (`-- --ignored --nocapture report` runs every case, `QUAR_SEEDS=11,12,13` in other rooms, `QUAR_ONLY="two swings"` only the sessions whose names hold that, `QUAR_FRAMES=1` frame by frame, `QUAR_DETAIL=1` with the tracker's own account of each)
- `tests/common/mod.rs` - scene (`Scene::of_points`, `Scene::of_things` for things with sizes of their own, which look smaller from further off, `Scene::without` for what something hides), renderer, helpers, `orientation_reading` (what the orientation sensor says for a camera pose)
- `tests/qr_ground_truth.rs` - QR codes written by segno, an encoder that shares no code with the engine (`tests/data/qr_codes.txt`, made by `tests/data/make_qr_codes.py`; needs `pip install segno` in a scratch environment to regenerate): read as grids, with damage, and drawn into pictures as a camera at a known pose would see them. `-- --ignored --nocapture qr_report` lists how every code fares in every view; `qr_one` (with `QUAR_CODE`, `QUAR_VIEW`) looks at one; `qr_timing` times it
- Unit tests alone are not evidence that tracking works: the project once had 543 passing tests while the tracker returned the identity pose for every input. A change to tracking math needs a ground-truth test.

### Known Limits
- **Drift**: held down by the map while the camera stays near what it has mapped (simulated room: 2.5 to 2.9 px over six rounds, where it used to reach 12.4), and taken back out when the camera returns to a part of the map it had looked away from, wherever in the picture that part appears, if it is seen from about the side it was mapped from, from a distance between half and 2.2 times the one it was mapped from, and with the camera within half the scene distance of where the pose has it. No relocalization from scratch and no loop closure: after wandering far, or coming back from the other side, tracking goes on from wherever it thinks it is.
- **A rough walk costs a few pixels while it lasts.** Footfalls that smear the picture make the followed points slip; the slip is taken back out at the next sharp picture, not before (in simulation, six rooms: up to 3.2 to 3.8 px during a walk with jolts of 1.5 degrees and 1.7 to 2.9 at its end; with jolts of 3 degrees and the shutter open 33 ms up to 14 to 22 px, 5 to 14 at the end, figures that swing from one build to the next).
- **Parts of the map that are never seen together stay apart**, and what is anchored on one is not located while the tracker stands on another: it is drawn at a best guess, which after a smeared swing can be a third of the picture out, until its own part is seen again.
- **A scene that repeats itself** (tiles, a patterned carpet) could have a part of the map found one repeat along (`look_for_the_map_elsewhere`), and a followed point put back one repeat along (`hold_to_their_looks`). Not tried.
- **The checks of this round have not been seen on a phone** (2026-12-13): simulated rooms and replays of the seven recordings only. Whether a phone's autofocus or exposure makes followed points look "slipped" where they are not is the thing to watch (`frame_report().map_parted` would show it).
- **The map's scale is whatever the first keyframes gave it.** In the simulated room reported travel is 6 to 12% long against the room's own convention for the scene distance; this is not an error a camera could see, but it shows as about 1.5 px of the landing page's drift reading.
- **A surface is mapped only while the camera travels.** Tilting down to a floor on the spot does not map it.
- **A surface needs things on it to see.** A bare white wall or a plain floor gives the tracker no points, and no surface is found there. An outline reaches as far as what has been looked at and runs round the points without following a bend (an L-shaped floor is outlined across its corner).
- **The floor is the lowest level surface found**, so a table top carries the mark until the real floor has been mapped (it does in the desk recording). The hit-testing demo takes its metres from the floor and is out by as much when that happens.
- **Parts of a room seen separately do not join up.** After the camera has turned right away from everything mapped, what it maps next can come out at a scale of its own (about 0.8 in the simulated room), and the surfaces there with it. `tests/surfaces_ground_truth.rs` walks its room in one unbroken sweep for that reason.
- **Surfaces have not been tried on a phone** (2026-12-13): simulated rooms and replays of the seven recordings only. A look for surfaces costs about 3 ms on a laptop (half a millisecond a frame averaged), more than the 1 ms it was meant to.
- **Camera only, a flat scene is read wrongly.** A camera passing over a floor that fills the picture cannot tell travel from turning by the picture alone: in the simulated floor session the orientation ends up to 22 degrees off and the position nowhere near (`without_the_gyroscope_a_floor_is_read_as_turning` keeps this honest); with the gyroscope the same path is tracked to 0.3 degrees and 3% of the distance. On the recordings the camera alone ends 5 to 21 degrees from the gyroscope over a floor, round a shelf and past a desk. A page that is refused the motion sensors tracks rooms with depth in them, not bare floors.
- **Planar scenes** (a floor only) have the usual two-solution ambiguity for small motions.
- **QR**: read up to version 6 (41 modules a side), digits / capitals / bytes; no kanji, no larger versions. A code that is not read is outlined with its fourth corner completed as a parallelogram (pose of a code facing the camera; `tilt_measured` false), and only if its finder patterns sit as those of a code facing the camera. Reading has been checked on drawn pictures and the landing page's code through a canvas, not on a phone. A version 1 code costs about 3 ms more per frame than others (its grid is focused, having no alignment pattern).
- **Image targets**: a template is described at its own size and at smaller sizes (pyramid, factor 1.2), on a smoothed image. It is found from about a fifth of the frame up to filling it, but not when it appears *larger* than the registered image, so register it at about the frame's size.
- **The browser's own AR (WebXR) has not been tried on a phone** (2026-12-13): only against IWER, which leaves out the page shown over the AR view, taps on the view, light estimation, camera access, Three r160's WebXR layers path and ARCore's own tracking. QR codes and image targets run on the engine on every phone. The engine back end of the session still runs on the page's main thread (on the A51 that starves the page of sensor readings); with WebXR the default there, that matters where the engine runs. The engine back end gives no light estimate.
- **Real-phone evidence is seven recordings from one iPhone** (Safari, 2026-12-11 and 12), replayed; besides that, simulated scenes, Node, and headless desktop Chromium with a fake camera. **Android: one try, no recording** (Samsung Galaxy A51, Samsung's browser, 2026-12-12): the engine runs and tracks, takes about 28 ms a frame, about 9 frames a second get through, and the gyroscope stayed at "Checking". The 6DoF demo's "More" panel says where a frame's time goes and what the gyroscope check is waiting for, and a screenshot of it told why: 77.5 ms to read each picture out of the camera and 38.8 ms in the engine, 8 frames tracked a second of the 12 the camera gave, and gyroscope readings 4 a second with gaps up to 396 ms, because a browser hands a page no sensor readings while the page is busy. Frames are now read through WebGL where that is faster: on the A51 it is (a second screenshot: 41.1 ms a picture against 77.5 through the canvas, the engine at 60.1 ms in that reading, 10 of 11 frames a second tracked), and the gyroscope still gets only 6 readings a second with gaps up to 257 ms, so the check goes on waiting. The lasting answer is to keep the tracker and the frame reading off the page's main thread on such phones.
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
- **Frontend SDK:** TypeScript, for Three.js (there are no adapters for Babylon.js or PlayCanvas). The placing demos run on its AR session (`docs/assets/quar-sdk.js`); the demos of the engine's insides drive the engine through `docs/assets/quar-demo.js`, which takes its camera, frame and sensor code from the same bundle

## Build Commands

```bash
# Build WASM module (release)
wasm-pack build --target web

# Build the module the demos and GitHub Pages load, its gzip copy, the SDK's
# AR session as the demos load it (docs/assets/quar-sdk.js), and the pages
# (all of it: `make site`; the bundle and the pages alone: `make pages`)
wasm-pack build --target web --release --out-dir docs/pkg
gzip -9 -c docs/pkg/quar_engine_bg.wasm > docs/pkg/quar_engine_bg.wasm.gz
(cd sdk && npm run build:site)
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
- `src/tracker/tracker_6dof.rs` - The 6DoF tracker: state, settings and the frame loop. Its two child modules hold the steps: `tracker_6dof/keyframe.rs` (motion since the keyframe: turn or turn-and-travel, travel share, what the gyroscope adds, holding back a leap, weighing the gyroscope against the matches) and `tracker_6dof/mapping.rs` (pose from the map, the map's parts and putting them together, holding followed points to their map points' looks, finding lost points again near where they are expected and anywhere in the picture, heeding points that come back, placing new ones). The tracker itself keeps the anchors
- `src/tracker/track.rs` - A followed point: where it is, where the keyframe had it, its map point, its first sighting, how like its map point it last looked (`looked`), and whether that map point had come back from out of view (`returned`)
- `src/tracker/map.rs` - The map: points with a position, how far their sight lines had opened when placed, the part they belong to, when they were put in, and a piece of picture to know them by (`Looks`, drawn again for the view of the moment: `MapPoint::as_seen` keeps the last drawing; `Patch::likeness`, and `Glance` for telling quickly that two things are nothing alike); `Map::carry_over` and `Map::part_off`; `meeting_point` of two sight lines
- `src/tracker/map_pose.rs` - `pose_from_map`: the pose that makes mapped points fall where they are seen (robust, each point weighted by how well it is placed, optional rotation prior)
- `src/tracker/essential_pure.rs` - Pure-Rust Essential matrix (8-point, MSAC, decomposition, pose selection, nonlinear refinement)
- `src/tracker/five_point.rs` - Nister five-point solver and its MSAC wrapper (what the tracker uses)
- `src/tracker/triangulation.rs` - DLT triangulation, depth validation
- `src/tracker/linalg.rs` - Pure-Rust linear algebra (Vec2, Vec3, Mat3, SVD, eigensolvers)
- `src/tracker/robust.rs` - RANSAC flow filtering, feature quality, tracking confidence, grid distribution (library code; the tracker does not use it)
- `src/tracker/up.rs` - Which way is up in the tracker's world: orientation readings, raw, carried into the world by the tracker's own orientation and put together over ten seconds or so (`Up`, `UpSource`, `up_as_the_camera_sees_it`)
- `src/tracker/surfaces.rs` - Floors, table tops and walls in the map (`Surfaces::look`), each with a number that stays, an outline and a plane; and what a line of sight lands on (`Surfaces::landing`, `patch_under`)
- `src/tracker/gyro.rs` - The gyroscope as the 6DoF tracker uses it: raw readings, every way of reading them weighed against the picture's matches (axis order, delay), a remembered reading, integration between frame times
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

**Library code that nothing in the tracker uses** (unit tests only; read it before relying on it: a survey on 2026-12-12 found parts of it wrong):
- `src/loop_closure/` - vocabulary, bag of words, place database, `LoopCloser`, a pose graph. The vocabulary hashes 100 sampled bits of a descriptor into one word, so two sightings of the same corner almost never share a word; the pose graph's update looks sign-flipped; verification is two-view (8-point), not against the map
- `src/optimization/` - Levenberg-Marquardt, reprojection residuals and Jacobians, `LocalBA` (alternates structure and motion passes), `optimize_pose_only` (world-to-camera; the tracker uses its own `pose_from_map`)
- `src/mapping/` - an ORB-SLAM-style `KeyFrame` / `MapPoint` / `Map` with covisibility from Sprint 15; the live tracker's map is `src/tracker/map.rs`, which shares nothing with it
- `src/tracker/accelerometer.rs`, `stabilization.rs`, `scale_estimator.rs`, `kalman.rs`, `imu_preintegration.rs` - the earlier IMU work. The preintegration looks sound; `AccelIntegrator` removes gravity with an identity rotation, and `ScaleEstimator::add_preintegrated_sample` compares an acceleration with a velocity
- `src/tracker/triangulation.rs` (DLT; the tracker places points with `map::meeting_point`) and `src/tracker/essential.rs` (an 8-point wrapper with no users)
- `src/features/{descriptor,matcher,orientation}.rs` - ORB as the image targets use it: no scale pyramid of its own, brute-force Hamming matching

**Memory & Performance:**
- `src/memory/arena.rs` - Arena allocator, FixedVec
- `src/memory/frame_pool.rs` - Frame buffer pool
- `src/adaptive/mod.rs` - Adaptive quality controller
- `src/profiling/mod.rs` - Performance timing

**Landing page and demos (`/docs/`, served by GitHub Pages from `main`):**
- `docs/index.html` + `assets/quar-site.css` + `assets/quar-hero.js` - landing page; the hero runs the real tracker on a simulated room (`assets/quar-sim.js`, in `assets/hero-worker.js`), round and round the same path without restarting it
- `docs/assets/quar.css` - design tokens (palette from the logo), buttons, viewfinder brackets, demo chrome
- `docs/assets/quar-demo.js` - shared demo helpers. The camera (`startCamera`, `onVideoFrame`), `FrameGrabber` (frames at the camera's aspect ratio, read through a canvas or through WebGL, whichever proves faster on the first twelve frames: on a Galaxy A51 the canvas way took 77 ms a frame, because the whole frame is fetched from the graphics chip before it is scaled), the sensors (`watchMotion`, `watchOrientation`: the gyroscope and the orientation sensor handed raw to every tracker made with `newTracker`), `newTracker` (with the lens and the remembered gyroscope reading), `trackFrame` (a frame with its capture time; keeps the gyroscope memory through `noteGyroReading`), the field of view and `wallAxes` come from the SDK's bundle (`quar-sdk.js`) and are passed on, so the demos of the engine's insides run the session's own code. Its own: `loadEngine`, `loadThree`, cover-fit mapping, `applyPose`, the readout, `TargetAnchor` (a QR code or image target of known size, seen from two places a few centimetres apart, gives the tracker's units per metre and the target a place in the tracker's world; scene axes throughout; `forget()` it with every new tracker), and for the demos on the session `prepareSession` (renderer, scene, camera and the `ARSession`, made before the tap; `window.quarDemo`), `wireSessionStart`, `showTracking`, `backendLabel`, `levelLabel`. In a page that drives the engine itself, `watchMotion` / `watchOrientation` must be the first awaits in the start handler: iOS grants the sensors only from a tap, and both go through one `requestSensorAccess()` (the session's `start()` does this itself)
- `docs/assets/quar-sdk.js` - the SDK's AR session as one ES module with no imports (built, see "The AR session")
- `docs/assets/tracker-worker.js` - tracker in a module worker (worker demo)
- `docs/ar-demo.html`, `docs/hit-testing.html`, `docs/wall-demo.html`, `docs/rocket-demo.html` - written once on the AR session: on Android with ARCore they run on the browser's own AR, elsewhere on the engine; "More" says which (`#backend`), and engine-only readings and settings carry `data-backend="engine"`. Where the page is not shown over the AR view, a tap on the view does the page's main action (`onSelect`).
- `docs/ar-demo.html` - a cube on a level grid ahead of where the phone started; "Place it ahead" puts it in front of the phone again.
- `docs/hit-testing.html` - the surfaces drawn (`SurfaceOutlines`), a ring that lies on whatever the middle of the picture lands on (walls included), markers held in place. On WebXR distances are the browser's metres. On the engine, where the map shows nothing, a level floor the set distance below where the phone started; once the engine has found the floor, the set distance says how many of the tracker's units make a metre (`unitsPerMetre`), and distances are given in metres; before that a surface is named without a distance.
- `docs/wall-demo.html` - upright surfaces outlined, and a picture (drawn on a canvas, three colourings) hung plumb where the ring lands on one: 40 cm wide on WebXR, sized by how far away the wall looks on the engine.
- `docs/rocket-demo.html` + `docs/assets/quar-rocket.js` - the toy rocket: the pad goes on level ground under the ring, never on a wall (on WebXR a level surface the browser found, at the rocket's real size of about 55 cm; on the engine level ground the engine has found, otherwise a set distance below the phone, the site sized by that distance and never by `set_scale`, which would rescale the tracker's world), then a flight (`Flight`: countdown, climb, parachute, landing) of a rocket built from Three.js shapes (`buildLaunchSite`). The site brings its own light and casts shadows on the real floor through a `ShadowMaterial` plane; the page must switch the renderer's shadow map on. `Flight.update(dt)` walks long gaps between drawn frames in short steps, so the flight keeps real time on a slow device. `tests/site` runs the whole flow on both back ends.
- Every demo page uses the same chrome: start screen with the logo, readout bar, brackets coloured by tracking state. Copy is plain sentence case and does not claim what is not measured.
- **The demo pages in `docs/` are built, not written**: `scripts/build-site.py` puts `site/layout.html` (the shell every demo shares) together with `site/demos/<name>.html` (fields `title`, `lede`, `note`, optional `heading`, `button`, `three: yes`; blocks `<stage>`, `<script>`, optional `<style>`, `<start>`). Edit the source and run the script; a hand edit of a built page is overwritten, and `--check` (in CI) fails on it. `docs/index.html` is hand-written. A page in `docs/` without a source is an error.
- `examples/*.html` are copies of three demos with `../docs/assets/` paths, written by the same script
- **Three.js is hosted with the site** (`docs/assets/vendor/three.module.min.js`, release 160, with its licence); the import map of every page that uses it points there. No page loads anything from another server.
- **Version tags**: every reference to a script, stylesheet or the engine in `docs/` carries `?v=<hash>` (written by `scripts/build-site.py`, checked in CI). GitHub Pages caches files for ten minutes, and an untagged page can be paired with a stale script or engine ("set_smoothing is not a function", or a start button that does nothing). Run the script after any change to `docs/pkg`, `docs/assets` or `site/`; in a source, write a new reference with `?v=0`.

**TypeScript SDK (`/sdk/src/`):**
- `index.ts` - exports the session first, then the engine's wrappers; `checkCompatibility()`
- `session/ARSession.ts` - `ARSession` (`create`, `start`, `end`, `onFrame`, `hitTest`, `surfaces`, `floor`, `up`, `hold` / `release` / `located`, `light`, `details`, `onEnd` / `onReset` / `onSelect` / `onError`), `preferenceFromAddress`; `session/backend.ts` the interface both back ends meet; `session/types.ts` what the session reports (`ARHit`, `ARSurface`, `ARCapabilities`, `ARFrame`, `EngineDetails`); `session/world.ts` the quaternion helpers, `Levelling`, `wallAxes`; `session/SurfaceOutlines.ts`; `session/errors.ts` (`ARSessionError`, whose messages are for people)
- `session/engine/` - the engine back end (`EngineBackend.ts`, with `surfacesInWorld` / `landingInWorld`), `anchors.ts` (`EngineAnchors`), and the demos' proven path in TypeScript: `camera.ts`, `frames.ts` (`FrameGrabber`, `coverRect`), `sensors.ts` (`watchMotion`, `watchOrientation`, `requestSensorAccess`, `gyroLabel`), `tracker.ts` (`newTracker`, `trackFrame`, the field of view and the gyroscope memory kept on the device)
- `session/webxr/WebXRBackend.ts` - the WebXR back end (`webxrSupported`), type-checked against `@types/webxr`
- `ar/Tracker6DoF.ts` - the tracker wrapper: `processFrame(frame, timeMs?)`, `pushRotationRate`, gyroscope status, `gyroReading` / `setGyroReading` (what the engine found, to hand to the next tracker), `frameReport()`, `sceneDistance` / `smoothing` / `fieldOfView`, the map (`getMapPoints`, `getSettledMapPoints`), which way is up (`pushOrientation`, `up`, `upSource`, `setUp`), the engine's surfaces and hit tests (`getSurfaces`, `hitTest`, `hitTestRay`, each also `...ForThreeJS`), the engine's anchors (`placeAnchor`, `getAnchor`, each also `...ForThreeJS`, `removeAnchor`, `getAnchorCount`), `applyToCamera()`
- `imu/IMUManager.ts` - DeviceMotion and DeviceOrientation access (both asked for in one tap). `feedTracker(tracker)` hands the gyroscope over raw, and the orientation sensor too where the tracker takes it (`pushOrientation`; `onRawOrientation` for anything else); its own readings are in device axes under an axis order (`standard` or `webkit`), set with `setAxisOrder` from what the tracker found
- `worker/` - `WorkerBridge` (frames with capture times, gyroscope readings and tracker settings to the worker), `AetherWorker`, frame buffers
- `lighting/LightingEstimator.ts` - WASM wrapper, temporal smoothing
- `lighting/LightingManager.ts` - Three.js light integration, auto-updates
- `debug/DebugOverlay.ts` - FPS counter, tracking stats, how many surfaces were found (`setSurfaceCount`)
- `utils/GyroMemory.ts` - `loadGyroReading` / `saveGyroReading` / `forgetGyroReading`: the gyroscope reading kept in `localStorage` between visits, for pages that use `Tracker6DoF` by itself (the same key and format as the session's `rememberedGyroReading` / `noteGyroReading`)
- `utils/CoordinateSystem.ts` - CV-to-Three.js conversions, `deviceToCameraAccel` (the engine's own conversion for a screen angle), `coverFieldOfViewY`, matrix/quaternion ops
- `contract/` - compile-time checks only (see Current Status)

### Performance Targets
- Tracking loop: <16ms (60 FPS) on high-end devices
- WASM binary: <3MB gzipped (currently ~255KB)
- Measured: `process_frame` takes about 7-16 ms on a laptop (480x360 to 640x480); typically 3-5 ms on an iPhone at 360x640 (three recordings made with 0.4.0, gyroscope and map in use; 95% of frames under 5 ms in two of them, under 20 ms round the shelf). Weighing the gyroscope against the matches costs nothing measurable (12.5 against 12.6 ms a frame for 0.4.0 in Node on a busy laptop, least of four runs). Looking for surfaces costs about half a millisecond a frame there (10.1 against 10.6 over the floor, 14.1 against 14.6 round the shelf), which is about 3 ms for each of the five looks a second. Holding followed points to their map points' looks costs 0.06 ms a frame (0.6 at worst, natively on a laptop); a look for a part of the map elsewhere in the picture 3 to 4 ms (9 at worst), which is why it backs off
- Motion-to-photon latency: <30ms

## API Design

### WASM Bindings (Rust)
```rust
// 6DoF Tracker (rotation + translation)
let tracker = Tracker6DoFHandle::new(width, height);
let pose = tracker.process_frame(&rgba_data, width, height);
// With the gyroscope: readings as the browser gives them, frames with their capture time
tracker.push_rotation_rate(time_ms, alpha, beta, gamma, screen_angle);
// The orientation sensor the same way: the tracker learns which way is up
tracker.push_orientation(time_ms, alpha, beta, gamma, screen_angle);
let pose = tracker.process_frame_at(&rgba_data, width, height, time_ms);
let up = tracker.get_up();               // [x, y, z] in the tracker's world
let surfaces = tracker.surfaces();       // floors, table tops, walls found in the map
let landing = tracker.hit_test(x, y);    // what the line of sight through a pixel lands on
let anchor = tracker.place_anchor(x, y, z); // keep a place where it is; read it again every frame
let place = tracker.anchor_pose(anchor);    // { position, rotation, located } or null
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

// The orientation sensor, raw as well: it tells the engine which way is up.
window.addEventListener('deviceorientation', (e) => {
  if (e.beta !== null && e.gamma !== null) tracker.push_orientation(e.timeStamp, e.alpha ?? NaN, e.beta, e.gamma, screen.orientation.angle);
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

// What the middle of the picture lands on (a floor, a table top, a wall), or null:
const landing = tracker.hit_test(640 / 2, 480 / 2);
if (landing) marker.position.set(landing.position[0], -landing.position[1], -landing.position[2]);

// To leave something there, put it on an anchor (once), and read the anchor
// again with every frame: the engine moves its anchors when it puts its map right.
const anchor = tracker.place_anchor(...landing.position);
const kept = tracker.anchor_pose(anchor);
if (kept) marker.position.set(kept.position[0], -kept.position[1], -kept.position[2]);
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
