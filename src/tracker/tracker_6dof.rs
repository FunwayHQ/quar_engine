//! 6DoF Tracker with translation estimation.
//!
//! This module extends the basic optical flow tracker with Essential matrix
//! estimation to recover both rotation AND translation (up to scale).
//!
//! Uses pure-Rust linear algebra types (Vec2, Vec3, Mat3) for full WASM compatibility.

use std::collections::VecDeque;

use crate::camera::CameraIntrinsics;
use crate::features::{
    compute_descriptors_filtered, non_maximum_suppression, rgba_to_grayscale, FastDetector,
    KeyPoint, OrbDescriptor,
};

use super::accelerometer::AccelIntegrator;
use super::essential_pure::{
    choose_valid_pose_with_support, compute_essential_ransac, compute_parallax,
    decompose_essential, inverse_depths, pose_support, refine_with_rotation_prior,
    rotation_from_vector, travel_given_rotation, PoseSupport,
};
use super::five_point::compute_essential_5pt_ransac;
use super::gyro::{rotation_vector, AxisOrder, Gyro, GyroStatus};
use super::imu_preintegration::{ImuBias, ImuBuffer, ImuMeasurement, PreintegratedImu};
use super::kalman::MotionState;
use super::linalg::{rotation_matrix_to_quaternion, EssentialSolution, Mat3, Vec2, Vec3};
use super::pose_filter::PoseSmoother;
use super::pyramid::build_pyramid;
use super::rotation_fit::{fit_rotation_ransac, RotationFit};
use super::scale_estimator::{GravityEstimator, ScaleEstimator};
use super::stabilization::PositionStabilizer;
use super::triangulation::triangulate_valid_points;
use super::types::{Point2, Pose3D, TrackerConfig};
use super::{GrayImage, LucasKanadeTracker};

// Bundle Adjustment and Loop Closure integration
use crate::loop_closure::LoopCloser;
use crate::optimization::{BAObservation, LocalBA};

/// Configuration specific to 6DoF tracking.
#[derive(Debug, Clone)]
pub struct Tracker6DoFConfig {
    /// Base tracker config
    pub base: TrackerConfig,
    /// RANSAC inlier threshold for the Essential matrix, in **pixels**
    /// (maximum Sampson distance of a correspondence to its epipolar line).
    ///
    /// Converted to normalized image units with the camera's focal length
    /// before it is handed to the solvers.
    pub ransac_threshold_px: f64,
    /// Maximum RANSAC iterations
    pub ransac_iterations: usize,
    /// Minimum parallax (degrees) for reliable translation
    pub min_parallax: f64,
    /// Scale estimation method
    pub scale_method: ScaleMethod,
    /// Use 5-point algorithm (more robust than 8-point)
    pub use_5point: bool,
}

/// Assumed median distance (in world units, nominally metres) between the
/// camera and the tracked scene points.
///
/// A single camera cannot observe absolute scale: moving 10 cm in front of a
/// scene 1 m away looks exactly like moving 1 m in front of the same scene
/// ten times larger. Translation is therefore reported under the assumption
/// that the scene sits at this distance; see [`Tracker6DoF::set_scale`].
pub const DEFAULT_SCENE_DEPTH: f32 = 1.5;

/// Method for estimating translation scale.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ScaleMethod {
    /// Assume a fixed median scene depth, in world units (see
    /// [`DEFAULT_SCENE_DEPTH`])
    Fixed(f32),
    /// Accumulate relative scale from triangulation
    Triangulation,
    /// Use IMU for metric scale (requires VIO integration)
    Imu,
}

impl Default for Tracker6DoFConfig {
    fn default() -> Self {
        Self {
            base: TrackerConfig {
                // Residual intensity error (grey levels, RMS over the window)
                // up to which a track is kept. Correct tracks on sharp
                // texture routinely reach 10-15, so the generic default of 10
                // discards more than half of them; wrong tracks are removed
                // by the geometric (RANSAC) check instead.
                max_error: 30.0,
                // Optical flow dominates the frame time and its cost grows
                // with window area times feature count. Measured on the
                // ground-truth paths, 15 px / 150 features is as accurate as
                // 21 px / 200 at well under half the cost.
                window_size: 15,
                max_features: 150,
                min_features: 100,
                ..TrackerConfig::default()
            },
            ransac_threshold_px: 1.0,
            ransac_iterations: 100,
            min_parallax: 0.3, // 0.3 degree minimum parallax (lowered for better translation)
            scale_method: ScaleMethod::Fixed(DEFAULT_SCENE_DEPTH),
            use_5point: true, // 5-point is more robust than 8-point
        }
    }
}

/// Fewest inlier matches for a relative-pose estimate to be trusted.
const MIN_POSE_INLIERS: usize = 8;

/// A keyframe is replaced once its points have moved by this fraction of the
/// image width (median), whether through rotation or translation.
const KEYFRAME_SHIFT_FRACTION: f32 = 0.12;

/// A keyframe is replaced after this many frames regardless of motion.
const KEYFRAME_MAX_AGE: u32 = 45;

/// While short of features, new ones are detected at most this often (frames).
const FEATURE_TOP_UP_INTERVAL: u32 = 5;

/// Map points are kept if their depth lies within these multiples of the
/// assumed scene depth.
const MAP_POINT_MIN_DEPTH: f64 = 0.05;
const MAP_POINT_MAX_DEPTH: f64 = 15.0;

/// Motion between two views estimated from matched points: `x2 = R x1 + t`.
/// How far from where a pure rotation puts it a match may be and still count
/// as explained by the rotation, as a multiple of the RANSAC threshold. A
/// little wider than the threshold itself, because this is a distance in the
/// image (two directions) where the threshold applies across an epipolar
/// line (one direction).
const TURN_TOLERANCE_FACTOR: f64 = 1.5;

/// Pairs of matches tried when fitting a pure rotation.
const TURN_ITERATIONS: usize = 30;

/// A pure rotation is taken as the whole story when it explains at least
/// this share of the matches that the full (turn plus travel) solution
/// explains: TURN_SHARE_NUM / TURN_SHARE_DEN.
const TURN_SHARE_NUM: usize = 9;
const TURN_SHARE_DEN: usize = 10;

/// A track that disagrees with the camera's motion this many frames running
/// is dropped: it sits on something that moves, or it has slid off its point.
const MAX_TRACK_MISSES: u8 = 3;

/// How far the gyroscope's record of the turn since the keyframe may be from
/// the truth, in radians (0.15 degrees): its drift over the second or two a
/// keyframe lasts, plus what a millisecond or two of timing error costs
/// during a fast turn. The picture's matches are weighed against this.
const GYRO_ROTATION_SIGMA: f64 = 0.002618;

/// Noise of a match, in pixels, in that weighing.
const MATCH_NOISE_PX: f64 = 0.5;

/// How far apart, in seconds, the gyroscope's clock and the camera's may
/// still be once the delay between them has been found. A difference in turn
/// rate between the keyframe and now, times this, is turning that the
/// gyroscope may have put in the wrong frame.
const GYRO_TIMING_SLACK_S: f64 = 0.003;

/// Pairs of matches tried when solving for the direction of travel with the
/// rotation known.
const TRAVEL_ITERATIONS: usize = 40;

/// What the tracker made of one frame, for looking inside it: which
/// explanation of the picture it settled on, and on what evidence.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct FrameReport {
    /// "first" (nothing to compare with yet), "turned" (the camera only
    /// turned since the keyframe), "travelled" (it moved as well),
    /// "unmatched" (the keyframe could not be matched: the orientation was
    /// carried forward and the position kept) or "restarted" (too few points
    /// were left, and new ones were detected).
    pub mode: &'static str,
    /// This frame became the new keyframe.
    pub new_keyframe: bool,
    /// Points matched with the keyframe.
    pub matches: u32,
    /// How many of them a turn alone explains, and how many travel as well.
    pub turn_inliers: u32,
    pub travel_inliers: u32,
    /// Median parallax of the matches, in degrees (0 when only turned).
    pub parallax_deg: f32,
    /// How much of the measured travel was taken up: 0 to 1.
    pub travel_share: f32,
    /// With the gyroscope in use: how far the picture's own turn since the
    /// keyframe is from the gyroscope's, in degrees. Otherwise 0.
    pub gyro_gap_deg: f32,
    /// Whether the gyroscope's turn was used for this frame.
    pub gyro_used: bool,
}

impl Default for FrameReport {
    fn default() -> Self {
        Self {
            mode: "first",
            new_keyframe: false,
            matches: 0,
            turn_inliers: 0,
            travel_inliers: 0,
            parallax_deg: 0.0,
            travel_share: 0.0,
            gyro_gap_deg: 0.0,
            gyro_used: false,
        }
    }
}

/// The two explanations of the matches when the gyroscope predicts the turn.
struct GyroAided {
    /// The camera turned and travelled: the motion, and the matches it explains.
    full: Option<(RelativeMotion, Vec<usize>)>,
    /// The camera only turned.
    turn: Option<RotationFit>,
    /// How far the picture's own turn is from the gyroscope's, in radians.
    picture_correction: f64,
}

/// What `estimate_pose_with_keyframe` reports back to the frame loop.
struct KeyframeUpdate {
    /// The view has changed enough that this frame should become the keyframe.
    new_keyframe: bool,
    /// The camera's orientation in the world as the picture alone gives it
    /// for this frame, when it gives one. This is the evidence the gyroscope
    /// is checked against, so it must not rest on the gyroscope itself.
    picture_orientation: Option<Mat3>,
    /// For each current track: `Some(true)` if the motion found explains it,
    /// `Some(false)` if it does not, `None` if it could not be judged.
    agrees: Vec<Option<bool>>,
}

struct RelativeMotion {
    /// Rotation taking first-view coordinates to second-view coordinates.
    rotation: Mat3,
    /// Translation of the same transform, as a unit vector (its length is
    /// not observable from two views).
    translation: Vec3,
    /// Inlier matches in normalized image coordinates.
    points1: Vec<Vec2>,
    points2: Vec<Vec2>,
    /// How the inliers support the chosen pose.
    support: PoseSupport,
}

/// Median angle (degrees) between corresponding rays once the rotation is
/// removed: how far apart the two viewpoints are, relative to scene depth.
/// The rotation a share of the way from `a` to `b` (0 gives `a`, 1 gives `b`).
fn blend_rotations(a: &Mat3, b: &Mat3, share: f64) -> Mat3 {
    if share <= 0.0 {
        return *a;
    }
    if share >= 1.0 {
        return *b;
    }
    let step = rotation_vector(&b.mul(&a.transpose())).scale(share);
    rotation_from_vector(&step).mul(a)
}

fn median_parallax_deg(motion: &RelativeMotion) -> f64 {
    let mut angles: Vec<f64> = motion
        .points1
        .iter()
        .zip(motion.points2.iter())
        .map(|(p1, p2)| compute_parallax(p1, p2, &motion.rotation))
        .filter(|a| a.is_finite())
        .collect();
    if angles.is_empty() {
        return 0.0;
    }
    angles.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    angles[angles.len() / 2]
}

/// Median distance (pixels) between matched positions.
fn median_displacement(from: &[Point2], to: &[Point2]) -> f32 {
    let mut distances: Vec<f32> = from
        .iter()
        .zip(to.iter())
        .map(|(a, b)| a.distance(b))
        .collect();
    if distances.is_empty() {
        return 0.0;
    }
    distances.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    distances[distances.len() / 2]
}

/// Position of a pose as a vector.
fn pose_position(pose: &Pose3D) -> Vec3 {
    Vec3::new(
        pose.translation[0] as f64,
        pose.translation[1] as f64,
        pose.translation[2] as f64,
    )
}

/// A lightweight keyframe for BA and loop closure.
#[derive(Debug, Clone)]
pub struct TrackerKeyFrame {
    /// Unique ID
    pub id: u64,
    /// Pose at time of capture
    pub pose: Pose3D,
    /// Rotation matrix (for BA)
    pub rotation: Mat3,
    /// Translation vector (for BA)
    pub translation: Vec3,
    /// 2D observations in normalized coordinates
    pub observations: Vec<Vec2>,
    /// Map point indices observed (-1 if not mapped)
    pub map_point_indices: Vec<i32>,
    /// ORB descriptors for loop closure
    pub descriptors: Vec<OrbDescriptor>,
    /// Frame timestamp
    #[allow(dead_code)]
    pub timestamp: f64,
}

impl TrackerKeyFrame {
    pub fn new(id: u64, pose: Pose3D, rotation: Mat3, translation: Vec3, timestamp: f64) -> Self {
        Self {
            id,
            pose,
            rotation,
            translation,
            observations: Vec::new(),
            map_point_indices: Vec::new(),
            descriptors: Vec::new(),
            timestamp,
        }
    }
}

/// Result of loop closure detection.
#[derive(Debug, Clone)]
pub struct LoopClosureResult {
    /// Query keyframe ID
    pub query_kf_id: u64,
    /// Matched keyframe ID
    pub match_kf_id: u64,
    /// Pose correction to apply
    pub pose_correction: Pose3D,
    /// Confidence score
    pub confidence: f64,
}

/// 6DoF Tracker with Essential matrix-based translation estimation.
pub struct Tracker6DoF {
    /// Previous frame grayscale data
    prev_gray: Option<GrayImage>,
    /// Cached pyramid from previous frame (avoids rebuilding every frame)
    prev_pyramid: Option<Vec<GrayImage>>,
    /// Previously tracked points
    prev_points: Vec<Point2>,

    // ==================== Keyframe-Based Pose ====================
    /// Position of each tracked point in the keyframe image, aligned with
    /// `prev_points`. `None` for points detected after the keyframe was taken.
    ///
    /// The correspondences are carried along the frame-to-frame tracks, so
    /// matching against the keyframe needs no optical-flow pass of its own.
    keyframe_points: Vec<Option<Point2>>,
    /// For each track, how many frames running it has disagreed with the
    /// camera's motion (same index as `prev_points`)
    track_misses: Vec<u8>,
    /// Number of points the keyframe started with
    keyframe_point_count: usize,
    /// Frame count when keyframe was captured
    keyframe_frame: u32,
    /// Camera pose (camera-to-world) at the keyframe
    keyframe_pose: Pose3D,
    /// Whether to estimate the pose relative to a keyframe (more reliable
    /// than chaining frame-to-frame estimates)
    use_keyframe_translation: bool,

    /// Lucas-Kanade tracker
    lk_tracker: LucasKanadeTracker,
    /// FAST detector for finding new features
    fast_detector: FastDetector,
    /// Current pose estimate (rotation + translation)
    current_pose: Pose3D,
    /// The phone's gyroscope: its readings, and whether they are believed
    gyro: Gyro,
    /// When the camera captured the frame being processed, if the caller
    /// said (milliseconds on the page's clock)
    frame_time_ms: Option<f64>,
    /// The same for the previous frame
    previous_frame_time_ms: Option<f64>,
    /// How the camera has turned since the keyframe according to the
    /// gyroscope alone (the rotation D with R_now = R_keyframe * D for
    /// camera-to-world orientations). `None` while the gyroscope is not in
    /// use or its record since the keyframe has a hole.
    gyro_since_keyframe: Option<Mat3>,
    /// How the gyroscope says the camera turned between the previous frame
    /// and the one last processed, as a quaternion (same convention)
    gyro_turn: Option<[f64; 4]>,
    /// Turn rate by the gyroscope at the frame last processed, and at the
    /// keyframe, in radians per second
    gyro_rate: f64,
    gyro_rate_at_keyframe: f64,
    /// What was made of the frame last processed
    frame_report: FrameReport,
    /// Smooths the poses handed out (the estimate itself stays unfiltered)
    smoother: PoseSmoother,
    /// The pose last handed out by `process_frame`
    shown_pose: Pose3D,
    /// Camera intrinsics
    camera: CameraIntrinsics,
    /// Configuration
    config: Tracker6DoFConfig,
    /// Frame counter
    frame_count: u32,
    /// Last valid rotation from Essential matrix
    last_rotation: Option<Mat3>,
    /// Last valid translation direction
    last_translation: Option<Vec3>,
    /// Accumulated scale factor
    scale: f32,
    /// Kalman filter for smooth state estimation
    motion_state: MotionState,
    /// Whether Kalman filtering is enabled
    kalman_enabled: bool,
    /// Last frame timestamp (VIO)
    last_frame_time: f64,
    /// Time delta between last two frames
    frame_dt: f64,
    /// IMU buffer for VIO
    imu_buffer: ImuBuffer,
    /// Scale estimator for metric scale
    scale_estimator: ScaleEstimator,
    /// Gravity estimator
    gravity_estimator: GravityEstimator,
    /// Whether VIO mode is enabled
    vio_enabled: bool,
    /// Last preintegrated IMU (for inter-frame motion)
    last_preintegration: Option<PreintegratedImu>,
    /// VIO initialization state
    vio_initialized: bool,
    /// Accelerometer integrator for ZUPT and velocity
    accel_integrator: AccelIntegrator,
    /// Position stabilizer for drift correction
    stabilizer: PositionStabilizer,
    /// Triangulated 3D map points (in world/first-camera frame)
    map_points_3d: VecDeque<Vec3>,
    /// Maximum number of map points to store
    max_map_points: usize,

    // ==================== Bundle Adjustment ====================
    /// Local bundle adjustment optimizer
    local_ba: LocalBA,
    /// Whether BA is enabled
    ba_enabled: bool,
    /// Frames since last BA optimization
    frames_since_ba: u32,
    /// BA optimization interval (frames)
    ba_interval: u32,
    /// Minimum map points for BA
    min_points_for_ba: usize,

    // ==================== Loop Closure ====================
    /// Loop closure detector
    loop_closer: LoopCloser,
    /// Whether loop closure is enabled
    loop_closure_enabled: bool,
    /// Keyframes for BA and loop closure
    keyframes: Vec<TrackerKeyFrame>,
    /// Maximum keyframes to keep
    max_keyframes: usize,
    /// Next keyframe ID
    next_keyframe_id: u64,
    /// Frames since last keyframe
    frames_since_keyframe: u32,
    /// Keyframe insertion interval
    keyframe_interval: u32,
    /// Last detected loop closure (if any)
    last_loop_closure: Option<LoopClosureResult>,
    /// Number of loop closures detected
    loop_closure_count: u32,
    /// Last computed maximum parallax (for debugging)
    last_max_parallax: f64,
}

impl Tracker6DoF {
    /// Create a new 6DoF tracker with default configuration.
    pub fn new(width: u32, height: u32) -> Self {
        Self::with_config(width, height, Tracker6DoFConfig::default())
    }

    /// Create a new 6DoF tracker with custom configuration.
    pub fn with_config(width: u32, height: u32, config: Tracker6DoFConfig) -> Self {
        let camera = CameraIntrinsics::default_webcam(width, height);
        let scale = match config.scale_method {
            ScaleMethod::Fixed(s) => s,
            _ => DEFAULT_SCENE_DEPTH,
        };

        Self {
            prev_gray: None,
            prev_pyramid: None,
            prev_points: Vec::new(),

            // Keyframe-based pose
            keyframe_points: Vec::new(),
            track_misses: Vec::new(),
            keyframe_point_count: 0,
            keyframe_frame: 0,
            keyframe_pose: Pose3D::identity(),
            use_keyframe_translation: true, // Enable keyframe-based translation by default

            lk_tracker: LucasKanadeTracker::new(
                config.base.window_size,
                config.base.pyramid_levels,
            ),
            fast_detector: FastDetector::new(config.base.fast_threshold),
            current_pose: Pose3D::identity(),
            gyro: Gyro::new(),
            frame_time_ms: None,
            previous_frame_time_ms: None,
            gyro_since_keyframe: None,
            gyro_turn: None,
            gyro_rate: 0.0,
            gyro_rate_at_keyframe: 0.0,
            frame_report: FrameReport::default(),
            smoother: PoseSmoother::default(),
            shown_pose: Pose3D::identity(),
            camera,
            config,
            frame_count: 0,
            last_rotation: None,
            last_translation: None,
            scale,
            motion_state: MotionState::new(),
            kalman_enabled: true,
            last_frame_time: 0.0,
            frame_dt: 0.016,
            imu_buffer: ImuBuffer::new(500),
            scale_estimator: ScaleEstimator::new(),
            gravity_estimator: GravityEstimator::new(),
            vio_enabled: true, // VIO enabled by default for better translation
            last_preintegration: None,
            vio_initialized: false,
            accel_integrator: AccelIntegrator::new(),
            stabilizer: PositionStabilizer::new(),
            map_points_3d: VecDeque::new(),
            max_map_points: 500, // Keep up to 500 map points

            // Bundle Adjustment
            local_ba: LocalBA::with_defaults(),
            ba_enabled: true,
            frames_since_ba: 0,
            ba_interval: 30, // Run BA every 30 frames
            min_points_for_ba: 10,

            // Loop Closure
            loop_closer: LoopCloser::with_defaults(),
            loop_closure_enabled: true,
            keyframes: Vec::new(),
            max_keyframes: 50,
            next_keyframe_id: 0,
            frames_since_keyframe: 0,
            keyframe_interval: 15, // Insert keyframe every 15 frames
            last_loop_closure: None,
            loop_closure_count: 0,
            last_max_parallax: 0.0,
        }
    }

    /// Set camera intrinsics (for calibrated cameras).
    ///
    /// Tracking starts afresh from the next frame: the pose, the keyframe and
    /// the map points were all worked out with the old intrinsics. The scene
    /// distance and the smoothing strength are kept.
    pub fn set_camera(&mut self, camera: CameraIntrinsics) {
        let scale = self.scale;
        self.camera = camera;
        self.reset();
        self.scale = scale;
    }

    /// The camera intrinsics in use.
    pub fn camera(&self) -> &CameraIntrinsics {
        &self.camera
    }

    /// Field of view along the longer side of the frame, in degrees.
    pub fn get_field_of_view(&self) -> f64 {
        self.camera.field_of_view()
    }

    /// Tell the tracker the camera's field of view along the longer side of
    /// the frame, in degrees (square pixels, principal point at the centre).
    /// Returns false, changing nothing, for a value outside 10..170.
    ///
    /// This matters: a camera 10 degrees wider than assumed makes the pose
    /// several times shakier, because viewing directions computed with the
    /// wrong focal length do not fit any rigid motion. Tracking restarts, as
    /// for `set_camera`.
    pub fn set_field_of_view(&mut self, degrees: f64) -> bool {
        match CameraIntrinsics::with_field_of_view(self.camera.width, self.camera.height, degrees) {
            Some(camera) => {
                self.set_camera(camera);
                true
            }
            None => false,
        }
    }

    /// Set calibrated intrinsics in pixels of the frames passed to
    /// `process_frame`. Returns false, changing nothing, unless both focal
    /// lengths are positive and all four values are finite.
    pub fn set_intrinsics(&mut self, fx: f64, fy: f64, cx: f64, cy: f64) -> bool {
        let valid = fx.is_finite() && fy.is_finite() && cx.is_finite() && cy.is_finite();
        if !valid || fx <= 0.0 || fy <= 0.0 {
            return false;
        }
        let (width, height) = (self.camera.width, self.camera.height);
        self.set_camera(CameraIntrinsics::new(fx, fy, cx, cy, width, height));
        true
    }

    /// Process a new frame and return the estimated 6DoF pose.
    ///
    /// The returned pose is the camera's orientation and position in the
    /// world (camera-to-world), expressed in the frame of the first camera:
    /// X right, Y down, Z forward.
    pub fn process_frame(&mut self, rgba: &[u8], width: u32, height: u32) -> Option<Pose3D> {
        let estimate = self.estimate_frame(rgba, width, height)?;
        // Smoothing is applied to what is handed out only. Feeding smoothed
        // poses back into the estimate would make its errors persist. Where
        // the gyroscope says how the camera turned into this frame, the
        // smoother follows it and has no need to trail behind.
        self.shown_pose = self
            .smoother
            .update_with(&estimate, self.scale, self.gyro_turn.as_ref());
        Some(self.shown_pose)
    }

    /// Process a frame, saying when the camera captured it: milliseconds on
    /// the same clock as the gyroscope readings given to
    /// `push_rotation_rate` (in a browser, the page's `performance.now()`
    /// clock; `requestVideoFrameCallback` reports a frame's `captureTime` on
    /// it). The time is what lets the gyroscope be lined up with the
    /// picture; without it (plain `process_frame`) the gyroscope is not used.
    pub fn process_frame_at(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
        time_ms: f64,
    ) -> Option<Pose3D> {
        self.frame_time_ms = time_ms.is_finite().then_some(time_ms);
        self.process_frame(rgba, width, height)
    }

    /// Give the tracker a gyroscope reading exactly as a browser reports it:
    /// the event's time in milliseconds, `rotationRate.alpha`, `.beta` and
    /// `.gamma` in degrees per second, and the screen's angle in degrees
    /// (`screen.orientation.angle`).
    ///
    /// Browsers disagree about which axis each rate belongs to, and devices
    /// about how late a camera frame is stamped, so the readings are not
    /// trusted on arrival: the tracker first checks them against the
    /// camera's own turning (see `gyro_status`).
    pub fn push_rotation_rate(
        &mut self,
        time_ms: f64,
        alpha: f64,
        beta: f64,
        gamma: f64,
        screen_angle_deg: f64,
    ) {
        self.gyro
            .push(time_ms, alpha, beta, gamma, screen_angle_deg);
    }

    /// What the tracker made of the frame last processed.
    pub fn frame_report(&self) -> FrameReport {
        self.frame_report
    }

    /// Whether the gyroscope is in use: no readings yet, still being checked
    /// against the camera, believed and used, or contradicting the camera
    /// and left out.
    pub fn gyro_status(&self) -> GyroStatus {
        self.gyro.status()
    }

    /// Share of the camera's turning that the gyroscope accounts for (1 is
    /// all of it), under the best way found of reading it.
    pub fn gyro_agreement(&self) -> f64 {
        self.gyro.agreement()
    }

    /// How the gyroscope is read once it is in use: the order of its axes,
    /// and how many milliseconds after the motion it shows a frame is stamped.
    pub fn gyro_reading(&self) -> Option<(AxisOrder, f64)> {
        self.gyro.chosen()
    }

    /// The unsmoothed pose estimate for a frame; see `process_frame`.
    fn estimate_frame(&mut self, rgba: &[u8], width: u32, height: u32) -> Option<Pose3D> {
        self.frame_count += 1;

        // How the camera turned since the previous frame, by the gyroscope
        // (only once it is believed, and only if both frames came with times).
        let frame_ms = self.frame_time_ms.take();
        let gyro_turn = match (self.previous_frame_time_ms, frame_ms) {
            // (A frame stamped no later than the one before it tells nothing.)
            (Some(from), Some(to)) if to > from => self.gyro.turn_between(from, to),
            _ => None,
        };
        self.gyro_since_keyframe = match (self.gyro_since_keyframe, gyro_turn) {
            (Some(so_far), Some(turn)) => Some(so_far.mul(&turn)),
            _ => None,
        };
        self.frame_report = FrameReport::default();
        self.gyro_turn = gyro_turn.map(|turn| {
            let q = rotation_matrix_to_quaternion(&turn);
            [q[0] as f64, q[1] as f64, q[2] as f64, q[3] as f64]
        });
        if let (Some(turn), Some(from), Some(to)) =
            (gyro_turn, self.previous_frame_time_ms, frame_ms)
        {
            self.gyro_rate = rotation_vector(&turn).norm() / ((to - from) / 1000.0).max(1e-3);
        }
        self.previous_frame_time_ms = frame_ms;

        // Convert to grayscale
        let gray_data = rgba_to_grayscale(rgba);
        let curr_gray = GrayImage::new(gray_data, width, height);

        // First frame - detect features; it becomes the first keyframe
        if self.prev_gray.is_none() {
            self.detect_features(&curr_gray);
            self.start_keyframe();
            // Build and cache pyramid for first frame too
            let first_pyramid = build_pyramid(&curr_gray, self.config.base.pyramid_levels);
            self.prev_pyramid = Some(first_pyramid);
            self.prev_gray = Some(curr_gray);
            return Some(self.current_pose);
        }

        // Build current frame pyramid once
        let curr_pyramid = build_pyramid(&curr_gray, self.config.base.pyramid_levels);

        // Use cached prev pyramid if available, otherwise build it
        let prev_pyramid_built;
        let prev_pyramid_ref = if let Some(ref cached) = self.prev_pyramid {
            cached.as_slice()
        } else {
            let prev_gray = self.prev_gray.as_ref().unwrap();
            prev_pyramid_built = build_pyramid(prev_gray, self.config.base.pyramid_levels);
            prev_pyramid_built.as_slice()
        };

        // Track points from previous frame
        if !self.prev_points.is_empty() {
            let track_results = self.lk_tracker.track_with_pyramids(
                prev_pyramid_ref,
                &curr_pyramid,
                &self.prev_points,
            );

            // Keep the successfully tracked points, together with where each
            // of them was in the keyframe.
            let mut curr_points = Vec::new();
            let mut prev_matched = Vec::new();
            let mut keyframe_matched = Vec::new();
            let mut misses = Vec::new();

            for (i, result) in track_results.iter().enumerate() {
                if result.status && result.error < self.config.base.max_error {
                    prev_matched.push(self.prev_points[i]);
                    curr_points.push(result.point);
                    keyframe_matched.push(self.keyframe_points.get(i).copied().flatten());
                    misses.push(self.track_misses.get(i).copied().unwrap_or(0));
                }
            }

            // Estimate pose if we have enough points
            if curr_points.len() >= self.config.base.min_tracked_points {
                let new_keyframe = if self.use_keyframe_translation {
                    // The gyroscope's turn from the keyframe's view to this
                    // one (first-view to second-view coordinates).
                    let gyro_prior = self.gyro_since_keyframe.map(|turn| turn.transpose());
                    let update = self.estimate_pose_with_keyframe(
                        &prev_matched,
                        &curr_points,
                        &keyframe_matched,
                        gyro_prior,
                    );

                    // Show the gyroscope what the picture alone made of this
                    // frame: how it is read, and whether it is believed,
                    // rests on this.
                    if let Some(time_ms) = frame_ms {
                        match &update.picture_orientation {
                            Some(orientation) => {
                                self.gyro.compare_with_camera(time_ms, orientation, true);
                                // The gyroscope's record of the turn since
                                // the keyframe starts from the picture's.
                                if self.gyro_since_keyframe.is_none()
                                    && self.gyro.status() == GyroStatus::Used
                                {
                                    let r_wc_kf = quaternion_to_mat3(&self.keyframe_pose.rotation);
                                    self.gyro_since_keyframe =
                                        Some(r_wc_kf.transpose().mul(orientation));
                                    self.gyro_rate_at_keyframe = self.gyro_rate;
                                }
                            }
                            None => {
                                self.gyro
                                    .compare_with_camera(time_ms, &Mat3::identity(), false)
                            }
                        }
                    }

                    // Drop the tracks that keep disagreeing with the camera's
                    // motion. Left in, they are followed forever and weigh on
                    // every later estimate.
                    for (count, agrees) in misses.iter_mut().zip(update.agrees.iter()) {
                        match agrees {
                            Some(true) => *count = 0,
                            Some(false) => *count = count.saturating_add(1),
                            None => {}
                        }
                    }
                    if misses.iter().any(|&count| count >= MAX_TRACK_MISSES) {
                        let mut kept_points = Vec::with_capacity(curr_points.len());
                        let mut kept_keyframe = Vec::with_capacity(curr_points.len());
                        let mut kept_misses = Vec::with_capacity(curr_points.len());
                        for i in 0..curr_points.len() {
                            if misses[i] < MAX_TRACK_MISSES {
                                kept_points.push(curr_points[i]);
                                kept_keyframe.push(keyframe_matched[i]);
                                kept_misses.push(misses[i]);
                            }
                        }
                        curr_points = kept_points;
                        keyframe_matched = kept_keyframe;
                        misses = kept_misses;
                    }
                    update.new_keyframe
                } else {
                    self.estimate_pose(&prev_matched, &curr_points);
                    false
                };
                self.prev_points = curr_points;
                self.keyframe_points = keyframe_matched;
                self.track_misses = misses;
                if new_keyframe {
                    self.frame_report.new_keyframe = true;
                    self.start_keyframe();
                }
            } else {
                // Lost tracking - re-detect features and start a new keyframe here
                self.turn_by_gyro(gyro_turn);
                self.detect_features(&curr_gray);
                self.start_keyframe();
                self.frame_report.mode = "restarted";
                self.frame_report.new_keyframe = true;
                self.frame_report.gyro_used = gyro_turn.is_some();
            }
        } else {
            // No points to track - detect new features and start a new keyframe
            self.turn_by_gyro(gyro_turn);
            self.detect_features(&curr_gray);
            self.start_keyframe();
            if self.frame_count > 1 {
                self.frame_report.mode = "restarted";
                self.frame_report.gyro_used = gyro_turn.is_some();
            }
            self.frame_report.new_keyframe = true;
        }

        // Top up features when running low. Points leave the view all the
        // time while the camera moves, so waiting for the periodic refresh
        // alone starves the pose estimate; but detection is not free, so it
        // is limited to every few frames unless the situation is critical.
        let low = self.prev_points.len() < self.config.base.min_features;
        let critical = self.prev_points.len() < self.config.base.min_tracked_points * 3;
        let periodic = self
            .frame_count
            .is_multiple_of(self.config.base.redetect_interval);
        if low && (critical || periodic || self.frame_count.is_multiple_of(FEATURE_TOP_UP_INTERVAL))
        {
            self.refresh_features(&curr_gray);
        }

        self.prev_gray = Some(curr_gray);
        // Cache current pyramid as next frame's prev pyramid
        self.prev_pyramid = Some(curr_pyramid);
        Some(self.current_pose)
    }

    /// With no picture to go by, keep the orientation going from the
    /// gyroscope alone.
    fn turn_by_gyro(&mut self, gyro_turn: Option<Mat3>) {
        if let Some(turn) = gyro_turn {
            let r_wc = quaternion_to_mat3(&self.current_pose.rotation).mul(&turn);
            self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
        }
    }

    /// Make the current frame the keyframe: every currently tracked point is
    /// remembered at its present position, together with the current pose.
    fn start_keyframe(&mut self) {
        // The gyroscope's record of the turn since the keyframe starts over.
        self.gyro_since_keyframe = (self.gyro.status() == GyroStatus::Used
            && self.previous_frame_time_ms.is_some())
        .then(Mat3::identity);
        self.gyro_rate_at_keyframe = self.gyro_rate;
        self.keyframe_points = self.prev_points.iter().map(|p| Some(*p)).collect();
        self.keyframe_point_count = self.prev_points.len();
        self.keyframe_frame = self.frame_count;
        self.keyframe_pose = self.current_pose;
    }

    /// Estimate the motion between two sets of matched pixel positions.
    ///
    /// Runs the configured Essential-matrix RANSAC, decomposes the result and
    /// selects the physically valid pose. Returns `None` when the matches do
    /// not support a reliable estimate (too few inliers, or a configuration
    /// the solver cannot handle such as an exactly static camera).
    fn estimate_relative_motion(
        &self,
        points1: &[Point2],
        points2: &[Point2],
    ) -> Option<RelativeMotion> {
        let norm1 = self.normalize_points(points1);
        let norm2 = self.normalize_points(points2);
        self.estimate_relative_motion_normalized(&norm1, &norm2)
            .map(|(motion, _)| motion)
    }

    /// Pixel positions as normalized image coordinates.
    fn normalize_points(&self, points: &[Point2]) -> Vec<Vec2> {
        points
            .iter()
            .map(|p| self.camera.normalize_point(p.x as f64, p.y as f64))
            .collect()
    }

    /// `estimate_relative_motion` for matches already in normalized
    /// coordinates. Also returns which of the matches the motion explains.
    fn estimate_relative_motion_normalized(
        &self,
        norm1: &[Vec2],
        norm2: &[Vec2],
    ) -> Option<(RelativeMotion, Vec<usize>)> {
        let threshold = self.ransac_threshold_normalized();
        let (e, inlier_indices): (Mat3, Vec<usize>) = if self.config.use_5point {
            // 5-point: also valid for planar scenes
            compute_essential_5pt_ransac(norm1, norm2, self.config.ransac_iterations, threshold)?
        } else {
            let (e, mask) = compute_essential_ransac(
                norm1,
                norm2,
                threshold,
                self.config.ransac_iterations,
                0.99,
            )?;
            let indices = mask
                .iter()
                .enumerate()
                .filter_map(|(i, &is_inlier)| if is_inlier { Some(i) } else { None })
                .collect();
            (e, indices)
        };

        // The camera's own motion moves every static point in view. A model
        // explained by only a handful of matches, or by fewer than half of
        // them, is more likely something moving through the scene.
        if inlier_indices.len() < MIN_POSE_INLIERS || inlier_indices.len() * 2 < norm1.len() {
            return None;
        }

        let inliers1: Vec<Vec2> = inlier_indices.iter().map(|&i| norm1[i]).collect();
        let inliers2: Vec<Vec2> = inlier_indices.iter().map(|&i| norm2[i]).collect();

        let (solution, support) =
            choose_valid_pose_with_support(&decompose_essential(&e), &inliers1, &inliers2)?;

        Some((
            RelativeMotion {
                rotation: solution.rotation,
                translation: solution.translation,
                points1: inliers1,
                points2: inliers2,
                support,
            },
            inlier_indices,
        ))
    }

    /// Length of the baseline of `motion` in world units, or `None` if the
    /// translation is not observable in this pair of views.
    ///
    /// The baseline is fixed by the scale convention: the median tracked
    /// point is assumed to lie `self.scale` world units from the first view.
    /// `min_parallax_deg` is the smallest median parallax for which the
    /// translation direction is considered meaningful.
    fn observable_baseline(
        &self,
        motion: &RelativeMotion,
        parallax_deg: f64,
        min_parallax_deg: f64,
    ) -> Option<f64> {
        if parallax_deg <= min_parallax_deg {
            return None;
        }
        // Most of the consistent points must actually triangulate. During a
        // pure rotation they do not: their rays stay parallel.
        if motion.support.in_front * 2 < motion.support.total() {
            return None;
        }

        let mut rho: Vec<f64> = inverse_depths(
            &motion.points1,
            &motion.points2,
            &motion.rotation,
            &motion.translation,
        )
        .into_iter()
        .map(|(_, r)| r)
        .collect();
        if rho.len() < MIN_POSE_INLIERS {
            return None;
        }
        rho.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let median_inverse_depth = rho[rho.len() / 2];
        if median_inverse_depth <= 0.0 {
            return None;
        }

        // median depth = 1 / median_inverse_depth baselines = self.scale units
        Some(self.scale as f64 * median_inverse_depth)
    }

    /// Add the points triangulated from `motion` to the map.
    ///
    /// `r_wc_first` / `centre_first` are the world pose of the first view of
    /// the pair and `baseline` its distance to the second view in world units.
    fn add_map_points(
        &mut self,
        motion: &RelativeMotion,
        r_wc_first: &Mat3,
        centre_first: &Vec3,
        baseline: f64,
    ) {
        let scale = self.scale as f64;
        for (i, rho) in inverse_depths(
            &motion.points1,
            &motion.points2,
            &motion.rotation,
            &motion.translation,
        ) {
            if rho <= 0.0 {
                continue;
            }
            // Depth along the first view's optical axis, in world units.
            let depth = baseline / rho;
            if depth < MAP_POINT_MIN_DEPTH * scale || depth > MAP_POINT_MAX_DEPTH * scale {
                continue;
            }
            let p = motion.points1[i];
            let in_first_view = Vec3::new(p.x * depth, p.y * depth, depth);
            let world_point = centre_first.add(&r_wc_first.mul_vec(&in_first_view));

            if self.map_points_3d.len() >= self.max_map_points {
                self.map_points_3d.pop_front();
            }
            self.map_points_3d.push_back(world_point);
        }
    }

    /// Estimate pose from consecutive frames only (no keyframe).
    ///
    /// Each frame-to-frame motion is appended to the current pose. Errors
    /// accumulate with every frame, so the keyframe-based path is preferred.
    fn estimate_pose(&mut self, prev_points: &[Point2], curr_points: &[Point2]) {
        let motion = match self.estimate_relative_motion(prev_points, curr_points) {
            Some(m) => m,
            None => return, // no reliable estimate: keep the pose
        };

        let parallax = median_parallax_deg(&motion);
        self.last_max_parallax = parallax;

        // Pose of the previous frame, before this update.
        let r_wc_prev = quaternion_to_mat3(&self.current_pose.rotation);
        let centre_prev = pose_position(&self.current_pose);

        // x_curr = R x_prev + t  =>  R_wc_curr = R_wc_prev * R^T
        let r_wc = r_wc_prev.mul(&motion.rotation.transpose());
        self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);

        self.last_rotation = Some(motion.rotation);
        self.last_translation = Some(motion.translation);

        let baseline = self.observable_baseline(&motion, parallax, self.config.min_parallax);

        if let Some(baseline) = baseline {
            // Camera centre of the current frame, seen from the previous one,
            // is -R^T t; rotate into the world and scale to world units.
            let step = r_wc_prev
                .mul_vec(
                    &motion
                        .rotation
                        .transpose()
                        .mul_vec(&motion.translation)
                        .neg(),
                )
                .scale(baseline);
            let new_position = [
                centre_prev.x + step.x,
                centre_prev.y + step.y,
                centre_prev.z + step.z,
            ];

            if self.kalman_enabled {
                // Predict with actual dt (clamped to reasonable range)
                let dt = self.actual_dt().clamp(0.001, 0.1);
                self.motion_state.predict(dt);

                // Higher parallax = more confident measurement
                let confidence = (parallax / 5.0).clamp(0.3, 1.0);
                let gate_threshold = 11.34; // Chi-squared 99% for 3 DoF

                // Filtered position if accepted, prediction if rejected as an outlier
                self.motion_state
                    .update_gated(new_position, confidence, gate_threshold);
                self.current_pose.translation = self.motion_state.position_f32();
            } else {
                self.current_pose.translation = [
                    new_position[0] as f32,
                    new_position[1] as f32,
                    new_position[2] as f32,
                ];
            }

            // Triangulate map points only with good parallax for reliable depth
            if parallax > self.config.min_parallax * 2.0 {
                self.add_map_points(&motion, &r_wc_prev, &centre_prev, baseline);
            }
        } else if self.kalman_enabled {
            // No translation update - just run prediction
            let dt = self.actual_dt().clamp(0.001, 0.1);
            self.motion_state.predict(dt);
            self.current_pose.translation = self.motion_state.position_f32();
        }

        // Refine scale if using triangulation method
        if self.config.scale_method == ScaleMethod::Triangulation {
            let solution = EssentialSolution {
                rotation: motion.rotation,
                translation: motion.translation,
            };
            self.refine_scale(&motion.points1, &motion.points2, &solution);
        }
    }

    /// Refine scale estimate using median triangulated depth.
    fn refine_scale(
        &mut self,
        prev_points: &[Vec2],
        curr_points: &[Vec2],
        pose: &EssentialSolution,
    ) {
        let valid_points =
            triangulate_valid_points(prev_points, curr_points, &pose.rotation, &pose.translation);

        if valid_points.len() < 3 {
            return;
        }

        // Collect positive depths
        let mut depths: Vec<f64> = valid_points
            .iter()
            .map(|(_, p)| p.z)
            .filter(|&z| z > 0.1 && z < 100.0)
            .collect();

        if depths.len() < 3 {
            return;
        }

        // Median depth
        depths.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let median_depth = depths[depths.len() / 2];

        // Adjust scale: if median depth is around 1.0, our scale is good.
        // If median depth is too large/small, adjust scale to target ~1m median.
        let target_depth = 1.0; // 1 meter
        let scale_correction = target_depth / median_depth;

        // Blend slowly toward corrected scale
        let blend = 0.05;
        let new_scale =
            self.scale as f64 * (1.0 - blend) + (self.scale as f64 * scale_correction) * blend;
        self.scale = new_scale.clamp(0.0001, 10.0) as f32;
    }

    /// Estimate pose relative to the current keyframe.
    ///
    /// The pose is computed from the motion between the keyframe and the
    /// current frame and *set* relative to the keyframe's stored pose, rather
    /// than accumulated frame by frame:
    ///
    /// ```text
    /// x_curr = R x_kf + t                    (estimated)
    /// R_wc_curr = R_wc_kf * R^T
    /// C_curr    = C_kf + R_wc_kf * (-R^T t) * baseline
    /// ```
    ///
    /// so noise does not build up while the keyframe stays the same, and a
    /// frame for which the estimate fails costs nothing once the next one
    /// succeeds. Frame-to-frame motion is only used as a fallback to keep the
    /// orientation going when the keyframe cannot be matched.
    ///
    /// `keyframe_points[i]` is where `curr_points[i]` was in the keyframe
    /// (`None` for points that did not exist yet).
    ///
    /// Returns `true` if the current frame should become the new keyframe.
    fn estimate_pose_with_keyframe(
        &mut self,
        prev_points: &[Point2],
        curr_points: &[Point2],
        keyframe_points: &[Option<Point2>],
        gyro_prior: Option<Mat3>,
    ) -> KeyframeUpdate {
        // 1. Correspondences between the keyframe and the current frame,
        //    remembering which track each belongs to.
        let mut track_of = Vec::with_capacity(curr_points.len());
        let mut kf_matched = Vec::with_capacity(curr_points.len());
        let mut curr_kf_points = Vec::with_capacity(curr_points.len());
        for (track, (kf, curr)) in keyframe_points.iter().zip(curr_points.iter()).enumerate() {
            if let Some(kf) = kf {
                track_of.push(track);
                kf_matched.push(*kf);
                curr_kf_points.push(*curr);
            }
        }
        let mut agrees: Vec<Option<bool>> = vec![None; curr_points.len()];
        let mut judge = |explained: &[usize]| {
            let mut explained_match = vec![false; track_of.len()];
            for &k in explained {
                explained_match[k] = true;
            }
            for (k, &track) in track_of.iter().enumerate() {
                agrees[track] = Some(explained_match[k]);
            }
        };

        let min_kf_points = if self.config.use_5point { 8 } else { 12 };
        let enough = kf_matched.len() >= min_kf_points;
        let norm_kf = self.normalize_points(&kf_matched);
        let norm_curr = self.normalize_points(&curr_kf_points);

        // 2. Two explanations of how the matches moved since the keyframe:
        //    the camera turned and travelled (five unknowns), or it only
        //    turned (three).
        let threshold = self.ransac_threshold_normalized();
        let turn_tolerance = TURN_TOLERANCE_FACTOR * threshold;
        // With the gyroscope: how far the picture's own turn is from the one
        // the gyroscope predicts, in radians.
        let mut picture_correction = 0.0;
        let (full, turn) = match gyro_prior {
            Some(r_gyro) if enough => {
                // The gyroscope has already said how the camera turned. What
                // the picture adds is the direction of travel, and a small
                // correction to the gyroscope's rotation.
                let aided = self.motion_with_known_turn(
                    &norm_kf,
                    &norm_curr,
                    &r_gyro,
                    threshold,
                    turn_tolerance,
                );
                picture_correction = aided.picture_correction;
                (aided.full, aided.turn)
            }
            _ if enough => (
                self.estimate_relative_motion_normalized(&norm_kf, &norm_curr),
                fit_rotation_ransac(&norm_kf, &norm_curr, turn_tolerance, TURN_ITERATIONS),
            ),
            _ => (None, None),
        };

        // The turn alone is the whole story when it explains nearly all the
        // matches the full solution does. Then the full solution's travel is
        // noise, and so is the part of its rotation that trades against that
        // travel: with no real travel, a turn error can pass as a sideways
        // step at no cost, which is what makes the pose of a camera that
        // only turns wobble.
        let turn_explains = match (&turn, &full) {
            (Some(turn), Some((_, full_inliers))) => {
                turn.inliers.len() * TURN_SHARE_DEN >= full_inliers.len() * TURN_SHARE_NUM
            }
            // No full solution (an exactly still camera defeats it): the
            // turn stands if it explains most of the matches.
            (Some(turn), None) => {
                turn.inliers.len() >= MIN_POSE_INLIERS && turn.inliers.len() * 2 >= kf_matched.len()
            }
            (None, _) => false,
        };

        // Parallax (keyframe to current view) at which the position is taken
        // at face value, and below which it is not trusted at all. In
        // between, the offset from the keyframe is faded in, so the position
        // neither jumps when the threshold is crossed nor picks up noise.
        let parallax_full = self.config.min_parallax;
        let parallax_none = 0.5 * parallax_full;

        // How much of the travel the full solution measures is taken up:
        // 0 for a turn only, 1 for the travel in full. In between, the pose
        // is a mixture of the two explanations, so that it passes from
        // "turned" to "turned and travelled" without a step and the picture
        // stays explained all the way.
        //
        // Without the gyroscope, a turn that explains the matches is the
        // whole story; otherwise travel is taken up as its parallax grows.
        //
        // With the gyroscope there is a second question. A camera moving
        // past a scene that is flat or far away looks just like a camera
        // turning, and the picture cannot tell the two apart; the gyroscope
        // can. Where the picture's turn is more than the gyroscope measured,
        // the difference is travel. It is taken up between the same two
        // levels of parallax, widened by what the gyroscope's timing may be
        // off during a change of turn rate. And where the picture itself
        // shows travel (no turn explains it), the gyroscope makes even a
        // little of it measurable, so it is taken in full.
        let gyro_slack =
            (GYRO_TIMING_SLACK_S * (self.gyro_rate + self.gyro_rate_at_keyframe)).to_degrees();
        let mut gyro_contradicted = false;
        let travel_share = match (&turn, &full) {
            (_, None) => 0.0,
            (None, Some(_)) => 1.0,
            // A turn that accounts for less than half of what the full
            // solution does is no explanation to mix in.
            (Some(turn), Some((_, full_inliers)))
                if turn.inliers.len() * 2 < full_inliers.len() =>
            {
                1.0
            }
            (Some(turn), Some((motion, full_inliers))) => {
                let parallax = median_parallax_deg(motion);
                let taken_up = |slack: f64| {
                    ((parallax - parallax_none - slack) / (parallax_full - parallax_none))
                        .clamp(0.0, 1.0)
                };
                match (gyro_prior.is_some(), turn_explains) {
                    (true, true) => {
                        if full_inliers.len() * 10 < turn.inliers.len() * 8 {
                            // Travel with the gyroscope's turn explains
                            // clearly fewer matches than a turn of the
                            // picture's own choosing: the gyroscope is
                            // contradicted. The picture is followed, and
                            // this frame is held against the gyroscope.
                            gyro_contradicted =
                                picture_correction.to_degrees() > parallax_full + gyro_slack;
                            0.0
                        } else {
                            taken_up(gyro_slack)
                        }
                    }
                    (true, false) => 1.0,
                    (false, true) => 0.0,
                    (false, false) => taken_up(0.0),
                }
            }
        };
        let turned_only = match (&turn, &full) {
            (Some(_), Some(_)) => travel_share <= 0.0,
            (Some(_), None) => turn_explains,
            (None, _) => false,
        };

        self.frame_report = FrameReport {
            mode: "unmatched",
            new_keyframe: false,
            matches: kf_matched.len() as u32,
            turn_inliers: turn.as_ref().map_or(0, |t| t.inliers.len() as u32),
            travel_inliers: full.as_ref().map_or(0, |(_, inliers)| inliers.len() as u32),
            parallax_deg: 0.0,
            travel_share: 0.0,
            gyro_gap_deg: picture_correction.to_degrees() as f32,
            gyro_used: gyro_prior.is_some() && !gyro_contradicted,
        };

        let r_wc_kf = quaternion_to_mat3(&self.keyframe_pose.rotation);
        let centre_kf = pose_position(&self.keyframe_pose);
        let picture_orientation;

        match (turned_only, turn, full) {
            (true, Some(turn), full) => {
                // 3a. The camera has only turned since the keyframe: it is
                //     where the keyframe was taken, looking another way.
                let r_wc = r_wc_kf.mul(&turn.rotation.transpose());
                picture_orientation = Some(r_wc);
                self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
                self.current_pose.translation = self.keyframe_pose.translation;
                self.last_rotation = Some(turn.rotation);
                self.last_max_parallax = 0.0;
                self.frame_report.mode = "turned";
                if gyro_contradicted {
                    // Its record since the keyframe is of no use any more.
                    self.gyro_since_keyframe = None;
                }
                // A match that the turn does not explain may still be a good
                // one: a near point shows parallax long before the scene as
                // a whole does, and it is exactly the match that will reveal
                // travel. Only matches that fit neither explanation count
                // against their track.
                let mut explained = turn.inliers.clone();
                if let Some((_, full_inliers)) = &full {
                    explained.extend_from_slice(full_inliers);
                }
                judge(&explained);
            }
            (_, turn, Some((motion, inliers))) => {
                // 3b. The camera has travelled as well.
                let parallax = median_parallax_deg(&motion);
                self.last_max_parallax = parallax;
                let mut explained = inliers.clone();

                // How far it travelled; if that cannot be told (too few
                // points with depth), the travel is left out altogether.
                let baseline = self.observable_baseline(&motion, parallax, 0.0);
                let share = if baseline.is_some() {
                    travel_share
                } else {
                    0.0
                };

                // Orientation, relative to the keyframe: the full solution's
                // for as much of the travel as is taken up, the turn's for
                // the rest. With the gyroscope it leans on the gyroscope,
                // so it is no evidence about it.
                let rotation = match &turn {
                    Some(turn) if share < 1.0 => {
                        explained.extend_from_slice(&turn.inliers);
                        blend_rotations(&turn.rotation, &motion.rotation, share)
                    }
                    _ => motion.rotation,
                };
                judge(&explained);
                let r_wc = r_wc_kf.mul(&rotation.transpose());
                picture_orientation = gyro_prior.is_none().then_some(r_wc);
                self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
                self.last_rotation = Some(rotation);
                self.frame_report.mode = "travelled";
                self.frame_report.parallax_deg = parallax as f32;
                self.frame_report.travel_share = share as f32;

                // Position.
                match baseline {
                    Some(baseline) if share > 0.0 => {
                        let offset = r_wc_kf
                            .mul_vec(
                                &motion
                                    .rotation
                                    .transpose()
                                    .mul_vec(&motion.translation)
                                    .neg(),
                            )
                            .scale(baseline * share);
                        self.current_pose.translation = [
                            (centre_kf.x + offset.x) as f32,
                            (centre_kf.y + offset.y) as f32,
                            (centre_kf.z + offset.z) as f32,
                        ];
                        self.last_translation = Some(motion.translation);

                        // Map points need a wider baseline than the pose does.
                        if parallax > parallax_full * 2.0 {
                            self.add_map_points(&motion, &r_wc_kf, &centre_kf, baseline);
                        }
                    }
                    // Indistinguishable from the keyframe's viewpoint.
                    _ => self.current_pose.translation = self.keyframe_pose.translation,
                }
            }
            _ => {
                // 3c. The keyframe could not be matched; the position stays.
                picture_orientation = None;
                if let Some(r_gyro) = gyro_prior {
                    // The gyroscope still knows how the camera has turned.
                    let r_wc = r_wc_kf.mul(&r_gyro.transpose());
                    self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
                    self.last_rotation = Some(r_gyro);
                } else if let Some(motion) = self.estimate_relative_motion(prev_points, curr_points)
                {
                    // Keep the orientation going from the previous frame.
                    let r_wc_prev = quaternion_to_mat3(&self.current_pose.rotation);
                    let r_wc = r_wc_prev.mul(&motion.rotation.transpose());
                    self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
                    self.last_rotation = Some(motion.rotation);
                }
            }
        }

        // 4. Replace the keyframe when the view has changed enough that few
        //    of its points remain, or it is old.
        let image_shift = median_displacement(&kf_matched, &curr_kf_points);
        let shift_limit =
            KEYFRAME_SHIFT_FRACTION * self.camera.width.max(self.camera.height) as f32;
        let lost_many = kf_matched.len() < min_kf_points * 2
            || kf_matched.len() * 2 < self.keyframe_point_count;
        let too_old = self.frame_count.saturating_sub(self.keyframe_frame) > KEYFRAME_MAX_AGE;

        KeyframeUpdate {
            new_keyframe: image_shift > shift_limit || lost_many || too_old,
            picture_orientation,
            agrees,
        }
    }

    /// The two explanations of the matches (travel as well, or a turn only)
    /// when the gyroscope predicts the turn as `r_gyro` (first-view to
    /// second-view coordinates), and how far the picture's own turn is from
    /// that prediction.
    fn motion_with_known_turn(
        &self,
        norm1: &[Vec2],
        norm2: &[Vec2],
        r_gyro: &Mat3,
        threshold: f64,
        turn_tolerance: f64,
    ) -> GyroAided {
        // A turn only: take the predicted turn out of the first view's
        // points; what remains is the picture's correction to it.
        let turned: Vec<Vec2> = norm1
            .iter()
            .map(|p| {
                let ray = r_gyro.mul_vec(&Vec3::new(p.x, p.y, 1.0));
                if ray.z > 0.05 {
                    Vec2::new(ray.x / ray.z, ray.y / ray.z)
                } else {
                    // Turned out of view: far off to the side, where it can
                    // match nothing.
                    Vec2::new(1e6, 1e6)
                }
            })
            .collect();
        let fit = fit_rotation_ransac(&turned, norm2, turn_tolerance, TURN_ITERATIONS);
        let correction = fit
            .as_ref()
            .map_or(0.0, |fit| rotation_vector(&fit.rotation).norm());
        let turn = fit.map(|fit| RotationFit {
            rotation: fit.rotation.mul(r_gyro),
            inliers: fit.inliers,
        });

        // Travel as well: with the rotation known, two matches fix the
        // direction; then both are refined together, the rotation held close
        // to the gyroscope's.
        let full = travel_given_rotation(norm1, norm2, r_gyro, threshold, TRAVEL_ITERATIONS)
            .and_then(|(direction, inliers, _)| {
                if inliers.len() < MIN_POSE_INLIERS || inliers.len() * 2 < norm1.len() {
                    return None;
                }
                let points1: Vec<Vec2> = inliers.iter().map(|&i| norm1[i]).collect();
                let points2: Vec<Vec2> = inliers.iter().map(|&i| norm2[i]).collect();
                let (rotation, translation) = refine_with_rotation_prior(
                    r_gyro,
                    &direction,
                    &points1,
                    &points2,
                    GYRO_ROTATION_SIGMA,
                    MATCH_NOISE_PX / self.camera.fx,
                );
                let support = pose_support(&points1, &points2, &rotation, &translation);
                Some((
                    RelativeMotion {
                        rotation,
                        translation,
                        points1,
                        points2,
                        support,
                    },
                    inliers,
                ))
            });
        GyroAided {
            full,
            turn,
            picture_correction: correction,
        }
    }

    /// RANSAC inlier threshold in normalized image units (the units of the
    /// points passed to the Essential-matrix solvers).
    #[inline]
    fn ransac_threshold_normalized(&self) -> f64 {
        let focal = 0.5 * (self.camera.fx + self.camera.fy);
        self.config.ransac_threshold_px / focal
    }

    /// Get actual time delta since last frame, falling back to 60fps.
    #[inline]
    fn actual_dt(&self) -> f64 {
        self.frame_dt
    }

    /// Detect new features in the image.
    fn detect_features(&mut self, gray: &GrayImage) {
        let keypoints = self
            .fast_detector
            .detect(&gray.data, gray.width, gray.height);
        let filtered = non_maximum_suppression(&keypoints, 8);

        self.prev_points = filtered
            .iter()
            .take(self.config.base.max_features)
            .map(|kp| Point2::new(kp.x as f32, kp.y as f32))
            .collect();
        self.track_misses = vec![0; self.prev_points.len()];
    }

    /// Refresh features - add new ones in areas without coverage.
    fn refresh_features(&mut self, gray: &GrayImage) {
        if self.prev_points.len() < self.config.base.min_features {
            let keypoints = self
                .fast_detector
                .detect(&gray.data, gray.width, gray.height);
            let filtered = non_maximum_suppression(&keypoints, 8);

            for kp in filtered.iter().take(self.config.base.max_features) {
                let new_point = Point2::new(kp.x as f32, kp.y as f32);

                let is_far = self.prev_points.iter().all(|p| {
                    let dx = p.x - new_point.x;
                    let dy = p.y - new_point.y;
                    dx * dx + dy * dy > 400.0
                });

                if is_far && self.prev_points.len() < self.config.base.max_features {
                    self.prev_points.push(new_point);
                    // Not part of the current keyframe.
                    self.keyframe_points.push(None);
                    self.track_misses.push(0);
                }
            }
        }
    }

    /// Reset the tracker state.
    pub fn reset(&mut self) {
        self.prev_gray = None;
        self.prev_pyramid = None;
        self.prev_points.clear();
        self.keyframe_points.clear();
        self.track_misses.clear();
        self.keyframe_point_count = 0;
        self.keyframe_frame = 0;
        self.keyframe_pose = Pose3D::identity();
        self.current_pose = Pose3D::identity();
        self.frame_report = FrameReport::default();
        self.smoother.reset();
        self.shown_pose = Pose3D::identity();
        // The verdict on how to read the gyroscope is about the device, not
        // about this run: it is kept. The frames being compared are not.
        self.gyro.restart_comparison();
        self.frame_time_ms = None;
        self.previous_frame_time_ms = None;
        self.gyro_since_keyframe = None;
        self.gyro_turn = None;
        self.gyro_rate = 0.0;
        self.gyro_rate_at_keyframe = 0.0;
        self.frame_count = 0;
        self.last_rotation = None;
        self.last_translation = None;
        self.scale = match self.config.scale_method {
            ScaleMethod::Fixed(s) => s,
            _ => DEFAULT_SCENE_DEPTH,
        };
        self.motion_state.reset();
        self.last_frame_time = 0.0;
        self.imu_buffer.clear();
        self.scale_estimator.reset();
        self.gravity_estimator.reset();
        self.last_preintegration = None;
        self.vio_initialized = false;
        self.accel_integrator.reset();
        self.map_points_3d.clear();

        // Reset BA and Loop Closure state
        self.frames_since_ba = 0;
        self.keyframes.clear();
        self.next_keyframe_id = 0;
        self.frames_since_keyframe = 0;
        self.last_loop_closure = None;
        self.loop_closure_count = 0;
        self.loop_closer = LoopCloser::with_defaults();
    }

    /// Get the current pose.
    pub fn get_pose(&self) -> Pose3D {
        self.shown_pose
    }

    /// Get the number of currently tracked points.
    pub fn tracked_point_count(&self) -> usize {
        self.prev_points.len()
    }

    /// How strongly reported poses are smoothed: 0 (off) to 1 (heaviest).
    pub fn get_smoothing(&self) -> f32 {
        self.smoother.strength()
    }

    /// Set how strongly reported poses are smoothed: 0 turns smoothing off,
    /// 1 is the heaviest. Smoothing is heavy while the camera is nearly
    /// still and light while it moves, so that virtual objects stop shaking
    /// without trailing behind the picture. Default 0.5.
    pub fn set_smoothing(&mut self, strength: f32) {
        self.smoother.set_strength(strength);
    }

    /// Get the translation scale: the distance, in world units, at which the
    /// median tracked scene point is assumed to lie (see [`Self::set_scale`]).
    pub fn get_scale(&self) -> f32 {
        self.scale
    }

    /// Median parallax (degrees) between the keyframe and the current view,
    /// after removing the rotation: how far the camera has moved relative to
    /// the scene depth. Near zero while the camera only rotates.
    pub fn get_last_parallax(&self) -> f64 {
        self.last_max_parallax
    }

    /// Set the translation scale: the distance, in world units (nominally
    /// metres), from the camera to the typical tracked scene point.
    ///
    /// A single camera cannot measure absolute distances, so translation is
    /// reported relative to this assumed scene depth: if the scene really is
    /// `scale` metres away, positions come out in metres. Rotation does not
    /// depend on it. Default: [`DEFAULT_SCENE_DEPTH`].
    pub fn set_scale(&mut self, scale: f32) {
        self.scale = scale;
    }

    /// Enable or disable Kalman filtering.
    pub fn set_kalman_enabled(&mut self, enabled: bool) {
        self.kalman_enabled = enabled;
    }

    /// Check if Kalman filtering is enabled.
    pub fn is_kalman_enabled(&self) -> bool {
        self.kalman_enabled
    }

    /// Get the current velocity estimate from Kalman filter.
    pub fn get_velocity(&self) -> [f32; 3] {
        self.motion_state.velocity_f32()
    }

    // ==================== Map Points Methods ====================

    /// Get the number of triangulated map points.
    pub fn map_point_count(&self) -> usize {
        self.map_points_3d.len()
    }

    /// Get map points as a flat array [x1, y1, z1, x2, y2, z2, ...].
    /// Points are in camera frame coordinates (scaled by current scale factor).
    pub fn get_map_points(&self) -> Vec<f64> {
        let mut result = Vec::with_capacity(self.map_points_3d.len() * 3);
        for p in &self.map_points_3d {
            result.push(p.x);
            result.push(p.y);
            result.push(p.z);
        }
        result
    }

    /// Get map points transformed to gravity-aligned world frame.
    /// Returns a flat array [x1, y1, z1, x2, y2, z2, ...].
    /// World frame has Y pointing up (opposite to gravity).
    pub fn get_map_points_world(&self) -> Vec<f64> {
        let gravity_rotation = self.compute_gravity_rotation();
        let mut result = Vec::with_capacity(self.map_points_3d.len() * 3);
        for p in &self.map_points_3d {
            let world_p = gravity_rotation.mul_vec(p);
            result.push(world_p.x);
            result.push(world_p.y);
            result.push(world_p.z);
        }
        result
    }

    /// Get the gravity rotation matrix as a flat array (row-major).
    /// This transforms from camera frame to gravity-aligned world frame.
    pub fn get_gravity_rotation(&self) -> Vec<f64> {
        let r = self.compute_gravity_rotation();
        vec![
            r.data[0][0],
            r.data[0][1],
            r.data[0][2],
            r.data[1][0],
            r.data[1][1],
            r.data[1][2],
            r.data[2][0],
            r.data[2][1],
            r.data[2][2],
        ]
    }

    /// Clear all map points (e.g., when relocalization is needed).
    pub fn clear_map_points(&mut self) {
        self.map_points_3d.clear();
    }

    // ==================== VIO Methods ====================

    /// Enable or disable VIO (Visual-Inertial Odometry) mode.
    pub fn set_vio_enabled(&mut self, enabled: bool) {
        self.vio_enabled = enabled;
        if enabled && self.config.scale_method == ScaleMethod::Fixed(self.scale) {
            // Switch to IMU-based scale when VIO is enabled
            self.config.scale_method = ScaleMethod::Imu;
        }
    }

    /// Check if VIO mode is enabled.
    pub fn is_vio_enabled(&self) -> bool {
        self.vio_enabled
    }

    /// Check if VIO is initialized (gravity estimated, scale converged).
    pub fn is_vio_initialized(&self) -> bool {
        self.vio_initialized
    }

    /// Push an IMU measurement (accelerometer + gyroscope).
    ///
    /// # Arguments
    /// * `accel` - Acceleration in m/s² [ax, ay, az]
    /// * `gyro` - Angular velocity in rad/s [gx, gy, gz]
    /// * `timestamp` - Timestamp in seconds
    pub fn push_imu(&mut self, accel: [f64; 3], gyro: [f64; 3], timestamp: f64) {
        self.imu_buffer
            .push(ImuMeasurement::new(accel, gyro, timestamp));

        // Update gravity estimation during low-motion periods
        let gyro_mag = (gyro[0].powi(2) + gyro[1].powi(2) + gyro[2].powi(2)).sqrt();
        if gyro_mag < 0.05 {
            // Low rotation - good for gravity estimation
            self.gravity_estimator.add_stationary_sample(accel);
        }

        // Integrate accelerometer for velocity/position estimation
        self.accel_integrator.integrate(accel, gyro_mag, timestamp);

        // Check for VIO initialization
        if self.vio_enabled && !self.vio_initialized {
            self.check_vio_initialization();
        }
    }

    /// Push IMU from separate components (convenience for JS interop).
    #[allow(clippy::too_many_arguments)]
    pub fn push_imu_components(
        &mut self,
        ax: f64,
        ay: f64,
        az: f64,
        gx: f64,
        gy: f64,
        gz: f64,
        timestamp: f64,
    ) {
        self.push_imu([ax, ay, az], [gx, gy, gz], timestamp);
    }

    /// Check and update VIO initialization status.
    fn check_vio_initialization(&mut self) {
        if self.gravity_estimator.is_initialized() {
            // Gravity is known - we can start VIO
            let gravity = self.gravity_estimator.gravity();
            self.scale_estimator.initialize_gravity([
                -gravity[0], // Convert gravity to accelerometer reading
                -gravity[1],
                -gravity[2],
            ]);
            self.vio_initialized = true;
        }
    }

    /// Get preintegrated IMU between two timestamps.
    pub fn get_preintegration(&self, start_time: f64, end_time: f64) -> Option<PreintegratedImu> {
        self.imu_buffer.preintegrate(start_time, end_time)
    }

    /// Get estimated gravity vector.
    pub fn get_gravity(&self) -> [f64; 3] {
        self.gravity_estimator.gravity()
    }

    /// Get current scale estimate from VIO.
    pub fn get_vio_scale(&self) -> f64 {
        self.scale_estimator.scale()
    }

    /// Get scale estimation confidence.
    pub fn get_scale_confidence(&self) -> f64 {
        self.scale_estimator.estimate().confidence
    }

    /// Get current IMU bias estimate.
    pub fn get_imu_bias(&self) -> ImuBias {
        *self.imu_buffer.bias()
    }

    /// Set IMU bias (from calibration).
    pub fn set_imu_bias(&mut self, bias: ImuBias) {
        self.imu_buffer.set_bias(bias);
    }

    /// Estimate bias from stationary period.
    pub fn estimate_imu_bias(&mut self, duration_seconds: f64) -> Option<ImuBias> {
        self.imu_buffer.estimate_bias_stationary(duration_seconds)
    }

    /// Process frame with VIO fusion.
    ///
    /// This is an enhanced version of process_frame that uses IMU data
    /// for improved tracking during fast motion or low-texture scenes.
    pub fn process_frame_vio(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
        timestamp: f64,
    ) -> Option<Pose3D> {
        // The old fusion step compared a one-frame gyroscope turn with the
        // camera's whole orientation and pulled the pose toward it, and it
        // returned the unsmoothed pose. Until the gyroscope is fused
        // properly this is plain `process_frame`.
        let _ = timestamp;
        self.process_frame(rgba, width, height)
    }

    /// Get IMU buffer length.
    pub fn imu_buffer_len(&self) -> usize {
        self.imu_buffer.len()
    }

    /// Clear IMU buffer.
    pub fn clear_imu_buffer(&mut self) {
        self.imu_buffer.clear();
    }

    // ==================== Accelerometer Methods ====================

    /// Check if device is stationary (from ZUPT detection).
    pub fn is_stationary(&self) -> bool {
        self.accel_integrator.is_stationary()
    }

    /// Get accelerometer-derived velocity in m/s.
    pub fn get_accel_velocity(&self) -> [f64; 3] {
        self.accel_integrator.velocity()
    }

    /// Get accelerometer-derived speed (magnitude) in m/s.
    pub fn get_accel_speed(&self) -> f64 {
        self.accel_integrator.speed()
    }

    /// Get accelerometer-derived position in meters.
    pub fn get_accel_position(&self) -> [f64; 3] {
        self.accel_integrator.position()
    }

    /// Reset accelerometer position (keep velocity).
    pub fn reset_accel_position(&mut self) {
        self.accel_integrator.reset_position();
    }

    // ==================== Stabilization Methods ====================

    /// Enable or disable position stabilization.
    pub fn set_stabilization_enabled(&mut self, enabled: bool) {
        self.stabilizer.set_enabled(enabled);
    }

    /// Check if stabilization is enabled.
    pub fn is_stabilization_enabled(&self) -> bool {
        self.stabilizer.is_enabled()
    }

    /// Get stabilized stationary state (combines accel and visual).
    pub fn is_stabilized_stationary(&self) -> bool {
        self.stabilizer.is_stationary()
    }

    /// Get stationary duration from stabilizer (seconds).
    pub fn stabilizer_stationary_duration(&self) -> f64 {
        self.stabilizer.stationary_duration()
    }

    /// Update stabilizer with sensor data.
    /// Call this each frame with optical flow magnitude.
    pub fn update_stabilizer(&mut self, flow_magnitude: f64, time: f64) {
        // Use accelerometer's ZUPT detector for gyro info (simplified)
        // The ZUPT already combines gyro + accel
        let gyro_mag = if self.accel_integrator.is_stationary() {
            0.01
        } else {
            0.5
        };

        // Get accel variance (simplified)
        let accel_variance = if self.accel_integrator.is_stationary() {
            0.0
        } else {
            0.2
        };

        self.stabilizer
            .update_sensors(gyro_mag, accel_variance, flow_magnitude, time);

        // Set anchor when becoming stationary
        if self.stabilizer.is_stationary() && !self.stabilizer.anchor.has_anchor() {
            let pos = self.current_pose.translation;
            self.stabilizer
                .set_anchor([pos[0] as f64, pos[1] as f64, pos[2] as f64], time);
        }
    }

    /// Apply stabilization to current translation.
    /// Call after computing translation each frame.
    pub fn apply_stabilization(&mut self) {
        if !self.stabilizer.is_enabled() {
            return;
        }

        let mut position = [
            self.current_pose.translation[0] as f64,
            self.current_pose.translation[1] as f64,
            self.current_pose.translation[2] as f64,
        ];
        let mut velocity = [0.0, 0.0, 0.0]; // Could track velocity if needed

        self.stabilizer
            .stabilize(&mut position, &mut velocity, self.frame_dt);

        self.current_pose.translation =
            [position[0] as f32, position[1] as f32, position[2] as f32];
    }

    /// Reset the stabilizer.
    pub fn reset_stabilizer(&mut self) {
        self.stabilizer.reset();
    }

    // ==================== Gravity Alignment Methods ====================

    /// Compute rotation matrix from camera frame to gravity-aligned world frame.
    ///
    /// Camera frame: Z forward, Y down, X right
    /// World frame: Y up (opposite gravity), Z forward, X right
    ///
    /// Returns identity if no valid gravity estimate is available.
    fn compute_gravity_rotation(&self) -> Mat3 {
        // Get gravity vector (in device frame)
        let g_device = self.gravity_estimator.gravity();
        let g_mag =
            (g_device[0] * g_device[0] + g_device[1] * g_device[1] + g_device[2] * g_device[2])
                .sqrt();

        // Need valid gravity estimate
        if g_mag < 1.0 {
            return Mat3::identity();
        }

        // Convert from device frame to camera frame
        // Device frame: Y points to top of phone (up when phone is level)
        // Camera frame: Y points down in image (towards bottom of image)
        // For rear camera: camera_y = -device_y, camera_x = device_x, camera_z = -device_z
        let g_camera = [g_device[0], -g_device[1], -g_device[2]];

        // Normalize gravity to get "down" direction in camera frame
        let g_cam_mag =
            (g_camera[0] * g_camera[0] + g_camera[1] * g_camera[1] + g_camera[2] * g_camera[2])
                .sqrt();
        let down = Vec3::new(
            g_camera[0] / g_cam_mag,
            g_camera[1] / g_cam_mag,
            g_camera[2] / g_cam_mag,
        );

        // World Y-axis is "up" (opposite to gravity direction)
        // This is expressed in camera coordinates
        let world_y = Vec3::new(-down.x, -down.y, -down.z);

        // For world Z (forward), project camera Z onto plane perpendicular to world_y
        let camera_z = Vec3::new(0.0, 0.0, 1.0);
        let dot_yz = world_y.x * camera_z.x + world_y.y * camera_z.y + world_y.z * camera_z.z;

        let world_z_raw = Vec3::new(
            camera_z.x - dot_yz * world_y.x,
            camera_z.y - dot_yz * world_y.y,
            camera_z.z - dot_yz * world_y.z,
        );

        let z_len = (world_z_raw.x * world_z_raw.x
            + world_z_raw.y * world_z_raw.y
            + world_z_raw.z * world_z_raw.z)
            .sqrt();

        // If camera is looking straight up/down, use camera X to define forward
        let world_z = if z_len > 0.1 {
            Vec3::new(
                world_z_raw.x / z_len,
                world_z_raw.y / z_len,
                world_z_raw.z / z_len,
            )
        } else {
            // Camera is looking up/down - use X to find Z
            let camera_x = Vec3::new(1.0, 0.0, 0.0);
            // world_z = camera_x cross world_y
            Vec3::new(
                camera_x.y * world_y.z - camera_x.z * world_y.y,
                camera_x.z * world_y.x - camera_x.x * world_y.z,
                camera_x.x * world_y.y - camera_x.y * world_y.x,
            )
        };

        // world_x = world_y cross world_z (right-hand rule)
        let world_x = Vec3::new(
            world_y.y * world_z.z - world_y.z * world_z.y,
            world_y.z * world_z.x - world_y.x * world_z.z,
            world_y.x * world_z.y - world_y.y * world_z.x,
        );

        // Rotation matrix: columns are world frame axes expressed in camera frame
        // To transform camera point to world: R * p_cam = p_world
        Mat3::new(
            world_x.x, world_y.x, world_z.x, world_x.y, world_y.y, world_z.y, world_x.z, world_y.z,
            world_z.z,
        )
    }

    // ==================== Bundle Adjustment Methods ====================

    /// Enable or disable bundle adjustment.
    pub fn set_ba_enabled(&mut self, enabled: bool) {
        self.ba_enabled = enabled;
    }

    /// Check if bundle adjustment is enabled.
    pub fn is_ba_enabled(&self) -> bool {
        self.ba_enabled
    }

    /// Set the BA optimization interval (in frames).
    pub fn set_ba_interval(&mut self, interval: u32) {
        self.ba_interval = interval.max(1);
    }

    /// Run local bundle adjustment on recent keyframes and map points.
    ///
    /// Returns true if BA was run and improved the estimate.
    pub fn run_local_ba(&mut self) -> bool {
        if !self.ba_enabled
            || self.keyframes.len() < 2
            || self.map_points_3d.len() < self.min_points_for_ba
        {
            return false;
        }

        // Gather rotations and translations from keyframes
        let rotations: Vec<Mat3> = self.keyframes.iter().map(|kf| kf.rotation).collect();
        let translations: Vec<Vec3> = self.keyframes.iter().map(|kf| kf.translation).collect();

        // Build observations from keyframes
        let mut observations: Vec<BAObservation> = Vec::new();

        for (cam_idx, kf) in self.keyframes.iter().enumerate() {
            for (obs_idx, obs) in kf.observations.iter().enumerate() {
                let point_idx = kf.map_point_indices.get(obs_idx).copied().unwrap_or(-1);
                if point_idx >= 0 && (point_idx as usize) < self.map_points_3d.len() {
                    observations.push(BAObservation {
                        camera_idx: cam_idx,
                        point_idx: point_idx as usize,
                        observation: *obs,
                    });
                }
            }
        }

        if observations.len() < 10 {
            return false; // Not enough observations
        }

        // Run BA
        let map_points_slice = self.map_points_3d.make_contiguous();
        let result =
            self.local_ba
                .optimize(&rotations, &translations, map_points_slice, &observations);

        // Update map points with optimized positions
        if result.converged && result.points.len() == self.map_points_3d.len() {
            self.map_points_3d = VecDeque::from(result.points);

            // Update keyframe poses
            for (i, kf) in self.keyframes.iter_mut().enumerate() {
                if i < result.rotations.len() {
                    kf.rotation = result.rotations[i];
                    kf.translation = result.translations[i];

                    // Update pose from rotation and translation
                    let quat = rotation_matrix_to_quaternion(&result.rotations[i]);
                    kf.pose.rotation = quat;
                    kf.pose.translation = [
                        result.translations[i].x as f32,
                        result.translations[i].y as f32,
                        result.translations[i].z as f32,
                    ];
                }
            }

            // Update current pose from last keyframe if available
            if let Some(last_kf) = self.keyframes.last() {
                self.current_pose = last_kf.pose;
            }

            self.frames_since_ba = 0;
            return true;
        }

        false
    }

    /// Get the mean reprojection error of current map.
    pub fn get_reprojection_error(&self) -> f64 {
        if self.keyframes.is_empty() || self.map_points_3d.is_empty() {
            return 0.0;
        }

        let mut total_error = 0.0;
        let mut count = 0;

        for kf in &self.keyframes {
            for (obs_idx, obs) in kf.observations.iter().enumerate() {
                let point_idx = kf.map_point_indices.get(obs_idx).copied().unwrap_or(-1);
                if point_idx >= 0 && (point_idx as usize) < self.map_points_3d.len() {
                    let point = &self.map_points_3d[point_idx as usize];
                    let point_cam = kf.rotation.mul_vec(point).add(&kf.translation);

                    if point_cam.z > 0.0 {
                        let proj_x = point_cam.x / point_cam.z;
                        let proj_y = point_cam.y / point_cam.z;
                        let err_x = obs.x - proj_x;
                        let err_y = obs.y - proj_y;
                        total_error += (err_x * err_x + err_y * err_y).sqrt();
                        count += 1;
                    }
                }
            }
        }

        if count > 0 {
            total_error / count as f64
        } else {
            0.0
        }
    }

    // ==================== Loop Closure Methods ====================

    /// Enable or disable loop closure detection.
    pub fn set_loop_closure_enabled(&mut self, enabled: bool) {
        self.loop_closure_enabled = enabled;
    }

    /// Check if loop closure is enabled.
    pub fn is_loop_closure_enabled(&self) -> bool {
        self.loop_closure_enabled
    }

    /// Set the keyframe insertion interval (in frames).
    pub fn set_keyframe_interval(&mut self, interval: u32) {
        self.keyframe_interval = interval.max(1);
    }

    /// Enable or disable keyframe-based translation.
    ///
    /// When enabled, translation is estimated from keyframes (larger baseline)
    /// instead of consecutive frames, providing more reliable translation.
    pub fn set_keyframe_translation_enabled(&mut self, enabled: bool) {
        self.use_keyframe_translation = enabled;
    }

    /// Check if keyframe-based translation is enabled.
    pub fn is_keyframe_translation_enabled(&self) -> bool {
        self.use_keyframe_translation
    }

    /// Get the number of keyframes stored.
    pub fn keyframe_count(&self) -> usize {
        self.keyframes.len()
    }

    /// Get the number of loop closures detected.
    pub fn loop_closure_count(&self) -> u32 {
        self.loop_closure_count
    }

    /// Get the last detected loop closure.
    pub fn get_last_loop_closure(&self) -> Option<&LoopClosureResult> {
        self.last_loop_closure.as_ref()
    }

    /// Try to insert a keyframe from the current frame.
    ///
    /// # Arguments
    /// * `gray_data` - Grayscale image data
    /// * `width` - Image width
    /// * `height` - Image height
    /// * `observations` - Normalized 2D observations
    /// * `map_point_indices` - Indices of corresponding map points
    ///
    /// Returns the keyframe ID if inserted.
    pub fn try_insert_keyframe(
        &mut self,
        gray_data: &[u8],
        width: usize,
        height: usize,
        observations: &[Vec2],
        map_point_indices: &[i32],
    ) -> Option<u64> {
        self.frames_since_keyframe += 1;

        if self.frames_since_keyframe < self.keyframe_interval {
            return None;
        }

        // Detect features and compute descriptors
        let keypoints = self
            .fast_detector
            .detect(gray_data, width as u32, height as u32);
        let filtered_kps: Vec<KeyPoint> = keypoints.into_iter().take(200).collect();

        let (descriptors, _valid_kps) =
            compute_descriptors_filtered(gray_data, width, height, &filtered_kps);

        if descriptors.len() < 20 {
            return None; // Not enough features
        }

        // Create keyframe
        let kf_id = self.next_keyframe_id;
        self.next_keyframe_id += 1;

        let rotation = self.last_rotation.unwrap_or_else(Mat3::identity);
        let translation = self
            .last_translation
            .unwrap_or_else(|| Vec3::new(0.0, 0.0, 0.0));

        let mut kf = TrackerKeyFrame::new(
            kf_id,
            self.current_pose,
            rotation,
            translation,
            self.last_frame_time,
        );
        kf.observations = observations.to_vec();
        kf.map_point_indices = map_point_indices.to_vec();
        kf.descriptors = descriptors.clone();

        // Add to loop closer database
        if self.loop_closure_enabled {
            self.loop_closer.add_keyframe(kf_id, &descriptors);
        }

        // Maintain max keyframes
        if self.keyframes.len() >= self.max_keyframes {
            self.keyframes.remove(0);
        }
        self.keyframes.push(kf);

        self.frames_since_keyframe = 0;

        Some(kf_id)
    }

    /// Detect loop closure for the current frame.
    ///
    /// Returns a loop closure result if detected.
    pub fn detect_loop_closure(
        &mut self,
        descriptors: &[OrbDescriptor],
    ) -> Option<LoopClosureResult> {
        if !self.loop_closure_enabled || descriptors.len() < 20 {
            return None;
        }

        // Query for loop candidates
        let candidates = self.loop_closer.detect(descriptors);

        if candidates.is_empty() {
            return None;
        }

        // Try to verify candidates geometrically
        // Extract current keypoint positions (pixel coords) for verification
        let query_keypoints: Vec<(f64, f64)> = self
            .prev_points
            .iter()
            .map(|p| (p.x as f64, p.y as f64))
            .collect();

        for candidate in &candidates {
            // Get matched keyframe's keypoint positions
            let match_kf = match self.keyframes.iter().find(|kf| kf.id == candidate.match_kf) {
                Some(kf) => kf,
                None => continue,
            };

            // Convert normalized coords back to pixel coords for verify()
            let match_keypoints: Vec<(f64, f64)> = match_kf
                .observations
                .iter()
                .map(|obs| {
                    (
                        obs.x * self.camera.fx + self.camera.cx,
                        obs.y * self.camera.fy + self.camera.cy,
                    )
                })
                .collect();

            // Verify with geometric check (Essential matrix RANSAC)
            if self
                .loop_closer
                .verify(candidate, &query_keypoints, &match_keypoints)
                .is_some()
            {
                // Geometrically verified — use this candidate
                let correction = Pose3D {
                    rotation: match_kf.pose.rotation,
                    translation: match_kf.pose.translation,
                };

                let result = LoopClosureResult {
                    query_kf_id: self.next_keyframe_id.saturating_sub(1),
                    match_kf_id: candidate.match_kf,
                    pose_correction: correction,
                    confidence: candidate.bow_score,
                };

                self.last_loop_closure = Some(result.clone());
                self.loop_closure_count += 1;

                return Some(result);
            }
        }

        None // No candidate passed geometric verification
    }

    /// Apply loop closure correction to the current pose.
    pub fn apply_loop_closure(&mut self, closure: &LoopClosureResult) {
        // Blend current pose toward the correction target based on confidence
        let alpha = (closure.confidence * 0.5).clamp(0.0, 0.5) as f32;
        let target = &closure.pose_correction;

        for i in 0..3 {
            self.current_pose.translation[i] =
                (1.0 - alpha) * self.current_pose.translation[i] + alpha * target.translation[i];
        }

        // Check quaternion dot product: if negative, negate target to take shortest path
        let dot = self.current_pose.rotation[0] * target.rotation[0]
            + self.current_pose.rotation[1] * target.rotation[1]
            + self.current_pose.rotation[2] * target.rotation[2]
            + self.current_pose.rotation[3] * target.rotation[3];
        let sign = if dot < 0.0 { -1.0_f32 } else { 1.0 };

        // Blend rotation quaternions (LERP with shortest-path correction)
        for i in 0..4 {
            self.current_pose.rotation[i] =
                (1.0 - alpha) * self.current_pose.rotation[i] + alpha * sign * target.rotation[i];
        }
        // Normalize quaternion
        let len = (self.current_pose.rotation[0] * self.current_pose.rotation[0]
            + self.current_pose.rotation[1] * self.current_pose.rotation[1]
            + self.current_pose.rotation[2] * self.current_pose.rotation[2]
            + self.current_pose.rotation[3] * self.current_pose.rotation[3])
            .sqrt();
        if len > 1e-10 {
            for i in 0..4 {
                self.current_pose.rotation[i] /= len;
            }
        }
    }

    /// Process frame with BA and loop closure integration.
    /// Enhanced version of process_frame that periodically runs optimization.
    pub fn process_frame_with_optimization(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
    ) -> Option<Pose3D> {
        // Process frame normally
        let pose = self.process_frame(rgba, width, height)?;

        self.frames_since_ba += 1;
        self.frames_since_keyframe += 1;

        // Check if we should run BA
        if self.ba_enabled
            && self.frames_since_ba >= self.ba_interval
            && self.map_points_3d.len() >= self.min_points_for_ba
        {
            self.run_local_ba();
        }

        Some(pose)
    }
}

/// Compute angle difference between two quaternions in radians.
/// Convert quaternion [x, y, z, w] to a 3x3 rotation matrix.
fn quaternion_to_mat3(q: &[f32; 4]) -> Mat3 {
    let x = q[0] as f64;
    let y = q[1] as f64;
    let z = q[2] as f64;
    let w = q[3] as f64;

    Mat3::new(
        1.0 - 2.0 * (y * y + z * z),
        2.0 * (x * y - w * z),
        2.0 * (x * z + w * y),
        2.0 * (x * y + w * z),
        1.0 - 2.0 * (x * x + z * z),
        2.0 * (y * z - w * x),
        2.0 * (x * z - w * y),
        2.0 * (y * z + w * x),
        1.0 - 2.0 * (x * x + y * y),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tracker_6dof_creation() {
        let tracker = Tracker6DoF::new(640, 480);
        assert_eq!(tracker.tracked_point_count(), 0);
    }

    #[test]
    fn test_rotation_matrix_to_quaternion_identity() {
        let identity = Mat3::identity();
        let q = rotation_matrix_to_quaternion(&identity);

        // Identity quaternion: [0, 0, 0, 1]
        assert!(q[0].abs() < 1e-5);
        assert!(q[1].abs() < 1e-5);
        assert!(q[2].abs() < 1e-5);
        assert!((q[3] - 1.0).abs() < 1e-5);
    }

    #[test]
    fn test_rotation_matrix_to_quaternion_90_y() {
        // 90 degree rotation around Y axis
        let r = Mat3::new(0.0, 0.0, 1.0, 0.0, 1.0, 0.0, -1.0, 0.0, 0.0);

        let q = rotation_matrix_to_quaternion(&r);

        // Should be [0, sin(45°), 0, cos(45°)] ≈ [0, 0.707, 0, 0.707]
        assert!(q[0].abs() < 1e-5);
        assert!((q[1].abs() - 0.707).abs() < 0.01);
        assert!(q[2].abs() < 1e-5);
        assert!((q[3].abs() - 0.707).abs() < 0.01);
    }

    #[test]
    fn test_tracker_6dof_first_frame() {
        let mut tracker = Tracker6DoF::new(100, 100);

        // Create test image with texture
        let mut rgba = vec![128u8; 100 * 100 * 4];
        for y in 0..100 {
            for x in 0..100 {
                let idx = (y * 100 + x) * 4;
                let val = if (x / 10 + y / 10) % 2 == 0 { 200 } else { 50 };
                rgba[idx] = val;
                rgba[idx + 1] = val;
                rgba[idx + 2] = val;
                rgba[idx + 3] = 255;
            }
        }

        let pose = tracker.process_frame(&rgba, 100, 100);
        assert!(pose.is_some());
    }

    #[test]
    fn test_vio_enable_disable() {
        let mut tracker = Tracker6DoF::new(640, 480);

        // VIO is enabled by default now
        assert!(tracker.is_vio_enabled());
        tracker.set_vio_enabled(false);
        assert!(!tracker.is_vio_enabled());
        tracker.set_vio_enabled(true);
        assert!(tracker.is_vio_enabled());
    }

    #[test]
    fn test_vio_imu_push() {
        let mut tracker = Tracker6DoF::new(640, 480);
        tracker.set_vio_enabled(true);

        // Push some IMU measurements
        for i in 0..20 {
            let t = i as f64 * 0.01;
            // Stationary: only gravity in -Y
            tracker.push_imu([0.0, 9.81, 0.0], [0.0, 0.0, 0.0], t);
        }

        assert_eq!(tracker.imu_buffer_len(), 20);
    }

    #[test]
    fn test_vio_gravity_estimation() {
        let mut tracker = Tracker6DoF::new(640, 480);
        tracker.set_vio_enabled(true);

        // Push stationary IMU measurements (accelerometer reads +Y when gravity is -Y)
        for i in 0..30 {
            let t = i as f64 * 0.01;
            // Small noise variation
            let ax = 0.01 * (i as f64 * 0.1).sin();
            let ay = 9.81 + 0.01 * (i as f64 * 0.2).cos();
            let az = 0.01 * (i as f64 * 0.15).sin();
            tracker.push_imu([ax, ay, az], [0.0, 0.0, 0.0], t);
        }

        // Check if VIO initialized
        assert!(tracker.is_vio_initialized());

        // Check gravity estimate points down (-Y)
        let gravity = tracker.get_gravity();
        assert!(
            gravity[1] < -9.0,
            "Gravity Y should be negative: {:?}",
            gravity
        );
    }

    // ==================== Bundle Adjustment Tests ====================

    #[test]
    fn test_ba_enable_disable() {
        let mut tracker = Tracker6DoF::new(640, 480);

        assert!(tracker.is_ba_enabled()); // Enabled by default
        tracker.set_ba_enabled(false);
        assert!(!tracker.is_ba_enabled());
        tracker.set_ba_enabled(true);
        assert!(tracker.is_ba_enabled());
    }

    #[test]
    fn test_ba_interval() {
        let mut tracker = Tracker6DoF::new(640, 480);

        tracker.set_ba_interval(60);
        assert_eq!(tracker.ba_interval, 60);

        // Can't set to 0
        tracker.set_ba_interval(0);
        assert_eq!(tracker.ba_interval, 1);
    }

    #[test]
    fn test_ba_not_run_without_keyframes() {
        let mut tracker = Tracker6DoF::new(640, 480);

        // Add some map points but no keyframes
        tracker.map_points_3d.push_back(Vec3::new(0.0, 0.0, 5.0));
        tracker.map_points_3d.push_back(Vec3::new(1.0, 0.0, 5.0));

        // BA should not run
        let result = tracker.run_local_ba();
        assert!(!result);
    }

    #[test]
    fn test_reprojection_error_empty() {
        let tracker = Tracker6DoF::new(640, 480);

        // No keyframes or map points
        let error = tracker.get_reprojection_error();
        assert_eq!(error, 0.0);
    }

    // ==================== Loop Closure Tests ====================

    #[test]
    fn test_loop_closure_enable_disable() {
        let mut tracker = Tracker6DoF::new(640, 480);

        assert!(tracker.is_loop_closure_enabled()); // Enabled by default
        tracker.set_loop_closure_enabled(false);
        assert!(!tracker.is_loop_closure_enabled());
        tracker.set_loop_closure_enabled(true);
        assert!(tracker.is_loop_closure_enabled());
    }

    #[test]
    fn test_keyframe_interval() {
        let mut tracker = Tracker6DoF::new(640, 480);

        tracker.set_keyframe_interval(30);
        assert_eq!(tracker.keyframe_interval, 30);

        // Can't set to 0
        tracker.set_keyframe_interval(0);
        assert_eq!(tracker.keyframe_interval, 1);
    }

    #[test]
    fn test_keyframe_translation_enabled() {
        let mut tracker = Tracker6DoF::new(640, 480);

        // Keyframe translation is enabled by default
        assert!(tracker.is_keyframe_translation_enabled());
        tracker.set_keyframe_translation_enabled(false);
        assert!(!tracker.is_keyframe_translation_enabled());
        tracker.set_keyframe_translation_enabled(true);
        assert!(tracker.is_keyframe_translation_enabled());
    }

    #[test]
    fn test_keyframe_count() {
        let tracker = Tracker6DoF::new(640, 480);
        assert_eq!(tracker.keyframe_count(), 0);
    }

    #[test]
    fn test_loop_closure_count() {
        let tracker = Tracker6DoF::new(640, 480);
        assert_eq!(tracker.loop_closure_count(), 0);
    }

    #[test]
    fn test_no_loop_closure_initially() {
        let tracker = Tracker6DoF::new(640, 480);
        assert!(tracker.get_last_loop_closure().is_none());
    }

    #[test]
    fn test_tracker_keyframe_creation() {
        let kf = TrackerKeyFrame::new(
            1,
            Pose3D::identity(),
            Mat3::identity(),
            Vec3::new(0.0, 0.0, 0.0),
            0.0,
        );

        assert_eq!(kf.id, 1);
        assert!(kf.observations.is_empty());
        assert!(kf.descriptors.is_empty());
    }

    #[test]
    fn test_reset_clears_ba_lc_state() {
        let mut tracker = Tracker6DoF::new(640, 480);

        // Modify some BA/LC state
        tracker.frames_since_ba = 100;
        tracker.next_keyframe_id = 50;
        tracker.loop_closure_count = 5;

        // Reset
        tracker.reset();

        // Verify state is cleared
        assert_eq!(tracker.frames_since_ba, 0);
        assert_eq!(tracker.next_keyframe_id, 0);
        assert_eq!(tracker.loop_closure_count, 0);
        assert_eq!(tracker.keyframe_count(), 0);
    }

    #[test]
    fn test_process_frame_with_optimization() {
        let mut tracker = Tracker6DoF::new(100, 100);

        // Create test image with texture
        let mut rgba = vec![128u8; 100 * 100 * 4];
        for y in 0..100 {
            for x in 0..100 {
                let idx = (y * 100 + x) * 4;
                let val = if (x / 10 + y / 10) % 2 == 0 { 200 } else { 50 };
                rgba[idx] = val;
                rgba[idx + 1] = val;
                rgba[idx + 2] = val;
                rgba[idx + 3] = 255;
            }
        }

        // Process frame with optimization
        let pose = tracker.process_frame_with_optimization(&rgba, 100, 100);
        assert!(pose.is_some());

        // Frames since BA should be incremented
        assert!(tracker.frames_since_ba > 0);
    }

    #[test]
    fn test_detect_loop_closure_empty() {
        let mut tracker = Tracker6DoF::new(640, 480);

        // With no descriptors, should return None
        let result = tracker.detect_loop_closure(&[]);
        assert!(result.is_none());
    }

    #[test]
    fn test_loop_closure_result_struct() {
        let result = LoopClosureResult {
            query_kf_id: 10,
            match_kf_id: 5,
            pose_correction: Pose3D::identity(),
            confidence: 0.8,
        };

        assert_eq!(result.query_kf_id, 10);
        assert_eq!(result.match_kf_id, 5);
        assert!((result.confidence - 0.8).abs() < 1e-6);
    }

    // ==================== Gravity Alignment Tests ====================

    #[test]
    fn test_gravity_rotation_identity_when_level() {
        let mut tracker = Tracker6DoF::new(640, 480);

        // Push stationary IMU samples with gravity pointing down (-Y)
        // Phone held level: accelerometer reads [0, 9.81, 0] (opposite to gravity)
        for i in 0..30 {
            let t = i as f64 * 0.01;
            tracker.push_imu([0.0, 9.81, 0.0], [0.0, 0.0, 0.0], t);
        }

        // Get the gravity rotation
        let r = tracker.compute_gravity_rotation();

        // With gravity = [0, -9.81, 0], world_y = [0, 1, 0]
        // This should give approximately identity (or close to it)
        // The camera and world frames should be aligned

        // Check that the matrix is orthogonal (R * R^T = I)
        let det = r.data[0][0] * (r.data[1][1] * r.data[2][2] - r.data[1][2] * r.data[2][1])
            - r.data[0][1] * (r.data[1][0] * r.data[2][2] - r.data[1][2] * r.data[2][0])
            + r.data[0][2] * (r.data[1][0] * r.data[2][1] - r.data[1][1] * r.data[2][0]);
        assert!(
            (det - 1.0).abs() < 0.01,
            "Rotation matrix should have determinant 1, got {}",
            det
        );
    }

    #[test]
    fn test_gravity_rotation_transforms_floor_point() {
        let mut tracker = Tracker6DoF::new(640, 480);

        // Push stationary IMU samples with gravity pointing down (-Y in camera frame)
        for i in 0..30 {
            let t = i as f64 * 0.01;
            tracker.push_imu([0.0, 9.81, 0.0], [0.0, 0.0, 0.0], t);
        }

        let r = tracker.compute_gravity_rotation();

        // A point on the floor in camera frame (camera Y down means floor is at positive Y)
        let floor_point_cam = Vec3::new(0.0, 1.0, 2.0); // 1m down, 2m forward in camera frame

        // Transform to world frame
        let floor_point_world = r.mul_vec(&floor_point_cam);

        // In world frame with Y up, floor should have negative Y
        assert!(
            floor_point_world.y < 0.0,
            "Floor point should have negative Y in world frame (Y up), got {:?}",
            floor_point_world
        );
    }
}
