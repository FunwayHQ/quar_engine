import * as ThreeModule from 'three';
import { Camera, WebGLRenderer, Scene, PerspectiveCamera, Object3D as Object3D$1 } from 'three';

/**
 * QUAR SDK Type Definitions
 */
/**
 * 3D pose: the camera's position and orientation in the world, in the
 * engine's axes (X right, Y down, Z forward; the world is the first
 * frame's camera). Positions are in units of the scene distance, not
 * metres: one camera cannot measure distance.
 */
interface Pose3D {
    /** X position */
    x: number;
    /** Y position */
    y: number;
    /** Z position */
    z: number;
    /** Quaternion X component */
    qx: number;
    /** Quaternion Y component */
    qy: number;
    /** Quaternion Z component */
    qz: number;
    /** Quaternion W component */
    qw: number;
}
/**
 * Pose data from WASM tracker.
 * Matches the Rust Pose3D struct serialization.
 */
interface TrackerPose {
    /** Rotation as quaternion [x, y, z, w] */
    rotation: [number, number, number, number];
    /** Translation [x, y, z] */
    translation: [number, number, number];
}
/**
 * Convert TrackerPose to Pose3D.
 */
declare function trackerPoseToPose3D(pose: TrackerPose): Pose3D;
/**
 * Browser compatibility check result.
 */
interface CompatibilityResult {
    /** Camera API available */
    camera: boolean;
    /** IMU sensors available */
    imu: boolean;
    /** SharedArrayBuffer available */
    sharedBuffer: boolean;
    /** WebAssembly available */
    wasm: boolean;
    /** Web Workers available */
    worker: boolean;
    /** What the engine cannot do without is there: the camera and WebAssembly */
    supported: boolean;
}

/**
 * The session's world, and the arithmetic that puts things into it.
 *
 * Both back ends describe one world: Y points up (against gravity), the
 * origin is where the phone was when the session started, and -Z is the way
 * it faced then, levelled. On the browser's own AR (WebXR) that is the
 * "local" reference space as the browser gives it. On the engine it has to
 * be made: the engine's world is the first camera frame in computer-vision
 * axes (X right, Y down, Z forward), aligned with the screen however the
 * phone was held, and the engine learns from the orientation sensor which
 * way is really up in it. `Levelling` turns the one into the other.
 *
 * Vectors are `[x, y, z]`, quaternions `[x, y, z, w]`, as the engine and
 * WebXR both hand them out. Nothing here needs Three.js.
 */
/** A point or a direction, `[x, y, z]`. */
type Vec3$2 = [number, number, number];
/** A rotation, as a unit quaternion `[x, y, z, w]`. */
type Quat = [number, number, number, number];
/**
 * From the engine's axes (X right, Y down, Z forward) to a scene's (X
 * right, Y up, Z towards the viewer): Y and Z change sign. The same rule
 * takes a scene's axes back to the engine's.
 */
declare function flipYZ(v: ArrayLike<number>): Vec3$2;
/** A turn in the engine's axes as the same turn in a scene's, and back. */
declare function flipYZQuat(q: ArrayLike<number>): Quat;
/**
 * How the engine's world is turned to make the session's.
 *
 * The engine's world, with Y and Z flipped (`flipYZ`), is a scene aligned
 * with the screen at the first frame. Turned by `turn`, it is levelled:
 * the engine's latest idea of up is +Y, and the way the camera faced at the
 * first frame, taken level, is -Z. Nothing is scaled and the origin stays
 * where the phone started.
 *
 * Up is the engine's to refine (it puts the orientation sensor's readings
 * of about ten seconds together), so the turn is worked out again whenever
 * up changes. Everything the session reports goes through the same turn in
 * the same frame, so what is held in place keeps its place against the
 * picture; only a thing left at fixed world coordinates turns about the
 * origin by the (small) change.
 */
declare class Levelling {
    /** Scene axes to the session's world. */
    turn: Quat;
    /** The session's world to scene axes. */
    back: Quat;
    /** Up, in scene axes, that the turn was made for. */
    private up;
    /**
     * The way taken as straight ahead at the start, in scene axes: where the
     * first frame's camera looked, or, if that was straight up or down, the
     * top of its picture. Chosen once, so that the heading cannot jump.
     */
    private ahead;
    /** Start again: a new tracker is a new world. */
    reset(): void;
    /**
     * Level by `upScene` (up in scene axes, as `flipYZ(tracker.get_up())`
     * gives it). Returns whether the turn changed.
     */
    levelBy(upScene: ArrayLike<number>): boolean;
    /** A point or direction of the engine's world, in the session's world. */
    fromEngine(v: ArrayLike<number>): Vec3$2;
    /** A turn of the engine's world (a pose's rotation), in the session's world. */
    fromEngineQuat(q: ArrayLike<number>): Quat;
    /** A point or direction of the session's world, in the engine's. */
    toEngine(v: Vec3$2): Vec3$2;
    /** A turn in the session's world as the same turn in scene axes. */
    toScene(q: Quat): Quat;
    /** A turn in scene axes, in the session's world. */
    fromScene(q: Quat): Quat;
}
/**
 * How something hangs on a wall: `{ across, plumb, out }`, unit vectors at
 * right angles to one another. `out` is the way the wall faces (`normal`),
 * `plumb` is `up` taken along the wall, and `across` runs level along it, to
 * the right for someone facing the wall. They are the X, Y and Z of whatever
 * is hung. For a surface that faces straight up or down there is no "up"
 * along it; the far side of the scene stands in. Null for a normal that is
 * none.
 */
declare function wallAxes(normal: ArrayLike<number>, up: ArrayLike<number>): {
    across: Vec3$2;
    plumb: Vec3$2;
    out: Vec3$2;
} | null;
/**
 * How far `point` lies outside an outline, measured in the outline's own
 * plane: `outline` is its corners in order round it (`[x, y, z, x, y, z,
 * ...]`, as an `ARSurface` gives them) and `normal` the way the surface
 * faces. 0 for a point inside it, Infinity for an outline of fewer than
 * three corners.
 */
declare function outsideOutline(outline: ArrayLike<number>, normal: ArrayLike<number>, point: ArrayLike<number>): number;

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

/**
 * 6DoF pose: the camera's orientation and position in the world, in the
 * engine's axes (X right, Y down, Z forward). The world is the first
 * frame's camera.
 */
interface Pose6DoF {
    /** Rotation as quaternion [x, y, z, w] */
    rotation: [number, number, number, number];
    /** Position [x, y, z], in units of the scene distance */
    translation: [number, number, number];
}
/**
 * Tracking confidence level, from the number of points being followed.
 */
type TrackingConfidence = 'lost' | 'low' | 'medium' | 'high';
/**
 * Whether the gyroscope is in use: "none" (no readings), "checking" (being
 * weighed against the picture; this takes a third of a second or so of the
 * phone turning by a degree or more), "used", or "rejected" (no way of
 * reading it explains the picture, and it is left out).
 */
type GyroStatus = 'none' | 'checking' | 'used' | 'rejected';
/** What the check of the gyroscope is waiting for (`Tracker6DoF.gyroWaitingFor`). */
type GyroWaitingFor = 'turning' | 'readings' | 'matches' | 'times';
/**
 * What the world's units are: "assumed" (the tracker's own: the typical
 * scene point is `sceneDistance` units away) or "metres" (measured with the
 * accelerometer).
 */
type Units = 'assumed' | 'metres';
/** What the measure of metres is waiting for (`Tracker6DoF.metresWaitingFor`). */
type MetresWaitingFor = 'readings' | 'times' | 'motion' | 'tracking';
/**
 * How a device's gyroscope is read: which axis each of the browser's three
 * rates belongs to ("standard": alpha about Z, beta about X, gamma about Y;
 * "webkit": X, Y, Z), and how many milliseconds after the motion it shows a
 * camera frame is stamped.
 */
interface GyroReading {
    axisOrder: 'standard' | 'webkit';
    delayMs: number;
}
/**
 * On whose word the tracker has which way is up: "assumed" (nothing has
 * said: the top of the first picture), "sensor" (the orientation sensor's
 * readings) or "told" (`setUp`).
 */
type UpSource = 'assumed' | 'sensor' | 'told';
/** A point or a direction, `[x, y, z]`. */
type Triple = [number, number, number];
/**
 * A flat part of the scene that the tracker has found in its map, in world
 * coordinates and the engine's axes (X right, Y down, Z forward).
 */
interface Surface {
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
interface Landing {
    /**
     * "surface": the line meets a surface within its outline. "points": it
     * comes down among mapped points that lie level together but are too few
     * to be a surface yet. "beyond": it meets the plane of a surface outside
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
interface EngineAnchor {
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
interface FrameReport {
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
     * Metres per unit by a stretch of two seconds of the accelerometer that
     * ended with this frame (negative where the browser gives its readings
     * the other way round), or 0 if none ended.
     */
    metres_stretch: number;
    /** How well that stretch's motion matched the tracker's: -1 to 1. */
    metres_agreement: number;
    /**
     * How much later than the frames the accelerometer's readings were found
     * to show the same motion in that stretch, in milliseconds (0 if none
     * ended).
     */
    metres_lag: number;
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
}
/**
 * Tracker statistics.
 */
interface TrackerStats {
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
interface WasmTracker6DoF {
    process_frame(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Pose6DoF | null | undefined;
    process_frame_at(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, timeMs: number): Pose6DoF | null | undefined;
    push_rotation_rate(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void;
    push_acceleration(timeMs: number, x: number, y: number, z: number, gx: number, gy: number, gz: number, screenAngle: number): void;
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
    push_orientation(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void;
    get_up(): Float64Array | number[];
    set_up(x: number, y: number, z: number): boolean;
    up_source(): string;
    surfaces(): Surface[];
    surface_count(): number;
    hit_test(x: number, y: number): Landing | null | undefined;
    hit_test_ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): Landing | null | undefined;
    place_anchor(x: number, y: number, z: number): number | null | undefined;
    anchor_pose(id: number): EngineAnchor | null | undefined;
    remove_anchor(id: number): boolean;
    anchor_count(): number;
    free?(): void;
}
/**
 * Tracker6DoF options.
 */
interface Tracker6DoFOptions {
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
/** A frame as the tracker takes it: RGBA pixels, as `ImageData` has them. */
interface TrackerFrame {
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
declare class Tracker6DoF {
    private handle;
    private _lastPose;
    private _confidence;
    private _disposed;
    constructor(wasmHandle: WasmTracker6DoF, options?: Partial<Tracker6DoFOptions>);
    /**
     * Destroy the tracker and free WASM resources.
     */
    destroy(): void;
    /**
     * Check if the tracker has been disposed.
     */
    get isDisposed(): boolean;
    private ensureNotDisposed;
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
    processFrame(frame: TrackerFrame, timeMs?: number): Pose6DoF | null;
    /**
     * Hand over a gyroscope reading exactly as the browser reports it: the
     * event's `timeStamp`, `rotationRate.alpha`, `.beta` and `.gamma` in
     * degrees per second, and the screen's angle. Do not convert or reorder
     * them: browsers disagree about which axis each rate belongs to, and the
     * engine finds out for itself by comparing with the camera.
     */
    pushRotationRate(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle?: number): void;
    /**
     * Hand over an accelerometer reading exactly as the browser reports it:
     * the event's `timeStamp`, `acceleration.x`, `.y` and `.z`, then
     * `accelerationIncludingGravity.x`, `.y` and `.z` (metres per second
     * squared; NaN for any the browser gives as null), and the screen's
     * angle. Do not convert them: browsers disagree about their sign, and the
     * engine finds out for itself. Frames must come with their capture time.
     */
    pushAcceleration(timeMs: number, x: number, y: number, z: number, gx: number, gy: number, gz: number, screenAngle?: number): void;
    /**
     * What the world's units are. "assumed" until the engine has measured
     * distances with the accelerometer (`pushAcceleration`), "metres" after:
     * the world was then made larger or smaller about its origin, poses, map
     * and anchors together (`getAnchor` says by how much under each anchor).
     * Setting `sceneDistance` after that takes the world out of metres again
     * until tracking starts afresh.
     */
    get units(): Units;
    /**
     * While the world is not in metres: what the measure is waiting for, or
     * null while it is measuring (and once the world is in metres).
     *
     * - `readings`: no accelerometer readings, or they reach the engine more
     *   than a tenth of a second apart.
     * - `times`: frames are given without their capture time.
     * - `motion`: the phone has to be moved, side to side say, with something
     *   near enough in view for the picture to show the motion.
     * - `tracking`: the pose was held back, lost or put right too often for
     *   two seconds of it to be compared.
     */
    get metresWaitingFor(): MetresWaitingFor | null;
    /** How far the measure of metres has come: 0 to 1 (1 once the world is in metres). */
    get metresProgress(): number;
    /**
     * Metres per unit of the world by the accelerometer so far, on the part
     * of the map the camera stands on, or null before any stretch of motion
     * there has agreed. Before the world is put in metres it is the factor it
     * would be made larger by; after, it stays near 1 for as long as that
     * part keeps its scale, and where it clearly does not, the part is
     * measured again (`metresMeasuredAgain`).
     */
    get metresPerUnit(): number | null;
    /**
     * How many times, since the world was put in metres, the part of the map
     * the camera stood on was measured again and made larger or smaller
     * (`frameReport().metres_again` says in which frames).
     */
    get metresMeasuredAgain(): number;
    /**
     * Whether the gyroscope is in use.
     */
    get gyroStatus(): GyroStatus;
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
    get gyroWaitingFor(): GyroWaitingFor | null;
    /**
     * Share of the picture's matches that the gyroscope has explained of late
     * under the best way found of reading it (1 is all of them).
     */
    get gyroAgreement(): number;
    /**
     * Once the gyroscope is in use: how many milliseconds after the motion it
     * shows a camera frame is stamped. Null before that.
     */
    get gyroDelayMs(): number | null;
    /**
     * Once the gyroscope is in use: the order in which this browser names its
     * axes, "standard" (alpha about Z, beta about X, gamma about Y) or
     * "webkit" (X, Y, Z). Null before that.
     */
    get gyroAxisOrder(): 'standard' | 'webkit' | null;
    /**
     * Once the gyroscope is in use: how it is read. Worth keeping for the next
     * session on the same device (see the `gyroReading` option). Null before
     * that.
     */
    get gyroReading(): GyroReading | null;
    /**
     * Tell the tracker how this device's gyroscope was read in an earlier
     * session, before the first reading is handed over. See the `gyroReading`
     * option.
     * @returns false if the reading makes no sense (nothing changes)
     */
    setGyroReading(reading: GyroReading): boolean;
    /**
     * What the tracker made of the last frame: which explanation of the
     * picture it settled on, and on what evidence.
     */
    frameReport(): FrameReport;
    /**
     * Get the current pose.
     */
    getPose(): Pose6DoF | null;
    /**
     * Get the last processed pose.
     */
    get lastPose(): Pose6DoF | null;
    /**
     * Get current tracking confidence.
     */
    get confidence(): TrackingConfidence;
    /**
     * Start tracking afresh from the next frame. The settings are kept.
     */
    reset(): void;
    /**
     * Distance to the typical scene point, in the world's units: assumed
     * (1.5 unless set) until the engine has measured it (`units`).
     */
    get sceneDistance(): number;
    /**
     * Changing it while tracking rescales the world about its origin: the
     * camera's position, the map and the anchors move together, so anything
     * placed by position and not on an anchor has to be rescaled the same
     * way. Once the world is in metres, setting it takes the world out of
     * them until tracking starts afresh; before, the engine's own measure
     * replaces it when it comes.
     */
    set sceneDistance(distance: number);
    /**
     * Smoothing of the returned pose, 0 (off) to 1.
     */
    get smoothing(): number;
    set smoothing(strength: number);
    /**
     * Field of view the tracker assumes along the longer side of the frame,
     * in degrees.
     */
    get fieldOfView(): number;
    /**
     * Set the field of view (20 to 150 degrees). Tracking starts afresh.
     * @returns false if the value is out of range (nothing changes)
     */
    setFieldOfView(degrees: number): boolean;
    /**
     * Set the camera's intrinsics in pixels, where they are known. Tracking
     * starts afresh.
     * @returns false if they are not usable (nothing changes)
     */
    setIntrinsics(fx: number, fy: number, cx: number, cy: number): boolean;
    /**
     * How many points the map holds: points seen from two places far enough
     * apart to be placed in the world.
     */
    getMapPointCount(): number;
    /**
     * The map's points, each once, in world coordinates and the engine's axes
     * (the frame the pose is given in), including points not in view.
     * @returns Flat array [x1, y1, z1, x2, y2, z2, ...]
     */
    getMapPoints(): Float64Array;
    /**
     * The map's points in Three.js axes (Y and Z change sign), ready for a
     * `BufferGeometry`.
     * @returns Flat array [x1, y1, z1, x2, y2, z2, ...]
     */
    getMapPointsForThreeJS(): Float64Array;
    /**
     * The mapped points whose place is known well: those seen from two places
     * far enough apart that their distance is not a rough guess. (A point is
     * first placed early, to have something to steer by, and placed again as
     * the camera travels on.) These are the ones to measure surfaces by.
     * @returns Flat array [x1, y1, z1, x2, y2, z2, ...] in the engine's axes
     */
    getSettledMapPoints(): Float64Array;
    /**
     * The same in Three.js axes (Y and Z change sign): what to hand a plane
     * detector that takes Y as up.
     */
    getSettledMapPointsForThreeJS(): Float64Array;
    /**
     * Empty the map. The pose is then worked out from the keyframe alone
     * until a new map has formed.
     */
    clearMapPoints(): void;
    /**
     * Hand over a reading of the orientation sensor exactly as the browser
     * reports it (`deviceorientation`): the event's `timeStamp`, its `alpha`,
     * `beta` and `gamma` in degrees (null where the browser gives none), and
     * the screen's angle. Do not convert them. The engine learns from them
     * which way is up in its world, which is what tells a floor from a wall.
     */
    pushOrientation(timeMs: number, alpha: number | null, beta: number | null, gamma: number | null, screenAngle?: number): void;
    /**
     * Which way is up in the tracker's world, a unit vector in the engine's
     * axes (Y points down, so a phone held upright at the start has up at
     * about `[0, -1, 0]`). See `upSource` for where it comes from.
     */
    get up(): Triple;
    /**
     * The same in Three.js axes (Y and Z change sign): what to level a scene
     * by.
     */
    getUpForThreeJS(): Triple;
    /**
     * On whose word `up` is given.
     */
    get upSource(): UpSource;
    /**
     * Say which way is up in the tracker's world (the engine's axes), for a
     * page that knows and has no orientation sensor to pass on. It holds
     * until `reset()`.
     * @returns false if that is no direction (nothing changes)
     */
    setUp(x: number, y: number, z: number): boolean;
    /**
     * The flat parts of the scene found so far: floors and table tops,
     * walls. In world coordinates and the engine's axes. The engine looks a
     * few times a second while it is tracking; this returns what it has.
     */
    getSurfaces(): Surface[];
    /**
     * The same in Three.js axes (Y and Z change sign in every position and
     * direction).
     */
    getSurfacesForThreeJS(): Surface[];
    /**
     * How many surfaces `getSurfaces()` would give.
     */
    getSurfaceCount(): number;
    /**
     * What the line of sight through a point of the picture lands on, from
     * the pose last returned. `x` and `y` are in pixels of the frames given
     * to `processFrame` (half the width and half the height is the middle of
     * the picture). Null where the map shows nothing there.
     */
    hitTest(x: number, y: number): Landing | null;
    /**
     * The same for any line of sight: where it starts and which way it runs,
     * in world coordinates and the engine's axes.
     */
    hitTestRay(origin: Triple, direction: Triple): Landing | null;
    /**
     * `hitTest` with the answer in Three.js axes.
     */
    hitTestForThreeJS(x: number, y: number): Landing | null;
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
    placeAnchor(position: Triple): number | null;
    /**
     * `placeAnchor` for a position in Three.js axes (an object's `position`).
     */
    placeAnchorForThreeJS(position: Triple): number | null;
    /**
     * Where an anchor is now, or null for a number that is not in use.
     */
    getAnchor(id: number): EngineAnchor | null;
    /**
     * The same in Three.js axes: set an object's `position` from `position`,
     * and its `quaternion` to `rotation` times the quaternion it had when it
     * was placed.
     */
    getAnchorForThreeJS(id: number): EngineAnchor | null;
    /**
     * Let an anchor go. Returns whether there was one of that number.
     */
    removeAnchor(id: number): boolean;
    /**
     * How many anchors the engine is keeping.
     */
    getAnchorCount(): number;
    /**
     * Get number of tracked feature points.
     */
    getTrackedPointCount(): number;
    /**
     * Median parallax in degrees between the keyframe and the current view
     * (near zero while the camera only turns).
     */
    getLastParallax(): number;
    /**
     * Get comprehensive tracker statistics.
     */
    getStats(): TrackerStats;
    /**
     * Apply pose to a Three.js camera.
     * Handles coordinate system conversion (CV to Three.js).
     */
    applyToCamera(camera: Camera, pose?: Pose6DoF | null): boolean;
    /**
     * Get pose as Three.js-compatible vectors.
     */
    getPoseForThreeJS(pose?: Pose6DoF | null): {
        position: {
            x: number;
            y: number;
            z: number;
        };
        quaternion: {
            x: number;
            y: number;
            z: number;
            w: number;
        };
    } | null;
    private updateConfidence;
}
/**
 * Create a Tracker6DoF from the engine's module (what `import('.../quar_engine.js')`
 * gives after its default export has been awaited).
 */
declare function createTracker6DoF(wasmModule: {
    Tracker6DoFHandle: new (width: number, height: number) => WasmTracker6DoF;
}, options: Tracker6DoFOptions): Tracker6DoF;

/**
 * An error whose message is written for the person holding the phone: it
 * says what happened and what to do, and can be shown as it is.
 */
declare class ARSessionError extends Error {
    /** What went wrong underneath, if anything did. */
    readonly cause?: unknown;
    constructor(message: string, cause?: unknown);
}

/**
 * The camera, as the engine back end uses it: a visible video behind a
 * transparent canvas, and a callback for every new frame with the time the
 * frame was captured.
 *
 * This is the path the site's demos proved on an iPhone: a visible, muted,
 * inline video keeps delivering frames on iOS, letting the browser composite
 * it costs nothing next to redrawing it on a canvas every frame, and
 * `requestVideoFrameCallback` gives a steadier capture time than the moment
 * the page happens to be told.
 */

/** A message for the person holding the phone, from what `getUserMedia` threw. */
declare function cameraErrorMessage(err: unknown): string;
interface CameraOptions {
    /** Which camera: the one on the back ('environment', the default) or the front ('user'). */
    facingMode?: string;
    /** The size asked for (the camera gives what it has nearest to it). */
    width?: number;
    height?: number;
    /** Class names for the video element ('stage-layer backdrop', which the site's style sheet knows, unless given). */
    className?: string;
}
/**
 * Start the camera and return a playing `<video>` element with its stream.
 *
 * The element is meant to be shown as the backdrop: put it in the page,
 * behind the canvas that is drawn on. It is styled to cover its container
 * without being stretched.
 */
declare function startCamera(options?: CameraOptions): Promise<{
    video: HTMLVideoElement;
    stream: MediaStream;
}>;
/** Stop every track of a camera stream. */
declare function stopCamera(stream: MediaStream | null | undefined): void;
/**
 * Call `onChange` whenever the camera's frame changes shape, which happens
 * when a phone is turned between portrait and landscape. Anything sized from
 * the video (the frame grabber, the tracker) has to be made again then.
 * Returns a function that stops listening.
 */
declare function onVideoResize(video: HTMLVideoElement, onChange: () => void): () => void;
/** What the browser says about a video frame (`requestVideoFrameCallback`), as far as it is used here. */
interface VideoFrameInfo {
    captureTime?: number;
    presentedFrames?: number;
    [more: string]: unknown;
}
/**
 * Call `onFrame(at, metadata)` once per new camera frame, not once per
 * display refresh. `at` is the time on the page's clock; `metadata` is what
 * the browser knows about the frame (capture and presentation times), or
 * null where it does not say. If `onFrame` throws, the frames stop and
 * `onError` is told. Returns a function that stops the frames.
 */
declare function onVideoFrame(video: HTMLVideoElement, onFrame: (at: number, metadata: VideoFrameInfo | null) => void, onError?: (err: unknown) => void): () => void;
/**
 * When the camera captured a frame, on the page's clock, as far as the
 * browser says. `at` and `metadata` are what `onVideoFrame` hands over.
 * Browsers that report a capture time give a steadier clock than the moment
 * the page happened to be told (on an iPhone the latter wanders by 10 ms and
 * more), and the gyroscope has to be lined up with the picture to within a
 * few milliseconds.
 */
declare function frameTime(at: number, metadata: VideoFrameInfo | null | undefined): number;

/** The engine's module, as far as the session uses it. */
interface EngineModule {
    Tracker6DoFHandle: new (width: number, height: number) => WasmTracker6DoF;
    version?: () => string;
}
/**
 * Field of view of a phone's main camera along the longer side of the
 * frame, in degrees. Measured on an iPhone: its camera and its gyroscope
 * agree at about 70. It is also the engine's own default.
 */
declare const DEFAULT_FIELD_OF_VIEW = 70;
/** Where the field of view set for this device is kept in `localStorage`. */
declare const FIELD_OF_VIEW_KEY = "quar.fieldOfView";
/**
 * The field of view this device's camera is taken to have. One set with
 * `setCameraFieldOfView` is remembered on this device. Assuming a lens ten
 * degrees too narrow makes the pose several times shakier.
 */
declare function cameraFieldOfView(): number;
/** Remember another field of view for this device's camera. */
declare function setCameraFieldOfView(degrees: number): void;
/** How a device's gyroscope is read: axis order and delay, as kept between visits. */
interface KeptGyroReading {
    order: 'standard' | 'webkit';
    delay: number;
}
/**
 * How the engine read this device's gyroscope the last time it worked that
 * out (`{ order, delay }`: which axis each rate belongs to, and how many
 * milliseconds after the motion it shows a frame is stamped), or null.
 */
declare function rememberedGyroReading(): KeptGyroReading | null;
/** The reading a tracker made by `newTracker` was given to begin with, or null. */
declare function gyroReadingGiven(tracker: object): KeptGyroReading | null;
/** What `noteGyroReading` reads of a tracker. */
interface GyroReadingSource {
    gyro_status(): string;
    gyro_axis_order(): string;
    gyro_delay_ms(): number;
}
/**
 * Keep up with how a tracker reads the gyroscope, so that the next tracker
 * (on this page or on the next visit) can begin where this one got to. Call
 * it after a frame; `trackFrame` does. Working out how to read the gyroscope
 * takes the engine the first second or so of a session, and until it has, a
 * camera carried past a floor takes its own travel for turning. A reading
 * the engine has dropped again is forgotten here too.
 */
declare function noteGyroReading(tracker: GyroReadingSource): void;
/**
 * A 6DoF tracker for frames of this size, told the field of view of this
 * device's camera (`fieldOfView`, or the one remembered here) and, if the
 * engine has worked it out on this device before, how to read its
 * gyroscope. Where the page watches the motion sensors (`watchMotion`,
 * `watchOrientation`), the new tracker is fed their readings.
 */
declare function newTracker(engine: EngineModule, width: number, height: number, fieldOfView?: number): WasmTracker6DoF;
/** Stop feeding a tracker the sensors' readings (before it is freed). */
declare function unfeedTracker(tracker: WasmTracker6DoF): void;
/** A frame as the tracker takes it. */
interface RgbaFrame {
    data: Uint8ClampedArray | Uint8Array;
    width: number;
    height: number;
}
/**
 * Give a tracker a frame together with the time it was captured, and return
 * the pose. Use this instead of `tracker.process_frame`: without the time
 * the engine cannot use the gyroscope.
 */
declare function trackFrame(tracker: WasmTracker6DoF, frame: RgbaFrame, at: number, metadata?: VideoFrameInfo | null): Pose6DoF | null | undefined;
/**
 * Focal length, in pixels of the processed frame, for a field of view (the
 * one this device's camera is taken to have, unless given).
 */
declare function engineFocal(frameWidth: number, frameHeight: number, fieldOfView?: number): number;

/**
 * The camera's picture drawn by the page, in step with what is drawn over it.
 *
 * A `<video>` element shows each camera frame as soon as the browser has it
 * (Safari on an iPhone draws it on a layer of its own), while the page draws
 * the scene for that frame only once the tracker has been through it. On a
 * recording from an iPhone 13 Pro in Safari (2026-12-16) the page heard of a
 * frame 7 ms after it was taken (2 to 16), and the tracker took 6 ms more:
 * what was drawn reached the screen about a frame after the picture it
 * belonged to, and every tremor of the hand showed as the drawing shaking
 * against the picture, while the poses themselves stayed within 0.05 px of
 * the picture they were found in (`tools/replay.mjs --slide`). The browser's
 * own AR draws the two together, and was steadier on the Android phone.
 *
 * So the frame given to the tracker is kept on the graphics chip as it is
 * read (`take`), shown once its pose has been put in the world (`show`), and
 * drawn (`draw`) on a canvas of its own, behind the page's, in the frame in
 * which the scene is drawn with that pose. The canvas is the frame's own size
 * and covers the stage as the video does, so the picture is as sharp as the
 * video's.
 */
/**
 * How the engine shows the camera's picture: 'frame', the frame the tracker
 * was given, drawn in step with the scene; 'video', the camera's `<video>` as
 * the browser plays it (as until 0.6.0).
 */
type BackdropMode = 'frame' | 'video';
/** `?backdrop=frame|video` in the page's address, or undefined. */
declare function backdropFromAddress(search?: string): BackdropMode | undefined;
/** What a frame source has to give: its size and its pixels for WebGL. */
type BackdropSource = HTMLVideoElement;
/**
 * The camera's picture on a canvas of its own (`canvas`, to be put in the
 * stage just above the video and below the page's canvas). Where WebGL
 * cannot be had, or a frame cannot be kept, `works` is false and the canvas
 * stays hidden: the video beneath shows as it always did.
 */
declare class CameraBackdrop {
    readonly canvas: HTMLCanvasElement;
    private gl;
    private readonly textures;
    private readonly sizes;
    /** The slot shown, or -1. */
    private shown;
    /** The slot taken and not yet shown, or -1. */
    private pending;
    /** Frames taken so far; the pending one's number. */
    private taken;
    private pendingNumber;
    private lost;
    private failed;
    /** A frame was drawn in the frame drawn now (for a photo). */
    private drawnNow;
    /** When a frame was last shown (`performance.now()`), or -Infinity. */
    private shownTime;
    constructor();
    /** Whether frames can be kept and drawn here. */
    get works(): boolean;
    /** When a frame was last shown (`performance.now()`), or -Infinity before the first. */
    get shownAt(): number;
    /** Whether the canvas showed a frame in the frame drawn now (`draw` was called and drew). */
    get drawn(): boolean;
    /**
     * Keep the source's present frame. Call it as the tracker's frame is read,
     * so that both are the same camera frame. Returns the frame's number for
     * `show`, or 0 where it could not be kept.
     */
    take(source: BackdropSource): number;
    /**
     * From the next drawing on, show the frame `take` numbered: once its pose
     * is where the scene is drawn from. A number other than the last taken is
     * passed over.
     */
    show(frame: number): void;
    /** Keep the present frame and show it at once (a frame the tracker is not given). */
    showNow(source: BackdropSource): void;
    /**
     * Draw the frame shown. Call it in every frame drawn, before the scene is,
     * so that the two reach the screen together, and a photo taken once the
     * scene is drawn finds the picture still on the canvas.
     */
    draw(): boolean;
    /** Let the canvas and its context go. */
    dispose(): void;
    private setUp;
    private fail;
    private readonly contextLost;
    private readonly contextRestored;
}

/**
 * What an AR session reports, the same on both back ends.
 *
 * Everything is in the session's world (see `world.ts`): Y up, the origin
 * where the phone was when the session started, -Z the way it faced then.
 * On WebXR the units are metres. On the engine they start as the tracker's
 * own: one camera cannot measure distance, so the typical point of the
 * scene is taken to be 1.5 units away, which makes them roughly metres. The
 * engine measures distances with the accelerometer once the phone has been
 * moved about for a few seconds, and then makes its world larger or smaller
 * to put it in metres (`ARSession.units`, `onRescale`). Until then a known
 * length (the floor's distance below the phone, a QR code of known size)
 * says how many units make a metre.
 */

/**
 * Which back end runs the session: the engine, the browser's own AR, the
 * desktop preview's made-up room, or that room all round in a headset's VR
 * view ('vr': where the browser has VR but no AR, as on Apple Vision Pro).
 */
type ARBackendName = 'engine' | 'webxr' | 'preview' | 'vr';
/**
 * Which back end to prefer: the browser's own AR where it has it ('auto'),
 * or one in particular. 'preview' is a made-up room for working on a page
 * at a desk, never chosen by 'auto'. 'vr' is that room in a headset's VR
 * view, chosen by 'auto' only in a WebKit browser with VR and no AR (Apple
 * Vision Pro's Safari).
 */
type ARPreference = 'auto' | 'engine' | 'webxr' | 'preview' | 'vr';
/**
 * Where the engine's tracker runs: on the page's main thread, in a worker,
 * or 'auto' (in a worker on Chromium's browsers, where a worker script is
 * given; on the page elsewhere).
 */
type EngineThread = 'auto' | 'page' | 'worker';
/** The engine's module, or a function that loads it (called only if the engine back end runs). */
type EngineSource = EngineModule | (() => Promise<EngineModule>);
interface ARSessionOptions {
    /** The renderer that draws the scene: made with `alpha: true`, its canvas in `stage`. */
    renderer: WebGLRenderer;
    scene: Scene;
    /** The camera the session moves: the phone's camera, in the session's world. */
    camera: PerspectiveCamera;
    /**
     * What the session puts where the phone's camera is, if not the camera
     * itself: something that holds the camera, which then stands at its
     * holder's origin. A-Frame's components give A-Frame's camera entity here,
     * since A-Frame's Three.js puts the browser's AR pose on that entity
     * itself; the entity's children then follow the view too.
     */
    poseTarget?: Object3D$1;
    /**
     * The element the AR view fills. On the engine the camera picture is put
     * in it, behind everything else; on WebXR it is shown over the browser's
     * AR view (its "DOM overlay"), so a page's readout and buttons stay in
     * sight. The renderer's canvas should fill it.
     */
    stage: HTMLElement;
    /** The engine, for the engine back end (a module as wasm-bindgen gives it, initialised, or a function that loads it). */
    engine?: EngineSource;
    /**
     * 'auto' (the default): WebXR where the browser offers AR; the made-up
     * room in VR where a WebKit browser offers VR and no AR (Apple Vision
     * Pro); the engine elsewhere. 'preview': the made-up room, at a desk.
     * 'vr': the made-up room in a headset's VR view (the preview where the
     * browser has none).
     */
    prefer?: ARPreference;
    /**
     * Engine: the camera's field of view along the longer side of the picture,
     * in degrees. Unless given, the one remembered on this device
     * (`setCameraFieldOfView`), or 70.
     */
    fieldOfView?: number;
    /** Engine: the longer side of the frames given to the tracker, in pixels (640). */
    processingSize?: number;
    /**
     * Engine: the longer side of the picture asked of the camera, in pixels
     * (1280; the camera gives what it has nearest, at 16:9). Smaller makes
     * each frame cheaper to read, which counts on a slow phone, and makes the
     * picture on the screen and in photos softer.
     */
    cameraSize?: number;
    /**
     * Engine: how high the phone is held above the floor when the session
     * starts, in metres (about 1.2 to 1.4 for a person standing), for sizes
     * before the person has moved the phone side to side. Until the engine
     * has measured distances from that motion, the floor it finds sizes the
     * world: it is made larger or smaller (`onRescale`) so that the floor lies
     * this far below where the phone started, and again where another floor
     * is found later (the real one, where a table top was taken for it) or
     * the page changes the height (`phoneHeight`). `units` stays 'assumed' and
     * `scaleFrom` says 'height': sizes are as right as the height, and a table
     * top taken for the floor puts them out until the real floor is found.
     * Not given: the engine's own units, in which the typical point of the
     * scene is 1.5 away. The browser's AR and the desktop preview are in
     * metres, and leave it aside.
     */
    phoneHeight?: number;
    /**
     * Engine: a worker script that runs the tracker (one that loads the engine
     * and calls `serveTracker`), so that it can run off the page's main
     * thread. On a slow phone the engine takes most of every frame there, and
     * a browser hands a page that busy next to no motion sensor readings.
     * The script's address, or a function that starts the worker: a bundler
     * bundles a worker it sees made as `new Worker(new URL(...,
     * import.meta.url), { type: 'module' })`, so a page built with one hands
     * the session `() => new Worker(new URL('quar-engine/worker',
     * import.meta.url), { type: 'module' })`.
     */
    engineWorker?: string | URL | (() => Worker);
    /**
     * The name the things this page keeps for the next visit go by on the
     * device (`keep`); the page's path unless given. Pages that share their
     * kept things give the same name.
     */
    keepAs?: string;
    /**
     * Engine: where the tracker runs. 'auto' (the default): in the worker on
     * Chromium's browsers (Chrome, Samsung Internet, Edge), on the page
     * elsewhere (Safari, where the engine has always run fast enough on the
     * page). 'worker' needs `engineWorker`. If the worker cannot run the
     * tracker, the page does: read `details.thread`.
     */
    engineThread?: EngineThread;
    /**
     * Engine: how the camera's picture is shown. 'frame' (the default): the
     * frame the tracker was given, drawn on a canvas of the session's own just
     * above the camera's video, in the same frame as the scene is drawn with
     * that frame's pose, so that the two reach the screen together. 'video':
     * the camera's `<video>` as the browser plays it, as until version 0.6.0;
     * on an iPhone the picture then reached the screen about a frame before
     * what was drawn for it, and with every tremor of the hand the drawing
     * shook against the picture. Where the page cannot draw the picture, the
     * video shows (`details.backdrop`). The browser's AR draws its own picture.
     * `backdropFromAddress()` reads `?backdrop=frame|video`.
     */
    backdrop?: BackdropMode;
    /**
     * Whether the page reads the camera's picture (`cameraPicture()`), to look
     * for QR codes or pictures in it, or has a module look at the camera
     * (`cameraFrame()`, the hands): 'needed' (on 'auto', where the browser's
     * AR will not hand its picture over, the engine runs instead), 'wanted'
     * (read where it can be), or false (the default). On WebXR the browser is
     * asked for camera access, which it may ask the person about. On the
     * engine pictures are read only while the page asks for them: the first
     * `cameraPicture()` after a pause of a second and a half finds none, and
     * the next frame tracked has one.
     */
    cameraPicture?: false | 'wanted' | 'needed';
    /** The longer side of the camera's pictures, in pixels (960 unless given). */
    pictureSize?: number;
    /**
     * On WebXR with camera access: whether the session learns which way up the
     * browser hands its picture over, by reading a small copy of it now and
     * then as the phone turns (true unless false). Without it the picture is
     * read as WebGL draws, and a photo may come out upside down.
     */
    learnCameraWayUp?: boolean;
    /**
     * On WebXR: whether Three.js may draw through a projection layer where the
     * browser offers them (not unless true). The older single layer is the one
     * every browser's AR has offered from the start, and the one Chrome's
     * camera access was made for; Chrome's projection layers on Android have had
     * camera bugs of their own (three.js issue 33404). On 2026-12-14 an Android
     * phone's AR view went black, for any page as it turned out (`layers.ts`).
     */
    projectionLayers?: boolean;
    /**
     * Whether the page takes photos or recordings of the AR view (`photo()`,
     * `record()`). The engine can always take them. On WebXR the browser shows
     * the camera's picture itself and hands it to the page only with camera
     * access, which `capture` asks for (as an optional feature: the browser may
     * ask the person). Where it is refused there is nothing to put the scene
     * on, and `can.photo` is false.
     */
    capture?: boolean;
    /**
     * Who runs the frame loop and draws. 'session' (the default): the session,
     * through `renderer.setAnimationLoop`, as the browser's AR requires of
     * whatever draws. 'page': something else runs it, as A-Frame does, and
     * calls `beforeDraw` before it draws each frame and `afterDraw` after.
     */
    loop?: ARLoop;
}
/** Who runs the frame loop: the session, or the page (see `ARSessionOptions.loop`). */
type ARLoop = 'session' | 'page';
/**
 * What the size of the session's world goes by: 'metres' (the browser's AR,
 * the desktop preview, and the engine once it has measured distances from
 * the phone's motion); 'height' (the engine, sized by the floor it found and
 * the height the page gave, `phoneHeight`); 'scene' (the engine's own units,
 * in which the typical point of the scene is 1.5 away).
 */
type ARScaleFrom = 'metres' | 'height' | 'scene';
/** What the session's back end can do. */
interface ARCapabilities {
    /** Floors, table tops and walls are reported (`surfaces`). */
    surfaces: boolean;
    /** Things held in place (`hold`) are kept on anchors that follow the world as it is put right. */
    anchors: boolean;
    /** The light in the room is estimated (`light`). */
    light: boolean;
    /**
     * The camera's picture can be read by the page (`cameraPicture()`): on the
     * engine when the page asked for it, on WebXR where the browser grants
     * camera access.
     */
    cameraPicture: boolean;
    /** The page's own elements (`stage`) are shown over the AR view, so its buttons work. */
    overlay: boolean;
    /**
     * The person points at things in the room rather than tapping a screen: a
     * headset, in the browser's AR (WebXR's `interactionMode` 'world-space').
     * Nothing of the page is shown there; `XRPanel` draws its controls in
     * the view.
     */
    worldSpace: boolean;
    /**
     * A photo of the AR view can be taken (`photo()`): the camera's picture
     * with the scene drawn over it. On the engine always; on WebXR where the
     * page asked for photos (`capture`) or for the camera's picture
     * (`cameraPicture`), and the browser granted camera access.
     */
    photo: boolean;
    /** The AR view can be recorded as a video (`record()`): as `photo`, where the browser can record a canvas. */
    video: boolean;
    /**
     * Solid things in the room are reported (`meshes()`): on a Meta Quest, the
     * furniture of its room setup, each a box, and a mesh of the whole room.
     * WebXR's `mesh-detection`, where the browser grants it.
     */
    meshes: boolean;
    /**
     * The browser can be asked to set the room up (`setUpRoom()`): on a Meta
     * Quest, its own room setup, started from inside the AR view, once a
     * session.
     */
    roomSetup: boolean;
    /**
     * Things held can be kept for the person's next visit (`keep`,
     * `bringBack`): on a Meta Quest, on its persistent anchors (eight a site at
     * most, by Meta's own limit).
     */
    keep: boolean;
}
/** How a photo is taken (`photo()`). */
interface ARPhotoOptions {
    /** 'image/jpeg' (the default), 'image/png' or 'image/webp', where the browser writes it. */
    type?: string;
    /** For JPEG and WebP: 0 to 1 (0.92). */
    quality?: number;
    /**
     * Its longer side at most, in pixels (1920). It is never larger than the
     * view as drawn (engine) or the camera's picture (WebXR).
     */
    longest?: number;
}
/** How a recording is made (`record()`). */
interface ARRecordingOptions {
    /** Its longer side at most, in pixels (1280). */
    longest?: number;
    /** Frames a second at most (30). */
    frameRate?: number;
    /** Bits a second, where the browser takes a hint (4 million). */
    bitsPerSecond?: number;
    /**
     * The kind of video, where the browser can make it: unless given, MP4
     * where it can (which phones play and keep in their galleries), else WebM.
     */
    type?: string;
}
/** A recording being made (`record()`). */
interface ARRecording {
    /** The kind of video it makes ('video/mp4', 'video/webm', ...). */
    readonly type: string;
    /** Seconds recorded so far. */
    readonly seconds: number;
    /** Whether it is still recording (it stops by itself when the session ends). */
    readonly recording: boolean;
    /** Stop, and get the video once the browser has finished it. Asking again gives the same video. */
    stop(): Promise<Blob>;
}
/**
 * How tracking stands: 'tracking'; 'limited' (it goes on, less surely: few
 * points in view, or only the orientation known); 'lost'; 'starting'
 * (nothing yet).
 */
type ARTrackingState = 'starting' | 'tracking' | 'limited' | 'lost';
/** What a line of sight lands on. */
interface ARHit {
    /** Where, in the session's world. */
    position: Vec3$2;
    /** The way the surface faces there: a unit vector. */
    normal: Vec3$2;
    /** Upright (a wall, a door) rather than level (a floor, a table top). */
    upright: boolean;
    /** How far from the camera, in the session's units. */
    distance: number;
    /**
     * 'surface': a surface the back end has found. 'points' (engine): mapped
     * points that lie level together but are not a surface yet. 'beyond'
     * (engine): a floor or wall continued past what is mapped of it.
     */
    kind: 'surface' | 'points' | 'beyond';
    /**
     * The number of the surface it lands on (as `ARSession.surfaces` gives
     * them), or null: on WebXR, where the browser reports no planes, or the
     * hit is on none it reports; on the engine, a landing on points.
     */
    surface: number | null;
    /** How many mapped points bear the landing out (engine); null where the back end does not say. */
    points: number | null;
}
/**
 * Where a controller or a hand points: on a headset, in the browser's AR,
 * the one the person aims with (`ARSession.pointer`).
 */
interface ARPointer {
    /** Where its ray starts, in the session's world. */
    origin: Vec3$2;
    /** The way it points: a unit vector in the world. */
    direction: Vec3$2;
    /** The hand it is held in or is: 'left', 'right', or 'none' where the browser does not say. */
    hand: 'left' | 'right' | 'none';
    /**
     * Which pointer it is: the same number for one controller or hand for as
     * long as the browser keeps it, and for one look-and-pinch from its start
     * to its end (`pointers()`, `takePresses`).
     */
    id: number;
    /**
     * A look-and-pinch's ray (WebXR's 'transient-pointer', as on Apple Vision
     * Pro): from where the eyes are, along where they looked as the fingers
     * met, then moving with the hand until they part. No ray is drawn for it.
     */
    transient?: boolean;
}
/**
 * Something drawn in the view that a pointer can press (a panel of the
 * page's controls, `XRPanel`): it is asked first whether a press is its
 * own, and the press then never reaches `onSelect`.
 */
interface ARPressTaker {
    /**
     * How far along `ray` it is met, in the session's units, or null where the
     * ray passes it by. A ray that meets it nearer than anything in the room
     * aims at it: the drawn ray stops there (`metAlong`), and
     * `ARSession.hitTest()` keeps where it last aimed in the room.
     */
    meets?(ray: ARPointer): number | null;
    /**
     * A trigger pulled, a hand pinched, along `ray`: true to take the press
     * for itself, from now until it ends. A phone's tap comes here only where
     * the page is not shown over the AR view (`can.overlay`): elsewhere the
     * page hears the finger itself.
     */
    pressStart(ray: ARPointer): boolean;
    /**
     * A press it took has ended: let go (`completed`), or broken off (the
     * controller or hand lost, the session ended; `completed` false). `id` is
     * the pointer's number (`ARPointer.id`); `ray` is where it pointed then,
     * where the browser still says.
     */
    pressEnd(id: number, ray: ARPointer | null, completed: boolean): void;
}
/** A floor, a table top or a wall the back end has found. */
interface ARSurface {
    /** Its number, which it keeps for as long as it is found. */
    id: number;
    /** Upright (a wall) or level (a floor, a table top). */
    upright: boolean;
    /** The floor: the lowest level surface found below the phone (or the one the browser calls the floor). */
    floor: boolean;
    /** Its middle. */
    centre: Vec3$2;
    /** The way it faces: a unit vector (up, for a floor). */
    normal: Vec3$2;
    /** Its outline: corners in order, flat `[x1, y1, z1, x2, ...]`. */
    outline: number[];
    /** The area inside the outline, in square units. */
    area: number;
    /** Changes whenever the surface changes in outline: redraw it when this is another number. */
    changed: number;
    /** What the browser takes it for ('floor', 'wall', 'table', ...), where it says. */
    label: string | null;
}
/** A box in the room: a thing the browser knows by its bounds (a table, a couch). */
interface ARBox {
    /** Its middle, in the session's world. */
    centre: Vec3$2;
    /** How it is turned: from its own axes into the world's. */
    rotation: Quat;
    /** How large it is along its own x, y and z, in the session's units. */
    size: Vec3$2;
}
/**
 * Something solid in the room, as the browser's AR knows it: on a Meta
 * Quest, each piece of furniture of its room setup (a box with a label) and
 * the room's own mesh (walls, floor and everything in them, `room`).
 */
interface ARMesh {
    /** Its number, which it keeps for as long as it is found. */
    id: number;
    /** What the browser takes it for ('table', 'couch', 'global mesh', ...), where it says. */
    label: string | null;
    /** The room's own mesh, rather than one thing in it. */
    room: boolean;
    /** Where its own axes stand in the session's world. */
    position: Vec3$2;
    /** How its own axes are turned in the session's world. */
    rotation: Quat;
    /** Its corners in its own axes, flat `[x1, y1, z1, x2, ...]`. */
    vertices: Float32Array;
    /** Its triangles: three corners each, by their number in `vertices`. */
    indices: Uint32Array;
    /** Where it is a box (a piece of furniture), the box; else null. */
    box: ARBox | null;
    /** Changes whenever it changes in shape or place: redraw it when this is another number. */
    changed: number;
}
/** A thing kept for the next visit (`ARSession.keptThings`): its name and what the page kept with it. */
interface ARKeptThing {
    name: string;
    /** What the page gave `keep` to keep with it (its colour, its words, its size), as JSON gives it back. */
    data: unknown;
}
/** The light in the room, as the browser's AR estimates it. */
interface ARLight {
    /** Towards the strongest light, a unit vector; null if none stands out. */
    direction: Vec3$2 | null;
    /** Its colour and strength (linear RGB). */
    intensity: Vec3$2;
    /** The light from everywhere else, as nine spherical harmonics coefficients of RGB (27 numbers), as Three.js's `LightProbe` takes them. */
    harmonics: number[] | null;
}
/** Passed to `onFrame` callbacks, once per frame that is drawn. */
interface ARFrame {
    /** The time, in milliseconds on the page's clock. */
    time: number;
    /** Seconds since the last frame drawn (0 for the first). */
    delta: number;
    /**
     * Whether there is news since the last frame drawn: on WebXR every frame
     * is; on the engine, which tracks the camera's frames (30 a second, as a
     * rule) while the page draws at the screen's rate, only one after a camera
     * frame was tracked. Work that follows the tracker can skip the others.
     */
    tracked: boolean;
}
/** What the engine reports about itself, for a readout (engine back end only). */
interface EngineDetails {
    /** Points followed in the last frame. */
    points: number;
    /** Milliseconds the engine took per frame, lately. */
    engineMs: number;
    /**
     * Milliseconds reading a frame out of the camera took, lately, and how it
     * is read: on the page through a canvas or through WebGL, or in the
     * tracker's worker from the camera's own frame ('worker').
     */
    grabMs: number;
    frameWay: 'canvas' | 'webgl' | 'worker';
    /** Frames tracked per second, lately. */
    fps: number;
    /** Frames the camera delivered per second, where the browser says; else null. */
    cameraFps: number | null;
    /** The gyroscope's status in words ('In use', 'Checking: ...', 'Left out', 'None'). */
    gyro: string;
    /**
     * How the gyroscope's readings have come in over the last two seconds:
     * how many a second, and the longest gap between two in milliseconds; null
     * if none came. A browser hands a busy page no readings, and the engine
     * cannot follow a turn across gaps longer than a tenth of a second.
     */
    sensorRate: {
        perSecond: number;
        longestGap: number;
    } | null;
    /** Where up comes from: 'sensor', 'told' or 'assumed' (the top of the first picture). */
    up: string;
    /** Points in the map. */
    mapPoints: number;
    /** How far the typical point of the scene is, in the world's units: assumed (1.5 unless set) until measured. */
    scale: number;
    /** 'metres' once the engine has measured distances with the accelerometer, else 'assumed'. */
    units: 'metres' | 'assumed';
    /**
     * While the world is not in metres: what the measure waits for. 'readings'
     * (the accelerometer's do not come, or come too far apart), 'times'
     * (frames without their capture time), 'motion' (the phone has to be moved
     * about, side to side say, with something near enough in view), 'tracking'
     * (the pose was interrupted too often); '' while it measures, and once the
     * world is in metres.
     */
    metresWaitingFor: string;
    /** How far the measure has come: 0 to 1 (1 once the world is in metres). */
    metresProgress: number;
    /**
     * How many times, since the world was put in metres, the part of the map
     * the camera stood on was measured again and made larger or smaller,
     * having come away from metres (`onRescale` was called each time).
     */
    metresMeasuredAgain: number;
    /**
     * Metres per unit of the world, as the accelerometer has measured them so
     * far on the part of the map the camera is on; null before it has measured
     * anything. Before the world is put in metres, what it would be made larger
     * by; after, close to 1 for as long as that part keeps its size.
     */
    metresPerUnit: number | null;
    /** Where the tracker runs: on the page's main thread, or in a worker. */
    thread: 'page' | 'worker';
    /** The size of the frames given to the tracker (`processingSize` along the longer side), and of the camera's picture as it comes; null before the camera has started. */
    frameSize: {
        width: number;
        height: number;
    } | null;
    videoSize: {
        width: number;
        height: number;
    } | null;
    /**
     * How the camera's picture is shown: 'frame', the frame the tracker was
     * given, drawn in step with the scene; 'video', the browser's video as it
     * plays (asked for, or where the page cannot draw the picture).
     */
    backdrop: BackdropMode;
    /** The tracker itself, for anything more, where it runs on the page; null where it runs in a worker. */
    tracker: WasmTracker6DoF | null;
}
/**
 * The camera's picture of a frame, with what it takes to place what is found
 * in it: where the camera was, and its focal length and middle in the
 * picture's own pixels (what the engine's detectors' `set_intrinsics` takes).
 */
interface ARCameraPicture {
    /** RGBA, four bytes a pixel, row by row from the top. Valid until the next picture is read. */
    data: Uint8Array;
    width: number;
    height: number;
    /** Focal lengths, in pixels. */
    fx: number;
    fy: number;
    /** Where the line of sight through the middle of the lens meets the picture, in pixels from its top left. */
    cx: number;
    cy: number;
    /** Where the camera was, in the session's world. */
    position: Vec3$2;
    /**
     * How it was turned: from the camera's own axes (X right, Y up, looking
     * along -Z, as a Three.js camera's) to the world's.
     */
    rotation: Quat;
    /**
     * Whether the picture is known to come the right way up. The engine reads
     * it from the camera itself: true. A browser's AR does not say which way up
     * it hands its picture over, so the picture is read as WebGL draws (its
     * first row the bottom of the picture): false. If nothing can be made out
     * in it, `turnedOver(picture)` may be the right way up; the focal length,
     * middle and pose are those of the picture as the camera saw it, whichever
     * way that is.
     */
    orientationKnown: boolean;
    /** Milliseconds reading it took. */
    readMs: number;
}
/**
 * A new frame of the camera's picture, for a module that looks at it (the
 * hands module), with what it takes to place what is found in it in the
 * session's world: `cameraFrame()`, from `onFrame`, in a frame drawn in which
 * a new camera frame came.
 */
interface ARCameraFrame {
    /**
     * The picture: the camera's video as it is now (the engine, and the face
     * session: the video is drawn behind the scene in this frame), or the
     * camera's picture read out of the browser's AR, the right way up. Look
     * at it before the frame is drawn: the video goes on to its next frame.
     */
    image: HTMLVideoElement | ImageData;
    /** Its size, in pixels. */
    width: number;
    height: number;
    /** Focal lengths, in its pixels. */
    fx: number;
    fy: number;
    /** Where the line of sight through the middle of the lens meets it, in pixels from its top left. */
    cx: number;
    cy: number;
    /** Where the camera was, in the session's world. */
    position: Vec3$2;
    /** How it was turned: from the camera's own axes (X right, Y up, looking along -Z, as a Three.js camera's) to the world's. */
    rotation: Quat;
    /** When it was taken, in milliseconds on the page's clock; later for each new frame. */
    time: number;
}
/** Anything that can be held in place: a Three.js object in the scene. */
type Holdable = Object3D$1;

/**
 * Lines of sight through points of the stage, and where a point of the world
 * is seen on the stage, from the camera the session moves. Every back end
 * gives that camera the view's projection over the whole stage (the engine
 * and the desktop preview set it to cover the stage; on the browser's AR,
 * Three.js puts the view's own projection on it as it draws), so a point of
 * the stage, 0 to 1 across and down, is a point of the camera's picture.
 *
 * Nothing here needs Three.js: the camera's matrices are read as the numbers
 * they hold.
 */

/** What is read of a camera. Three.js's `PerspectiveCamera` has it. */
interface SeeingCamera {
    readonly matrixWorld: {
        readonly elements: ArrayLike<number>;
    };
    readonly matrixWorldInverse: {
        readonly elements: ArrayLike<number>;
    };
    readonly projectionMatrix: {
        readonly elements: ArrayLike<number>;
    };
    readonly projectionMatrixInverse: {
        readonly elements: ArrayLike<number>;
    };
    updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void;
}
/** A line of sight: from where, and which way (one long), in the session's world. */
interface ARSightLine {
    origin: Vec3$2;
    direction: Vec3$2;
}
/**
 * The line of sight from `camera` through the point (`x`, `y`) of the stage,
 * each from 0 to 1 across and down. Null where the camera's matrices say
 * nothing (none set yet).
 */
declare function lineOfSight(camera: SeeingCamera, x: number, y: number): ARSightLine | null;
/**
 * Where `camera` sees the point `position` of the world on the stage, each
 * from 0 to 1 across and down (outside that range where it is beside the
 * view); null where it is behind the camera.
 */
declare function seenAt(camera: SeeingCamera, position: ArrayLike<number>): [number, number] | null;

/**
 * One AR session, written once, run by whichever back end the phone has.
 *
 * - **The engine** (this project's Rust core): the camera through
 *   `getUserMedia`, the picture behind the page's canvas, the phone's pose
 *   worked out from the picture and the motion sensors. Runs on an iPhone,
 *   and anywhere else with a camera.
 * - **WebXR** (the browser's own AR, `immersive-ar`): Chrome and Samsung
 *   Internet on an Android phone with Google's ARCore, and headset browsers.
 *   The browser shows the picture and knows where the phone is, in metres.
 *
 * Both describe one world (Y up, the origin where the phone was when the
 * session started, -Z the way it faced then), and the session owns the
 * frame loop and the drawing, because the browser's AR insists on that.
 *
 * @example
 * ```typescript
 * const session = await ARSession.create({ renderer, scene, camera, stage, engine: loadEngine });
 * session.onFrame(() => {
 *   const hit = session.hitTest(); // the middle of the screen
 *   reticle.visible = Boolean(hit);
 *   if (hit) reticle.position.fromArray(hit.position);
 * });
 * button.onclick = () => session.start(); // from a tap
 * ```
 */

/** How long a headset is given to report its room before it is taken to have none set up (`roomEmpty`). */
declare const ROOM_EMPTY_AFTER_MS = 4000;
/** The back end to prefer, from a page's address: `?tracking=engine`, `?tracking=webxr`, `?tracking=preview` or `?tracking=vr`. */
declare function preferenceFromAddress(search?: string): ARPreference;
/** Where the engine's tracker is to run, from a page's address: `?thread=page` or `?thread=worker`. */
declare function threadFromAddress(search?: string): EngineThread;
declare class ARSession {
    private readonly options;
    private backendInUse;
    private readonly host;
    private readonly frames;
    private readonly ends;
    private readonly resets;
    private readonly rescales;
    private readonly selects;
    private readonly errors;
    /** What is drawn in the view and takes presses (`takePresses`), the latest first. */
    private takers;
    /** Presses taken, by the pointer's number, and what took each. */
    private readonly pressing;
    /** Where the pointer last aimed in the room, kept while it is on a panel. */
    private aimBeforePanel;
    private isRunning;
    private starting;
    /** The start under way, for whoever asks to end it, or asks for another. */
    private startUnderWay;
    /** Why the start under way is not to go on: ended by the page or the person, or failed, before it was done. */
    private stopped;
    /** Counts the starts: what one end still has to do is not done to the start after it. */
    private run;
    private lastTime;
    /** Whether the frame being drawn is one the session took part in (`beforeDraw` said so). */
    private drawing;
    private readonly capture;
    /** How high the phone was held above the floor at the start, in metres, where the page has said (`phoneHeight`). */
    private height;
    /** When the session last started (`performance.now()`). */
    private startedAt;
    private readonly keeper;
    /**
     * Whether this browser has AR of its own (`immersive-ar`). Ask before the
     * tap, to say on the start button what will run.
     */
    static supportsWebXR(): Promise<boolean>;
    /**
     * Whether this browser has a VR view (`immersive-vr`), where the made-up
     * room can be shown all round (`prefer: 'vr'`).
     */
    static supportsVR(): Promise<boolean>;
    /**
     * A session on the back end the phone offers (`prefer`, 'auto' unless
     * given: WebXR where the browser has AR of its own; the made-up room in
     * VR where a WebKit browser has VR and no AR, as Apple Vision Pro's
     * Safari has; the engine elsewhere). Nothing starts until `start()`.
     */
    static create(options: ARSessionOptions): Promise<ARSession>;
    private constructor();
    private makeBackend;
    /** Which back end runs the session: 'engine', 'webxr', 'preview' or 'vr'. */
    get backend(): ARBackendName;
    /** The element the AR view fills (`stage` in the options). */
    get stage(): HTMLElement;
    /**
     * 'metres' (WebXR; the engine once it has measured distances with the
     * accelerometer, see `onRescale`), or 'assumed' (the engine until then:
     * the tracker's own units, roughly metres).
     */
    get units(): 'metres' | 'assumed';
    /**
     * What the world's size goes by. 'metres': it is in metres (the browser's
     * AR, the desktop preview, the engine once it has measured distances).
     * 'height': on the engine, until then, the floor it found and how high the
     * page says the phone was held (`phoneHeight`): roughly metres, as right
     * as that height. 'scene': the engine's own units, in which the typical
     * point of the scene is 1.5 away.
     */
    get scaleFrom(): ARScaleFrom;
    /**
     * How high the phone was held above the floor when the session started,
     * in metres, as the page has said (see `ARSessionOptions.phoneHeight`);
     * null where it has not. Set it while the session runs (when the person
     * says how tall they are, say): on the engine, until distances are
     * measured, the world is then made larger or smaller to match, with the
     * next frame in which a floor is found (`onRescale`). Anything but a
     * positive number leaves the height aside from then on, and the world as
     * it is.
     */
    get phoneHeight(): number | null;
    set phoneHeight(metres: number | null);
    /** What the back end can do. Known for certain once the session has started. */
    get can(): ARCapabilities;
    get running(): boolean;
    /** How tracking stands. */
    get tracking(): ARTrackingState;
    /**
     * Whether the world's up is gravity's: always on WebXR; on the engine once
     * the orientation sensor has been heard from. Until then the world is
     * aligned with the screen as it was at the start.
     */
    get levelled(): boolean;
    /**
     * Start, from a tap: the browser grants AR, the camera and (on an iPhone)
     * the motion sensors only from inside one. On 'auto', if the browser's
     * AR does not start (refused, or not there after all), the engine runs
     * instead: read `backend` afterwards.
     *
     * Resolves once the session runs. Rejects where it does not: refused,
     * failed, or ended meanwhile (`end()`, or the person closing the AR view
     * as it opened); the camera is then let go.
     */
    start(): Promise<void>;
    private startNow;
    /**
     * What runs where `name` did not start: on 'auto', the engine after the
     * browser's AR, the made-up room on the page after its VR view (a page
     * that asked for VR gets the room too); null where nothing does.
     */
    private fallbackFrom;
    /** Whether the page runs the frame loop (`loop: 'page'`). */
    private get pageLoop();
    /** The start under way is not to go on: it is undone as soon as its back end has answered, and `start()` rejects with `err`. */
    private stopStarting;
    /**
     * Stop: the camera and the browser's AR are let go. `onEnd` callbacks are
     * called. While the session is still starting (the browser may be asking
     * for the camera), it is ended as soon as that has been answered, and
     * `start()` rejects.
     */
    end(): Promise<void>;
    private stopLoop;
    private fail;
    private loop;
    /**
     * For a page that runs the frame loop itself (`loop: 'page'`, as A-Frame
     * does): call this every frame before the scene is drawn, with the
     * browser's frame where the browser's AR runs (Three.js hands it to the
     * animation loop; A-Frame keeps it as the scene's `frame`). The camera and
     * what is held are put where they are, and the `onFrame` callbacks are
     * called. Returns whether the session took part in this frame: false
     * before it has started, and until there is a pose to draw from.
     */
    beforeDraw(time: number, xrFrame?: XRFrame | null): boolean;
    /**
     * For a page that runs the frame loop itself: call this every frame once
     * the scene has been drawn, while the drawing can still be read (A-Frame's
     * `tock`). Photos and recordings are taken from it.
     */
    afterDraw(time: number): void;
    private mustRunOnPage;
    private frameBegins;
    private frameEnds;
    /** Call `callback` once per frame drawn, before it is drawn. Returns a function that stops the calls. */
    onFrame(callback: (frame: ARFrame) => void): () => void;
    /** Call `callback` when the session ends (by `end()`, or the person leaving the browser's AR view). */
    onEnd(callback: () => void): () => void;
    /**
     * Call `callback` when the world starts afresh (engine: the phone was
     * turned between portrait and landscape). What was placed means nothing
     * in the new world, and nothing is held any more.
     */
    onReset(callback: () => void): () => void;
    /**
     * Call `callback(factor)` when the world is made larger or smaller about
     * its origin: on the engine, when it has measured distances with the
     * accelerometer and puts its world in metres (`units` then reads
     * 'metres'), and again whenever it measures the part of its map the
     * camera is on and finds it has come away from metres (only that part is
     * made larger or smaller then, with the camera: a part of the map seen
     * apart from it, after the picture was lost, keeps its own; and where the
     * camera came onto that part from another without a break, it is made
     * larger about the place where it did, not about the origin, so that the
     * two stay joined). Before that, where the page said how high the phone
     * is held (`phoneHeight`), when the engine has found the floor (the world
     * sized so that it lies that far below where the phone started), when it
     * finds another, and when the page changes the height. The camera,
     * the surfaces and the hit tests are in the new units from that frame on,
     * and what is held is carried along and made `factor` times larger with
     * it, so it keeps its place and size against the scene. Anything else
     * the page keeps in the world's units (a distance, a path, an object not
     * held) should be multiplied by `factor` too. A length is then right; a
     * place on a part made larger about where it joins another (the callback
     * is not told where) is off by `factor - 1` times the distance from the
     * origin to where they join, so hold what has a place. Called before
     * that frame's `onFrame` callbacks.
     */
    onRescale(callback: (factor: number) => void): () => void;
    /**
     * Call `callback` for a tap on the AR view where the page has no control
     * (WebXR; a click in the desktop preview). Where the browser does not show
     * the page over its AR view (`can.overlay` false), this is the only way a
     * person can act. A press that `Gestures` made a drag or a pinch of is no
     * tap, though the browser's AR makes a select of it too.
     */
    onSelect(callback: () => void): () => void;
    /** Call `callback` with what went wrong when an error stops the session. */
    onError(callback: (err: unknown) => void): () => void;
    /**
     * What a line of sight lands on, or null.
     *
     * With no arguments, the line the person aims with: the middle of the
     * screen on a phone; on a headset, in the browser's AR, the ray of the
     * controller or hand that last acted (the trigger pulled, the fingers
     * pinched), or the middle of the view where there is none (`pointer`).
     *
     * With `x` and `y`, the line through that point of the stage, each from 0
     * to 1 across and down (the other 0.5 where one is left out). On WebXR a
     * point other than the middle is answered from the next frame on, and
     * the browser is asked about eight such points at most at a time (one
     * more every fourth frame; one not asked about for half a second is let
     * go): a point that moves with a finger is answered only where it rests.
     */
    hitTest(x?: number, y?: number): ARHit | null;
    /**
     * Every controller and hand that points (a headset's, in the browser's
     * AR), and every look-and-pinch going on: each with its number
     * (`ARPointer.id`). Empty on a phone, on the engine and in the preview.
     */
    pointers(): ARPointer[];
    /**
     * Let something drawn in the view (a panel of the page's controls,
     * `XRPanel`; a thing that `Gestures` drags) take presses: a trigger pulled
     * or a hand pinched along a ray is offered first to what the ray meets
     * nearest, then to the rest (the latest given first), and a press one
     * takes never reaches `onSelect`. Gives a function that stops it.
     */
    takePresses(taker: ARPressTaker): () => void;
    /** How far along `ray` the nearest thing that takes presses is met, or null (`ARPressTaker.meets`). */
    metAlong(ray: ARPointer): number | null;
    /**
     * A press is offered first to what its ray meets nearest (a panel in front
     * of a thing placed, and not the thing behind it), then to the rest, the
     * latest given first.
     */
    private pressStart;
    /**
     * The line of sight through a point of the stage, each from 0 to 1 across
     * and down, in the session's world: from the camera, the way one long.
     * Null before the session runs. Unlike `hitTest`, answered at once on
     * every back end, from where the camera is drawn from in this frame.
     */
    lineOfSight(x: number, y: number): ARSightLine | null;
    /**
     * Where a point of the session's world is seen on the stage, each from 0
     * to 1 across and down (beyond that where it is outside the view); null
     * where it is behind the camera, or before the session runs.
     */
    seenAt(position: ArrayLike<number>): [number, number] | null;
    /**
     * Where the controller or hand the person aims with points, in the
     * session's world: on a headset, in the browser's AR. Null on a phone, and
     * on a headset with neither. Draw it as a ray to where `hitTest()` lands:
     * a headset's browser draws nothing of the kind for the page.
     */
    pointer(): ARPointer | null;
    /** The floors, table tops and walls found so far. */
    get surfaces(): ARSurface[];
    /**
     * Solid things in the room, as the browser's AR knows them
     * (`can.meshes`): on a Meta Quest, each piece of furniture of its room
     * setup as a box with a label, and the room's own mesh. Empty elsewhere.
     * Draw them into the depth only (`RoomOccluder`) and real things hide what
     * stands behind them.
     */
    meshes(): ARMesh[];
    /**
     * Whether a headset's room seems not to be set up: the session has run
     * for `ROOM_EMPTY_AFTER_MS` on a headset that reports surfaces or meshes,
     * and it has reported none.
     */
    get roomEmpty(): boolean;
    /**
     * Ask the browser to set the room up (`can.roomSetup`): a Meta Quest's
     * own room setup, from inside the AR view. Its browser allows this once a
     * session; call it from a press. Whether it was asked.
     */
    setUpRoom(): Promise<boolean>;
    /**
     * Keep `object`, which must be held, for the person's next visit under
     * `name` (`can.keep`: on a Meta Quest, on its persistent anchors), with
     * `data` (anything JSON can write: its words, its colour, its size). Held
     * again later (moved by the fingers or a controller, placed again), it is
     * kept where it then stands. A Quest keeps eight for a site at most.
     * Resolves to whether it was kept.
     */
    keep(object: Object3D$1, name: string, data?: unknown): Promise<boolean>;
    /** What is kept for this page, from earlier visits or this one: each thing's name and data. */
    keptThings(): ARKeptThing[];
    /**
     * Stand `object` where the thing kept as `name` stood, held on its
     * anchor: it is put there once the browser finds the anchor in the room
     * (`located`). Resolves to false where the browser no longer keeps it (in
     * another room, or its data cleared).
     */
    bringBack(object: Object3D$1, name: string): Promise<boolean>;
    /** Change what is kept with the thing kept as `name`, without moving it. */
    setKeptData(name: string, data: unknown): boolean;
    /** Forget the thing kept as `name`, its anchor with it. */
    forget(name: string): Promise<void>;
    /** The surface taken for the floor, if one has been found. */
    get floor(): ARSurface | null;
    /** Up, in the session's world: [0, 1, 0] once levelled, as near as the sensor says. */
    get up(): Vec3$2;
    /**
     * How far `position` lies above the floor, along up, in the session's
     * units (metres where `units` is 'metres'): about 0 on the floor, 0.7 or
     * so on a table top. Null until a floor has been found. Until the real
     * floor is in view, the engine may take a table top for it.
     */
    aboveFloor(position: ArrayLike<number>): number | null;
    /**
     * Keep `object` where it is now, against the world as the back end puts
     * it right (on the engine's anchors, or the browser's). Its position and
     * turn are taken for its place in the world, so it has to be in the scene
     * itself (or in a group that is at the origin, unturned). Returns whether
     * it is held.
     */
    hold(object: Object3D$1): boolean;
    /** Stop keeping `object` in place; it stays where it is. */
    release(object: Object3D$1): void;
    /** Stop keeping anything in place. */
    releaseAll(): void;
    holds(object: Object3D$1): boolean;
    /** Everything held in place. */
    get held(): Object3D$1[];
    /**
     * Whether the back end knows where `object` is against what the camera
     * sees now. On the engine it does not while it stands on a part of its map
     * that it has not tied to the part the object was placed on (after a fast
     * swing that smeared the picture): the object is drawn at a best guess and
     * put right when its surroundings are seen again.
     */
    located(object: Object3D$1): boolean;
    /** The light in the room, where the back end estimates it (WebXR, where the browser does); else null. */
    get light(): ARLight | null;
    /**
     * How fast the phone has turned over the last fifth of a second, in
     * degrees a second; null where that is not known. On the engine by the
     * gyroscope's readings (else the turn between poses); on WebXR by the
     * turn between the browser's poses; never in the desktop preview. From
     * 3 degrees for each frame the engine's tracker keeps up with a second
     * (`trackingRate`, `tooFastFor`), and on the browser's AR from 90 degrees
     * a second (`TOO_FAST_DEG_PER_S`), the picture moves further than it can
     * be followed, or is smeared too much, and `Coaching` asks the person to
     * slow down.
     */
    get turnRate(): number | null;
    /**
     * On the engine, how many frames a second its tracker keeps up with
     * lately: the frames it has tracked, counted over about a second and a
     * half (`FrameRate`), so that it does not jump from one frame to the next.
     * The fewer, the further the picture moves between two of them, and the
     * slower the phone must turn (`tooFastFor`). Null on the browser's AR and
     * in the desktop preview, and until frames covering a second have been
     * tracked. `details.fps` is the same count over the last half second.
     */
    get trackingRate(): number | null;
    /** What the engine reports about itself, for a readout; null on WebXR. */
    get details(): EngineDetails | null;
    /**
     * The camera's picture of the frame being drawn, with where the camera was
     * and its focal length and middle in the picture's pixels: what QR codes
     * and pictures are looked for in. Call it from `onFrame`. Null where the
     * page did not ask for pictures (`cameraPicture` in the options), the
     * browser's AR does not hand them over (`can.cameraPicture`), or no new
     * one came with this frame (the engine: one with each camera frame it
     * tracks). On WebXR every frame has one, and reading it costs a few
     * milliseconds: ask for one only as often as it is needed.
     */
    cameraPicture(): ARCameraPicture | null;
    /**
     * The camera's new frame, for a module that looks at it (the hands
     * module), with its lens and where the camera was: call it from `onFrame`.
     * On the engine it is the video as it is now, which is what is drawn
     * behind the scene in this frame, once a camera frame has come since the
     * last frame drawn. On the browser's AR it is the camera's picture, read
     * out (where the page asked for pictures and the browser hands them over)
     * once it is known which way up it comes. In the desktop preview, and in
     * the other frames, null.
     */
    cameraFrame(): ARCameraFrame | null;
    /**
     * A photo of the AR view: the camera's picture with the scene drawn over
     * it, as the person sees them (the page's own elements left out), taken
     * from the next frame drawn. JPEG unless asked otherwise. Refused where
     * there is none to take (`can.photo`): on WebXR the browser keeps its
     * camera picture to itself unless the page asked for camera access
     * (`capture: true`) and was given it.
     */
    photo(options?: ARPhotoOptions): Promise<Blob>;
    /**
     * Start recording the AR view as a video (as `photo`, frame by frame),
     * until `stop()` on what is returned, or the end of the session. One
     * recording at a time. Throws where none can be made (`can.video`).
     */
    record(options?: ARRecordingOptions): ARRecording;
    /** The recording being made, or null. */
    get recording(): ARRecording | null;
    private noCapture;
}

/**
 * What the A-Frame components of the AR session and of the optional modules
 * (faces) share: what they need of A-Frame, and how a scene is readied for a
 * session that moves its camera and draws in its frame loop.
 */

/** What the components need of A-Frame (the `AFRAME` the page has). */
interface AFrameLike {
    registerComponent(name: string, definition: object): unknown;
    /** The components registered so far, by name. */
    components: Record<string, unknown>;
    /** The copy of Three.js A-Frame draws with. */
    THREE: typeof ThreeModule;
}
/** An A-Frame entity, as far as the components here use it. */
interface AFrameEntity extends HTMLElement {
    object3D: Object3D$1;
    sceneEl: AFrameScene;
    hasLoaded: boolean;
    setObject3D(type: string, object: Object3D$1): void;
    removeObject3D(type: string): void;
    emit(name: string, detail?: unknown, bubbles?: boolean): void;
}
/** `<a-scene>`, as far as the components here use it. */
interface AFrameScene extends AFrameEntity {
    renderer: WebGLRenderer;
    object3D: Scene;
    /** The camera drawn from; A-Frame puts its entity on it as `el`. */
    camera: (PerspectiveCamera & {
        el?: AFrameEntity;
    }) | null;
    /** The browser's frame, while its AR draws (A-Frame keeps it here). */
    frame?: XRFrame | null;
}

/**
 * The AR session in an A-Frame scene (tried with A-Frame 1.8).
 *
 * A-Frame draws with Three.js and runs the frame loop itself, so the session
 * is made with `loop: 'page'` and driven from A-Frame's tick (before the
 * scene is drawn) and tock (after). Seven components:
 *
 * - `quar-ar`, on `<a-scene>`: makes the session from the scene's renderer,
 *   scene and camera, and drives it. The camera stands at the origin,
 *   without look-controls or wasd-controls: the session moves it.
 * - `quar-hold`, on an entity that is a child of the scene: keeps it where
 *   it is in the world while the session runs (`session.hold`).
 * - `quar-reticle`: puts its entity where the person aims (`session.hitTest`:
 *   the middle of the view on a phone, a controller's or hand's ray on a
 *   headset), lying on the surface, and hides it where nothing is hit.
 * - `quar-surfaces`: draws the floors, table tops and walls found.
 * - `quar-pointer`, on the scene: draws the ray of the controller or hand
 *   the person aims with, on a headset (`session.pointer`); nothing on a
 *   phone.
 * - `quar-room-occluder`, on the scene: on a headset whose browser reports
 *   the room's meshes (a Meta Quest with its room set up), the room's real
 *   things drawn into the depth alone, so that a real wall or couch hides
 *   what is behind it (`RoomOccluder`; `push`, in metres, 0.04 unless
 *   given). Nothing on a phone.
 * - `quar-panel`, on the scene: on a headset, the page's own controls on a
 *   panel in the view (`XRPanel`): `from`, a selector of the page's
 *   elements it is made from (`[data-xr-panel]` unless given), and `title`.
 *   Nothing on a phone, where the page is over the view.
 *
 * Register them once, before A-Frame starts the scene: from a module script,
 * before anything is awaited (A-Frame starts its scenes once the document
 * has loaded). Then wait for the session (`aframeSession`), and start it
 * from a tap.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-reticle><a-ring radius-inner="0.08" radius-outer="0.1" rotation="-90 0 0"></a-ring></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   const session = await aframeSession(document.querySelector('a-scene'));
 *   button.onclick = () => session.start(); // from a tap
 * </script>
 * ```
 */

/**
 * The session's options, for every scene with `quar-ar`. The renderer, the
 * scene and the camera are the scene's own; the stage is the scene's parent
 * element unless given (the element the AR view fills: on the engine the
 * camera's picture is put in it, behind the scene; on WebXR it is shown
 * over the browser's AR view, so it should hold the page's buttons).
 */
type AFrameSessionOptions = Partial<Omit<ARSessionOptions, 'renderer' | 'scene' | 'camera' | 'loop'>>;
/** The components' names. */
declare const AFRAME_COMPONENTS: readonly ["quar-ar", "quar-hold", "quar-reticle", "quar-surfaces", "quar-pointer", "quar-panel", "quar-room-occluder"];
/**
 * The session of a scene with `quar-ar`, once it is made (A-Frame has
 * started the scene, and the session has found which back end runs). Wait
 * for it before the tap, so that the tap can start it at once.
 */
declare function aframeSession(scene: Element): Promise<ARSession>;
/**
 * Register the components with A-Frame (`AFRAME`), with the session's
 * options for every scene that has `quar-ar` (its own attributes `prefer`,
 * `capture`, `cameraPicture` and `stage` come first). Call it once, before
 * A-Frame starts the scene; a second call changes nothing.
 */
declare function registerAFrame(aframe: AFrameLike, options?: AFrameSessionOptions): void;

/**
 * Draws the surfaces a session has found: each as its outline with a faint
 * fill, floors and table tops in one colour, walls in another.
 */

type Three$3 = typeof ThreeModule;
interface Shape {
    line: ThreeModule.LineLoop<ThreeModule.BufferGeometry, ThreeModule.LineBasicMaterial>;
    face: ThreeModule.Mesh<ThreeModule.BufferGeometry, ThreeModule.MeshBasicMaterial>;
    changed: number;
    kind: 'level' | 'floor' | 'upright';
}
interface SurfaceColours {
    /** Level surfaces that are not the floor (table tops). */
    level?: number;
    floor?: number;
    /** Walls. */
    upright?: number;
    /** How opaque the fill is, 0 to 1. */
    fill?: number;
}
/**
 * Add `group` to the scene and call `update(session.surfaces)` every few
 * frames; a surface is drawn again only when it has changed.
 *
 * Three.js is passed in (`new SurfaceOutlines(THREE)`), so that the outlines
 * are made by the same copy of it as the rest of the page's scene.
 */
declare class SurfaceOutlines {
    private readonly THREE;
    readonly group: ThreeModule.Group;
    readonly colours: {
        level: number;
        floor: number;
        upright: number;
    };
    readonly fill: number;
    /** What is drawn, by surface id. */
    readonly shapes: Map<number, Shape>;
    /** How many surfaces were drawn at the last update. */
    count: {
        level: number;
        upright: number;
    };
    /** The surface taken for the floor at the last update, if any: its id, middle and normal (which points up). */
    floor: {
        id: number;
        centre: Vec3$2;
        normal: Vec3$2;
    } | null;
    constructor(THREE: Three$3, { level, floor, upright, fill }?: SurfaceColours);
    update(surfaces: readonly ARSurface[]): void;
    /** Forget what was drawn: the world has started afresh. */
    clear(): void;
    private remove;
}

/**
 * The ray of the controller or hand the person aims with, drawn from it to
 * where it lands: on a headset, in the browser's AR, whose browser draws
 * nothing of the kind for the page. Hidden wherever there is no pointer (a
 * phone, the engine).
 */

type Three$2 = typeof ThreeModule;
/** What the ray follows: an `ARSession`, as far as it is used here. */
interface PointerSource {
    pointer(): ARPointer | null;
    hitTest(): ARHit | null;
    /** Where along a ray a panel drawn in the view is met (`ARSession.metAlong`): the ray stops there. */
    metAlong?(ray: ARPointer): number | null;
}
interface PointerRayOptions {
    /** Its colour. */
    colour?: number;
    /** How opaque it is, 0 to 1. */
    opacity?: number;
    /** How far it reaches where it lands on nothing, in the session's units. */
    reach?: number;
    /** How thick it is, in the session's units. */
    thickness?: number;
}
/**
 * Add `object` to the scene (at its origin, unturned) and call
 * `update(session)` in every frame, from `onFrame`.
 *
 * Three.js is passed in (`new PointerRay(THREE)`), so that the ray is made by
 * the same copy of it as the rest of the page's scene.
 */
declare class PointerRay {
    readonly object: ThreeModule.Group;
    private readonly beam;
    private readonly reach;
    private readonly along;
    private readonly up;
    constructor(THREE: Three$2, { colour, opacity, reach, thickness }?: PointerRayOptions);
    /** Follow the pointer the session aims with, to where `hitTest()` lands; hidden where there is none. */
    update(session: PointerSource): void;
    dispose(): void;
}

/**
 * The room's real things drawn into the depth alone, so that a real wall,
 * a real couch or a real table hides what the page has placed behind it: on
 * a headset whose browser reports the room's meshes (`ARSession.meshes()`,
 * a Meta Quest with its room set up). The room's own mesh where there is
 * one, else the boxes of its furniture and the surfaces found.
 *
 * Only on a headset, or where the browser reports the room's meshes: a
 * phone's AR finds planes that reach past the real table or wall, and
 * would hide things that are in plain view.
 *
 * Every corner is drawn a little further from the eye than it is (`push`,
 * 4 cm unless given), so that what stands on a real surface, or hangs on a
 * real wall, is not cut by the surface itself where the room's mesh is a
 * little out.
 */

type Three$1 = typeof ThreeModule;
/** What the occluder follows: an `ARSession`, as far as it is used here. */
interface RoomSource {
    meshes(): ARMesh[];
    readonly surfaces: ARSurface[];
    readonly running: boolean;
    readonly can: Pick<ARCapabilities, 'meshes' | 'worldSpace'>;
}
interface RoomOccluderOptions {
    /** How much further from the eye each corner is drawn, in the session's units (0.04). */
    push?: number;
    /**
     * What hides: the room's own mesh where there is one, else its furniture's
     * boxes and its surfaces ('room', the default); the furniture's boxes and
     * the surfaces alone ('boxes'); nothing ('none').
     */
    from?: 'room' | 'boxes' | 'none';
}
/** Drawn before everything else. */
declare const ROOM_OCCLUDER_ORDER = -100000;
/**
 * Add `object` to the scene (at its origin, unturned) and call
 * `update(session)` in every frame, from `onFrame`. Three.js is passed in
 * (`new RoomOccluder(THREE)`), so that it is made by the page's copy.
 */
declare class RoomOccluder {
    readonly object: ThreeModule.Group;
    /** Whether it hides anything: off, it draws nothing. */
    enabled: boolean;
    private readonly THREE;
    private readonly material;
    private readonly drawn;
    private readonly from;
    constructor(THREE: Three$1, { push, from }?: RoomOccluderOptions);
    /** How much further from the eye each corner is drawn. */
    get push(): number;
    set push(metres: number);
    /** How many pieces of the room it draws now. */
    get pieces(): number;
    /** Follow the room as the session reports it. */
    update(session: RoomSource): void;
    private piece;
    private meshPiece;
    private surfacePiece;
    dispose(): void;
}

/**
 * Things kept for the person's next visit: on a Meta Quest, the anchor a
 * held thing stands on is made lasting (WebXR's persistent anchors), and
 * its handle is written down on the device with what the page wants kept
 * with it (its words, its colour, its size). On the next visit the page
 * asks for it back (`ARSession.bringBack`) and the thing stands where it
 * stood, in the same room.
 *
 * The browser keeps at most eight such anchors for a site (`MOST_KEPT`, Meta's
 * own limit), forgets them in a private window and when the site's data is
 * cleared, and gives back only those of the room the headset is in.
 */

/** Where a page's kept things are written down: this, then the page's path. */
declare const KEPT_KEY_PREFIX = "quar-kept:";
/** How many anchors a Meta Quest keeps for one site at a time. */
declare const MOST_KEPT = 8;

/**
 * What a panel in the view shows: the page's own controls and words, read
 * from the page as it stands (`readPanel`). Nothing is copied: each item
 * keeps the element it was read from, and a press on the panel is handed
 * back to that element (`activate`, `slideTo`, `slideEnd`), so the panel
 * never disagrees with the page.
 *
 * What is read, from the elements a page marks (in document order):
 * - buttons (`button`, `[role="button"]`): a row of buttons, side by side
 *   while they share a parent; `.btn-primary` drawn as the main action, a
 *   button with `aria-pressed` as one that stays down;
 * - checkboxes and switches (`input[type="checkbox"]`, `[role="switch"]`):
 *   a switch with its label;
 * - radios of one name, and `select`: a row of choices, with the caption of
 *   their `fieldset`'s `legend` or their group's `aria-label`;
 * - sliders (`input[type="range"]`): its label and the words of its
 *   `output` (else its value), over a track to slide along;
 * - a description list (`dl`): its terms and values, as readings;
 * - anything else with no control in it: its words. The page's hint (an
 *   element with `aria-live`, `role="status"`, `data-coaching` or the class
 *   `hint`) is drawn as a note, larger.
 *
 * Left out: whatever is not shown on the page (hidden, `display: none`),
 * anything inside `[data-xr-panel="skip"]`, links (which would take the
 * page away from its AR view), text fields (a headset has no keyboard for
 * a page in its AR view), labels and outputs (read with their controls).
 */
/** One button of a row. */
interface PanelButton {
    el: HTMLElement;
    label: string;
    disabled: boolean;
    /** The page's main action (`.btn-primary`). */
    primary: boolean;
    /** Where it stays down (`aria-pressed`): whether it is down now. */
    pressed: boolean | null;
}
/** One choice of a row of choices: a radio, or an option of a `select`. */
interface PanelOption {
    /** The radio, or the `select` the option is of. */
    el: HTMLElement;
    /** The option's value, for a `select`. */
    value: string | null;
    label: string;
    on: boolean;
    disabled: boolean;
}
type PanelItem = {
    kind: 'text';
    el: Element;
    text: string;
    note: boolean;
    warning: boolean;
} | {
    kind: 'readings';
    el: Element;
    pairs: Array<[string, string]>;
} | {
    kind: 'buttons';
    caption: string | null;
    buttons: PanelButton[];
} | {
    kind: 'toggle';
    el: HTMLElement;
    label: string;
    on: boolean;
    disabled: boolean;
} | {
    kind: 'choice';
    caption: string | null;
    options: PanelOption[];
} | {
    kind: 'slider';
    el: HTMLInputElement;
    label: string;
    text: string;
    share: number;
    disabled: boolean;
};
/** Words as they read: runs of white space made one space, trimmed. */
declare function wordsOf(text: string | null | undefined): string;
/**
 * Whether `el` is shown on the page: not hidden, nor inside anything hidden
 * (by the attribute, by `display: none` or by `visibility: hidden`).
 */
declare function shown(el: Element): boolean;
/** What a control is called: its `aria-label`, its labels' words, or its own. */
declare function nameOf(el: Element): string;
/**
 * Read what a panel shows from `roots`, the page's elements it is made
 * from, in the order they stand in the page. A root inside another is read
 * once, with the outer one.
 */
declare function readPanel(roots: Iterable<Element>): PanelItem[];
/** A short account of `items`, which changes whenever what they show does. */
declare function signatureOf(items: PanelItem[]): string;
/** Press a button, a switch, a checkbox or a radio, as a click on the page would. */
declare function activate(el: HTMLElement): void;
/** Choose `value` of a `select`, as the person choosing it on the page would. */
declare function choose(el: HTMLSelectElement, value: string): void;
/** Move a slider to `share` of its way (0 to 1), to its step, telling the page as a drag would (`input`). */
declare function slideTo(el: HTMLInputElement, share: number): boolean;
/** A slide has ended: the page hears `change`, as when a finger lets go of the slider. */
declare function slideEnd(el: HTMLInputElement): void;

/**
 * The page's own controls on a panel inside a headset's view (`XRPanel`).
 *
 * A headset's browser shows nothing of the page over its AR view: the
 * buttons, the readout and the hint stay on the flat page, out of sight.
 * The panel reads them from the page (`readPanel`) several times a second,
 * draws them on a canvas laid on a plane in the room, and hands every press
 * back to the control it came from: a click, a choice, a slider moved. The
 * page needs no second set of controls, and the two never disagree.
 *
 * Where it stands: at arm's length ahead and a little below the eyes, facing
 * them. It follows lazily: it stays where it is while the person looks
 * about, and comes round once they have turned away from it (by
 * `FOLLOW_AFTER_DEG`) or walked off. "Pin here" leaves it where it is in the
 * room; "Follow me" lets it follow again. "Fold" leaves only its header and
 * the page's hint.
 *
 * How it is pressed: a controller's trigger or a hand's pinch along a ray
 * that meets it, the press offered to it before the page hears a select
 * (`ARSession.takePresses`), so that a press on the panel never places
 * anything behind it. A button acts when let go over it, as a click does;
 * a slider follows the ray while held. A dot shows where each ray meets it.
 *
 * Shown only where the person points at things in the room
 * (`can.worldSpace`: a headset in the browser's AR), and only while the
 * session runs. On a phone, the page's own controls are over the view.
 */

type Three = typeof ThreeModule;
/** What the panel needs of the session (an `ARSession`). */
interface PanelSession {
    readonly running: boolean;
    readonly can: ARCapabilities;
    readonly stage: HTMLElement;
    onFrame(callback: (frame: {
        time: number;
        delta: number;
    }) => void): () => void;
    /** Called when the session ends (no frames come after it). */
    onEnd?(callback: () => void): () => void;
    pointers(): ARPointer[];
    takePresses(taker: ARPressTaker): () => void;
    lineOfSight(x: number, y: number): ARSightLine | null;
}
interface XRPanelOptions {
    /**
     * What it is made from: elements, or a selector of the page's elements
     * (the page's controls, its hint, its readings), read in the order they
     * stand in the page. `[data-xr-panel]` unless given.
     */
    from?: string | Iterable<Element>;
    /** Its heading: the page's `h1` (else its title) unless given. */
    title?: string;
    /** How far ahead of the eyes it stands, in metres. */
    distance?: number;
    /** How far below the eyes, in metres. */
    below?: number;
    /** How often the page is read again, in milliseconds. */
    readEvery?: number;
}
/** Turned this far from it, the person has the panel come round. */
declare const FOLLOW_AFTER_DEG = 40;
declare class XRPanel implements ARPressTaker {
    /** Add this to the scene (at its origin, unturned): the panel and the dots where rays meet it. */
    readonly object: ThreeModule.Group;
    private readonly THREE;
    private readonly session;
    private readonly options;
    private readonly mesh;
    private readonly dots;
    private readonly canvas;
    private readonly context;
    private texture;
    private items;
    private layout;
    private signature;
    private lastRead;
    private drawn;
    private placed;
    private following;
    private pinnedHere;
    private foldedUp;
    private hovered;
    private presses;
    private readonly stops;
    private readonly inverse;
    private readonly local;
    private readonly temp;
    constructor(THREE: Three, session: PanelSession, options?: XRPanelOptions);
    /** Whether it is shown now. */
    get shown(): boolean;
    /** Hidden, and placed afresh the next time it is shown; presses go with it. */
    private hide;
    /** Whether it is left where it is in the room. */
    get pinned(): boolean;
    set pinned(pinned: boolean);
    /** Whether it is folded down to its header and the page's hint. */
    get folded(): boolean;
    set folded(folded: boolean);
    /** What it shows now, as read from the page. */
    get shows(): readonly PanelItem[];
    /** Its size in metres, as drawn now: [width, height]. */
    get size(): [number, number];
    /** Bring it to where it goes ahead of the eyes now, at once (and let it follow again if pinned). */
    bringHere(): void;
    /** Read the page again at the next frame, without waiting. */
    refresh(): void;
    /**
     * Where the middle of one of its controls is in the session's world, by
     * what it shows ("Pin here", a button's or an option's words), or by the
     * page's element (a slider at `share` along it, 0.5 unless given); null
     * where it shows none such. For a look from the console, and for tests.
     */
    placeOf(control: string | Element, share?: number): [number, number, number] | null;
    /**
     * Where a ray crosses its plane: the distance along the ray in the
     * session's units, and the point in its pixels (outside it too); null
     * where the ray runs along the plane or away from it.
     */
    private crossing;
    /** Where a ray meets it, as `crossing` says; null where it passes it by. */
    private meeting;
    meets(ray: ARPointer): number | null;
    pressStart(ray: ARPointer): boolean;
    pressEnd(id: number, ray: ARPointer | null, completed: boolean): void;
    private act;
    /** Each frame: shown or not, the page read again, the pointers followed, drawn, and brought round. */
    private update;
    private roots;
    private title;
    /** The dots where rays meet it, and which parts they are over. */
    private follow;
    /** Stood ahead of the eyes, at once the first time, then lazily (or not at all, pinned). */
    private place;
    /** Draw the panel again where anything it shows has changed. */
    private draw;
    /** What the pointers do to its look: what is pressed and what is pointed at. */
    private stateKey;
    private indexOf;
    private paint;
    /** Stop taking presses and following frames, and let go of what it drew with. */
    dispose(): void;
}

/**
 * Where everything on a panel goes (`layOut`): its items (`readPanel`) set
 * out down a page of a fixed width, in the panel's own pixels, with what
 * each pressable part does. Measuring text is handed in, so that this
 * holds no canvas and can be tested anywhere.
 */

/** The panel's pixels to a metre: 960 across makes it 40 cm wide. */
declare const PANEL_PX_PER_M = 2400;
/** Its width, in its pixels. */
declare const PANEL_WIDTH = 960;
interface PanelBox {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** What a pressable part of the panel does. */
type PanelTarget = {
    kind: 'button';
    el: HTMLElement;
} | {
    kind: 'option';
    el: HTMLElement;
    value: string | null;
} | {
    kind: 'slider';
    el: HTMLInputElement;
    track: PanelBox;
} | {
    kind: 'pin';
} | {
    kind: 'fold';
};
/** Whether two targets are the same control. */
declare function sameTarget(a: PanelTarget | null, b: PanelTarget | null): boolean;
/** What is drawn. Boxes and points are in the panel's pixels, from its top left. */
type PanelDraw = {
    kind: 'back';
    box: PanelBox;
} | {
    kind: 'text';
    x: number;
    y: number;
    text: string;
    font: string;
    colour: string;
    align: 'left' | 'right' | 'center';
} | {
    kind: 'bar';
    box: PanelBox;
    colour: string;
} | {
    kind: 'rule';
    box: PanelBox;
} | {
    kind: 'button';
    box: PanelBox;
    target: PanelTarget;
    label: string;
    font: string;
    primary: boolean;
    on: boolean;
    disabled: boolean;
} | {
    kind: 'switch';
    box: PanelBox;
    target: PanelTarget;
    on: boolean;
    disabled: boolean;
} | {
    kind: 'track';
    box: PanelBox;
    target: PanelTarget;
    share: number;
    disabled: boolean;
};
interface PanelLayout {
    width: number;
    height: number;
    draws: PanelDraw[];
    /** The pressable parts, each with what it does. */
    hits: Array<{
        box: PanelBox;
        target: PanelTarget;
    }>;
}
/** How wide `text` is in `font`, in the panel's pixels. */
type Measure = (text: string, font: string) => number;
/** `text` in lines no wider than `width` (at most `most` of them, the last cut short with an ellipsis). */
declare function wrap(text: string, fontName: string, width: number, measure: Measure, most?: number): string[];
/** `text` cut short, with an ellipsis, to no wider than `width`. */
declare function cut(text: string, fontName: string, width: number, measure: Measure): string;
interface LayOutOptions {
    title: string;
    /** Left where it is in the room, not following the person. */
    pinned: boolean;
    /** Folded down to its header and its notes. */
    folded: boolean;
    width?: number;
}
/** Lay out `items` on a panel. */
declare function layOut(items: PanelItem[], measure: Measure, { title, pinned, folded, width }: LayOutOptions): PanelLayout;
/** The pressable part at `x`, `y` of the panel's pixels, the topmost first; null where there is none. */
declare function targetAt(layout: PanelLayout, x: number, y: number): PanelTarget | null;
/** Where along a slider's track `x` lies, 0 to 1. */
declare function shareAlong(track: PanelBox, x: number): number;

/**
 * What the gestures helper (`Gestures`) tells the rest of the session.
 * Internal: pages use `Gestures`.
 *
 * - A tap on the view is a select (`onSelect`); a press that became a drag
 *   or a pinch is not. On the browser's AR the page is shown over the view
 *   and its pointer events come as they do anywhere, but the browser also
 *   makes a "select" of the touch once it ends, whatever the finger did
 *   meanwhile, and it may come just before the page hears the finger lift
 *   or a little after. The session offers each select to the gate: while
 *   fingers are on the thing it waits, and is let through if they made a
 *   tap of it, dropped if a drag or a pinch; for `GESTURE_QUIET_MS` after a
 *   drag or a pinch, a select is taken for its end and dropped too.
 * - A press the helper takes (on the thing it moves) is not the desktop
 *   preview's to turn the view with, nor a wheel turn over it to walk with.
 */
/** How long after a gesture's fingers lift a select is still taken for its end, in milliseconds. */
declare const GESTURE_QUIET_MS = 400;
/** A press (or a wheel turn) that the gestures helper has taken for itself. */
declare function takeEvent(event: Event): void;
/** Whether the gestures helper took `event` (it sees events first: it listens as they come down). */
declare function eventTaken(event: Event): boolean;

/**
 * Moving, turning and sizing what was placed, with the fingers.
 *
 * - **One finger on the thing** drags it along what it stands on: the
 *   session's hit test where the finger is, on the same kind of surface
 *   (level for something standing, upright for something hung); where that
 *   says nothing, a surface found there; failing both, the plane it stood
 *   on, continued. Something standing slides on along its own plane over
 *   places found a little higher or lower (`SAME_LEVEL`), and steps up or
 *   down only where the difference is clear.
 * - **Two fingers anywhere on the view** turn it (about up, or about the
 *   wall's normal for something hung: clockwise on the screen is clockwise
 *   as seen) and, pinched, make it smaller or larger about its origin, which
 *   should be its base.
 * - **With a mouse** (the desktop preview): a drag that starts on the thing
 *   moves it, and one that starts elsewhere still turns the view; Shift and
 *   a drag on it turns it (a drag across the whole view is a whole turn);
 *   the wheel over it, or a trackpad's pinch anywhere on the view, sizes it.
 *
 * Sizes are shares of the thing's real size. Where the session knows sizes
 * (`scaleFrom` 'metres', or on the engine 'height': by how high the phone is
 * held) 1 is its real size; before that, on the engine, it is a guess, and
 * `sizeFrom` says so. A pinch that passes real size stops at it for a while
 * (`SIZE_CATCH`); a pinch goes no smaller than `SIZE_LEAST` and no larger
 * than `SIZE_MOST`. The share chosen outlives a change of the world's units
 * (`onRescale`): a thing pinched to half its guessed size before the engine
 * knew sizes is half its real size afterwards, and grows or shrinks into it
 * over `GROW_MS` rather than jumping (option `grow`).
 *
 * - **A headset's controller** (or a hand, in the browser's AR on a headset,
 *   where no page lies over the view): its trigger held on the thing drags
 *   it along what its ray lands on, as one finger does, the thing keeping
 *   where it was grabbed under the ray (`ARSession.takePresses`: such a
 *   press never reaches `onSelect`). Turning and sizing there are the
 *   buttons' (below), on the panel in the view (`XRPanel`).
 * - **Buttons of the page's own** can do what two fingers do, for those who
 *   cannot pinch or twist: `sizeBy` a step (stopping at real size on the
 *   way, as a pinch does) and `turnBy` some degrees. To move it without a
 *   drag, a page takes it up (`drop`) and places it again where the person
 *   points.
 *
 * A tap stays a tap (`onSelect`). A press that became a drag or a pinch
 * never reaches `onSelect`, on any back end (`gate.ts`). The page's own
 * controls (buttons, links, fields, `[data-xr-ui]`) are left alone.
 *
 * What is moved stays held (`hold`): let go while fingers turn or move it,
 * and held again where it is left (a new anchor on the engine, the
 * browser's own on WebXR).
 *
 * Nothing here imports Three.js: the thing's position, turn and scale are
 * set through its own methods, and the camera is the session's.
 */

/** A tap: a press that moves less than this many pixels, and lifts within this long. As the preview's click. */
declare const TAP_PX = 6;
declare const TAP_MS = 500;
/**
 * How small and how large a pinch makes a thing, as shares of its real
 * size: a tenth and ten times. Smaller, most things are smaller than a
 * fingertip on the screen at arm's length, and can be neither seen nor
 * taken again; larger, they are larger than a room, and the camera ends up
 * inside them.
 */
declare const SIZE_LEAST = 0.1;
declare const SIZE_MOST = 10;
/**
 * How far a pinch passing real size goes on before the size leaves it: 7%
 * of the fingers' distance either way (as a natural logarithm). Enough to
 * feel, and to stop at on purpose; little enough not to hold up a pinch.
 */
declare const SIZE_CATCH: number;
/**
 * Two fingers turn the thing only once they have turned this much (in
 * degrees), and size it only once their distance has changed this much (as
 * a natural logarithm: 4%): a pinch does not turn it, nor a twist size it.
 */
declare const TWIST_DEAD_DEG = 5;
declare const PINCH_DEAD: number;
/** How far round the thing, on the screen, a press still takes it, in pixels. */
declare const GRAB_MARGIN_PX = 24;
/** A controller's ray takes the thing within this angle of its box (degrees): a pointer held out at arm's length shakes. */
declare const GRAB_MARGIN_DEG = 1.5;

/** What the helper asks of the session (`ARSession` has it all). */
interface GestureSession {
    readonly backend: ARBackendName;
    readonly running: boolean;
    readonly scaleFrom: ARScaleFrom;
    readonly up: Vec3$2;
    readonly surfaces: ARSurface[];
    readonly stage: HTMLElement;
    hitTest(x?: number, y?: number): ARHit | null;
    lineOfSight(x: number, y: number): ARSightLine | null;
    seenAt(position: ArrayLike<number>): [number, number] | null;
    hold(object: Object3D$1): boolean;
    release(object: Object3D$1): void;
    holds(object: Object3D$1): boolean;
    onFrame(callback: (frame: ARFrame) => void): () => void;
    onRescale(callback: (factor: number) => void): () => void;
    onReset(callback: () => void): () => void;
    onEnd(callback: () => void): () => void;
    /** A headset's controllers and hands (`ARSession.pointers`): without them, only fingers and the mouse. */
    pointers?(): ARPointer[];
    /** The one aimed with (`ARSession.pointer`). */
    pointer?(): ARPointer | null;
    /** Presses along a pointer's ray offered first to what takes them (`ARSession.takePresses`). */
    takePresses?(taker: ARPressTaker): () => void;
}
interface GestureOptions {
    /**
     * What things stand on: 'level' (a floor, a table top; turned about up)
     * or 'upright' (hung on a wall, their +Z out of it; turned about the
     * wall's normal, and turned to face another wall they are dragged onto).
     */
    on?: 'level' | 'upright';
    /** The thing's scale at its real size, where sizes are known: 1 unless given. */
    realScale?: number;
    /**
     * Its scale at what is taken for its real size while sizes are guessed
     * (the engine, before it knows them): unless given, the scale it has when
     * it is taken. A function is asked each time a thing is taken.
     */
    guessScale?: number | (() => number);
    /** The smallest and largest share of its real size a pinch makes it (`SIZE_LEAST`, `SIZE_MOST`). */
    least?: number;
    most?: number;
    /** How far its origin stands off what it is moved onto, along the surface's normal (0: on it). */
    gap?: number;
    /**
     * How long, in milliseconds, it takes to grow or shrink into its new size
     * when the world's units change under it (`onRescale`), eased: `GROW_MS`
     * unless given, 0 for at once. At once where less motion is asked for, and
     * while fingers have it.
     */
    grow?: number;
}
/**
 * How large a thing is, as a box in its own axes and units before its
 * scale (`Gestures.take`, `Gestures.measure`): what a press must meet to
 * take it.
 */
interface ThingBox {
    min: Vec3$2;
    max: Vec3$2;
}
/** What fingers did: moved it (one finger, a mouse drag), turned and sized it (two), turned it (Shift and a drag, `turnBy`), sized it (the wheel, `setShare`, `sizeBy`). */
type GestureKind = 'move' | 'pinch' | 'turn' | 'size';
/** What sizes go by: metres; the phone's height (the engine, until it has measured distances); or a guess. */
type GestureSizeFrom = 'metres' | 'height' | 'guess';
interface GestureChange {
    /** 'start': fingers took the thing; 'change': it moved, turned or changed size; 'end': it was let go, and is held where it is. */
    phase: 'start' | 'change' | 'end';
    kind: GestureKind;
    object: Object3D$1;
    /** Its size as a share of its real size (1: its real size). */
    share: number;
    /** Whether it is at its real size: a pinch passing it stops there for a while. */
    caught: boolean;
    sizeFrom: GestureSizeFrom;
    /**
     * For a move: what its new place was found on, 'surface' (a hit test or
     * a surface found) or 'plane' (the plane it stood on, continued); null
     * where nothing was in reach (it stayed), and for the other kinds.
     */
    along: 'surface' | 'plane' | null;
}
/** Whether a press that moved `moved` pixels and lifted after `ms` milliseconds is a tap. */
declare function isTap(moved: number, ms: number): boolean;
/** The turn from the angle `from` to the angle `to`, the short way round (radians, -pi to pi). */
declare function turnBetween(from: number, to: number): number;
/** From one finger to the other on the screen: the angle (radians, clockwise, since the screen's y goes down) and the distance. */
declare function between(a: {
    x: number;
    y: number;
}, b: {
    x: number;
    y: number;
}): {
    angle: number;
    distance: number;
};
/**
 * The share of real size that `start` becomes when sized by `ratio` (how
 * many times further apart the fingers are than when the pinch began). The
 * pinch is followed on a scale with a stretch `hold` long either side of
 * real size, all of which is real size: a pinch passing it stops there until
 * it has gone `hold` further, then goes on from it without a jump. The share
 * is kept between `least` and `most`.
 */
declare function sizedShare(start: number, ratio: number, { least, most, hold }?: {
    least?: number;
    most?: number;
    hold?: number;
}): {
    share: number;
    caught: boolean;
};
/**
 * One finger moves it, two turn and size it; in the desktop preview a mouse
 * does the same. Make one for the session (before or after it starts), and
 * `take` what was placed.
 *
 * @example
 * ```typescript
 * const gestures = new Gestures(session);
 * session.hold(chair);
 * gestures.take(chair);
 * gestures.onGesture((change) => {
 *   hint.textContent = change.caught ? 'Real size' : `${Math.round(change.share * 100)}% of its real size`;
 * });
 * realSize.onclick = () => gestures.setShare(1);
 * // The same without a pinch or a twist: a step for each press.
 * larger.onclick = () => gestures.sizeBy(1.25);
 * turnLeft.onclick = () => gestures.turnBy(15);
 * ```
 */
declare class Gestures {
    private readonly session;
    private thing;
    private chosen;
    private guess;
    /** The thing's box, in its own axes before its scale: what a press must meet to take it. */
    private box;
    private readonly fingers;
    /** The first finger's press, where it went down on the thing. */
    private press;
    private gesture;
    /** Its size changing to the one chosen in new units: scales from and to, when it began, and the scale last set. */
    private growing;
    /** Whether the session's selects are held back until the fingers lift, and whether what they did was a tap. */
    private holdingSelects;
    private tapped;
    private readonly listeners;
    private readonly stops;
    private readonly touchAction;
    private readonly options;
    constructor(session: GestureSession, options?: GestureOptions);
    /** What the fingers move, turn and size: one thing at a time. */
    get object(): Object3D$1 | null;
    /** The gesture in progress, or null. */
    get active(): GestureKind | null;
    /** Its size as a share of its real size (1: its real size; while `sizeFrom` is 'guess', of what is taken for it). */
    get share(): number;
    /** Whether it is at its real size. */
    get caught(): boolean;
    /** What sizes go by now: 'metres', 'height' (the engine, by how high the phone is held) or 'guess'. */
    get sizeFrom(): GestureSizeFrom;
    /**
     * Take `object` to be moved, turned and sized (the one taken before is
     * let go, and stays where it is). It must stand in the scene itself, its
     * origin at its base (its back, for something hung), as for `hold`; it is
     * held if it is not yet. Its share is worked out from its scale as it is.
     * `box`, if given, is how large it is, as `measure` takes it.
     */
    take(object: Object3D$1, box?: ThingBox): void;
    /** Let go of the thing taken: it stays where it is, held as it is (at its new size, if it was growing into it). */
    drop(): void;
    /** Make it `share` times its real size (1: its real size), about its origin, within the limits. */
    setShare(share: number): void;
    /**
     * Make it `ratio` times larger (below 1, smaller) about its origin, within
     * the limits: a step, for a button that does what a pinch does. A step
     * that would pass its real size stops at it, as a pinch does, and the next
     * goes on from it. The page is told as for `setShare` (`kind` 'size').
     */
    sizeBy(ratio: number): void;
    /**
     * Turn it by `degrees` about up (about the wall's normal, for something
     * hung), as seen from where the camera is: anticlockwise for a positive
     * angle, clockwise for a negative one. For a button that does what two
     * fingers' twist does. It is held again as it now is, and the page is told
     * (`kind` 'turn').
     */
    turnBy(degrees: number): void;
    /**
     * Measure the thing again, for what a press must meet (after its model
     * was changed, say). Done when it is taken.
     *
     * Given `box` (in the thing's own axes and units, before its scale), that
     * is how large it is: for a page that knows better, such as one that has
     * left a splat's stray splats out. Otherwise its meshes are measured, and
     * anything in it that says how large it is (`getBoundingBox()`, as
     * Spark's `SplatMesh` does, by the middles of its splats).
     */
    measure(box?: ThingBox): void;
    /** Call `callback` when a gesture starts, changes the thing, and ends. Returns a function that stops the calls. */
    onGesture(callback: (change: GestureChange) => void): () => void;
    /** Stop: the stage is the page's again, and the session's callbacks are let go. */
    detach(): void;
    /** The scale at which the thing is the size it is taken to be at a share of 1. */
    private base;
    private applyShare;
    private tell;
    /** A point of the stage, 0 to 1 across and down, from the page's coordinates. */
    private fraction;
    /** Whether a press at the point (`x`, `y`) of the stage is on the thing (or within `GRAB_MARGIN_PX` of it). */
    private onTheThing;
    /** The way out of what the thing stands on: up for something standing, its +Z for something hung. */
    private normalOfThing;
    /** The axis to turn about, pointing at the camera. */
    private axisTowards;
    /** Whether a surface of this kind and facing is one the thing may stand on. */
    private fits;
    private readonly noZoom;
    private readonly down;
    private readonly moved;
    private readonly up;
    private readonly wheel;
    private holdSelects;
    private freeSelects;
    /** Let go of the thing while fingers have it: the session would put it back where its anchor is with every frame. */
    private loosen;
    private beginMove;
    private beginTurn;
    private turned;
    private beginPinch;
    private pinched;
    /**
     * Where the finger (and the base, as it was seen from it) now points the
     * thing should stand; or, held by a controller's trigger, where its ray
     * lands (the base kept where it was from the place the ray grabbed).
     */
    private follow;
    /**
     * The session's hit test along a controller's ray, where that pointer is
     * the one aimed with and the hit lies on its ray (while the ray meets a
     * panel in the view, the session gives where it last aimed in the room).
     */
    private aimedAlong;
    /** What a line of sight (or a controller's ray) lands on that the thing could stand on, within reach; `hit` is the session's hit test along it, where there is one. */
    private landingAlong;
    /**
     * For something standing: a landing within `SAME_LEVEL` of its distance
     * above or below the plane it stands on is taken on that plane, where the
     * line of sight meets it, so that it slides on rather than stepping up and
     * down with every place found a little higher or lower.
     */
    private sameLevel;
    /** What the session offers a headset's presses to: the thing, under a controller's ray. */
    private readonly presses;
    /**
     * How far along a controller's ray the thing is met (within
     * `GRAB_MARGIN_DEG`), or null; null too while something moves it, and
     * where the ray starts inside it: a controller held within a thing (a
     * person standing in a virtual armchair beside them) points past it, at
     * whatever else is there, such as the panel in the view.
     */
    private metBy;
    /** A trigger pulled with the ray on the thing: it is dragged where the ray lands until the trigger is let go. */
    private rayPressStart;
    private frame;
    /** The gesture in progress ends: the thing is held where it is (unless `hold` is false: the world has gone). */
    private end;
    /** Whatever fingers were doing stops, and the session's selects are free again. */
    private cancel;
    private rescaled;
    /** A step of growing into its new size, each frame drawn: eased, and even on a log scale. */
    private grow;
    /** Growing into its new size ends there at once. */
    private grown;
}

/**
 * What of a press is the page's own: one on its buttons, links and fields,
 * which the view leaves alone (it neither turns, nor places, nor drags).
 */
/** Whether a press on `target` is the page's own (a button, a link, a field, anything inside `[data-xr-ui]`). */
declare function isThePages(target: EventTarget | null): boolean;

/**
 * Coaching: what the person holding the phone should do next, from how the
 * session stands.
 *
 * One piece of advice at a time, the most pressing first: a picture smeared
 * by a phone turning too fast shows nothing at all, the tracker needs
 * something to hold on to before anything placed can be found again, a map
 * before surfaces, and surfaces before distances are worth measuring. Advice
 * is shown only once it has been wanted for a moment, and stays a moment
 * once shown, so that it neither flickers nor lingers.
 */

/**
 * What coaching can ask for.
 * - `tooFast`: the phone turns faster than the picture can be followed,
 *   held for a fifth of a second: on the engine 3 degrees for each frame it
 *   keeps up with a second (`tooFastFor`), at most 90 degrees a second; on
 *   the browser's AR, 90 (`TOO_FAST_DEG_PER_S`). Asked first: whatever
 *   else the tracker lacks, a picture smeared by the motion, or moved
 *   further than the tracker follows it, is the cause, and pointing it
 *   elsewhere would not help.
 * - `detail`: the tracker has too little to hold on to (a plain wall, the
 *   dark, a hand over the lens).
 * - `slowly`: the browser's AR has not found its footing yet.
 * - `lookBack`: something placed is not located now. On the engine, the
 *   tracker stands on a part of its map that it has not tied to the part the
 *   thing was placed on (after the picture was lost, or a swing smeared
 *   it); on WebXR, the browser has lost the thing's anchor.
 * - `depth`: the engine has no map yet. One camera sees depth only once it
 *   has moved, so it takes a little travel to begin one.
 * - `surfaces`: the page places things on a kind of surface, and none of
 *   that kind has been found yet.
 * - `room`: in its place on a headset whose room seems not to be set up
 *   (`ARSession.roomEmpty`: nothing reported in its first four seconds),
 *   so that it will report no floor, table or wall, however it is aimed.
 * - `metres`: the engine waits for the phone to be moved side to side, to
 *   measure distances with the accelerometer, or is measuring them.
 */
type CoachingTopic = 'tooFast' | 'detail' | 'slowly' | 'lookBack' | 'depth' | 'surfaces' | 'room' | 'metres';
/** One piece of advice. */
interface CoachingAdvice {
    topic: CoachingTopic;
    /** What to do, as a sentence for the person. */
    words: string;
    /** How far it has come, 0 to 1, where that is known (distances being measured); else null. */
    progress: number | null;
}
/** What a page wants coaching to ask for, besides what the tracker needs. */
interface CoachingOptions {
    /**
     * The kind of surface the page places things on: level ones (floors,
     * table tops), upright ones (walls) or any. Until one of that kind is
     * found, the person is asked to look for one. None by default.
     */
    surfaces?: 'level' | 'upright' | 'any' | null;
    /**
     * Whether the page wants distances in metres. On the engine the person is
     * then asked to move the phone side to side until they are measured. Off
     * by default.
     */
    metres?: boolean;
    /** Ask for a little travel while the engine has no map. On by default. */
    depth?: boolean;
    /** The page's own words for a topic, in place of the usual ones. */
    words?: Partial<Record<CoachingTopic, string>>;
}
/** What coaching goes by: a session as it stands (`coachingState`). */
interface CoachingState {
    backend: ARBackendName;
    tracking: ARTrackingState;
    /** Points in the engine's map; null on WebXR (the browser maps by itself). */
    mapPoints: number | null;
    /** Things held in place, and how many of them are not located now. */
    held: number;
    unlocated: number;
    /**
     * Whether the back end reports surfaces at all (the browser's AR may not
     * hand them out, and hit tests then land on walls none of which is
     * reported), and those found: level ones and upright ones.
     */
    surfacesReported: boolean;
    level: number;
    upright: number;
    units: 'metres' | 'assumed';
    /** On the engine: what the measure of distances waits for ('' while it measures); '' elsewhere. */
    metresWaitingFor: string;
    /** How far the measure of distances has come, 0 to 1. */
    metresProgress: number;
    /**
     * How fast the phone has turned over the last fifth of a second, in
     * degrees a second (`ARSession.turnRate`), or null where that is not
     * known.
     */
    turnRate: number | null;
    /**
     * On the engine, how many frames a second its tracker keeps up with
     * lately (`ARSession.trackingRate`), which says how fast is too fast; null
     * (or left out) where that is not known, and on the browser's AR, where
     * too fast is 90 degrees a second whatever this says.
     */
    trackingRate?: number | null;
    /**
     * Whether the view is a headset's (`ARCapabilities.worldSpace`): it is
     * aimed with a controller or a hand, and its own tracking follows a turn
     * of the head, so that coaching never asks to slow down there, and speaks
     * of looking and pointing rather than of a phone. False where left out.
     */
    worldSpace?: boolean;
    /**
     * A headset aimed by looking and pinching, with no controller: the made-up
     * room in VR (Apple Vision Pro's way). Coaching then speaks of looking
     * rather than of pointing a controller. False where left out.
     */
    gaze?: boolean;
    /** A headset whose room seems not to be set up (`ARSession.roomEmpty`). False where left out. */
    roomEmpty?: boolean;
}
/** What coaching reads of a session. An `ARSession` has all of it. */
interface CoachedSession {
    readonly running: boolean;
    readonly backend: ARBackendName;
    readonly tracking: ARTrackingState;
    readonly can: Pick<ARCapabilities, 'surfaces'> & Partial<Pick<ARCapabilities, 'worldSpace'>>;
    readonly details: Pick<EngineDetails, 'mapPoints' | 'metresWaitingFor' | 'metresProgress'> | null;
    readonly units: 'metres' | 'assumed';
    readonly surfaces: ReadonlyArray<Pick<ARSurface, 'upright'>>;
    readonly held: readonly Object3D$1[];
    located(object: Object3D$1): boolean;
    /** How fast the phone turns (`ARSession.turnRate`); without it, coaching never asks to slow down. */
    readonly turnRate?: number | null;
    /** The frames a second the engine's tracker keeps up with (`ARSession.trackingRate`); without it, too fast is 90 degrees a second. */
    readonly trackingRate?: number | null;
    /** A headset's room seems not to be set up (`ARSession.roomEmpty`); without it, never. */
    readonly roomEmpty?: boolean;
    /** The controller or hand aimed with (`ARSession.pointer`): in VR without one, coaching speaks of looking. */
    pointer?(): ARPointer | null;
}
/** The usual words for each topic. */
declare const COACHING_WORDS: Readonly<Record<CoachingTopic, string>>;
/**
 * The usual words on a headset (`CoachingState.worldSpace`), where nothing
 * is held in the hand but a controller: for the topics that can come up
 * there (never `tooFast`; `depth` and `metres` are the engine's).
 */
declare const HEADSET_COACHING_WORDS: Readonly<Partial<Record<CoachingTopic, string>>>;
/**
 * How long each topic must have been wanted, without a break, before it is
 * shown (ms). A moment of few points is no reason to speak; a map takes the
 * tracker a moment of looking even when the phone moves; the browser's AR
 * takes a moment to start.
 */
declare const COACHING_SETTLE_MS: Readonly<Record<CoachingTopic, number>>;
/** Advice once shown stays at least this long (ms)... */
declare const COACHING_SHOWN_AT_LEAST_MS = 2000;
/**
 * ...and until it has not been wanted for this long (ms), unless other
 * advice has settled: from the first update that no longer wanted it, so
 * that a page held up between two updates is not taken for time unwanted.
 */
declare const COACHING_GONE_AFTER_MS = 700;
/** A session as coaching sees it. */
declare function coachingState(session: CoachedSession): CoachingState;
/** What the advice to slow down goes by, besides the turn rate. */
interface SlowDownOptions {
    /**
     * How many frames a second the tracker keeps up with (as
     * `ARSession.trackingRate` or a `FrameRate` give it): too fast is then 3
     * degrees a frame, at most 90 degrees a second (`tooFastFor`). Left out
     * or null, 90.
     */
    framesPerSecond?: number | null;
    /** The page's own words, in place of the usual ones. */
    words?: string;
}
/**
 * The advice to slow down where the phone turns too fast for the picture
 * to be followed (`turnRate` in degrees a second, as `ARSession.turnRate`
 * or `MotionWatcher.turning` give it), else null: from 90 degrees a second,
 * or, given the frames a second the tracker keeps up with, from 3 degrees a
 * frame. For pages that drive the engine themselves; `adviceFor` asks it
 * first. The second argument may be the words alone, as before.
 */
declare function slowDownAdvice(turnRate: number | null | undefined, options?: SlowDownOptions | string): CoachingAdvice | null;
/**
 * The most pressing advice for a session as it stands, or null where there
 * is nothing to ask for; with no settling in time (`Coaching` does that).
 */
declare function adviceFor(state: CoachingState, options?: CoachingOptions): CoachingAdvice | null;
/**
 * Advice settled in time, so that it neither flickers nor lingers: advice
 * is shown once it has been wanted for its topic's settling time
 * (`COACHING_SETTLE_MS`), and stays at least `COACHING_SHOWN_AT_LEAST_MS`
 * and until it has not been wanted for `COACHING_GONE_AFTER_MS`, counted
 * from the first update that no longer wanted it. (Counted from the last
 * that did, a page held up for 0.7 s let the advice to slow down go at the
 * first frame after, while the phone still turned: the turn meter had no
 * fresh reading yet.) `Coaching` settles a session's advice this way; a
 * page that drives the engine itself can settle its own (`slowDownAdvice`):
 *
 * ```ts
 * const settled = new SettledAdvice();
 * const advice = settled.settle(slowDownAdvice(motion.turning()), performance.now());
 * ```
 */
declare class SettledAdvice {
    private wantedTopic;
    private wantedSince;
    private shownTopic;
    private shownSince;
    /** The first update since it was last wanted that did not want what is shown. */
    private shownUnwantedSince;
    private shown;
    /** The advice the last `settle` (or `update`) gave. */
    get advice(): CoachingAdvice | null;
    /** Begin afresh, as though nothing had been wanted or shown. */
    reset(): void;
    /** From the advice wanted at `now` to the advice shown. */
    settle(wanted: CoachingAdvice | null, now: number): CoachingAdvice | null;
}
/**
 * Advice for the person holding the phone, settled in time: call `update`
 * once a frame (from the session's `onFrame`) and show what it gives, or
 * nothing where it gives null.
 *
 * ```ts
 * const coaching = new Coaching(session, { surfaces: 'level', metres: true });
 * session.onFrame(() => {
 *   const advice = coaching.update();
 *   hint.hidden = !advice;
 *   if (advice) hint.textContent = advice.words;
 * });
 * ```
 */
declare class Coaching extends SettledAdvice {
    private readonly session;
    options: CoachingOptions;
    /**
     * `options` says what the page wants besides what the tracker needs. It
     * may be changed at any time (a page that no longer needs surfaces once
     * its thing is placed, say).
     */
    constructor(session: CoachedSession, options?: CoachingOptions);
    /** The advice to show now, or null. `now` in milliseconds, as `performance.now()`. */
    update(now?: number): CoachingAdvice | null;
}

/**
 * How fast the phone turns, for the advice to slow down.
 *
 * A turn is what moves the picture most. At 70 degrees across the longer
 * side of a frame 640 pixels long, a turn of 90 degrees a second moves the
 * picture 24 pixels from one frame to the next at 30 frames a second, and
 * smears it 12 pixels within an exposure of a sixtieth of a second: the
 * corners the tracker follows are then lost in the smear.
 *
 * The rate comes from the gyroscope where the page has its readings (the
 * engine), and otherwise from the turn between orientations a tenth of a
 * second apart (the browser's AR, whose pose follows the phone's own motion
 * sensors even where the picture fails; the engine without a gyroscope).
 *
 * Too fast is a turn between two frames the tracker is given: the fewer
 * frames a second it keeps up with, the further the picture moves between
 * them (`TOO_FAST_DEG_PER_FRAME`, `tooFastFor`, `FrameRate`).
 */
/**
 * The turn rate, held for `TURN_HELD_MS`, beyond which the phone moves too
 * fast for the picture to be followed, in degrees a second, where the
 * tracker keeps up with 30 frames a second or more, or its frames are not
 * counted (the browser's AR): the most `tooFastFor` gives. It lies between
 * what phones showed of ordinary use and what smears the picture. On ten
 * recordings from an iPhone and a Galaxy A51 (2026-12-11 to 16), held over a
 * fifth of a second, a hand looking about never turned faster than 50
 * degrees a second (one reading alone, 92). The swings of the arm that smear
 * the picture in the simulated rooms (`tests/placed_ground_truth.rs`, 80
 * degrees in 0.45 s) turn at 180 to 270.
 */
declare const TOO_FAST_DEG_PER_S = 90;
/**
 * How far the phone may turn between two frames the tracker is given, in
 * degrees, before it turns too fast for the picture to be followed. At 70
 * degrees across 640 pixels a turn of 3 degrees moves the middle of the
 * picture about 24 pixels: the optical flow (a window of 15 pixels on three
 * levels) loses half its points from about 18 to 20 pixels a frame, and the
 * gyroscope, where it is in use, leads it from 25. At 30 frames a second it
 * is `TOO_FAST_DEG_PER_S`; at 20, 60 degrees a second; at 15, 45; at 5, 15.
 */
declare const TOO_FAST_DEG_PER_FRAME = 3;
/**
 * The turn rate, in degrees a second, from which the phone turns too fast
 * for a tracker that keeps up with `framesPerSecond` frames a second:
 * `TOO_FAST_DEG_PER_FRAME` a frame, and at most `TOO_FAST_DEG_PER_S`. Where
 * the frame rate is not known (null, not a number, or none), the most.
 */
declare function tooFastFor(framesPerSecond?: number | null): number;
/**
 * Frame rates are counted over about this long (ms): frames and time each
 * fade by e every `FRAME_RATE_SMOOTHING_MS`, so that the rate, and the turn
 * too fast for it, do not jump from one frame to the next.
 */
declare const FRAME_RATE_SMOOTHING_MS = 1500;
/**
 * How many frames a second something keeps up with lately (the tracker,
 * as a rule): the frames counted over the time they took, both fading
 * over `FRAME_RATE_SMOOTHING_MS`. Frames that come unevenly count as they
 * come: a frame 50 ms after the one before and the next 150 ms after it
 * make 10 a second.
 *
 * ```ts
 * const tracked = new FrameRate();
 * // With each frame tracked, its time (ms):
 * tracked.add(time);
 * const tooFast = (turns.held() ?? 0) >= tooFastFor(tracked.perSecond());
 * ```
 */
declare class FrameRate {
    private last;
    /** Frames counted, fading. */
    private frames;
    /** The time they took (ms), fading alike. */
    private span;
    /** The time counted, not fading (ms). */
    private covered;
    /** A frame at `time` (milliseconds; later than the one before). */
    add(time: number): void;
    /** Frames a second lately; null until the frames counted cover a second. */
    perSecond(): number | null;
    /** Forget every frame. */
    reset(): void;
}
/** How long a turn rate must be kept to count, in milliseconds: one reading alone is no reason to speak. */
declare const TURN_HELD_MS = 200;
/**
 * Turn rates as they come, and the rate the phone has kept to lately
 * (`held`).
 *
 * ```ts
 * const turns = new TurnMeter();
 * addEventListener('devicemotion', (e) => {
 *   const r = e.rotationRate;
 *   if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) turns.addRates(performance.now(), r.alpha, r.beta, r.gamma);
 * });
 * const tooFast = (turns.held() ?? 0) >= TOO_FAST_DEG_PER_S;
 * ```
 */
declare class TurnMeter {
    private readonly times;
    private readonly rates;
    /** Orientations of the last `TURN_LONGEST_GAP_MS`, and when they were taken. */
    private readonly turnTimes;
    private readonly turns;
    /** A turn rate in degrees a second at `time` (milliseconds, on `performance.now()`'s clock). */
    add(time: number, degreesPerSecond: number): void;
    /**
     * A gyroscope's rates about three axes, in degrees a second, as a
     * `devicemotion` event gives them: how fast the phone turns is their
     * magnitude, whatever order the browser names the axes in.
     */
    addRates(time: number, a: number, b: number, c: number): void;
    /**
     * The orientation at `time` (a unit quaternion, `[x, y, z, w]`): the
     * rate is the turn since the latest orientation at least
     * `TURN_SPAN_MS` before it, over the time between.
     */
    addOrientation(time: number, q: ArrayLike<number>): void;
    /**
     * The rate the phone has kept to over the last `TURN_HELD_MS`, in degrees a
     * second: the least of the readings in that time and of the one before it.
     * Null where no reading has come for a moment, or the readings do not yet
     * reach that far back.
     */
    held(now?: number): number | null;
    /** Forget every reading. */
    reset(): void;
}

/**
 * Photos and recordings of the AR view: the camera's picture with the scene
 * drawn over it, as the person sees them (the page's own buttons and words
 * left out).
 *
 * Both are taken from frames the session draws, right after the scene is
 * drawn: a WebGL canvas keeps its drawing only until the browser shows it,
 * and on WebXR the camera's picture of a frame is valid only during that
 * frame. The back end puts the picture and the scene together
 * (`Backend.compose`); this keeps the photos asked for and the recording.
 */

/** The kinds of video tried, best first: MP4 (H.264), which phones play and keep; WebM where MP4 cannot be made. */
declare const VIDEO_TYPES: readonly string[];
/** A photo's longer side at most, unless the page says. */
declare const PHOTO_LONGEST = 1920;
/** A recording's longer side at most, unless the page says. */
declare const VIDEO_LONGEST = 1280;
/** Frames a second recorded at most, unless the page says. */
declare const VIDEO_FRAME_RATE = 30;
/** The first kind of video in `types` that this browser can record, or null. */
declare function videoTypeFor(types?: readonly string[]): string | null;
/** Whether this browser can record a canvas: `MediaRecorder`, `captureStream` and a kind of video it can make. */
declare function canRecord(): boolean;

/**
 * The camera's pictures as the session hands them over (`cameraPicture()`):
 * the size they are read at, the camera's focal length and middle in their
 * pixels, and turning one over.
 */

/**
 * The size a picture of `width` x `height` is read at: its longer side
 * `longest` at most, the same shape, and never larger than it is.
 */
declare function pictureSizeFor(width: number, height: number, longest: number): {
    width: number;
    height: number;
};
/**
 * The focal lengths and the middle of a picture `width` x `height` that
 * shows exactly what a view with this projection shows (a WebXR camera
 * picture is "aligned" with its view: the same pose, the same frustum), in
 * the picture's pixels from its top left.
 *
 * A point in the view's own axes (X right, Y up, looking along -Z) at
 * `(x, y, z)` lands on the screen at `ndc = (P[0] x / -z - P[8], P[5] y / -z - P[9])`
 * (column order, `P[8]` and `P[9]` the frustum's lean); the picture's pixels
 * run from the left and from the top.
 */
declare function intrinsicsFrom(projection: ArrayLike<number>, width: number, height: number): {
    fx: number;
    fy: number;
    cx: number;
    cy: number;
};
/**
 * The picture the other way up, top to bottom: for a browser that hands its
 * picture over the other way up from the one it is read in. The focal
 * length, middle and pose stay: they are those of the picture as the camera
 * saw it.
 */
declare function turnedOver(picture: ARCameraPicture): ARCameraPicture;

/**
 * Things of known size seen in the camera's picture: a QR code, a registered
 * picture. `TargetAnchor` keeps one in the world the session tracks in;
 * `PictureWay` says which way up to look at the browser's camera picture.
 *
 * These came from the site's demos (the QR anchor and the image target),
 * which use them as they are here.
 */

/** A frame in which the target was seen, as `TargetAnchor` keeps it. */
interface TargetSighting {
    /** Where the camera was, in the world's units. */
    camera: Vec3$2;
    /** Where the camera was as the target has it: in the target's own axes, in metres. */
    fromTarget: Vec3$2;
    /** How far the target was, in metres. */
    away: number;
}
/**
 * Keeps a target of known size (a QR code, a registered picture) in the
 * world the session tracks in, and works out how many of the world's units
 * make a metre.
 *
 * A detector says where the target is from the camera, in metres (its
 * printed size is known). The session says where the camera is in the
 * world, in units of its own on the engine (one camera cannot measure
 * distance; `units` is 'assumed'), in metres on the browser's own AR. One
 * sighting ties the two together in direction but not in size. Two
 * sightings from different places do both: the camera moved so many metres
 * by the target's account and so many units by the session's. With that
 * known, the target has a place in the world, and what stands on it can
 * stay there after the target has left the view.
 *
 * Everything here is in the scene's axes (X right, Y up, Z towards the
 * viewer), as the session's camera and a target's pose read once its Y and
 * Z are negated. Quaternions are [x, y, z, w].
 */
declare class TargetAnchor {
    /** The units per metre given by `knowScale`, or null. */
    known: number | null;
    /** The sightings kept, a couple of centimetres apart, forty at most. */
    sightings: TargetSighting[];
    /**
     * How many of the world's units make a metre; null until two sightings
     * far enough apart agree, unless it is known (`knowScale`).
     */
    unitsPerMetre: number | null;
    /**
     * The page's guess at the units per metre, used to place the target until
     * they are measured (null: one unit to the metre). A target placed by a
     * guess looks right from where it was seen, and slides against the
     * picture as the camera travels, by as much as the guess is wrong.
     */
    guess: number | null;
    /** Where the target is in the world (null until first seen). */
    position: Vec3$2 | null;
    /** How the target is turned in the world (null until first seen). */
    rotation: Quat | null;
    constructor();
    /** Start over: the session has begun a new world. A scale given by `knowScale` stays. */
    forget(): void;
    /**
     * The world's units are known (1: the browser's AR, in metres, or the
     * engine once it has put its world in metres), or, with null, are to be
     * measured again from sightings.
     */
    knowScale(unitsPerMetre: number | null): void;
    /**
     * The target's size was changed. Its distance in metres was worked out
     * from the old size, and so was what was measured from it.
     */
    measureAgain(): void;
    /**
     * The world was made `factor` times larger about its origin (the engine
     * put it in metres: the session's `onRescale`). What was measured and
     * placed in its units goes with it. The target's own measure is kept: it
     * agrees with the target's size as set, and a size set wrong is then
     * still drawn right.
     */
    rescaled(factor: number): void;
    /** The units per metre the target is placed with: measured or known, else the guess, else 1. */
    units(): number;
    /**
     * A frame in which the target was seen. `cameraPosition` and
     * `cameraRotation` are where the session had the camera; `targetPosition`
     * (metres) and `targetRotation` are the target as seen from the camera,
     * in a Three.js camera's axes. Returns whether the scale is known.
     */
    see(cameraPosition: ArrayLike<number>, cameraRotation: ArrayLike<number>, targetPosition: ArrayLike<number>, targetRotation: ArrayLike<number>): boolean;
    /**
     * How many of the world's units the camera travelled for each metre the
     * target saw it travel, over every pair of sightings far enough apart for
     * the difference to stand clear of the noise in either. The middle value
     * is taken, once there are a few and they agree.
     */
    measure(): void;
}
/** With the way kept and nothing found, every so many looks the other way is tried, in case the browser changed. */
declare const PICTURE_WAY_PROBE_EVERY = 8;
/** Which way up the browser's camera picture comes, as far as `PictureWay` knows. */
interface PictureWayState {
    /** Whether something found in a picture has told (now or on an earlier visit). */
    known: boolean;
    /** Whether the picture comes upside down (to be looked at `turnedOver`). */
    turned: boolean;
    /** Whether that was kept from an earlier visit. */
    remembered: boolean;
}
/** One look at a camera picture, as `PictureWay.look` chooses it. */
interface PictureLook {
    /** The picture to look in: as it came, or turned over. */
    seen: ARCameraPicture;
    /** Whether `seen` is the picture turned over. */
    turned: boolean;
    /** Whether what is found in it counts without telling the way up itself. */
    trusted: boolean;
}
/**
 * Which way up to look at the camera's picture. The browser's own AR does
 * not say which way up it hands its picture over (`orientationKnown`
 * false). Until something found in it has told (a code that reads, a
 * picture matched on many points), the picture is looked at one way and the
 * other by turns, and the way that told is kept on the device. With the way
 * kept and nothing found, every eighth look tries the other way. On the
 * engine the picture's way up is known, and it is looked at as it is; on
 * the browser's AR the session learns it from how the picture moves as the
 * phone turns, and from then on hands the picture over the right way up.
 */
declare class PictureWay {
    way: PictureWayState;
    /** Looks so far in this world. */
    looks: number;
    /** Looks in a row that found nothing. */
    unfound: number;
    /** Whether the pictures come the right way up already (the session knows the way). */
    given: boolean;
    constructor();
    /** The way kept on this device by an earlier visit, if any (under `WAY_UP_KEY`, shared with the session). */
    static remembered(): PictureWayState;
    /** A new world: the looks are counted afresh (what was learned of the browser stays). */
    restart(): void;
    /** The picture to look in this time. */
    look(picture: ARCameraPicture): PictureLook;
    /**
     * What the look found: `told`, whether something found said the picture
     * was the right way up (a code that reads, a picture matched on many
     * points).
     */
    found(picture: ARCameraPicture, turned: boolean, told: boolean): void;
    /** The way up in words, for a readout. */
    label(): string;
}

/**
 * A QR code of known width, read in the camera's pictures, set against the
 * session's own distances: the live form of what `tools/replay.mjs
 * --code-size` does with a recording.
 *
 * Each picture in which the code is read is a sighting: lines of sight from
 * where the camera was, through where the code's four corners and its
 * middle were seen. Where the lines to a corner meet (in the least squares,
 * those further off than three times the typical angle left out once) the
 * corner has a place in the session's world. Two measures of the world's
 * metre against a true one follow, as the replay gives them:
 *
 * - the code's width there, the mean of its four sides (what a tape between
 *   its corners would read), against its printed width (`byWidth`);
 * - the camera's distance to its middle there against the distance its size
 *   in the picture gives, sighting by sighting (`byDistance`, the median of
 *   their ratios, with the tenth and the ninetieth percentile, `low` and
 *   `high`).
 *
 * Both are the world's metres for a true metre: 0.94 where its distances
 * read 6% short, 1.06 where they read 6% long. A lens taken a little too
 * wide or too narrow changes both distances of the second alike (they scale
 * with the focal length) and leaves the first as it is, so neither leans on
 * the lens being right.
 *
 * The code is placed from sightings in one world of one size: a page starts
 * the check afresh when the world is new (`forget`) and when it is made
 * larger or smaller (`rescaled`: the engine has put it in metres, measured
 * the part of its map the camera is on again, or sized it by how high the
 * phone is held).
 */

/** At least this many sightings before the code is placed. */
declare const CHECK_LEAST_SIGHTINGS = 10;
/** Their lines of sight to it opening at least this far (radians): three degrees. */
declare const CHECK_LEAST_OPENING: number;
/** The sightings kept: the latest this many (forty seconds of a phone's thirty frames a second). */
declare const CHECK_MOST_SIGHTINGS = 1200;
/** Where a camera was and its lens, as a picture of the session's has them (`cameraPicture()`). */
type PictureSeenFrom = Pick<ARCameraPicture, 'fx' | 'fy' | 'cx' | 'cy' | 'position' | 'rotation'>;
/** What the engine's QR reader says of a code (`QrDetectorHandle.detect`), as far as a check needs it. */
interface QrReading {
    corner_tl_x: number;
    corner_tl_y: number;
    corner_tr_x: number;
    corner_tr_y: number;
    corner_br_x: number;
    corner_br_y: number;
    corner_bl_x: number;
    corner_bl_y: number;
    /** How many pixels across it was seen. */
    size_pixels: number;
    /** Where its middle is from the camera, in the reader's axes, in units of the size it was given (`set_qr_size`). */
    pose_tx: number;
    pose_ty: number;
    pose_tz: number;
    has_pose: boolean;
    decoded: boolean;
    /** Whether its fourth corner was measured (otherwise it was completed as a parallelogram). */
    tilt_measured: boolean;
    text: string;
}
/** A code seen in one picture. */
interface SeenCode {
    /**
     * Where its corners were seen, in the picture's pixels: the top left, top
     * right, bottom right and bottom left of the code itself. A corner not
     * seen is null.
     */
    corners: ReadonlyArray<ArrayLike<number> | null>;
    /** Where its middle was seen; where its diagonals meet, unless given. */
    middle?: ArrayLike<number> | null;
    /** The camera's distance to its middle, by its size in the picture, in widths of the code. */
    widthsAway: number;
    /** How many pixels across it was seen. */
    px: number;
    /** What it says. */
    text: string;
}
/** What the sightings so far say. */
interface DistanceMeasure {
    /** Sightings in the check. */
    sightings: number;
    /**
     * The widest angle between two lines of sight to the code's middle that
     * agree (radians): how far the camera has moved about it, against how far
     * off it is.
     */
    opening: number;
    /** Why the code has not been placed yet: too few sightings, or too little moving about it; null once placed. */
    waitingFor: 'sightings' | 'opening' | null;
    /** Its middle, placed in the session's world. */
    middle: Vec3$2 | null;
    /** Its corners placed (top left, top right, bottom right, bottom left); null until all four are. */
    corners: Vec3$2[] | null;
    /** The lengths of its four sides there, from the top left round; and their mean, its width in the world's units. */
    sides: number[] | null;
    width: number | null;
    /** Its width in the world against its printed width. */
    byWidth: number | null;
    /** The camera's distance to it in the world against the distance by its size: the median, and the tenth and ninetieth percentiles. */
    byDistance: number | null;
    low: number | null;
    high: number | null;
    /** How far the camera typically was from it, by its size (metres), and how many pixels across it was typically seen. */
    away: number | null;
    px: number | null;
}
/** Where the diagonals of a quadrilateral meet: the middle of a square seen in perspective. Null where they do not. */
declare function diagonalsMeet(corners: ReadonlyArray<ArrayLike<number>>): [number, number] | null;
/**
 * A code as the engine's QR reader gives it, for `DistanceCheck.see`; null
 * unless it was read with its tilt measured and a pose (as the replay takes
 * them). `readerWidth` is the size the reader was given (`set_qr_size`),
 * in whatever unit: the distance comes out in widths of the code.
 */
declare function seenCode(reading: QrReading, readerWidth?: number): SeenCode | null;
/**
 * The point that lines of sight pass nearest, in the least squares, with
 * those that pass it further than three times the typical angle (and over
 * a tenth of a degree) left out once: `{ point, kept, opening }`, `opening`
 * the widest angle between two of the lines kept (radians, from the
 * directions furthest from their middle); null where the lines are too
 * nearly parallel to meet anywhere.
 */
declare function whereLinesMeet(lines: ReadonlyArray<{
    from: ArrayLike<number>;
    along: ArrayLike<number>;
}>): {
    point: Vec3$2;
    kept: number;
    opening: number;
} | null;
/**
 * A QR code of known width checked against the session's distances, from
 * the pictures it is read in (see the top of this file).
 *
 *     const check = new DistanceCheck();
 *     // detector.set_qr_size(1): distances in widths of the code
 *     const seen = seenCode(reading);
 *     if (seen) check.see(picture, seen);
 *     const measure = check.measure(0.14); // the code is 14 cm wide
 *     if (measure.byDistance !== null) console.log(`Distances read ${measure.byDistance} m to a metre`);
 *     session.onRescale(() => check.rescaled());
 *     session.onReset(() => check.forget());
 */
declare class DistanceCheck {
    /** What the code seen says; another code begins the check afresh. */
    text: string | null;
    readonly least: number;
    readonly leastOpening: number;
    readonly most: number;
    private kept;
    constructor({ least, leastOpening, most }?: {
        least?: number | undefined;
        leastOpening?: number | undefined;
        most?: number | undefined;
    });
    /** Sightings in the check. */
    get sightings(): number;
    /** The code seen in a picture taken from where `picture` says (its lens and the camera's pose in the session's world). */
    see(picture: PictureSeenFrom, code: SeenCode): void;
    /**
     * The world was made larger or smaller (`onRescale`): the sightings so far
     * are in its units as they were, and are set aside. The check goes on from
     * the next.
     */
    rescaled(): void;
    /** A new world, or another place: everything seen is forgotten. */
    forget(): void;
    /** What the sightings say of the session's distances, for a code `width` metres wide. */
    measure(width: number): DistanceMeasure;
}

/**
 * The WebXR back end: the browser's own AR (`immersive-ar`), where it has
 * it (Chrome and Samsung Internet on an Android phone with Google's ARCore;
 * headset browsers).
 *
 * The browser shows the camera picture, knows where the phone is, in
 * metres, and finds surfaces itself; Three.js's own WebXR support draws the
 * scene over the picture. This back end asks for what the session offers
 * (hit tests, required; anchors, plane detection, light estimation and the
 * page shown over the AR view, where the browser has them) and hands each
 * frame's answers on in the session's common shapes. The browser's "local"
 * space already is the session's world: Y up, the origin where the phone
 * was when the session began.
 *
 * On a headset the person aims with a controller or a hand: each one's ray
 * has a hit test source of its own, and the one that last acted (the
 * trigger, a pinch) is the line `aim()` answers for. A phone's taps are not
 * pointers: there the middle of the view is the aim.
 *
 * Where the page reads the camera's picture (to look for QR codes in it),
 * or takes photos and recordings, the browser is asked for camera access as
 * well; it then hands the page each frame's picture as a texture, which is
 * read back scaled down, or drawn behind the scene for a photo. Which way up
 * the texture comes is told from how it moves as the phone turns (`WayUp`).
 */

/** Whether this browser offers AR sessions. */
declare function webxrSupported(): Promise<boolean>;

/**
 * The made-up room all round in a headset's VR view: for a headset whose
 * browser has VR (`immersive-vr`) and no AR, as Apple Vision Pro's Safari
 * has. The desktop preview's room (`preview/room.ts`) is drawn into each eye
 * before Three.js draws the page's scene over it, at its real size, its
 * floor on the real floor where the browser knows where that is
 * (`local-floor`); the person walks and looks round in it with their own
 * body. The floor, the walls and the table top are found as they come into
 * view, as at a desk, and hit tests land on them; what is held stays put.
 *
 * Aimed as a headset's AR is: with the controller or hand that last acted
 * where there is one (a Meta Quest's, with `?tracking=vr`), else with the
 * middle of the view; and while a look-and-pinch lasts (Apple Vision Pro's
 * 'transient-pointer'), along where the eyes looked as the fingers met. A
 * press goes first to what is drawn in the view and takes it (the panel of
 * the page's controls, `Gestures`), as on the browser's AR.
 *
 * The room's depth is not the scene's: what the scene draws stands in front
 * of the room's surfaces, as it does in front of the camera's picture on a
 * phone (a door to the sea, a lake under the ice and a hive in a wall show
 * through them). The room's surfaces hide what is behind them only through
 * `RoomOccluder`, as a Quest's room does.
 *
 * No camera picture, no photos or video, no light estimate, nothing kept
 * between visits. Not tried on a headset of any kind: written against the
 * WebXR specification and tried on IWER.
 */

/** Whether this browser offers a VR view (`immersive-vr`). */
declare function vrSupported(): Promise<boolean>;
/**
 * Whether a browser's user agent is WebKit's own (Safari, on a Mac, an
 * iPhone or Apple Vision Pro), not Chromium's, Firefox's or a Quest's.
 */
declare function webKitAgent(agent?: string): boolean;
/**
 * Whether 'auto' takes the made-up room in VR: a WebKit browser with VR and
 * no AR, which Apple Vision Pro's Safari is (called once AR has been found
 * wanting). A Quest's browser has AR, and keeps it.
 */
declare function vrInsteadOfAR(): Promise<boolean>;

/**
 * Which way up the browser's AR hands its camera picture over, told from how
 * the picture moves as the phone turns.
 *
 * The browser does not say which way up its camera texture is. Read as WebGL
 * draws (its first row the bottom of the picture), the picture is either the
 * right way up or upside down. When the phone tilts, what is straight ahead
 * moves down the picture or up it, by as much as the turn between the two
 * views says (the browser knows the views' poses): in a picture the right way
 * up it moves the way the turn says, in one upside down the other way. A
 * small grey copy of the picture is kept, and once the view has turned
 * enough since it, a new copy is compared with it; each pair in which the
 * shift is clear counts for one way or the other. Sideways the two ways
 * agree, which checks the shift was measured right. While the phone is held
 * still nothing is read.
 *
 * What is found is kept on the device, under the key the demos' `PictureWay`
 * uses for what it finds by reading QR codes and pictures: the same fact.
 */

/** Where what was found is kept on the device. */
declare const WAY_UP_KEY = "quar-camera-picture";
/** A small grey copy of a picture, rows from the top as it was read. */
interface GreyPicture {
    data: Uint8Array;
    width: number;
    height: number;
}
/** A shift of a picture's content, in pixels (x to the right, y down). */
interface Shift {
    dx: number;
    dy: number;
}
/**
 * How far the content of `before` has moved in `after` (two grey pictures of
 * one size): the shift within `reach` pixels each way that makes them most
 * alike, found on pictures of half the size first, then to a fraction of a
 * pixel. `clear` says how clearly it is the one: the least difference over
 * the least among shifts at least 4 pixels from it. Near 0 where one shift
 * is clearly right; near 1 where the pictures have nothing to tell shifts
 * apart (a plain wall), or something that repeats (tiles), which matches
 * one repeat along as well as where it is. Null where nothing could be
 * compared.
 */
declare function shiftBetween(before: GreyPicture, after: GreyPicture, reach?: number): (Shift & {
    clear: number;
}) | null;
/**
 * The shift of a picture the right way up between a view turned `before` and
 * one turned `now` (each from the camera's axes, X right, Y up, looking along
 * -Z, to the world's), for focal lengths `fx`, `fy` in its pixels: where what
 * is straight ahead now was in the picture before, seen from where it is now.
 * Null for a turn of more than 60 degrees.
 */
declare function shiftFromTurn(before: Quat, now: Quat, fx: number, fy: number): Shift | null;

/**
 * Things kept on the engine's anchors, in the session's world.
 *
 * The tracker revises its own past. When it finds its way back to a part of
 * its map that it had drifted away from, what it mapped in between is moved
 * by the drift that is taken out; a thing placed in between has to move with
 * it, or it ends up beside the wall it was hung on. The engine does that for
 * anything placed on an anchor (`place_anchor`) and says where each anchor is
 * now (`anchor_pose`). This keeps Three.js objects on them.
 *
 * When the engine puts its world in metres, it makes the world larger or
 * smaller about its origin, anchors included, and says by how much under
 * each (`scale`). A held object is made as much larger with it, so that it
 * keeps its size against the scene: it was sized for what it stands among.
 */

/** What of a tracker the anchors use. */
interface AnchorTracker {
    place_anchor(x: number, y: number, z: number): number | null | undefined;
    anchor_pose(id: number): {
        position: ArrayLike<number>;
        rotation: ArrayLike<number>;
        scale?: number;
        located: boolean;
    } | null | undefined;
    remove_anchor(id: number): boolean;
}
declare class EngineAnchors {
    private readonly levelling;
    private tracker;
    /**
     * What is held: its anchor, how it was turned (in scene axes) when it was
     * put there, and how much larger the world had been made under the anchor
     * when the object's size was last made to follow it.
     */
    private readonly held;
    /** `levelling` turns the engine's world into the session's; the same one the session uses. */
    constructor(levelling: Levelling);
    /** Work with this tracker from here on. A new tracker is a new world: nothing held is in it. */
    use(tracker: AnchorTracker | null): void;
    /**
     * Keep `object` where it is now. Its own position and turn are taken for
     * its place in the session's world. Returns whether the engine took it.
     */
    hold(object: Object3D$1): boolean;
    /** Stop keeping `object` in place; it stays where it is. */
    release(object: Object3D$1): void;
    /** Stop keeping anything in place. */
    releaseAll(): void;
    holds(object: Object3D$1): boolean;
    /** Everything held. */
    objects(): Object3D$1[];
    /**
     * Whether the tracker knows where `object` is against what it sees now. It
     * does not while it stands on a part of its map that it has not yet tied
     * to the part the object was placed on (after a swing of the arm that
     * smeared the picture, say): the object is then drawn at its best guess,
     * and put right when its own surroundings are seen again.
     */
    located(object: Object3D$1): boolean;
    /** Put every held object where its anchor is now. Once a frame, after the tracker has had the frame. */
    update(): void;
}

/**
 * The engine back end: the camera through `getUserMedia`, the picture
 * behind a transparent canvas, and the Rust engine working out where the
 * phone is.
 *
 * This is the path the site's demos proved on an iPhone, moved here
 * unchanged in what it does: frames at the camera's own aspect ratio with
 * their capture time, read through a canvas or through WebGL (whichever is
 * faster on the phone), the gyroscope and the orientation sensor handed over
 * raw, the gyroscope's reading remembered between visits, the field of view
 * kept per device, and what is placed kept on the engine's anchors. What is
 * new is that everything comes out in the session's world, levelled by the
 * engine's own idea of up. Where the page reads the camera's picture, it is
 * read from the same camera frame as the tracker's, at a size of its own.
 *
 * The tracker runs in a worker where the page gives a worker script for it
 * (`engineWorker`) and the browser is one of Chromium's (`engineThread`
 * 'auto'). On a slow Android phone the engine took most of every frame on
 * the page's main thread, and the browser then handed the page next to no
 * sensor readings. The page hands the worker the camera's own frames, unread,
 * with their capture time, and the worker reads them (`TrackerWorker`,
 * `videoframe.ts`); where the browser cannot hand a frame over, or the worker
 * cannot read it, the page reads the frames itself as it does without a
 * worker and hands over the pixels.
 */

/** The engine's surfaces, in the session's world. */
declare function surfacesInWorld(surfaces: Surface[], levelling: Levelling): ARSurface[];
/** What the engine's line of sight landed on, in the session's world. */
declare function landingInWorld(landing: Landing, levelling: Levelling): ARHit;

/**
 * Reading camera frames for the engine: at the camera's own aspect ratio,
 * scaled down, as RGBA pixels.
 */
/** Rectangle that makes a `sw x sh` source cover a `dw x dh` box, centred. */
declare function coverRect(sw: number, sh: number, dw: number, dh: number): {
    x: number;
    y: number;
    w: number;
    h: number;
    scale: number;
};
/**
 * Size at which frames are handed to the engine: the video's own aspect
 * ratio, longest side at most `maxSide`. Squashing a 16:9 frame into 640x480
 * gives the engine non-square pixels it does not expect.
 */
declare function processingSize(videoWidth: number, videoHeight: number, maxSide?: number): {
    width: number;
    height: number;
};
/** How a frame grabber reads the picture. */
type FrameWay = 'canvas' | 'webgl';
/**
 * Grabs camera frames as RGBA at the processing size.
 *
 * There are two ways of getting the picture out of the camera, and which is
 * the faster depends on the phone: through a canvas kept in memory (the
 * browser fetches the frame and scales it there), or through WebGL (the
 * frame is scaled on the graphics chip and only the small picture is
 * fetched). The first frames are read by turns one way and the other, and
 * the way that proves faster is kept; `way` says which ('canvas' or
 * 'webgl'). Both give the same picture to within what scaling leaves open.
 */
declare class FrameGrabber {
    readonly video: HTMLVideoElement;
    /** Each way is tried on this many frames before one is chosen. */
    static TRIALS: number;
    readonly width: number;
    readonly height: number;
    readonly canvas: HTMLCanvasElement;
    /** The way frames are read once the trial is over; until then, the way the last frame was read. */
    way: FrameWay;
    /** While both ways are on trial: how long each took, frame by frame. */
    trial: {
        frames: number;
        canvas: number[];
        webgl: number[];
    } | null;
    private readonly ctx;
    private gl;
    /** WebGL has been set up for reading, or given up: with the first frame read, since a grabber whose frames a worker reads needs none. */
    private setUp;
    constructor(video: HTMLVideoElement, maxSide?: number);
    private setUpWebgl;
    /** The current camera frame as ImageData (`width` x `height`). */
    grab(): ImageData;
    /** Keep to one way from here on. */
    settle(way: FrameWay): void;
    /** Let go of the graphics context, if one is held. */
    free(): void;
    throughCanvas(): ImageData;
    /** Null, with WebGL given up for good, if the frame could not be read that way. */
    throughWebgl(): ImageData | null;
}

/**
 * The phone's motion sensors, handed to the engine raw.
 *
 * Nothing is converted here, on purpose: browsers disagree about which axis
 * each gyroscope rate belongs to (WebKit names them in another order than
 * the standard) and about the accelerometer's sign (WebKit's is the
 * opposite), and the engine works both out itself against the picture.
 * The orientation sensor tells the engine which way is up; the
 * accelerometer, how far things are (in metres).
 *
 * iOS grants the sensors only from inside a tap, and asks the person: the
 * first call that needs them (`requestSensorAccess`, which `watchMotion`
 * and `watchOrientation` make) has to come first thing in the handler of the
 * tap that starts the session.
 */
/**
 * Takes the gyroscope's readings, and the accelerometer's where it can: the
 * engine's tracker, or anything that forwards to one.
 */
interface MotionSink {
    push_rotation_rate(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void;
    push_acceleration?(timeMs: number, x: number, y: number, z: number, gx: number, gy: number, gz: number, screenAngle: number): void;
}
/** Takes the orientation sensor's readings. */
interface OrientationSink {
    push_orientation(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void;
}
/** What a tracker says about its use of the gyroscope, for a readout. */
interface GyroReporter {
    gyro_status(): string;
    gyro_waiting_for?(): string;
}
/**
 * Ask for the motion and orientation sensors. iOS grants them only from
 * inside a tap and asks the person; elsewhere there is nothing to ask.
 * Resolves to whether the sensors may be used. Once granted it is not asked
 * again; a refusal (a start that was not in a tap, say) is asked about anew
 * with the next call.
 */
declare function requestSensorAccess(): Promise<boolean>;
/** How far the screen is turned from the device's natural position, in degrees. */
declare function screenAngle(): number;
/** A reading in the form the engine takes it: time, three angles or rates, screen angle. */
interface SensorReading {
    t: number;
    alpha: number;
    beta: number;
    gamma: number;
    angle: number;
}
/**
 * What a `deviceorientation` event says, in the form the engine takes it
 * (`push_orientation`): the time, the three angles exactly as the browser
 * names them (NaN where it gives none) and the screen's angle. Null when
 * the event has no tilt to report.
 */
declare function orientationReading(event: DeviceOrientationEvent, now?: number): SensorReading | null;
/**
 * What a `devicemotion` event says about turning, in the form the engine
 * takes it (`push_rotation_rate`): the time, the three rates exactly as the
 * browser names them, and the screen's angle. Null when the event carries
 * no rates.
 */
declare function rotationReading(event: DeviceMotionEvent, now?: number): SensorReading | null;
/** Hands the orientation sensor's readings to every tracker fed. */
interface OrientationWatcher {
    /** Number of readings handed on so far. */
    readings: number;
    feed(sink: OrientationSink): void;
    unfeed(sink: OrientationSink): void;
    /** Call `callback(event, reading, fed)` for every orientation event, after the trackers have had it. */
    onEvent(callback: (event: DeviceOrientationEvent, reading: SensorReading | null, fed: boolean) => void): void;
}
/** What `MotionWatcher.onEvent` calls. */
type MotionListener = (event: DeviceMotionEvent, reading: SensorReading | null, fed: boolean, handed: {
    t: number;
    angle: number;
} | null) => void;
/** Hands the gyroscope's readings, and the accelerometer's, to every tracker fed. */
interface MotionWatcher {
    /** Number of readings handed on so far. */
    readings: number;
    feed(sink: MotionSink): void;
    unfeed(sink: MotionSink): void;
    /**
     * Call `callback(event, reading, fed, handed)` for every motion event,
     * after the trackers have had it: `reading` is its rates (null if it had
     * none), `fed` whether any tracker was handed anything of it, and
     * `handed` the time and screen angle its readings (rates, acceleration or
     * both) were handed over with, or null if it had neither.
     */
    onEvent(callback: MotionListener): void;
    /** 'none' | 'checking' | 'used' | 'rejected', for a tracker that is being fed. */
    status(tracker: GyroReporter | null | undefined): string;
    /** The same in words for a readout, with what the check waits for while it checks. */
    label(tracker: GyroReporter | null | undefined): string;
    /**
     * How the readings have been coming in over the last two seconds:
     * `{ perSecond, longestGap }` (the gap in milliseconds, counting the time
     * since the latest one), or null if none came. A page that is busy with a
     * frame is not handed readings meanwhile, and the engine cannot follow a
     * turn across gaps of more than a tenth of a second.
     */
    rate(now?: number): {
        perSecond: number;
        longestGap: number;
    } | null;
    /**
     * How fast the phone has turned over the last fifth of a second, in
     * degrees a second, by the gyroscope (`TurnMeter.held`): null where no
     * reading came lately. The rates' magnitude, so the order in which the
     * browser names the axes does not matter. `tooFastFor` the frames a
     * second the tracker keeps up with (90 at 30 frames a second or more) and
     * up is too fast for the picture to be followed.
     */
    turning(now?: number): number | null;
}
/** The motion watcher, if `watchMotion` has been called on this page. */
declare function currentMotionWatcher(): MotionWatcher | null;
/**
 * Hand the phone's orientation sensor to trackers, which learn from it which
 * way is up. Call this first thing in the handler of the tap that starts
 * things (iOS grants the sensor only from inside a tap), before making a
 * tracker. Every tracker made with `newTracker` afterwards gets the
 * readings, as does anything passed to `feed`.
 */
declare function watchOrientation(): Promise<OrientationWatcher>;
/**
 * Words for the gyroscope's status in a readout. `waiting` is what the
 * engine's check is waiting for (`tracker.gyro_waiting_for()`), if anything.
 */
declare function gyroLabel(status: string, waiting?: string): string;
/**
 * Hand the phone's gyroscope and accelerometer to trackers.
 *
 * The camera alone cannot tell a sideways step past a wall from a turn; the
 * gyroscope can, and it keeps the orientation going when the picture gives
 * nothing to hold on to. The engine does not take it on trust: it first
 * checks the readings against the picture, and says how that stands
 * (`tracker.gyro_status()`). The accelerometer's readings go to trackers
 * that take them (`push_acceleration`): the engine holds them against the
 * picture's account of the phone's motion and, once they agree, puts its
 * world in metres (`tracker.units()`).
 *
 * Call this first thing in the handler of the tap that starts things,
 * before making a tracker. Frames must then be given with their capture
 * time (`trackFrame`), so that the engine knows when each was taken.
 */
declare function watchMotion(): Promise<MotionWatcher>;

/**
 * The camera's own frames, read in the tracker's worker.
 *
 * Reading a frame on the page kept the page busy even with the tracker in a
 * worker: on a Galaxy A51 a frame took 41 ms to read through WebGL and 77 ms
 * through a canvas, and a page that busy is handed few sensor readings. The
 * page wraps the video's frame instead (`new VideoFrame(video)`, which copies
 * nothing) and hands it over; the worker copies out the camera's own planes
 * (`copyTo`) and makes the grey picture the tracker takes, at its size and the
 * way up the video shows it. Where the frame is YUV its luma is that grey,
 * where it is RGB the engine's own formula makes it.
 *
 * A frame can come in the camera's orientation with a note of how to turn it
 * (`rotation`, `flip`), and browsers have not always noted it. So which way up
 * a frame is read is not taken on trust: it is checked once per tracker
 * against a small picture of the video as the page shows it (`Thumbnails`,
 * `chooseTurn`), and the tracker is given no frame until that check has told.
 */
/** How a frame is turned to come the right way up: a turn clockwise, then a mirror left to right. */
interface Turn {
    rotation: 0 | 90 | 180 | 270;
    flip: boolean;
}
/** A grey picture, row by row from the top. */
interface Grey {
    grey: Uint8Array;
    width: number;
    height: number;
}
interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}
/** As much of a `VideoFrame` as is read here. */
interface FrameLike {
    readonly format: string | null;
    readonly codedWidth: number;
    readonly codedHeight: number;
    readonly visibleRect: Rect | null;
    readonly rotation?: number;
    readonly flip?: boolean;
    readonly colorSpace?: {
        fullRange?: boolean | null;
    } | null;
    allocationSize(options?: {
        rect?: Rect;
    }): number;
    copyTo(destination: Uint8Array, options?: {
        rect?: Rect;
    }): Promise<ReadonlyArray<{
        offset: number;
        stride: number;
    }>>;
    close(): void;
}

/**
 * The engine's tracker in a worker: the part that runs there.
 *
 * On a slow phone the engine takes most of every camera frame (55 to 58 ms a
 * frame on a Galaxy A51), and a browser hands a page whose main thread is
 * that busy no sensor readings meanwhile: on the A51 the gyroscope's came 5
 * or 6 times a second, with gaps of up to 380 ms, and the engine could never
 * check it against the picture. In a worker, the tracker leaves the page free
 * to be handed the readings, which it passes on, and to draw.
 *
 * A worker script loads the engine and hands it over:
 *
 * ```js
 * import init, * as engine from './pkg/quar_engine.js';
 * import { serveTracker } from './quar-sdk.js';
 * serveTracker(init().then(() => engine));
 * ```
 *
 * The page's side is `TrackerWorker` (`remote.ts`); the session's engine back
 * end uses it when it is given such a script (`engineWorker`).
 *
 * A frame comes either as RGBA pixels the page has read, or as the camera's
 * own frame (a `VideoFrame`), which is read here (`videoframe.ts`), so that
 * the page does no reading at all.
 *
 * Everything the page asks comes in one queue, in the order it was asked:
 * the sensors' readings given before a frame reach the tracker before the
 * frame, as they do when the tracker runs on the page. While a camera frame
 * is being copied out, what comes after it waits.
 */

/** A sensor's reading, as `push_rotation_rate` and `push_orientation` take it. */
interface SensorMessage {
    t: number;
    alpha: number;
    beta: number;
    gamma: number;
    angle: number;
}
/** An accelerometer's reading, as `push_acceleration` takes it (NaN where the browser gave none). */
interface AccelerationMessage {
    t: number;
    x: number;
    y: number;
    z: number;
    gx: number;
    gy: number;
    gz: number;
    angle: number;
}
/** What the page asks of the worker. */
type ToWorker = 
/** A new tracker for frames of this size: a new world. */
{
    type: 'begin';
    generation: number;
    width: number;
    height: number;
    fieldOfView: number;
    gyroReading: KeptGyroReading | null;
} | ({
    type: 'motion';
} & SensorMessage) | ({
    type: 'acceleration';
} & AccelerationMessage) | ({
    type: 'orientation';
} & SensorMessage)
/** A frame (RGBA, the buffer handed over), its capture time, and the pixels to hit-test from the pose found. */
 | {
    type: 'frame';
    generation: number;
    seq: number;
    data: ArrayBuffer;
    width: number;
    height: number;
    time: number;
    hits: number[];
}
/**
 * The camera's own frame, handed over, to be read here at `width` x
 * `height`; until the way up it comes is known, with the page's small
 * picture of it to tell that by.
 */
 | {
    type: 'videoframe';
    generation: number;
    seq: number;
    frame: FrameLike;
    thumbnail: Grey | null;
    width: number;
    height: number;
    time: number;
    hits: number[];
}
/**
 * Make the world `factor` times larger about its origin (`set_scale`),
 * between frames, as the page has decided (sized by the phone's height).
 */
 | {
    type: 'rescale';
    generation: number;
    factor: number;
}
/**
 * Keep a place on an anchor; `id` is the page's own number for it, and
 * `scale` the tracker's `get_scale()` as the page last heard it, which
 * the place is given in: the world may have been made larger since.
 */
 | {
    type: 'place';
    generation: number;
    id: number;
    x: number;
    y: number;
    z: number;
    scale?: number;
} | {
    type: 'remove';
    generation: number;
    id: number;
}
/** Let the tracker go. */
 | {
    type: 'end';
};
/** Where an anchor is after a frame (`anchor_pose`), under the page's number for it. */
interface AnchorState {
    id: number;
    position: number[];
    rotation: number[];
    scale: number;
    located: boolean;
}
/** How the measure of metres stands after a frame. */
interface MetresState {
    /** 'metres' or 'assumed'. */
    units: string;
    /** What the measure waits for (`metres_waiting_for`). */
    waiting: string;
    progress: number;
    /**
     * Every position was multiplied by this with this frame (the world put in
     * metres, or the part of the map the tracker stands on measured again);
     * else 0.
     */
    applied: number;
    /** How many times a part of the map has been measured again (`metres_measured_again`). */
    again: number;
    /**
     * Metres per unit by the accelerometer so far on the part of the map the
     * tracker stands on (`metres_per_unit`): NaN before any stretch counted.
     */
    perUnit: number;
}
/** What the line of sight through a pixel landed on, from the frame's pose. */
interface HitState {
    x: number;
    y: number;
    landing: Landing | null;
}
/** How the tracker reads the gyroscope, after a frame. */
interface GyroState {
    status: string;
    waiting: string;
    order: string;
    delay: number;
}
/** What the worker says after each frame. */
interface FrameResult {
    type: 'result';
    generation: number;
    seq: number;
    pose: {
        rotation: number[];
        translation: number[];
    } | null;
    /** Up, in the engine's axes, and where that comes from ('assumed', 'sensor', 'told'). */
    up: number[];
    upSource: string;
    points: number;
    mapPoints: number;
    scale: number;
    metres: MetresState;
    /** Milliseconds the engine took over the frame itself. */
    engineMs: number;
    /** Milliseconds reading the camera's frame took here; 0 for pixels the page read. */
    readMs: number;
    /** How the camera's frame was turned to be the right way up; null for pixels the page read. */
    turned: Turn | null;
    gyro: GyroState;
    anchors: AnchorState[];
    hits: HitState[];
    /** The surfaces, when any has changed since the last result; else null. */
    surfaces: Surface[] | null;
}
/**
 * A camera frame not given to the tracker: its format cannot be read here
 * ('format'; the page then reads frames itself), or which way up it comes has
 * not been told yet ('turn').
 */
interface FrameUnread {
    type: 'unread';
    generation: number;
    seq: number;
    reason: 'format' | 'turn';
    message: string;
}
/** What the worker tells the page. */
type FromWorker = {
    type: 'ready';
    version: string;
} | FrameResult | FrameUnread | {
    type: 'error';
    message: string;
};
/** As much of a worker's global scope as is used here. */
interface WorkerScope {
    onmessage: ((event: MessageEvent) => void) | null;
    postMessage(message: unknown): void;
}
/**
 * Run the tracker for a page, in a worker. `engine` is the engine's module,
 * initialised, or a promise of it; what is asked before it has loaded waits.
 */
declare function serveTracker(engine: EngineModule | Promise<EngineModule>, scope?: WorkerScope): void;

/**
 * The engine's tracker in a worker: the page's side (the worker's is
 * `serveTracker`, in `worker.ts`).
 *
 * The page hands each camera frame to the worker with its capture time:
 * where the browser can, as the camera's own frame, unread
 * (`trackVideoFrame`, read in the worker), and otherwise as pixels it has read
 * the way that has worked on a phone (`track`: `FrameGrabber`, through the
 * video it shows). The sensors' readings go the same way, in the order they
 * come, so the tracker hears of them as it would on the page. One frame is
 * with the worker at a time: a frame that comes while it is busy is let go,
 * as a frame that comes while the page is busy is.
 *
 * What the session asks of the tracker between frames is answered from what
 * the worker said after the last one: where each anchor is, which way is up,
 * the surfaces, how the gyroscope is read, whether the world is in metres. A hit test is answered for the
 * pixels asked about lately (the middle of the picture, as a rule), from the
 * pose of each frame; a pixel asked about for the first time is answered
 * from the next frame on. An anchor just placed is answered at once, as the
 * engine on the page answers it until its next frame: where it was placed,
 * the world not turned under it nor made larger, located. That stands until
 * the worker's answer for a frame handed over after it lists it (or, where
 * the engine would not take it, leaves it out).
 */

/** What the tracker said about the gyroscope, read as a tracker's own calls (for `noteGyroReading` and a readout). */
declare class GyroNews implements GyroReporter, GyroReadingSource {
    state: GyroState;
    gyro_status(): string;
    gyro_waiting_for(): string;
    gyro_axis_order(): string;
    gyro_delay_ms(): number;
}
declare class TrackerWorker implements AnchorTracker, MotionSink, OrientationSink {
    private readonly worker;
    readonly version: string;
    /**
     * Start a worker from `url` (a script that calls `serveTracker`), or by
     * the function given (which makes it, as a bundler wants to see it made),
     * and wait until it has loaded the engine. Rejects if it cannot, or takes
     * too long.
     */
    static start(url: string | URL | (() => Worker), readyWithinMs?: number): Promise<TrackerWorker>;
    /** A frame is with the worker. */
    busy: boolean;
    /** What the worker said after the last frame of the present tracker, or null before the first. */
    latest: FrameResult | null;
    /** The surfaces as last sent (the worker sends them when they change). */
    surfaces: Surface[];
    /** How the tracker reads the gyroscope; a new one for every tracker, as every tracker has its own. */
    gyro: GyroNews;
    /** Which way up this tracker's camera frames come has been told in the worker (`trackVideoFrame` needs no picture of the page's any more). */
    turnKnown: boolean;
    /** Called with what went wrong in the worker. */
    onError: (err: Error) => void;
    /** Called when the worker could not give a camera frame to the tracker, and why. */
    onUnread: (unread: FrameUnread) => void;
    private generation;
    private seq;
    private done;
    private nextAnchor;
    private readonly anchors;
    /**
     * Anchors the page has placed that no answer of the worker's has listed
     * yet: as the engine gives them until its next frame, and the last frame
     * handed over before each was placed (an answer for a later frame says
     * whether the engine took it).
     */
    private readonly placed;
    private readonly wanted;
    private hits;
    private constructor();
    private post;
    private heard;
    /** A new tracker, for frames of this size: a new world. What the old one held is gone. */
    begin(width: number, height: number, fieldOfView: number, gyroReading: KeptGyroReading | null): void;
    /**
     * Hand a frame to the tracker, with its capture time. Its pixels are handed
     * over (the frame's buffer is left empty here). `done` is called with what
     * the worker says about it.
     */
    track(frame: RgbaFrame, time: number, done: (result: FrameResult) => void): void;
    /**
     * Hand the camera's own frame to the tracker, to be read in the worker at
     * `width` x `height`, with its capture time. The frame goes with it (it is
     * closed here). Until `turnKnown`, `thumbnail` (the page's small picture of
     * the same frame) has to come with it. `done` is called with what the
     * worker says about it; if the worker cannot read it, `onUnread` is.
     * Throws, with the frame closed, where the browser cannot hand it over.
     */
    trackVideoFrame(frame: VideoFrame, width: number, height: number, time: number, thumbnail: Grey | null, done: (result: FrameResult) => void): void;
    /**
     * Make the tracker's world `factor` times larger about its origin
     * (`set_scale`), before the next frame: the frame posted after this is
     * the first tracked in the new units. Its result does not say so: the
     * page, which asked, knows.
     */
    rescale(factor: number): void;
    /** Let the worker go. */
    terminate(): void;
    /** Up, in the engine's axes, as of the last frame. */
    get up(): number[];
    get upSource(): string;
    get mapPoints(): number;
    get scale(): number;
    /** How the measure of metres stood after the last frame. */
    get metres(): MetresState;
    /**
     * What the line of sight through a pixel of the frames lands on, from the
     * pose of the last frame; null for a pixel not asked about before (it is
     * answered from the next frame on).
     */
    landing(x: number, y: number): Landing | null;
    private hitsWanted;
    place_anchor(x: number, y: number, z: number): number | undefined;
    /**
     * Where an anchor is: as the worker said after the last frame, or, for
     * one placed since, where it was placed (as the engine on the page says
     * until its next frame); null for a number not in use.
     */
    anchor_pose(id: number): EngineAnchor | null;
    remove_anchor(id: number): boolean;
    push_rotation_rate(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void;
    push_acceleration(timeMs: number, x: number, y: number, z: number, gx: number, gy: number, gz: number, screenAngle: number): void;
    push_orientation(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void;
}

/**
 * Worker message types and interfaces for QUAR Engine parallel processing.
 */

/**
 * Messages sent from main thread to worker.
 */
type MainToWorkerMessage = InitMessage | FrameMessage | MotionMessage | ConfigMessage | ResetMessage | TerminateMessage;
interface InitMessage {
    type: 'init';
    wasmPath: string;
    config: WorkerConfig;
    /** Frame width for tracker initialization */
    width?: number;
    /** Frame height for tracker initialization */
    height?: number;
}
interface FrameMessage {
    type: 'frame';
    /** Index of the buffer to read from (for double-buffering) */
    bufferIndex: number;
    /** Frame width */
    width: number;
    /** Frame height */
    height: number;
    /**
     * When the frame was captured, in milliseconds on the clock of
     * `performance.now()` (the clock motion events are stamped with)
     */
    timestamp: number;
}
/**
 * A gyroscope reading, exactly as the browser reported it. The engine
 * works out the axes and the timing for itself.
 */
interface MotionMessage {
    type: 'motion';
    /** The event's time stamp in milliseconds */
    timeMs: number;
    /** Degrees per second, as reported */
    alpha: number;
    beta: number;
    gamma: number;
    /** The screen's angle when the event arrived */
    screenAngle: number;
}
interface ConfigMessage {
    type: 'config';
    config: Partial<WorkerConfig>;
}
interface ResetMessage {
    type: 'reset';
}
interface TerminateMessage {
    type: 'terminate';
}
/**
 * Messages sent from worker to main thread.
 */
type WorkerToMainMessage = ReadyMessage | PoseMessage | StatusMessage | ErrorMessage | MetricsMessage;
interface ReadyMessage {
    type: 'ready';
    version: string;
}
interface PoseMessage {
    type: 'pose';
    /**
     * The camera's pose in the engine's axes (X right, Y down, Z forward), or
     * null. For Three.js, Y and Z change sign (`CoordinateUtils.cvToThreePosition`
     * and `cvToThreeQuaternion`).
     */
    pose: TrackerPose | null;
    trackedPoints: number;
    /** The frame's capture time, as it was submitted */
    timestamp: number;
    processingTime: number;
    /** Whether the gyroscope is in use: none, checking, used or rejected */
    gyroStatus?: string;
}
interface StatusMessage {
    type: 'status';
    status: WorkerStatus;
}
interface ErrorMessage {
    type: 'error';
    code: WorkerErrorCode;
    message: string;
}
interface MetricsMessage {
    type: 'metrics';
    metrics: WorkerMetrics;
}
/**
 * Worker configuration: the tracker's settings, and the worker's own.
 */
interface WorkerConfig {
    /**
     * Field of view along the longer side of the frame, in degrees. Left
     * out, the engine's default (70) stands. Changing it restarts tracking.
     */
    fieldOfView?: number;
    /** Assumed distance to the typical scene point. Left out: 1.5. */
    sceneDistance?: number;
    /** Smoothing of the pose, 0 (off) to 1. Left out: off. */
    smoothing?: number;
    /** Enable performance metrics reporting */
    enableMetrics: boolean;
    /** Metrics reporting interval in ms */
    metricsInterval: number;
}
declare const DEFAULT_WORKER_CONFIG: WorkerConfig;
/**
 * Worker status.
 */
type WorkerStatus = 'initializing' | 'ready' | 'processing' | 'error' | 'terminated';
/**
 * Worker error codes.
 */
declare enum WorkerErrorCode {
    WASM_LOAD_FAILED = "WASM_LOAD_FAILED",
    SHARED_BUFFER_UNAVAILABLE = "SHARED_BUFFER_UNAVAILABLE",
    PROCESSING_ERROR = "PROCESSING_ERROR",
    INVALID_MESSAGE = "INVALID_MESSAGE",
    INIT_FAILED = "INIT_FAILED"
}
/**
 * Performance metrics from worker.
 */
interface WorkerMetrics {
    /** Average frame processing time in ms */
    avgProcessingTime: number;
    /** Maximum processing time in the interval */
    maxProcessingTime: number;
    /** Frames processed in the interval */
    framesProcessed: number;
    /** Frames dropped due to processing delay */
    framesDropped: number;
    /** Current tracked point count */
    trackedPoints: number;
    /** Worker memory usage estimate in bytes */
    memoryUsage: number;
}
/**
 * SharedArrayBuffer layout for frame data.
 * Layout: [control byte][frame data]
 * Control byte: 0 = empty, 1 = filled, 2 = processing
 */
declare const BUFFER_CONTROL_OFFSET = 0;
declare const BUFFER_DATA_OFFSET = 4;
declare const BUFFER_CONTROL_EMPTY = 0;
declare const BUFFER_CONTROL_FILLED = 1;
declare const BUFFER_CONTROL_PROCESSING = 2;
declare const BUFFER_CONTROL_WRITING = 3;
/**
 * Calculate required SharedArrayBuffer size for a frame.
 */
declare function calculateBufferSize(width: number, height: number): number;
/**
 * Check if SharedArrayBuffer is available.
 */
declare function isSharedArrayBufferAvailable(): boolean;
/**
 * Check if the current context supports workers.
 */
declare function isWorkerAvailable(): boolean;

/**
 * SharedFrameBuffer - Manages SharedArrayBuffer for zero-copy frame transfer.
 *
 * Uses double-buffering to allow the main thread to write to one buffer
 * while the worker reads from another, preventing tearing and race conditions.
 */
/**
 * Double-buffered SharedArrayBuffer manager for frame data.
 */
declare class SharedFrameBuffer {
    private buffers;
    private controlViews;
    private dataViews;
    private currentWriteIndex;
    private width;
    private height;
    private initialized;
    /**
     * Create a new SharedFrameBuffer.
     * @param width - Frame width in pixels
     * @param height - Frame height in pixels
     */
    constructor(width: number, height: number);
    /**
     * Initialize the shared buffers.
     * @throws Error if SharedArrayBuffer is not available
     */
    init(): void;
    /**
     * Get the SharedArrayBuffers for transfer to worker.
     */
    getBuffers(): SharedArrayBuffer[];
    /**
     * Write frame data to the next available buffer.
     * @param imageData - The ImageData to write
     * @returns The buffer index written to, or -1 if no buffer available
     */
    writeFrame(imageData: ImageData | Uint8ClampedArray): number;
    /**
     * Mark a buffer as being processed (called from worker).
     * @param bufferIndex - The buffer index
     */
    static markProcessing(buffer: SharedArrayBuffer): void;
    /**
     * Mark a buffer as empty/available (called from worker after processing).
     * @param buffer - The SharedArrayBuffer
     */
    static markEmpty(buffer: SharedArrayBuffer): void;
    /**
     * Wait for a buffer to be filled (called from worker).
     * @param buffer - The SharedArrayBuffer
     * @param timeout - Timeout in ms
     * @returns true if buffer is filled, false if timeout
     */
    static waitForFrame(buffer: SharedArrayBuffer, timeout: number): boolean;
    /**
     * Get frame data from a buffer (called from worker).
     * @param buffer - The SharedArrayBuffer
     * @param width - Frame width
     * @param height - Frame height
     */
    static getFrameData(buffer: SharedArrayBuffer, width: number, height: number): Uint8ClampedArray;
    /**
     * Check if a buffer is filled and ready for processing.
     * @param buffer - The SharedArrayBuffer
     */
    static isBufferFilled(buffer: SharedArrayBuffer): boolean;
    /**
     * Get frame dimensions.
     */
    getDimensions(): {
        width: number;
        height: number;
    };
    /**
     * Get the index of the buffer currently being written to.
     */
    getCurrentWriteIndex(): number;
    /**
     * Check if initialized.
     */
    isInitialized(): boolean;
    /**
     * Clean up resources.
     */
    destroy(): void;
}
/**
 * Fallback frame buffer using transferable ArrayBuffers.
 * Used when SharedArrayBuffer is not available.
 */
declare class TransferableFrameBuffer {
    private width;
    private height;
    private pendingBuffer;
    constructor(width: number, height: number);
    /**
     * Create a transferable buffer from image data.
     * @param imageData - The ImageData to transfer
     * @returns ArrayBuffer that can be transferred to worker
     */
    createTransferable(imageData: ImageData | Uint8ClampedArray): ArrayBuffer;
    /**
     * Get frame dimensions.
     */
    getDimensions(): {
        width: number;
        height: number;
    };
    destroy(): void;
}

/**
 * WorkerBridge - Main thread interface for communicating with the AetherWorker.
 *
 * Manages worker lifecycle, frame submission, and message handling.
 * Supports both SharedArrayBuffer (zero-copy) and transferable (fallback) modes.
 */

/**
 * Pose result from worker processing.
 */
interface PoseResult {
    /**
     * The camera's pose in the engine's axes (X right, Y down, Z forward), or
     * null. For Three.js, Y and Z change sign: `CoordinateUtils.cvToThreePosition`
     * and `cvToThreeQuaternion`.
     */
    pose: TrackerPose | null;
    trackedPoints: number;
    /** The capture time the frame was submitted with */
    timestamp: number;
    processingTime: number;
    /** Whether the gyroscope is in use: none, checking, used or rejected */
    gyroStatus?: string;
}
/**
 * WorkerBridge event handlers.
 */
interface WorkerBridgeCallbacks {
    onPose?: (result: PoseResult) => void;
    onReady?: (version: string) => void;
    onError?: (code: string, message: string) => void;
    onMetrics?: (metrics: WorkerMetrics) => void;
    onStatusChange?: (status: WorkerStatus) => void;
}
/**
 * WorkerBridge configuration.
 */
interface WorkerBridgeConfig {
    /** Path to the WASM module */
    wasmPath: string;
    /** Frame width */
    width: number;
    /** Frame height */
    height: number;
    /** Worker configuration */
    workerConfig?: Partial<WorkerConfig>;
    /** Use SharedArrayBuffer if available */
    useSharedBuffer?: boolean;
    /** Worker script URL (for bundled builds) */
    workerUrl?: string;
}
/**
 * WorkerBridge manages the Web Worker for parallel SLAM processing.
 */
declare class WorkerBridge {
    private worker;
    private sharedBuffer;
    private transferableBuffer;
    private callbacks;
    private status;
    private config;
    private useSharedBuffer;
    private initPromise;
    private initResolve;
    private initReject;
    private frameCount;
    private lastFrameTime;
    private blobUrl;
    constructor(config: WorkerBridgeConfig);
    /**
     * Initialize the worker and WASM module.
     */
    init(): Promise<void>;
    /**
     * Submit a frame for processing.
     * @param imageData - The frame data to process, at the camera's own
     *   aspect ratio and the size the bridge was configured with
     * @param timeMs - When the frame was captured, on the clock of
     *   `performance.now()` (`requestVideoFrameCallback` gives a
     *   `captureTime`). Now, if left out.
     * @returns true if frame was submitted, false if skipped (worker busy)
     */
    submitFrame(imageData: ImageData | Uint8ClampedArray, timeMs?: number): boolean;
    /**
     * Hand the tracker a gyroscope reading exactly as the browser reports it
     * (see `Tracker6DoF.pushRotationRate`). With this method the bridge can
     * stand in for a tracker: `imu.feedTracker(bridge)`.
     */
    pushRotationRate(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle?: number): void;
    /**
     * Change the tracker's settings (field of view, scene distance,
     * smoothing) or the worker's own while it runs.
     */
    updateConfig(config: Partial<WorkerConfig>): void;
    /**
     * Reset the tracker state.
     */
    reset(): void;
    /**
     * Register callbacks for worker events.
     */
    setCallbacks(callbacks: WorkerBridgeCallbacks): void;
    /**
     * Register a pose callback.
     */
    onPose(callback: (result: PoseResult) => void): void;
    /**
     * Register an error callback.
     */
    onError(callback: (code: string, message: string) => void): void;
    /**
     * Register a metrics callback.
     */
    onMetrics(callback: (metrics: WorkerMetrics) => void): void;
    /**
     * Get current worker status.
     */
    getStatus(): WorkerStatus;
    /**
     * Check if using SharedArrayBuffer mode.
     */
    isUsingSharedBuffer(): boolean;
    /**
     * Get frame count since init.
     */
    getFrameCount(): number;
    /**
     * Terminate the worker and clean up resources.
     */
    terminate(): void;
    /**
     * Handle messages from the worker.
     */
    private handleMessage;
    /**
     * Handle worker errors.
     */
    private handleError;
    /**
     * Get the worker code as a string for inline worker creation.
     * This is a simplified version - in production, use bundled worker.
     */
    private getWorkerCode;
}
/**
 * Check if the worker pipeline is available.
 */
declare function isWorkerPipelineAvailable(): {
    worker: boolean;
    sharedBuffer: boolean;
    recommended: 'shared' | 'transferable' | 'none';
};

/**
 * Frame timing analysis for performance monitoring.
 *
 * Provides high-resolution timing for individual frames
 * and aggregate statistics over time.
 */
interface FrameTiming {
    /** Total frame time in milliseconds */
    totalMs: number;
    /** Grayscale conversion time */
    grayscaleMs: number;
    /** Feature detection time */
    detectionMs: number;
    /** Optical flow tracking time */
    trackingMs: number;
    /** Pose estimation time */
    poseMs: number;
    /** Number of features detected */
    featureCount: number;
    /** Number of points tracked */
    trackedCount: number;
    /** Timestamp when frame started */
    timestamp: number;
}
interface TimingStats {
    /** Number of frames measured */
    frameCount: number;
    /** Average total frame time */
    avgTotalMs: number;
    /** Minimum frame time */
    minTotalMs: number;
    /** Maximum frame time */
    maxTotalMs: number;
    /** Estimated FPS */
    estimatedFps: number;
    /** Percentage of frames meeting 60 FPS target */
    meets60FpsPercent: number;
    /** Percentage of frames meeting 30 FPS target */
    meets30FpsPercent: number;
    /** Average breakdown by stage */
    breakdown: {
        grayscalePercent: number;
        detectionPercent: number;
        trackingPercent: number;
        posePercent: number;
        otherPercent: number;
    };
}
/**
 * High-resolution frame timer for performance analysis.
 */
declare class FrameTimer {
    private timings;
    private readonly maxHistory;
    private currentFrame;
    private startTime;
    constructor(maxHistory?: number);
    /**
     * Start timing a new frame.
     */
    startFrame(): void;
    /**
     * Record time for a specific stage.
     */
    recordStage(stage: 'grayscale' | 'detection' | 'tracking' | 'pose', ms: number): void;
    /**
     * Record feature counts.
     */
    recordCounts(featureCount: number, trackedCount: number): void;
    /**
     * End the current frame and record timing.
     */
    endFrame(): FrameTiming | null;
    /**
     * Get the last N frame timings.
     */
    getRecentTimings(count?: number): FrameTiming[];
    /**
     * Calculate aggregate statistics.
     */
    getStats(): TimingStats;
    /**
     * Reset all recorded timings.
     */
    reset(): void;
    /**
     * Get timing history length.
     */
    get length(): number;
}
/**
 * Measure execution time of an async function.
 */
declare function measureAsync<T>(fn: () => Promise<T>): Promise<{
    result: T;
    timeMs: number;
}>;
/**
 * Measure execution time of a sync function.
 */
declare function measure<T>(fn: () => T): {
    result: T;
    timeMs: number;
};

/**
 * Adaptive quality control for maintaining target FPS.
 *
 * Automatically adjusts tracking parameters based on performance
 * to maintain smooth frame rates across different devices.
 */
declare enum QualityLevel {
    High = 0,
    Medium = 1,
    Low = 2,
    Minimal = 3
}
interface QualitySettings {
    /** Maximum features to track */
    maxFeatures: number;
    /** Number of pyramid levels */
    pyramidLevels: number;
    /** Lucas-Kanade window size */
    windowSize: number;
    /** FAST detection threshold */
    fastThreshold: number;
    /** Frame skip interval (1 = no skip) */
    frameSkip: number;
    /** Enable pose smoothing */
    poseSmoothing: boolean;
}
interface AdaptiveConfig {
    /** Target FPS (default: 60) */
    targetFps: number;
    /** Minimum acceptable FPS (default: 30) */
    minFps: number;
    /** Enable adaptive quality adjustment */
    enabled: boolean;
    /** Smoothing factor for frame time averaging (0-1) */
    smoothing: number;
    /** Number of frames to wait before adjusting */
    adjustmentDelay: number;
}
/**
 * Get quality settings for a given level.
 */
declare function getQualitySettings(level: QualityLevel): QualitySettings;
/**
 * Adaptive quality controller.
 *
 * Monitors frame times and adjusts quality settings to maintain
 * target frame rate.
 */
declare class AdaptiveQuality {
    private config;
    private currentLevel;
    private avgFrameTimeMs;
    private framesSinceAdjustment;
    private totalFrames;
    private slowFrames;
    private isDegraded;
    private onQualityChange?;
    constructor(config?: Partial<AdaptiveConfig>);
    /**
     * Record a frame's processing time and potentially adjust quality.
     * @returns true if quality settings changed
     */
    recordFrame(frameTimeMs: number): boolean;
    /**
     * Try to adjust quality based on current performance.
     */
    private tryAdjustQuality;
    /**
     * Decrease quality to improve performance.
     */
    private degradeQuality;
    /**
     * Increase quality when there's headroom.
     */
    private improveQuality;
    private notifyChange;
    /**
     * Get current quality level.
     */
    getLevel(): QualityLevel;
    /**
     * Get current quality settings.
     */
    getSettings(): QualitySettings;
    /**
     * Get average frame time in milliseconds.
     */
    getAvgFrameTimeMs(): number;
    /**
     * Get estimated FPS based on average frame time.
     */
    getEstimatedFps(): number;
    /**
     * Get total frames processed.
     */
    getTotalFrames(): number;
    /**
     * Get percentage of slow frames.
     */
    getSlowFramePercentage(): number;
    /**
     * Check if currently in degraded mode.
     */
    getIsDegraded(): boolean;
    /**
     * Force a specific quality level.
     */
    setLevel(level: QualityLevel): void;
    /**
     * Set callback for quality changes.
     */
    setOnQualityChange(callback: (level: QualityLevel, settings: QualitySettings) => void): void;
    /**
     * Reset statistics.
     */
    reset(): void;
    /**
     * Get quality level name.
     */
    static getLevelName(level: QualityLevel): string;
}

/**
 * Performance dashboard for real-time performance visualization.
 *
 * Provides a lightweight overlay showing FPS, frame times, and
 * quality level in real-time.
 */

interface DashboardConfig {
    /** Parent element to attach dashboard to */
    parent?: HTMLElement;
    /** Position on screen */
    position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
    /** Update interval in milliseconds */
    updateInterval?: number;
    /** Show detailed breakdown */
    showBreakdown?: boolean;
    /** Show graph */
    showGraph?: boolean;
    /** Graph history length */
    graphHistory?: number;
}
/**
 * Performance dashboard overlay.
 */
declare class PerformanceDashboard {
    private config;
    private container;
    private fpsElement;
    private frameTimeElement;
    private qualityElement;
    private breakdownElement;
    private graphCanvas;
    private graphCtx;
    private frameTimer;
    private adaptiveQuality;
    private updateIntervalId;
    private graphData;
    private isVisible;
    constructor(config?: DashboardConfig);
    /**
     * Connect to frame timer and adaptive quality controller.
     */
    connect(frameTimer: FrameTimer, adaptiveQuality?: AdaptiveQuality): void;
    /**
     * Show the dashboard.
     */
    show(): void;
    /**
     * Hide the dashboard.
     */
    hide(): void;
    /**
     * Toggle dashboard visibility.
     */
    toggle(): void;
    /**
     * Destroy the dashboard.
     */
    destroy(): void;
    /**
     * Record a frame time for the graph.
     */
    recordFrameTime(timeMs: number): void;
    private createDashboard;
    private getContainerStyle;
    private startUpdates;
    private stopUpdates;
    private updateDisplay;
    private updateFps;
    private updateQuality;
    private updateBreakdown;
    private updateGraph;
}

/**
 * IMU (Inertial Measurement Unit) types and interfaces.
 *
 * @module imu/types
 */
/**
 * 3D vector for acceleration, rotation rate, etc.
 */
interface Vector3 {
    x: number;
    y: number;
    z: number;
}
/**
 * Device orientation in degrees (Euler angles).
 */
interface Orientation {
    /** Rotation around Z axis (0-360) */
    alpha: number;
    /** Rotation around X axis (-180 to 180) */
    beta: number;
    /** Rotation around Y axis (-90 to 90) */
    gamma: number;
}
/**
 * Which axis each of a `devicemotion` event's rotation rates is about.
 *
 * The standard has `alpha` about the device's Z axis (out of the screen),
 * `beta` about X (to the right) and `gamma` about Y (to the top edge).
 * WebKit (every browser on an iPhone) reports them about X, Y and Z in that
 * order, and gives `accelerationIncludingGravity` the opposite sign. A page
 * cannot tell which it has from the readings alone; the engine's tracker
 * finds out by comparing the gyroscope with the camera
 * (`Tracker6DoF.gyroAxisOrder`).
 */
type GyroAxisOrder = 'standard' | 'webkit';
/**
 * A gyroscope reading exactly as the browser reported it, which is the
 * form the tracker wants (`Tracker6DoF.pushRotationRate`).
 */
interface RawRotationRate {
    /** The event's own time stamp in milliseconds (the clock of `performance.now()`) */
    timeMs: number;
    /** Degrees per second, as reported */
    alpha: number;
    /** Degrees per second, as reported */
    beta: number;
    /** Degrees per second, as reported */
    gamma: number;
    /** The screen's angle (0, 90, 180 or 270) when the event arrived */
    screenAngle: number;
}
/**
 * An accelerometer reading exactly as the browser reported it, which is the
 * form the tracker wants (`Tracker6DoF.pushAcceleration`): with these it
 * measures distances and puts its world in metres.
 */
interface RawAcceleration {
    /** The event's own time stamp in milliseconds (the clock of `performance.now()`) */
    timeMs: number;
    /** `acceleration`, metres per second squared, as reported; NaN where the browser gives none */
    x: number;
    y: number;
    z: number;
    /** `accelerationIncludingGravity`, as reported; NaN where the browser gives none */
    gx: number;
    gy: number;
    gz: number;
    /** The screen's angle (0, 90, 180 or 270) when the event arrived */
    screenAngle: number;
}
/**
 * A reading of the orientation sensor exactly as the browser reported it
 * (`deviceorientation`), which is the form the tracker wants
 * (`Tracker6DoF.pushOrientation`): it learns from these which way is up.
 */
interface RawOrientation {
    /** The event's own time stamp in milliseconds (the clock of `performance.now()`) */
    timeMs: number;
    /** Degrees, as reported; null where the browser gives none (a device without a compass) */
    alpha: number | null;
    /** Tilt front to back in degrees, as reported */
    beta: number;
    /** Tilt side to side in degrees, as reported */
    gamma: number;
    /** The screen's angle (0, 90, 180 or 270) when the event arrived */
    screenAngle: number;
}
/**
 * Single IMU sensor reading.
 */
interface IMUReading {
    /**
     * When the reading was taken, in milliseconds on the clock of
     * `performance.now()`: the event's own time stamp where it is one.
     */
    timestamp: number;
    /** Linear acceleration in m/s² (excluding gravity), device axes */
    acceleration: Vector3;
    /** Linear acceleration including gravity in m/s², device axes, in the standard's sign */
    accelerationIncludingGravity: Vector3;
    /**
     * Angular velocity in rad/s about the device's X (right), Y (top edge)
     * and Z (out of the screen) axes, under the axis order the manager was
     * told (`IMUConfig.axisOrder`, `IMUManager.setAxisOrder`).
     */
    rotationRate: Vector3;
    /** The gyroscope as the browser reported it; null if the event had none */
    rawRotationRate: RawRotationRate | null;
    /** Device orientation in degrees (if available) */
    orientation: Orientation | null;
    /** Sampling interval in milliseconds */
    interval: number;
}
/**
 * IMU bias estimates from calibration.
 */
interface IMUBias {
    /** Gyroscope bias in rad/s */
    gyroscope: Vector3;
    /** Accelerometer bias in m/s² */
    accelerometer: Vector3;
    /** Timestamp when bias was estimated */
    timestamp: number;
}
/**
 * IMU calibration state.
 */
declare enum CalibrationState {
    /** Not calibrated */
    Uncalibrated = "uncalibrated",
    /** Calibration in progress */
    Calibrating = "calibrating",
    /** Calibration complete */
    Calibrated = "calibrated",
    /** Calibration failed */
    Failed = "failed"
}
/**
 * IMU manager configuration.
 */
interface IMUConfig {
    /** Target sampling rate in Hz (default: 60) */
    sampleRate?: number;
    /** Ring buffer size in samples (default: 120 = 2 seconds @ 60Hz) */
    bufferSize?: number;
    /** Enable low-pass filtering (default: true) */
    enableFiltering?: boolean;
    /** Low-pass filter cutoff frequency in Hz (default: 20) */
    filterCutoff?: number;
    /** Auto-calibrate on start (default: true) */
    autoCalibrate?: boolean;
    /** Calibration duration in ms (default: 2000) */
    calibrationDuration?: number;
    /**
     * Which axis each rotation rate is about (default: 'standard'). Set it to
     * what the tracker found (`Tracker6DoF.gyroAxisOrder`); `ARSession.setIMU`
     * does that by itself.
     */
    axisOrder?: GyroAxisOrder;
}
/**
 * IMU manager state.
 */
declare enum IMUState {
    /** Not initialized */
    Uninitialized = "uninitialized",
    /** Waiting for permission */
    WaitingPermission = "waiting_permission",
    /** Permission denied */
    PermissionDenied = "permission_denied",
    /** Running and collecting data */
    Running = "running",
    /** Paused */
    Paused = "paused",
    /** Error state */
    Error = "error"
}
/**
 * Permission state for DeviceMotion API.
 */
declare enum PermissionState {
    /** Not requested yet */
    NotRequested = "not_requested",
    /** Permission granted */
    Granted = "granted",
    /** Permission denied */
    Denied = "denied",
    /** Not supported by browser */
    NotSupported = "not_supported"
}
/**
 * IMU event types.
 */
interface IMUEvents {
    /** New reading available */
    reading: (reading: IMUReading) => void;
    /** State changed */
    stateChange: (state: IMUState) => void;
    /** Calibration state changed */
    calibration: (state: CalibrationState, bias?: IMUBias) => void;
    /** Error occurred */
    error: (error: Error) => void;
}
/**
 * Check if DeviceMotion API is available.
 */
declare function isDeviceMotionSupported(): boolean;
/**
 * Check if DeviceMotion requires permission (iOS 13+).
 */
declare function requiresPermission(): boolean;
/**
 * Create a zero Vector3.
 */
declare function zeroVector3(): Vector3;
/**
 * Create a zero IMUBias.
 */
declare function zeroBias(): IMUBias;
/**
 * Calculate magnitude of a Vector3.
 */
declare function magnitude(v: Vector3): number;
/**
 * Subtract two Vector3s.
 */
declare function subtract$1(a: Vector3, b: Vector3): Vector3;
/**
 * Add two Vector3s.
 */
declare function add$1(a: Vector3, b: Vector3): Vector3;
/**
 * Scale a Vector3.
 */
declare function scale$1(v: Vector3, s: number): Vector3;

/**
 * IMU Manager for DeviceMotion API integration.
 *
 * Handles sensor access, iOS permission flow, and data preprocessing.
 *
 * Two kinds of consumer are served. The engine's tracker wants the
 * gyroscope exactly as the browser reports it (`feedTracker`): it works out
 * for itself which axis each rate is about and how late the camera's frames
 * are stamped. It wants the orientation sensor the same way, to learn which
 * way is up, and the accelerometer, to measure distances in metres, and
 * `feedTracker` hands those over too. Everything else gets
 * readings in the device's axes, in SI units, filtered and with the bias
 * taken off (`onReading`).
 *
 * @module imu/IMUManager
 */

/**
 * What takes raw gyroscope readings, and raw orientation and accelerometer
 * readings if it has a use for them: `Tracker6DoF` takes all three.
 */
interface RotationRateSink {
    pushRotationRate(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle?: number): void;
    pushAcceleration?(timeMs: number, x: number, y: number, z: number, gx: number, gy: number, gz: number, screenAngle?: number): void;
    pushOrientation?(timeMs: number, alpha: number | null, beta: number | null, gamma: number | null, screenAngle?: number): void;
}
/**
 * IMU Manager class.
 *
 * Handles DeviceMotion API access, iOS permission flow,
 * sensor preprocessing, and calibration.
 */
declare class IMUManager {
    private config;
    private state;
    private permissionState;
    private calibrationState;
    private buffer;
    private filter;
    private bias;
    private eventHandler;
    private orientationHandler;
    private lastReading;
    private calibrationSamples;
    private calibrationGyroSamples;
    private calibrationStartTime;
    private calibrationResolve;
    private calibrationReject;
    private calibrationTimerId;
    private onReadingCallbacks;
    private onStateChangeCallbacks;
    private onCalibrationCallbacks;
    private onErrorCallbacks;
    private onRawRotationCallbacks;
    private onRawOrientationCallbacks;
    private onRawAccelerationCallbacks;
    constructor(config?: IMUConfig);
    /**
     * Check if DeviceMotion is supported.
     */
    static isSupported(): boolean;
    /**
     * Check if permission is required (iOS 13+).
     */
    static requiresPermission(): boolean;
    /**
     * Request permission for DeviceMotion (iOS 13+).
     * Must be called from a user gesture (click/tap).
     *
     * The orientation sensor is asked for in the same breath, while the tap
     * still counts: the tracker learns from it which way is up. Its answer
     * does not change what this returns, which is about the motion sensor.
     */
    requestPermission(): Promise<boolean>;
    /**
     * Start listening to IMU sensor data.
     */
    start(): Promise<void>;
    /**
     * Stop listening to IMU sensor data.
     */
    stop(): void;
    /**
     * Perform calibration.
     * Device should be held still during calibration.
     */
    calibrate(): Promise<IMUBias>;
    /**
     * Get the latest IMU reading.
     */
    getLatestReading(): IMUReading | null;
    /**
     * Get IMU readings for a duration (in milliseconds).
     */
    getBuffer(durationMs: number): IMUReading[];
    /**
     * Get all buffered readings.
     */
    getAllReadings(): IMUReading[];
    /**
     * Get current state.
     */
    getState(): IMUState;
    /**
     * Get permission state.
     */
    getPermissionState(): PermissionState;
    /**
     * Get calibration state.
     */
    getCalibrationState(): CalibrationState;
    /**
     * Get current bias estimates.
     */
    getBias(): IMUBias;
    /**
     * Get actual sample rate.
     */
    getSampleRate(): number;
    /**
     * Register callback for new readings.
     * @returns Unsubscribe function
     */
    onReading(callback: (reading: IMUReading) => void): () => void;
    /**
     * Register callback for state changes.
     * @returns Unsubscribe function
     */
    onStateChange(callback: (state: IMUState) => void): () => void;
    /**
     * Register callback for calibration state changes.
     * @returns Unsubscribe function
     */
    onCalibration(callback: (state: CalibrationState, bias?: IMUBias) => void): () => void;
    /**
     * Register callback for errors.
     * @returns Unsubscribe function
     */
    onError(callback: (error: Error) => void): () => void;
    /**
     * Register callback for gyroscope readings as the browser reports them
     * (degrees per second, unfiltered, with the event's own time stamp).
     * @returns Unsubscribe function
     */
    onRawRotationRate(callback: (raw: RawRotationRate) => void): () => void;
    /**
     * Register callback for accelerometer readings as the browser reports
     * them (`acceleration` and `accelerationIncludingGravity`, unfiltered,
     * with the sign the browser gives them and the event's own time stamp).
     * @returns Unsubscribe function
     */
    onRawAcceleration(callback: (raw: RawAcceleration) => void): () => void;
    /**
     * Register callback for orientation readings as the browser reports them
     * (`deviceorientation`: degrees, with the event's own time stamp).
     * @returns Unsubscribe function
     */
    onRawOrientation(callback: (raw: RawOrientation) => void): () => void;
    /**
     * Hand every gyroscope reading to a tracker, raw, and every orientation
     * and accelerometer reading too if the tracker takes them
     * (`pushOrientation`: which way is up; `pushAcceleration`: distances in
     * metres). Frames must then go to the tracker with their capture time, on
     * the same clock.
     * @returns A function that stops the feed
     */
    feedTracker(tracker: RotationRateSink): () => void;
    /**
     * Which axis each rotation rate is taken to be about.
     */
    getAxisOrder(): GyroAxisOrder;
    /**
     * Say which axis each rotation rate is about, as the tracker found it.
     * Readings from here on follow it. The gyroscope's bias, if it was
     * calibrated under the other order, is carried over.
     */
    setAxisOrder(order: GyroAxisOrder): void;
    /**
     * Clear all callbacks.
     */
    clearCallbacks(): void;
    /**
     * Reset the buffer and filters.
     */
    reset(): void;
    /**
     * Destroy the manager and clean up resources.
     */
    destroy(): void;
    /**
     * Rates named alpha, beta, gamma (any unit) as rates about the device's
     * X, Y and Z axes, under the axis order in force.
     */
    private toDeviceAxes;
    private handleDeviceOrientation;
    private handleDeviceMotion;
    private updateCalibration;
    private finishCalibration;
    private calculateMean;
    private setState;
    private emitCalibration;
    private emitError;
}

/**
 * Ring buffer for IMU readings.
 *
 * Provides O(1) append and efficient access to recent readings.
 *
 * @module imu/RingBuffer
 */

/**
 * Fixed-size ring buffer for IMU readings.
 */
declare class RingBuffer<T> {
    private buffer;
    private head;
    private count;
    private readonly capacity;
    constructor(capacity: number);
    /**
     * Add an item to the buffer.
     * If full, overwrites the oldest item.
     */
    push(item: T): void;
    /**
     * Get the most recent item.
     */
    peek(): T | undefined;
    /**
     * Get the Nth most recent item (0 = most recent).
     */
    get(n: number): T | undefined;
    /**
     * Get the oldest item.
     */
    oldest(): T | undefined;
    /**
     * Get all items in order from oldest to newest.
     */
    toArray(): T[];
    /**
     * Get items within a time window (in milliseconds).
     * Assumes items have a timestamp property.
     */
    getInTimeWindow(durationMs: number, now?: number): T[];
    /**
     * Get current number of items.
     */
    get length(): number;
    /**
     * Get buffer capacity.
     */
    getCapacity(): number;
    /**
     * Check if buffer is full.
     */
    isFull(): boolean;
    /**
     * Check if buffer is empty.
     */
    isEmpty(): boolean;
    /**
     * Clear the buffer.
     */
    clear(): void;
    /**
     * Iterate over items from oldest to newest.
     */
    [Symbol.iterator](): Iterator<T>;
}
/**
 * Specialized ring buffer for IMU readings with timestamp-based access.
 */
declare class IMURingBuffer extends RingBuffer<IMUReading> {
    /**
     * Get readings for a specific duration before the current time.
     */
    getBuffer(durationMs: number): IMUReading[];
    /**
     * Get readings between two timestamps.
     */
    getRange(startTime: number, endTime: number): IMUReading[];
    /**
     * Get the time span covered by the buffer in milliseconds.
     */
    getTimeSpan(): number;
    /**
     * Calculate the actual sampling rate.
     */
    getSampleRate(): number;
}

/**
 * Low-pass filter for IMU sensor noise reduction.
 *
 * Implements a simple first-order IIR (Infinite Impulse Response) filter.
 *
 * @module imu/LowPassFilter
 */

/**
 * First-order low-pass filter for a single value.
 */
declare class LowPassFilter {
    private alpha;
    private lastValue;
    /**
     * Create a low-pass filter.
     * @param cutoffHz - Cutoff frequency in Hz
     * @param sampleRateHz - Sampling rate in Hz
     */
    constructor(cutoffHz: number, sampleRateHz: number);
    /**
     * Calculate filter coefficient from cutoff and sample rate.
     */
    private calculateAlpha;
    /**
     * Update cutoff frequency.
     */
    setCutoff(cutoffHz: number, sampleRateHz: number): void;
    /**
     * Apply filter to a new value.
     */
    filter(value: number): number;
    /**
     * Reset filter state.
     */
    reset(): void;
    /**
     * Get current filtered value without updating.
     */
    getValue(): number | null;
}
/**
 * Low-pass filter for 3D vectors.
 */
declare class Vector3Filter {
    private filterX;
    private filterY;
    private filterZ;
    constructor(cutoffHz: number, sampleRateHz: number);
    /**
     * Update cutoff frequency.
     */
    setCutoff(cutoffHz: number, sampleRateHz: number): void;
    /**
     * Apply filter to a new vector.
     */
    filter(v: Vector3): Vector3;
    /**
     * Reset filter state.
     */
    reset(): void;
    /**
     * Get current filtered value.
     */
    getValue(): Vector3;
}
/**
 * Complete IMU filter set for all sensor channels.
 */
declare class IMUFilter {
    private accelerationFilter;
    private accelerationGravityFilter;
    private rotationRateFilter;
    constructor(cutoffHz?: number, sampleRateHz?: number);
    /**
     * Update cutoff frequency for all filters.
     */
    setCutoff(cutoffHz: number, sampleRateHz: number): void;
    /**
     * Filter acceleration data.
     */
    filterAcceleration(v: Vector3): Vector3;
    /**
     * Filter acceleration including gravity.
     */
    filterAccelerationGravity(v: Vector3): Vector3;
    /**
     * Filter rotation rate data.
     */
    filterRotationRate(v: Vector3): Vector3;
    /**
     * Reset all filters.
     */
    reset(): void;
}
/**
 * Complementary filter for combining accelerometer and gyroscope data.
 * Used for stable orientation estimation.
 */
declare class ComplementaryFilter {
    private alpha;
    private pitch;
    private roll;
    private initialized;
    /**
     * Create a complementary filter.
     * @param alpha - Weight for gyroscope (0-1). Higher = more gyro, less drift but more noise
     */
    constructor(alpha?: number);
    /**
     * Update orientation estimate.
     * @param accel - Accelerometer reading (including gravity)
     * @param gyro - Gyroscope reading in rad/s
     * @param dt - Time delta in seconds
     */
    update(accel: Vector3, gyro: Vector3, dt: number): {
        pitch: number;
        roll: number;
    };
    /**
     * Reset filter state.
     */
    reset(): void;
    /**
     * Get current orientation estimate.
     */
    getOrientation(): {
        pitch: number;
        roll: number;
    };
}

/**
 * Debug Overlay for QUAR SDK
 *
 * Provides visual debugging tools:
 * - FPS counter
 * - Tracking statistics
 * - Feature point visualization
 * - How many surfaces have been found
 */

/**
 * Debug overlay configuration.
 */
interface DebugOverlayConfig {
    /** Show FPS counter */
    showFPS?: boolean;
    /** Show tracking stats */
    showStats?: boolean;
    /** Show feature points */
    showFeatures?: boolean;
    /** Show how many surfaces (floors, table tops, walls) have been found */
    showSurfaces?: boolean;
    /** Show map points */
    showMapPoints?: boolean;
    /** Update interval in ms */
    updateInterval?: number;
    /** Overlay position */
    position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
    /** Overlay opacity */
    opacity?: number;
}
/**
 * Debug statistics.
 */
interface DebugStats {
    /** Current FPS */
    fps: number;
    /** Frame processing time in ms */
    frameTime: number;
    /** Number of tracked feature points */
    trackedPoints: number;
    /** Number of 3D map points */
    mapPointCount: number;
    /** Number of surfaces found */
    surfaceCount: number;
    /** How many mapped points the last pose rests on (0: keyframe alone) */
    mapPointsInUse: number;
    /** How the last frame was explained: turned, travelled, ... */
    mode: string;
    /** Assumed distance to the typical scene point */
    sceneDistance: number;
    /** Tracking confidence */
    confidence: string;
    /** Whether the gyroscope is in use: none, checking, used, rejected */
    gyroStatus: string;
}
/**
 * Debug overlay for AR development.
 *
 * @example
 * ```typescript
 * const debug = new DebugOverlay({
 *   showFPS: true,
 *   showStats: true,
 *   showSurfaces: true,
 * });
 *
 * debug.setTracker(tracker);
 * document.body.appendChild(debug.element);
 *
 * // In render loop:
 * debug.update();
 * ```
 */
declare class DebugOverlay {
    private config;
    private tracker;
    private surfaceCount;
    private _element;
    private _stats;
    private frameCount;
    private lastFpsTime;
    private lastFrameTime;
    private updateTimer;
    constructor(config?: DebugOverlayConfig);
    /**
     * Get the overlay DOM element.
     */
    get element(): HTMLDivElement;
    /**
     * Get current debug stats.
     */
    get stats(): DebugStats;
    /**
     * Set the tracker to monitor.
     */
    setTracker(tracker: Tracker6DoF): void;
    /**
     * Say where the number of surfaces found comes from: for an AR session,
     * `() => session.surfaces.length`; for a tracker,
     * `() => tracker.getSurfaces().length`.
     */
    setSurfaceCount(count: () => number): void;
    /**
     * Update the overlay. Call this in your render loop.
     */
    update(): void;
    /**
     * Start automatic updates.
     */
    startAutoUpdate(): void;
    /**
     * Stop automatic updates.
     */
    stopAutoUpdate(): void;
    /**
     * Update the display immediately.
     */
    updateDisplay(): void;
    /**
     * Show the overlay.
     */
    show(): void;
    /**
     * Hide the overlay.
     */
    hide(): void;
    /**
     * Toggle overlay visibility.
     */
    toggle(): void;
    /**
     * Destroy the overlay and clean up.
     */
    destroy(): void;
    /**
     * Get stats as formatted string.
     */
    getStatsString(): string;
    private createEmptyStats;
    private createOverlayElement;
    private getPositionStyles;
    private buildDisplayContent;
    private getConfidenceColor;
}
/**
 * Simple FPS counter.
 */
declare class FPSCounter {
    private frameCount;
    private lastTime;
    private _fps;
    /**
     * Get current FPS.
     */
    get fps(): number;
    /**
     * Call this every frame.
     */
    tick(): void;
    /**
     * Reset the counter.
     */
    reset(): void;
}
/**
 * Frame time tracker with averaging.
 */
declare class FrameTimeTracker {
    private times;
    private maxSamples;
    private lastTime;
    constructor(maxSamples?: number);
    /**
     * Get average frame time in ms.
     */
    get average(): number;
    /**
     * Get min frame time.
     */
    get min(): number;
    /**
     * Get max frame time.
     */
    get max(): number;
    /**
     * Call this every frame.
     */
    tick(): void;
    /**
     * Reset the tracker.
     */
    reset(): void;
}

/**
 * Lighting Estimator - WASM Wrapper
 *
 * Provides JavaScript interface to the Rust lighting estimation module.
 * Analyzes camera frames to estimate scene lighting conditions.
 */
/**
 * Lighting estimate from a single frame analysis.
 */
interface LightingEstimate {
    /** Ambient light intensity (0.0-1.0) */
    ambient_intensity: number;
    /** Ambient light color in normalized RGB [r, g, b] */
    ambient_color: [number, number, number];
    /** Directional light intensity (0.0-1.0) */
    directional_intensity: number;
    /** Directional light direction as unit vector [x, y, z] */
    directional_direction: [number, number, number];
    /** Correlated color temperature in Kelvin (typically 2000-10000K) */
    color_temperature: number;
    /** Overall confidence in the estimate (0.0-1.0) */
    confidence: number;
}
/**
 * Configuration for the lighting estimator.
 */
interface LightingEstimatorConfig {
    /** Smoothing factor for temporal filtering (0.0-0.99, default 0.8) */
    smoothing?: number;
    /** Analysis interval in frames (default 6, ~10 FPS at 60 FPS input) */
    analysisInterval?: number;
}
/**
 * The engine's `LightingEstimatorHandle`, as far as this wrapper uses it.
 */
interface WasmLightingEstimatorHandle {
    set_analysis_interval(interval: number): void;
    reset(): void;
    analyze_frame(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): LightingEstimate;
    get_estimate(): LightingEstimate;
    ambient_intensity(): number;
    ambient_color(): Float32Array;
    directional_intensity(): number;
    directional_direction(): Float32Array;
    color_temperature(): number;
    confidence(): number;
    free?(): void;
}
/**
 * The class the engine's module offers for it.
 */
interface WasmLightingEstimatorClass {
    new (): WasmLightingEstimatorHandle;
    with_smoothing?(smoothing: number): WasmLightingEstimatorHandle;
}
/**
 * Lighting Estimator class.
 *
 * Wraps the WASM lighting estimation module and provides a convenient
 * JavaScript API for analyzing camera frames.
 *
 * @example
 * ```typescript
 * const estimator = new LightingEstimator({ smoothing: 0.7 });
 *
 * // In your render loop:
 * const estimate = estimator.analyzeFrame(imageData);
 * if (estimate.confidence > 0.5) {
 *   ambientLight.intensity = estimate.ambient_intensity;
 *   directionalLight.intensity = estimate.directional_intensity;
 * }
 * ```
 */
declare class LightingEstimator {
    private handle;
    private config;
    private lastEstimate;
    private wasmModule;
    constructor(config?: LightingEstimatorConfig);
    /**
     * Initialize the estimator with a WASM module.
     *
     * @param wasmModule - The loaded WASM module containing LightingEstimatorHandle
     */
    init(wasmModule: {
        LightingEstimatorHandle: WasmLightingEstimatorClass;
    }): void;
    /**
     * Check if the estimator is ready (WASM loaded).
     */
    get isReady(): boolean;
    /**
     * Analyze a frame and return the lighting estimate.
     *
     * @param imageData - ImageData from canvas or video frame
     * @returns Lighting estimate for the frame
     */
    analyzeFrame(imageData: ImageData): LightingEstimate;
    /**
     * Analyze raw RGBA data.
     *
     * @param rgba - RGBA pixel data as Uint8ClampedArray
     * @param width - Image width in pixels
     * @param height - Image height in pixels
     * @returns Lighting estimate for the frame
     */
    analyzeRgba(rgba: Uint8ClampedArray, width: number, height: number): LightingEstimate;
    /**
     * Get the current estimate without processing a new frame.
     */
    getEstimate(): LightingEstimate;
    /**
     * Reset the estimator state.
     */
    reset(): void;
    /**
     * Get individual estimate properties (for convenience).
     */
    get ambientIntensity(): number;
    get ambientColor(): [number, number, number];
    get directionalIntensity(): number;
    get directionalDirection(): [number, number, number];
    get colorTemperature(): number;
    get confidence(): number;
    /**
     * Set the analysis interval (frames between full analysis).
     */
    setAnalysisInterval(interval: number): void;
    /**
     * Destroy the estimator and free resources.
     */
    destroy(): void;
}
/**
 * Convert color temperature in Kelvin to RGB.
 *
 * Uses Tanner Helland's algorithm for approximation.
 *
 * @param kelvin - Color temperature in Kelvin (1000-40000)
 * @returns RGB color as [r, g, b] (0.0-1.0)
 */
declare function colorTemperatureToRgb(kelvin: number): [number, number, number];
/**
 * Convert RGB color to a hex integer (useful for Three.js).
 *
 * @param rgb - RGB color as [r, g, b] (0.0-1.0)
 * @returns Hex color integer
 */
declare function rgbToHex(rgb: [number, number, number]): number;

/**
 * Lighting Manager - Three.js Integration
 *
 * Provides automatic lighting updates for Three.js scenes based on
 * real-time lighting estimation from camera frames.
 */

/**
 * Vector3-like type for light direction.
 */
interface Vec3$1 {
    x: number;
    y: number;
    z: number;
}
/**
 * Generic 3D object type (compatible with Three.js Object3D).
 */
interface Object3D {
    position?: Vec3$1;
    intensity?: number;
    color?: {
        setHex: (hex: number) => void;
    };
}
/**
 * Callbacks for creating and updating Three.js lights.
 *
 * This pattern allows the manager to work without directly depending on Three.js.
 */
interface LightingCallbacks {
    /** Create an ambient light with given color and intensity */
    createAmbientLight: (color: number, intensity: number) => Object3D;
    /** Create a directional light with given color, intensity, and direction */
    createDirectionalLight: (color: number, intensity: number, direction: Vec3$1) => Object3D;
    /** Update an existing ambient light */
    updateAmbientLight: (light: Object3D, color: number, intensity: number) => void;
    /** Update an existing directional light */
    updateDirectionalLight: (light: Object3D, color: number, intensity: number, direction: Vec3$1) => void;
}
/**
 * Configuration for the lighting manager.
 */
interface LightingManagerConfig {
    /** Enable lighting estimation (default true) */
    enableEstimation?: boolean;
    /** Minimum time between updates in ms (default 100) */
    updateFrequency?: number;
    /** Temporal smoothing factor (0.0-0.99, default 0.8) */
    smoothing?: number;
    /** Automatically create lights if not provided (default true) */
    autoCreateLights?: boolean;
    /** Minimum confidence threshold for applying updates (default 0.3) */
    minConfidence?: number;
    /** Base ambient intensity multiplier (default 0.5) */
    ambientIntensityScale?: number;
    /** Base directional intensity multiplier (default 0.8) */
    directionalIntensityScale?: number;
}
/**
 * Event types for lighting manager.
 */
type LightingEventType = 'lightingUpdated' | 'confidenceChanged';
/**
 * Lighting Manager class.
 *
 * Manages real-time lighting updates for Three.js scenes based on
 * camera frame analysis.
 *
 * @example
 * ```typescript
 * import * as THREE from 'three';
 *
 * const manager = new LightingManager({
 *   createAmbientLight: (color, intensity) => new THREE.AmbientLight(color, intensity),
 *   createDirectionalLight: (color, intensity, dir) => {
 *     const light = new THREE.DirectionalLight(color, intensity);
 *     light.position.set(dir.x * 10, -dir.y * 10, -dir.z * 10);
 *     return light;
 *   },
 *   updateAmbientLight: (light, color, intensity) => {
 *     light.color.setHex(color);
 *     light.intensity = intensity;
 *   },
 *   updateDirectionalLight: (light, color, intensity, dir) => {
 *     light.color.setHex(color);
 *     light.intensity = intensity;
 *     light.position.set(dir.x * 10, -dir.y * 10, -dir.z * 10);
 *   },
 * });
 *
 * scene.add(manager.ambientLight!);
 * scene.add(manager.directionalLight!);
 *
 * // In render loop:
 * manager.update(imageData);
 * ```
 */
declare class LightingManager {
    private estimator;
    private callbacks;
    private config;
    private _ambientLight;
    private _directionalLight;
    private lastUpdateTime;
    private eventHandlers;
    private lastConfidenceState;
    constructor(callbacks: LightingCallbacks, config?: LightingManagerConfig);
    /**
     * Initialize with WASM module.
     */
    init(wasmModule: Parameters<LightingEstimator['init']>[0]): void;
    /**
     * Check if the manager is ready (WASM loaded).
     */
    get isReady(): boolean;
    /**
     * Get the ambient light object.
     */
    get ambientLight(): Object3D | null;
    /**
     * Get the directional light object.
     */
    get directionalLight(): Object3D | null;
    /**
     * Get the current lighting estimate.
     */
    getEstimate(): LightingEstimate;
    /**
     * Update lighting based on a new frame.
     *
     * @param imageData - ImageData from canvas or video frame
     * @returns The lighting estimate, or null if update was skipped
     */
    update(imageData: ImageData): LightingEstimate | null;
    /**
     * Manually apply a lighting estimate to the lights.
     */
    applyEstimate(estimate: LightingEstimate): void;
    /**
     * Enable or disable lighting estimation.
     */
    setEnabled(enabled: boolean): void;
    /**
     * Set the update frequency in milliseconds.
     */
    setUpdateFrequency(ms: number): void;
    /**
     * Set the minimum confidence threshold.
     */
    setMinConfidence(confidence: number): void;
    /**
     * Subscribe to an event.
     *
     * @param event - Event type
     * @param handler - Event handler
     */
    on(event: LightingEventType, handler: (estimate: LightingEstimate) => void): void;
    /**
     * Unsubscribe from an event.
     *
     * @param event - Event type
     * @param handler - Event handler
     */
    off(event: LightingEventType, handler: (estimate: LightingEstimate) => void): void;
    /**
     * Reset the lighting manager state.
     */
    reset(): void;
    /**
     * Destroy the manager and free resources.
     */
    destroy(): void;
    /**
     * Create lights using the callbacks.
     */
    private createLights;
    /**
     * Emit an event to all handlers.
     */
    private emit;
}
/**
 * Create a default Three.js lighting callbacks object.
 *
 * This is a convenience function for common Three.js usage.
 * Requires Three.js to be available in the environment.
 *
 * @param THREE - The Three.js module
 * @returns Lighting callbacks object
 */
declare function createThreeLightingCallbacks(THREE: {
    AmbientLight: new (color: number, intensity: number) => Object3D;
    DirectionalLight: new (color: number, intensity: number) => Object3D;
}): LightingCallbacks;

/**
 * Coordinate System Utilities for QUAR SDK
 *
 * Handles conversions between different coordinate systems:
 * - CV (Computer Vision): Y down, Z forward, right-handed
 * - Three.js / WebGL: Y up, Z backward, right-handed
 * - Device sensors: Various orientations based on device
 *
 * Reference frames:
 * - World frame: Gravity-aligned, Y up (Three.js convention)
 * - Camera frame: Camera-relative, used during tracking
 * - Screen frame: 2D pixel coordinates
 */
/**
 * 3D vector type.
 */
interface Vec3 {
    x: number;
    y: number;
    z: number;
}
/**
 * Quaternion type (Hamilton convention: x, y, z, w).
 */
interface Quaternion {
    x: number;
    y: number;
    z: number;
    w: number;
}
/**
 * 4x4 transformation matrix (column-major, like Three.js).
 */
type Mat4 = Float32Array;
/**
 * Coordinate system convention.
 */
type CoordinateSystem = 'cv' | 'threejs' | 'device';
/**
 * Convert a position from CV coordinates to Three.js coordinates.
 *
 * CV: Y down, Z forward (into scene)
 * Three.js: Y up, Z backward (toward viewer)
 *
 * @param position - Position in CV coordinates
 * @returns Position in Three.js coordinates
 */
declare function cvToThreePosition(position: Vec3): Vec3;
/**
 * Convert a position from Three.js coordinates to CV coordinates.
 *
 * @param position - Position in Three.js coordinates
 * @returns Position in CV coordinates
 */
declare function threeToCvPosition(position: Vec3): Vec3;
/**
 * Convert a quaternion from CV coordinates to Three.js coordinates.
 *
 * The conversion negates Y and Z components to account for
 * the flipped Y and Z axes.
 *
 * @param quaternion - Quaternion in CV coordinates
 * @returns Quaternion in Three.js coordinates
 */
declare function cvToThreeQuaternion(quaternion: Quaternion): Quaternion;
/**
 * Convert a quaternion from Three.js coordinates to CV coordinates.
 *
 * @param quaternion - Quaternion in Three.js coordinates
 * @returns Quaternion in CV coordinates
 */
declare function threeToCvQuaternion(quaternion: Quaternion): Quaternion;
/**
 * Convert a vector from the device's axes to the rear camera's.
 *
 * Device axes (as `devicemotion` uses them): X to the right edge, Y to the
 * top edge, Z out of the screen, whichever way the device is held.
 * Camera axes (computer vision): X right, Y down, Z forward, for the
 * picture as it is shown upright on the screen.
 *
 * The picture is upright for however the device is turned, so the vector is
 * first turned by the screen's angle (`screen.orientation.angle`: 90 when
 * the device's top edge points left) and then Y and Z change sign, the
 * camera being on the back and its Y running down. This is the conversion
 * the engine itself applies to the gyroscope.
 *
 * @param deviceAccel - Vector in device axes
 * @param orientation - The screen's angle in degrees (0, 90, 180, 270 or -90)
 * @returns The vector in camera axes
 */
declare function deviceToCameraAccel(deviceAccel: Vec3, orientation?: number): Vec3;
/**
 * Convert device gyroscope data to camera frame.
 *
 * @param deviceGyro - Device gyroscope reading (rad/s)
 * @param orientation - Device orientation angle
 * @returns Angular velocity in camera frame
 */
declare function deviceToCameraGyro(deviceGyro: Vec3, orientation?: number): Vec3;
/**
 * Vertical field of view, in degrees, for a virtual camera whose picture is
 * laid over a camera frame that fills a view the way CSS `object-fit: cover`
 * does (scaled until it covers the view, the overflow cropped).
 *
 * The engine assumes a field of view along the *longer* side of the frame.
 * A virtual camera has to see exactly what the visible part of the frame
 * shows, or virtual objects will not sit on the picture.
 *
 * @param frameWidth - Camera frame width in pixels
 * @param frameHeight - Camera frame height in pixels
 * @param viewWidth - Width of the view (canvas) the frame is shown in
 * @param viewHeight - Height of the view
 * @param fieldOfViewLongSide - The engine's field of view along the
 *   frame's longer side, in degrees (`Tracker6DoF.fieldOfView`, 70 by default)
 */
declare function coverFieldOfViewY(frameWidth: number, frameHeight: number, viewWidth: number, viewHeight: number, fieldOfViewLongSide?: number): number;
/**
 * Normalize screen coordinates to NDC (Normalized Device Coordinates).
 *
 * @param screenX - Pixel X coordinate
 * @param screenY - Pixel Y coordinate
 * @param width - Screen width in pixels
 * @param height - Screen height in pixels
 * @returns NDC coordinates (-1 to 1)
 */
declare function screenToNDC(screenX: number, screenY: number, width: number, height: number): {
    x: number;
    y: number;
};
/**
 * Convert NDC coordinates to screen coordinates.
 *
 * @param ndcX - NDC X coordinate (-1 to 1)
 * @param ndcY - NDC Y coordinate (-1 to 1)
 * @param width - Screen width in pixels
 * @param height - Screen height in pixels
 * @returns Screen pixel coordinates
 */
declare function ndcToScreen(ndcX: number, ndcY: number, width: number, height: number): {
    x: number;
    y: number;
};
/**
 * Create a rotation matrix from a quaternion.
 *
 * @param q - Quaternion (x, y, z, w)
 * @returns 4x4 rotation matrix (column-major)
 */
declare function quaternionToMat4(q: Quaternion): Mat4;
/**
 * Create a transformation matrix from position and rotation.
 *
 * @param position - Translation vector
 * @param quaternion - Rotation quaternion
 * @returns 4x4 transformation matrix (column-major)
 */
declare function poseToMat4(position: Vec3, quaternion: Quaternion): Mat4;
/**
 * Invert a 4x4 transformation matrix.
 *
 * Assumes the matrix is a rigid transformation (rotation + translation).
 * For rigid transforms: M^-1 = [R^T | -R^T * t]
 *
 * @param mat - 4x4 transformation matrix
 * @returns Inverted matrix
 */
declare function invertMat4(mat: Mat4): Mat4;
/**
 * Multiply two 4x4 matrices.
 *
 * @param a - First matrix
 * @param b - Second matrix
 * @returns Product matrix (a * b)
 */
declare function multiplyMat4(a: Mat4, b: Mat4): Mat4;
/**
 * Transform a point by a 4x4 matrix.
 *
 * @param mat - Transformation matrix
 * @param point - Point to transform
 * @returns Transformed point
 */
declare function transformPoint(mat: Mat4, point: Vec3): Vec3;
/**
 * Transform a direction by a 4x4 matrix (ignores translation).
 *
 * @param mat - Transformation matrix
 * @param dir - Direction to transform
 * @returns Transformed direction
 */
declare function transformDirection(mat: Mat4, dir: Vec3): Vec3;
/**
 * Normalize a vector.
 *
 * @param v - Vector to normalize
 * @returns Normalized vector
 */
declare function normalize(v: Vec3): Vec3;
/**
 * Compute the dot product of two vectors.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Dot product
 */
declare function dot(a: Vec3, b: Vec3): number;
/**
 * Compute the cross product of two vectors.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Cross product
 */
declare function cross(a: Vec3, b: Vec3): Vec3;
/**
 * Compute the length of a vector.
 *
 * @param v - Vector
 * @returns Length
 */
declare function length(v: Vec3): number;
/**
 * Subtract two vectors.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Difference (a - b)
 */
declare function subtract(a: Vec3, b: Vec3): Vec3;
/**
 * Add two vectors.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Sum (a + b)
 */
declare function add(a: Vec3, b: Vec3): Vec3;
/**
 * Scale a vector.
 *
 * @param v - Vector
 * @param s - Scale factor
 * @returns Scaled vector
 */
declare function scale(v: Vec3, s: number): Vec3;
/**
 * Linearly interpolate between two vectors.
 *
 * @param a - Start vector
 * @param b - End vector
 * @param t - Interpolation factor (0-1)
 * @returns Interpolated vector
 */
declare function lerp(a: Vec3, b: Vec3, t: number): Vec3;
/**
 * Spherically interpolate between two quaternions.
 *
 * @param a - Start quaternion
 * @param b - End quaternion
 * @param t - Interpolation factor (0-1)
 * @returns Interpolated quaternion
 */
declare function slerp(a: Quaternion, b: Quaternion, t: number): Quaternion;
/**
 * Multiply two quaternions.
 *
 * @param a - First quaternion
 * @param b - Second quaternion
 * @returns Product quaternion
 */
declare function multiplyQuaternion(a: Quaternion, b: Quaternion): Quaternion;
/**
 * Invert a quaternion.
 *
 * @param q - Quaternion to invert
 * @returns Inverted (conjugate) quaternion
 */
declare function invertQuaternion(q: Quaternion): Quaternion;
/**
 * Create a quaternion from axis-angle representation.
 *
 * @param axis - Rotation axis (normalized)
 * @param angle - Rotation angle in radians
 * @returns Quaternion
 */
declare function axisAngleToQuaternion(axis: Vec3, angle: number): Quaternion;
/**
 * Create a quaternion from Euler angles (XYZ order).
 *
 * @param x - Rotation around X axis in radians
 * @param y - Rotation around Y axis in radians
 * @param z - Rotation around Z axis in radians
 * @returns Quaternion
 */
declare function eulerToQuaternion(x: number, y: number, z: number): Quaternion;
/**
 * Identity quaternion.
 */
declare const IDENTITY_QUATERNION: Readonly<Quaternion>;
/**
 * Zero vector.
 */
declare const ZERO_VEC3: Readonly<Vec3>;
/**
 * Up vector (Y up, Three.js convention).
 */
declare const UP_VEC3: Readonly<Vec3>;
/**
 * Forward vector (negative Z, Three.js convention).
 */
declare const FORWARD_VEC3: Readonly<Vec3>;
/**
 * Right vector (positive X).
 */
declare const RIGHT_VEC3: Readonly<Vec3>;

/**
 * Utilities Module for QUAR SDK
 *
 * Provides common utilities and helpers:
 * - Coordinate system conversions
 * - Matrix and vector operations
 * - Quaternion math
 */

type index_d_CoordinateSystem = CoordinateSystem;
declare const index_d_FORWARD_VEC3: typeof FORWARD_VEC3;
declare const index_d_IDENTITY_QUATERNION: typeof IDENTITY_QUATERNION;
type index_d_Mat4 = Mat4;
type index_d_Quaternion = Quaternion;
declare const index_d_RIGHT_VEC3: typeof RIGHT_VEC3;
declare const index_d_UP_VEC3: typeof UP_VEC3;
type index_d_Vec3 = Vec3;
declare const index_d_ZERO_VEC3: typeof ZERO_VEC3;
declare const index_d_add: typeof add;
declare const index_d_axisAngleToQuaternion: typeof axisAngleToQuaternion;
declare const index_d_coverFieldOfViewY: typeof coverFieldOfViewY;
declare const index_d_cross: typeof cross;
declare const index_d_cvToThreePosition: typeof cvToThreePosition;
declare const index_d_cvToThreeQuaternion: typeof cvToThreeQuaternion;
declare const index_d_deviceToCameraAccel: typeof deviceToCameraAccel;
declare const index_d_deviceToCameraGyro: typeof deviceToCameraGyro;
declare const index_d_dot: typeof dot;
declare const index_d_eulerToQuaternion: typeof eulerToQuaternion;
declare const index_d_invertMat4: typeof invertMat4;
declare const index_d_invertQuaternion: typeof invertQuaternion;
declare const index_d_length: typeof length;
declare const index_d_lerp: typeof lerp;
declare const index_d_multiplyMat4: typeof multiplyMat4;
declare const index_d_multiplyQuaternion: typeof multiplyQuaternion;
declare const index_d_ndcToScreen: typeof ndcToScreen;
declare const index_d_normalize: typeof normalize;
declare const index_d_poseToMat4: typeof poseToMat4;
declare const index_d_quaternionToMat4: typeof quaternionToMat4;
declare const index_d_scale: typeof scale;
declare const index_d_screenToNDC: typeof screenToNDC;
declare const index_d_slerp: typeof slerp;
declare const index_d_subtract: typeof subtract;
declare const index_d_threeToCvPosition: typeof threeToCvPosition;
declare const index_d_threeToCvQuaternion: typeof threeToCvQuaternion;
declare const index_d_transformDirection: typeof transformDirection;
declare const index_d_transformPoint: typeof transformPoint;
declare namespace index_d {
  export { index_d_FORWARD_VEC3 as FORWARD_VEC3, index_d_IDENTITY_QUATERNION as IDENTITY_QUATERNION, index_d_RIGHT_VEC3 as RIGHT_VEC3, index_d_UP_VEC3 as UP_VEC3, index_d_ZERO_VEC3 as ZERO_VEC3, index_d_add as add, index_d_axisAngleToQuaternion as axisAngleToQuaternion, index_d_coverFieldOfViewY as coverFieldOfViewY, index_d_cross as cross, index_d_cvToThreePosition as cvToThreePosition, index_d_cvToThreeQuaternion as cvToThreeQuaternion, index_d_deviceToCameraAccel as deviceToCameraAccel, index_d_deviceToCameraGyro as deviceToCameraGyro, index_d_dot as dot, index_d_eulerToQuaternion as eulerToQuaternion, index_d_invertMat4 as invertMat4, index_d_invertQuaternion as invertQuaternion, index_d_length as length, index_d_lerp as lerp, index_d_multiplyMat4 as multiplyMat4, index_d_multiplyQuaternion as multiplyQuaternion, index_d_ndcToScreen as ndcToScreen, index_d_normalize as normalize, index_d_poseToMat4 as poseToMat4, index_d_quaternionToMat4 as quaternionToMat4, index_d_scale as scale, index_d_screenToNDC as screenToNDC, index_d_slerp as slerp, index_d_subtract as subtract, index_d_threeToCvPosition as threeToCvPosition, index_d_threeToCvQuaternion as threeToCvQuaternion, index_d_transformDirection as transformDirection, index_d_transformPoint as transformPoint };
  export type { index_d_CoordinateSystem as CoordinateSystem, index_d_Mat4 as Mat4, index_d_Quaternion as Quaternion, index_d_Vec3 as Vec3 };
}

/**
 * Keeping how the engine reads a device's gyroscope from one visit to the
 * next.
 *
 * Browsers disagree about which axis each of the three rotation rates
 * belongs to, and devices about how late a camera frame is stamped, so the
 * engine works both out from the picture. That takes the first second or so
 * of a session, and it is a fact about the device, not about the session:
 * what was found once can be handed to the next tracker
 * (`Tracker6DoFOptions.gyroReading`), which then has the gyroscope from its
 * first frame. The reading stays on trial there, so a stale one does no
 * lasting harm.
 */

/** Where the reading is kept in `localStorage`. */
declare const GYRO_READING_KEY = "quar-gyro-reading";
/**
 * The reading kept on this device, or null if there is none (or no storage,
 * or nothing sensible in it).
 */
declare function loadGyroReading(): GyroReading | null;
/**
 * Keep a reading for the next visit.
 * @returns whether it could be kept
 */
declare function saveGyroReading(reading: GyroReading): boolean;
/** Forget the reading kept on this device (the engine has dropped it). */
declare function forgetGyroReading(): void;

/**
 * QUAR SDK: AR on the web, written once.
 *
 * `ARSession` runs on the QUAR engine (this project's Rust core, given the
 * camera and the motion sensors: an iPhone, and anywhere the browser has no
 * AR of its own) or on the browser's own AR (WebXR: Chrome and Samsung
 * Internet on Android phones with Google's ARCore), and reports one world,
 * the same surfaces, hit tests and anchors on both. Below it are the
 * engine's own wrappers: the tracker, the motion sensors, light estimation
 * and the worker.
 * @packageDocumentation
 */

/**
 * What this browser offers the engine: the camera, the motion sensors,
 * WebAssembly, workers and shared memory. Whether the browser has AR of its
 * own is a question for `ARSession.supportsWebXR()`, which has to ask the
 * browser and so answers later.
 */
declare function checkCompatibility(): CompatibilityResult;

export { AFRAME_COMPONENTS, ARSession, ARSessionError, AdaptiveQuality, BUFFER_CONTROL_EMPTY, BUFFER_CONTROL_FILLED, BUFFER_CONTROL_OFFSET, BUFFER_CONTROL_PROCESSING, BUFFER_CONTROL_WRITING, BUFFER_DATA_OFFSET, CHECK_LEAST_OPENING, CHECK_LEAST_SIGHTINGS, CHECK_MOST_SIGHTINGS, COACHING_GONE_AFTER_MS, COACHING_SETTLE_MS, COACHING_SHOWN_AT_LEAST_MS, COACHING_WORDS, CalibrationState, CameraBackdrop, Coaching, ComplementaryFilter, index_d as CoordinateUtils, DEFAULT_FIELD_OF_VIEW, DEFAULT_WORKER_CONFIG, DebugOverlay, DistanceCheck, EngineAnchors, FIELD_OF_VIEW_KEY, FOLLOW_AFTER_DEG, FPSCounter, FRAME_RATE_SMOOTHING_MS, FrameGrabber, FrameRate, FrameTimeTracker, FrameTimer, GESTURE_QUIET_MS, GRAB_MARGIN_DEG, GRAB_MARGIN_PX, GYRO_READING_KEY, Gestures, HEADSET_COACHING_WORDS, IMUFilter, IMUManager, IMURingBuffer, IMUState, KEPT_KEY_PREFIX, Levelling, LightingEstimator, LightingManager, LowPassFilter, MOST_KEPT, PANEL_PX_PER_M, PANEL_WIDTH, PHOTO_LONGEST, PICTURE_WAY_PROBE_EVERY, PINCH_DEAD, PerformanceDashboard, PermissionState, PictureWay, PointerRay, QualityLevel, ROOM_EMPTY_AFTER_MS, ROOM_OCCLUDER_ORDER, RingBuffer, RoomOccluder, SIZE_CATCH, SIZE_LEAST, SIZE_MOST, SettledAdvice, SharedFrameBuffer, SurfaceOutlines, TAP_MS, TAP_PX, TOO_FAST_DEG_PER_FRAME, TOO_FAST_DEG_PER_S, TURN_HELD_MS, TWIST_DEAD_DEG, TargetAnchor, Tracker6DoF, TrackerWorker, TransferableFrameBuffer, TurnMeter, VIDEO_FRAME_RATE, VIDEO_LONGEST, VIDEO_TYPES, Vector3Filter, WAY_UP_KEY, WorkerBridge, WorkerErrorCode, XRPanel, activate, add$1 as add, adviceFor, aframeSession, backdropFromAddress, between, calculateBufferSize, cameraErrorMessage, cameraFieldOfView, canRecord, checkCompatibility, choose, coachingState, colorTemperatureToRgb, coverRect, createThreeLightingCallbacks, createTracker6DoF, currentMotionWatcher, cut, diagonalsMeet, engineFocal, eventTaken, flipYZ, flipYZQuat, forgetGyroReading, frameTime, getQualitySettings, gyroLabel, gyroReadingGiven, intrinsicsFrom, isDeviceMotionSupported, isSharedArrayBufferAvailable, isTap, isThePages, isWorkerAvailable, isWorkerPipelineAvailable, landingInWorld, layOut, lineOfSight, loadGyroReading, magnitude, measure, measureAsync, nameOf, newTracker, noteGyroReading, onVideoFrame, onVideoResize, orientationReading, outsideOutline, pictureSizeFor, preferenceFromAddress, processingSize, readPanel, registerAFrame, rememberedGyroReading, requestSensorAccess, requiresPermission, rgbToHex, rotationReading, sameTarget, saveGyroReading, scale$1 as scale, screenAngle, seenAt, seenCode, serveTracker, setCameraFieldOfView, shareAlong, shiftBetween, shiftFromTurn, shown, signatureOf, sizedShare, slideEnd, slideTo, slowDownAdvice, startCamera, stopCamera, subtract$1 as subtract, surfacesInWorld, takeEvent, targetAt, threadFromAddress, tooFastFor, trackFrame, trackerPoseToPose3D, turnBetween, turnedOver, unfeedTracker, videoTypeFor, vrInsteadOfAR, vrSupported, wallAxes, watchMotion, watchOrientation, webKitAgent, webxrSupported, whereLinesMeet, wordsOf, wrap, zeroBias, zeroVector3 };
export type { AFrameEntity, AFrameLike, AFrameScene, AFrameSessionOptions, ARBackendName, ARBox, ARCameraFrame, ARCameraPicture, ARCapabilities, ARFrame, ARHit, ARKeptThing, ARLight, ARLoop, ARMesh, ARPhotoOptions, ARPointer, ARPreference, ARPressTaker, ARRecording, ARRecordingOptions, ARScaleFrom, ARSessionOptions, ARSightLine, ARSurface, ARTrackingState, AdaptiveConfig, AnchorTracker, BackdropMode, BackdropSource, CameraOptions, CoachedSession, CoachingAdvice, CoachingOptions, CoachingState, CoachingTopic, CompatibilityResult, ConfigMessage, DashboardConfig, DebugOverlayConfig, DebugStats, DistanceMeasure, EngineAnchor, EngineDetails, EngineModule, EngineSource, EngineThread, ErrorMessage, FrameMessage, FrameReport, FrameResult, FrameTiming, FrameWay, FromWorker, GestureChange, GestureKind, GestureOptions, GestureSession, GestureSizeFrom, GyroAxisOrder, GyroReading, GyroStatus, GyroWaitingFor, Holdable, IMUBias, IMUConfig, IMUEvents, IMUReading, InitMessage, KeptGyroReading, Landing, LayOutOptions, LightingCallbacks, LightingEstimate, LightingEstimatorConfig, LightingEventType, LightingManagerConfig, MainToWorkerMessage, Measure, MetresWaitingFor, MetricsMessage, MotionMessage, MotionWatcher, Object3D, Orientation, OrientationWatcher, PanelBox, PanelButton, PanelDraw, PanelItem, PanelLayout, PanelOption, PanelSession, PanelTarget, PictureLook, PictureSeenFrom, PictureWayState, PointerRayOptions, PointerSource, Pose3D, Pose6DoF, PoseMessage, PoseResult, QrReading, QualitySettings, RawAcceleration, RawOrientation, RawRotationRate, ReadyMessage, ResetMessage, RgbaFrame, RoomOccluderOptions, RoomSource, RotationRateSink, SeeingCamera, SeenCode, SensorReading, SlowDownOptions, StatusMessage, Surface, SurfaceColours, TargetSighting, TerminateMessage, ThingBox, TimingStats, ToWorker, Tracker6DoFOptions, TrackerFrame, TrackerPose, TrackerStats, TrackingConfidence, Triple, Units, UpSource, Vec3$1 as Vec3, Vector3, VideoFrameInfo, WasmLightingEstimatorClass, WasmLightingEstimatorHandle, WasmTracker6DoF, WorkerBridgeCallbacks, WorkerBridgeConfig, WorkerConfig, WorkerMetrics, WorkerScope, WorkerStatus, WorkerToMainMessage, XRPanelOptions };
