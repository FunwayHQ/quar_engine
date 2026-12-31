//! Tracking: the 6DoF tracker (`Tracker6DoF`, and `Tracker6DoFHandle` for
//! JavaScript) and the pieces it is built from.
//!
//! Connected to the tracker: optical flow on image pyramids, the relative
//! pose solvers (`five_point`, `essential_pure`, `rotation_fit`), the map and
//! the pose fitted to it (`map`, `map_pose`), finding the place again
//! (`describe`, `pnp`), a correction spread along the walk (`pose_graph`),
//! the gyroscope (`gyro`), which way is up (`up`), the floors, table tops and
//! walls (`surfaces`), the accelerometer's measure of metres (`metres`) and
//! output smoothing (`pose_filter`). `homography` serves the QR codes and the
//! image targets.

mod describe;
pub mod essential_pure;
pub mod five_point;
pub mod gyro;
pub mod homography;
pub mod linalg;
mod map;
pub(crate) mod map_pose;
pub mod metres;
mod optical_flow;
pub mod pnp;
pub mod pose_filter;
mod pose_graph;
mod pyramid;
mod reading_clock;
pub mod rotation_fit;
mod surfaces;
mod track;
mod tracker_6dof;
mod types;
mod up;
mod window;

pub use five_point::{compute_essential_5pt, compute_essential_5pt_ransac, FivePointResult};
pub use homography::{
    apply_homography, compute_homography, compute_homography_ransac, pose_from_planar_homography,
    project_corners,
};
pub use optical_flow::LucasKanadeTracker;
pub use pyramid::{build_pyramid, GrayImage};
pub use surfaces::{Landing, Surface};
pub use tracker_6dof::{FrameReport, Tracker6DoF, Tracker6DoFConfig};
pub use types::{Point2, Pose3D, TrackResult, TrackerConfig};
pub use up::UpSource;

use wasm_bindgen::prelude::*;

/// Opaque handle to a 6DoF tracker instance.
#[wasm_bindgen]
pub struct Tracker6DoFHandle {
    tracker: Tracker6DoF,
}

#[wasm_bindgen]
impl Tracker6DoFHandle {
    /// Create a new 6DoF tracker for frames of this size. Throws for a size
    /// of nothing, as a video's is until its first frame has come.
    #[wasm_bindgen(constructor)]
    pub fn new(width: u32, height: u32) -> Result<Tracker6DoFHandle, JsError> {
        if width == 0 || height == 0 {
            return Err(JsError::new(
                "A tracker is made for frames of a size: wait until the video has one (its loadedmetadata event).",
            ));
        }
        Ok(Tracker6DoFHandle {
            tracker: Tracker6DoF::new(width, height),
        })
    }

    /// Process a frame and return the 6DoF pose `{ rotation: [x, y, z, w],
    /// translation: [x, y, z] }`: the camera's orientation and position in
    /// the world (camera-to-world), in the frame of the first camera with
    /// X right, Y down, Z forward.
    ///
    /// Null for a frame whose bytes are fewer than its size asks for. A
    /// frame of another size than the ones before (a phone turned on its
    /// side) begins tracking again.
    #[wasm_bindgen]
    pub fn process_frame(&mut self, rgba: &[u8], width: u32, height: u32) -> JsValue {
        match self.tracker.process_frame(rgba, width, height) {
            Some(pose) => serde_wasm_bindgen::to_value(&pose).unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }

    /// Reset the tracker.
    #[wasm_bindgen]
    pub fn reset(&mut self) {
        self.tracker.reset();
    }

    /// Get the number of tracked points.
    #[wasm_bindgen]
    pub fn tracked_points(&self) -> usize {
        self.tracker.tracked_point_count()
    }

    /// Get the current pose as JSON.
    #[wasm_bindgen]
    pub fn get_pose(&self) -> JsValue {
        serde_wasm_bindgen::to_value(&self.tracker.get_pose()).unwrap_or(JsValue::NULL)
    }

    /// Process a frame, saying when the camera captured it: milliseconds on
    /// the page's clock (`performance.now()`), which is what
    /// `requestVideoFrameCallback` reports as a frame's `captureTime`. Same
    /// result as `process_frame`, plus: the time lets gyroscope readings
    /// given to `push_rotation_rate` be lined up with the picture.
    #[wasm_bindgen]
    pub fn process_frame_at(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
        time_ms: f64,
    ) -> JsValue {
        match self.tracker.process_frame_at(rgba, width, height, time_ms) {
            Some(pose) => serde_wasm_bindgen::to_value(&pose).unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }

    /// Give the tracker a gyroscope reading exactly as the browser reports
    /// it in a `devicemotion` event: `event.timeStamp`, then
    /// `event.rotationRate.alpha`, `.beta`, `.gamma` (degrees per second),
    /// then `screen.orientation.angle`.
    ///
    /// Do not convert or reorder anything. Browsers disagree about which
    /// axis each rate belongs to (two orders are in use), and
    /// devices about how late a camera frame is stamped, so the tracker
    /// works both out itself by weighing every way of reading the gyroscope
    /// against the picture, and uses it only once one of them clearly
    /// explains how the picture's points have moved. Frames must be given
    /// with `process_frame_at` for this to work.
    #[wasm_bindgen]
    pub fn push_rotation_rate(
        &mut self,
        time_ms: f64,
        alpha: f64,
        beta: f64,
        gamma: f64,
        screen_angle: f64,
    ) {
        self.tracker
            .push_rotation_rate(time_ms, alpha, beta, gamma, screen_angle);
    }

    /// Give the tracker an accelerometer reading exactly as the browser
    /// reports it in a `devicemotion` event: `event.timeStamp`, then
    /// `event.acceleration.x`, `.y`, `.z`, then
    /// `event.accelerationIncludingGravity.x`, `.y`, `.z` (metres per second
    /// squared; pass `NaN` for any the browser gives as null), then
    /// `screen.orientation.angle`.
    ///
    /// Do not convert anything: browsers disagree about the readings' sign
    /// (WebKit gives the opposite of the standard). From them and the
    /// picture together the tracker finds how long a unit of its world is,
    /// and once that is known to within 5% it puts the world in metres
    /// (`units()`). That takes the phone being moved, side to side say, for
    /// some seconds. From then on they hold the world at that size, and
    /// carry the camera on where the picture is lost for a moment. Frames
    /// must be given with `process_frame_at`.
    #[wasm_bindgen]
    #[allow(clippy::too_many_arguments)]
    pub fn push_acceleration(
        &mut self,
        time_ms: f64,
        x: f64,
        y: f64,
        z: f64,
        gx: f64,
        gy: f64,
        gz: f64,
        screen_angle: f64,
    ) {
        self.tracker
            .push_acceleration(time_ms, [x, y, z], [gx, gy, gz], screen_angle);
    }

    /// What the world's units are: "assumed" (the tracker's own: the
    /// typical scene point is `get_scale()` units away) or "metres" (once
    /// measured with the accelerometer; `get_scale()` is then that distance
    /// in metres).
    #[wasm_bindgen]
    pub fn units(&self) -> String {
        self.tracker.units().name().to_string()
    }

    /// While the world is not in metres: what the measure is waiting for.
    /// "readings" (no accelerometer readings, or they reach the engine more
    /// than a tenth of a second apart), "times" (frames come without their
    /// capture time), "motion" (the phone has to be moved, side to side say,
    /// with something near enough in view for the picture to show it: no map
    /// has formed yet, or the phone is held still), or "tracking" (the pose
    /// is held back or lost). Empty while the measure is being taken, and
    /// once the world is in metres.
    #[wasm_bindgen]
    pub fn metres_waiting_for(&self) -> String {
        self.tracker.metres_waiting_for().name().to_string()
    }

    /// How far the measure of metres has come: 0 to 1 (1 once the world is
    /// in metres).
    #[wasm_bindgen]
    pub fn metres_progress(&self) -> f64 {
        self.tracker.metres_progress()
    }

    /// Metres per unit of the world, by the accelerometer so far: before the
    /// world is put in metres, the factor it would be multiplied by; after,
    /// close to 1 for as long as the map keeps its scale. NaN until it is
    /// known to within a half (`frame_report().metres_doubt` says how well).
    #[wasm_bindgen]
    pub fn metres_per_unit(&self) -> f64 {
        self.tracker.metres_per_unit().unwrap_or(f64::NAN)
    }

    /// Where the accelerometer has been found to sit from the camera,
    /// `[x, y, z]` in metres in the camera's axes (X right, Y down, Z
    /// ahead): its swing about the camera as the phone turns is taken out of
    /// the measure. It shows only as the phone is turned; until then it is
    /// next to `[0, 0, 0]`.
    #[wasm_bindgen]
    pub fn metres_lever(&self) -> Vec<f64> {
        self.tracker.metres_lever().to_array().to_vec()
    }

    /// How many times, since the world was put in metres, the part of the
    /// map the camera was on had come away from metres and was measured
    /// again (see `frame_report().metres_again`).
    #[wasm_bindgen]
    pub fn metres_measured_again(&self) -> u32 {
        self.tracker.metres_measured_again()
    }

    /// What the tracker made of the frame last processed, for looking inside
    /// it: `{ mode, new_keyframe, matches, turn_inliers, travel_inliers,
    /// parallax_deg, travel_share, gyro_gap_deg, gyro_used, gyro_evidence,
    /// map_points, map_refound, map_size, map_reseated, map_parted,
    /// relocalized, reckoned, metres_doubt, metres_slipped, metres_applied,
    /// metres_again, spread_over }`.
    ///
    /// `mode` is how the frame was explained relative to the keyframe:
    /// "first", "turned" (the camera only turned since the keyframe),
    /// "travelled", "held" (the estimate had the camera leap further than a
    /// hand can move it in one frame: the position was kept), "unmatched"
    /// (orientation carried forward, position kept) or "restarted" (new
    /// points were detected). `map_points` is how many mapped points the
    /// pose rests on (0: it was worked out from the keyframe alone),
    /// `map_refound` how many lost map points were found again in this
    /// frame, `map_size` how many points the map holds. `map_reseated` is
    /// how many followed points had slipped off their map points (in a
    /// picture smeared by a jolt) and were put back on them in this frame,
    /// `map_parted` how many were parted from them instead. `gyro_evidence` is
    /// "matches" if the gyroscope was weighed against this frame's matches
    /// with the keyframe, "" if not (the phone had hardly turned since the
    /// keyframe, or the frame came without a time). `relocalized` is true
    /// when the tracker recognised its map in this picture and took its
    /// place from it, after the picture was lost or the pose came adrift.
    /// `reckoned` is true when the picture did not say where the camera is
    /// in this frame (it was lost, or could be read in more than one way)
    /// and the accelerometer did. `metres_doubt` is how far off
    /// `metres_per_unit()` may be (a share, one standard deviation; 0 while
    /// nothing is known). `metres_slipped` is the factor by which what is in
    /// view was made larger in this frame where its size had slipped against
    /// what was mapped before (0 otherwise). It is put right along the walk,
    /// from where it slipped: the camera's place changes with it, the
    /// world's units stay, and what is anchored keeps its size and glides to
    /// its place, so a page that anchors what it places has nothing to do.
    /// `metres_applied` is the factor every position was multiplied by, about
    /// the world's origin, when the world was put in metres in this frame
    /// (0 otherwise). Once in metres, the part of the map the camera is on
    /// goes on being measured, and where all of it proves to be off it is
    /// made larger or smaller the same way (about the place where the
    /// tracker walked onto it from another part, where it did so without a
    /// break, so that the two stay joined): `metres_applied` is then that
    /// factor too, `metres_again` is true, and the rest of the map (other
    /// parts, seen apart from this one) is left as it was. Either way, what
    /// was anchored there grows with it (`anchor_pose(id).scale`), nothing
    /// moves in the picture, and a page multiplies what it keeps in the
    /// world's units by the factor. `spread_over` is, in a frame in which
    /// the tracker came back to a part of its map it had left and took out
    /// the drift of the walk since, how many keyframes of that walk the
    /// correction was spread over: what was mapped and anchored early in it
    /// moved by little, what was mapped lately by the whole correction (0
    /// otherwise, also where the correction moved it all in one piece).
    #[wasm_bindgen]
    pub fn frame_report(&self) -> JsValue {
        serde_wasm_bindgen::to_value(&self.tracker.frame_report()).unwrap_or(JsValue::NULL)
    }

    /// Whether the gyroscope is in use: "none" (no readings), "checking"
    /// (being weighed against the picture; this takes a third of a second
    /// or so of the phone turning by a degree or more), "used", or
    /// "rejected" (no way of reading it explains the picture, and it is
    /// left out).
    #[wasm_bindgen]
    pub fn gyro_status(&self) -> String {
        self.tracker.gyro_status().name().to_string()
    }

    /// While the gyroscope is being checked (or has been left out): what
    /// the check has mostly been waiting for in the last ten frames or so.
    /// "turning" (the phone has to turn by a degree or more: that is what
    /// tells one way of reading the gyroscope from another), "readings"
    /// (the gyroscope's readings reach the engine too far apart, more than
    /// a tenth of a second, for the turn between two frames to be followed;
    /// a page too busy to be handed them shows this), "matches" (too few
    /// points in view), "times" (frames are given without their capture
    /// time: use `process_frame_at`). Empty when frames are being weighed,
    /// and when the gyroscope is in use or absent.
    #[wasm_bindgen]
    pub fn gyro_waiting_for(&self) -> String {
        self.tracker.gyro_waiting_for().to_string()
    }

    /// Share of the picture's matches that the gyroscope has explained of
    /// late, under the best way found of reading it: 1 is all of them.
    #[wasm_bindgen]
    pub fn gyro_agreement(&self) -> f64 {
        self.tracker.gyro_agreement()
    }

    /// Once the gyroscope is in use: how many milliseconds after the motion
    /// it shows a camera frame is stamped. NaN before that.
    #[wasm_bindgen]
    pub fn gyro_delay_ms(&self) -> f64 {
        self.tracker
            .gyro_reading()
            .map(|(_, delay)| delay)
            .unwrap_or(f64::NAN)
    }

    /// Once the gyroscope is in use: the order in which this browser names
    /// its axes, "standard" or "webkit". Empty before that.
    #[wasm_bindgen]
    pub fn gyro_axis_order(&self) -> String {
        self.tracker
            .gyro_reading()
            .map(|(order, _)| order.name().to_string())
            .unwrap_or_default()
    }

    /// Tell the tracker how this device's gyroscope was read the last time:
    /// what `gyro_axis_order()` ("standard" or "webkit") and
    /// `gyro_delay_ms()` gave once it was in use, kept by the page from an
    /// earlier session on the same device and browser.
    ///
    /// The gyroscope is then used from the first frame instead of after the
    /// second or so the check takes, and that second is when it matters
    /// most: until the gyroscope is in use, a camera carried past a floor
    /// takes its own travel for turning. The reading stays on trial like any
    /// other, and is dropped if the picture comes to contradict it. Call it
    /// before the first reading is given. Returns false, changing nothing,
    /// for an axis order that is neither of the two or a delay outside
    /// -20..150.
    #[wasm_bindgen]
    pub fn set_gyro_reading(&mut self, axis_order: &str, delay_ms: f64) -> bool {
        let order = match axis_order {
            "standard" => gyro::AxisOrder::Standard,
            "webkit" => gyro::AxisOrder::WebKit,
            _ => return false,
        };
        self.tracker.believe_gyro_reading(order, delay_ms)
    }

    /// Field of view the tracker assumes along the longer side of the
    /// frame, in degrees. 70 unless set.
    #[wasm_bindgen]
    pub fn get_field_of_view(&self) -> f64 {
        self.tracker.get_field_of_view()
    }

    /// Let the tracker find how wide the camera sees by itself, from the
    /// picture and the gyroscope, starting from what it was told, which may
    /// be wrong by `within` (a share of the focal length: 0.05 for a guess,
    /// or what `lens_doubt` said when it was found; 0 leaves it as told, and
    /// so does not calling this). It is found while tracking goes on: draw
    /// through `get_field_of_view` as it is after each frame. Tracking
    /// restarts.
    #[wasm_bindgen]
    pub fn set_finding_the_lens(&mut self, within: f64) {
        self.tracker.set_finding_the_lens(within);
    }

    /// How far `get_field_of_view` may be wrong, once the tracker has found
    /// it (a share of the focal length); NaN until then, which takes some
    /// seconds of moving about. Keep the two, and tell them to the next
    /// tracker on this device (`set_field_of_view`, `set_finding_the_lens`).
    #[wasm_bindgen]
    pub fn lens_doubt(&self) -> f64 {
        self.tracker.lens_doubt().unwrap_or(f64::NAN)
    }

    /// Tell the tracker the camera's field of view along the longer side of
    /// the frame, in degrees. Returns false, changing nothing, for a value
    /// outside 10..170. Worth getting right: a camera 10 degrees wider than
    /// assumed makes the pose several times shakier. Tracking restarts.
    #[wasm_bindgen]
    pub fn set_field_of_view(&mut self, degrees: f64) -> bool {
        self.tracker.set_field_of_view(degrees)
    }

    /// Set calibrated camera intrinsics, in pixels of the frames passed to
    /// `process_frame`: focal lengths and principal point. Returns false,
    /// changing nothing, for values that are not finite or focal lengths
    /// that are not positive. Tracking restarts.
    #[wasm_bindgen]
    pub fn set_intrinsics(&mut self, fx: f64, fy: f64, cx: f64, cy: f64) -> bool {
        self.tracker.set_intrinsics(fx, fy, cx, cy)
    }

    /// By how many degrees clockwise the frames come turned against the first
    /// one: 0, or 90, 180 or 270 once the phone has been turned on its side
    /// (or from one side to the other) and the browser gives its pictures
    /// upright for that. The world stays as it is, and the pose, the hit tests
    /// and the field of view are those of the frames as they are given.
    pub fn frames_turned(&self) -> u32 {
        self.tracker.frames_turned()
    }

    /// How strongly reported poses are smoothed: 0 (off) to 1 (heaviest).
    #[wasm_bindgen]
    pub fn get_smoothing(&self) -> f32 {
        self.tracker.get_smoothing()
    }

    /// Set how strongly reported poses are smoothed: 0 turns smoothing off,
    /// 1 is the heaviest. The filter smooths hard while the camera is nearly
    /// still and lightly while it moves, so that virtual objects stop
    /// shaking without trailing behind the picture. Off (0) by default: on
    /// recordings from a phone every strength made virtual objects slide
    /// more against the picture.
    #[wasm_bindgen]
    pub fn set_smoothing(&mut self, strength: f32) {
        self.tracker.set_smoothing(strength);
    }

    /// Get the translation scale: the distance (world units) from the camera
    /// to the typical tracked scene point. Assumed unless `units()` is
    /// "metres", when it is that distance as measured, in metres.
    #[wasm_bindgen]
    pub fn get_scale(&self) -> f32 {
        self.tracker.get_scale()
    }

    /// Set the translation scale: how far (world units) the scene is from
    /// the camera. A single camera cannot measure absolute distance;
    /// translation is reported relative to this. Default 1.5.
    ///
    /// Changing it while tracking rescales the world about its origin: the
    /// camera's position and every map point move with it, so anything
    /// placed by position has to be rescaled the same way. With the
    /// accelerometer's readings given, the tracker measures the scale and
    /// puts the world in metres itself: a scale set before that is a guess
    /// it replaces, one set after it takes the world out of metres until
    /// tracking starts afresh.
    #[wasm_bindgen]
    pub fn set_scale(&mut self, scale: f32) {
        self.tracker.set_scale(scale);
    }

    /// Median parallax in degrees between the keyframe and the current view
    /// (near zero while the camera only rotates).
    #[wasm_bindgen]
    pub fn get_last_parallax(&self) -> f64 {
        self.tracker.get_last_parallax()
    }

    // ==================== The map ====================

    /// How many points the map holds: points that were seen from two places
    /// far enough apart to be placed in the world. The pose is taken from
    /// them once enough are in view.
    #[wasm_bindgen]
    pub fn map_point_count(&self) -> usize {
        self.tracker.map_point_count()
    }

    /// The map's points as a flat array [x1, y1, z1, x2, y2, z2, ...], each
    /// once, in world coordinates (the frame the pose is given in: computer
    /// vision axes, origin where the camera started), including points that
    /// are not in view at the moment.
    #[wasm_bindgen]
    pub fn get_map_points(&self) -> Vec<f64> {
        self.tracker.get_map_points()
    }

    /// The same for the points whose place is known well: those seen from
    /// two places far enough apart (their sight lines three degrees apart or
    /// more) that their distance is not a rough guess. A point is first
    /// placed at half that, to have something to steer by, and placed again
    /// as the camera travels on; on recordings, points placed at under three
    /// degrees lay two to four times further from the surface they belong to
    /// than the rest. This is the array to measure surfaces by.
    #[wasm_bindgen]
    pub fn get_settled_map_points(&self) -> Vec<f64> {
        self.tracker.get_settled_map_points()
    }

    /// Empty the map. The pose is then worked out from the keyframe alone
    /// until a new map has formed.
    #[wasm_bindgen]
    pub fn clear_map_points(&mut self) {
        self.tracker.clear_map_points();
    }

    /// Give the tracker a reading of the orientation sensor exactly as the
    /// browser reports it (`deviceorientation`): the event's time in
    /// milliseconds, `alpha`, `beta` and `gamma` in degrees (NaN for one
    /// the browser gives as null), and the screen's angle in degrees
    /// (`screen.orientation.angle`). Nothing is to be converted in
    /// JavaScript. This is how the tracker learns which way is up, which is
    /// what tells a floor from a wall (see `get_up`), and how far the phone
    /// turned while the page stood still, where the gyroscope's readings of
    /// that time are lost.
    #[wasm_bindgen]
    pub fn push_orientation(
        &mut self,
        time_ms: f64,
        alpha: f64,
        beta: f64,
        gamma: f64,
        screen_angle: f64,
    ) {
        self.tracker
            .push_orientation(time_ms, alpha, beta, gamma, screen_angle);
    }

    /// Say which way is up in the tracker's world (the first camera's
    /// frame: X right, Y down, Z forward), for a page that knows and has no
    /// orientation sensor to pass on. It holds until `reset()`. Returns
    /// false, changing nothing, for a direction that is not one.
    #[wasm_bindgen]
    pub fn set_up(&mut self, x: f64, y: f64, z: f64) -> bool {
        self.tracker.set_up(x, y, z)
    }

    /// The direction opposite to gravity in the tracker's world, `[x, y,
    /// z]`, a unit vector. See `up_source` for where it comes from.
    #[wasm_bindgen]
    pub fn get_up(&self) -> Vec<f64> {
        self.tracker.up().to_array().to_vec()
    }

    /// Where `get_up` comes from: "sensor" (the orientation readings given
    /// to `push_orientation`, put together over the last seconds), "told"
    /// (`set_up`), or "assumed" (neither yet: up is taken to be the top of
    /// the first picture).
    #[wasm_bindgen]
    pub fn up_source(&self) -> String {
        self.tracker.up_source().name().to_string()
    }

    /// The flat parts of the scene found in the map so far, as an array of
    /// `{ id, upright, floor, centre, normal, outline, area, points,
    /// thickness, changed, took_over }`.
    ///
    /// `upright` is false for a level surface (a floor, a table top) and
    /// true for an upright one (a wall, the front of a cabinet); surfaces
    /// at other tilts are not reported. `floor` marks the lowest level
    /// surface that lies well below the camera. `centre` and `normal` are
    /// `[x, y, z]` in world coordinates, the normal a unit vector pointing
    /// to the side the surface was seen from. `outline` is the hull of the
    /// surface's points as a flat array `[x1, y1, z1, x2, ...]`, in order
    /// round it, and `area` what it encloses. `points` is how many mapped
    /// points the surface rests on, and `thickness` how far from its plane
    /// a point may lie to belong to it (three times how far its own points
    /// lie from it: a measure of how flat the map has it). `changed` is the
    /// number of the frame in which it last changed, and `took_over` the
    /// ids of surfaces that turned out to be part of this one at the latest
    /// look.
    ///
    /// The map is looked over five times a second or so. A surface keeps
    /// its `id` for as long as it lasts, and ids are not used twice. A
    /// surface shows only where the tracker has points on it and the camera
    /// has travelled a little while seeing it: a bare wall is not found.
    #[wasm_bindgen]
    pub fn surfaces(&self) -> JsValue {
        let all: Vec<SurfaceInfo> = self
            .tracker
            .surfaces()
            .iter()
            .map(SurfaceInfo::of)
            .collect();
        serde_wasm_bindgen::to_value(&all).unwrap_or(JsValue::NULL)
    }

    /// How many surfaces `surfaces()` would give.
    #[wasm_bindgen]
    pub fn surface_count(&self) -> usize {
        self.tracker.surfaces().len()
    }

    /// What the line of sight through a point of the picture lands on, for
    /// the pose last returned: `x` and `y` in pixels of the frames given to
    /// `process_frame`. Returns `{ kind, surface, position, normal,
    /// distance, upright, points }` or null.
    ///
    /// `kind` is "surface" (the line meets a surface within its outline;
    /// `surface` is its id), "points" (it comes down among mapped points
    /// that lie level together but are too few to be a surface yet;
    /// `surface` is null) or "beyond" (it meets the plane of a surface
    /// outside its outline: a floor is taken to go on, a wall for a little
    /// way, anything else only by a hand's width). `position` is where it
    /// lands and `normal` which way the surface faces there, both `[x, y,
    /// z]` in world coordinates; `distance` is how far along the line that
    /// is; `points` how many mapped points say so.
    #[wasm_bindgen]
    pub fn hit_test(&self, x: f64, y: f64) -> JsValue {
        Self::landing_value(self.tracker.landing_at(x, y))
    }

    /// As `hit_test`, for a line of sight given in world coordinates: where
    /// it starts and which way it runs.
    #[wasm_bindgen]
    pub fn hit_test_ray(&self, ox: f64, oy: f64, oz: f64, dx: f64, dy: f64, dz: f64) -> JsValue {
        Self::landing_value(self.tracker.landing_of(
            &linalg::Vec3::new(ox, oy, oz),
            &linalg::Vec3::new(dx, dy, dz),
        ))
    }

    /// Ask for a place of the world to be kept where it is: `x`, `y`, `z`
    /// in world coordinates, as `hit_test` gives a landing's `position`.
    /// Returns the anchor's number (undefined for a position that is not
    /// one).
    ///
    /// Put what you place on anchors, and read each anchor's pose again
    /// every frame (`anchor_pose`). The tracker revises its own past: when
    /// it finds its way back to a part of its map that it had drifted away
    /// from, what it mapped in between is moved by the drift that is taken
    /// out, and an anchor placed in between moves with it, so that what
    /// stands on it stays on the scene. Anchors last until they are removed
    /// or tracking starts afresh (`reset`, a new field of view); a number
    /// is not given out twice.
    #[wasm_bindgen]
    pub fn place_anchor(&mut self, x: f64, y: f64, z: f64) -> Option<u32> {
        self.tracker.place_anchor(linalg::Vec3::new(x, y, z))
    }

    /// Where an anchor is now: `{ position: [x, y, z], rotation: [x, y, z,
    /// w], scale, located }` in world coordinates, or null for a number
    /// that is not in use. `rotation` is how the world has been turned under
    /// the anchor since it was placed (none, as a rule: `[0, 0, 0, 1]`);
    /// turn what stands on it by the same. `scale` is how many times larger
    /// the world has been made under it since (1 as a rule; the tracker
    /// putting its world in metres changes it): make what stands on it as
    /// many times larger, and it keeps its size on the scene. `located` is
    /// false while the tracker stands on a part of its map that it has not
    /// tied to the part the anchor lies on (after a swing of the arm that
    /// smeared the picture, say): the position is then its best guess, and
    /// is put right when the anchor's own part is seen again.
    ///
    /// When the tracker corrects itself, an anchor in view glides to where
    /// it belongs over half a second (`set_anchor_easing`), rather than
    /// step there in one frame, and this is where it is on the way.
    #[wasm_bindgen]
    pub fn anchor_pose(&self, id: u32) -> JsValue {
        match self.tracker.anchor_shown(id) {
            Some((position, turned, scaled)) => {
                let q = linalg::rotation_matrix_to_quaternion(&turned);
                serde_wasm_bindgen::to_value(&AnchorInfo {
                    position: position.to_array(),
                    rotation: [q[0] as f64, q[1] as f64, q[2] as f64, q[3] as f64],
                    scale: scaled,
                    located: self.tracker.anchor_is_located(id),
                })
                .unwrap_or(JsValue::NULL)
            }
            None => JsValue::NULL,
        }
    }

    /// How long an anchor takes to glide to its place after a correction, in
    /// seconds.
    #[wasm_bindgen]
    pub fn get_anchor_easing(&self) -> f64 {
        self.tracker.anchor_easing()
    }

    /// Set how long an anchor takes to glide to its place after the tracker
    /// has corrected itself, in seconds: 0.5 unless set, 0 to have it step
    /// there at once.
    #[wasm_bindgen]
    pub fn set_anchor_easing(&mut self, seconds: f64) {
        self.tracker.set_anchor_easing(seconds);
    }

    /// Let an anchor go. Returns whether there was one of that number.
    #[wasm_bindgen]
    pub fn remove_anchor(&mut self, id: u32) -> bool {
        self.tracker.remove_anchor(id)
    }

    /// How many anchors are being kept.
    #[wasm_bindgen]
    pub fn anchor_count(&self) -> usize {
        self.tracker.anchor_count()
    }

    fn landing_value(landing: Option<Landing>) -> JsValue {
        use serde::Serialize;
        match landing {
            Some(landing) => LandingInfo {
                kind: landing.kind,
                surface: landing.surface,
                position: landing.position.to_array(),
                normal: landing.normal.to_array(),
                distance: landing.distance,
                upright: landing.upright,
                points: landing.points,
            }
            // A landing on no surface says `surface: null`, not a missing
            // property.
            .serialize(&serde_wasm_bindgen::Serializer::new().serialize_missing_as_null(true))
            .unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }
}

/// An anchor as JavaScript is given it.
#[derive(serde::Serialize)]
struct AnchorInfo {
    position: [f64; 3],
    rotation: [f64; 4],
    scale: f64,
    located: bool,
}

/// A surface as JavaScript is given it.
#[derive(serde::Serialize)]
struct SurfaceInfo {
    id: u32,
    upright: bool,
    floor: bool,
    centre: [f64; 3],
    normal: [f64; 3],
    outline: Vec<f64>,
    area: f64,
    points: u32,
    thickness: f64,
    changed: u32,
    took_over: Vec<u32>,
}

impl SurfaceInfo {
    fn of(surface: &Surface) -> Self {
        Self {
            id: surface.id,
            upright: surface.upright,
            floor: surface.floor,
            centre: surface.centre.to_array(),
            normal: surface.normal.to_array(),
            outline: surface
                .outline
                .iter()
                .flat_map(|corner| corner.to_array())
                .collect(),
            area: surface.area,
            points: surface.points,
            thickness: surface.thickness,
            changed: surface.changed,
            took_over: surface.took_over.clone(),
        }
    }
}

/// What a line of sight lands on, as JavaScript is given it.
#[derive(serde::Serialize)]
struct LandingInfo {
    kind: &'static str,
    surface: Option<u32>,
    position: [f64; 3],
    normal: [f64; 3],
    distance: f64,
    upright: bool,
    points: u32,
}

impl Default for Tracker6DoFHandle {
    fn default() -> Self {
        Self {
            tracker: Tracker6DoF::new(640, 480),
        }
    }
}
