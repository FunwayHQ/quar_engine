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
}

impl Feed {
    fn camera_only() -> Self {
        Feed {
            gyro: None,
            frame_times: true,
            blank: (0, 0),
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
    let scene = Scene::new(7, 90);
    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(1234);
    let mut gyro_noise = Rng::new(99);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    tracker.set_smoothing(0.0);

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
        assert!(
            (12..45).contains(&used_from),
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
        frame_times: true,
        blank,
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
