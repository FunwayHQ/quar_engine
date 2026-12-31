/**
 * The 6DoF tracker, as the engine's `Tracker6DoFHandle` offers it.
 *
 * The engine works out the camera's orientation and position from its
 * picture, with the phone's gyroscope as a witness of rotation where there
 * is one. This wrapper adds types, a tracking-confidence reading and the
 * conversion from the engine's axes to Three.js.
 *
 * Three things to know:
 *
 * - **Axes.** The engine speaks computer vision axes (X right, Y down, Z
 *   forward). Three.js has Y up and Z towards the viewer, so Y and Z change
 *   sign on the way: use `applyToCamera` or `getPoseForThreeJS`.
 * - **Scale.** One camera cannot measure distance. Positions are scaled so
 *   that the typical scene point is `sceneDistance` units away (1.5 unless
 *   set). Hand over the accelerometer's readings raw (`pushAcceleration`)
 *   and the engine measures distances itself once the phone has been moved
 *   about, side to side say, for five seconds or so: it then puts its world
 *   in metres (`units`). Otherwise something of known size (a QR code, an
 *   image target) seen from two places says how many units make a metre.
 * - **The gyroscope** is given raw, as the browser reports it
 *   (`pushRotationRate`), and frames must then come with their capture time
 *   (`processFrame(image, timeMs)`). The engine weighs every way of reading
 *   the gyroscope against the picture before it uses it; `gyroStatus` says
 *   where that stands. What it finds is about the device, so it is worth
 *   keeping from one visit to the next (`gyroReading`, and the `gyroReading`
 *   option): the check takes the first second or so of a session, and until
 *   it is done a camera carried past a floor takes its own travel for
 *   turning.
 *
 * And a fourth, for anything that stands on a floor or hangs on a wall:
 *
 * - **Which way is up, and surfaces.** The tracker's world starts out
 *   aligned with the screen, however the phone is held. Hand over the
 *   orientation sensor's readings raw (`pushOrientation`) and the engine
 *   learns which way is really up in that world (`up`). With that it finds
 *   the flat parts of the scene in its map (`getSurfaces`: floors and table
 *   tops, walls) and says what a line of sight lands on (`hitTest`). A
 *   surface is found once the camera has travelled a little while looking
 *   at it, and only where it has something on it to see.
 *
 * And a fifth, for anything that is to stay where it was put:
 *
 * - **Anchors.** The tracker revises its own past. When it finds its way
 *   back to a part of its map that it had drifted away from, what it mapped
 *   in between is moved by the drift that is taken out, and a thing placed
 *   in between has to move with it or it ends up beside the wall it was
 *   hung on. Give the engine the place (`placeAnchor`) and read it again
 *   every frame (`getAnchor`): the engine carries anchors along.
 */

import type { Camera } from 'three';

/**
 * 6DoF pose: the camera's orientation and position in the world, in the
 * engine's axes (X right, Y down, Z forward). The world is the first
 * frame's camera.
 */
export interface Pose6DoF {
  /** Rotation as quaternion [x, y, z, w] */
  rotation: [number, number, number, number];
  /** Position [x, y, z], in units of the scene distance */
  translation: [number, number, number];
}

/**
 * Tracking confidence level, from the number of points being followed.
 */
export type TrackingConfidence = 'lost' | 'low' | 'medium' | 'high';

/**
 * Whether the gyroscope is in use: "none" (no readings), "checking" (being
 * weighed against the picture; this takes a third of a second or so of the
 * phone turning by a degree or more), "used", or "rejected" (no way of
 * reading it explains the picture, and it is left out).
 */
export type GyroStatus = 'none' | 'checking' | 'used' | 'rejected';

/** What the check of the gyroscope is waiting for (`Tracker6DoF.gyroWaitingFor`). */
export type GyroWaitingFor = 'turning' | 'readings' | 'matches' | 'times';

/**
 * What the world's units are: "assumed" (the tracker's own: the typical
 * scene point is `sceneDistance` units away) or "metres" (measured with the
 * accelerometer).
 */
export type Units = 'assumed' | 'metres';

/** What the measure of metres is waiting for (`Tracker6DoF.metresWaitingFor`). */
export type MetresWaitingFor = 'readings' | 'times' | 'motion' | 'tracking';

/**
 * How a device's gyroscope is read: which axis each of the browser's three
 * rates belongs to ("standard": alpha about Z, beta about X, gamma about Y;
 * "webkit": X, Y, Z; the names are the engine's own, and the W3C's draft of
 * November 2026 has the second), and how many milliseconds after the motion
 * it shows a camera frame is stamped.
 */
export interface GyroReading {
  axisOrder: 'standard' | 'webkit';
  delayMs: number;
}

/**
 * On whose word the tracker has which way is up: "assumed" (nothing has
 * said: the top of the first picture), "sensor" (the orientation sensor's
 * readings) or "told" (`setUp`).
 */
export type UpSource = 'assumed' | 'sensor' | 'told';

/** A point or a direction, `[x, y, z]`. */
export type Triple = [number, number, number];

/**
 * A flat part of the scene that the tracker has found in its map, in world
 * coordinates and the engine's axes (X right, Y down, Z forward).
 */
export interface Surface {
  /** Its number, which it keeps for as long as it is found. */
  id: number;
  /** Upright (a wall, a door, the front of a cupboard) or level (a floor, a table top). */
  upright: boolean;
  /** The floor: the lowest level surface found below the camera. */
  floor: boolean;
  /** Its middle. */
  centre: Triple;
  /** The way it faces: towards the side it was seen from. A unit vector. */
  normal: Triple;
  /** Its outline: the corners in order, flat `[x1, y1, z1, x2, ...]`. It runs round the mapped points, so it reaches as far as what has been looked at. */
  outline: number[];
  /** The area inside the outline. */
  area: number;
  /** How many mapped points lie on it. */
  points: number;
  /** How far those points lie from its plane at most to count as on it. */
  thickness: number;
  /** The frame (counted from the tracker's first) in which it last changed; redraw it when this is another number. */
  changed: number;
  /** Numbers of surfaces that turned out to be part of this one and are gone. */
  took_over: number[];
}

/**
 * What a line of sight lands on (`Tracker6DoF.hitTest`), in world
 * coordinates and the engine's axes.
 */
export interface Landing {
  /**
   * "surface": the line meets a surface within its outline. "points": it
   * comes down among mapped points that lie level together but are too few
   * to be a surface yet, or meets some that stand where a wall would be
   * carried on. "beyond": it meets the plane of a surface outside
   * its outline (a floor is taken to go on, a wall a little way).
   */
  kind: 'surface' | 'points' | 'beyond';
  /** The surface's number (null for "points"). */
  surface: number | null;
  /** Where the line lands. */
  position: Triple;
  /** The way the surface faces there. */
  normal: Triple;
  /** How far along the line that is. */
  distance: number;
  /** Whether what it landed on is upright (a wall) rather than level. */
  upright: boolean;
  /** How many mapped points say so. */
  points: number;
}

/**
 * Where one of the engine's anchors is now (`Tracker6DoF.getAnchor`), in
 * world coordinates and the engine's axes.
 */
export interface EngineAnchor {
  /** Where it is. */
  position: Triple;
  /**
   * How the world has been turned under it since it was placed, as a
   * quaternion `[x, y, z, w]`: none, as a rule (`[0, 0, 0, 1]`). Turn what
   * stands on the anchor by the same.
   */
  rotation: [number, number, number, number];
  /**
   * How many times larger the world has been made under it since it was
   * placed: 1, as a rule. The engine putting its world in metres changes it
   * (and so does `sceneDistance` set while tracking). Make what stands on
   * the anchor as many times larger, and it keeps its size against the
   * scene.
   */
  scale: number;
  /**
   * False while the tracker stands on a part of its map that it has not
   * tied to the part the anchor lies on (after a swing of the arm that
   * smeared the picture, say). The position is then the tracker's best
   * guess, and is put right when the anchor's surroundings are seen again.
   */
  located: boolean;
}

/**
 * What the tracker made of the last frame.
 */
export interface FrameReport {
  /**
   * How the frame was explained relative to the keyframe: "first", "turned"
   * (the camera only turned), "travelled", "held" (the estimate had the
   * camera leap further than a hand can move it in one frame: the position
   * was kept), "unmatched" (orientation carried forward, position kept) or
   * "restarted" (new points were detected).
   */
  mode: 'first' | 'turned' | 'travelled' | 'held' | 'unmatched' | 'restarted';
  /** This frame became the new keyframe. */
  new_keyframe: boolean;
  /** Points matched with the keyframe. */
  matches: number;
  /** How many of them a turn alone explains. */
  turn_inliers: number;
  /** How many of them a turn with travel explains. */
  travel_inliers: number;
  /** Median parallax of the matches, in degrees (0 when only turned). */
  parallax_deg: number;
  /** How much of the measured travel was taken up: 0 to 1. */
  travel_share: number;
  /** How far the picture's own turn is from the gyroscope's, in degrees. */
  gyro_gap_deg: number;
  /** Whether the gyroscope's turn was used for this frame. */
  gyro_used: boolean;
  /**
   * "matches" if the gyroscope was weighed against this frame's matches
   * with the keyframe, "" if not (the phone had hardly turned since the
   * keyframe, or the frame came without a time).
   */
  gyro_evidence: 'matches' | '';
  /** How many mapped points the pose rests on (0: keyframe alone). */
  map_points: number;
  /** How many lost map points were found again in this frame. */
  map_refound: number;
  /** How many points the map holds. */
  map_size: number;
  /**
   * How many followed points had slipped off their map points (in a picture
   * smeared by a jolt) and were put back on them in this frame.
   */
  map_reseated: number;
  /** How many were parted from their map points instead. */
  map_parted: number;
  /**
   * The tracker recognised its map in this picture and took its place from
   * it, after the picture was lost or the pose came adrift. What was
   * anchored on that part of the map is located again.
   */
  relocalized: boolean;
  /**
   * The picture did not say where the camera is in this frame (it was lost,
   * or could be read in more than one way), and the accelerometer did.
   */
  reckoned: boolean;
  /**
   * How far off `metresPerUnit` may be, as a share (one standard deviation:
   * 0.05 is 5%). 0 while nothing is known.
   */
  metres_doubt: number;
  /**
   * What is in view had slipped in size against what was mapped before, and
   * was made larger by this, along the walk from where it slipped. The
   * camera's place changes with it, the world's units stay, and what is
   * anchored keeps its size and glides to its place: a page that anchors
   * what it places has nothing to do. 0 in every other frame.
   */
  metres_slipped: number;
  /**
   * With this frame the world was put in metres: every position was
   * multiplied by this (about the world's origin). Also when the part of
   * the map the tracker stands on was measured again (`metres_again`). 0 in
   * every other frame.
   */
  metres_applied: number;
  /**
   * What `metres_applied` multiplied was the part of the map the tracker
   * stands on, with the camera's poses and what was anchored on it, and not
   * the whole world: measured again, it had come away from metres. Where
   * the tracker walked onto that part from another without a break, it was
   * made larger about the place it joins that one, not about the origin.
   */
  metres_again: boolean;
  /**
   * The tracker came back to a part of its map it had left and took out the
   * drift of the walk since, spreading the correction along the way it
   * walked: over this many keyframes, so that what was mapped and anchored
   * early in the walk moved by little and what was mapped lately by the
   * whole correction. 0 in every other frame, and where the correction
   * moved what was mapped since in one piece.
   */
  spread_over: number;
  /**
   * The tracker's corrections of itself in this frame would have moved
   * something anchored by this many pixels in the picture (640 along its
   * longer side); it glides there instead (`Tracker6DoF.anchorEasing`). 0 in
   * every other frame.
   */
  eased_px: number;
}

/**
 * Tracker statistics.
 */
export interface TrackerStats {
  /** Number of tracked feature points */
  trackedPoints: number;
  /** Number of points in the map */
  mapPointCount: number;
  /** How many mapped points the last pose rests on */
  mapPointsInUse: number;
  /** How the last frame was explained */
  mode: FrameReport['mode'];
  /** Distance to the typical scene point, in `units` */
  sceneDistance: number;
  /** What the world's units are */
  units: Units;
  /** Whether the gyroscope is in use */
  gyroStatus: GyroStatus;
}

/**
 * The engine's `Tracker6DoFHandle`, as far as this wrapper uses it.
 */
export interface WasmTracker6DoF {
  process_frame(
    rgba: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number
  ): Pose6DoF | null | undefined;
  process_frame_at(
    rgba: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number,
    timeMs: number
  ): Pose6DoF | null | undefined;
  push_rotation_rate(
    timeMs: number,
    alpha: number,
    beta: number,
    gamma: number,
    screenAngle: number
  ): void;
  push_acceleration(
    timeMs: number,
    x: number,
    y: number,
    z: number,
    gx: number,
    gy: number,
    gz: number,
    screenAngle: number
  ): void;
  units(): string;
  metres_waiting_for(): string;
  metres_progress(): number;
  metres_per_unit(): number;
  metres_measured_again(): number;
  frame_report(): FrameReport;
  gyro_status(): string;
  gyro_waiting_for(): string;
  gyro_agreement(): number;
  gyro_delay_ms(): number;
  gyro_axis_order(): string;
  set_gyro_reading(axisOrder: string, delayMs: number): boolean;
  reset(): void;
  tracked_points(): number;
  get_pose(): Pose6DoF | null | undefined;
  get_field_of_view(): number;
  set_field_of_view(degrees: number): boolean;
  set_finding_the_lens(within: number): void;
  lens_doubt(): number;
  frames_turned(): number;
  set_intrinsics(fx: number, fy: number, cx: number, cy: number): boolean;
  get_smoothing(): number;
  set_smoothing(strength: number): void;
  get_scale(): number;
  set_scale(scale: number): void;
  get_last_parallax(): number;
  map_point_count(): number;
  get_map_points(): Float64Array | number[];
  get_settled_map_points(): Float64Array | number[];
  clear_map_points(): void;
  push_orientation(
    timeMs: number,
    alpha: number,
    beta: number,
    gamma: number,
    screenAngle: number
  ): void;
  get_up(): Float64Array | number[];
  set_up(x: number, y: number, z: number): boolean;
  up_source(): string;
  surfaces(): Surface[];
  surface_count(): number;
  hit_test(x: number, y: number): Landing | null | undefined;
  hit_test_ray(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number
  ): Landing | null | undefined;
  place_anchor(x: number, y: number, z: number): number | null | undefined;
  anchor_pose(id: number): EngineAnchor | null | undefined;
  remove_anchor(id: number): boolean;
  anchor_count(): number;
  get_anchor_easing(): number;
  set_anchor_easing(seconds: number): void;
  free?(): void;
}

/**
 * Tracker6DoF options.
 */
export interface Tracker6DoFOptions {
  /** Frame width */
  width: number;
  /** Frame height */
  height: number;
  /**
   * Field of view along the longer side of the frame, in degrees. 70 unless
   * set, which is what a phone's main camera measures. It has to be about
   * right: assuming a lens ten degrees too narrow makes the pose several
   * times shakier.
   */
  fieldOfView?: number;
  /**
   * Let the tracker find the lens itself, by the picture and the gyroscope,
   * starting from `fieldOfView`. It does so in the first seconds, while it
   * tracks: draw through `Tracker6DoF.fieldOfView` as it is after each
   * frame. A number says how far the lens may be from that, as a share of its
   * focal length: what `lensDoubt` said when it was found. Off unless set.
   */
  findTheLens?: boolean | number;
  /** Assumed distance to the typical scene point (default 1.5). */
  sceneDistance?: number;
  /**
   * Smoothing of the pose that is returned, 0 to 1. Off (0) unless set: a
   * smoothed pose trails behind a hand that is never quite still, and
   * virtual objects then slide against the picture.
   */
  smoothing?: number;
  /**
   * How this device's gyroscope was read in an earlier session
   * (`Tracker6DoF.gyroReading`, kept by the page, in `localStorage` for
   * example). The gyroscope is then in use from the first frame. It stays
   * on trial: a reading that the picture contradicts is dropped, and the
   * engine works it out afresh.
   */
  gyroReading?: GyroReading;
}

/** How far a lens that is only guessed may be from the guess, as a share of its focal length. */
const LENS_GUESSED = 0.05;

/** A frame as the tracker takes it: RGBA pixels, as `ImageData` has them. */
export interface TrackerFrame {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/**
 * 6DoF Tracker wrapper for QUAR WASM engine.
 *
 * @example
 * ```typescript
 * const tracker = createTracker6DoF(engine, { width: 640, height: 480 });
 *
 * // The gyroscope, exactly as the browser reports it.
 * window.addEventListener('devicemotion', (event) => {
 *   const r = event.rotationRate;
 *   if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) {
 *     tracker.pushRotationRate(event.timeStamp, r.alpha, r.beta, r.gamma, screen.orientation.angle);
 *   }
 * });
 *
 * // Per camera frame, with the time it was captured (same clock).
 * const pose = tracker.processFrame(imageData, captureTime);
 * if (pose) tracker.applyToCamera(camera, pose); // flips Y and Z for Three.js
 * ```
 */
export class Tracker6DoF {
  private handle: WasmTracker6DoF | null;
  private _lastPose: Pose6DoF | null = null;
  private _confidence: TrackingConfidence = 'lost';
  private _disposed = false;

  constructor(wasmHandle: WasmTracker6DoF, options?: Partial<Tracker6DoFOptions>) {
    this.handle = wasmHandle;

    // The field of view first: setting it restarts tracking.
    if (options?.fieldOfView !== undefined) {
      this.setFieldOfView(options.fieldOfView);
    }
    if (options?.findTheLens) {
      this.handle.set_finding_the_lens(options.findTheLens === true ? LENS_GUESSED : options.findTheLens);
    }
    if (options?.sceneDistance !== undefined) {
      this.handle.set_scale(options.sceneDistance);
    }
    if (options?.smoothing !== undefined) {
      this.handle.set_smoothing(options.smoothing);
    }
    if (options?.gyroReading !== undefined) {
      this.setGyroReading(options.gyroReading);
    }
  }

  /**
   * Destroy the tracker and free WASM resources.
   */
  destroy(): void {
    if (this._disposed) return;
    this._disposed = true;
    if (this.handle?.free) {
      this.handle.free();
    }
    this.handle = null;
    this._lastPose = null;
  }

  /**
   * Check if the tracker has been disposed.
   */
  get isDisposed(): boolean {
    return this._disposed;
  }

  private ensureNotDisposed(): WasmTracker6DoF {
    if (this._disposed || !this.handle) {
      throw new Error('Tracker6DoF has been destroyed');
    }
    return this.handle;
  }

  /**
   * Process a camera frame and return the camera's pose.
   *
   * @param frame - RGBA pixels at the camera's own aspect ratio (do not
   *   stretch or crop them to another shape)
   * @param timeMs - When the frame was captured, on the clock the motion
   *   events are stamped with (`requestVideoFrameCallback`'s `captureTime`,
   *   or `performance.now()` when the frame is taken). Without it the
   *   gyroscope cannot be lined up with the picture and is not used.
   * @returns The pose, or null if there is none yet
   */
  processFrame(frame: TrackerFrame, timeMs?: number): Pose6DoF | null {
    const handle = this.ensureNotDisposed();
    const pose =
      timeMs === undefined
        ? handle.process_frame(frame.data, frame.width, frame.height)
        : handle.process_frame_at(frame.data, frame.width, frame.height, timeMs);
    this._lastPose = pose ?? null;
    this.updateConfidence();
    return this._lastPose;
  }

  /**
   * Hand over a gyroscope reading exactly as the browser reports it: the
   * event's `timeStamp`, `rotationRate.alpha`, `.beta` and `.gamma` in
   * degrees per second, and the screen's angle. Do not convert or reorder
   * them: browsers disagree about which axis each rate belongs to, and the
   * engine finds out for itself by comparing with the camera.
   */
  pushRotationRate(
    timeMs: number,
    alpha: number,
    beta: number,
    gamma: number,
    screenAngle = 0
  ): void {
    this.ensureNotDisposed().push_rotation_rate(timeMs, alpha, beta, gamma, screenAngle);
  }

  /**
   * Hand over an accelerometer reading exactly as the browser reports it:
   * the event's `timeStamp`, `acceleration.x`, `.y` and `.z`, then
   * `accelerationIncludingGravity.x`, `.y` and `.z` (metres per second
   * squared; NaN for any the browser gives as null), and the screen's
   * angle. Do not convert them: browsers disagree about their sign, and the
   * engine finds out for itself. Frames must come with their capture time.
   */
  pushAcceleration(
    timeMs: number,
    x: number,
    y: number,
    z: number,
    gx: number,
    gy: number,
    gz: number,
    screenAngle = 0
  ): void {
    this.ensureNotDisposed().push_acceleration(timeMs, x, y, z, gx, gy, gz, screenAngle);
  }

  /**
   * What the world's units are. "assumed" until the engine has measured
   * distances with the accelerometer (`pushAcceleration`), "metres" after:
   * the world was then made larger or smaller about its origin, poses, map
   * and anchors together (`getAnchor` says by how much under each anchor).
   * From then on the accelerometer holds it at that size.
   * Setting `sceneDistance` after that takes the world out of metres again
   * until tracking starts afresh.
   */
  get units(): Units {
    return this.ensureNotDisposed().units() === 'metres' ? 'metres' : 'assumed';
  }

  /**
   * While the world is not in metres: what the measure is waiting for, or
   * null while it is measuring (and once the world is in metres).
   *
   * - `readings`: no accelerometer readings, or they reach the engine more
   *   than a tenth of a second apart.
   * - `times`: frames are given without their capture time.
   * - `motion`: the phone has to be moved, side to side say, with something
   *   near enough in view for the picture to show the motion.
   * - `tracking`: the pose is held back or lost.
   */
  get metresWaitingFor(): MetresWaitingFor | null {
    const waiting = this.ensureNotDisposed().metres_waiting_for();
    return waiting === 'readings' || waiting === 'times' || waiting === 'motion' || waiting === 'tracking'
      ? waiting
      : null;
  }

  /** How far the measure of metres has come: 0 to 1 (1 once the world is in metres). */
  get metresProgress(): number {
    return this.ensureNotDisposed().metres_progress();
  }

  /**
   * Metres per unit of the world by the accelerometer so far, or null until
   * it is known to within a half (`frameReport().metres_doubt` says how
   * well). Before the world is put in metres it is the factor it would be
   * made larger by; after, it stays near 1 for as long as the map keeps its
   * scale, and where that clearly has not, it is put right
   * (`metresMeasuredAgain`, `frameReport().metres_slipped`).
   */
  get metresPerUnit(): number | null {
    const perUnit = this.ensureNotDisposed().metres_per_unit();
    return Number.isFinite(perUnit) ? perUnit : null;
  }

  /**
   * How many times, since the world was put in metres, the part of the map
   * the camera stood on was measured again and made larger or smaller
   * (`frameReport().metres_again` says in which frames).
   */
  get metresMeasuredAgain(): number {
    return this.ensureNotDisposed().metres_measured_again();
  }

  /**
   * Whether the gyroscope is in use.
   */
  get gyroStatus(): GyroStatus {
    const status = this.ensureNotDisposed().gyro_status();
    return status === 'checking' || status === 'used' || status === 'rejected' ? status : 'none';
  }

  /**
   * While the gyroscope is being checked: what the check has mostly been
   * waiting for in the last ten frames or so, or null when frames are being
   * weighed (and when the gyroscope is in use or absent).
   *
   * - `turning`: the phone has to turn by a degree or more; that is what
   *   tells one way of reading the gyroscope from another.
   * - `readings`: the readings reach the engine more than a tenth of a
   *   second apart, so the turn between two frames cannot be followed. A
   *   page too busy with each frame to be handed them shows this.
   * - `matches`: too few points in view.
   * - `times`: frames are given without their capture time.
   */
  get gyroWaitingFor(): GyroWaitingFor | null {
    const waiting = this.ensureNotDisposed().gyro_waiting_for();
    return waiting === 'turning' || waiting === 'readings' || waiting === 'matches' || waiting === 'times'
      ? waiting
      : null;
  }

  /**
   * Share of the picture's matches that the gyroscope has explained of late
   * under the best way found of reading it (1 is all of them).
   */
  get gyroAgreement(): number {
    return this.ensureNotDisposed().gyro_agreement();
  }

  /**
   * Once the gyroscope is in use: how many milliseconds after the motion it
   * shows a camera frame is stamped. Null before that.
   */
  get gyroDelayMs(): number | null {
    const delay = this.ensureNotDisposed().gyro_delay_ms();
    return Number.isNaN(delay) ? null : delay;
  }

  /**
   * Once the gyroscope is in use: the order in which this browser names its
   * axes, "standard" (alpha about Z, beta about X, gamma about Y) or
   * "webkit" (X, Y, Z). Null before that.
   */
  get gyroAxisOrder(): 'standard' | 'webkit' | null {
    const order = this.ensureNotDisposed().gyro_axis_order();
    return order === 'standard' || order === 'webkit' ? order : null;
  }

  /**
   * Once the gyroscope is in use: how it is read. Worth keeping for the next
   * session on the same device (see the `gyroReading` option). Null before
   * that.
   */
  get gyroReading(): GyroReading | null {
    const axisOrder = this.gyroAxisOrder;
    const delayMs = this.gyroDelayMs;
    return axisOrder !== null && delayMs !== null ? { axisOrder, delayMs } : null;
  }

  /**
   * Tell the tracker how this device's gyroscope was read in an earlier
   * session, before the first reading is handed over. See the `gyroReading`
   * option.
   * @returns false if the reading makes no sense (nothing changes)
   */
  setGyroReading(reading: GyroReading): boolean {
    return this.ensureNotDisposed().set_gyro_reading(reading.axisOrder, reading.delayMs);
  }

  /**
   * What the tracker made of the last frame: which explanation of the
   * picture it settled on, and on what evidence.
   */
  frameReport(): FrameReport {
    return this.ensureNotDisposed().frame_report();
  }

  /**
   * Get the current pose.
   */
  getPose(): Pose6DoF | null {
    return this.ensureNotDisposed().get_pose() ?? null;
  }

  /**
   * Get the last processed pose.
   */
  get lastPose(): Pose6DoF | null {
    return this._lastPose;
  }

  /**
   * Get current tracking confidence.
   */
  get confidence(): TrackingConfidence {
    return this._confidence;
  }

  /**
   * Start tracking afresh from the next frame. The settings are kept.
   */
  reset(): void {
    this.ensureNotDisposed().reset();
    this._lastPose = null;
    this._confidence = 'lost';
  }

  // ==================== Settings ====================

  /**
   * Distance to the typical scene point, in the world's units: assumed
   * (1.5 unless set) until the engine has measured it (`units`).
   */
  get sceneDistance(): number {
    return this.ensureNotDisposed().get_scale();
  }

  /**
   * Changing it while tracking rescales the world about its origin: the
   * camera's position, the map and the anchors move together, so anything
   * placed by position and not on an anchor has to be rescaled the same
   * way. Once the world is in metres, setting it takes the world out of
   * them until tracking starts afresh; before, the engine's own measure
   * replaces it when it comes.
   */
  set sceneDistance(distance: number) {
    this.ensureNotDisposed().set_scale(distance);
  }

  /**
   * Smoothing of the returned pose, 0 (off) to 1.
   */
  get smoothing(): number {
    return this.ensureNotDisposed().get_smoothing();
  }

  set smoothing(strength: number) {
    this.ensureNotDisposed().set_smoothing(strength);
  }

  /**
   * Field of view the tracker assumes along the longer side of the frame,
   * in degrees.
   */
  get fieldOfView(): number {
    return this.ensureNotDisposed().get_field_of_view();
  }

  /**
   * How far `fieldOfView` may be wrong once the tracker has found it
   * (`findTheLens`), as a share of the focal length, or null: keep the two for
   * the next tracker on this device.
   */
  get lensDoubt(): number | null {
    const doubt = this.ensureNotDisposed().lens_doubt();
    return Number.isFinite(doubt) ? doubt : null;
  }

  /**
   * By how many degrees clockwise the frames come turned against the first
   * one: 0, or 90, 180 or 270 once the phone has been turned on its side.
   * Frames of the other shape (as wide as the others were high) are taken for
   * that: the world stays, and the pose is the camera's for the frame as it is.
   */
  get framesTurned(): number {
    return this.ensureNotDisposed().frames_turned();
  }

  /**
   * Set the field of view (20 to 150 degrees). Tracking starts afresh.
   * @returns false if the value is out of range (nothing changes)
   */
  setFieldOfView(degrees: number): boolean {
    const accepted = this.ensureNotDisposed().set_field_of_view(degrees);
    if (accepted) {
      this._lastPose = null;
      this._confidence = 'lost';
    }
    return accepted;
  }

  /**
   * Set the camera's intrinsics in pixels, where they are known. Tracking
   * starts afresh.
   * @returns false if they are not usable (nothing changes)
   */
  setIntrinsics(fx: number, fy: number, cx: number, cy: number): boolean {
    const accepted = this.ensureNotDisposed().set_intrinsics(fx, fy, cx, cy);
    if (accepted) {
      this._lastPose = null;
      this._confidence = 'lost';
    }
    return accepted;
  }

  // ==================== The map ====================

  /**
   * How many points the map holds: points seen from two places far enough
   * apart to be placed in the world.
   */
  getMapPointCount(): number {
    return this.ensureNotDisposed().map_point_count();
  }

  /**
   * The map's points, each once, in world coordinates and the engine's axes
   * (the frame the pose is given in), including points not in view.
   * @returns Flat array [x1, y1, z1, x2, y2, z2, ...]
   */
  getMapPoints(): Float64Array {
    return Float64Array.from(this.ensureNotDisposed().get_map_points());
  }

  /**
   * The map's points in Three.js axes (Y and Z change sign), ready for a
   * `BufferGeometry`.
   * @returns Flat array [x1, y1, z1, x2, y2, z2, ...]
   */
  getMapPointsForThreeJS(): Float64Array {
    const points = this.getMapPoints();
    for (let i = 0; i + 2 < points.length; i += 3) {
      points[i + 1] = -points[i + 1];
      points[i + 2] = -points[i + 2];
    }
    return points;
  }

  /**
   * The mapped points whose place is known well: those seen from two places
   * far enough apart that their distance is not a rough guess. (A point is
   * first placed early, to have something to steer by, and placed again as
   * the camera travels on.) These are the ones to measure surfaces by.
   * @returns Flat array [x1, y1, z1, x2, y2, z2, ...] in the engine's axes
   */
  getSettledMapPoints(): Float64Array {
    return Float64Array.from(this.ensureNotDisposed().get_settled_map_points());
  }

  /**
   * The same in Three.js axes (Y and Z change sign): what to hand a plane
   * detector that takes Y as up.
   */
  getSettledMapPointsForThreeJS(): Float64Array {
    const points = this.getSettledMapPoints();
    for (let i = 0; i + 2 < points.length; i += 3) {
      points[i + 1] = -points[i + 1];
      points[i + 2] = -points[i + 2];
    }
    return points;
  }

  /**
   * Empty the map. The pose is then worked out from the keyframe alone
   * until a new map has formed.
   */
  clearMapPoints(): void {
    this.ensureNotDisposed().clear_map_points();
  }

  // ==================== Which way is up ====================

  /**
   * Hand over a reading of the orientation sensor exactly as the browser
   * reports it (`deviceorientation`): the event's `timeStamp`, its `alpha`,
   * `beta` and `gamma` in degrees (null where the browser gives none), and
   * the screen's angle. Do not convert them. The engine learns from them
   * which way is up in its world, which is what tells a floor from a wall, and
   * how far the phone turned while the page stood still, where the
   * gyroscope's readings of that time are lost.
   */
  pushOrientation(
    timeMs: number,
    alpha: number | null,
    beta: number | null,
    gamma: number | null,
    screenAngle = 0
  ): void {
    const degrees = (value: number | null): number => (value === null ? Number.NaN : value);
    this.ensureNotDisposed().push_orientation(
      timeMs,
      degrees(alpha),
      degrees(beta),
      degrees(gamma),
      screenAngle
    );
  }

  /**
   * Which way is up in the tracker's world, a unit vector in the engine's
   * axes (Y points down, so a phone held upright at the start has up at
   * about `[0, -1, 0]`). See `upSource` for where it comes from.
   */
  get up(): Triple {
    const up = this.ensureNotDisposed().get_up();
    return [up[0], up[1], up[2]];
  }

  /**
   * The same in Three.js axes (Y and Z change sign): what to level a scene
   * by.
   */
  getUpForThreeJS(): Triple {
    const up = this.up;
    return [up[0], -up[1], -up[2]];
  }

  /**
   * On whose word `up` is given.
   */
  get upSource(): UpSource {
    const source = this.ensureNotDisposed().up_source();
    return source === 'sensor' || source === 'told' ? source : 'assumed';
  }

  /**
   * Say which way is up in the tracker's world (the engine's axes), for a
   * page that knows and has no orientation sensor to pass on. It holds
   * until `reset()`.
   * @returns false if that is no direction (nothing changes)
   */
  setUp(x: number, y: number, z: number): boolean {
    return this.ensureNotDisposed().set_up(x, y, z);
  }

  // ==================== Surfaces ====================

  /**
   * The flat parts of the scene found so far: floors and table tops,
   * walls. In world coordinates and the engine's axes. The engine looks a
   * few times a second while it is tracking; this returns what it has.
   */
  getSurfaces(): Surface[] {
    return this.ensureNotDisposed().surfaces();
  }

  /**
   * The same in Three.js axes (Y and Z change sign in every position and
   * direction).
   */
  getSurfacesForThreeJS(): Surface[] {
    return this.getSurfaces().map((surface) => ({
      ...surface,
      centre: flipped(surface.centre),
      normal: flipped(surface.normal),
      outline: surface.outline.map((value, index) => (index % 3 === 0 ? value : -value)),
    }));
  }

  /**
   * How many surfaces `getSurfaces()` would give.
   */
  getSurfaceCount(): number {
    return this.ensureNotDisposed().surface_count();
  }

  /**
   * What the line of sight through a point of the picture lands on, from
   * the pose last returned. `x` and `y` are in pixels of the frames given
   * to `processFrame` (half the width and half the height is the middle of
   * the picture). Null where the map shows nothing there.
   */
  hitTest(x: number, y: number): Landing | null {
    return this.ensureNotDisposed().hit_test(x, y) ?? null;
  }

  /**
   * The same for any line of sight: where it starts and which way it runs,
   * in world coordinates and the engine's axes.
   */
  hitTestRay(origin: Triple, direction: Triple): Landing | null {
    return (
      this.ensureNotDisposed().hit_test_ray(
        origin[0],
        origin[1],
        origin[2],
        direction[0],
        direction[1],
        direction[2]
      ) ?? null
    );
  }

  /**
   * `hitTest` with the answer in Three.js axes.
   */
  hitTestForThreeJS(x: number, y: number): Landing | null {
    const landing = this.hitTest(x, y);
    return landing
      ? { ...landing, position: flipped(landing.position), normal: flipped(landing.normal) }
      : null;
  }

  // ==================== Anchors ====================

  /**
   * Ask the engine to keep a place of the world where it is: `position` in
   * world coordinates and the engine's axes, as `hitTest` gives a landing's
   * `position`. Returns the anchor's number, or null for a position that is
   * not one.
   *
   * Put what you place on an anchor and read the anchor again every frame
   * (`getAnchor`). The tracker revises its own past: when it finds its way
   * back to a part of its map that it had drifted away from, what it mapped
   * in between moves by the drift that is taken out, and an anchor placed
   * in between moves with it. Anchors last until they are removed or
   * tracking starts afresh (`reset`, a new field of view); a number is not
   * given out twice.
   */
  placeAnchor(position: Triple): number | null {
    return (
      this.ensureNotDisposed().place_anchor(position[0], position[1], position[2]) ?? null
    );
  }

  /**
   * `placeAnchor` for a position in Three.js axes (an object's `position`).
   */
  placeAnchorForThreeJS(position: Triple): number | null {
    return this.placeAnchor(flipped(position));
  }

  /**
   * Where an anchor is now, or null for a number that is not in use.
   *
   * When the tracker corrects itself, an anchor in view glides to where it
   * belongs (`anchorEasing`) rather than step there in one frame, and this
   * is where it is on the way.
   */
  getAnchor(id: number): EngineAnchor | null {
    return this.ensureNotDisposed().anchor_pose(id) ?? null;
  }

  /**
   * The same in Three.js axes: set an object's `position` from `position`,
   * and its `quaternion` to `rotation` times the quaternion it had when it
   * was placed.
   */
  getAnchorForThreeJS(id: number): EngineAnchor | null {
    const anchor = this.getAnchor(id);
    if (!anchor) return null;
    const [x, y, z, w] = anchor.rotation;
    return { ...anchor, position: flipped(anchor.position), rotation: [x, -y, -z, w] };
  }

  /**
   * Let an anchor go. Returns whether there was one of that number.
   */
  removeAnchor(id: number): boolean {
    return this.ensureNotDisposed().remove_anchor(id);
  }

  /**
   * How long an anchor takes to glide to its place after the tracker has
   * corrected itself, in seconds: 0.5 unless set; 0 has it step there in one
   * frame.
   */
  get anchorEasing(): number {
    return this.ensureNotDisposed().get_anchor_easing();
  }

  set anchorEasing(seconds: number) {
    this.ensureNotDisposed().set_anchor_easing(seconds);
  }

  /**
   * How many anchors the engine is keeping.
   */
  getAnchorCount(): number {
    return this.ensureNotDisposed().anchor_count();
  }

  // ==================== Statistics ====================

  /**
   * Get number of tracked feature points.
   */
  getTrackedPointCount(): number {
    return this.ensureNotDisposed().tracked_points();
  }

  /**
   * Median parallax in degrees between the keyframe and the current view
   * (near zero while the camera only turns).
   */
  getLastParallax(): number {
    return this.ensureNotDisposed().get_last_parallax();
  }

  /**
   * Get comprehensive tracker statistics.
   */
  getStats(): TrackerStats {
    const h = this.ensureNotDisposed();
    const report = h.frame_report();
    return {
      trackedPoints: h.tracked_points(),
      mapPointCount: h.map_point_count(),
      mapPointsInUse: report.map_points,
      mode: report.mode,
      sceneDistance: h.get_scale(),
      units: this.units,
      gyroStatus: this.gyroStatus,
    };
  }

  // ==================== Three.js Helpers ====================

  /**
   * Apply pose to a Three.js camera.
   * Handles coordinate system conversion (CV to Three.js).
   */
  applyToCamera(camera: Camera, pose?: Pose6DoF | null): boolean {
    const p = pose ?? this._lastPose;
    if (!p) return false;

    // Convert from CV coordinates (Y down, Z forward) to Three.js (Y up, Z backward)
    camera.position.set(p.translation[0], -p.translation[1], -p.translation[2]);
    camera.quaternion.set(p.rotation[0], -p.rotation[1], -p.rotation[2], p.rotation[3]);

    return true;
  }

  /**
   * Get pose as Three.js-compatible vectors.
   */
  getPoseForThreeJS(pose?: Pose6DoF | null): {
    position: { x: number; y: number; z: number };
    quaternion: { x: number; y: number; z: number; w: number };
  } | null {
    const p = pose ?? this._lastPose;
    if (!p) return null;

    return {
      position: {
        x: p.translation[0],
        y: -p.translation[1],
        z: -p.translation[2],
      },
      quaternion: {
        x: p.rotation[0],
        y: -p.rotation[1],
        z: -p.rotation[2],
        w: p.rotation[3],
      },
    };
  }

  // Private methods

  private updateConfidence(): void {
    const points = this.ensureNotDisposed().tracked_points();
    if (points === 0) {
      this._confidence = 'lost';
    } else if (points < 20) {
      this._confidence = 'low';
    } else if (points < 50) {
      this._confidence = 'medium';
    } else {
      this._confidence = 'high';
    }
  }
}

/** A point or direction of the engine's axes in Three.js axes, and back. */
function flipped(v: Triple): Triple {
  return [v[0], -v[1], -v[2]];
}

/**
 * Create a Tracker6DoF from the engine's module (what `import('.../quar_engine.js')`
 * gives after its default export has been awaited).
 */
export function createTracker6DoF(
  wasmModule: { Tracker6DoFHandle: new (width: number, height: number) => WasmTracker6DoF },
  options: Tracker6DoFOptions
): Tracker6DoF {
  const handle = new wasmModule.Tracker6DoFHandle(options.width, options.height);
  return new Tracker6DoF(handle, options);
}
