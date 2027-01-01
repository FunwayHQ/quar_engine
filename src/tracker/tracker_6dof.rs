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
    KeyPoint,
};
use crate::order;

use super::essential_pure::{
    choose_valid_pose_with_support, compute_parallax, decompose_essential, inverse_depths,
    pose_support, refine_with_rotation_prior, rotation_from_vector, travel_given_rotation,
    PoseSupport,
};
use super::five_point::compute_essential_5pt_ransac;
use super::gyro::{rotation_vector, AxisOrder, Gyro, GyroStatus, Weighing};
use super::linalg::{rotation_matrix_to_quaternion, Mat3, Vec2, Vec3};
use super::map::{meeting_point, turned_about, Glance, Looks, Map, MapPoint, Patch};
use super::map_pose::{pose_from_map, MapFit, RotationPrior};
use super::metres::{Metres, Units, Waiting, USUAL_DELAY_MS};
use super::pose_filter::PoseSmoother;
use super::pose_graph::{Keyframe, Spread};
use super::pyramid::build_pyramid;
use super::reading_clock::{Readings, Sensor, Told};
use super::rotation_fit::{fit_rotation_ransac, RotationFit};
use super::surfaces::{each_place_once, Landing, Surface, SurfacePoint, Surfaces};
use super::track::{Sighting, Track};
use super::types::{Point2, Pose3D, TrackerConfig};
use super::up::{Up, UpSource};
use super::{GrayImage, LucasKanadeTracker};

mod bearings;
mod circle;
mod company;
mod easing;
mod keyframe;
mod lens;
mod mapping;
mod relocalize;
mod slip;
mod so_far;
mod standing_there;
mod together;
mod turned;
mod yardstick;

use bearings::Bearings;
use circle::{CIRCLE_INTERVAL, CIRCLE_LONGEST};
use company::Company;
use easing::{Followed, Glide, Seen, EASE_S};
use mapping::{
    ELSEWHERE_INTERVAL, ELSEWHERE_LONGEST, FOUND_AGAIN_MOVE, FOUND_AGAIN_TURN, MAX_MAP_POINTS,
    REFIND_INTERVAL,
};
use relocalize::{HOME_INTERVAL, HOME_LONGEST, RELOCALIZE_INTERVAL, RELOCALIZE_LONGEST};
use together::Together;
use turned::Turned;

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
        }
    }
}

/// While short of features, new ones are detected at most this often (frames).
const FEATURE_TOP_UP_INTERVAL: u32 = 5;

/// With fewer points followed than this, fainter corners are taken too
/// (`take_fainter`). Walked along two corridors with the picture of an upright
/// phone, the usual step left some 6 corners in a picture for seconds at a
/// time, and in a quarter to a third of all pictures what was followed began
/// anew.
const JUST_ENOUGH: usize = 30;

/// By how many grey levels of 256 a faint corner stands out from what is
/// about it (others: `fast_threshold`).
const FAINT_CORNER: u8 = 10;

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
/// along the walk), and an anchor placed in between moves with it. And it goes
/// where the mapped points around it go (`company.rs`).
#[derive(Debug, Clone)]
struct Anchor {
    /// Where it is, in world coordinates.
    position: Vec3,
    /// The mapped points around it.
    company: Company,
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
    /// How it was shown in the last frame, and what is left of its way to
    /// where the last correction put it (`easing.rs`).
    seen: Seen,
    glide: Glide,
}

impl Anchor {
    /// The world is moved under it.
    fn moved(&mut self, how: impl Fn(&Vec3) -> Vec3) {
        self.position = how(&self.position);
        self.company.moved(&how);
    }
}

/// A frame's length where the frames come without their times, and the
/// longest that is counted (a page held up), in seconds.
const USUAL_FRAME_S: f64 = 1.0 / 30.0;
const LONGEST_FRAME_S: f64 = 0.1;

/// By what share the size of things may slip at a keyframe while the map is
/// followed, and while it is not (each keyframe then hands its measure on to
/// the next by what the two have in common, or by the accelerometer; one
/// that begins with new points has nothing to hand on).
const SLIP_ON_THE_MAP: f64 = 0.003;
const SLIP_OFF_IT: f64 = 0.015;
/// How far apart in size two parts of the map may be where they meet, once
/// one has been carried over into the other.
const REJOINED: f64 = 0.1;

/// The map is looked over for surfaces every so many frames (five times a
/// second at thirty frames a second).
const SURFACES_INTERVAL: u32 = 6;

/// In no more than so many of its points, those nearest the camera.
const SURFACES_FROM: usize = 1000;

/// After a hole in the gyroscope's readings a keyframe is begun, so that its
/// record of the turn since the keyframe has no gap in it, but never sooner
/// than this many frames after the last one: where the page is handed too
/// few readings, there is a hole every few frames, and keyframes that came
/// one upon another would never see the camera travel.
const KEYFRAME_AFTER_A_HOLE: u32 = 6;

/// The gyroscope leads the optical flow through a brisk turn: each followed
/// point is looked for from where the gyroscope's turn since the frame
/// before takes it (`track_with_pyramids_from`), not from where it was. The
/// flow loses half its points from about 18 to 20 px a frame (a window of
/// 15, three levels); a half turn in two and a half seconds that eases in
/// and out moves the picture 29 px a frame at its fastest at thirty frames
/// a second, 43 at a busy page's twenty and 57 at fifteen (in two seconds,
/// 36 at thirty), and the tracker lost its points and its map in the turn.
/// It begins to lead where the turn moves the typical followed point this
/// far (pixels): 94 degrees a second at thirty frames a second, 63 at
/// twenty, 47 at fifteen. A quarter turn in 1.8 s moves it 20 px at most,
/// and is not led. Led from 16 px,
/// such turns were followed through, and the simulated walks round a room
/// (`placed_ground_truth.rs`) came out worse: the camera drifted faster on
/// the way (6.1% of the wall's distance astray after the first turn where
/// it was 2.4), the drift was taken out later, and what was hung at the
/// start was up to 54 px off once its wall was back in view, where it had
/// been up to 36 (why the drift grew is not known)...
const GYRO_LEAD_PX: f64 = 25.0;

/// ...and once leading, it goes on until the turn moves the typical point
/// less than this, through the frames of a turn that is slowing down.
/// Ended where it begins, the door of `door_ground_truth.rs` was further off
/// while its holder turned round (10.7 px on average over thirty sessions,
/// against 9.7) and reported not located for longer (1781 frames in all,
/// against 1009)...
const GYRO_LEAD_UNTIL_PX: f64 = 8.0;

/// ...while the phone turns slower than this (radians a second: 180
/// degrees)...
const GYRO_LEAD_MOST_RATE: f64 = std::f64::consts::PI;

/// ...and its rate of turning changes by less than this from one frame to
/// the next (radians a second, each second: 800 degrees). A person's turn
/// round changes it by 20 to 190 in simulation; a glance aside (80 degrees
/// in under half a second) by 1450 and more, and a footfall's jolt by
/// 5000: in those the picture smears, and the tracker goes on as it does
/// without the lead (a frame not matched begins a part of the map, and the
/// walk counts as broken).
const GYRO_LEAD_MOST_CHANGE: f64 = 800.0 * std::f64::consts::PI / 180.0;

/// ...and while frames have been coming at least thirteen a second
/// (`frame_gap_lately`, ms). Between frames further apart the phone travels
/// further than the optical flow can take up once the gyroscope's turn is
/// accounted for: held 35 cm in front of its holder turning round in 2.5 s,
/// it travels 8 cm between two frames at eight a second, which moves a
/// point 2 m off some 19 px more than the turn does, and nearer ones
/// further. Led there, the tracker went on through the turn on points it
/// was losing, and did not look for its place again afterwards: in the
/// simulated halls of `door_ground_truth.rs` at twelve, ten, eight and five
/// frames a second the door ended 105 to 833 px off its place, or out of
/// sight, in 9 sessions of 40 (one of ten at twelve, none of ten at
/// fifteen), where without the lead the first view was recognised at the
/// end in every one (1.6 px off at most). Led, it was nearer its place
/// while its holder turned and looked back, at ten and twelve frames a
/// second much nearer (2 to 68 px off where it was 58 to 165, but for one
/// session 1558 px off): that is what this costs. At twelve the lead was a
/// trade, so the line is drawn above it.
const GYRO_LEAD_LONGEST_GAP_MS: f64 = 1000.0 / 13.0;

/// How long the typical gap between frames (`frame_gap_lately`) takes to
/// follow a change (ms). Each gap counts once, however long: weighed by its
/// length, as an average over time weighs it, frames at uneven gaps seemed
/// further apart than they are (at fifteen a second, from a tenth of the
/// usual gap to 1.9 times it, 84 ms apart for 67), and the lead was cut off
/// at fifteen frames a second.
const FRAME_GAP_MEMORY_MS: f64 = 2000.0;

/// A picture that comes this long after the one before it (ms), and this
/// many times as long as they usually do, is not the next one: the page
/// stood still meanwhile (it loaded a model, or was out of sight), and the
/// phone moved on. Nothing is followed across that, and the tracker finds
/// its place in the map again as after a loss. (Followed, points came to
/// rest on their neighbours. In a simulated room, after a page had stood
/// still for a second, the camera was up to 5 degrees and 33 cm off, and
/// stayed so; after a third of a second, up to 2.3 degrees and 11 cm.)
const WOKE_AFTER_MS: f64 = 200.0;
const WOKE_AFTER_TIMES: f64 = 3.0;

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
    /// The picture did not say where the camera is in this frame (it was
    /// lost, or read in more than one way), and the accelerometer did.
    pub reckoned: bool,
    /// How far from right the accelerometer's word on the size of a unit
    /// may be (one standard deviation, as a share of it: 0.05 is 5%). 0
    /// while it has none.
    pub metres_doubt: f32,
    /// What is in view had slipped from metres against what was mapped
    /// before and was made larger by this in this frame, along the walk from
    /// where it slipped (`slip.rs`): the camera's place changes with it, and
    /// the world's units stay what they are. 0 otherwise.
    pub metres_slipped: f32,
    /// The world was put in metres in this frame: every position was
    /// multiplied by this (about the world's origin). 0 otherwise.
    pub metres_applied: f32,
    /// What `metres_applied` multiplied was not the whole world but the
    /// part of the map the tracker stands on (with the camera's poses and
    /// what was anchored on it): measured again, it had come away from
    /// metres. The rest of the map was left as it was. Where the tracker
    /// walked onto that part from another without a break, the part was
    /// made larger about the place it joins that one, not about the origin
    /// (`rescale_own_part`).
    pub metres_again: bool,
    /// Drift was taken out in this frame (the tracker came back to a part of
    /// its map it had left) and the correction was spread along the way the
    /// camera walked since: over this many keyframes. 0 otherwise, also
    /// where the correction moved what was mapped since in one piece.
    pub spread_over: u32,
    /// The tracker's corrections of itself in this frame would have moved
    /// something anchored by this many pixels in the picture (640 along its
    /// longer side); it glides there instead (`set_anchor_easing`). 0
    /// otherwise.
    pub eased_px: f32,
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
            reckoned: false,
            metres_doubt: 0.0,
            metres_slipped: 0.0,
            metres_applied: 0.0,
            metres_again: false,
            spread_over: 0,
            eased_px: 0.0,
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
    /// The previous frame, grey, as a pyramid; none before the first
    prev_pyramid: Option<Vec<GrayImage>>,
    /// The points being followed. Each carries where it was in the keyframe
    /// (so matching against the keyframe needs no optical-flow pass of its
    /// own) and, once it has one, its place in the map.
    tracks: Vec<Track>,
    /// The points of the scene placed in the world so far
    map: Map,
    /// Whether the pose of the frame last processed was taken from the map
    map_tracking: bool,
    /// Since when the pose has not come from it, the last time it did not.
    off_the_map_since: u32,
    /// The points placed since by the way as it was reckoned, and how far
    /// off that may be, as a share of it.
    placed_by_reckoning: Vec<(u32, f64)>,
    /// Tracking was lost and has begun again somewhere not yet tied to the
    /// map: the map is being searched for more widely
    finding_the_map: bool,
    /// The page stood still and no reading of the gyroscope came meanwhile:
    /// how the camera is turned against what was mapped before is not known,
    /// until its place there is found again
    turn_lost: bool,
    /// The last good word on how the camera is turned, and what came since
    bearings: Bearings,
    /// Whether the pose has rested on the map at some time, and for how
    /// many frames running it has not (see `adrift`)
    stood_on_the_map: bool,
    frames_off_the_map: u32,
    /// How far away the scene is taken to be where surfaces are looked for.
    yardstick: yardstick::Yardstick,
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
    /// The points followed into this frame, which say how the camera moved
    /// by the picture alone, and how long what is anchored takes to glide to
    /// where a correction puts it, in seconds (`easing.rs`).
    followed: Option<Followed>,
    ease_s: f64,
    /// The time from the frame before to this one, in seconds.
    since_the_last_s: f64,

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
    /// The solver of the camera and the sensors together
    together: Together,
    lens_within: Option<f64>,
    /// When the sensors' readings were truly taken.
    readings: Readings,
    /// How many times a part of the map has been put in metres again
    measured_again: u32,
    /// The reckoning stands at the frame being processed, so that what the
    /// picture shows can be told to it
    reckoning: bool,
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
    /// Whether, in the frame being processed, the followed points were
    /// looked for where the gyroscope's turn took them (`GYRO_LEAD_PX`)
    gyro_leads: bool,
    /// ...and whether the turn moved them as far as the lead begins at, so
    /// that it is bridged (`bridging`) and not only followed as it slows
    gyro_brisk: bool,
    /// How fast the gyroscope's rate of turning changed between the last
    /// two frames (radians a second, each second; infinite where that is
    /// not known), and the gap between those two frames (ms, 0 where not
    /// known)
    gyro_rate_change: f64,
    gyro_gap_ms: f64,
    /// The gaps between frames of late (ms), added up, and how many: each
    /// weighed down by `exp(-its age / FRAME_GAP_MEMORY_MS)`. Their ratio
    /// is the typical gap (`frame_gap_lately`).
    frame_gaps: (f64, f64),
    /// Whether the gyroscope has led the tracker into a turn and the pose
    /// has not been taken from the map since without its lead: the tracker
    /// counts as adrift (`adrift`)
    bridging: bool,
    /// The part of the map a bridged turn left, while it is kept apart from
    /// the part begun for the turn: until the gyroscope no longer leads, or
    /// the turn has taken all but a few of its followed points out of view
    /// (fewer than `MAP_POINTS_TO_START`). It is neither met
    /// (`meet_another_part`) nor recognised (`find_its_place_again`) till
    /// then. Met at once, in the frame the turn was bridged, the part begun
    /// for it was carried straight back into the part it left, from a few
    /// points at the edge of a picture swept past, and what the turn then
    /// mapped on the gyroscope's word went into that part. In simulated
    /// halls walked through and turned round in (`door_ground_truth.rs`:
    /// five halls, smoothly and with footfalls, at thirty, twenty and
    /// fifteen frames a second), the door stood before the turn was then
    /// more than 200 px off its place at the end in two sessions of thirty
    /// (1.2 at most kept apart), and at thirty frames a second it was
    /// reported not located for 20 to 23 frames in three of the five smooth
    /// sessions (never kept apart). Smoothly at fifteen frames a second it
    /// was nearer its place without (2.8 px off while turning on average,
    /// against 6.2): that is what keeping the parts apart costs.
    left_in_the_turn: Option<u32>,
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
    /// When what was mapped long ago is next looked for all together
    /// (`come_full_circle`), and how long the look after that waits.
    circle_next: u32,
    circle_wait: u32,
    /// The next frame in which it is looked for in the whole picture
    /// (`come_back_from_afar`).
    home_next: u32,
    home_wait: u32,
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

    /// How the pictures given are turned against the ones held here: the
    /// phone was turned on its side since it began.
    turned: Turned,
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
            prev_pyramid: None,
            tracks: Vec::new(),
            map: Map::new(),
            map_tracking: false,
            off_the_map_since: 0,
            placed_by_reckoning: Vec::new(),
            finding_the_map: false,
            turn_lost: false,
            bearings: Bearings::default(),
            stood_on_the_map: false,
            frames_off_the_map: 0,
            yardstick: yardstick::Yardstick::default(),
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
            followed: None,
            ease_s: EASE_S,
            since_the_last_s: USUAL_FRAME_S,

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
            together: Together::new(None),
            lens_within: None,
            readings: Readings::default(),
            measured_again: 0,
            reckoning: false,
            pose_jumped: false,
            frame_time_ms: None,
            previous_frame_time_ms: None,
            gyro_since_keyframe: None,
            gyro_turn: None,
            gyro_rate: Vec3::zero(),
            gyro_rate_at_keyframe: Vec3::zero(),
            gyro_leads: false,
            gyro_brisk: false,
            gyro_rate_change: f64::INFINITY,
            gyro_gap_ms: 0.0,
            frame_gaps: (0.0, 0.0),
            bridging: false,
            left_in_the_turn: None,
            gyro_in_use: false,
            recent_step: 0.0,
            scene_depth_lately: scale as f64,
            blur_px: 0.0,
            looked_sharp: None,
            elsewhere_next: 0,
            elsewhere_wait: ELSEWHERE_INTERVAL,
            circle_next: 0,
            circle_wait: CIRCLE_INTERVAL,
            home_next: 0,
            home_wait: HOME_INTERVAL,
            leap_seen: None,
            frame_report: FrameReport::default(),
            up: Up::default(),
            surfaces: Surfaces::default(),
            surface_points: Vec::new(),
            smoother: PoseSmoother::default(),
            shown_pose: Pose3D::identity(),
            camera,
            turned: Turned::default(),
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
        self.turned = Turned::default();
        self.camera = camera;
        self.reset();
    }

    /// The camera intrinsics in use, for the way the phone was held when
    /// tracking began.
    pub fn camera(&self) -> &CameraIntrinsics {
        &self.camera
    }

    /// Field of view along the longer side of the frame, in degrees.
    pub fn get_field_of_view(&self) -> f64 {
        self.camera.field_of_view()
    }

    /// Let the tracker find the lens itself (`tracker_6dof/lens.rs`), by the
    /// picture and the gyroscope, starting from the field of view it was
    /// told, which may be wrong by `within` (a share of the focal length: 0.05
    /// for a guess, or what [`Self::lens_doubt`] said when it was found; 0
    /// leaves it as told, as it is unless this is called). It is found while
    /// tracking goes on, so draw through [`Self::get_field_of_view`] as it is
    /// after each frame. Tracking restarts.
    pub fn set_finding_the_lens(&mut self, within: f64) {
        self.lens_within = lens::looked_for(within);
        self.reset();
    }

    /// How far the field of view, as the tracker has found it, may be wrong
    /// (a share of the focal length), once it has and the world is in metres:
    /// what a page may tell the next tracker on this device, with
    /// [`Self::get_field_of_view`].
    pub fn lens_doubt(&self) -> Option<f64> {
        self.together.lens_found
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
        let CameraIntrinsics { width, height, .. } = self.lens_given();
        match CameraIntrinsics::with_field_of_view(width, height, degrees) {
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
        let CameraIntrinsics { width, height, .. } = self.lens_given();
        self.set_camera(CameraIntrinsics::new(fx, fy, cx, cy, width, height));
        true
    }

    /// Process a new frame and return the estimated 6DoF pose.
    ///
    /// The returned pose is the camera's orientation and position in the
    /// world (camera-to-world), expressed in the frame of the first camera:
    /// X right, Y down, Z forward.
    ///
    /// `None`, with nothing changed, for a frame with no size or with fewer
    /// bytes than its size asks for. The phone may be turned on its side
    /// meanwhile, so that the frames come in the other shape: the world stays
    /// (`turned.rs`). A frame of quite another size begins tracking again,
    /// with the lens fitted to it: what was known in the old frame's pixels
    /// does not hold in the new one's.
    pub fn process_frame(&mut self, rgba: &[u8], width: u32, height: u32) -> Option<Pose3D> {
        self.process_frame_at(rgba, width, height, f64::NAN)
    }

    /// Make the part of the map the tracker stands on `factor` times larger
    /// about where it was begun, if the tracker walked to it from another
    /// part without a break (`where_the_part_joins`), and otherwise about
    /// the world's origin: the accelerometer says it has come away from
    /// metres. Everything that goes with it is made larger with it, as
    /// `rescale_world` does for the whole world (its points and surfaces,
    /// what was anchored on it, the camera's poses, where the followed
    /// points were first seen, how far the scene has been lately), so that
    /// nothing moves in the picture, and a page multiplies what it keeps in
    /// the world's units by the same factor (`FrameReport::metres_applied`).
    /// The rest of the map, which may well be right, is left as it is: a
    /// part begun after the picture was lost has a scale of its own,
    /// guessed. The scene distance (`scale`) stays: it is the world's, in
    /// metres, which this part is brought back to.
    ///
    /// A part begun on an unbroken walk (the gyroscope led the tracker into
    /// a turn, or the pose came adrift of the map while it was followed)
    /// carries on from the part before it where it was begun, in that
    /// part's units, and whatever its scale has come to since has grown
    /// from there. Made larger about the origin instead, it came away from
    /// the part before by the change times its distance from the origin: an
    /// earlier version of this, measured again 8% smaller after a turn in a
    /// simulated hall at twenty frames a second, put the camera 28 cm further
    /// astray against the door it had walked through, the door 60 px off in
    /// the picture while still reported in its place (no test reaches it now).
    fn rescale_own_part(&mut self, factor: f64) {
        if !factor.is_finite() || factor <= 0.0 || (factor - 1.0).abs() < 1e-9 {
            return;
        }
        if let Some(followed) = &mut self.followed {
            followed.resized = true;
        }
        self.metres.rescaled(factor);
        self.together.solver.rescaled(factor);
        let joins = self.where_the_part_joins();
        let about = joins.unwrap_or_else(Vec3::zero);
        let same = Mat3::identity();
        // Larger about `about`: x becomes about + (x - about) factor.
        let shift = about.scale(1.0 - factor);
        let rescaled = |position: &Vec3| position.scale(factor).add(&shift);
        self.map
            .carry_over(self.island, self.island, &same, factor, &shift);
        self.carry_anchors(Some(self.island), self.island, &same, factor, &shift);
        // What was found on this part goes with it (surfaces are found
        // again from the points every few frames).
        self.surfaces.rescale_part(
            factor,
            &about,
            self.frame_count,
            &self.surface_points,
            self.island,
            self.yardstick(),
        );
        for point in self
            .surface_points
            .iter_mut()
            .filter(|point| point.part == self.island)
        {
            point.position = rescaled(&point.position);
        }
        self.scene_depth_lately *= factor;
        self.yardstick.rescaled(factor);
        self.recent_step *= factor;
        for pose in [
            &mut self.current_pose,
            &mut self.keyframe_pose,
            &mut self.shown_pose,
        ] {
            let centre = rescaled(&pose_position(pose));
            pose.translation = [centre.x as f32, centre.y as f32, centre.z as f32];
        }
        for track in &mut self.tracks {
            for seen in track.sightings_mut() {
                seen.centre = rescaled(&seen.centre);
            }
        }
        // The smoother would take the change for a leap and glide after it.
        self.smoother.reset();
        if joins.is_none() {
            // The parts the tracker may have walked to this one from are no
            // longer where the walk left them against it: what is anchored
            // on them is a best guess from here on (`walked_from`), and no
            // correction is spread along a walk across this.
            self.walk_broken = true;
        }
    }

    /// Where the part the tracker stands on joins the part it was walked to
    /// from: the place of the last keyframe on another part before the
    /// first on this one, if every keyframe from there on was joined to the
    /// one before by following the picture with the gyroscope in use, and
    /// nothing has broken the walk since (as `walked_from` asks). None for
    /// a part begun after a break, and for the part the walk began on (its
    /// first keyframes may also have been let go: the last `MOST_KEYFRAMES`
    /// are kept).
    fn where_the_part_joins(&self) -> Option<Vec3> {
        if self.walk_broken || !self.gyro_in_use {
            return None;
        }
        let keyframes = self.map.keyframes();
        let first = keyframes
            .iter()
            .position(|keyframe| keyframe.island == self.island)?;
        let before = keyframes[..first].last()?;
        keyframes[first..]
            .iter()
            .all(|keyframe| keyframe.joined)
            .then_some(before.centre)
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
        // (First: a frame of another size begins tracking again, and with it
        // the clock.)
        let picture = self.picture_of(rgba, width, height)?;
        self.frame_time_ms = time_ms.is_finite().then_some(time_ms);
        self.estimate_frame(picture)?;
        // The accelerometer's account of the motion is held against the
        // picture's, and once the two agree well enough the world is put in
        // metres.
        self.compare_with_the_solver();
        self.measure_metres();
        self.measure_the_yardstick();
        self.keep_company();
        self.ease_the_anchors(self.since_the_last_s);
        let estimate = self.current_pose;
        // Smoothing is applied to what is handed out only. Feeding smoothed
        // poses back into the estimate would make its errors persist. Where
        // the gyroscope says how the camera turned into this frame, the
        // smoother follows it and has no need to trail behind.
        self.shown_pose = self
            .smoother
            .update_with(&estimate, self.scale, self.gyro_turn.as_ref());
        Some(self.get_pose())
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
        let angle = self.screen_angle(screen_angle_deg);
        self.hear(
            Sensor::Turning,
            time_ms,
            [alpha, beta, gamma, angle, 0.0, 0.0, 0.0],
        );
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
        let ([x, y, z], [a, b, c]) = (linear, with_gravity);
        let angle = self.screen_angle(screen_angle_deg);
        self.hear(Sensor::Felt, time_ms, [x, y, z, a, b, c, angle]);
    }

    #[inline(never)]
    fn hear(&mut self, sensor: Sensor, t_ms: f64, values: [f64; 7]) {
        if t_ms.is_finite() {
            let ready = self.readings.hear(Told {
                sensor,
                t_ms,
                values,
            });
            self.take_in(ready);
        }
    }

    #[inline(never)]
    fn take_in(&mut self, ready: Vec<Told>) {
        for told in ready {
            let (t_ms, [a, b, c, d, e, f, g]) = (told.t_ms, told.values);
            match told.sensor {
                Sensor::Turning => self.gyro.push(t_ms, a, b, c, d),
                Sensor::Held => self.gyro.held(t_ms, a, b, c, d),
                Sensor::Felt => {
                    self.gyro.feel(t_ms, [d, e, f]);
                    self.metres.push(t_ms, [a, b, c], [d, e, f], g);
                }
            }
        }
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
        if !self.metres.wanted() {
            Waiting::Nothing
        } else if self.frame_count > 0 && self.previous_frame_time_ms.is_none() {
            Waiting::Times
        } else if !self.metres.feels() {
            Waiting::Readings
        } else if !matches!(self.frame_report.mode, "travelled" | "turned") {
            Waiting::Tracking
        } else if self.map.len() == 0 || !self.metres.moves() {
            Waiting::Motion
        } else {
            Waiting::Nothing
        }
    }

    /// How far the measure of metres has come: 0 to 1.
    pub fn metres_progress(&self) -> f64 {
        self.metres.progress()
    }

    /// Metres per unit of the world by the accelerometer so far: before the
    /// world is put in metres, what it would be multiplied by; after, close
    /// to 1 for as long as the map keeps its scale. `None` until it is known
    /// to within a half.
    pub fn metres_per_unit(&self) -> Option<f64> {
        let (unit, doubt) = self.metres.unit();
        (doubt < 0.5).then_some(unit)
    }

    /// Whether this browser reports the accelerometer with the opposite
    /// sign to the standard (as WebKit does), once that is known.
    pub fn acceleration_reversed(&self) -> Option<bool> {
        self.metres.reversed()
    }

    /// Where the accelerometer has been found to sit from the camera, in
    /// the camera's axes (X right, Y down, Z ahead), in metres: its swing
    /// about the camera as the phone turns is taken out of the measure.
    pub fn metres_lever(&self) -> Vec3 {
        self.metres.lever()
    }

    /// How many times, since the world was put in metres, the part of the
    /// map the tracker stood on was measured again and made larger or
    /// smaller (`FrameReport::metres_again`).
    pub fn metres_measured_again(&self) -> u32 {
        self.measured_again
    }

    /// Give the tracker a reading of the orientation sensor exactly as a
    /// browser reports it (`deviceorientation`): the event's time in
    /// milliseconds, `alpha`, `beta` and `gamma` in degrees, and the
    /// screen's angle in degrees (`screen.orientation.angle`). This is how
    /// the tracker learns which way is up (see [`Self::up`]); the tilt
    /// front to back and side to side say it. The heading (`alpha`) is used
    /// only to know how the phone turned while the page stood still and the
    /// gyroscope's readings were lost (`turn_over` in `gyro.rs`). Readings that are not numbers are passed
    /// over.
    pub fn push_orientation(
        &mut self,
        time_ms: f64,
        alpha: f64,
        beta: f64,
        gamma: f64,
        screen_angle_deg: f64,
    ) {
        let angle = self.screen_angle(screen_angle_deg);
        self.up.push(beta, gamma, angle);
        self.hear(
            Sensor::Held,
            time_ms,
            [alpha, beta, gamma, angle, 0.0, 0.0, 0.0],
        );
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
    /// points that is not a surface yet, or a floor or wall continued past what
    /// has been mapped of it (a wall only where nothing else is seen to stand
    /// there). `origin` and `direction` are in world coordinates.
    /// `None` if it lands on nothing that is mapped, or the direction is
    /// not one.
    pub fn landing_of(&self, origin: &Vec3, direction: &Vec3) -> Option<Landing> {
        let length = direction.norm();
        if !length.is_finite() || length < 1e-9 || !origin.norm().is_finite() {
            return None;
        }
        let direction = direction.scale(1.0 / length);
        let landing = self.surfaces.landing(
            &self.surface_points,
            origin,
            &direction,
            &self.up(),
            self.yardstick(),
        )?;
        Some(self.unless_something_stands_there(landing, origin, &direction))
    }

    /// What the line of sight through a point of the picture lands on, for
    /// the pose last handed out: `x` and `y` in pixels of the frames given
    /// to `process_frame`.
    pub fn landing_at(&self, x: f64, y: f64) -> Option<Landing> {
        if !x.is_finite() || !y.is_finite() {
            return None;
        }
        let (x, y) = self.as_held(x, y);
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
            company: self.company_about(position),
            turned: Mat3::identity(),
            scaled: 1.0,
            island: self.island,
            placed: self.frame_count,
            seen: Seen::from(&self.current_pose, &position, &Mat3::identity(), 1.0),
            glide: Glide::DONE,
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
    /// at the moment, or on a part the tracker came from by following the
    /// picture all the way with the gyroscope in use (`walked_from`). If
    /// neither, the tracker has been somewhere it could not tie to that part
    /// (after a swing that smeared the picture, say), and where the anchor
    /// lies against the present view is its best guess until that part is
    /// seen again.
    pub fn anchor_is_located(&self, id: u32) -> bool {
        self.anchors
            .get(id as usize)
            .and_then(|anchor| anchor.as_ref())
            .is_some_and(|anchor| anchor.island == self.island || self.walked_from(anchor.island))
    }

    /// Whether the tracker came to where it stands from the part `island`
    /// by following the picture all the way, with the gyroscope in use:
    /// from its last keyframe on that part, every keyframe since was joined
    /// to the one before, and nothing has broken the walk since the last.
    /// A part begun on such a walk (the pose came adrift of the map while
    /// it was followed: a floor seen from the other side of a door is not
    /// recognised, nor are walls swept past in a turn) carries on from the
    /// part before it as the picture did, and what is anchored there is
    /// drawn as surely as anything on the tracker's own part. Turned round
    /// in a simulated hall, 30 frames a second, the door stood before the
    /// turn was reported not located for 11 to 12 s of the 24.
    fn walked_from(&self, island: u32) -> bool {
        if self.walk_broken || !self.gyro_in_use {
            return false;
        }
        let keyframes = self.map.keyframes();
        keyframes
            .iter()
            .rposition(|keyframe| keyframe.island == island)
            .is_some_and(|last| keyframes[last + 1..].iter().all(|keyframe| keyframe.joined))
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
            anchor.moved(|place| turn.mul_vec(place).scale(size).add(shift));
            anchor.turned = turn.mul(&anchor.turned);
            anchor.scaled *= size;
            anchor.glide.carried(turn, size);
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
            anchor.moved(|place| by.apply(place));
            anchor.turned = by.turn.mul(&anchor.turned);
            anchor.scaled *= by.size;
            anchor.glide.carried(&by.turn, by.size);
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
        let mut mapped: Vec<SurfacePoint> = self
            .map
            .iter()
            .map(|(_, point)| SurfacePoint {
                position: point.position,
                settled: point.opened >= mapping::SETTLED_PARALLAX,
                part: point.island,
            })
            .collect();
        // (A long walk has more of them than there is time for: those near by
        // are what anything is put down on.)
        if mapped.len() > SURFACES_FROM {
            let here = pose_position(&self.current_pose);
            order::sort_by(&mut mapped, |point| (point.position - here).norm_squared());
            mapped.truncate(SURFACES_FROM);
        }
        // A place that was mapped more than once counts once.
        self.surface_points = each_place_once(&mapped, self.yardstick());
        self.surfaces.look(
            &self.surface_points,
            &self.up.get().0,
            &pose_position(&self.current_pose),
            self.yardstick(),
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
        self.metres.a_part_begins();
    }

    /// Whether the pose may have come away from the map: the picture was
    /// lost and tracking began again, or the pose has rested on the
    /// keyframe alone for a while after having rested on the map (the
    /// camera looked elsewhere, or a swing of the arm smeared the picture),
    /// or the gyroscope has led the tracker into a turn (`bridging`: what
    /// the turn sweeps past is mapped on the gyroscope's word, and where it
    /// ends, the place may be recognised from the picture alone). While the
    /// solver leads, only once it has done so for a while without the map.
    /// The map is then looked for further afield and on every frame, and a
    /// pose taken from it is allowed to be some way from the one it
    /// replaces: that is the drift being taken back out, not a leap.
    fn adrift(&self) -> bool {
        if self.together.led.is_some() {
            return self.stood_on_the_map && self.together.adrift();
        }
        self.finding_the_map
            || self.bridging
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
    fn estimate_frame(&mut self, curr_gray: GrayImage) -> Option<Pose3D> {
        self.frame_count += 1;
        let ready = self.readings.all_there();
        self.take_in(ready);

        // How the camera turned since the previous frame, by the gyroscope
        // (only once it is believed, and only if both frames came with times).
        let frame_ms = self.frame_time_ms.take();
        // (The usual gap is NaN before the second frame: that is no waking.)
        let gap = match (self.previous_frame_time_ms, frame_ms) {
            (Some(from), Some(to)) => to - from,
            _ => 0.0,
        };
        let woke = gap > WOKE_AFTER_MS && gap > WOKE_AFTER_TIMES * self.frame_gap_lately();
        let gyro_turn = match (self.previous_frame_time_ms, frame_ms) {
            // (A frame stamped no later than the one before it tells nothing.)
            (Some(from), Some(to)) if to > from => {
                let turn = self.gyro.turn_between(from, to);
                turn.or_else(|| self.gyro.turn_over(from, to).filter(|_| woke))
            }
            _ => None,
        };
        if let Some(before) = self.previous_frame_time_ms.filter(|_| self.gyro_in_use) {
            self.keep_its_bearings(before, gap, gyro_turn.as_ref());
        } else {
            self.bearings = Bearings::default();
        }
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
            let rate = rotation_vector(&turn).scale(1.0 / ((to - from) / 1000.0).max(1e-3));
            // How fast the rate changed: between the middles of the two
            // gaps the two rates are the averages over.
            self.gyro_rate_change = if self.gyro_gap_ms > 0.0 {
                rate.sub(&self.gyro_rate).norm()
                    / ((to - from + self.gyro_gap_ms) / 2000.0).max(1e-3)
            } else {
                f64::INFINITY
            };
            self.gyro_gap_ms = to - from;
            self.gyro_rate = rate;
        } else {
            self.gyro_rate_change = f64::INFINITY;
            self.gyro_gap_ms = 0.0;
        }
        if woke {
            for track in std::mem::take(&mut self.tracks) {
                Self::let_go(&mut self.map, &track, self.frame_count);
            }
            self.turn_lost |= gyro_turn.is_none();
        }
        if gap > 0.0 {
            let kept = (-gap / FRAME_GAP_MEMORY_MS).exp();
            let (sum, count) = self.frame_gaps;
            self.frame_gaps = (sum * kept + gap, count * kept + 1.0);
        }
        self.since_the_last_s = match (self.previous_frame_time_ms, frame_ms) {
            (Some(from), Some(to)) if to > from => ((to - from) / 1000.0).min(LONGEST_FRAME_S),
            _ => USUAL_FRAME_S,
        };
        self.followed = None;
        self.previous_frame_time_ms = frame_ms;
        // The gyroscope says how the camera is held now, before the picture
        // has been looked at.
        self.reckoning = false;
        if let Some(turn) = &gyro_turn {
            let rotation = quaternion_to_mat3(&self.current_pose.rotation).mul(turn);
            self.carry_the_reckoning_on(frame_ms, &rotation);
        }

        let curr_pyramid = build_pyramid(&curr_gray, self.config.base.pyramid_levels);
        // (The picture's corners are found once, for all below that want
        // them.)
        let mut corners = None;

        // First frame - detect features; it becomes the first keyframe
        let Some(prev_pyramid) = self.prev_pyramid.take() else {
            self.gyro.mark_start(frame_ms);
            self.gyro_in_use = self.gyro.status() == GyroStatus::Used && frame_ms.is_some();
            self.detect_features(&curr_gray, &mut corners);
            self.start_keyframe();
            self.prev_pyramid = Some(curr_pyramid);
            self.up.take_in(
                &quaternion_to_mat3(&self.current_pose.rotation),
                self.gyro_rate.norm(),
            );
            return Some(self.current_pose);
        };

        // Follow the points from the previous frame into this one: from
        // where they were, or, while the phone turns briskly, from where the
        // gyroscope's turn since takes them (`turned_to`).
        let led_before = self.gyro_leads;
        self.gyro_leads = false;
        self.gyro_brisk = false;
        if !self.tracks.is_empty() {
            let before: Vec<Point2> = self.tracks.iter().map(|track| track.point).collect();
            let least = if led_before {
                GYRO_LEAD_UNTIL_PX
            } else {
                GYRO_LEAD_PX
            };
            let mut typical = 0.0;
            let expected = gyro_turn
                .and_then(|turn| self.turned_to(&turn, &before))
                .and_then(|(expected, shift)| {
                    typical = shift;
                    (shift >= least).then_some(expected)
                });
            self.gyro_leads = expected.is_some();
            self.gyro_brisk = self.gyro_leads && typical >= GYRO_LEAD_PX;
            // A brisk turn the gyroscope leads the tracker through sweeps
            // past what it has not mapped, or past what it mapped from
            // elsewhere; it maps that on the gyroscope's word, and where the
            // turn ends it may be looking at what it mapped long before,
            // from far off its place. So it counts as adrift from here
            // (`adrift`): what it maps now is a part of its own, the walk
            // unbroken, and the place is looked for from the picture alone.
            // In a simulated hall walked through and turned round in twice,
            // at fifteen and twenty frames a second, without it the drift of
            // the way back was kept in one session of twenty, and the door
            // stood at the start stayed 266 px off.
            if self.gyro_brisk && !self.bridging && self.map.len() > 0 {
                self.bridging = true;
            }
            let track_results = self.lk_tracker.track_with_pyramids_from(
                &prev_pyramid,
                &curr_pyramid,
                &before,
                expected.as_deref().unwrap_or(&before),
            );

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

            self.ask_the_solver(&mut tracks);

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
                self.note_the_points(&prev_matched, &curr_points, &mapped, gyro_turn.as_ref());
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
                self.place_by_the_reckoning();
                self.stand_where_it_says();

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
                    let left = self.island;
                    self.begin_a_part();
                    // The map is looked for in the whole picture at once.
                    self.relocalize_next = self.frame_count;
                    // A turn that is bridged leaves its part apart while
                    // that part is still in view (`left_in_the_turn`).
                    let bridged = self.bridging
                        && !self.finding_the_map
                        && !(self.stood_on_the_map
                            && self.frames_off_the_map >= mapping::ADRIFT_AFTER);
                    if bridged && self.island != left {
                        self.left_in_the_turn = Some(left);
                    }
                }
                if let Some(left) = self.left_in_the_turn {
                    let still = tracks
                        .iter()
                        .filter(|track| {
                            track
                                .map_point
                                .and_then(|id| self.map.get(id))
                                .is_some_and(|point| point.island == left)
                        })
                        .count();
                    if !self.gyro_leads || still < mapping::MAP_POINTS_TO_START {
                        self.left_in_the_turn = None;
                    }
                }
                self.was_adrift = adrift;
                self.rejoined = false;
                self.relocalized = false;
                if adrift || self.frame_count.is_multiple_of(REFIND_INTERVAL) {
                    self.find_lost_map_points(&curr_gray, &mut tracks);
                }
                // And now and then anywhere in the picture: the map may be
                // far from where the pose has it.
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
                // And what was mapped long ago, all of it together: a walk
                // round a thing comes back to where it began.
                let mut came_round = false;
                if !adrift && self.frame_count >= self.circle_next {
                    let found = self.come_full_circle(&curr_gray, &mut corners, &mut tracks);
                    came_round = found == Some(true);
                    self.circle_wait = if found == Some(false) {
                        (2 * self.circle_wait).min(CIRCLE_LONGEST)
                    } else {
                        CIRCLE_INTERVAL
                    };
                    self.circle_next = self.frame_count + self.circle_wait;
                }
                // And in the whole picture, for a walk that drifted further.
                if !adrift && !came_round && self.frame_count >= self.home_next {
                    let found = self.come_back_from_afar(&curr_gray, &mut corners, &mut tracks);
                    came_round = found == Some(true);
                    self.home_wait = if found == Some(false) {
                        (2 * self.home_wait).min(HOME_LONGEST)
                    } else {
                        HOME_INTERVAL
                    };
                    self.home_next = self.frame_count + self.home_wait;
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
                    came_round || self.take_pose_from_map(&mut tracks, &last_pose, was_on_the_map);
                let seconds = self.since_the_last_s;
                self.together
                    .follows(self.frame_count, tracks.len(), seconds);
                self.together.on_the_map(self.map_tracking, seconds);
                if self.together.led.is_none() {
                    self.stand_on_what_was_reckoned(&tracks, &last_pose, was_on_the_map);
                } else if came_round || self.rejoined || self.relocalized {
                    self.lay_the_worlds_together();
                } else {
                    if self.map_tracking {
                        self.lean_on_the_map();
                    }
                    self.stand_where_it_says();
                    self.map_tracking = true;
                }
                self.reckon_with_the_map(frame_ms);
                if self.map_tracking {
                    self.stood_on_the_map = true;
                    self.frames_off_the_map = 0;
                    if !self.gyro_brisk {
                        self.bridging = false;
                    }
                } else {
                    self.frames_off_the_map = self.frames_off_the_map.saturating_add(1);
                    if self.frame_report.mode == "unmatched" {
                        // The camera moved and nothing said how far (a
                        // swing of the arm that smeared the picture): what
                        // is mapped from here on does not hang together
                        // with what was mapped up to here. (Where the
                        // accelerometer says how far, the walk goes on.)
                        self.begin_a_part();
                        self.walk_broken |= !self.frame_report.reckoned;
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
                                self.together.so_far.carried(&world_turn, &world_shift);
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
                            self.metres.forget();
                            self.map.clear();
                            self.placed_by_reckoning.clear();
                            self.walk_broken = true;
                            self.forget_surfaces();
                            self.scene_depth_lately = self.scale as f64;
                            self.map_tracking = false;
                            self.stood_on_the_map = false;
                            self.frames_off_the_map = 0;
                            self.island = 0;
                            self.next_island = 1;
                            self.was_adrift = false;
                            self.bridging = false;
                            self.left_in_the_turn = None;
                            self.anchors_on_one_part();
                            for track in tracks.iter_mut() {
                                track.map_point = None;
                                track.map_misses = 0;
                                track.forget_sightings();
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
                    // Readings that only came late are all there by now. A
                    // hole stays one: the turn since the keyframe is lost
                    // for good, and the gyroscope would sit out the rest of
                    // the keyframe, a second and more. Once it says again
                    // how the phone turned from one frame to the next,
                    // tracking goes on from a keyframe of its own.
                    if self.gyro_since_keyframe.is_none()
                        && gyro_turn.is_some()
                        && self.frame_count >= self.keyframe_frame + KEYFRAME_AFTER_A_HOLE
                    {
                        gyro_begins = true;
                    }
                }
                self.gyro_in_use = in_use;
                self.turn_lost &= !self.rejoined && !self.relocalized;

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
                        track.forget_sightings();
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
                    // While the picture moves fast, the points followed
                    // until now are the ones about to leave it (those that
                    // came into view were not yet looked for): new ones are
                    // taken first, so that the keyframe has points that
                    // stay in view. (Taken after it, they were no part of
                    // it, and in a brisk turn its own points were all gone
                    // within three frames: nothing could be measured, and
                    // the map was left.)
                    if self.gyro_leads {
                        self.refresh_features(&curr_gray, &mut corners);
                    }
                    self.frame_report.new_keyframe = true;
                    self.start_keyframe();
                }
            } else {
                // Lost tracking - re-detect features and start a new keyframe here
                for track in &tracks {
                    Self::let_go(&mut self.map, track, self.frame_count);
                }
                self.map_tracking = false;
                self.lose_the_map();
                self.turn_by_gyro(gyro_turn);
                self.place_by_the_reckoning();
                self.stand_where_it_says();
                self.detect_features(&curr_gray, &mut corners);
                self.walk_broken |= !self.frame_report.reckoned;
                self.metres.lost_sight();
                self.frame_report.mode = "restarted";
                self.start_keyframe();
                self.frame_report.new_keyframe = true;
                self.frame_report.gyro_used = gyro_turn.is_some();
            }
        } else {
            // No points to track - detect new features and start a new keyframe
            self.map_tracking = false;
            self.ask_the_solver(&mut []);
            self.lose_the_map();
            self.turn_by_gyro(gyro_turn);
            self.place_by_the_reckoning();
            self.stand_where_it_says();
            self.detect_features(&curr_gray, &mut corners);
            self.walk_broken |= !self.frame_report.reckoned;
            self.metres.lost_sight();
            self.look_at_once_where_it_is(&curr_gray, &mut corners);
            if self.frame_count > 1 {
                self.frame_report.mode = "restarted";
                self.frame_report.gyro_used = gyro_turn.is_some();
            }
            self.start_keyframe();
            self.frame_report.new_keyframe = true;
        }

        // Top up features when running low. Points leave the view all the
        // time while the camera moves, so waiting for the periodic refresh
        // alone starves the pose estimate; but detection is not free, so it
        // is limited to every few frames unless the situation is critical,
        // or the camera is turning so fast that the gyroscope leads the
        // flow (`GYRO_LEAD_PX`): a new strip of picture comes into view in
        // every frame then, and the points about to leave are the only ones
        // followed.
        let low = self.tracks.len() < self.config.base.min_features;
        let critical = self.tracks.len() < self.config.base.min_tracked_points * 3;
        let periodic = self
            .frame_count
            .is_multiple_of(self.config.base.redetect_interval);
        if low
            && (critical
                || periodic
                || self.gyro_leads
                || self.frame_count.is_multiple_of(FEATURE_TOP_UP_INTERVAL))
        {
            self.refresh_features(&curr_gray, &mut corners);
        }

        self.prev_pyramid = Some(curr_pyramid);

        // Which way is up, by the orientation sensor's latest reading; and,
        // every few frames, what the map shows of floors and walls. (While
        // the camera may be askew its readings count for nothing.)
        self.up.take_in(
            &quaternion_to_mat3(&self.current_pose.rotation),
            if self.bearings.astray {
                1e9
            } else {
                self.gyro_rate.norm()
            },
        );
        if self.frame_count.is_multiple_of(SURFACES_INTERVAL) {
            self.look_for_surfaces();
        }
        Some(self.current_pose)
    }

    /// Too little is followed to stand on: what is mapped from here on is
    /// a part of its own, until the map is found again. While the solver
    /// leads it carries the camera over, and the part goes on.
    fn lose_the_map(&mut self) {
        if self.together.led.is_none() {
            self.finding_the_map = self.map.len() > 0;
            self.begin_a_part();
        }
    }

    /// With nothing followed into this picture (the page stood still, or
    /// the lens was covered), the map is looked for in it at once: what is
    /// placed stands on it, and counts as lost until it is found. Left for
    /// the next picture, that was a second and more on a page that draws
    /// one or two a second.
    fn look_at_once_where_it_is(&mut self, gray: &GrayImage, corners: &mut Option<Vec<KeyPoint>>) {
        self.relocalized = false;
        let mut tracks = std::mem::take(&mut self.tracks);
        let found = self.find_its_place_again(gray, corners, &mut tracks);
        self.tracks = tracks;
        // (The part begun for this picture has been carried over into the
        // one found: the next picture begins none.)
        if found == Some(true) {
            self.was_adrift = true;
            self.turn_lost = false;
        }
    }

    /// Where the gyroscope's turn since the frame before (`turn`: R_now =
    /// R_before * turn, for camera-to-world orientations) takes the points
    /// seen at `points` in the picture before, with how far it moves the
    /// typical point (pixels), if it may lead the optical flow: the phone
    /// turns slower than `GYRO_LEAD_MOST_RATE`, its rate of turning changes
    /// slower than `GYRO_LEAD_MOST_CHANGE`, and frames have been coming at
    /// least thirteen a second (`GYRO_LEAD_LONGEST_GAP_MS`). Travel moves
    /// near points further still, and is left to the optical flow.
    fn turned_to(&self, turn: &Mat3, points: &[Point2]) -> Option<(Vec<Point2>, f64)> {
        let gap = self.frame_gap_lately();
        if self.gyro_rate.norm() >= GYRO_LEAD_MOST_RATE
            || self.gyro_rate_change.is_nan()
            || self.gyro_rate_change >= GYRO_LEAD_MOST_CHANGE
            || gap.is_nan()
            || gap > GYRO_LEAD_LONGEST_GAP_MS
        {
            return None;
        }
        let back = turn.transpose();
        let (fx, fy, cx, cy) = (
            self.camera.fx,
            self.camera.fy,
            self.camera.cx,
            self.camera.cy,
        );
        let mut shifts = Vec::with_capacity(points.len());
        let expected = points
            .iter()
            .map(|point| {
                let (x, y) = (point.x as f64, point.y as f64);
                let now = back.mul_vec(&Vec3::new((x - cx) / fx, (y - cy) / fy, 1.0));
                if now.z < 0.1 {
                    return *point;
                }
                let (u, v) = (fx * now.x / now.z + cx, fy * now.y / now.z + cy);
                shifts.push((u - x).hypot(v - y));
                Point2::new(u as f32, v as f32)
            })
            .collect();
        let typical = order::middle_of(&mut shifts).unwrap_or(0.0);
        Some((expected, typical))
    }

    /// The typical gap between frames lately (ms; NaN until two frames have
    /// come with their times).
    fn frame_gap_lately(&self) -> f64 {
        let (sum, count) = self.frame_gaps;
        if count > 0.0 {
            sum / count
        } else {
            f64::NAN
        }
    }

    /// Carry the accelerometer's reckoning on to this frame, held as
    /// `rotation` has it.
    fn carry_the_reckoning_on(&mut self, frame_ms: Option<f64>, rotation: &Mat3) {
        if let Some(time_ms) = frame_ms {
            let delay_ms = self.gyro.chosen().map_or(USUAL_DELAY_MS, |chosen| chosen.1);
            let depth = self.assumed_scene_depth();
            self.metres
                .carry_on(time_ms - delay_ms, rotation, depth, self.up.latest());
            self.reckoning = true;
        }
    }

    /// Where the picture has not said where the camera is, it is where the
    /// accelerometer has it, for as long as that is known.
    fn place_by_the_reckoning(&mut self) {
        if !self.reckoning || matches!(self.frame_report.mode, "turned" | "travelled") {
            return;
        }
        if let Some(way) = self.way_since_the_keyframe() {
            let at = pose_position(&self.keyframe_pose).add(&way);
            self.current_pose.translation = [at.x as f32, at.y as f32, at.z as f32];
            self.frame_report.reckoned = true;
        }
    }

    /// Tell the reckoning where the map has the camera. (Without a
    /// gyroscope it has waited for the picture to say how the camera is
    /// held; one still being weighed may yet show that the picture is wrong
    /// about that.)
    fn reckon_with_the_map(&mut self, frame_ms: Option<f64>) {
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        if !self.reckoning && self.gyro.status() != GyroStatus::Checking {
            self.carry_the_reckoning_on(frame_ms, &rotation);
        }
        if !self.reckoning {
            return;
        }
        self.metres.held_so(&rotation);
        if self.map_tracking && !self.relocalized && !self.rejoined {
            let way = pose_position(&self.current_pose).sub(&pose_position(&self.keyframe_pose));
            self.metres.saw_the_way(&way, self.frame_report.map_points);
        }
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
        // (Points that were not in the keyframe before may be anywhere.)
        let new = |track: &&Track| track.keyframe_point.is_none();
        let fresh = self.tracks.iter().filter(new).count() as f64 / self.tracks.len().max(1) as f64;
        let before = self.metres.keyframe(
            &quaternion_to_mat3(&self.current_pose.rotation),
            if self.map_tracking {
                SLIP_ON_THE_MAP
            } else if self.frame_report.mode == "restarted" {
                0.0
            } else {
                SLIP_OFF_IT
            },
            fresh,
        );
        // And the walk remembers it, for spreading a correction along it.
        self.map.share_less(before, self.frame_count);
        self.map.remember_keyframe(Keyframe {
            frame: self.frame_count,
            centre: pose_position(&self.current_pose),
            island: self.island,
            joined: !self.walk_broken,
            share: 1.0,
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
        let from_here = !self.map_tracking && !self.metres.knows();
        for track in &mut self.tracks {
            track.keyframe_point = Some(track.point);
            if track.map_point.is_none() && (from_here || track.first_seen.is_none()) {
                track.first_seen = Some(Sighting {
                    frame: self.frame_count,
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
    fn detect_features(&mut self, gray: &GrayImage, corners: &mut Option<Vec<KeyPoint>>) {
        let filtered = non_maximum_suppression(self.corners_of(gray, corners), 8);

        self.tracks = filtered
            .iter()
            .take(self.config.base.max_features)
            .map(|kp| Track::new(Point2::new(kp.x as f32, kp.y as f32)))
            .collect();
        self.take_fainter(gray);
    }

    /// Refresh features - add new ones in areas without coverage.
    fn refresh_features(&mut self, gray: &GrayImage, corners: &mut Option<Vec<KeyPoint>>) {
        if self.tracks.len() < self.config.base.min_features {
            let filtered = non_maximum_suppression(self.corners_of(gray, corners), 8);

            // Strongest first, and all of them if need be: the strongest
            // corners tend to sit together on whatever is most sharply
            // patterned, where points are being followed already, and the
            // room for new ones is among the weaker corners elsewhere.
            self.follow_where_none_is(&filtered, self.config.base.max_features, false);
            self.take_fainter(gray);
        }
    }

    /// Where next to nothing stands out in the picture (a corridor's even
    /// walls, a dim room), fainter corners are followed too, until there are
    /// just enough to go by. Their places are less exact, and the solver
    /// counts them for less (`FAINT_COUNTS`). Not before the world is in
    /// metres: they once threw the camera a hundred metres off then.
    fn take_fainter(&mut self, gray: &GrayImage) {
        if self.units() == Units::Metres && self.tracks.len() < JUST_ENOUGH {
            let found = FastDetector::new(FAINT_CORNER).detect(&gray.data, gray.width, gray.height);
            self.follow_where_none_is(&non_maximum_suppression(&found, 8), JUST_ENOUGH, true);
        }
    }

    /// Follow these corners from here on, but where a point is followed
    /// already close by, until `most` are followed. (They are no part of the
    /// keyframe, and not yet seen from anywhere else.)
    fn follow_where_none_is(&mut self, corners: &[KeyPoint], most: usize, faint: bool) {
        for corner in corners {
            if self.tracks.len() >= most {
                break;
            }
            let point = Point2::new(corner.x as f32, corner.y as f32);
            let is_far = self.tracks.iter().all(|track| {
                let dx = track.point.x - point.x;
                let dy = track.point.y - point.y;
                dx * dx + dy * dy > 400.0
            });
            if is_far {
                let track = Track::new(point);
                self.tracks.push(Track { faint, ..track });
            }
        }
    }

    /// Reset the tracker state.
    pub fn reset(&mut self) {
        self.prev_pyramid = None;
        self.camera = self.lens_given();
        self.turned = Turned::default();
        self.tracks.clear();
        self.map.clear();
        self.placed_by_reckoning.clear();
        self.forget_surfaces();
        self.up.reset();
        self.map_tracking = false;
        self.finding_the_map = false;
        self.turn_lost = false;
        self.bearings = Bearings::default();
        self.stood_on_the_map = false;
        self.frames_off_the_map = 0;
        self.island = 0;
        self.next_island = 1;
        self.was_adrift = false;
        self.bridging = false;
        self.left_in_the_turn = None;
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
        self.together = Together::new(self.lens_within);
        self.measured_again = 0;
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
        self.gyro_rate_change = f64::INFINITY;
        self.gyro_gap_ms = 0.0;
        self.frame_gaps = (0.0, 0.0);
        self.gyro_rate_at_keyframe = Vec3::zero();
        self.gyro_in_use = false;
        self.recent_step = 0.0;
        self.scene_depth_lately = self.scale as f64;
        self.blur_px = 0.0;
        self.looked_sharp = None;
        self.elsewhere_next = 0;
        self.elsewhere_wait = ELSEWHERE_INTERVAL;
        self.circle_next = 0;
        self.circle_wait = CIRCLE_INTERVAL;
        self.home_next = 0;
        self.home_wait = HOME_INTERVAL;
        self.leap_seen = None;
        self.frame_count = 0;
        self.last_max_parallax = 0.0;
    }

    /// Get the current pose.
    pub fn get_pose(&self) -> Pose3D {
        self.as_given(self.shown_pose)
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
        self.metres.told();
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
        self.metres.rescaled(factor);
        self.together.solver.rescaled(factor);
        self.together.so_far.rescaled(factor);
        if (factor - 1.0).abs() < 1e-9 {
            return;
        }
        self.map.rescale(factor);
        self.surfaces.rescale(factor, self.frame_count);
        for point in &mut self.surface_points {
            point.position = point.position.scale(factor);
        }
        self.scene_depth_lately *= factor;
        self.yardstick.rescaled(factor);
        self.recent_step *= factor;
        for anchor in self.anchors.iter_mut().flatten() {
            anchor.moved(|place| place.scale(factor));
            anchor.scaled *= factor;
            anchor.glide.carried(&Mat3::identity(), factor);
            anchor.seen.rescaled(factor);
        }
        if let Some(followed) = &mut self.followed {
            followed.rescaled(factor);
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
            for seen in track.sightings_mut() {
                seen.centre = seen.centre.scale(factor);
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
        self.metres.elsewhere(&Mat3::identity(), 1.0, REJOINED);
        self.map.clear();
        self.placed_by_reckoning.clear();
        self.walk_broken = true;
        self.forget_surfaces();
        self.scene_depth_lately = self.scale as f64;
        self.map_tracking = false;
        self.stood_on_the_map = false;
        self.frames_off_the_map = 0;
        self.island = 0;
        self.next_island = 1;
        self.was_adrift = false;
        self.bridging = false;
        self.left_in_the_turn = None;
        self.anchors_on_one_part();
        for track in &mut self.tracks {
            track.map_point = None;
            track.map_misses = 0;
            track.forget_sightings();
        }
    }
}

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
    fn a_part_walked_onto_without_a_break_is_measured_again_about_where_it_joins() {
        // A walk: two keyframes on the first part of the map, then two on a
        // part begun in a turn the gyroscope bridged, each joined to the one
        // before by following the picture (with `joined` false, not those of
        // the second part).
        let walk = |tracker: &mut Tracker6DoF, joined: bool| {
            tracker.map.forget_keyframes();
            for (frame, x, island) in [(10, 0.0, 0), (40, 0.5, 0), (70, 1.0, 3), (100, 1.5, 3)] {
                tracker.map.remember_keyframe(Keyframe {
                    frame,
                    centre: Vec3::new(x, 0.0, 0.0),
                    island,
                    joined: joined || island == 0,
                    share: 1.0,
                });
            }
            // As a keyframe begun says: nothing has broken the walk since.
            tracker.walk_broken = false;
        };
        let mut tracker = Tracker6DoF::new(640, 480);
        tracker.gyro_in_use = true;
        let before = tracker.place_anchor(Vec3::new(0.0, 0.0, 2.0)).unwrap();
        tracker.island = 3;
        walk(&mut tracker, true);
        let at_the_junction = tracker.place_anchor(Vec3::new(0.5, 0.0, 0.0)).unwrap();
        let further = tracker.place_anchor(Vec3::new(1.5, 0.0, 2.0)).unwrap();
        assert!(tracker.anchor_is_located(before));

        // Measured again a fifth smaller: about the last keyframe on the part
        // before, which stays where it was, and the walk is still whole.
        tracker.rescale_own_part(0.8);
        let (stayed, _, smaller) = tracker.anchor(at_the_junction).unwrap();
        assert!(stayed.sub(&Vec3::new(0.5, 0.0, 0.0)).norm() < 1e-12);
        assert!((smaller - 0.8).abs() < 1e-12);
        // (0.5, 0, 0) + 0.8 (1.0, 0, 2.0)
        let (moved, _, _) = tracker.anchor(further).unwrap();
        assert!(moved.sub(&Vec3::new(1.3, 0.0, 1.6)).norm() < 1e-12);
        let (unmoved, _, unscaled) = tracker.anchor(before).unwrap();
        assert!(unmoved.sub(&Vec3::new(0.0, 0.0, 2.0)).norm() < 1e-12);
        assert_eq!(unscaled, 1.0);
        assert!(!tracker.walk_broken && tracker.anchor_is_located(before));

        // A keyframe of the second part not joined to the one before (the
        // picture was lost on the way): about the world's origin, the walk
        // broken, and what is anchored on the first part a best guess.
        walk(&mut tracker, false);
        tracker.rescale_own_part(1.25);
        let (back, _, _) = tracker.anchor(further).unwrap();
        assert!(back.sub(&Vec3::new(1.625, 0.0, 2.0)).norm() < 1e-12);
        assert!(tracker.walk_broken && !tracker.anchor_is_located(before));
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
