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
fn smoothing_is_off_by_default_and_can_be_switched_on() {
    // Off, because on recordings from a phone every strength of smoothing
    // made virtual objects slide more against the picture, not less.
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    assert_eq!(tracker.get_smoothing(), 0.0);
    tracker.set_smoothing(0.5);
    assert_eq!(tracker.get_smoothing(), 0.5);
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

// ----- with a gyroscope ---------------------------------------------------

/// Frames of a gyroscope session: two and a half seconds at 30 per second.
const SESSION_FRAMES: usize = 75;
const FRAME_MS: f64 = 1000.0 / 30.0;

/// A phone in a hand: it turns to and fro about all three axes from the
/// start, and from about a third of the way in it also steps to the right.
fn path_handheld(s: f64) -> (Mat3, Vec3) {
    let t = 2.5 * s; // seconds
    let turn = std::f64::consts::TAU;
    let r = rot_y((6.0 * (turn * 0.6 * t).sin()).to_radians())
        .mul(&rot_x(
            (3.0 * (turn * 0.45 * t + 1.0).sin() - 3.0 * 1f64.sin()).to_radians(),
        ))
        .mul(&rot_z((2.0 * (turn * 0.3 * t).sin()).to_radians()));
    let u = ((t - 0.8) / 1.5).clamp(0.0, 1.0);
    let step = u * u * (3.0 - 2.0 * u);
    (r, Vec3::new(0.25 * step, 0.02 * step, 0.0))
}

/// The same turning with no travel at all.
fn path_handheld_turning(s: f64) -> (Mat3, Vec3) {
    (path_handheld(s).0, Vec3::zero())
}

struct Session {
    run: Run,
    tracker: Tracker6DoF,
    /// Gyroscope status after each frame.
    status: Vec<quar_engine::tracker::gyro::GyroStatus>,
}

impl Session {
    /// First frame at which the gyroscope was in use.
    fn used_from(&self) -> Option<usize> {
        use quar_engine::tracker::gyro::GyroStatus;
        self.status.iter().position(|s| *s == GyroStatus::Used)
    }

    /// Orientation error against the truth, in degrees, for frames `from..`:
    /// (mean, worst).
    fn rotation_error(&self, from: usize) -> (f64, f64) {
        let errors: Vec<f64> = (from..self.run.poses.len())
            .map(|i| rotation_angle_deg(&self.run.truth[i].0, &self.run.rotation(i)))
            .collect();
        (
            errors.iter().sum::<f64>() / errors.len() as f64,
            errors.iter().cloned().fold(0.0, f64::max),
        )
    }

    /// How much the orientation error changes from one frame to the next, in
    /// degrees (rms), for frames `from..`: what is seen as shaking.
    fn rotation_shake(&self, from: usize) -> f64 {
        let mut sum = 0.0;
        let mut count = 0;
        for i in from.max(1)..self.run.poses.len() {
            let error_now = self.run.truth[i].0.transpose().mul(&self.run.rotation(i));
            let error_before = self.run.truth[i - 1]
                .0
                .transpose()
                .mul(&self.run.rotation(i - 1));
            sum += rotation_angle_deg(&error_before, &error_now).powi(2);
            count += 1;
        }
        (sum / count.max(1) as f64).sqrt()
    }
}

/// What a session is given besides the frames.
#[derive(Clone, Copy)]
struct Feed {
    /// The gyroscope, if the phone has one.
    gyro: Option<GyroModel>,
    /// Whether frames come with their capture times.
    frame_times: bool,
    /// Frames `blank.0..blank.1` show nothing at all (a hand over the lens).
    blank: (usize, usize),
    /// How the tracker is told to read the gyroscope before the session
    /// begins, as a page that remembers it from an earlier visit would:
    /// whether the axes are in WebKit's order, and the delay in milliseconds.
    remembered: Option<(bool, f64)>,
}

impl Feed {
    fn camera_only() -> Self {
        Feed {
            gyro: None,
            frame_times: true,
            blank: (0, 0),
            remembered: None,
        }
    }
    fn with(gyro: GyroModel) -> Self {
        Feed {
            gyro: Some(gyro),
            ..Feed::camera_only()
        }
    }
}

fn run_session(path: Path, feed: Feed) -> Session {
    run_session_in(&Scene::new(7, 90), path, feed)
}

/// `run_session` in a scene of the caller's choosing.
fn run_session_in(scene: &Scene, path: Path, feed: Feed) -> Session {
    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(1234);
    let mut gyro_noise = Rng::new(99);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    tracker.set_smoothing(0.0);
    if let Some((webkit, delay_ms)) = feed.remembered {
        use quar_engine::tracker::gyro::AxisOrder;
        let order = if webkit {
            AxisOrder::WebKit
        } else {
            AxisOrder::Standard
        };
        assert!(tracker.believe_gyro_reading(order, delay_ms));
    }

    let duration_ms = (SESSION_FRAMES - 1) as f64 * FRAME_MS;
    let orientation = |t_ms: f64| path(t_ms / duration_ms).0;
    let mut next_reading_ms = -200.0;

    let mut run = Run {
        poses: Vec::new(),
        truth: Vec::new(),
        intrinsics,
    };
    let mut status = Vec::new();
    for i in 0..SESSION_FRAMES {
        let shown_ms = i as f64 * FRAME_MS;
        let (r_wc, centre) = path(shown_ms / duration_ms);
        let mut frame = render(
            scene,
            &intrinsics,
            WIDTH as usize,
            HEIGHT as usize,
            &r_wc,
            &centre,
            9.0,
            1.5,
            &mut noise,
        );
        if i >= feed.blank.0 && i < feed.blank.1 {
            frame.fill(128);
        }

        // The frame reaches the page stamped a little after the moment it
        // shows; by then the gyroscope's readings up to that time are in.
        let delay = feed.gyro.map_or(0.0, |g| g.frame_delay_ms);
        let stamped_ms = shown_ms + delay;
        if let Some(model) = &feed.gyro {
            while next_reading_ms <= stamped_ms {
                let (alpha, beta, gamma) =
                    gyro_reading(&orientation, next_reading_ms, model, &mut gyro_noise);
                tracker.push_rotation_rate(next_reading_ms, alpha, beta, gamma, 0.0);
                next_reading_ms += 10.0;
            }
        }
        let pose = if feed.frame_times {
            tracker.process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
        } else {
            tracker.process_frame(&frame, WIDTH, HEIGHT)
        }
        .expect("the tracker returns a pose for every frame");
        run.poses.push(pose);
        run.truth.push((r_wc, centre));
        status.push(tracker.gyro_status());
        // `QUAR_TRACE=1 cargo test ... -- --nocapture` lists what the tracker
        // made of every frame.
        if std::env::var("QUAR_TRACE").is_ok() {
            let report = tracker.frame_report();
            eprintln!(
                "{i:3} {:9} map {:3} evidence {:8} status {:?} agreement {:.3} orientation off by {:.3} deg",
                report.mode,
                report.map_points,
                report.gyro_evidence,
                tracker.gyro_status(),
                tracker.gyro_agreement(),
                rotation_angle_deg(&r_wc, &run.rotation(i))
            );
        }
    }
    Session {
        run,
        tracker,
        status,
    }
}

/// `cargo test --release --test tracker_ground_truth -- --ignored --nocapture gyro_report`
#[test]
#[ignore]
fn gyro_report() {
    let cases: [(&str, Path, Feed); 6] = [
        ("handheld, camera only", path_handheld, Feed::camera_only()),
        (
            "handheld, gyroscope",
            path_handheld,
            Feed::with(GyroModel::iphone()),
        ),
        (
            "turning, camera only",
            path_handheld_turning,
            Feed::camera_only(),
        ),
        (
            "turning, gyroscope",
            path_handheld_turning,
            Feed::with(GyroModel::iphone()),
        ),
        (
            "handheld, standard order",
            path_handheld,
            Feed::with(GyroModel {
                webkit_order: false,
                frame_delay_ms: 60.0,
                ..GyroModel::iphone()
            }),
        ),
        (
            "handheld, broken gyroscope",
            path_handheld,
            Feed::with(GyroModel {
                broken: true,
                ..GyroModel::iphone()
            }),
        ),
    ];
    for (name, path, feed) in cases {
        let session = run_session(path, feed);
        let from = 30;
        let (mean, worst) = session.rotation_error(from);
        let end = session.run.position(SESSION_FRAMES - 1);
        let c_true = session.run.truth[SESSION_FRAMES - 1].1;
        println!(
            "{name:<28} gyro {:<9} from frame {:<4} reading {:?} agreement {:.2} | rotation error mean {:.3} worst {:.3} shake {:.3} | end ({:6.3},{:6.3},{:6.3}) true ({:5.2},{:5.2},{:5.2}) | anchor drift {:5.1} px",
            session.tracker.gyro_status().name(),
            session.used_from().map_or("-".to_string(), |f| f.to_string()),
            session.tracker.gyro_reading().map(|(o, d)| (o.name(), d)),
            session.tracker.gyro_agreement(),
            mean,
            worst,
            session.rotation_shake(from),
            end.x, end.y, end.z,
            c_true.x, c_true.y, c_true.z,
            session.run.max_anchor_drift_px(),
        );
    }
}

#[test]
fn the_gyroscope_is_checked_against_the_camera_and_then_used() {
    use quar_engine::tracker::gyro::{AxisOrder, GyroStatus};
    // Two browsers that name the axes differently and stamp their frames
    // with different delays: each must be worked out from the motion itself.
    let cases = [
        (GyroModel::iphone(), AxisOrder::WebKit),
        (
            GyroModel {
                webkit_order: false,
                frame_delay_ms: 60.0,
                ..GyroModel::iphone()
            },
            AxisOrder::Standard,
        ),
    ];
    for (model, order) in cases {
        let session = run_session(path_handheld_turning, Feed::with(model));
        assert_eq!(session.status[0], GyroStatus::Checking);
        assert_eq!(session.tracker.gyro_status(), GyroStatus::Used);
        let used_from = session.used_from().expect("used at some frame");
        // (A verdict takes ten frames' worth of turning at the very least.)
        assert!(
            (10..45).contains(&used_from),
            "believed at frame {used_from}: too soon to have been checked, or too late"
        );
        let (found_order, found_delay) = session.tracker.gyro_reading().expect("a reading");
        assert_eq!(found_order, order);
        assert!(
            (found_delay - model.frame_delay_ms).abs() < 3.0,
            "delay found as {found_delay:.1} ms, is {} ms",
            model.frame_delay_ms
        );
        assert!(session.tracker.gyro_agreement() > 0.95);
    }
}

#[test]
fn a_gyroscope_that_contradicts_the_camera_changes_nothing() {
    use quar_engine::tracker::gyro::GyroStatus;
    let camera_only = run_session(path_handheld, Feed::camera_only());
    let broken = run_session(
        path_handheld,
        Feed::with(GyroModel {
            broken: true,
            ..GyroModel::iphone()
        }),
    );
    assert!(broken.status.iter().all(|s| *s != GyroStatus::Used));
    assert_eq!(broken.tracker.gyro_status(), GyroStatus::Rejected);
    assert!(broken.tracker.gyro_reading().is_none());
    for (a, b) in camera_only.run.poses.iter().zip(broken.run.poses.iter()) {
        assert_eq!(a.rotation, b.rotation);
        assert_eq!(a.translation, b.translation);
    }
}

#[test]
fn without_frame_times_the_gyroscope_is_not_used() {
    use quar_engine::tracker::gyro::GyroStatus;
    let camera_only = run_session(path_handheld, Feed::camera_only());
    let untimed = run_session(
        path_handheld,
        Feed {
            frame_times: false,
            ..Feed::with(GyroModel::iphone())
        },
    );
    assert_eq!(untimed.tracker.gyro_status(), GyroStatus::Checking);
    for (a, b) in camera_only.run.poses.iter().zip(untimed.run.poses.iter()) {
        assert_eq!(a.rotation, b.rotation);
        assert_eq!(a.translation, b.translation);
    }
}

#[test]
fn with_the_gyroscope_travel_is_told_from_turning() {
    // The phone turns to and fro while it steps sideways. From the picture
    // alone part of the step passes for a turn; the gyroscope knows better.
    let camera_only = run_session(path_handheld, Feed::camera_only());
    let with_gyro = run_session(path_handheld, Feed::with(GyroModel::iphone()));
    let from = with_gyro.used_from().expect("the gyroscope comes into use") + 4;

    let (mean_before, worst_before) = camera_only.rotation_error(from);
    let (mean_after, worst_after) = with_gyro.rotation_error(from);
    assert!(
        mean_after < 0.6 * mean_before,
        "orientation error {mean_after:.3} deg with the gyroscope, {mean_before:.3} without"
    );
    assert!(
        worst_after < 0.7 * worst_before,
        "worst orientation error {worst_after:.3} deg with the gyroscope, {worst_before:.3} without"
    );
    assert!(
        with_gyro.rotation_shake(from) < 0.6 * camera_only.rotation_shake(from),
        "shake {:.3} deg with the gyroscope, {:.3} without",
        with_gyro.rotation_shake(from),
        camera_only.rotation_shake(from)
    );

    // And the step itself is still measured: to the right, by about as much.
    let end = with_gyro.run.position(SESSION_FRAMES - 1);
    let end_before = camera_only.run.position(SESSION_FRAMES - 1);
    assert!(angle_between_deg(&end, &Vec3::new(1.0, 0.08, 0.0)) < 10.0);
    assert!(end.norm() > 0.8 * end_before.norm());
}

#[test]
fn the_gyroscope_carries_the_orientation_through_a_blank_picture() {
    // A hand over the lens for 0.4 s while the phone goes on turning.
    let blank = (40, 52);
    let feed = |gyro| Feed {
        gyro,
        blank,
        ..Feed::camera_only()
    };
    let camera_only = run_session(path_handheld_turning, feed(None));
    let with_gyro = run_session(path_handheld_turning, feed(Some(GyroModel::iphone())));

    let turned_meanwhile = rotation_angle_deg(
        &camera_only.run.truth[blank.0].0,
        &camera_only.run.truth[blank.1].0,
    );
    assert!(turned_meanwhile > 4.0, "the path should turn while blank");

    // Without the gyroscope the turn made in the dark is lost for good.
    let (_, worst_without) = camera_only.rotation_error(blank.0);
    let lost = rotation_angle_deg(
        &camera_only.run.truth[SESSION_FRAMES - 1].0,
        &camera_only.run.rotation(SESSION_FRAMES - 1),
    );
    assert!(worst_without > 3.0 && lost > 3.0);

    // With it, the orientation is kept throughout.
    let (_, worst_with) = with_gyro.rotation_error(blank.0);
    assert!(
        worst_with < 0.5,
        "orientation is {worst_with:.2} deg off at worst with the gyroscope"
    );
    let report = with_gyro.tracker.frame_report();
    assert!(report.gyro_used);
}

#[test]
fn the_frame_report_says_what_was_decided() {
    let pan = run_session(path_handheld_turning, Feed::camera_only());
    let report = pan.tracker.frame_report();
    assert_eq!(report.mode, "turned");
    assert!(report.matches >= 40 && report.turn_inliers >= 40);
    assert_eq!(report.travel_share, 0.0);
    assert!(!report.gyro_used);

    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    assert_eq!(tracker.frame_report().mode, "first");
    let scene = Scene::new(7, 90);
    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(5);
    let mut modes = Vec::new();
    for i in 0..FRAMES {
        let (r_wc, centre) = path_move_right(i as f64 / (FRAMES - 1) as f64);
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
        tracker.process_frame(&frame, WIDTH, HEIGHT);
        modes.push(tracker.frame_report().mode);
    }
    assert_eq!(modes[0], "first");
    assert_eq!(*modes.last().unwrap(), "travelled");
    let report = tracker.frame_report();
    assert!(report.parallax_deg > 0.3 && report.travel_share == 1.0);
}

// ----- over a floor ----------------------------------------------------------

/// A phone held over a floor, looking straight down: the hand turns it a
/// little all the time, and from 0.6 s in it slides half the floor's
/// distance to the right (and a little forward) in a second and a half.
fn path_over_a_floor(s: f64) -> (Mat3, Vec3) {
    let t = 2.5 * s; // seconds
    let turn = std::f64::consts::TAU;
    let r = rot_y((2.5 * (turn * 0.7 * t).sin()).to_radians())
        .mul(&rot_x(
            (2.0 * (turn * 0.5 * t + 0.7).sin() - 2.0 * 0.7f64.sin()).to_radians(),
        ))
        .mul(&rot_z((1.5 * (turn * 0.4 * t).sin()).to_radians()));
    let u = ((t - 0.6) / 1.5).clamp(0.0, 1.0);
    let step = u * u * (3.0 - 2.0 * u);
    (r, Vec3::new(0.75 * step, 0.08 * step, 0.0))
}

/// The floor those sessions look at: as far below the camera as the tracker
/// takes a scene to be, so that its positions are in the scene's own units.
fn floor_scene() -> Scene {
    Scene::floor(11, 900, Tracker6DoF::new(WIDTH, HEIGHT).get_scale() as f64)
}

/// `cargo test --release --test tracker_ground_truth -- --ignored --nocapture floor_report`
#[test]
#[ignore]
fn floor_report() {
    let scene = floor_scene();
    let cases: [(&str, Feed); 4] = [
        ("camera only", Feed::camera_only()),
        ("gyroscope", Feed::with(GyroModel::iphone())),
        (
            "gyroscope, remembered",
            Feed {
                remembered: Some((true, 30.0)),
                ..Feed::with(GyroModel::iphone())
            },
        ),
        (
            "gyroscope, remembered wrongly",
            Feed {
                remembered: Some((false, 30.0)),
                ..Feed::with(GyroModel::iphone())
            },
        ),
    ];
    for (name, feed) in cases {
        let session = run_session_in(&scene, path_over_a_floor, feed);
        let errors: Vec<f64> = (0..SESSION_FRAMES)
            .map(|i| rotation_angle_deg(&session.run.truth[i].0, &session.run.rotation(i)))
            .collect();
        let end = session.run.position(SESSION_FRAMES - 1);
        let c_true = session.run.truth[SESSION_FRAMES - 1].1;
        let settled = session.tracker.get_settled_map_points();
        let mut depths: Vec<f64> = settled.chunks(3).map(|p| p[2]).collect();
        depths.sort_by(|a, b| a.partial_cmp(b).unwrap());
        println!(
            "{name:<30} gyro {:<8} from {:<4} reading {:?} | orientation off: worst {:.2}, at the end {:.2} | end ({:.3},{:.3},{:.3}) true ({:.2},{:.2},{:.2}) | settled points {} depth 10% {:.3} median {:.3} 90% {:.3}",
            session.tracker.gyro_status().name(),
            session.used_from().map_or("-".to_string(), |f| f.to_string()),
            session.tracker.gyro_reading().map(|(o, d)| (o.name(), d.round())),
            errors.iter().cloned().fold(0.0, f64::max),
            errors[SESSION_FRAMES - 1],
            end.x, end.y, end.z,
            c_true.x, c_true.y, c_true.z,
            depths.len(),
            depths.get(depths.len() / 10).copied().unwrap_or(f64::NAN),
            depths.get(depths.len() / 2).copied().unwrap_or(f64::NAN),
            depths.get(depths.len() * 9 / 10).copied().unwrap_or(f64::NAN),
        );
        println!(
            "    orientation off by frame: {}",
            errors
                .iter()
                .step_by(4)
                .map(|e| format!("{e:.2}"))
                .collect::<Vec<_>>()
                .join(" ")
        );
    }
}

/// Worst orientation error against the truth from frame `from` on, in degrees.
fn worst_orientation_error(session: &Session, from: usize) -> f64 {
    (from..SESSION_FRAMES)
        .map(|i| rotation_angle_deg(&session.run.truth[i].0, &session.run.rotation(i)))
        .fold(0.0, f64::max)
}

/// How far the last reported position is from the true one.
fn end_position_error(session: &Session) -> f64 {
    let last = SESSION_FRAMES - 1;
    session
        .run
        .position(last)
        .sub(&session.run.truth[last].1)
        .norm()
}

#[test]
fn a_floor_is_tracked_with_the_gyroscope() {
    // The hardest scene there is for one camera: nothing but a plane. The
    // phone slides half the floor's distance sideways while the hand turns
    // it a little. The gyroscope is worked out from the picture within the
    // first half second (the phone is turning from the start), and from
    // then on the travel is travel.
    let session = run_session_in(
        &floor_scene(),
        path_over_a_floor,
        Feed::with(GyroModel::iphone()),
    );
    let used_from = session.used_from().expect("the gyroscope comes into use");
    assert!(used_from <= 20, "believed only at frame {used_from}");
    let (order, delay) = session.tracker.gyro_reading().expect("a reading");
    assert_eq!(order, quar_engine::tracker::gyro::AxisOrder::WebKit);
    assert!((delay - 30.0).abs() < 4.0, "delay found as {delay:.1} ms");

    let worst = worst_orientation_error(&session, 0);
    assert!(
        worst < 0.3,
        "orientation off by {worst:.2} degrees at worst"
    );
    // The floor is as far away as the tracker takes a scene to be, so its
    // positions are in the scene's own units: 0.75 to the right.
    let off = end_position_error(&session);
    assert!(off < 0.04, "the end position is off by {off:.3}");
}

#[test]
fn the_map_of_a_floor_is_flat() {
    let session = run_session_in(
        &floor_scene(),
        path_over_a_floor,
        Feed::with(GyroModel::iphone()),
    );
    let floor = session.tracker.get_scale() as f64;
    let all = session.tracker.get_map_points();
    let settled = session.tracker.get_settled_map_points();
    assert!(
        settled.len() >= 3 * 60 && settled.len() <= all.len(),
        "{} points well placed, of {}",
        settled.len() / 3,
        all.len() / 3
    );
    // Every well-placed point is one of the map's.
    for point in settled.chunks(3) {
        assert!(all.chunks(3).any(|other| other == point));
    }
    // The world is the first frame's camera, which looked straight at the
    // floor: the floor is where z is its distance.
    let mut depths: Vec<f64> = settled.chunks(3).map(|p| p[2]).collect();
    depths.sort_by(|a, b| a.partial_cmp(b).expect("finite"));
    let (low, middle, high) = (
        depths[depths.len() / 10],
        depths[depths.len() / 2],
        depths[depths.len() * 9 / 10],
    );
    assert!(
        (middle - floor).abs() < 0.02 * floor,
        "the floor is mapped at {middle:.3}, is at {floor}"
    );
    assert!(
        high - low < 0.03 * floor,
        "the mapped floor is {:.3} thick",
        high - low
    );
}

#[test]
fn without_the_gyroscope_a_floor_is_read_as_turning() {
    // This is a limit, not a wish: it is here so that what the documents say
    // of it stays true. A camera sliding past a flat scene sees what it
    // would see if it turned, and by itself cannot tell which. Should the
    // tracker learn to, this test goes and the documents change.
    let session = run_session_in(&floor_scene(), path_over_a_floor, Feed::camera_only());
    let worst = worst_orientation_error(&session, 0);
    assert!(
        worst > 5.0,
        "the camera alone kept the orientation to {worst:.2} degrees over a floor"
    );
    assert!(end_position_error(&session) > 0.3);
}

#[test]
fn a_remembered_reading_puts_the_gyroscope_to_use_from_the_first_frame() {
    // What the engine worked out on this device in an earlier session is
    // handed to the new tracker, which then never tracks by camera alone.
    let session = run_session_in(
        &floor_scene(),
        path_over_a_floor,
        Feed {
            remembered: Some((true, 30.0)),
            ..Feed::with(GyroModel::iphone())
        },
    );
    assert_eq!(session.used_from(), Some(0));
    let worst = worst_orientation_error(&session, 0);
    assert!(
        worst < 0.3,
        "orientation off by {worst:.2} degrees at worst"
    );
    let off = end_position_error(&session);
    assert!(off < 0.04, "the end position is off by {off:.3}");
}

#[test]
fn a_remembered_reading_that_is_wrong_is_dropped_and_its_harm_undone() {
    use quar_engine::tracker::gyro::{AxisOrder, GyroStatus};
    // Remembered as the standard's axis order; this phone keeps WebKit's.
    let session = run_session_in(
        &floor_scene(),
        path_over_a_floor,
        Feed {
            remembered: Some((false, 30.0)),
            ..Feed::with(GyroModel::iphone())
        },
    );
    // Believed at first, dropped within half a second, and the right
    // reading found in its place.
    assert_eq!(session.status[0], GyroStatus::Used);
    let dropped = session
        .status
        .iter()
        .position(|s| *s != GyroStatus::Used)
        .expect("the wrong reading is dropped");
    assert!(dropped <= 15, "dropped only at frame {dropped}");
    assert_eq!(session.tracker.gyro_status(), GyroStatus::Used);
    assert_eq!(
        session.tracker.gyro_reading().map(|(order, _)| order),
        Some(AxisOrder::WebKit)
    );
    // While it was believed the orientation went wrong by degrees. The
    // right reading's own record goes back to the first frame, and the
    // orientation is put right from it.
    let early = worst_orientation_error(&session, 0);
    let later = worst_orientation_error(&session, 30);
    assert!(
        early > 1.0,
        "the wrong reading did no harm ({early:.2} degrees)?"
    );
    assert!(later < 0.3, "orientation still off by {later:.2} degrees");
    let off = end_position_error(&session);
    assert!(off < 0.06, "the end position is off by {off:.3}");
}

/// The floor again, with the phone sliding from the very first frame: by the
/// time the gyroscope has been worked out, the camera alone has taken part
/// of the slide for a turn.
fn path_sliding_from_the_start(s: f64) -> (Mat3, Vec3) {
    let t = 2.5 * s; // seconds
    let u = (t / 1.5).clamp(0.0, 1.0);
    let step = u * u * (3.0 - 2.0 * u);
    (
        path_over_a_floor(s).0,
        Vec3::new(0.75 * step, 0.08 * step, 0.0),
    )
}

/// How far a virtual object stood on the floor straight ahead of the first
/// camera is from its spot in the picture, frame by frame, in pixels: what a
/// viewer sees of it sliding over the floor.
fn object_on_the_floor(session: &Session) -> Vec<(f64, f64)> {
    let spot = Vec3::new(0.0, 0.0, session.tracker.get_scale() as f64);
    (0..SESSION_FRAMES)
        .map(|i| {
            let (r_true, c_true) = &session.run.truth[i];
            let (u0, v0) = project(&session.run.intrinsics, r_true, c_true, &spot);
            let (u1, v1) = project(
                &session.run.intrinsics,
                &session.run.rotation(i),
                &session.run.position(i),
                &spot,
            );
            (u1 - u0, v1 - v0)
        })
        .collect()
}

#[test]
fn what_was_placed_stays_put_when_the_gyroscope_comes_into_use() {
    let session = run_session_in(
        &floor_scene(),
        path_sliding_from_the_start,
        Feed::with(GyroModel::iphone()),
    );
    let used_from = session.used_from().expect("the gyroscope comes into use");
    assert!(used_from >= 5, "believed at frame {used_from} already");
    let off = |frame: usize| {
        rotation_angle_deg(&session.run.truth[frame].0, &session.run.rotation(frame))
    };
    // By then the camera alone has taken part of the slide for a turn, and
    // in that one frame the orientation is put right from the gyroscope's
    // record.
    assert!(
        off(used_from - 1) > 1.0,
        "the camera alone was only {:.2} degrees out",
        off(used_from - 1)
    );
    assert!(
        off(used_from) < 0.3,
        "orientation still off by {:.2} degrees",
        off(used_from)
    );
    // The turn that is taken back was travel, and the position is given it
    // in the same frame: an object stood on the floor at the start does not
    // step across the picture, then or later.
    let misses = object_on_the_floor(&session);
    let step = ((misses[used_from].0 - misses[used_from - 1].0).powi(2)
        + (misses[used_from].1 - misses[used_from - 1].1).powi(2))
    .sqrt();
    assert!(
        step < 1.5,
        "the object steps {step:.1} px as the gyroscope comes into use"
    );
    let worst = misses
        .iter()
        .map(|(x, y)| (x * x + y * y).sqrt())
        .fold(0.0, f64::max);
    assert!(
        worst < 4.0,
        "the object is {worst:.1} px off its spot at worst"
    );
    if std::env::var("QUAR_TRACE").is_ok() {
        for (i, (x, y)) in misses.iter().enumerate() {
            eprintln!(
                "{i:3} object off by ({x:6.2}, {y:6.2}) px, orientation off by {:.2}",
                off(i)
            );
        }
    }
}

// ----- tracking against the map ---------------------------------------------

/// What a long run is made of, frame by frame.
struct Take<'a> {
    /// The camera's true pose at each frame.
    path: &'a dyn Fn(usize) -> (Mat3, Vec3),
    frames: usize,
    /// The scene to show at each frame, if not the usual still one.
    scene: Option<&'a dyn Fn(usize) -> Scene>,
    /// Frames `blank.0..blank.1` show nothing at all.
    blank: (usize, usize),
}

struct LongRun {
    run: Run,
    tracker: Tracker6DoF,
    /// Mapped points the pose rested on, frame by frame.
    map_points: Vec<u32>,
    /// What the tracker made of each frame.
    reports: Vec<quar_engine::tracker::FrameReport>,
}

fn run_long(take: &Take) -> LongRun {
    let still = Scene::new(7, 90);
    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(1234);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    let mut run = Run {
        poses: Vec::new(),
        truth: Vec::new(),
        intrinsics,
    };
    let mut map_points = Vec::new();
    let mut reports = Vec::new();
    for i in 0..take.frames {
        let (r_wc, centre) = (take.path)(i);
        let moved;
        let scene = match take.scene {
            Some(scene_at) => {
                moved = scene_at(i);
                &moved
            }
            None => &still,
        };
        let mut frame = render(
            scene,
            &intrinsics,
            WIDTH as usize,
            HEIGHT as usize,
            &r_wc,
            &centre,
            9.0,
            1.5,
            &mut noise,
        );
        if i >= take.blank.0 && i < take.blank.1 {
            frame.fill(128);
        }
        let pose = tracker
            .process_frame(&frame, WIDTH, HEIGHT)
            .expect("the tracker returns a pose for every frame");
        run.poses.push(pose);
        run.truth.push((r_wc, centre));
        map_points.push(tracker.frame_report().map_points);
        reports.push(tracker.frame_report());
    }
    LongRun {
        run,
        tracker,
        map_points,
        reports,
    }
}

// The five long takes below, as paths.

/// The same two-second figure over and over: a sway to the right and back
/// with a little rise and fall, the view turning with it.
fn lap(i: usize) -> (Mat3, Vec3) {
    let phase = std::f64::consts::TAU * i as f64 / 60.0;
    (
        rot_y((6.0 * phase.sin()).to_radians())
            .mul(&rot_x((2.0 * (2.0 * phase).sin()).to_radians())),
        Vec3::new(
            0.2 * phase.sin(),
            -0.03 * (2.0 * phase).sin(),
            0.06 * (1.0 - phase.cos()),
        ),
    )
}

/// A long steady walk to the right, the view turning to keep the scene in sight.
fn walk(i: usize) -> (Mat3, Vec3) {
    let s = i as f64 / 89.0;
    (rot_y((-5.0 * s).to_radians()), Vec3::new(0.6 * s, 0.0, 0.0))
}

/// Out to the right and back, a rest, then a step of one centimetre.
fn out_back_and_a_small_step(i: usize) -> (Mat3, Vec3) {
    let x = if i < 40 {
        0.25 * (std::f64::consts::PI * i as f64 / 40.0).sin()
    } else if i < 60 {
        0.0
    } else {
        0.01 * ((i - 60) as f64 / 10.0).min(1.0)
    };
    (Mat3::identity(), Vec3::new(x, 0.0, 0.0))
}

/// A slow pan with no travel.
fn slow_pan(i: usize) -> (Mat3, Vec3) {
    (rot_y((3.0 * i as f64 / 59.0).to_radians()), Vec3::zero())
}

/// To the right and to the left of the start, turning with it.
fn sway(i: usize) -> (Mat3, Vec3) {
    let phase = std::f64::consts::PI * i as f64 / 45.0;
    (
        rot_y((4.0 * phase.sin()).to_radians()),
        Vec3::new(0.25 * phase.sin(), 0.0, 0.0),
    )
}

#[test]
fn drift_stays_bounded_over_repeated_laps() {
    // Four laps of the same figure. With every keyframe setting its own
    // scale and passing its error on, each lap ended further from the first;
    // against a map the fourth lap retraces the first.
    let laps = run_long(&Take {
        path: &lap,
        frames: 241,
        scene: None,
        blank: (0, 0),
    });
    let across = (0..60)
        .map(|i| laps.run.position(i).x)
        .fold(f64::MIN, f64::max)
        - (0..60)
            .map(|i| laps.run.position(i).x)
            .fold(f64::MAX, f64::min);
    assert!(across > 0.05, "the first lap should register travel");
    let mut worst_turn: f64 = 0.0;
    let mut worst_move: f64 = 0.0;
    for i in 20..60 {
        let j = i + 180;
        worst_turn = worst_turn.max(rotation_angle_deg(
            &laps.run.rotation(i),
            &laps.run.rotation(j),
        ));
        worst_move = worst_move.max(laps.run.position(i).sub(&laps.run.position(j)).norm());
    }
    assert!(
        worst_turn < 0.5,
        "the fourth lap is turned {worst_turn:.2} deg from the first"
    );
    assert!(
        worst_move < 0.1 * across,
        "the fourth lap is {:.0}% of the path's width from the first",
        100.0 * worst_move / across
    );
    assert!(laps.tracker.map_point_count() > 30);
    assert!(
        (180..240).all(|j| laps.map_points[j] >= 8),
        "the pose of the last lap should rest on the map throughout"
    );
}

#[test]
fn the_scale_holds_from_one_keyframe_to_the_next() {
    // Reported travel against true travel is one factor (one camera cannot
    // know which), and once the map exists it must be the same factor all
    // along the walk, through every change of keyframe.
    let walked = run_long(&Take {
        path: &walk,
        frames: 90,
        scene: None,
        blank: (0, 0),
    });
    let factors: Vec<f64> = [30, 45, 60, 75, 89]
        .iter()
        .map(|&i| walked.run.position(i).x / walked.run.truth[i].1.x)
        .collect();
    let (least, most) = factors
        .iter()
        .fold((f64::MAX, f64::MIN), |(lo, hi), f| (lo.min(*f), hi.max(*f)));
    assert!(least > 0.0, "travel to the right is reported to the right");
    assert!(
        most / least < 1.05,
        "reported over true travel varies from {least:.4} to {most:.4}"
    );
    // (The walk does take it through a change of keyframe.)
    assert!(walked.reports[1..].iter().any(|r| r.new_keyframe));
}

#[test]
fn a_step_of_a_centimetre_is_measured_once_the_map_exists() {
    // One centimetre in front of a scene five metres away is a tenth of a
    // degree of parallax: below what two views can tell from nothing, so
    // from the keyframe alone it is reported as no travel at all.
    let stepped = run_long(&Take {
        path: &out_back_and_a_small_step,
        frames: 80,
        scene: None,
        blank: (0, 0),
    });
    // The big move says what one true metre is in reported units.
    let per_metre = stepped.run.position(20).x / stepped.run.truth[20].1.x;
    assert!(per_metre > 0.0);
    let resting = stepped.run.position(59).x / per_metre;
    let after = stepped.run.position(79).x / per_metre;
    assert!(resting.abs() < 0.002, "at rest it reads {resting:.4} m");
    assert!(
        after > 0.006 && after < 0.014,
        "a step of 0.010 m reads {after:.4} m"
    );
    assert!(stepped.map_points[79] >= 30);
}

#[test]
fn something_moving_through_the_scene_does_not_move_the_camera() {
    // A fifth of the scene slides to the right, slowly enough to pass for
    // part of the scene from one frame to the next, while the camera only
    // pans. Its points must neither turn the camera nor make it travel.
    let still = Scene::new(7, 90);
    let sliding = |i: usize| still.with_some_moved(5, &Vec3::new(0.4 * i as f64 / 59.0, 0.0, 0.0));
    let crowded = run_long(&Take {
        path: &slow_pan,
        frames: 60,
        scene: Some(&sliding),
        blank: (0, 0),
    });
    let worst = (0..60)
        .map(|i| rotation_angle_deg(&crowded.run.truth[i].0, &crowded.run.rotation(i)))
        .fold(0.0, f64::max);
    assert!(worst < 0.15, "orientation is {worst:.3} deg off at worst");
    assert!(
        crowded.run.max_displacement() < 0.005,
        "the camera is reported {:.4} from where it stayed",
        crowded.run.max_displacement()
    );
}

#[test]
fn the_map_brings_the_pose_back_after_the_picture_was_lost() {
    // A fifth of a second of nothing while the camera goes on moving and
    // turning. Tracking starts again from where it was when the picture
    // went, which is no longer where the camera is; finding the mapped
    // points again puts it right.
    let unbroken = run_long(&Take {
        path: &sway,
        frames: 91,
        scene: None,
        blank: (0, 0),
    });
    let broken = run_long(&Take {
        path: &sway,
        frames: 91,
        scene: None,
        blank: (50, 56),
    });
    let per_metre = broken.run.position(22).x / broken.run.truth[22].1.x;
    let reach = 0.25 * per_metre; // how far the path goes to either side
    for i in 60..91 {
        let turned = rotation_angle_deg(&broken.run.truth[i].0, &broken.run.rotation(i));
        assert!(turned < 0.4, "frame {i}: orientation {turned:.2} deg off");
        let off = (broken.run.position(i).x - broken.run.truth[i].1.x * per_metre).abs();
        assert!(
            off < 0.15 * reach,
            "frame {i}: position off by {:.0}% of the path's reach",
            100.0 * off / reach
        );
        // And close to what it would have been with no break at all.
        let apart = broken.run.position(i).sub(&unbroken.run.position(i)).norm();
        assert!(
            apart < 0.15 * reach,
            "frame {i}: {apart:.4} from the unbroken run"
        );
    }
    assert!(broken.reports[56].mode == "restarted" || broken.reports[51].mode == "restarted");
    assert!(broken.map_points[60] >= 8, "back on the map soon after");
}

/// `cargo test --release --test tracker_ground_truth -- --ignored --nocapture map_report`
#[test]
#[ignore]
fn map_report() {
    let laps = run_long(&Take {
        path: &lap,
        frames: 241,
        scene: None,
        blank: (0, 0),
    });
    for n in 1..4 {
        let mut worst_turn: f64 = 0.0;
        let mut worst_move: f64 = 0.0;
        for i in 20..60 {
            let j = i + 60 * n;
            worst_turn = worst_turn.max(rotation_angle_deg(
                &laps.run.rotation(i),
                &laps.run.rotation(j),
            ));
            worst_move = worst_move.max(laps.run.position(i).sub(&laps.run.position(j)).norm());
        }
        println!(
            "laps: lap {} against lap 1: turn {worst_turn:.3} deg, position {worst_move:.4}; map {} points; from the map in {} of 60 frames; found again {}",
            n + 1,
            laps.tracker.map_point_count(),
            (60 * n..60 * n + 60).filter(|&j| laps.map_points[j] > 0).count(),
            (60 * n..60 * n + 60).map(|j| laps.reports[j].map_refound).sum::<u32>(),
        );
    }

    let walked = run_long(&Take {
        path: &walk,
        frames: 90,
        scene: None,
        blank: (0, 0),
    });
    for i in [15, 30, 45, 60, 75, 89] {
        println!(
            "walk: frame {i}: reported x {:.4}, true x {:.3}, factor {:.4}; mapped points in use {}",
            walked.run.position(i).x,
            walked.run.truth[i].1.x,
            walked.run.position(i).x / walked.run.truth[i].1.x,
            walked.map_points[i],
        );
    }

    let stepped = run_long(&Take {
        path: &out_back_and_a_small_step,
        frames: 80,
        scene: None,
        blank: (0, 0),
    });
    let per_metre = stepped.run.position(20).x / 0.25;
    for i in [20, 40, 59, 65, 70, 79] {
        println!(
            "step: frame {i}: true x {:.3}, reported in true units {:.4}; mapped points in use {}",
            stepped.run.truth[i].1.x,
            stepped.run.position(i).x / per_metre,
            stepped.map_points[i],
        );
    }

    for blank in [(0, 0), (50, 56)] {
        let lost = run_long(&Take {
            path: &sway,
            frames: 91,
            scene: None,
            blank,
        });
        let per_metre = lost.run.position(22).x / lost.run.truth[22].1.x;
        for i in [49, 57, 62, 70, 90] {
            println!(
                "blank {blank:?}: frame {i}: rotation error {:.3} deg, x {:.4} against {:.4}; mapped points in use {}; {}",
                rotation_angle_deg(&lost.run.truth[i].0, &lost.run.rotation(i)),
                lost.run.position(i).x,
                lost.run.truth[i].1.x * per_metre,
                lost.map_points[i],
                lost.reports[i].mode,
            );
        }
    }
}

// ----- frames let go --------------------------------------------------------

/// The site tests' made-up room with a table in it, made as `ROOM` in
/// `tests/site/site.spec.mjs` makes it (with this file's random numbers),
/// in the room's axes (X right, Y down, Z ahead, the camera starting at the
/// origin): a floor 1.2 below, a wall 4 ahead, and a table top 75 cm high
/// just ahead and to the left, each with things on it to see. Nothing lies
/// on the floor under the table.
fn room_with_a_table() -> Vec<Vec3> {
    let mut rng = Rng::new(41);
    let mut places = Vec::new();
    let on_the_floor = |places: &mut Vec<Vec3>, x: f64, z: f64| {
        if !under_the_table(x, z) {
            places.push(Vec3::new(x, 1.2, z));
        }
    };
    for _ in 0..190 {
        let (x, z) = (-2.5 + 5.6 * rng.uniform(), 1.5 + 2.5 * rng.uniform());
        on_the_floor(&mut places, x, z);
    }
    for _ in 0..340 {
        let (x, y) = (-3.0 + 6.6 * rng.uniform(), -2.9 + 4.1 * rng.uniform());
        places.push(Vec3::new(x, y, 4.0));
    }
    for _ in 0..90 {
        let (x, z) = (-1.5 + 3.6 * rng.uniform(), 0.5 + rng.uniform());
        on_the_floor(&mut places, x, z);
    }
    for _ in 0..30 {
        let (x, z) = (-0.65 + rng.uniform(), 0.25 + 0.8 * rng.uniform());
        places.push(Vec3::new(x, TABLE_TOP, z));
    }
    places
}

/// How far below the camera's start the table's top is.
const TABLE_TOP: f64 = 0.45;

fn under_the_table(x: f64, z: f64) -> bool {
    x > -0.65 && x < 0.35 && z > 0.25 && z < 1.05
}

/// Whether the table's top hides `place` from `eye` (both in the room).
fn hidden_by_the_table(eye: &Vec3, place: &Vec3) -> bool {
    if (place.y - TABLE_TOP).abs() < 1e-9 {
        return false;
    }
    let along = (TABLE_TOP - eye.y) / (place.y - eye.y);
    along > 0.0
        && along < 1.0
        && under_the_table(
            eye.x + along * (place.x - eye.x),
            eye.z + along * (place.z - eye.z),
        )
}

/// The camera of that room at `t` seconds, in the room: looking 35 degrees
/// down at the table, it steps 60 cm to the right and back in twelve
/// seconds, turning a degree or two to either side as it goes.
fn there_and_back(t: f64) -> (Mat3, Vec3) {
    let phase = std::f64::consts::TAU * t / 12.0;
    (
        rot_y(2f64.to_radians() * (2.0 * phase).sin()).mul(&rot_x((-35f64).to_radians())),
        Vec3::new(0.3 * (1.0 - phase.cos()), 0.0, 0.0),
    )
}

/// What became of a session in the room with the table.
struct AtTheTable {
    run: Run,
    reports: Vec<quar_engine::tracker::FrameReport>,
    /// What the hit-testing page would read off each frame where it says
    /// "NN cm up": NN.
    readings: Vec<Option<f64>>,
    /// Whether the middle of the picture truly looks at the table's top.
    on_the_table: Vec<bool>,
    /// How far beside the table's top the line through the middle of the
    /// picture passes, at the top's height (0 where it meets the top).
    beside_the_table: Vec<f64>,
}

/// What the hit-testing page says the middle of the picture lands on, where
/// it says it is so many centimetres above the floor (`landingOn` in
/// `docs/assets/quar-demo.js`): the floor found tells how many units make a
/// metre, as it lies 1.2 m below where the phone started.
fn page_reading(tracker: &Tracker6DoF, w: u32, h: u32) -> Option<f64> {
    let floor = tracker.surfaces().iter().find(|surface| surface.floor)?;
    let below = -floor.centre.dot(&floor.normal);
    if below <= 0.05 {
        return None;
    }
    let hit = tracker.landing_at(w as f64 / 2.0, h as f64 / 2.0)?;
    if hit.upright {
        return None;
    }
    let height = hit.position.sub(&floor.centre).dot(&tracker.up());
    let metres = height / (below / 1.2);
    if hit.surface == Some(floor.id) || metres.abs() < 0.08 || height < 0.0 {
        return None;
    }
    Some(100.0 * metres)
}

/// The room with the table seen along `there_and_back` by a phone held
/// upright (360 by 640), given to the tracker only at `times_ms` and with
/// those times, camera only, with the orientation sensor saying how the
/// phone is held. The run is in the tracker's world (the first camera's
/// axes).
fn at_the_table_given_at(times_ms: &[f64]) -> AtTheTable {
    let (w, h): (u32, u32) = (360, 640);
    let places = room_with_a_table();
    let (r0, _) = there_and_back(0.0);
    let to_world = |room: &Vec3| r0.transpose().mul_vec(room);
    let up = to_world(&Vec3::new(0.0, -1.0, 0.0));
    let scene = Scene::of_points(41, &places.iter().map(to_world).collect::<Vec<_>>());
    let intrinsics = Intrinsics::tracker_default(w, h);
    let mut noise = Rng::new(1234);
    let mut sensor_noise = Rng::new(77);
    let mut tracker = Tracker6DoF::new(w, h);
    let mut out = AtTheTable {
        run: Run {
            poses: Vec::new(),
            truth: Vec::new(),
            intrinsics,
        },
        reports: Vec::new(),
        readings: Vec::new(),
        on_the_table: Vec::new(),
        beside_the_table: Vec::new(),
    };
    let mut next_tilt_ms = -40.0;
    for &time_ms in times_ms {
        let (orientation, eye) = there_and_back(time_ms / 1000.0);
        let (r_wc, centre) = (r0.transpose().mul(&orientation), to_world(&eye));
        // The orientation sensor, every 40 ms, as in the site tests.
        while next_tilt_ms <= time_ms {
            let held = r0
                .transpose()
                .mul(&there_and_back(next_tilt_ms.max(0.0) / 1000.0).0);
            let (beta, gamma) = orientation_reading(&held, &up, 0.2, &mut sensor_noise);
            tracker.push_orientation(next_tilt_ms, 0.0, beta, gamma, 0.0);
            next_tilt_ms += 40.0;
        }
        let seen = scene.without(&|world: &Vec3| hidden_by_the_table(&eye, &r0.mul_vec(world)));
        let frame = render(
            &seen,
            &intrinsics,
            w as usize,
            h as usize,
            &r_wc,
            &centre,
            9.0,
            1.5,
            &mut noise,
        );
        let pose = tracker
            .process_frame_at(&frame, w, h, time_ms)
            .expect("the tracker returns a pose for every frame");
        out.run.poses.push(pose);
        out.run.truth.push((r_wc, centre));
        out.reports.push(tracker.frame_report());
        out.readings.push(page_reading(&tracker, w, h));
        let ahead = orientation.mul_vec(&Vec3::new(0.0, 0.0, 1.0));
        let along = (TABLE_TOP - eye.y) / ahead.y;
        let (x, z) = (eye.x + along * ahead.x, eye.z + along * ahead.z);
        out.on_the_table
            .push(ahead.y > 0.0 && under_the_table(x, z));
        let outside = |v: f64, from: f64, to: f64| (from - v).max(v - to).max(0.0);
        out.beside_the_table
            .push(outside(x, -0.65, 0.35).hypot(outside(z, 0.25, 1.05)));
        if std::env::var("QUAR_TRACE").is_ok() {
            let i = out.run.poses.len() - 1;
            let report = tracker.frame_report();
            eprintln!(
                "{:7.0} ms {:10} orientation off by {:.2} deg, x {:.3} (truly {:.3}); matches {} turn {} travel {} parallax {:.2} share {:.2} map {}/{} reading {:?} beside the table {:.2}",
                time_ms,
                report.mode,
                rotation_angle_deg(&r_wc, &out.run.rotation(i)),
                out.run.position(i).x,
                centre.x,
                report.matches,
                report.turn_inliers,
                report.travel_inliers,
                report.parallax_deg,
                report.travel_share,
                report.map_points,
                report.map_size,
                out.readings[i].map(|r| r.round()),
                out.beside_the_table[i],
            );
        }
    }
    out
}

/// Frames at an even rate, `per_second`, for `seconds`.
fn even_times(per_second: f64, seconds: f64) -> Vec<f64> {
    (0..(seconds * per_second) as usize)
        .map(|i| i as f64 * 1000.0 / per_second)
        .collect()
}

/// About `per_second` frames a second for `seconds`, at uneven gaps: each
/// from a tenth of the usual gap to 1.9 times it.
fn uneven_times_at(per_second: f64, seed: u64, seconds: f64) -> Vec<f64> {
    let mut rng = Rng::new(seed);
    let mut times = Vec::new();
    let mut t = 0.0;
    while t < seconds * 1000.0 {
        times.push(t);
        t += 1000.0 / per_second * (1.0 + rng.symmetric(0.9));
    }
    times
}

/// Thirty frames a second for `seconds`, but for a stall of `stall_ms` every
/// `every_ms` (a page held up by something else: the frames that came
/// meanwhile were let go), the first at `first_ms`.
fn stalling_times(stall_ms: f64, every_ms: f64, first_ms: f64, seconds: f64) -> Vec<f64> {
    let mut times = Vec::new();
    let mut t = 0.0;
    let mut next_stall = first_ms;
    while t < seconds * 1000.0 {
        times.push(t);
        if t >= next_stall {
            t += stall_ms;
            next_stall += every_ms;
        } else {
            t += 1000.0 / 30.0;
        }
    }
    times
}

/// `cargo test --release --test tracker_ground_truth -- --ignored --nocapture report_frames_let_go`
/// (`QUAR_SEEDS=1,2,3` for other uneven gaps, `QUAR_RATES=15,8` for other
/// rates, `QUAR_STALLS=200,400` for thirty a second with stalls of so many
/// milliseconds instead).
#[test]
#[ignore]
fn report_frames_let_go() {
    let list = |name: &str, default: &str| -> Vec<f64> {
        std::env::var(name)
            .unwrap_or(default.to_string())
            .split(',')
            .filter_map(|v| v.trim().parse().ok())
            .collect()
    };
    let seeds = list("QUAR_SEEDS", "1,2,3,4,5,6,7,8,9,10,11,12");
    let rates = list("QUAR_RATES", "30,15,10,8,3");
    let mut stalls = Vec::new();
    for stall in list("QUAR_STALLS", "") {
        for first in [500.0, 1100.0, 1700.0] {
            stalls.push((
                format!("stalls of {stall} ms from {first}"),
                stalling_times(stall, 1500.0, first, 12.0),
            ));
        }
    }
    let rates = if stalls.is_empty() { rates } else { Vec::new() };
    for (name, times) in stalls {
        let session = at_the_table_given_at(&times);
        let held = session.reports.iter().filter(|r| r.mode == "held").count();
        let off = |i: usize| rotation_angle_deg(&session.run.truth[i].0, &session.run.rotation(i));
        let worst = (0..times.len()).map(off).fold(0.0, f64::max);
        let mean = (0..times.len()).map(off).sum::<f64>() / times.len() as f64;
        let on_table: Vec<f64> = (0..times.len())
            .filter(|&i| session.on_the_table[i])
            .filter_map(|i| session.readings[i])
            .collect();
        let low = on_table.iter().cloned().fold(f64::INFINITY, f64::min);
        let high = on_table.iter().cloned().fold(0.0, f64::max);
        println!(
            "{name:32} {:3} frames, {held:2} held; orientation off by {mean:5.2} deg on average, {worst:5.2} at worst; over the table {} readings, {low:.0} to {high:.0} cm",
            times.len(),
            on_table.len(),
        );
    }
    for per_second in rates {
        let mut cases = vec![(
            format!("{per_second} a second, evenly"),
            even_times(per_second, 12.0),
        )];
        if per_second < 30.0 {
            for &seed in &seeds {
                cases.push((
                    format!("{per_second} a second, unevenly ({seed})"),
                    uneven_times_at(per_second, seed as u64, 12.0),
                ));
            }
        }
        for (name, times) in cases {
            let session = at_the_table_given_at(&times);
            let held = session.reports.iter().filter(|r| r.mode == "held").count();
            let off =
                |i: usize| rotation_angle_deg(&session.run.truth[i].0, &session.run.rotation(i));
            let first_part = (0..times.len()).filter(|&i| times[i] < 8000.0);
            let worst_first = first_part.map(off).fold(0.0, f64::max);
            let worst = (0..times.len()).map(off).fold(0.0, f64::max);
            let first = (0..times.len()).find_map(|i| session.readings[i].map(|r| (times[i], r)));
            let on_table: Vec<f64> = (0..times.len())
                .filter(|&i| session.on_the_table[i])
                .filter_map(|i| session.readings[i])
                .collect();
            let low = on_table.iter().cloned().fold(f64::INFINITY, f64::min);
            let high = on_table.iter().cloned().fold(0.0, f64::max);
            let beside = (0..times.len())
                .filter(|&i| session.beside_the_table[i] >= 0.1 && session.readings[i].is_some())
                .count();
            println!(
                "{name:32} {:3} frames, {held:2} held; orientation off by {worst_first:5.2} deg at worst to 8 s, {worst:5.2} in all; first reading {}; over the table {} readings, {low:.0} to {high:.0} cm; {beside} a step beside it",
                times.len(),
                first.map_or("none".to_string(), |(t, r)| format!("{r:.0} cm at {:.1} s", t / 1000.0)),
                on_table.len(),
            );
        }
    }
}

/// The site tests read the table's height off the hit-testing page in this
/// room, on frames from the made-up camera. On a laptop running six of them
/// at once, the tracker was handed two to five frames a second, unevenly,
/// and two runs in twelve read the table 19 and 26 cm high; the site test
/// now draws the room a thirtieth of a second a picture (`paced`), so that
/// a busy machine slows the room down. This holds what the tracker does
/// with frames that come unevenly at about fifteen a second (gaps from a
/// hundred and fiftieth of a second to an eighth): the page reads the
/// table right whenever it looks at it and never reads the floor beside
/// it as raised, and the orientation stays within a degree and a half.
/// Over twelve sets of gaps (`report_frames_let_go`) the table read 61 to
/// 73 cm and the orientation was within 1.13 degrees. Fewer frames do
/// worse: at ten a second one set of twelve read the table 97 to 99 cm, at
/// eight two read the floor beside it 8 or 9 cm up, and at three seven
/// never read the table at all.
#[test]
fn frames_that_come_unevenly_fifteen_a_second_read_the_table_right() {
    for seed in [1, 2] {
        let times = uneven_times_at(15.0, seed, 12.0);
        let session = at_the_table_given_at(&times);
        let worst = (0..times.len())
            .map(|i| rotation_angle_deg(&session.run.truth[i].0, &session.run.rotation(i)))
            .fold(0.0, f64::max);
        assert!(
            worst < 1.5,
            "gaps {seed}: the orientation {worst:.2} degrees off at worst"
        );
        let over_the_table: Vec<f64> = (0..times.len())
            .filter(|&i| session.on_the_table[i])
            .filter_map(|i| session.readings[i])
            .collect();
        assert!(
            over_the_table.len() >= 30,
            "gaps {seed}: the table read in {} frames",
            over_the_table.len()
        );
        for reading in &over_the_table {
            assert!(
                *reading > 55.0 && *reading < 95.0,
                "gaps {seed}: the table read {reading:.0} cm high (75 in the room)"
            );
        }
        // And nothing read as raised where the floor is, a step from the
        // table's edge (at the edge itself the ring can rest on the last of
        // the table's points).
        for ((time, beside), reading) in times
            .iter()
            .zip(&session.beside_the_table)
            .zip(&session.readings)
        {
            assert!(
                *beside < 0.1 || reading.is_none(),
                "gaps {seed}: {:.0} cm up read {beside:.2} m beside the table, at {:.1} s",
                reading.unwrap_or(0.0),
                time / 1000.0
            );
        }
    }
}
