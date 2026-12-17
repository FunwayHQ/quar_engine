//! The 6DoF tracker: the camera's orientation and position in the world from
//! its picture, with the gyroscope as a witness of rotation where there is
//! one.
//!
//! Corners are followed from frame to frame by optical flow. Each frame is
//! first explained relative to a keyframe, either as a turn alone or as a
//! turn with travel (`keyframe.rs`); the keyframe is replaced when the view
//! has moved on. Points seen from two places far enough apart are placed in
//! a map, and once enough of them are in view the pose is taken from where
//! they appear, which ties it to places seen before (`mapping.rs`; the map
//! itself is in `map.rs`, the pose fit in `map_pose.rs`). This file holds
//! the tracker's state, its settings and the frame loop that puts the steps
//! in order.
//!
//! The position has no absolute scale: it is reported as if the typical
//! scene point were `scale` units away.
//!
//! Uses pure-Rust linear algebra types (Vec2, Vec3, Mat3) for full WASM compatibility.

use crate::camera::CameraIntrinsics;
use crate::features::{
    non_maximum_suppression, non_maximum_suppression_grid, rgba_to_grayscale, FastDetector,
};

use super::essential_pure::{
    choose_valid_pose_with_support, compute_essential_ransac, compute_parallax,
    decompose_essential, inverse_depths, pose_support, refine_with_rotation_prior,
    rotation_from_vector, travel_given_rotation, PoseSupport,
};
use super::five_point::compute_essential_5pt_ransac;
use super::gyro::{rotation_vector, AxisOrder, Gyro, GyroStatus, Weighing};
use super::linalg::{rotation_matrix_to_quaternion, Mat3, Vec2, Vec3};
use super::map::{meeting_point, turned_about, Glance, Looks, Map, MapPoint, Patch};
use super::map_pose::{pose_from_map, MapFit, RotationPrior};
use super::metres::{Measured, Metres, Units, Waiting, USUAL_DELAY_MS};
use super::pose_filter::PoseSmoother;
use super::pose_graph::{Keyframe, Spread};
use super::pyramid::build_pyramid;
use super::rotation_fit::{fit_rotation_ransac, RotationFit};
use super::surfaces::{each_place_once, Landing, Surface, SurfacePoint, Surfaces};
use super::track::{Sighting, Track};
use super::types::{Point2, Pose3D, TrackerConfig};
use super::up::{Up, UpSource};
use super::{GrayImage, LucasKanadeTracker};

mod keyframe;
mod mapping;
mod relocalize;

use mapping::{
    ELSEWHERE_INTERVAL, ELSEWHERE_LONGEST, FOUND_AGAIN_MOVE, FOUND_AGAIN_TURN, MAX_MAP_POINTS,
    REFIND_INTERVAL,
};
use relocalize::{RELOCALIZE_INTERVAL, RELOCALIZE_LONGEST};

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

/// While short of features, new ones are detected at most this often (frames).
const FEATURE_TOP_UP_INTERVAL: u32 = 5;

/// A track that disagrees with the camera's motion this many frames running
/// is dropped: it sits on something that moves, or it has slid off its point.
const MAX_TRACK_MISSES: u8 = 3;

/// How firmly the orientation is held to the gyroscope's record of the turn
/// since the keyframe, in radians (0.03 degrees). The picture's matches are
/// weighed against this.
///
/// This is firmer than the gyroscope is accurate (its drift over the second
/// or so a keyframe lasts, and what a millisecond or two of timing error
/// costs during a fast turn, come to more like a tenth of a degree). It has
/// to be, because of what it is weighed against. Where a turn and a sideways
/// step look alike, the picture has almost nothing to say about which it
/// was, and the little it does say is mostly the camera's own faults (lines
/// of the picture read out one after another, a lens that is not quite the
/// one assumed). Held more loosely (0.15 degrees was tried first), the
/// orientation followed those faults keyframe after keyframe: on recordings
/// of a phone carried past a floor it ended up four degrees from the
/// gyroscope's own record within seconds, and the map's floor tilted with
/// it. The keyframe still takes the orientation as fitted, so what the
/// picture insists on for long is followed, a few hundredths of a degree at
/// a time.
const GYRO_ROTATION_SIGMA: f64 = 0.0005236;

/// How firmly the orientation is held to the keyframe's estimate where there
/// is no gyroscope and the mapped points in view are too few, or too close
/// together, to know better (0.15 degrees), and how loosely to anything once
/// the picture was lost and tracking has begun again (3 degrees).
const KEYFRAME_ROTATION_SIGMA: f64 = 0.002618;
const ROTATION_SIGMA_AFTER_LOSS: f64 = 0.05236;

/// When the gyroscope comes into use, the orientation is put right from its
/// record since the first frame if the camera's own account is further than
/// this from it, in radians (half a degree); but only within this many
/// frames of the first (ten seconds), which is as long as that record can
/// be vouched for to a fraction of a degree. Later than that the picture's
/// account, which by then rests on a map, is left to stand.
const ORIENTATION_PUT_RIGHT_FROM: f64 = 0.008727;
const FRAMES_THE_GYROSCOPE_VOUCHES_FOR: u32 = 300;

/// Noise of a match, in pixels, in that weighing.
const MATCH_NOISE_PX: f64 = 0.5;

/// A place of the world that a page wants kept where it is: what it has put
/// there (a picture on a wall, a rocket on the floor) should stay on the
/// scene, whatever the tracker comes to think of its own past. The tracker
/// does revise that: when it finds its way back to a part of the map it had
/// drifted away from, everything it mapped in between is moved by the drift
/// that is taken out (by its share of it, where the correction is spread
/// along the walk), and an anchor placed in between moves with it.
#[derive(Debug, Clone, Copy)]
struct Anchor {
    /// Where it is, in world coordinates.
    position: Vec3,
    /// How the world has been turned under it since it was placed: the
    /// product of the turns of every move it has been carried through.
    turned: Mat3,
    /// How many times larger the world has been made under it since it was
    /// placed: put in metres, or its part of the map carried into an older
    /// one that has the scene at another size.
    scaled: f64,
    /// The part of the map the tracker stood on when it was placed.
    island: u32,
    /// The frame in which it was placed.
    placed: u32,
}

/// The map is looked over for surfaces every so many frames (five times a
/// second at thirty frames a second).
const SURFACES_INTERVAL: u32 = 6;

/// How much less exactly a point is placed in a picture that moved while it
/// was taken: this share of how far the picture moved since the frame
/// before. (At eight pixels a frame, a brisk step past a floor, matches may
/// be off by 1.4 pixels instead of 1. Held to 1, nearly half of them counted
/// as disagreeing with the motion there and were dropped within a few
/// frames, and with them the mapped points they held. Twice this share was
/// tried too and let more wrong matches through than it saved right ones.)
const BLUR_SHARE: f64 = 0.05;

/// What the tracker made of one frame, for looking inside it: which
/// explanation of the picture it settled on, and on what evidence.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct FrameReport {
    /// "first" (nothing to compare with yet), "turned" (the camera only
    /// turned since the keyframe), "travelled" (it moved as well), "held"
    /// (the estimate put the camera further from where it was a frame ago
    /// than a hand can move it: the position was kept), "unmatched" (the
    /// keyframe could not be matched: the orientation was carried forward
    /// and the position kept) or "restarted" (too few points were left, and
    /// new ones were detected).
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
    /// What the gyroscope was weighed against in this frame: "matches" (the
    /// matches with the keyframe, which every way of reading the gyroscope
    /// had to explain) or "" (nothing: the phone had hardly turned since the
    /// keyframe, the frame came without a time, or there is no gyroscope).
    pub gyro_evidence: &'static str,
    /// How many mapped points the pose rests on (0 when it was worked out
    /// from the keyframe alone).
    pub map_points: u32,
    /// How many mapped points that had been lost were found again in this
    /// frame, and how many points the map holds.
    pub map_refound: u32,
    pub map_size: u32,
    /// How many followed points had slipped off their map points (they
    /// suddenly looked unlike them) and were put back on them in this
    /// frame, and how many were parted from them instead.
    pub map_reseated: u32,
    pub map_parted: u32,
    /// The tracker found its place in the map again from the picture
    /// alone, after the pose had come away from it (the picture was lost,
    /// or the pose rested on nothing mapped for a while): the pose was set
    /// to where the map says the camera is.
    pub relocalized: bool,
    /// Where a stretch of the accelerometer's readings was compared with
    /// the tracker's motion in this frame: metres per unit of the world,
    /// with the sign the readings came with, how closely the two accounts
    /// agreed (a correlation), and how much later than the frames the
    /// readings were found to show the same motion (milliseconds). 0 for
    /// all three otherwise.
    pub metres_stretch: f32,
    pub metres_agreement: f32,
    pub metres_lag: f32,
    /// The world was put in metres in this frame: every position was
    /// multiplied by this (about the world's origin). 0 otherwise.
    pub metres_applied: f32,
    /// What `metres_applied` multiplied was not the whole world but the
    /// part of the map the tracker stands on (with the camera's poses and
    /// what was anchored on it): measured again, it had come away from
    /// metres. The rest of the map was left as it was.
    pub metres_again: bool,
    /// Drift was taken out in this frame (the tracker came back to a part of
    /// its map it had left) and the correction was spread along the way the
    /// camera walked since: over this many keyframes. 0 otherwise, also
    /// where the correction moved what was mapped since in one piece.
    pub spread_over: u32,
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
            gyro_evidence: "",
            map_points: 0,
            map_refound: 0,
            map_size: 0,
            map_reseated: 0,
            map_parted: 0,
            relocalized: false,
            metres_stretch: 0.0,
            metres_agreement: 0.0,
            metres_lag: 0.0,
            metres_applied: 0.0,
            metres_again: false,
            spread_over: 0,
        }
    }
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
    /// The points being followed. Each carries where it was in the keyframe
    /// (so matching against the keyframe needs no optical-flow pass of its
    /// own) and, once it has one, its place in the map.
    tracks: Vec<Track>,
    /// The points of the scene placed in the world so far
    map: Map,
    /// Whether the pose of the frame last processed was taken from the map
    map_tracking: bool,
    /// Tracking was lost and has begun again somewhere not yet tied to the
    /// map: the map is being searched for more widely
    finding_the_map: bool,
    /// Whether the pose has rested on the map at some time, and for how
    /// many frames running it has not (see `adrift`)
    stood_on_the_map: bool,
    frames_off_the_map: u32,
    /// The part of the map that newly placed points join. When the pose
    /// comes adrift a new part begins: what is mapped from then on is true
    /// in itself, but where it lies against the older map is not known
    /// until the two are seen together
    island: u32,
    next_island: u32,
    was_adrift: bool,
    /// The pose of this frame was taken from an older part of the map than
    /// the one the tracker had been building: it has found its way back
    rejoined: bool,
    /// The tracker found its place in the map again from the picture alone
    /// in this frame (`find_its_place_again`), and the frame in which it
    /// next tries while the pose is adrift
    relocalized: bool,
    relocalize_next: u32,
    relocalize_wait: u32,
    /// Where in the less recently seen lost points the next try begins
    relocalize_turn: usize,
    /// What the page has asked to have kept in place, by number (a removed
    /// one leaves its number unused)
    anchors: Vec<Option<Anchor>>,
    /// The step from the keyframe to the next is not one the tracker
    /// followed in the picture (it was lost, could not be matched, or the
    /// pose leapt onto the map): a correction is not spread across it.
    walk_broken: bool,

    // ==================== Keyframe-Based Pose ====================
    /// Number of points the keyframe started with
    keyframe_point_count: usize,
    /// Frame count when keyframe was captured
    keyframe_frame: u32,
    /// Camera pose (camera-to-world) at the keyframe
    keyframe_pose: Pose3D,
    /// When the keyframe was captured, if its frame came with a time
    keyframe_time_ms: Option<f64>,

    /// Lucas-Kanade tracker
    lk_tracker: LucasKanadeTracker,
    /// FAST detector for finding new features
    fast_detector: FastDetector,
    /// Current pose estimate (rotation + translation)
    current_pose: Pose3D,
    /// The phone's gyroscope: its readings, and whether they are believed
    gyro: Gyro,
    /// The accelerometer, and what it says the world's units are in metres
    metres: Metres,
    /// The pose in the frame being processed does not run on from the one
    /// before: it was found again, carried onto another part of the map, or
    /// put right as the gyroscope came into use
    pose_jumped: bool,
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
    /// keyframe, in radians per second about the camera's own axes
    gyro_rate: Vec3,
    gyro_rate_at_keyframe: Vec3,
    /// Whether the gyroscope was in use in the frame last processed
    gyro_in_use: bool,
    /// How far the camera has been moving from one frame to the next of
    /// late, in world units (a running average)
    recent_step: f64,
    /// How far away the typical point in view has been of late, by the map,
    /// in world units
    scene_depth_lately: f64,
    /// How far a match may be off in this frame besides the usual, in
    /// pixels, for the blur of the picture's own motion
    blur_px: f64,
    /// The last frame in which the followed points were held to their map
    /// points' looks and found in order, and how much fine detail that
    /// picture showed, across and down (`hold_to_their_looks`).
    looked_sharp: Option<(u32, f64, f64)>,
    /// The frame in which the map is next looked for anywhere in the
    /// picture, and how long the look after that will wait if this one
    /// finds nothing (`look_for_the_map_elsewhere`).
    elsewhere_next: u32,
    elsewhere_wait: u32,
    /// An estimate that leapt and was held back: where it put the camera,
    /// and how many frames running an estimate has landed there
    leap_seen: Option<(Vec3, u8)>,
    /// What was made of the frame last processed
    frame_report: FrameReport,
    /// Which way is up in the world, by the orientation sensor
    up: Up,
    /// The flat parts of the scene found in the map so far, and the map's
    /// points as they were when it was last looked over
    surfaces: Surfaces,
    surface_points: Vec<SurfacePoint>,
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
            tracks: Vec::new(),
            map: Map::new(),
            map_tracking: false,
            finding_the_map: false,
            stood_on_the_map: false,
            frames_off_the_map: 0,
            island: 0,
            next_island: 1,
            was_adrift: false,
            rejoined: false,
            relocalized: false,
            relocalize_next: 0,
            relocalize_wait: RELOCALIZE_INTERVAL,
            relocalize_turn: 0,
            anchors: Vec::new(),
            walk_broken: true,

            // Keyframe-based pose
            keyframe_point_count: 0,
            keyframe_frame: 0,
            keyframe_pose: Pose3D::identity(),
            keyframe_time_ms: None,

            lk_tracker: LucasKanadeTracker::new(
                config.base.window_size,
                config.base.pyramid_levels,
            ),
            fast_detector: FastDetector::new(config.base.fast_threshold),
            current_pose: Pose3D::identity(),
            gyro: Gyro::new(),
            metres: Metres::new(),
            pose_jumped: false,
            frame_time_ms: None,
            previous_frame_time_ms: None,
            gyro_since_keyframe: None,
            gyro_turn: None,
            gyro_rate: Vec3::zero(),
            gyro_rate_at_keyframe: Vec3::zero(),
            gyro_in_use: false,
            recent_step: 0.0,
            scene_depth_lately: scale as f64,
            blur_px: 0.0,
            looked_sharp: None,
            elsewhere_next: 0,
            elsewhere_wait: ELSEWHERE_INTERVAL,
            leap_seen: None,
            frame_report: FrameReport::default(),
            up: Up::default(),
            surfaces: Surfaces::default(),
            surface_points: Vec::new(),
            smoother: PoseSmoother::default(),
            shown_pose: Pose3D::identity(),
            camera,
            config,
            frame_count: 0,
            scale,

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
        self.estimate_frame(rgba, width, height)?;
        // The accelerometer's account of the motion is held against the
        // picture's, and once the two agree well enough the world is put in
        // metres.
        self.measure_metres();
        let estimate = self.current_pose;
        // Smoothing is applied to what is handed out only. Feeding smoothed
        // poses back into the estimate would make its errors persist. Where
        // the gyroscope says how the camera turned into this frame, the
        // smoother follows it and has no need to trail behind.
        self.shown_pose = self
            .smoother
            .update_with(&estimate, self.scale, self.gyro_turn.as_ref());
        Some(self.shown_pose)
    }

    /// Hand the frame just placed to the measure of metres, and put the
    /// world in metres when it says. Only a pose that runs on from the one
    /// before, and rests on a map (whose scale the world's units are), is
    /// compared with the accelerometer.
    fn measure_metres(&mut self) {
        let steady = matches!(self.frame_report.mode, "turned" | "travelled") && !self.pose_jumped;
        let delay_ms = self
            .gyro
            .chosen()
            .map_or(USUAL_DELAY_MS, |(_, delay_ms)| delay_ms);
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let centre = pose_position(&self.current_pose);
        // (`previous_frame_time_ms` is this frame's time by now.)
        let measured = self.metres.note_frame(
            self.previous_frame_time_ms,
            delay_ms,
            &rotation,
            &centre,
            self.map.len() > 0,
            steady,
            self.island,
        );
        if let Some(stretch) = self.metres.last_stretch() {
            self.frame_report.metres_stretch = stretch.per_unit as f32;
            self.frame_report.metres_agreement = stretch.agreement as f32;
            self.frame_report.metres_lag = stretch.lag_ms as f32;
        }
        match measured {
            Some(Measured::World(factor)) => {
                self.rescale_world(self.scale * factor as f32);
                self.frame_report.metres_applied = factor as f32;
            }
            Some(Measured::Part(factor)) => {
                self.rescale_own_part(factor);
                self.frame_report.metres_applied = factor as f32;
                self.frame_report.metres_again = true;
            }
            None => {}
        }
    }

    /// Make the part of the map the tracker stands on `factor` times larger
    /// about the world's origin: the accelerometer says it has come away
    /// from metres. Everything that goes with it is made larger with it, as
    /// `rescale_world` does for the whole world (its points and surfaces,
    /// what was anchored on it, the camera's poses, where the followed
    /// points were first seen, how far the scene has been lately), so that
    /// nothing moves in the picture, and a page multiplies what it keeps in
    /// the world's units by the same factor (`FrameReport::metres_applied`).
    /// The rest of the map, which may well be right, is left as it is: a
    /// part begun after the picture was lost has a scale of its own,
    /// guessed. The scene distance (`scale`) stays: it is the world's, in
    /// metres, which this part is brought back to.
    fn rescale_own_part(&mut self, factor: f64) {
        if !factor.is_finite() || factor <= 0.0 || (factor - 1.0).abs() < 1e-9 {
            return;
        }
        let same = Mat3::identity();
        let origin = Vec3::zero();
        self.map
            .carry_over(self.island, self.island, &same, factor, &origin);
        self.carry_anchors(Some(self.island), self.island, &same, factor, &origin);
        // What was found on this part goes with it (surfaces are found
        // again from the points every few frames).
        self.surfaces.rescale_part(
            factor,
            self.frame_count,
            &self.surface_points,
            self.island,
            self.scale as f64,
        );
        for point in self
            .surface_points
            .iter_mut()
            .filter(|point| point.part == self.island)
        {
            point.position = point.position.scale(factor);
        }
        self.scene_depth_lately *= factor;
        self.recent_step *= factor;
        for pose in [
            &mut self.current_pose,
            &mut self.keyframe_pose,
            &mut self.shown_pose,
        ] {
            for value in &mut pose.translation {
                *value = (*value as f64 * factor) as f32;
            }
        }
        for track in &mut self.tracks {
            if let Some(first) = &mut track.first_seen {
                first.centre = first.centre.scale(factor);
            }
        }
        // The smoother would take the change for a leap and glide after it.
        self.smoother.reset();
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
    /// trusted on arrival: the tracker first weighs every way of reading
    /// them against the picture (see `gyro_status`).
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

    /// Give the tracker an accelerometer reading exactly as a browser
    /// reports it in a `devicemotion` event: the event's time in
    /// milliseconds, `acceleration` (`linear`: x, y, z) and
    /// `accelerationIncludingGravity` (`with_gravity`), in metres per second
    /// squared, with anything the browser gives as null passed as not a
    /// number, and the screen's angle in degrees.
    ///
    /// Browsers disagree about the readings' sign, so they are not trusted
    /// on arrival either: the tracker holds stretches of them against its
    /// own account of the motion, and once enough agree it puts the world
    /// in metres (see `units`). Frames must come with their times.
    pub fn push_acceleration(
        &mut self,
        time_ms: f64,
        linear: [f64; 3],
        with_gravity: [f64; 3],
        screen_angle_deg: f64,
    ) {
        self.metres
            .push(time_ms, linear, with_gravity, screen_angle_deg);
    }

    /// What the world's units are: the tracker's own (the typical scene
    /// point `get_scale()` units away) or metres, once measured with the
    /// accelerometer.
    pub fn units(&self) -> Units {
        self.metres.units()
    }

    /// What the measure of metres is waiting for, while the world is not in
    /// metres (see `Waiting`).
    pub fn metres_waiting_for(&self) -> Waiting {
        self.metres.waiting_for()
    }

    /// How far the measure of metres has come: 0 to 1.
    pub fn metres_progress(&self) -> f64 {
        self.metres.progress()
    }

    /// Metres per unit of the world by the accelerometer so far: before the
    /// world is put in metres, what it would be multiplied by; after, close
    /// to 1 for as long as the map keeps its scale. `None` before any
    /// stretch of motion has agreed.
    pub fn metres_per_unit(&self) -> Option<f64> {
        self.metres.per_unit()
    }

    /// Whether this browser reports the accelerometer with the opposite
    /// sign to the standard (as WebKit does), once that is known.
    pub fn acceleration_reversed(&self) -> Option<bool> {
        self.metres.reversed()
    }

    /// How many times, since the world was put in metres, the part of the
    /// map the tracker stood on was measured again and made larger or
    /// smaller (`FrameReport::metres_again`).
    pub fn metres_measured_again(&self) -> u32 {
        self.metres.measured_again()
    }

    /// Give the tracker a reading of the orientation sensor exactly as a
    /// browser reports it (`deviceorientation`): the event's time in
    /// milliseconds, `alpha`, `beta` and `gamma` in degrees, and the
    /// screen's angle in degrees (`screen.orientation.angle`). This is how
    /// the tracker learns which way is up (see [`Self::up`]); the tilt
    /// front to back and side to side say it, and the heading (`alpha`) is
    /// not used. Readings that are not numbers are passed over.
    pub fn push_orientation(
        &mut self,
        _time_ms: f64,
        _alpha: f64,
        beta: f64,
        gamma: f64,
        screen_angle_deg: f64,
    ) {
        self.up.push(beta, gamma, screen_angle_deg);
    }

    /// Say which way is up in the tracker's world (the first camera's
    /// frame: X right, Y down, Z forward), for a page that knows and has no
    /// orientation sensor to pass on. It holds until tracking is reset.
    /// Returns false, changing nothing, for a direction that is not one.
    pub fn set_up(&mut self, x: f64, y: f64, z: f64) -> bool {
        self.up.tell(Vec3::new(x, y, z))
    }

    /// The direction opposite to gravity in the tracker's world, as a unit
    /// vector. Until the orientation sensor has been heard from (or the
    /// caller has said), this is the top of the first picture.
    pub fn up(&self) -> Vec3 {
        self.up.get().0
    }

    /// Which way is up in the camera's own axes, for laying descriptions of
    /// points upright: by the tracker's orientation and the world's up, or,
    /// while the gyroscope is not keeping the orientation and the
    /// orientation sensor has spoken lately, by the sensor's word, which
    /// does not rest on the orientation (that may be the one the picture
    /// was lost with).
    pub(super) fn up_in_the_camera(&self) -> Vec3 {
        let (up, source) = self.up.get();
        if self.gyro_since_keyframe.is_none() && source == UpSource::Sensor {
            if let Some(seen) = self.up.latest() {
                return seen;
            }
        }
        quaternion_to_mat3(&self.current_pose.rotation)
            .transpose()
            .mul_vec(&up)
    }

    /// On whose word [`Self::up`] rests.
    pub fn up_source(&self) -> UpSource {
        self.up.get().1
    }

    /// The flat parts of the scene found in the map so far: floors and
    /// table tops (level), walls and the fronts of things (upright). The
    /// map is looked over a few times a second; a surface keeps its number
    /// from one look to the next.
    pub fn surfaces(&self) -> &[Surface] {
        self.surfaces.all()
    }

    /// What a line of sight lands on: a surface, a level patch of mapped
    /// points that is not a surface yet, or a floor continued past what has
    /// been mapped of it. `origin` and `direction` are in world coordinates.
    /// `None` if it lands on nothing that is mapped, or the direction is
    /// not one.
    pub fn landing_of(&self, origin: &Vec3, direction: &Vec3) -> Option<Landing> {
        let length = direction.norm();
        if !length.is_finite() || length < 1e-9 || !origin.norm().is_finite() {
            return None;
        }
        self.surfaces.landing(
            &self.surface_points,
            origin,
            &direction.scale(1.0 / length),
            &self.up(),
            self.scale as f64,
        )
    }

    /// What the line of sight through a point of the picture lands on, for
    /// the pose last handed out: `x` and `y` in pixels of the frames given
    /// to `process_frame`.
    pub fn landing_at(&self, x: f64, y: f64) -> Option<Landing> {
        if !x.is_finite() || !y.is_finite() {
            return None;
        }
        let through = self.camera.normalize_point(x, y);
        let direction = quaternion_to_mat3(&self.shown_pose.rotation)
            .mul_vec(&Vec3::new(through.x, through.y, 1.0));
        self.landing_of(&pose_position(&self.shown_pose), &direction)
    }

    /// Ask for a place of the world to be kept where it is (see `Anchor`):
    /// `position` in world coordinates, as a hit test gives it. Returns the
    /// anchor's number, or `None` for a position that is not one. Anchors
    /// last until they are removed or tracking is reset.
    pub fn place_anchor(&mut self, position: Vec3) -> Option<u32> {
        if !position.norm().is_finite() {
            return None;
        }
        self.anchors.push(Some(Anchor {
            position,
            turned: Mat3::identity(),
            scaled: 1.0,
            island: self.island,
            placed: self.frame_count,
        }));
        Some((self.anchors.len() - 1) as u32)
    }

    /// Where an anchor is now, how the world has been turned under it since
    /// it was placed (turn what stands on it by the same), and how many
    /// times larger the world has been made under it (make what stands on
    /// it as many times larger, and it keeps its size on the scene). `None`
    /// for a number that is not in use.
    pub fn anchor(&self, id: u32) -> Option<(Vec3, Mat3, f64)> {
        self.anchors
            .get(id as usize)
            .and_then(|anchor| anchor.as_ref())
            .map(|anchor| (anchor.position, anchor.turned, anchor.scaled))
    }

    /// Whether an anchor lies on the part of the map the tracker stands on
    /// at the moment. If it does not, the tracker has been somewhere it
    /// could not tie to that part (after a swing that smeared the picture,
    /// say), and where the anchor lies against the present view is its best
    /// guess until that part is seen again.
    pub fn anchor_is_located(&self, id: u32) -> bool {
        self.anchors
            .get(id as usize)
            .and_then(|anchor| anchor.as_ref())
            .is_some_and(|anchor| anchor.island == self.island)
    }

    /// Let an anchor go. Returns whether there was one of that number.
    pub fn remove_anchor(&mut self, id: u32) -> bool {
        self.anchors
            .get_mut(id as usize)
            .is_some_and(|anchor| anchor.take().is_some())
    }

    /// How many anchors are being kept.
    pub fn anchor_count(&self) -> usize {
        self.anchors.iter().flatten().count()
    }

    /// Move the anchors of one part of the map (`None`: all of them) by a
    /// turn and a shift, as the points of that part are being moved, and
    /// count them to the part `into`.
    pub(super) fn carry_anchors(
        &mut self,
        from: Option<u32>,
        into: u32,
        turn: &Mat3,
        size: f64,
        shift: &Vec3,
    ) {
        for anchor in self
            .anchors
            .iter_mut()
            .flatten()
            .filter(|anchor| from.is_none_or(|from| anchor.island == from))
        {
            anchor.position = turn.mul_vec(&anchor.position).scale(size).add(shift);
            anchor.turned = turn.mul(&anchor.turned);
            anchor.scaled *= size;
            anchor.island = into;
        }
    }

    /// Move the anchors of the part `from` as `Map::carry_over_along` moves
    /// its points, each by the move for the frame it was placed in, and
    /// count them to the part `into`.
    #[inline(never)]
    pub(super) fn carry_anchors_along(&mut self, from: u32, into: u32, spread: &Spread) {
        for anchor in self
            .anchors
            .iter_mut()
            .flatten()
            .filter(|anchor| anchor.island == from)
        {
            let by = spread.at(anchor.placed);
            anchor.position = by.apply(&anchor.position);
            anchor.turned = by.turn.mul(&anchor.turned);
            anchor.scaled *= by.size;
            anchor.island = into;
        }
    }

    /// The anchors of the part `from` that were placed after the frame
    /// `since` go with what was mapped since then, to the part `into`.
    pub(super) fn part_anchors_off(&mut self, from: u32, since: u32, into: u32) {
        for anchor in self
            .anchors
            .iter_mut()
            .flatten()
            .filter(|anchor| anchor.island == from && anchor.placed > since)
        {
            anchor.island = into;
        }
    }

    /// The map's parts are forgotten (the map has been emptied): what is
    /// anchored belongs to the one part there is.
    fn anchors_on_one_part(&mut self) {
        for anchor in self.anchors.iter_mut().flatten() {
            anchor.island = 0;
        }
    }

    /// Look the map over for surfaces.
    fn look_for_surfaces(&mut self) {
        let mapped: Vec<SurfacePoint> = self
            .map
            .iter()
            .map(|(_, point)| SurfacePoint {
                position: point.position,
                settled: point.opened >= mapping::SETTLED_PARALLAX,
                part: point.island,
            })
            .collect();
        // A place that was mapped more than once counts once.
        self.surface_points = each_place_once(&mapped, self.scale as f64);
        self.surfaces.look(
            &self.surface_points,
            &self.up.get().0,
            &pose_position(&self.current_pose),
            self.scale as f64,
            self.frame_count,
        );
    }

    /// The map is gone, and what was found in it with it.
    fn forget_surfaces(&mut self) {
        self.surfaces.clear();
        self.surface_points.clear();
    }

    /// Begin a new part of the map: what is placed from now on belongs to
    /// it. A part is what was mapped in one unbroken stretch, and so hangs
    /// together; how it lies to the other parts is known only once two of
    /// them are seen together (`meet_another_part`). Nothing begins while
    /// the part the tracker stands on is still empty.
    fn begin_a_part(&mut self) {
        // Whatever was mapped up to here may now be anywhere in the
        // picture: it is looked for there again soon, and recognised in it
        // wherever the camera now is.
        self.elsewhere_wait = ELSEWHERE_INTERVAL;
        self.elsewhere_next = self
            .elsewhere_next
            .min(self.frame_count + ELSEWHERE_INTERVAL);
        self.relocalize_wait = RELOCALIZE_INTERVAL;
        self.relocalize_next = self
            .relocalize_next
            .min(self.frame_count + RELOCALIZE_INTERVAL);
        if self
            .map
            .iter()
            .any(|(_, point)| point.island == self.island)
        {
            self.island = self.next_island;
            self.next_island += 1;
        }
    }

    /// Whether the pose may have come away from the map: the picture was
    /// lost and tracking began again, or the pose has rested on the
    /// keyframe alone for a while after having rested on the map (the
    /// camera looked elsewhere, or a swing of the arm smeared the picture).
    /// The map is then looked for further afield and on every frame, and a
    /// pose taken from it is allowed to be some way from the one it
    /// replaces: that is the drift being taken back out, not a leap.
    fn adrift(&self) -> bool {
        self.finding_the_map
            || (self.stood_on_the_map && self.frames_off_the_map >= mapping::ADRIFT_AFTER)
    }

    /// What the tracker made of the frame last processed.
    pub fn frame_report(&self) -> FrameReport {
        self.frame_report
    }

    /// Whether the gyroscope is in use: no readings yet, still being weighed
    /// against the picture, believed and used, or contradicting the picture
    /// and left out.
    pub fn gyro_status(&self) -> GyroStatus {
        self.gyro.status()
    }

    /// Share of the picture's matches that the gyroscope has explained of
    /// late (1 is all of them), under the best way found of reading it.
    pub fn gyro_agreement(&self) -> f64 {
        self.gyro.agreement()
    }

    /// How the gyroscope is read once it is in use: the order of its axes,
    /// and how many milliseconds after the motion it shows a frame is stamped.
    pub fn gyro_reading(&self) -> Option<(AxisOrder, f64)> {
        self.gyro.chosen()
    }

    /// What the check of the gyroscope has mostly been waiting for of late,
    /// while it is neither in use nor absent: "times", "readings",
    /// "matches" or "turning" (see `Gyro::waiting_for`), or "".
    pub fn gyro_waiting_for(&self) -> &'static str {
        self.gyro.waiting_for()
    }

    /// Take a way of reading the gyroscope on trust: what `gyro_reading`
    /// gave in an earlier session on the same device. The gyroscope is then
    /// in use from its first reading, and stays on trial: a reading that the
    /// picture contradicts is dropped. Returns false, changing nothing, for
    /// a delay outside what the tracker tries (-20 to 150 ms).
    pub fn believe_gyro_reading(&mut self, order: AxisOrder, delay_ms: f64) -> bool {
        self.gyro.believe(order, delay_ms)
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
        self.pose_jumped = false;
        self.gyro_turn = gyro_turn.map(|turn| {
            let q = rotation_matrix_to_quaternion(&turn);
            [q[0] as f64, q[1] as f64, q[2] as f64, q[3] as f64]
        });
        if let (Some(turn), Some(from), Some(to)) =
            (gyro_turn, self.previous_frame_time_ms, frame_ms)
        {
            self.gyro_rate = rotation_vector(&turn).scale(1.0 / ((to - from) / 1000.0).max(1e-3));
        }
        self.previous_frame_time_ms = frame_ms;

        // Convert to grayscale
        let gray_data = rgba_to_grayscale(rgba);
        let curr_gray = GrayImage::new(gray_data, width, height);

        // First frame - detect features; it becomes the first keyframe
        if self.prev_gray.is_none() {
            self.gyro.mark_start(frame_ms);
            self.gyro_in_use = self.gyro.status() == GyroStatus::Used && frame_ms.is_some();
            self.detect_features(&curr_gray);
            self.start_keyframe();
            // Build and cache pyramid for first frame too
            let first_pyramid = build_pyramid(&curr_gray, self.config.base.pyramid_levels);
            self.prev_pyramid = Some(first_pyramid);
            self.prev_gray = Some(curr_gray);
            self.up.take_in(
                &quaternion_to_mat3(&self.current_pose.rotation),
                self.gyro_rate.norm(),
            );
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

        // Follow the points from the previous frame into this one.
        if !self.tracks.is_empty() {
            let before: Vec<Point2> = self.tracks.iter().map(|track| track.point).collect();
            let track_results =
                self.lk_tracker
                    .track_with_pyramids(prev_pyramid_ref, &curr_pyramid, &before);

            // Keep the ones that were found again. A mapped point whose track
            // is lost stays in the map, to be found again later.
            let mut tracks = Vec::with_capacity(self.tracks.len());
            let mut prev_matched = Vec::with_capacity(self.tracks.len());
            for (track, result) in self.tracks.iter().zip(track_results.iter()) {
                if result.status && result.error < self.config.base.max_error {
                    prev_matched.push(track.point);
                    tracks.push(Track {
                        point: result.point,
                        ..*track
                    });
                } else {
                    Self::let_go(&mut self.map, track, self.frame_count);
                }
            }

            // Estimate pose if we have enough points
            if tracks.len() >= self.config.base.min_tracked_points {
                let curr_points: Vec<Point2> = tracks.iter().map(|track| track.point).collect();
                let keyframe_matched: Vec<Option<Point2>> =
                    tracks.iter().map(|track| track.keyframe_point).collect();
                let mapped: Vec<Option<Vec3>> = tracks
                    .iter()
                    .map(|track| {
                        track
                            .map_point
                            .and_then(|id| self.map.get(id))
                            .map(|point| point.position)
                    })
                    .collect();

                // The gyroscope's turn from the keyframe's view to this
                // one (first-view to second-view coordinates).
                let gyro_prior = self.gyro_since_keyframe.map(|turn| turn.transpose());
                let last_pose = self.current_pose;
                // A picture that moves while it is being taken is smeared
                // along its motion, and points in it are placed that much
                // less exactly.
                self.blur_px =
                    BLUR_SHARE * keyframe::median_displacement(&prev_matched, &curr_points) as f64;
                let update = self.estimate_pose_with_keyframe(
                    &prev_matched,
                    &curr_points,
                    &keyframe_matched,
                    &mapped,
                    gyro_prior,
                );
                // Two views of a flat or distant scene can be read in more
                // than one way, and a wrong reading puts the camera far from
                // where it was a frame ago. That is held back.
                self.hold_back_a_leap(&last_pose, &prev_matched, &curr_points);

                // Every way of reading the gyroscope has to explain this
                // frame's matches: how it is read, and whether it is
                // believed, rests on this.
                match frame_ms {
                    Some(time_ms) => {
                        let weighing = self.weigh_the_gyroscope(
                            time_ms,
                            &keyframe_matched,
                            &curr_points,
                            &update.agrees,
                        );
                        if weighing == Weighing::Done {
                            self.frame_report.gyro_evidence = "matches";
                        }
                    }
                    // A frame without its time says nothing about the
                    // gyroscope, and the check notes that it is waiting.
                    None => {
                        self.gyro.note(Weighing::NoTime);
                    }
                }

                // Drop the tracks that keep disagreeing with the camera's
                // motion. Left in, they are followed forever and weigh on
                // every later estimate.
                for (track, agrees) in tracks.iter_mut().zip(update.agrees.iter()) {
                    match agrees {
                        Some(true) => track.misses = 0,
                        Some(false) => track.misses = track.misses.saturating_add(1),
                        None => {}
                    }
                }
                let (frame, map) = (self.frame_count, &mut self.map);
                tracks.retain(|track| {
                    let keep = track.misses < MAX_TRACK_MISSES;
                    if !keep {
                        Self::let_go(map, track, frame);
                    }
                    keep
                });

                // A followed point with a place in the map has to go on
                // looking like it: one that slipped in a smeared picture is
                // put back, or parted from its map point.
                self.hold_to_their_looks(&curr_gray, &mut tracks);

                // Points mapped earlier and since lost may be back in view:
                // a track that sits where one of them should be, and looks
                // like it, takes it over. This is what ties the pose to
                // places seen before, and keeps drift from building up.
                // A pose that has come adrift begins a part of the map of
                // its own. What it maps now cannot be trusted to lie where
                // the older map would have it, and must not be weighed
                // against the older points when those come back into view.
                let adrift = self.adrift();
                if adrift && !self.was_adrift {
                    self.begin_a_part();
                    // The map is looked for in the whole picture at once.
                    self.relocalize_next = self.frame_count;
                }
                self.was_adrift = adrift;
                self.rejoined = false;
                self.relocalized = false;
                if adrift || self.frame_count.is_multiple_of(REFIND_INTERVAL) {
                    self.find_lost_map_points(&curr_gray, &mut tracks);
                }
                // And now and then anywhere in the picture: the map may be
                // far from where the pose has it.
                // (The picture's corners are found once, for whichever of
                // the searches below wants them.)
                let mut corners = None;
                if self.frame_count >= self.elsewhere_next {
                    let found =
                        self.look_for_the_map_elsewhere(&curr_gray, &mut corners, &mut tracks);
                    if found != Some(false) {
                        self.elsewhere_wait = ELSEWHERE_INTERVAL;
                    }
                    self.elsewhere_next = self.frame_count + self.elsewhere_wait;
                    if found == Some(false) {
                        // Looked, and nothing came of it: the next look
                        // can wait longer.
                        self.elsewhere_wait = (2 * self.elsewhere_wait).min(ELSEWHERE_LONGEST);
                    }
                }
                // And while the pose may be anywhere, the whole picture is
                // compared with the whole map: the camera may have been
                // carried far while the picture was lost.
                if adrift && self.frame_count >= self.relocalize_next {
                    match self.find_its_place_again(&curr_gray, &mut corners, &mut tracks) {
                        // Looked, and nothing came of it: the next try can
                        // wait longer.
                        Some(false) => {
                            self.relocalize_wait =
                                (2 * self.relocalize_wait).min(RELOCALIZE_LONGEST);
                        }
                        _ => self.relocalize_wait = RELOCALIZE_INTERVAL,
                    }
                    self.relocalize_next = self.frame_count + self.relocalize_wait;
                }

                // Where the mapped points appear says where the camera is,
                // more firmly than the keyframe alone can. Then the map
                // grows by the tracks that can now be placed.
                let before = self.current_pose;
                let was_on_the_map = self.map_tracking;
                self.map_tracking =
                    self.take_pose_from_map(&mut tracks, &last_pose, was_on_the_map);
                if self.map_tracking {
                    self.stood_on_the_map = true;
                    self.frames_off_the_map = 0;
                } else {
                    self.frames_off_the_map = self.frames_off_the_map.saturating_add(1);
                    if self.frame_report.mode == "unmatched" {
                        // The camera moved and nothing said how far (a
                        // swing of the arm that smeared the picture): what
                        // is mapped from here on does not hang together
                        // with what was mapped up to here.
                        self.begin_a_part();
                        self.walk_broken = true;
                    }
                }

                // The gyroscope comes into use, for the first time or again.
                let mut gyro_begins = false;
                // What the position is given when the orientation is put
                // right: not a step the camera took in this frame.
                let mut given = Vec3::zero();
                let in_use = self.gyro.status() == GyroStatus::Used && frame_ms.is_some();
                if in_use && !self.gyro_in_use {
                    // Tracking goes on from a keyframe of its own.
                    gyro_begins = true;
                    if self.frame_count <= FRAMES_THE_GYROSCOPE_VOUCHES_FOR {
                        // Until now the orientation was the camera's own
                        // guess (or rested on a reading of the gyroscope
                        // that has since been dropped), and a camera sliding
                        // past a flat scene takes that for turning: by now
                        // the guess may be degrees out, and the world tilted
                        // with it. The gyroscope's readings go back to the
                        // first frame, so where the guess is clearly out the
                        // orientation is put right from them. (Where it is
                        // not, it is left: the two differ by less than the
                        // gyroscope's own record can be vouched for while
                        // its timing is still settling.) And the map begins
                        // again, since what was mapped until now rests on
                        // the guess.
                        //
                        // The turn that is taken back was travel past the
                        // scene (or, after a wrong reading of the
                        // gyroscope, the travel was a turn), and the
                        // orientation and the position have to tell the
                        // same story of the picture. So the camera goes to
                        // where the typical point of the scene, straight
                        // ahead of it, is seen where it was. Putting the
                        // orientation right alone would make everything
                        // placed so far step across the picture by the
                        // whole of the difference.
                        if let Some(turn) = frame_ms.and_then(|t| self.gyro.turn_since_start(t)) {
                            let guessed = quaternion_to_mat3(&self.current_pose.rotation);
                            let out = rotation_vector(&guessed.transpose().mul(&turn)).norm();
                            if out > ORIENTATION_PUT_RIGHT_FROM {
                                let ahead = Vec3::new(0.0, 0.0, self.assumed_scene_depth());
                                given = guessed.mul_vec(&ahead).sub(&turn.mul_vec(&ahead));
                                let was_at = pose_position(&self.current_pose);
                                let position = was_at.add(&given);
                                // What is anchored stays exactly where it is
                                // seen: as it lay to the camera before, so it
                                // lies to the camera now.
                                let world_turn = turn.mul(&guessed.transpose());
                                let world_shift = position.sub(&world_turn.mul_vec(&was_at));
                                self.carry_anchors(None, 0, &world_turn, 1.0, &world_shift);
                                // What the orientation sensor said so far was
                                // carried into a world that stood askew.
                                self.up.begin_again();
                                self.current_pose.rotation = rotation_matrix_to_quaternion(&turn);
                                self.current_pose.translation =
                                    [position.x as f32, position.y as f32, position.z as f32];
                                self.pose_jumped = true;
                                // The walk so far was told in that world too.
                                self.map.forget_keyframes();
                                self.walk_broken = true;
                            }
                        }
                        if self.map.len() > 0 {
                            // The next map sets a scale of its own.
                            self.metres.rescaled(None);
                            self.map.clear();
                            self.walk_broken = true;
                            self.forget_surfaces();
                            self.scene_depth_lately = self.scale as f64;
                            self.map_tracking = false;
                            self.stood_on_the_map = false;
                            self.frames_off_the_map = 0;
                            self.island = 0;
                            self.next_island = 1;
                            self.was_adrift = false;
                            self.anchors_on_one_part();
                            for track in tracks.iter_mut() {
                                track.map_point = None;
                                track.map_misses = 0;
                                track.first_seen = None;
                                track.placed_at = 0.0;
                            }
                            self.frame_report.map_points = 0;
                        }
                    }
                } else if in_use && self.gyro_since_keyframe.is_none() {
                    // After a hole in its readings: its record of the turn
                    // since the keyframe is taken up from the readings
                    // themselves.
                    if let (Some(keyframe_ms), Some(time_ms)) = (self.keyframe_time_ms, frame_ms) {
                        self.gyro_since_keyframe = self.gyro.turn_between(keyframe_ms, time_ms);
                    }
                }
                self.gyro_in_use = in_use;

                let mut found_again = false;
                let finding = self.finding_the_map;
                if self.map_tracking || self.relocalized {
                    let moved = pose_position(&self.current_pose)
                        .sub(&pose_position(&before))
                        .norm();
                    let turned = rotation_vector(
                        &quaternion_to_mat3(&before.rotation)
                            .transpose()
                            .mul(&quaternion_to_mat3(&self.current_pose.rotation)),
                    )
                    .norm();
                    // Only a pose that comes onto the map from off it can
                    // have been found again. While the pose is taken from
                    // the map frame after frame, a keyframe estimate that
                    // differs from it is just the less informed of the two.
                    found_again = self.finding_the_map
                        || self.rejoined
                        || self.relocalized
                        || (!was_on_the_map
                            && (moved > FOUND_AGAIN_MOVE * self.scale as f64
                                || turned > FOUND_AGAIN_TURN));
                    self.finding_the_map = false;
                }
                if found_again {
                    self.pose_jumped = true;
                    // Where two parts of the map were put together, the
                    // walk was moved with them and still hangs together.
                    // Otherwise the pose leapt onto the map from where it
                    // had drifted to (or had been lost).
                    if !self.rejoined || self.relocalized || finding {
                        self.walk_broken = true;
                    }
                    // The pose has come back onto the map from somewhere
                    // else. Sightings noted from the mistaken pose would put
                    // points in the wrong place, and the keyframe carries
                    // the same mistake: both start afresh from here.
                    for track in tracks.iter_mut().filter(|track| track.map_point.is_none()) {
                        track.first_seen = None;
                    }
                }
                let position_known = self.map_tracking
                    || (self.frame_report.mode == "travelled"
                        && self.frame_report.travel_share >= 1.0);
                self.grow_map(&curr_gray, &mut tracks, position_known);
                self.frame_report.map_size = self.map.len() as u32;

                // (Where the tracker found its place again, the pose moved
                // from one reckoning to another, not by a step.)
                if !self.relocalized {
                    self.recent_step = 0.7 * self.recent_step
                        + 0.3
                            * pose_position(&self.current_pose)
                                .sub(&given)
                                .sub(&pose_position(&last_pose))
                                .norm();
                }

                self.tracks = tracks;
                if update.new_keyframe || found_again || gyro_begins {
                    self.frame_report.new_keyframe = true;
                    self.start_keyframe();
                }
            } else {
                // Lost tracking - re-detect features and start a new keyframe here
                for track in &tracks {
                    Self::let_go(&mut self.map, track, self.frame_count);
                }
                self.map_tracking = false;
                self.finding_the_map = self.map.len() > 0;
                self.begin_a_part();
                self.turn_by_gyro(gyro_turn);
                self.detect_features(&curr_gray);
                self.walk_broken = true;
                self.start_keyframe();
                self.frame_report.mode = "restarted";
                self.frame_report.new_keyframe = true;
                self.frame_report.gyro_used = gyro_turn.is_some();
            }
        } else {
            // No points to track - detect new features and start a new keyframe
            self.map_tracking = false;
            self.finding_the_map = self.map.len() > 0;
            self.begin_a_part();
            self.turn_by_gyro(gyro_turn);
            self.detect_features(&curr_gray);
            self.walk_broken = true;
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
        let low = self.tracks.len() < self.config.base.min_features;
        let critical = self.tracks.len() < self.config.base.min_tracked_points * 3;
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

        // Which way is up, by the orientation sensor's latest reading; and,
        // every few frames, what the map shows of floors and walls.
        self.up.take_in(
            &quaternion_to_mat3(&self.current_pose.rotation),
            self.gyro_rate.norm(),
        );
        if self.frame_count.is_multiple_of(SURFACES_INTERVAL) {
            self.look_for_surfaces();
        }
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
        self.keyframe_time_ms = self.previous_frame_time_ms;
        self.gyro.mark_keyframe(self.keyframe_time_ms);
        self.keyframe_point_count = self.tracks.len();
        self.keyframe_frame = self.frame_count;
        self.keyframe_pose = self.current_pose;
        // And the walk remembers it, for spreading a correction along it.
        self.map.remember_keyframe(Keyframe {
            frame: self.frame_count,
            centre: pose_position(&self.current_pose),
            island: self.island,
            joined: !self.walk_broken,
        });
        self.walk_broken = false;

        // Tracks not yet in the map are placed from where they were first
        // seen. While the pose comes from the map, every pose is in the
        // map's own scale and an old sighting is as good as a new one, and
        // better for being further away. Without the map, each keyframe sets
        // a scale of its own, so only sightings from this keyframe on can be
        // put together.
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let centre = pose_position(&self.current_pose);
        let from_here = !self.map_tracking;
        for track in &mut self.tracks {
            track.keyframe_point = Some(track.point);
            if track.map_point.is_none() && (from_here || track.first_seen.is_none()) {
                track.first_seen = Some(Sighting {
                    rotation,
                    centre,
                    at: self
                        .camera
                        .normalize_point(track.point.x as f64, track.point.y as f64),
                });
            }
        }
        self.map.forget_oldest(MAX_MAP_POINTS);
    }

    /// Detect new features in the image.
    fn detect_features(&mut self, gray: &GrayImage) {
        let keypoints = self
            .fast_detector
            .detect(&gray.data, gray.width, gray.height);
        let filtered = non_maximum_suppression(&keypoints, 8);

        self.tracks = filtered
            .iter()
            .take(self.config.base.max_features)
            .map(|kp| Track::new(Point2::new(kp.x as f32, kp.y as f32)))
            .collect();
    }

    /// Refresh features - add new ones in areas without coverage.
    fn refresh_features(&mut self, gray: &GrayImage) {
        if self.tracks.len() < self.config.base.min_features {
            let keypoints = self
                .fast_detector
                .detect(&gray.data, gray.width, gray.height);
            let filtered = non_maximum_suppression(&keypoints, 8);

            // Strongest first, and all of them if need be: the strongest
            // corners tend to sit together on whatever is most sharply
            // patterned, where points are being followed already, and the
            // room for new ones is among the weaker corners elsewhere.
            for kp in filtered.iter() {
                if self.tracks.len() >= self.config.base.max_features {
                    break;
                }
                let new_point = Point2::new(kp.x as f32, kp.y as f32);

                let is_far = self.tracks.iter().all(|track| {
                    let dx = track.point.x - new_point.x;
                    let dy = track.point.y - new_point.y;
                    dx * dx + dy * dy > 400.0
                });

                if is_far && self.tracks.len() < self.config.base.max_features {
                    // Not part of the current keyframe, and not yet seen
                    // from anywhere else.
                    self.tracks.push(Track::new(new_point));
                }
            }
        }
    }

    /// Reset the tracker state.
    pub fn reset(&mut self) {
        self.prev_gray = None;
        self.prev_pyramid = None;
        self.tracks.clear();
        self.map.clear();
        self.forget_surfaces();
        self.up.reset();
        self.map_tracking = false;
        self.finding_the_map = false;
        self.stood_on_the_map = false;
        self.frames_off_the_map = 0;
        self.island = 0;
        self.next_island = 1;
        self.was_adrift = false;
        self.rejoined = false;
        self.relocalized = false;
        self.relocalize_next = 0;
        self.relocalize_wait = RELOCALIZE_INTERVAL;
        self.relocalize_turn = 0;
        self.walk_broken = true;
        // The world begins again: nothing placed in the old one is in it.
        // (The numbers are not given out again, so that a page still
        // holding one of them is not handed somebody else's anchor.)
        for anchor in self.anchors.iter_mut() {
            *anchor = None;
        }
        self.keyframe_point_count = 0;
        self.keyframe_frame = 0;
        self.keyframe_pose = Pose3D::identity();
        self.current_pose = Pose3D::identity();
        self.frame_report = FrameReport::default();
        // The new world is in units of its own until measured again.
        self.metres.reset();
        self.pose_jumped = false;
        self.smoother.reset();
        self.shown_pose = Pose3D::identity();
        // The verdict on how to read the gyroscope is about the device, not
        // about this run: it is kept. The keyframe it was counting from is not.
        self.keyframe_time_ms = None;
        self.gyro.mark_keyframe(None);
        self.gyro.mark_start(None);
        self.frame_time_ms = None;
        self.previous_frame_time_ms = None;
        self.gyro_since_keyframe = None;
        self.gyro_turn = None;
        self.gyro_rate = Vec3::zero();
        self.gyro_rate_at_keyframe = Vec3::zero();
        self.gyro_in_use = false;
        self.recent_step = 0.0;
        self.scene_depth_lately = self.scale as f64;
        self.blur_px = 0.0;
        self.looked_sharp = None;
        self.elsewhere_next = 0;
        self.elsewhere_wait = ELSEWHERE_INTERVAL;
        self.leap_seen = None;
        self.frame_count = 0;
        self.last_max_parallax = 0.0;
    }

    /// Get the current pose.
    pub fn get_pose(&self) -> Pose3D {
        self.shown_pose
    }

    /// Get the number of currently tracked points.
    pub fn tracked_point_count(&self) -> usize {
        self.tracks.len()
    }

    /// How strongly reported poses are smoothed: 0 (off) to 1 (heaviest).
    pub fn get_smoothing(&self) -> f32 {
        self.smoother.strength()
    }

    /// Set how strongly reported poses are smoothed: 0 turns smoothing off,
    /// 1 is the heaviest. Smoothing is heavy while the camera is nearly
    /// still and light while it moves, so that virtual objects stop shaking
    /// without trailing behind the picture. Off (0) by default: on recordings
    /// from a phone every strength made virtual objects slide more against
    /// the picture.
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
    ///
    /// The assumption is made once, when the map is begun. Changing it later
    /// restates everything worked out so far in the new units: the map, the
    /// camera's position and the keyframe all scale about the world's
    /// origin, so reported positions change in proportion.
    ///
    /// With the accelerometer's readings given (`push_acceleration`), the
    /// tracker measures the scale itself and puts the world in metres; a
    /// scale set before that is a guess the measure replaces, and one set
    /// after it takes the world out of metres for good (until `reset`).
    pub fn set_scale(&mut self, scale: f32) {
        if !scale.is_finite() || scale <= 0.0 {
            return;
        }
        // The page's word on the scale: it replaces a guess, and once the
        // world is in metres it takes the world out of them.
        self.metres.told((scale / self.scale) as f64);
        self.rescale_world(scale);
    }

    /// Rescale the world about its origin so that the typical scene point
    /// is `scale` units away: the map, the surfaces, the anchors, the poses
    /// and the sightings together. The picture of it stays the same.
    fn rescale_world(&mut self, scale: f32) {
        if !scale.is_finite() || scale <= 0.0 {
            return;
        }
        let factor = (scale / self.scale) as f64;
        self.scale = scale;
        if (factor - 1.0).abs() < 1e-9 {
            return;
        }
        self.map.rescale(factor);
        self.surfaces.rescale(factor, self.frame_count);
        for point in &mut self.surface_points {
            point.position = point.position.scale(factor);
        }
        self.scene_depth_lately *= factor;
        self.recent_step *= factor;
        for anchor in self.anchors.iter_mut().flatten() {
            anchor.position = anchor.position.scale(factor);
            anchor.scaled *= factor;
        }
        for pose in [
            &mut self.current_pose,
            &mut self.keyframe_pose,
            &mut self.shown_pose,
        ] {
            for value in &mut pose.translation {
                *value = (*value as f64 * factor) as f32;
            }
        }
        for track in &mut self.tracks {
            if let Some(first) = &mut track.first_seen {
                first.centre = first.centre.scale(factor);
            }
        }
        // The smoother would take the change for a leap and glide after it.
        self.smoother.reset();
    }

    // ==================== Map Points Methods ====================

    /// Number of points in the map.
    pub fn map_point_count(&self) -> usize {
        self.map.len()
    }

    /// The map as a flat array `[x1, y1, z1, x2, y2, z2, ...]`: every point
    /// once, in world coordinates (the first camera's frame: X right, Y
    /// down, Z forward), in the same units as the pose.
    pub fn get_map_points(&self) -> Vec<f64> {
        let mut result = Vec::with_capacity(self.map.len() * 3);
        for (_, point) in self.map.iter() {
            result.push(point.position.x);
            result.push(point.position.y);
            result.push(point.position.z);
        }
        result
    }

    /// The mapped points whose place is known well, as `get_map_points`
    /// gives them: those whose two sight lines stood at least
    /// `SETTLED_PARALLAX` apart when they were placed.
    pub fn get_settled_map_points(&self) -> Vec<f64> {
        let mut result = Vec::new();
        for (_, point) in self.map.iter() {
            if point.opened >= mapping::SETTLED_PARALLAX {
                result.push(point.position.x);
                result.push(point.position.y);
                result.push(point.position.z);
            }
        }
        result
    }

    /// Forget the map. Tracking carries on from the keyframe and begins a
    /// new map as the camera moves.
    pub fn clear_map_points(&mut self) {
        // The next map sets a scale of its own.
        self.metres.rescaled(None);
        self.map.clear();
        self.walk_broken = true;
        self.forget_surfaces();
        self.scene_depth_lately = self.scale as f64;
        self.map_tracking = false;
        self.stood_on_the_map = false;
        self.frames_off_the_map = 0;
        self.island = 0;
        self.next_island = 1;
        self.was_adrift = false;
        self.anchors_on_one_part();
        for track in &mut self.tracks {
            track.map_point = None;
            track.map_misses = 0;
            track.first_seen = None;
        }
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
    fn an_estimate_that_leaps_is_held_back_unless_it_keeps_landing_there() {
        let mut tracker = Tracker6DoF::new(640, 480);
        let last = Pose3D::identity();
        let estimate = |tracker: &mut Tracker6DoF, x: f32| {
            tracker.current_pose = Pose3D::identity();
            tracker.current_pose.translation = [x, 0.0, 0.0];
            tracker.frame_report.mode = "travelled";
            tracker.hold_back_a_leap(&last, &[], &[])
        };

        // A step a hand can make passes.
        assert!(!estimate(&mut tracker, 0.03));
        assert_eq!(tracker.current_pose.translation, [0.03, 0.0, 0.0]);

        // A third of the scene's distance in one frame does not: the
        // position stays where it was, and the report says so.
        assert!(estimate(&mut tracker, 0.5));
        assert_eq!(tracker.current_pose.translation, [0.0, 0.0, 0.0]);
        assert_eq!(tracker.frame_report().mode, "held");
        assert_eq!(tracker.frame_report().travel_share, 0.0);
        // Nor the second time. The third time it lands in the same place it
        // is where the camera is.
        assert!(estimate(&mut tracker, 0.5));
        assert!(!estimate(&mut tracker, 0.5));
        assert_eq!(tracker.current_pose.translation, [0.5, 0.0, 0.0]);

        // Leaps that land somewhere else every time are never taken: that
        // is two views being read now one way, now the other.
        for x in [0.5, -0.4, 0.6, -0.5, 0.45, -0.6] {
            assert!(estimate(&mut tracker, x), "{x} was taken");
        }

        // A frame that was not explained by the keyframe is not judged.
        tracker.current_pose.translation = [0.5, 0.0, 0.0];
        tracker.frame_report.mode = "unmatched";
        assert!(!tracker.hold_back_a_leap(&last, &[], &[]));
    }

    #[test]
    fn anchors_are_kept_moved_with_their_part_of_the_map_and_let_go() {
        let same = |a: &Mat3, b: &Mat3| {
            (0..3).all(|row| (0..3).all(|col| (a.get(row, col) - b.get(row, col)).abs() < 1e-12))
        };
        let mut tracker = Tracker6DoF::new(640, 480);
        assert_eq!(tracker.anchor_count(), 0);
        assert!(tracker.anchor(0).is_none());
        assert!(tracker
            .place_anchor(Vec3::new(f64::NAN, 0.0, 1.0))
            .is_none());

        let first = tracker.place_anchor(Vec3::new(0.2, 0.1, 1.5)).unwrap();
        // The tracker comes to stand on another part of its map, and
        // something is placed there.
        tracker.island = 4;
        let second = tracker.place_anchor(Vec3::new(1.0, 0.0, 2.0)).unwrap();
        assert_ne!(first, second);
        assert_eq!(tracker.anchor_count(), 2);
        assert!(!tracker.anchor_is_located(first));
        assert!(tracker.anchor_is_located(second));

        // That part is carried over into the first: a quarter turn about
        // the vertical (X goes to -Z) and a step of half a unit.
        let turn = Mat3::new(0.0, 0.0, 1.0, 0.0, 1.0, 0.0, -1.0, 0.0, 0.0);
        tracker.carry_anchors(Some(4), 0, &turn, 1.0, &Vec3::new(0.5, 0.0, 0.0));
        tracker.island = 0;
        let (stayed, unturned, unscaled) = tracker.anchor(first).unwrap();
        assert!(stayed.sub(&Vec3::new(0.2, 0.1, 1.5)).norm() < 1e-12);
        assert!(same(&unturned, &Mat3::identity()));
        assert_eq!(unscaled, 1.0);
        let (moved, turned, _) = tracker.anchor(second).unwrap();
        // (1, 0, 2) turned is (2, 0, -1); with the step, (2.5, 0, -1).
        assert!(moved.sub(&Vec3::new(2.5, 0.0, -1.0)).norm() < 1e-12);
        assert!(same(&turned, &turn));
        assert!(tracker.anchor_is_located(first) && tracker.anchor_is_located(second));

        // A part of the map carried over at another size takes its anchors
        // along at that size.
        tracker.island = 5;
        let third = tracker.place_anchor(Vec3::new(0.0, 0.0, 1.0)).unwrap();
        tracker.carry_anchors(Some(5), 0, &Mat3::identity(), 0.8, &Vec3::zero());
        tracker.island = 0;
        let (shrunk, _, smaller) = tracker.anchor(third).unwrap();
        assert!(shrunk.sub(&Vec3::new(0.0, 0.0, 0.8)).norm() < 1e-12);
        assert!((smaller - 0.8).abs() < 1e-12);
        assert!(tracker.remove_anchor(third));

        // The world in other units takes them along.
        tracker.set_scale(3.0);
        let (rescaled, _, scaled) = tracker.anchor(first).unwrap();
        assert!(rescaled.sub(&Vec3::new(0.4, 0.2, 3.0)).norm() < 1e-6);
        assert!((scaled - 2.0).abs() < 1e-6);

        // Let go, once; and a new world holds none of them.
        assert!(tracker.remove_anchor(first));
        assert!(!tracker.remove_anchor(first));
        assert!(tracker.anchor(first).is_none());
        assert_eq!(tracker.anchor_count(), 1);
        tracker.reset();
        assert_eq!(tracker.anchor_count(), 0);
        assert!(tracker.anchor(second).is_none());
        // And its numbers are new ones.
        let fourth = tracker.place_anchor(Vec3::new(0.0, 0.0, 1.0)).unwrap();
        assert!(fourth != first && fourth != second && fourth != third);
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
