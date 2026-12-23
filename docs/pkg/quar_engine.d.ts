/* tslint:disable */
/* eslint-disable */

export class AdaptiveConfig {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Create configuration for 30 FPS target.
   */
  static target_30fps(): AdaptiveConfig;
  /**
   * Create default configuration targeting 60 FPS.
   */
  constructor();
  /**
   * Target FPS (default: 60)
   */
  target_fps: number;
  /**
   * Minimum acceptable FPS (default: 30)
   */
  min_fps: number;
  /**
   * Enable adaptive quality adjustment
   */
  enabled: boolean;
  /**
   * Smoothing factor for frame time averaging (0-1)
   */
  smoothing: number;
  /**
   * Number of frames to wait before adjusting
   */
  adjustment_delay: number;
}

export class AdaptiveHandle {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Get frame skip setting.
   */
  frame_skip(): number;
  /**
   * Check if degraded.
   */
  is_degraded(): boolean;
  /**
   * Reset statistics.
   */
  reset_stats(): void;
  /**
   * Get current window size setting.
   */
  window_size(): number;
  /**
   * Get current max features setting.
   */
  max_features(): number;
  /**
   * Record a frame time and check if quality changed.
   */
  record_frame(frame_time_ms: number): boolean;
  /**
   * Get estimated FPS.
   */
  estimated_fps(): number;
  /**
   * Get current quality level (0=High, 1=Medium, 2=Low, 3=Minimal).
   */
  quality_level(): number;
  /**
   * Get current FAST threshold.
   */
  fast_threshold(): number;
  /**
   * Get current pyramid levels setting.
   */
  pyramid_levels(): number;
  /**
   * Get average frame time in ms.
   */
  avg_frame_time_ms(): number;
  /**
   * Force a quality level.
   */
  set_quality_level(level: number): void;
  /**
   * Create a new adaptive controller.
   */
  constructor();
}

export class BreakdownReport {
  private constructor();
  free(): void;
  [Symbol.dispose](): void;
  grayscale_pct: number;
  detection_pct: number;
  tracking_pct: number;
  pose_pct: number;
  other_pct: number;
}

export class EngineConfig {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Create a new engine configuration with default values.
   */
  constructor();
  /**
   * Get the target FPS.
   */
  target_fps: number;
  /**
   * Check if adaptive quality is enabled.
   */
  adaptive_quality: boolean;
  /**
   * Check if debug mode is enabled.
   */
  debug: boolean;
}

export class FrameTiming {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Create a new frame timing.
   */
  constructor();
  /**
   * Total frame processing time
   */
  total_ms: number;
  /**
   * Grayscale conversion time
   */
  grayscale_ms: number;
  /**
   * Feature detection time
   */
  detection_ms: number;
  /**
   * Optical flow tracking time
   */
  tracking_ms: number;
  /**
   * Pose estimation time
   */
  pose_ms: number;
  /**
   * Number of features detected
   */
  feature_count: number;
  /**
   * Number of points tracked
   */
  tracked_count: number;
}

export class ImageTargetDetectorHandle {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Create a detector with custom configuration.
   *
   * # Arguments
   * * `min_matches` - Minimum matches required (default: 10)
   * * `ransac_threshold` - RANSAC inlier threshold in pixels (default: 3.0)
   * * `min_inliers` - Minimum inliers required (default: 8)
   */
  static with_config(min_matches: number, ransac_threshold: number, min_inliers: number): ImageTargetDetectorHandle;
  /**
   * Add a reference image template.
   *
   * # Arguments
   * * `id` - Unique identifier for this template
   * * `rgba` - RGBA pixel data of the template image
   * * `width` - Template width in pixels
   * * `height` - Template height in pixels
   * * `physical_width_meters` - Physical width of the target in meters
   *
   * # Returns
   * True if template was added successfully (has enough features)
   */
  add_template(id: string, rgba: Uint8Array, width: number, height: number, physical_width_meters: number): boolean;
  /**
   * Set camera intrinsics for pose estimation.
   *
   * # Arguments
   * * `fx` - Focal length X (pixels)
   * * `fy` - Focal length Y (pixels)
   * * `cx` - Principal point X
   * * `cy` - Principal point Y
   *
   * Returns false, changing nothing, unless both focal lengths are
   * positive and all four values are finite.
   */
  set_intrinsics(fx: number, fy: number, cx: number, cy: number): boolean;
  /**
   * Get the number of registered templates.
   */
  template_count(): number;
  /**
   * How many pictures `track` is following.
   */
  following_count(): number;
  /**
   * Remove a template by ID.
   *
   * # Returns
   * True if template was found and removed
   */
  remove_template(id: string): boolean;
  /**
   * How many descriptor comparisons `track` may spend in a frame looking
   * for the pictures it is not following: each picture's descriptors
   * times the frame's (up to 400), summed. One picture is always looked
   * for. The default (1.5 million) looks for one or two pictures of 640
   * pixels a frame.
   */
  set_search_budget(comparisons: number): void;
  /**
   * Add a label round a cylinder or a cone (a bottle, a can, a cup).
   *
   * The picture is the label unrolled: its columns go round the axis, its
   * rows down the side from the label's top edge to its bottom edge (for
   * a cone, the label's curved band straightened). It goes round as far
   * as its shape says: its width at the middle is its length down the
   * side times its width over its height.
   *
   * # Arguments
   * * `id` - Unique identifier for this template
   * * `rgba`, `width`, `height` - The picture
   * * `radius_top` - The radius at the label's top edge, in metres
   * * `radius_bottom` - The radius at its bottom edge
   * * `side` - Its length down the side, top edge to bottom edge
   *
   * # Returns
   * False where the measures do not make a label (one not positive, a
   * side shorter than the radii's difference, or a label going round more
   * than once) or the picture has too little in it. A curved label is
   * found only once the camera's intrinsics are set.
   */
  add_curved_template(id: string, rgba: Uint8Array, width: number, height: number, radius_top: number, radius_bottom: number, side: number): boolean;
  /**
   * Get feature count for a template.
   *
   * # Returns
   * Number of features, or 0 if template not found
   */
  get_template_feature_count(id: string): number;
  /**
   * Create a new image target detector.
   */
  constructor();
  /**
   * Find the registered pictures in a frame of a camera that films on,
   * following those found in the frames before (far cheaper, and more
   * exact, than looking afresh). Pictures not followed are looked for in
   * turn, as many each frame as the search budget allows. Give the frames
   * in the order they were filmed, at one size; `forget()` when the next
   * frame does not follow on from the last.
   *
   * # Returns
   * The pictures found or followed, as `detect` gives them, each with
   * `followed` (true where followed from the frame before).
   */
  track(rgba: Uint8Array, width: number, height: number): any;
  /**
   * Detect all registered templates in a camera frame.
   *
   * # Arguments
   * * `rgba` - RGBA pixel data of the camera frame
   * * `width` - Frame width
   * * `height` - Frame height
   *
   * # Returns
   * Array of detected targets as JSON
   */
  detect(rgba: Uint8Array, width: number, height: number): any;
  /**
   * Stop following every picture (the next frame does not follow on from
   * the last: another camera, the picture turned another way).
   */
  forget(): void;
}

export class LightingEstimatorHandle {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Get the overall confidence (0.0-1.0).
   */
  confidence(): number;
  /**
   * Get the current estimate without processing a new frame.
   */
  get_estimate(): any;
  /**
   * Get the ambient color as [r, g, b] array.
   */
  ambient_color(): Float32Array;
  /**
   * Analyze a frame and return the lighting estimate as a JavaScript object.
   *
   * # Arguments
   * * `rgba` - RGBA pixel data as Uint8ClampedArray
   * * `width` - Image width in pixels
   * * `height` - Image height in pixels
   *
   * # Returns
   * JsValue containing the LightingEstimate object
   */
  analyze_frame(rgba: Uint8Array, width: number, height: number): any;
  /**
   * Create an estimator with custom smoothing factor (0.0-0.99).
   */
  static with_smoothing(smoothing: number): LightingEstimatorHandle;
  /**
   * Get the ambient intensity (0.0-1.0).
   */
  ambient_intensity(): number;
  /**
   * Get the color temperature in Kelvin.
   */
  color_temperature(): number;
  /**
   * Get the directional light direction as [x, y, z] unit vector.
   */
  directional_direction(): Float32Array;
  /**
   * Get the directional light intensity (0.0-1.0).
   */
  directional_intensity(): number;
  /**
   * Set the analysis interval (frames between full analysis).
   * Lower values = more responsive but higher CPU usage.
   */
  set_analysis_interval(interval: number): void;
  /**
   * Create a new lighting estimator handle.
   */
  constructor();
  /**
   * Reset the estimator state.
   */
  reset(): void;
}

export class Pose3D {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Get the rotation as a JavaScript array [qx, qy, qz, qw].
   */
  quaternion(): Float32Array;
  /**
   * Convert to a 4x4 transformation matrix in column-major order.
   */
  to_matrix4(): Float32Array;
  /**
   * Create a pose from position and quaternion components.
   */
  static from_components(x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number): Pose3D;
  /**
   * Create a new identity pose (no rotation, at origin).
   */
  constructor();
  /**
   * Get the position as a JavaScript array [x, y, z].
   */
  position(): Float32Array;
  /**
   * X position in meters
   */
  x: number;
  /**
   * Y position in meters
   */
  y: number;
  /**
   * Z position in meters
   */
  z: number;
  /**
   * Quaternion X component
   */
  qx: number;
  /**
   * Quaternion Y component
   */
  qy: number;
  /**
   * Quaternion Z component
   */
  qz: number;
  /**
   * Quaternion W component
   */
  qw: number;
}

export class QrDetectorHandle {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Get the current QR size setting in meters.
   */
  get_qr_size(): number;
  /**
   * Set the physical size of QR codes in meters.
   *
   * This is used for pose estimation. Default is 0.05 (5cm).
   */
  set_qr_size(size_meters: number): void;
  /**
   * Set camera intrinsics for pose estimation.
   *
   * # Arguments
   * * `fx` - Focal length X (pixels)
   * * `fy` - Focal length Y (pixels)
   * * `cx` - Principal point X
   * * `cy` - Principal point Y
   *
   * Returns false, changing nothing, unless both focal lengths are
   * positive and all four values are finite.
   */
  set_intrinsics(fx: number, fy: number, cx: number, cy: number): boolean;
  /**
   * Debug: Get detailed pattern info as JSON.
   */
  debug_get_patterns(rgba: Uint8Array, width: number, height: number): any;
  /**
   * Debug: Get the computed threshold value.
   */
  debug_get_threshold(rgba: Uint8Array, width: number, height: number): number;
  /**
   * Debug: Get number of finder patterns detected (before QR validation).
   * Returns the count of individual finder patterns found in the frame.
   */
  debug_detect_patterns(rgba: Uint8Array, width: number, height: number): number;
  /**
   * Debug: Get image stats (min, max, mean) to verify grayscale conversion.
   */
  debug_get_image_stats(rgba: Uint8Array, _width: number, _height: number): any;
  /**
   * Create a new QR code detector.
   */
  constructor();
  /**
   * Detect QR codes in a camera frame.
   *
   * # Arguments
   * * `rgba` - RGBA pixel data
   * * `width` - Frame width
   * * `height` - Frame height
   *
   * # Returns
   * Array of detected QR codes as JSON
   */
  detect(rgba: Uint8Array, width: number, height: number): any;
}

/**
 * Quality level for tracking.
 */
export enum QualityLevel {
  /**
   * Highest quality - all features enabled
   */
  High = 0,
  /**
   * Medium quality - reduced features
   */
  Medium = 1,
  /**
   * Low quality - minimal processing for weak devices
   */
  Low = 2,
  /**
   * Minimal quality - emergency mode
   */
  Minimal = 3,
}

export class QualitySettings {
  private constructor();
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Get settings for a quality level.
   */
  static for_level(level: QualityLevel): QualitySettings;
  /**
   * Maximum features to track
   */
  max_features: number;
  /**
   * Number of pyramid levels
   */
  pyramid_levels: number;
  /**
   * Lucas-Kanade window size
   */
  window_size: number;
  /**
   * FAST detection threshold
   */
  fast_threshold: number;
  /**
   * Frame skip interval (1 = no skip, 2 = every other frame)
   */
  frame_skip: number;
  /**
   * Enable pose smoothing
   */
  pose_smoothing: boolean;
}

export class TimingReport {
  private constructor();
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Get breakdown as percentages.
   */
  breakdown_percentages(): BreakdownReport;
  /**
   * Convert to JSON string.
   */
  to_json(): string;
  /**
   * Check if meeting 30 FPS target (< 33.33ms).
   */
  readonly meets_30fps: boolean;
  /**
   * Check if meeting 60 FPS target (< 16.67ms).
   */
  readonly meets_60fps: boolean;
  /**
   * Get estimated FPS based on average frame time.
   */
  readonly estimated_fps: number;
  /**
   * Number of frames measured
   */
  frame_count: number;
  /**
   * Average total frame time in ms
   */
  avg_total_ms: number;
  /**
   * Average grayscale conversion time
   */
  avg_grayscale_ms: number;
  /**
   * Average feature detection time
   */
  avg_detection_ms: number;
  /**
   * Average tracking time
   */
  avg_tracking_ms: number;
  /**
   * Average pose estimation time
   */
  avg_pose_ms: number;
  /**
   * Maximum frame time
   */
  max_total_ms: number;
  /**
   * Minimum frame time
   */
  min_total_ms: number;
}

export class Tracker6DoFHandle {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Where an anchor is now: `{ position: [x, y, z], rotation: [x, y, z,
   * w], scale, located }` in world coordinates, or null for a number
   * that is not in use. `rotation` is how the world has been turned under
   * the anchor since it was placed (none, as a rule: `[0, 0, 0, 1]`);
   * turn what stands on it by the same. `scale` is how many times larger
   * the world has been made under it since (1 as a rule; the tracker
   * putting its world in metres changes it): make what stands on it as
   * many times larger, and it keeps its size on the scene. `located` is
   * false while the tracker stands on a part of its map that it has not
   * tied to the part the anchor lies on (after a swing of the arm that
   * smeared the picture, say): the position is then its best guess, and
   * is put right when the anchor's own part is seen again.
   */
  anchor_pose(id: number): any;
  /**
   * Whether the gyroscope is in use: "none" (no readings), "checking"
   * (being weighed against the picture; this takes a third of a second
   * or so of the phone turning by a degree or more), "used", or
   * "rejected" (no way of reading it explains the picture, and it is
   * left out).
   */
  gyro_status(): string;
  /**
   * How many anchors are being kept.
   */
  anchor_count(): number;
  /**
   * What the tracker made of the frame last processed, for looking inside
   * it: `{ mode, new_keyframe, matches, turn_inliers, travel_inliers,
   * parallax_deg, travel_share, gyro_gap_deg, gyro_used, gyro_evidence,
   * map_points, map_refound, map_size, map_reseated, map_parted,
   * relocalized, metres_stretch, metres_agreement, metres_lag,
   * metres_applied, metres_again, spread_over }`.
   *
   * `mode` is how the frame was explained relative to the keyframe:
   * "first", "turned" (the camera only turned since the keyframe),
   * "travelled", "held" (the estimate had the camera leap further than a
   * hand can move it in one frame: the position was kept), "unmatched"
   * (orientation carried forward, position kept) or "restarted" (new
   * points were detected). `map_points` is how many mapped points the
   * pose rests on (0: it was worked out from the keyframe alone),
   * `map_refound` how many lost map points were found again in this
   * frame, `map_size` how many points the map holds. `map_reseated` is
   * how many followed points had slipped off their map points (in a
   * picture smeared by a jolt) and were put back on them in this frame,
   * `map_parted` how many were parted from them instead. `gyro_evidence` is
   * "matches" if the gyroscope was weighed against this frame's matches
   * with the keyframe, "" if not (the phone had hardly turned since the
   * keyframe, or the frame came without a time). `relocalized` is true
   * when the tracker recognised its map in this picture and took its
   * place from it, after the picture was lost or the pose came adrift.
   * `metres_stretch` and `metres_agreement` are, where two seconds of the
   * accelerometer's readings were held against the tracker's motion in
   * this frame, the metres per unit they came to (with the readings'
   * sign) and how closely they agreed (a correlation; 0 otherwise), and
   * `metres_lag` how much later than the frames the readings were found
   * to show the same motion (milliseconds);
   * `metres_applied` is the factor every position was multiplied by, about
   * the world's origin, when the world was put in metres in this frame
   * (0 otherwise). Once in metres, the part of the map the camera is on
   * goes on being measured, and where it has come away from metres it is
   * made larger or smaller the same way (about the place where the
   * tracker walked onto it from another part, where it did so without a
   * break, so that the two stay joined): `metres_applied` is then that
   * factor too, `metres_again` is true, and the rest of the map (other
   * parts, seen apart from this one) is left as it was. Either way, what
   * was anchored there grows with it (`anchor_pose(id).scale`), nothing
   * moves in the picture, and a page multiplies what it keeps in the
   * world's units by the factor. `spread_over` is, in a frame in which
   * the tracker came back to a part of its map it had left and took out
   * the drift of the walk since, how many keyframes of that walk the
   * correction was spread over: what was mapped and anchored early in it
   * moved by little, what was mapped lately by the whole correction (0
   * otherwise, also where the correction moved it all in one piece).
   */
  frame_report(): any;
  /**
   * As `hit_test`, for a line of sight given in world coordinates: where
   * it starts and which way it runs.
   */
  hit_test_ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): any;
  /**
   * Where the accelerometer has been found to sit from the camera,
   * `[x, y, z]` in metres in the camera's axes (X right, Y down, Z
   * ahead), with the sign the readings come with (reversed in WebKit):
   * the measure of metres takes out its swing about the camera as the
   * phone turns. `[0, 0, 0]` until a stretch has been compared.
   */
  metres_lever(): Float64Array;
  /**
   * Ask for a place of the world to be kept where it is: `x`, `y`, `z`
   * in world coordinates, as `hit_test` gives a landing's `position`.
   * Returns the anchor's number (undefined for a position that is not
   * one).
   *
   * Put what you place on anchors, and read each anchor's pose again
   * every frame (`anchor_pose`). The tracker revises its own past: when
   * it finds its way back to a part of its map that it had drifted away
   * from, what it mapped in between is moved by the drift that is taken
   * out, and an anchor placed in between moves with it, so that what
   * stands on it stays on the scene. Anchors last until they are removed
   * or tracking starts afresh (`reset`, a new field of view); a number
   * is not given out twice.
   */
  place_anchor(x: number, y: number, z: number): number | undefined;
  /**
   * How strongly reported poses are smoothed: 0 (off) to 1 (heaviest).
   */
  get_smoothing(): number;
  /**
   * Once the gyroscope is in use: how many milliseconds after the motion
   * it shows a camera frame is stamped. NaN before that.
   */
  gyro_delay_ms(): number;
  /**
   * Process a frame and return the 6DoF pose `{ rotation: [x, y, z, w],
   * translation: [x, y, z] }`: the camera's orientation and position in
   * the world (camera-to-world), in the frame of the first camera with
   * X right, Y down, Z forward.
   *
   * Null for a frame whose bytes are fewer than its size asks for. A
   * frame of another size than the ones before (a phone turned on its
   * side) begins tracking again.
   */
  process_frame(rgba: Uint8Array, width: number, height: number): any;
  /**
   * Let an anchor go. Returns whether there was one of that number.
   */
  remove_anchor(id: number): boolean;
  /**
   * Set how strongly reported poses are smoothed: 0 turns smoothing off,
   * 1 is the heaviest. The filter smooths hard while the camera is nearly
   * still and lightly while it moves, so that virtual objects stop
   * shaking without trailing behind the picture. Off (0) by default: on
   * recordings from a phone every strength made virtual objects slide
   * more against the picture.
   */
  set_smoothing(strength: number): void;
  /**
   * How many surfaces `surfaces()` would give.
   */
  surface_count(): number;
  /**
   * The map's points as a flat array [x1, y1, z1, x2, y2, z2, ...], each
   * once, in world coordinates (the frame the pose is given in: computer
   * vision axes, origin where the camera started), including points that
   * are not in view at the moment.
   */
  get_map_points(): Float64Array;
  /**
   * Share of the picture's matches that the gyroscope has explained of
   * late, under the best way found of reading it: 1 is all of them.
   */
  gyro_agreement(): number;
  /**
   * Set calibrated camera intrinsics, in pixels of the frames passed to
   * `process_frame`: focal lengths and principal point. Returns false,
   * changing nothing, for values that are not finite or focal lengths
   * that are not positive. Tracking restarts.
   */
  set_intrinsics(fx: number, fy: number, cx: number, cy: number): boolean;
  /**
   * Get the number of tracked points.
   */
  tracked_points(): number;
  /**
   * Once the gyroscope is in use: the order in which this browser names
   * its axes, "standard" or "webkit". Empty before that.
   */
  gyro_axis_order(): string;
  /**
   * How many points the map holds: points that were seen from two places
   * far enough apart to be placed in the world. The pose is taken from
   * them once enough are in view.
   */
  map_point_count(): number;
  /**
   * Metres per unit of the world, by the accelerometer so far: before the
   * world is put in metres, the factor it would be multiplied by; after,
   * by the stretches on the part of the map the camera is on since it
   * was last measured, close to 1 for as long as that part keeps its
   * scale. NaN before any stretch of motion has agreed.
   */
  metres_per_unit(): number;
  /**
   * How far the measure of metres has come: 0 to 1 (1 once the world is
   * in metres).
   */
  metres_progress(): number;
  /**
   * Empty the map. The pose is then worked out from the keyframe alone
   * until a new map has formed.
   */
  clear_map_points(): void;
  /**
   * While the gyroscope is being checked (or has been left out): what
   * the check has mostly been waiting for in the last ten frames or so.
   * "turning" (the phone has to turn by a degree or more: that is what
   * tells one way of reading the gyroscope from another), "readings"
   * (the gyroscope's readings reach the engine too far apart, more than
   * a tenth of a second, for the turn between two frames to be followed;
   * a page too busy to be handed them shows this), "matches" (too few
   * points in view), "times" (frames are given without their capture
   * time: use `process_frame_at`). Empty when frames are being weighed,
   * and when the gyroscope is in use or absent.
   */
  gyro_waiting_for(): string;
  /**
   * Process a frame, saying when the camera captured it: milliseconds on
   * the page's clock (`performance.now()`), which is what
   * `requestVideoFrameCallback` reports as a frame's `captureTime`. Same
   * result as `process_frame`, plus: the time lets gyroscope readings
   * given to `push_rotation_rate` be lined up with the picture.
   */
  process_frame_at(rgba: Uint8Array, width: number, height: number, time_ms: number): any;
  /**
   * Give the tracker a reading of the orientation sensor exactly as the
   * browser reports it (`deviceorientation`): the event's time in
   * milliseconds, `alpha`, `beta` and `gamma` in degrees (NaN for one
   * the browser gives as null), and the screen's angle in degrees
   * (`screen.orientation.angle`). Nothing is to be converted in
   * JavaScript. This is how the tracker learns which way is up, which is
   * what tells a floor from a wall (see `get_up`).
   */
  push_orientation(time_ms: number, alpha: number, beta: number, gamma: number, screen_angle: number): void;
  /**
   * Tell the tracker how this device's gyroscope was read the last time:
   * what `gyro_axis_order()` ("standard" or "webkit") and
   * `gyro_delay_ms()` gave once it was in use, kept by the page from an
   * earlier session on the same device and browser.
   *
   * The gyroscope is then used from the first frame instead of after the
   * second or so the check takes, and that second is when it matters
   * most: until the gyroscope is in use, a camera carried past a floor
   * takes its own travel for turning. The reading stays on trial like any
   * other, and is dropped if the picture comes to contradict it. Call it
   * before the first reading is given. Returns false, changing nothing,
   * for an axis order that is neither of the two or a delay outside
   * -20..150.
   */
  set_gyro_reading(axis_order: string, delay_ms: number): boolean;
  /**
   * Field of view the tracker assumes along the longer side of the
   * frame, in degrees. 70 unless set.
   */
  get_field_of_view(): number;
  /**
   * Median parallax in degrees between the keyframe and the current view
   * (near zero while the camera only rotates).
   */
  get_last_parallax(): number;
  /**
   * Give the tracker an accelerometer reading exactly as the browser
   * reports it in a `devicemotion` event: `event.timeStamp`, then
   * `event.acceleration.x`, `.y`, `.z`, then
   * `event.accelerationIncludingGravity.x`, `.y`, `.z` (metres per second
   * squared; pass `NaN` for any the browser gives as null), then
   * `screen.orientation.angle`.
   *
   * Do not convert anything: browsers disagree about the readings' sign
   * (WebKit gives the opposite of the standard). The tracker holds
   * stretches of two seconds of them against its own account of how the
   * phone moved, and once four agree it puts its world in metres
   * (`units()`). That takes the phone being moved, side to side say, for
   * five seconds or so. Frames must be given with `process_frame_at`.
   */
  push_acceleration(time_ms: number, x: number, y: number, z: number, gx: number, gy: number, gz: number, screen_angle: number): void;
  /**
   * Tell the tracker the camera's field of view along the longer side of
   * the frame, in degrees. Returns false, changing nothing, for a value
   * outside 10..170. Worth getting right: a camera 10 degrees wider than
   * assumed makes the pose several times shakier. Tracking restarts.
   */
  set_field_of_view(degrees: number): boolean;
  /**
   * While the world is not in metres: what the measure is waiting for.
   * "readings" (no accelerometer readings, or they reach the engine more
   * than a tenth of a second apart), "times" (frames come without their
   * capture time), "motion" (the phone has to be moved, side to side say,
   * with something near enough in view for the picture to show it: no map
   * has formed yet, or the last two seconds showed too little motion, or
   * the picture and the accelerometer did not agree on it), or "tracking"
   * (the pose was held back, lost or put right too often for two seconds
   * of it to be compared). Empty while stretches are being compared, and
   * once the world is in metres.
   */
  metres_waiting_for(): string;
  /**
   * Give the tracker a gyroscope reading exactly as the browser reports
   * it in a `devicemotion` event: `event.timeStamp`, then
   * `event.rotationRate.alpha`, `.beta`, `.gamma` (degrees per second),
   * then `screen.orientation.angle`.
   *
   * Do not convert or reorder anything. Browsers disagree about which
   * axis each rate belongs to (WebKit differs from the standard), and
   * devices about how late a camera frame is stamped, so the tracker
   * works both out itself by weighing every way of reading the gyroscope
   * against the picture, and uses it only once one of them clearly
   * explains how the picture's points have moved. Frames must be given
   * with `process_frame_at` for this to work.
   */
  push_rotation_rate(time_ms: number, alpha: number, beta: number, gamma: number, screen_angle: number): void;
  /**
   * How many times, since the world was put in metres, the part of the
   * map the camera was on had come away from metres and was measured
   * again (see `frame_report().metres_again`).
   */
  metres_measured_again(): number;
  /**
   * The same for the points whose place is known well: those seen from
   * two places far enough apart (their sight lines three degrees apart or
   * more) that their distance is not a rough guess. A point is first
   * placed at half that, to have something to steer by, and placed again
   * as the camera travels on; on recordings, points placed at under three
   * degrees lay two to four times further from the surface they belong to
   * than the rest. This is the array to measure surfaces by.
   */
  get_settled_map_points(): Float64Array;
  /**
   * Create a new 6DoF tracker for frames of this size. Throws for a size
   * of nothing, as a video's is until its first frame has come.
   */
  constructor(width: number, height: number);
  /**
   * Reset the tracker.
   */
  reset(): void;
  /**
   * What the world's units are: "assumed" (the tracker's own: the
   * typical scene point is `get_scale()` units away) or "metres" (once
   * measured with the accelerometer; `get_scale()` is then that distance
   * in metres).
   */
  units(): string;
  /**
   * The direction opposite to gravity in the tracker's world, `[x, y,
   * z]`, a unit vector. See `up_source` for where it comes from.
   */
  get_up(): Float64Array;
  /**
   * Say which way is up in the tracker's world (the first camera's
   * frame: X right, Y down, Z forward), for a page that knows and has no
   * orientation sensor to pass on. It holds until `reset()`. Returns
   * false, changing nothing, for a direction that is not one.
   */
  set_up(x: number, y: number, z: number): boolean;
  /**
   * Get the current pose as JSON.
   */
  get_pose(): any;
  /**
   * What the line of sight through a point of the picture lands on, for
   * the pose last returned: `x` and `y` in pixels of the frames given to
   * `process_frame`. Returns `{ kind, surface, position, normal,
   * distance, upright, points }` or null.
   *
   * `kind` is "surface" (the line meets a surface within its outline;
   * `surface` is its id), "points" (it comes down among mapped points
   * that lie level together but are too few to be a surface yet;
   * `surface` is null) or "beyond" (it meets the plane of a surface
   * outside its outline: a floor is taken to go on, a wall for a little
   * way, anything else only by a hand's width). `position` is where it
   * lands and `normal` which way the surface faces there, both `[x, y,
   * z]` in world coordinates; `distance` is how far along the line that
   * is; `points` how many mapped points say so.
   */
  hit_test(x: number, y: number): any;
  /**
   * The flat parts of the scene found in the map so far, as an array of
   * `{ id, upright, floor, centre, normal, outline, area, points,
   * thickness, changed, took_over }`.
   *
   * `upright` is false for a level surface (a floor, a table top) and
   * true for an upright one (a wall, the front of a cabinet); surfaces
   * at other tilts are not reported. `floor` marks the lowest level
   * surface that lies well below the camera. `centre` and `normal` are
   * `[x, y, z]` in world coordinates, the normal a unit vector pointing
   * to the side the surface was seen from. `outline` is the hull of the
   * surface's points as a flat array `[x1, y1, z1, x2, ...]`, in order
   * round it, and `area` what it encloses. `points` is how many mapped
   * points the surface rests on, and `thickness` how far from its plane
   * a point may lie to belong to it (three times how far its own points
   * lie from it: a measure of how flat the map has it). `changed` is the
   * number of the frame in which it last changed, and `took_over` the
   * ids of surfaces that turned out to be part of this one at the latest
   * look.
   *
   * The map is looked over five times a second or so. A surface keeps
   * its `id` for as long as it lasts, and ids are not used twice. A
   * surface shows only where the tracker has points on it and the camera
   * has travelled a little while seeing it: a bare wall is not found.
   */
  surfaces(): any;
  /**
   * Get the translation scale: the distance (world units) from the camera
   * to the typical tracked scene point. Assumed unless `units()` is
   * "metres", when it is that distance as measured, in metres.
   */
  get_scale(): number;
  /**
   * Set the translation scale: how far (world units) the scene is from
   * the camera. A single camera cannot measure absolute distance;
   * translation is reported relative to this. Default 1.5.
   *
   * Changing it while tracking rescales the world about its origin: the
   * camera's position and every map point move with it, so anything
   * placed by position has to be rescaled the same way. With the
   * accelerometer's readings given, the tracker measures the scale and
   * puts the world in metres itself: a scale set before that is a guess
   * it replaces, one set after it takes the world out of metres until
   * tracking starts afresh.
   */
  set_scale(scale: number): void;
  /**
   * Where `get_up` comes from: "sensor" (the orientation readings given
   * to `push_orientation`, put together over the last seconds), "told"
   * (`set_up`), or "assumed" (neither yet: up is taken to be the top of
   * the first picture).
   */
  up_source(): string;
}

/**
 * Log an error message to the browser console.
 *
 * Exported to JavaScript as `console_error`.
 */
export function console_error(message: string): void;

/**
 * Log a message to the browser console.
 *
 * Exported to JavaScript as `console_log`.
 */
export function console_log(message: string): void;

/**
 * Log a warning message to the browser console.
 *
 * Exported to JavaScript as `console_warn`.
 */
export function console_warn(message: string): void;

/**
 * Count the number of features detected (without returning full keypoint data).
 * Useful for quick feature density checks.
 */
export function count_features(rgba_data: Uint8Array, width: number, height: number, threshold: number): number;

/**
 * Detect FAST corners in an RGBA image.
 *
 * # Arguments
 * * `rgba_data` - RGBA pixel data as a flat array (4 bytes per pixel)
 * * `width` - Image width in pixels
 * * `height` - Image height in pixels
 * * `threshold` - Intensity difference threshold (typically 20-50)
 *
 * # Returns
 * A JsValue containing a JSON array of keypoints with x, y, and score.
 */
export function detect_features(rgba_data: Uint8Array, width: number, height: number, threshold: number): any;

/**
 * Detect FAST corners with custom NMS radius.
 *
 * # Arguments
 * * `rgba_data` - RGBA pixel data
 * * `width` - Image width
 * * `height` - Image height
 * * `threshold` - Intensity difference threshold
 * * `nms_radius` - Non-maximum suppression radius in pixels
 *
 * # Returns
 * A JsValue containing a JSON array of keypoints.
 */
export function detect_features_advanced(rgba_data: Uint8Array, width: number, height: number, threshold: number, nms_radius: number): any;

/**
 * Extract features with ORB descriptors (WASM binding).
 *
 * Returns a JsValue containing an array of features with keypoints and descriptors.
 */
export function extract_features_with_descriptors(rgba_data: Uint8Array, width: number, height: number, threshold: number, max_features: number): any;

/**
 * Get the grayscale version of an RGBA image.
 * Useful for debugging or visualization.
 */
export function get_grayscale(rgba_data: Uint8Array): Uint8Array;

/**
 * Get the current high-resolution timestamp from the browser's Performance API.
 * Returns milliseconds since the page was loaded.
 * Works in both window and worker contexts.
 */
export function get_performance_now(): number;

/**
 * A simple greeting function to verify WASM integration is working.
 * This function logs to the browser console and returns a greeting message.
 */
export function greet(name: string): string;

/**
 * Initialize the WASM module with panic hook for better error messages.
 * This function is automatically called when the WASM module is loaded.
 */
export function init(): void;

/**
 * Match features between two frames (WASM binding).
 *
 * Returns matched feature pairs as indices.
 */
export function match_features(features1_js: any, features2_js: any, max_distance: number): any;

/**
 * Returns the version of the QUAR engine.
 */
export function version(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_adaptiveconfig_free: (a: number, b: number) => void;
  readonly __wbg_adaptivehandle_free: (a: number, b: number) => void;
  readonly __wbg_breakdownreport_free: (a: number, b: number) => void;
  readonly __wbg_engineconfig_free: (a: number, b: number) => void;
  readonly __wbg_frametiming_free: (a: number, b: number) => void;
  readonly __wbg_get_adaptiveconfig_adjustment_delay: (a: number) => number;
  readonly __wbg_get_adaptiveconfig_enabled: (a: number) => number;
  readonly __wbg_get_adaptiveconfig_min_fps: (a: number) => number;
  readonly __wbg_get_adaptiveconfig_smoothing: (a: number) => number;
  readonly __wbg_get_adaptiveconfig_target_fps: (a: number) => number;
  readonly __wbg_get_breakdownreport_detection_pct: (a: number) => number;
  readonly __wbg_get_breakdownreport_grayscale_pct: (a: number) => number;
  readonly __wbg_get_breakdownreport_other_pct: (a: number) => number;
  readonly __wbg_get_breakdownreport_pose_pct: (a: number) => number;
  readonly __wbg_get_breakdownreport_tracking_pct: (a: number) => number;
  readonly __wbg_get_frametiming_feature_count: (a: number) => number;
  readonly __wbg_get_frametiming_tracked_count: (a: number) => number;
  readonly __wbg_get_pose3d_qw: (a: number) => number;
  readonly __wbg_get_pose3d_qx: (a: number) => number;
  readonly __wbg_get_pose3d_qy: (a: number) => number;
  readonly __wbg_get_pose3d_qz: (a: number) => number;
  readonly __wbg_get_pose3d_x: (a: number) => number;
  readonly __wbg_get_pose3d_y: (a: number) => number;
  readonly __wbg_get_qualitysettings_fast_threshold: (a: number) => number;
  readonly __wbg_get_qualitysettings_pose_smoothing: (a: number) => number;
  readonly __wbg_get_qualitysettings_window_size: (a: number) => number;
  readonly __wbg_get_timingreport_frame_count: (a: number) => number;
  readonly __wbg_get_timingreport_max_total_ms: (a: number) => number;
  readonly __wbg_get_timingreport_min_total_ms: (a: number) => number;
  readonly __wbg_imagetargetdetectorhandle_free: (a: number, b: number) => void;
  readonly __wbg_lightingestimatorhandle_free: (a: number, b: number) => void;
  readonly __wbg_pose3d_free: (a: number, b: number) => void;
  readonly __wbg_set_adaptiveconfig_adjustment_delay: (a: number, b: number) => void;
  readonly __wbg_set_adaptiveconfig_enabled: (a: number, b: number) => void;
  readonly __wbg_set_adaptiveconfig_min_fps: (a: number, b: number) => void;
  readonly __wbg_set_adaptiveconfig_smoothing: (a: number, b: number) => void;
  readonly __wbg_set_adaptiveconfig_target_fps: (a: number, b: number) => void;
  readonly __wbg_set_breakdownreport_detection_pct: (a: number, b: number) => void;
  readonly __wbg_set_breakdownreport_grayscale_pct: (a: number, b: number) => void;
  readonly __wbg_set_breakdownreport_other_pct: (a: number, b: number) => void;
  readonly __wbg_set_breakdownreport_pose_pct: (a: number, b: number) => void;
  readonly __wbg_set_breakdownreport_tracking_pct: (a: number, b: number) => void;
  readonly __wbg_set_frametiming_feature_count: (a: number, b: number) => void;
  readonly __wbg_set_frametiming_tracked_count: (a: number, b: number) => void;
  readonly __wbg_set_pose3d_qw: (a: number, b: number) => void;
  readonly __wbg_set_pose3d_qx: (a: number, b: number) => void;
  readonly __wbg_set_pose3d_qy: (a: number, b: number) => void;
  readonly __wbg_set_pose3d_qz: (a: number, b: number) => void;
  readonly __wbg_set_pose3d_x: (a: number, b: number) => void;
  readonly __wbg_set_pose3d_y: (a: number, b: number) => void;
  readonly __wbg_set_qualitysettings_fast_threshold: (a: number, b: number) => void;
  readonly __wbg_set_qualitysettings_pose_smoothing: (a: number, b: number) => void;
  readonly __wbg_set_qualitysettings_window_size: (a: number, b: number) => void;
  readonly __wbg_set_timingreport_frame_count: (a: number, b: number) => void;
  readonly __wbg_set_timingreport_max_total_ms: (a: number, b: number) => void;
  readonly __wbg_set_timingreport_min_total_ms: (a: number, b: number) => void;
  readonly __wbg_timingreport_free: (a: number, b: number) => void;
  readonly __wbg_tracker6dofhandle_free: (a: number, b: number) => void;
  readonly adaptiveconfig_new: () => number;
  readonly adaptiveconfig_target_30fps: () => number;
  readonly adaptivehandle_avg_frame_time_ms: (a: number) => number;
  readonly adaptivehandle_estimated_fps: (a: number) => number;
  readonly adaptivehandle_fast_threshold: (a: number) => number;
  readonly adaptivehandle_frame_skip: (a: number) => number;
  readonly adaptivehandle_is_degraded: (a: number) => number;
  readonly adaptivehandle_max_features: (a: number) => number;
  readonly adaptivehandle_new: () => number;
  readonly adaptivehandle_pyramid_levels: (a: number) => number;
  readonly adaptivehandle_quality_level: (a: number) => number;
  readonly adaptivehandle_record_frame: (a: number, b: number) => number;
  readonly adaptivehandle_reset_stats: (a: number) => void;
  readonly adaptivehandle_set_quality_level: (a: number, b: number) => void;
  readonly adaptivehandle_window_size: (a: number) => number;
  readonly console_error: (a: number, b: number) => void;
  readonly console_log: (a: number, b: number) => void;
  readonly console_warn: (a: number, b: number) => void;
  readonly count_features: (a: number, b: number, c: number, d: number, e: number) => number;
  readonly detect_features: (a: number, b: number, c: number, d: number, e: number) => any;
  readonly detect_features_advanced: (a: number, b: number, c: number, d: number, e: number, f: number) => any;
  readonly engineconfig_adaptive_quality: (a: number) => number;
  readonly engineconfig_debug: (a: number) => number;
  readonly engineconfig_new: () => number;
  readonly engineconfig_set_adaptive_quality: (a: number, b: number) => void;
  readonly engineconfig_set_debug: (a: number, b: number) => void;
  readonly engineconfig_set_target_fps: (a: number, b: number) => void;
  readonly engineconfig_target_fps: (a: number) => number;
  readonly extract_features_with_descriptors: (a: number, b: number, c: number, d: number, e: number, f: number) => any;
  readonly frametiming_new: () => number;
  readonly get_grayscale: (a: number, b: number) => [number, number];
  readonly get_performance_now: () => number;
  readonly greet: (a: number, b: number) => [number, number];
  readonly imagetargetdetectorhandle_add_curved_template: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => number;
  readonly imagetargetdetectorhandle_add_template: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number;
  readonly imagetargetdetectorhandle_detect: (a: number, b: number, c: number, d: number, e: number) => any;
  readonly imagetargetdetectorhandle_following_count: (a: number) => number;
  readonly imagetargetdetectorhandle_forget: (a: number) => void;
  readonly imagetargetdetectorhandle_get_template_feature_count: (a: number, b: number, c: number) => number;
  readonly imagetargetdetectorhandle_new: () => number;
  readonly imagetargetdetectorhandle_remove_template: (a: number, b: number, c: number) => number;
  readonly imagetargetdetectorhandle_set_intrinsics: (a: number, b: number, c: number, d: number, e: number) => number;
  readonly imagetargetdetectorhandle_set_search_budget: (a: number, b: number) => void;
  readonly imagetargetdetectorhandle_template_count: (a: number) => number;
  readonly imagetargetdetectorhandle_track: (a: number, b: number, c: number, d: number, e: number) => any;
  readonly imagetargetdetectorhandle_with_config: (a: number, b: number, c: number) => number;
  readonly lightingestimatorhandle_ambient_color: (a: number) => [number, number];
  readonly lightingestimatorhandle_ambient_intensity: (a: number) => number;
  readonly lightingestimatorhandle_analyze_frame: (a: number, b: number, c: number, d: number, e: number) => any;
  readonly lightingestimatorhandle_color_temperature: (a: number) => number;
  readonly lightingestimatorhandle_confidence: (a: number) => number;
  readonly lightingestimatorhandle_directional_direction: (a: number) => [number, number];
  readonly lightingestimatorhandle_directional_intensity: (a: number) => number;
  readonly lightingestimatorhandle_get_estimate: (a: number) => any;
  readonly lightingestimatorhandle_new: () => number;
  readonly lightingestimatorhandle_reset: (a: number) => void;
  readonly lightingestimatorhandle_set_analysis_interval: (a: number, b: number) => void;
  readonly lightingestimatorhandle_with_smoothing: (a: number) => number;
  readonly match_features: (a: any, b: any, c: number) => any;
  readonly pose3d_from_components: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
  readonly pose3d_new: () => number;
  readonly pose3d_position: (a: number) => [number, number];
  readonly pose3d_quaternion: (a: number) => [number, number];
  readonly pose3d_to_matrix4: (a: number) => [number, number];
  readonly qrdetectorhandle_debug_detect_patterns: (a: number, b: number, c: number, d: number, e: number) => number;
  readonly qrdetectorhandle_debug_get_image_stats: (a: number, b: number, c: number, d: number, e: number) => any;
  readonly qrdetectorhandle_debug_get_patterns: (a: number, b: number, c: number, d: number, e: number) => any;
  readonly qrdetectorhandle_debug_get_threshold: (a: number, b: number, c: number, d: number, e: number) => number;
  readonly qrdetectorhandle_detect: (a: number, b: number, c: number, d: number, e: number) => any;
  readonly qrdetectorhandle_get_qr_size: (a: number) => number;
  readonly qrdetectorhandle_new: () => number;
  readonly qrdetectorhandle_set_qr_size: (a: number, b: number) => void;
  readonly qualitysettings_for_level: (a: number) => number;
  readonly timingreport_breakdown_percentages: (a: number) => number;
  readonly timingreport_estimated_fps: (a: number) => number;
  readonly timingreport_meets_30fps: (a: number) => number;
  readonly timingreport_meets_60fps: (a: number) => number;
  readonly timingreport_to_json: (a: number) => [number, number];
  readonly tracker6dofhandle_anchor_count: (a: number) => number;
  readonly tracker6dofhandle_anchor_pose: (a: number, b: number) => any;
  readonly tracker6dofhandle_clear_map_points: (a: number) => void;
  readonly tracker6dofhandle_frame_report: (a: number) => any;
  readonly tracker6dofhandle_get_field_of_view: (a: number) => number;
  readonly tracker6dofhandle_get_last_parallax: (a: number) => number;
  readonly tracker6dofhandle_get_map_points: (a: number) => [number, number];
  readonly tracker6dofhandle_get_pose: (a: number) => any;
  readonly tracker6dofhandle_get_scale: (a: number) => number;
  readonly tracker6dofhandle_get_settled_map_points: (a: number) => [number, number];
  readonly tracker6dofhandle_get_smoothing: (a: number) => number;
  readonly tracker6dofhandle_get_up: (a: number) => [number, number];
  readonly tracker6dofhandle_gyro_agreement: (a: number) => number;
  readonly tracker6dofhandle_gyro_axis_order: (a: number) => [number, number];
  readonly tracker6dofhandle_gyro_delay_ms: (a: number) => number;
  readonly tracker6dofhandle_gyro_status: (a: number) => [number, number];
  readonly tracker6dofhandle_gyro_waiting_for: (a: number) => [number, number];
  readonly tracker6dofhandle_hit_test: (a: number, b: number, c: number) => any;
  readonly tracker6dofhandle_hit_test_ray: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => any;
  readonly tracker6dofhandle_map_point_count: (a: number) => number;
  readonly tracker6dofhandle_metres_lever: (a: number) => [number, number];
  readonly tracker6dofhandle_metres_measured_again: (a: number) => number;
  readonly tracker6dofhandle_metres_per_unit: (a: number) => number;
  readonly tracker6dofhandle_metres_progress: (a: number) => number;
  readonly tracker6dofhandle_metres_waiting_for: (a: number) => [number, number];
  readonly tracker6dofhandle_new: (a: number, b: number) => [number, number, number];
  readonly tracker6dofhandle_place_anchor: (a: number, b: number, c: number, d: number) => number;
  readonly tracker6dofhandle_process_frame: (a: number, b: number, c: number, d: number, e: number) => any;
  readonly tracker6dofhandle_process_frame_at: (a: number, b: number, c: number, d: number, e: number, f: number) => any;
  readonly tracker6dofhandle_push_acceleration: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
  readonly tracker6dofhandle_push_orientation: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly tracker6dofhandle_push_rotation_rate: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly tracker6dofhandle_remove_anchor: (a: number, b: number) => number;
  readonly tracker6dofhandle_reset: (a: number) => void;
  readonly tracker6dofhandle_set_field_of_view: (a: number, b: number) => number;
  readonly tracker6dofhandle_set_gyro_reading: (a: number, b: number, c: number, d: number) => number;
  readonly tracker6dofhandle_set_intrinsics: (a: number, b: number, c: number, d: number, e: number) => number;
  readonly tracker6dofhandle_set_scale: (a: number, b: number) => void;
  readonly tracker6dofhandle_set_smoothing: (a: number, b: number) => void;
  readonly tracker6dofhandle_set_up: (a: number, b: number, c: number, d: number) => number;
  readonly tracker6dofhandle_surface_count: (a: number) => number;
  readonly tracker6dofhandle_surfaces: (a: number) => any;
  readonly tracker6dofhandle_tracked_points: (a: number) => number;
  readonly tracker6dofhandle_units: (a: number) => [number, number];
  readonly tracker6dofhandle_up_source: (a: number) => [number, number];
  readonly version: () => [number, number];
  readonly init: () => void;
  readonly qrdetectorhandle_set_intrinsics: (a: number, b: number, c: number, d: number, e: number) => number;
  readonly __wbg_set_frametiming_detection_ms: (a: number, b: number) => void;
  readonly __wbg_set_frametiming_grayscale_ms: (a: number, b: number) => void;
  readonly __wbg_set_frametiming_pose_ms: (a: number, b: number) => void;
  readonly __wbg_set_frametiming_total_ms: (a: number, b: number) => void;
  readonly __wbg_set_frametiming_tracking_ms: (a: number, b: number) => void;
  readonly __wbg_set_pose3d_z: (a: number, b: number) => void;
  readonly __wbg_set_qualitysettings_frame_skip: (a: number, b: number) => void;
  readonly __wbg_set_qualitysettings_max_features: (a: number, b: number) => void;
  readonly __wbg_set_qualitysettings_pyramid_levels: (a: number, b: number) => void;
  readonly __wbg_set_timingreport_avg_detection_ms: (a: number, b: number) => void;
  readonly __wbg_set_timingreport_avg_grayscale_ms: (a: number, b: number) => void;
  readonly __wbg_set_timingreport_avg_pose_ms: (a: number, b: number) => void;
  readonly __wbg_set_timingreport_avg_total_ms: (a: number, b: number) => void;
  readonly __wbg_set_timingreport_avg_tracking_ms: (a: number, b: number) => void;
  readonly __wbg_get_frametiming_detection_ms: (a: number) => number;
  readonly __wbg_get_frametiming_grayscale_ms: (a: number) => number;
  readonly __wbg_get_frametiming_pose_ms: (a: number) => number;
  readonly __wbg_get_frametiming_total_ms: (a: number) => number;
  readonly __wbg_get_frametiming_tracking_ms: (a: number) => number;
  readonly __wbg_get_pose3d_z: (a: number) => number;
  readonly __wbg_get_qualitysettings_frame_skip: (a: number) => number;
  readonly __wbg_get_qualitysettings_max_features: (a: number) => number;
  readonly __wbg_get_qualitysettings_pyramid_levels: (a: number) => number;
  readonly __wbg_get_timingreport_avg_detection_ms: (a: number) => number;
  readonly __wbg_get_timingreport_avg_grayscale_ms: (a: number) => number;
  readonly __wbg_get_timingreport_avg_pose_ms: (a: number) => number;
  readonly __wbg_get_timingreport_avg_total_ms: (a: number) => number;
  readonly __wbg_get_timingreport_avg_tracking_ms: (a: number) => number;
  readonly __wbg_qrdetectorhandle_free: (a: number, b: number) => void;
  readonly __wbg_qualitysettings_free: (a: number, b: number) => void;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_exn_store: (a: number) => void;
  readonly __externref_table_alloc: () => number;
  readonly __wbindgen_externrefs: WebAssembly.Table;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
