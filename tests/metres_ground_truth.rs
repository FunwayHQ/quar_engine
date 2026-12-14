//! Ground-truth tests for real distances: the tracker puts its world in
//! metres with the accelerometer.
//!
//! A room is drawn along a known camera path, as a phone held out at it and
//! swayed side to side would see it, and the frames, a gyroscope, an
//! orientation sensor and an accelerometer are fed to the tracker as a page
//! feeds them. The room is in metres. Before the measure the tracker's world
//! is in units of its own; after it, how far the tracker says the camera
//! went must be how far it went.
//!
//! `cargo test --release --test metres_ground_truth -- --ignored --nocapture report`
//! prints every session, stretch by stretch with `QUAR_STRETCHES=1`.

mod common;

use common::*;
use quar_engine::tracker::gyro::AxisOrder;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::metres::{Units, Waiting};
use quar_engine::tracker::Tracker6DoF;
use std::f64::consts::TAU;
use std::sync::OnceLock;

const WIDTH: u32 = 480;
const HEIGHT: u32 = 360;
const FRAME_MS: f64 = 1000.0 / 30.0;

// The room, in its own axes: X right, Y down (gravity), Z forward, with the
// camera starting about the origin, 1.3 above the floor.
const FLOOR: f64 = 1.3;
const BACK_WALL: f64 = 2.6;
const LEFT_WALL: f64 = -1.6;

/// How the phone is held.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Hand {
    /// Held out at the room and swayed side to side, about 15 cm either
    /// way, a little up and down and to and fro, turning a few degrees as a
    /// hand does.
    Swaying,
    /// Held as still as a hand holds it.
    Still,
    /// Turned to and fro on the spot (by the wrist: the camera moves a
    /// little on the arc).
    Turning,
}

/// The camera in the room at `t` seconds.
fn held(hand: Hand, t: f64) -> (Mat3, Vec3) {
    let wobble = Vec3::new(
        0.002 * (TAU * 1.3 * t).sin(),
        0.0015 * (TAU * 0.8 * t + 1.0).sin(),
        0.001 * (TAU * 1.1 * t + 2.0).sin(),
    );
    let (yaw, centre) = match hand {
        Hand::Swaying => (
            4.0 * (TAU * 0.3 * t).sin(),
            Vec3::new(
                0.15 * (TAU * 0.45 * t).sin() + 0.02 * (TAU * 1.7 * t + 1.0).sin(),
                0.03 * (TAU * 0.9 * t + 0.5).sin(),
                0.04 * (TAU * 0.35 * t + 2.0).sin(),
            ),
        ),
        Hand::Still => (0.5 * (TAU * 0.3 * t).sin(), Vec3::zero()),
        Hand::Turning => {
            // About a wrist 12 cm behind and below the camera.
            let yaw = 12.0 * (TAU * 0.4 * t).sin();
            let wrist = Vec3::new(0.0, 0.05, -0.12);
            let arm = rot_y(yaw.to_radians()).mul_vec(&wrist.scale(-1.0));
            (yaw, wrist.add(&arm))
        }
    };
    let pitch = -(14.0 + 2.0 * (TAU * 0.5 * t).sin());
    let roll = 1.5 * (TAU * 0.6 * t + 0.3).sin();
    let orientation = rot_y(yaw.to_radians())
        .mul(&rot_x(pitch.to_radians()))
        .mul(&rot_z(roll.to_radians()));
    (orientation, centre.add(&wobble))
}

/// The room's points: a floor, the wall ahead and the wall to the left,
/// each with things on it to see, and a few things standing about.
fn room_places() -> Vec<Vec3> {
    let mut rng = Rng::new(2027);
    let mut places = Vec::new();
    for _ in 0..450 {
        places.push(Vec3::new(
            rng.symmetric(1.6),
            FLOOR,
            0.5 + 2.1 * rng.uniform(),
        ));
    }
    for _ in 0..450 {
        places.push(Vec3::new(
            rng.symmetric(1.6),
            -1.2 + 2.5 * rng.uniform(),
            BACK_WALL,
        ));
    }
    for _ in 0..200 {
        places.push(Vec3::new(
            LEFT_WALL,
            -1.2 + 2.5 * rng.uniform(),
            0.8 + 1.8 * rng.uniform(),
        ));
    }
    for _ in 0..120 {
        places.push(Vec3::new(
            rng.symmetric(1.2),
            -0.3 + 1.5 * rng.uniform(),
            1.2 + 1.2 * rng.uniform(),
        ));
    }
    places
}

/// What a session is given besides the frames.
#[derive(Clone, Copy)]
struct Take {
    hand: Hand,
    seconds: f64,
    accel: AccelModel,
    /// Milliseconds between accelerometer readings.
    every_ms: f64,
    /// A thing is placed on an anchor this many seconds in.
    anchor_at: Option<f64>,
}

impl Take {
    fn swaying() -> Self {
        Take {
            hand: Hand::Swaying,
            seconds: 10.0,
            accel: AccelModel::iphone(),
            every_ms: 1000.0 / 60.0,
            anchor_at: Some(1.5),
        }
    }
}

/// What the tracker made of a session.
struct Session {
    tracker: Tracker6DoF,
    /// The tracker's positions and the true ones (metres, the first
    /// camera's frame), frame by frame.
    estimates: Vec<Vec3>,
    truth: Vec<Vec3>,
    /// When the world was put in metres (seconds), and by what factor.
    measured: Option<(f64, f64)>,
    /// Stretches compared: second, metres per unit, agreement.
    stretches: Vec<(f64, f64, f64)>,
    /// The anchor: its number, and where it was placed (tracker's world).
    anchor: Option<(u32, Vec3)>,
}

impl Session {
    /// The tracker's units per metre over frames `from..to`, by how far it
    /// says the camera was from where it began against how far it was.
    fn units_per_metre(&self, from: usize, to: usize) -> f64 {
        let (mut both, mut truth) = (0.0, 0.0);
        for i in from..to.min(self.truth.len()) {
            both += self.estimates[i].dot(&self.truth[i]);
            truth += self.truth[i].dot(&self.truth[i]);
        }
        both / truth
    }

    /// The first frame after the world was put in metres.
    fn measured_from(&self) -> Option<usize> {
        self.measured
            .map(|(at, _)| (at * 1000.0 / FRAME_MS).round() as usize + 1)
    }
}

fn run(take: &Take) -> Session {
    let (r0, c0) = held(take.hand, 0.0);
    let to_world = |room: &Vec3| r0.transpose().mul_vec(&room.sub(&c0));
    let scene = Scene::of_points(31, &room_places().iter().map(to_world).collect::<Vec<_>>());
    let pose = |t_ms: f64| {
        let (orientation, centre) = held(take.hand, t_ms / 1000.0);
        (r0.transpose().mul(&orientation), to_world(&centre))
    };
    let up = r0.transpose().mul_vec(&Vec3::new(0.0, -1.0, 0.0));

    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(4321);
    let mut sensor_noise = Rng::new(77);
    let mut accel_noise = Rng::new(91);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    // The phone has been here before: how its gyroscope reads is known.
    let gyro = GyroModel::iphone();
    assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));

    let orientation = |t_ms: f64| pose(t_ms).0;
    let mut next_rate_ms = -200.0;
    let mut next_tilt_ms = -50.0;
    let mut next_accel_ms = -200.0;
    let frames = (take.seconds * 1000.0 / FRAME_MS) as usize;
    let mut session = Session {
        tracker: Tracker6DoF::new(WIDTH, HEIGHT),
        estimates: Vec::new(),
        truth: Vec::new(),
        measured: None,
        stretches: Vec::new(),
        anchor: None,
    };
    for i in 0..frames {
        let shown_ms = i as f64 * FRAME_MS;
        let (r_wc, centre) = pose(shown_ms);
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
        let stamped_ms = shown_ms + gyro.frame_delay_ms;
        while next_rate_ms <= stamped_ms {
            let (alpha, beta, gamma) =
                gyro_reading(&orientation, next_rate_ms, &gyro, &mut sensor_noise);
            tracker.push_rotation_rate(next_rate_ms, alpha, beta, gamma, 0.0);
            next_rate_ms += 10.0;
        }
        while next_tilt_ms <= stamped_ms {
            let (beta, gamma) = orientation_reading(
                &orientation(next_tilt_ms.max(0.0)),
                &up,
                0.4,
                &mut sensor_noise,
            );
            tracker.push_orientation(next_tilt_ms, 0.0, beta, gamma, 0.0);
            next_tilt_ms += 1000.0 / 60.0;
        }
        while next_accel_ms <= stamped_ms {
            let (linear, with_gravity) =
                acceleration_reading(&pose, next_accel_ms, &up, &take.accel, &mut accel_noise);
            tracker.push_acceleration(next_accel_ms, linear, with_gravity, 0.0);
            next_accel_ms += take.every_ms;
        }
        let estimate = tracker
            .process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
            .expect("a pose for every frame");
        let report = tracker.frame_report();
        if report.metres_stretch != 0.0 {
            session.stretches.push((
                shown_ms / 1000.0,
                report.metres_stretch as f64,
                report.metres_agreement as f64,
            ));
        }
        if report.metres_applied != 0.0 {
            session.measured = Some((shown_ms / 1000.0, report.metres_applied as f64));
        }
        if take
            .anchor_at
            .is_some_and(|at| session.anchor.is_none() && shown_ms / 1000.0 >= at)
        {
            // Something is put where the camera looks, a metre or so on.
            let ahead = quaternion_to_matrix(&estimate.rotation).mul_vec(&Vec3::new(0.0, 0.0, 1.0));
            let t = estimate.translation;
            let place = Vec3::new(t[0] as f64, t[1] as f64, t[2] as f64)
                .add(&ahead.scale(tracker.get_scale() as f64));
            session.anchor = tracker.place_anchor(place).map(|id| (id, place));
        }
        let t = estimate.translation;
        session
            .estimates
            .push(Vec3::new(t[0] as f64, t[1] as f64, t[2] as f64));
        session.truth.push(centre);
    }
    session.tracker = tracker;
    session
}

fn swaying() -> &'static Session {
    static SESSION: OnceLock<Session> = OnceLock::new();
    SESSION.get_or_init(|| run(&Take::swaying()))
}

/// `cargo test --release --test metres_ground_truth -- --ignored --nocapture report`
#[test]
#[ignore]
fn report() {
    let standard = AccelModel {
        reversed: false,
        ..AccelModel::iphone()
    };
    let cases: [(&str, Take); 6] = [
        ("swaying, as an iPhone reads", Take::swaying()),
        (
            "swaying, the standard's sign",
            Take {
                accel: standard,
                ..Take::swaying()
            },
        ),
        (
            "swaying, with gravity only",
            Take {
                accel: AccelModel {
                    gravity_only: true,
                    ..standard
                },
                ..Take::swaying()
            },
        ),
        (
            "swaying, five readings a second",
            Take {
                every_ms: 200.0,
                ..Take::swaying()
            },
        ),
        (
            "held still",
            Take {
                hand: Hand::Still,
                ..Take::swaying()
            },
        ),
        (
            "turned on the spot",
            Take {
                hand: Hand::Turning,
                ..Take::swaying()
            },
        ),
    ];
    for (name, take) in cases.iter() {
        let session = run(take);
        let frames = session.truth.len();
        let before = session.units_per_metre(0, session.measured_from().unwrap_or(frames));
        let after = session
            .measured_from()
            .map(|from| session.units_per_metre(from, frames));
        println!(
            "{name:34} units {:8} waiting {:9} measured {:16} units per metre before {before:.3}{}",
            session.tracker.units().name(),
            session.tracker.metres_waiting_for().name(),
            session
                .measured
                .map(|(at, factor)| format!("at {at:.1} s by {factor:.3}"))
                .unwrap_or_else(|| "never".into()),
            after
                .map(|after| format!(", after {after:.3}"))
                .unwrap_or_default(),
        );
        if std::env::var("QUAR_STRETCHES").is_ok() {
            for (at, per_unit, agreement) in &session.stretches {
                println!("    {at:5.2} s  {per_unit:7.3} m per unit  agreement {agreement:6.3}");
            }
        }
    }
}

#[test]
fn a_phone_swayed_in_a_room_puts_the_world_in_metres() {
    let session = swaying();
    let tracker = &session.tracker;
    assert_eq!(tracker.units(), Units::Metres);
    assert_eq!(tracker.metres_waiting_for(), Waiting::Nothing);
    let (at, factor) = session.measured.expect("the world was put in metres");
    assert!(at < 7.0, "put in metres only at {at:.1} s");
    // The factor is metres per unit of the world as it was.
    let from = session.measured_from().unwrap();
    let before = session.units_per_metre(0, from);
    assert!(
        (factor * before - 1.0).abs() < 0.05,
        "the world was multiplied by {factor:.3}, where {before:.3} units made a metre"
    );
    // After it, the tracker's positions are in metres.
    let after = session.units_per_metre(from, session.truth.len());
    assert!((after - 1.0).abs() < 0.07, "{after:.3} units per metre");
    // The readings came as WebKit gives them.
    assert_eq!(tracker.acceleration_reversed(), Some(true));
    // And what it says since keeps close to the world's units.
    let check = tracker.metres_per_unit().expect("stretches agreed since");
    assert!(
        (check - 1.0).abs() < 0.1,
        "{check:.3} metres per unit since"
    );
}

#[test]
fn what_was_anchored_before_keeps_its_place_and_its_size() {
    let session = swaying();
    let (factor_at, factor) = session.measured.expect("measured");
    let (id, placed) = session.anchor.expect("an anchor was placed");
    assert!(factor_at > 1.5, "the anchor came first");
    let (now, _, scaled) = session.tracker.anchor(id).expect("kept");
    // The world under it was made `factor` times larger, and it with it.
    assert!((scaled - factor).abs() < 1e-6, "{scaled} against {factor}");
    let expected = placed.scale(factor);
    assert!(
        now.sub(&expected).norm() < 0.02 * expected.norm(),
        "{now:?} against {expected:?}"
    );
}

#[test]
fn either_sign_and_either_reading_will_do() {
    let standard = AccelModel {
        reversed: false,
        gravity_only: true,
        ..AccelModel::iphone()
    };
    let session = run(&Take {
        accel: standard,
        seconds: 8.0,
        anchor_at: None,
        ..Take::swaying()
    });
    assert_eq!(session.tracker.units(), Units::Metres);
    assert_eq!(session.tracker.acceleration_reversed(), Some(false));
    let from = session.measured_from().unwrap();
    let after = session.units_per_metre(from, session.truth.len());
    assert!((after - 1.0).abs() < 0.07, "{after:.3} units per metre");
}

#[test]
fn readings_too_far_apart_measure_nothing() {
    let session = run(&Take {
        every_ms: 200.0,
        seconds: 6.0,
        anchor_at: None,
        ..Take::swaying()
    });
    assert_eq!(session.tracker.units(), Units::Assumed);
    assert_eq!(session.measured, None);
    assert_eq!(session.tracker.metres_waiting_for(), Waiting::Readings);
}

#[test]
fn a_phone_held_still_or_turned_on_the_spot_is_not_measured() {
    for hand in [Hand::Still, Hand::Turning] {
        let session = run(&Take {
            hand,
            seconds: 6.0,
            anchor_at: None,
            ..Take::swaying()
        });
        assert_eq!(session.measured, None, "{hand:?}");
        assert_eq!(session.tracker.units(), Units::Assumed, "{hand:?}");
        assert_ne!(
            session.tracker.metres_waiting_for(),
            Waiting::Nothing,
            "{hand:?}"
        );
    }
}
