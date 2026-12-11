//! The 6DoF tracker: the camera's orientation and position in the world from
//! its picture, with the gyroscope as a witness of rotation where there is
//! one.
//!
//! Corners are followed from frame to frame by optical flow. Each frame is
//! then explained relative to a keyframe, either as a turn alone or as a
//! turn with travel, and the keyframe is replaced when the view has moved on.
//! The position has no absolute scale: it is reported as if the typical
//! scene point were `scale` units away.
//!
//! Uses pure-Rust linear algebra types (Vec2, Vec3, Mat3) for full WASM compatibility.

use std::collections::VecDeque;

use crate::camera::CameraIntrinsics;
use crate::features::{non_maximum_suppression, rgba_to_grayscale, FastDetector};

use super::essential_pure::{
    choose_valid_pose_with_support, compute_essential_ransac, compute_parallax,
    decompose_essential, inverse_depths, pose_support, refine_with_rotation_prior,
    rotation_from_vector, travel_given_rotation, PoseSupport,
};
use super::five_point::compute_essential_5pt_ransac;
use super::gyro::{rotation_vector, AxisOrder, Gyro, GyroStatus};
use super::linalg::{rotation_matrix_to_quaternion, Mat3, Vec2, Vec3};
use super::pose_filter::PoseSmoother;
use super::pyramid::build_pyramid;
use super::rotation_fit::{fit_rotation_ransac, RotationFit};
use super::types::{Point2, Pose3D, TrackerConfig};
use super::{GrayImage, LucasKanadeTracker};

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
    /// Parallax (degrees) from which travel since the keyframe is taken at
    /// face value; below half of it, it is not taken up at all
    pub min_parallax: f64,
    /// Assumed distance to the typical scene point, in world units (see
    /// [`Tracker6DoF::set_scale`])
    pub scene_depth: f32,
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
            min_parallax: 0.3,
            scene_depth: DEFAULT_SCENE_DEPTH,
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
    /// Assumed distance to the typical scene point (see `set_scale`)
    scale: f32,
    /// Triangulated 3D map points (in world/first-camera frame)
    map_points_3d: VecDeque<Vec3>,
    /// Maximum number of map points to store
    max_map_points: usize,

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
        let scale = config.scene_depth;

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
            scale,
            map_points_3d: VecDeque::new(),
            max_map_points: 500, // Keep up to 500 map points

            last_max_parallax: 0.0,
        }
    }

    /// Set camera intrinsics (for calibrated cameras).
    ///
    /// Tracking starts afresh from the next frame: the pose, the keyframe and
    /// the map points were all worked out with the old intrinsics. The scene
    /// distance and the smoothing strength are kept.
    pub fn set_camera(&mut self, camera: CameraIntrinsics) {
        self.camera = camera;
        self.reset();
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
                        None => self
                            .gyro
                            .compare_with_camera(time_ms, &Mat3::identity(), false),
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
                let new_keyframe = update.new_keyframe;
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
                } else if let Some(motion) = self.estimate_relative_motion(prev_points, curr_points)
                {
                    // Keep the orientation going from the previous frame.
                    let r_wc_prev = quaternion_to_mat3(&self.current_pose.rotation);
                    let r_wc = r_wc_prev.mul(&motion.rotation.transpose());
                    self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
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
        self.map_points_3d.clear();
        self.last_max_parallax = 0.0;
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

    /// Clear all map points (e.g., when relocalization is needed).
    pub fn clear_map_points(&mut self) {
        self.map_points_3d.clear();
    }

    // ==================== VIO Methods ====================

    // ==================== Accelerometer Methods ====================

    // ==================== Stabilization Methods ====================

    // ==================== Gravity Alignment Methods ====================

    // ==================== Bundle Adjustment Methods ====================

    // ==================== Loop Closure Methods ====================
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
    fn test_reset_keeps_the_settings() {
        let mut tracker = Tracker6DoF::new(640, 480);
        tracker.set_scale(2.5);
        tracker.set_smoothing(0.3);
        assert!(tracker.set_field_of_view(64.0));
        tracker.reset();
        assert_eq!(tracker.get_scale(), 2.5);
        assert_eq!(tracker.get_smoothing(), 0.3);
        assert!((tracker.get_field_of_view() - 64.0).abs() < 1e-9);
        assert_eq!(tracker.tracked_point_count(), 0);
        assert_eq!(tracker.frame_report().mode, "first");
    }

    #[test]
    fn test_config_sets_the_scene_distance() {
        let config = Tracker6DoFConfig {
            scene_depth: 3.0,
            ..Tracker6DoFConfig::default()
        };
        let tracker = Tracker6DoF::with_config(640, 480, config);
        assert_eq!(tracker.get_scale(), 3.0);
        assert_eq!(Tracker6DoF::new(640, 480).get_scale(), DEFAULT_SCENE_DEPTH);
    }
}
