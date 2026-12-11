//! End-to-end ground-truth tests for `Tracker6DoF`.
//!
//! A synthetic 3D scene is rendered along a known camera path and the frames
//! are fed to the tracker exactly as a demo would feed camera frames. The
//! returned poses are then compared with the path that produced the images.
//!
//! The renderer uses the same intrinsics the tracker assumes, so a failure
//! here is a tracking failure, not a calibration mismatch.
//!
//! The pose contract under test: `rotation` / `translation` are the camera's
//! orientation and position in the world (camera-to-world), expressed in the
//! frame of the first camera (X right, Y down, Z forward). Translation from a
//! single camera has no absolute scale, so only its direction and
//! consistency are checked, never its length in metres.
//!
//! `cargo test --release --test tracker_ground_truth -- --ignored --nocapture report`
//! prints the measured numbers for every path.

mod common;

use common::*;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::{Pose3D, Tracker6DoF};

const WIDTH: u32 = 320;
const HEIGHT: u32 = 240;
/// Frames per scenario. At 30 fps this is under a second of motion.
const FRAMES: usize = 25;

/// A camera path: pose `(R_wc, centre)` as a function of progress 0..=1.
type Path = fn(f64) -> (Mat3, Vec3);

struct Run {
    /// Pose returned for every frame.
    poses: Vec<Pose3D>,
    /// True camera pose for every frame.
    truth: Vec<(Mat3, Vec3)>,
    intrinsics: Intrinsics,
}

impl Run {
    fn last(&self) -> &Pose3D {
        self.poses.last().expect("at least one frame")
    }

    fn rotation(&self, frame: usize) -> Mat3 {
        quaternion_to_matrix(&self.poses[frame].rotation)
    }

    fn position(&self, frame: usize) -> Vec3 {
        let t = self.poses[frame].translation;
        Vec3::new(t[0] as f64, t[1] as f64, t[2] as f64)
    }

    /// How far (degrees) the returned orientation is from the identity.
    fn rotation_magnitude_deg(&self, frame: usize) -> f64 {
        rotation_angle_deg(&Mat3::identity(), &self.rotation(frame))
    }

    /// Largest distance of the returned position from the origin.
    fn max_displacement(&self) -> f64 {
        (0..self.poses.len())
            .map(|i| self.position(i).norm())
            .fold(0.0, f64::max)
    }

    /// Worst on-screen error (pixels) of a virtual object 4 m in front of the
    /// start pose, when the returned pose is used as the camera's
    /// orientation and position in the world. This is what a viewer sees as
    /// the object sliding away from where it was placed.
    fn max_anchor_drift_px(&self) -> f64 {
        let anchor = Vec3::new(0.0, 0.0, 4.0);
        let mut worst: f64 = 0.0;
        for (i, (r_true, c_true)) in self.truth.iter().enumerate() {
            let (u0, v0) = project(&self.intrinsics, r_true, c_true, &anchor);
            let (u1, v1) = project(
                &self.intrinsics,
                &self.rotation(i),
                &self.position(i),
                &anchor,
            );
            worst = worst.max(((u1 - u0).powi(2) + (v1 - v0).powi(2)).sqrt());
        }
        worst
    }
}

/// Runs the tracker along `path` and returns its unsmoothed estimates: these
/// tests are about what the tracker measures, not about how it is presented.
fn run(path: Path) -> Run {
    run_smoothed(path, 0.0)
}

/// Runs the tracker along `path` with the given output smoothing strength.
fn run_smoothed(path: Path, smoothing: f32) -> Run {
    run_with(
        path,
        smoothing,
        Intrinsics::tracker_default(WIDTH, HEIGHT),
        None,
    )
}

/// Runs the tracker on frames taken by a camera with a `true_fov` degree
/// field of view. `told_fov` is what the tracker is told about it, if anything.
fn run_with_lens(path: Path, true_fov: f64, told_fov: Option<f64>) -> Run {
    let lens = Intrinsics::with_field_of_view(WIDTH, HEIGHT, true_fov);
    run_with(path, 0.0, lens, told_fov)
}

fn run_with(path: Path, smoothing: f32, intrinsics: Intrinsics, told_fov: Option<f64>) -> Run {
    let scene = Scene::new(7, 90);
    let mut noise = Rng::new(1234);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    tracker.set_smoothing(smoothing);
    if let Some(degrees) = told_fov {
        assert!(tracker.set_field_of_view(degrees));
    }

    let mut out = Run {
        poses: Vec::new(),
        truth: Vec::new(),
        intrinsics,
    };
    for i in 0..FRAMES {
        let progress = i as f64 / (FRAMES - 1) as f64;
        let (r_wc, centre) = path(progress);
        let frame = render(
            &scene,
            &intrinsics,
            WIDTH as usize,
            HEIGHT as usize,
            &r_wc,
            &centre,
            9.0,
            1.5,
            &mut noise,
        );
        let pose = tracker
            .process_frame(&frame, WIDTH, HEIGHT)
            .expect("the tracker returns a pose for every frame");
        out.poses.push(pose);
        out.truth.push((r_wc, centre));
    }
    out
}

// ----- camera paths -------------------------------------------------------

fn path_static(_: f64) -> (Mat3, Vec3) {
    (Mat3::identity(), Vec3::zero())
}
fn path_pan_right(s: f64) -> (Mat3, Vec3) {
    (rot_y((6.0 * s).to_radians()), Vec3::zero())
}
fn path_tilt_up(s: f64) -> (Mat3, Vec3) {
    (rot_x((5.0 * s).to_radians()), Vec3::zero())
}
fn path_roll(s: f64) -> (Mat3, Vec3) {
    (rot_z((8.0 * s).to_radians()), Vec3::zero())
}
fn path_move_right(s: f64) -> (Mat3, Vec3) {
    (Mat3::identity(), Vec3::new(0.25 * s, 0.0, 0.0))
}
fn path_out_and_back(s: f64) -> (Mat3, Vec3) {
    (
        Mat3::identity(),
        Vec3::new(0.2 * (std::f64::consts::PI * s).sin(), 0.0, 0.0),
    )
}
fn path_pan_tilt_roll(s: f64) -> (Mat3, Vec3) {
    // Rotation about a changing axis: the order in which the per-frame
    // rotations are combined matters here, unlike for a single-axis sweep.
    let r = rot_y((6.0 * s).to_radians())
        .mul(&rot_x((4.0 * s * s).to_radians()))
        .mul(&rot_z((5.0 * s).to_radians()));
    (r, Vec3::zero())
}
fn path_pan_and_move(s: f64) -> (Mat3, Vec3) {
    (rot_y((5.0 * s).to_radians()), Vec3::new(0.2 * s, 0.0, 0.0))
}

// ===========================================================================
// Motion is registered with the right size, about/along the right axis
// ===========================================================================

#[test]
fn static_camera_does_not_drift() {
    let run = run(path_static);
    for i in 0..FRAMES {
        assert!(
            run.rotation_magnitude_deg(i) < 0.1,
            "frame {i}: rotation drifted"
        );
        assert!(run.position(i).norm() < 0.01, "frame {i}: position drifted");
    }
}

#[test]
fn pan_is_tracked_with_the_right_magnitude_and_axis() {
    let run = run(path_pan_right);

    let angle = run.rotation_magnitude_deg(FRAMES - 1);
    assert!((angle - 6.0).abs() < 0.6, "6° pan measured as {angle:.2}°");

    // The rotation must be about the vertical (Y) axis.
    let r = run.rotation(FRAMES - 1);
    let axis = Vec3::new(
        r.data[2][1] - r.data[1][2],
        r.data[0][2] - r.data[2][0],
        r.data[1][0] - r.data[0][1],
    )
    .normalize();
    assert!(
        axis.y.abs() > 0.99,
        "pan reported about axis ({:.2}, {:.2}, {:.2})",
        axis.x,
        axis.y,
        axis.z
    );

    // Pure rotation must not be mistaken for travel.
    assert!(
        run.max_displacement() < 0.02,
        "pan produced a displacement of {}",
        run.max_displacement()
    );
}

#[test]
fn tilt_and_roll_are_tracked_with_the_right_magnitude() {
    let tilt = run(path_tilt_up).rotation_magnitude_deg(FRAMES - 1);
    assert!((tilt - 5.0).abs() < 0.5, "5° tilt measured as {tilt:.2}°");

    let roll = run(path_roll).rotation_magnitude_deg(FRAMES - 1);
    assert!((roll - 8.0).abs() < 0.8, "8° roll measured as {roll:.2}°");
}

#[test]
fn sideways_motion_moves_the_pose_along_a_straight_line() {
    let run = run(path_move_right);

    let end = run.position(FRAMES - 1);
    assert!(
        end.norm() > 0.01,
        "25 cm of travel produced no displacement"
    );

    // Along the X axis (sign and scale are not asserted here).
    assert!(
        end.x.abs() > 0.97 * end.norm(),
        "sideways travel reported along ({:.3}, {:.3}, {:.3})",
        end.x,
        end.y,
        end.z
    );
    // No spurious rotation.
    assert!(run.rotation_magnitude_deg(FRAMES - 1) < 0.5);

    // Monotonic: the pose keeps moving the same way.
    let mid = run.position(FRAMES / 2);
    assert!(
        mid.norm() < end.norm() && mid.x * end.x > 0.0,
        "path is not monotonic"
    );
}

#[test]
fn out_and_back_returns_near_the_start() {
    let run = run(path_out_and_back);
    let peak = run.max_displacement();
    let end = run.position(FRAMES - 1).norm();
    assert!(peak > 0.01, "no displacement registered");
    assert!(
        end < 0.25 * peak,
        "ended {end:.4} from the start after a peak of {peak:.4}"
    );
}

// ===========================================================================
// The pose contract: camera orientation and position in the world
// ===========================================================================

#[test]
fn contract_pan_keeps_a_virtual_object_in_place() {
    let run = run(path_pan_right);
    let (r_true, _) = &run.truth[FRAMES - 1];
    let error = rotation_angle_deg(r_true, &run.rotation(FRAMES - 1));
    assert!(
        error < 0.6,
        "orientation is {error:.2}° from the true camera orientation"
    );
    assert!(
        run.max_anchor_drift_px() < 6.0,
        "object drifts {:.0} px on screen",
        run.max_anchor_drift_px()
    );
}

#[test]
fn contract_rotation_about_a_changing_axis() {
    let run = run(path_pan_tilt_roll);
    let (r_true, _) = &run.truth[FRAMES - 1];
    let error = rotation_angle_deg(r_true, &run.rotation(FRAMES - 1));
    assert!(
        error < 1.0,
        "orientation is {error:.2}° from the true camera orientation"
    );
}

#[test]
fn contract_sideways_motion_has_the_right_direction() {
    let run = run(path_move_right);
    let end = run.position(FRAMES - 1);
    // Moving right is +X for the camera position. Scale is unknown for a
    // single camera, so only the direction is checked.
    let error = angle_between_deg(&end, &Vec3::new(1.0, 0.0, 0.0));
    assert!(
        error < 10.0,
        "moved right, reported direction is {error:.0}° off"
    );
}

#[test]
fn contract_pan_while_moving() {
    let run = run(path_pan_and_move);
    let (r_true, c_true) = &run.truth[FRAMES - 1];
    let rotation_error = rotation_angle_deg(r_true, &run.rotation(FRAMES - 1));
    assert!(
        rotation_error < 1.0,
        "orientation is {rotation_error:.2}° off"
    );
    let direction_error = angle_between_deg(&run.position(FRAMES - 1), c_true);
    assert!(
        direction_error < 15.0,
        "travel direction is {direction_error:.0}° off"
    );
}

/// Prints the measured numbers for every path; handy when tuning the tracker.
/// `cargo test --release --test tracker_ground_truth -- --ignored --nocapture report`
#[test]
#[ignore = "diagnostic report, not a pass/fail test"]
fn report() {
    let paths: [(&str, Path); 8] = [
        ("static", path_static),
        ("pan right 6°", path_pan_right),
        ("tilt up 5°", path_tilt_up),
        ("roll 8°", path_roll),
        ("move right 0.25 m", path_move_right),
        ("out and back 0.2 m", path_out_and_back),
        ("pan + tilt + roll", path_pan_tilt_roll),
        ("pan 5° + move 0.2 m", path_pan_and_move),
    ];
    for (name, path) in paths {
        let run = run(path);
        let (r_true, c_true) = &run.truth[FRAMES - 1];
        let end = run.position(FRAMES - 1);
        println!(
            "{name:<22} rot |est| {:6.2}°  vs truth: as camera-to-world {:6.2}°, as world-to-camera {:6.2}°  | t est ({:7.4},{:7.4},{:7.4}) true C ({:5.2},{:5.2},{:5.2})  peak |t| {:.4} | anchor drift {:5.1} px",
            run.rotation_magnitude_deg(FRAMES - 1),
            rotation_angle_deg(r_true, &run.rotation(FRAMES - 1)),
            rotation_angle_deg(&r_true.transpose(), &run.rotation(FRAMES - 1)),
            end.x, end.y, end.z,
            c_true.x, c_true.y, c_true.z,
            run.max_displacement(),
            run.max_anchor_drift_px(),
        );
        let _ = run.last();
    }
}

/// How much the smoothing removes is measured on noisy poses in the filter's
/// own unit tests. Here: on a real tracking run it must keep up with the
/// camera, trailing a little at most and never running ahead.
#[test]
fn smoothing_keeps_up_with_a_pan() {
    let unsmoothed = run_smoothed(path_pan_right, 0.0);
    let smoothed = run_smoothed(path_pan_right, 0.5);

    let (r_true, _) = &smoothed.truth[FRAMES - 1];
    let behind = rotation_angle_deg(r_true, &smoothed.rotation(FRAMES - 1));
    assert!(
        behind < 1.0,
        "smoothed pose trails the pan by {behind:.2} deg"
    );
    assert!(
        smoothed.rotation_magnitude_deg(FRAMES - 1)
            <= unsmoothed.rotation_magnitude_deg(FRAMES - 1) + 0.05,
        "the smoothed pose must not run ahead of the measured one"
    );
}

#[test]
fn smoothing_is_on_by_default_and_can_be_switched_off() {
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    assert!(tracker.get_smoothing() > 0.0);
    tracker.set_smoothing(0.0);
    assert_eq!(tracker.get_smoothing(), 0.0);
    tracker.set_smoothing(5.0);
    assert_eq!(tracker.get_smoothing(), 1.0);
}

// ----- the camera's field of view -----------------------------------------

#[test]
fn a_wider_camera_is_tracked_once_the_tracker_is_told() {
    // A 75 degree lens, and the tracker knows it.
    let pan = run_with_lens(path_pan_right, 75.0, Some(75.0));
    let angle = pan.rotation_magnitude_deg(FRAMES - 1);
    assert!((angle - 6.0).abs() < 0.6, "6° pan measured as {angle:.2}°");

    let moving = run_with_lens(path_pan_and_move, 75.0, Some(75.0));
    let (r_true, c_true) = &moving.truth[FRAMES - 1];
    let rotation_error = rotation_angle_deg(r_true, &moving.rotation(FRAMES - 1));
    assert!(
        rotation_error < 1.0,
        "orientation is {rotation_error:.2}° off"
    );
    let direction_error = angle_between_deg(&moving.position(FRAMES - 1), c_true);
    assert!(
        direction_error < 15.0,
        "travel direction is {direction_error:.0}° off"
    );
}

#[test]
fn a_wrong_field_of_view_spoils_the_pose() {
    // A 75 degree lens, with the tracker told 60 (the default until real
    // phones were measured). This test
    // documents why the field of view is worth setting: the same frames give
    // a clearly worse orientation while the camera travels.
    let told = run_with_lens(path_pan_and_move, 75.0, Some(75.0));
    let untold = run_with_lens(path_pan_and_move, 75.0, Some(60.0));
    let (r_true, _) = &told.truth[FRAMES - 1];
    let error_told = rotation_angle_deg(r_true, &told.rotation(FRAMES - 1));
    let error_untold = rotation_angle_deg(r_true, &untold.rotation(FRAMES - 1));
    assert!(
        error_untold > 2.0 * error_told + 0.5,
        "expected a clearly worse orientation with the wrong lens: {error_untold:.2}° against {error_told:.2}°"
    );
}

#[test]
fn field_of_view_setter_validates_and_keeps_other_settings() {
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    let default = quar_engine::camera::DEFAULT_FIELD_OF_VIEW_DEG;
    assert!((tracker.get_field_of_view() - default).abs() < 1e-9);
    tracker.set_scale(3.0);
    tracker.set_smoothing(0.25);

    assert!(!tracker.set_field_of_view(0.0));
    assert!(!tracker.set_field_of_view(200.0));
    assert!(!tracker.set_field_of_view(f64::NAN));
    assert!((tracker.get_field_of_view() - default).abs() < 1e-9);

    assert!(tracker.set_field_of_view(72.5));
    assert!((tracker.get_field_of_view() - 72.5).abs() < 1e-9);
    assert_eq!(tracker.get_scale(), 3.0);
    assert_eq!(tracker.get_smoothing(), 0.25);

    assert!(!tracker.set_intrinsics(0.0, 300.0, 160.0, 120.0));
    assert!(!tracker.set_intrinsics(300.0, f64::INFINITY, 160.0, 120.0));
    assert!(tracker.set_intrinsics(300.0, 300.0, 160.0, 120.0));
    assert_eq!(tracker.get_scale(), 3.0);
}
