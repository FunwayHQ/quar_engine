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
//! Then the phone is turned round to the wall behind with a hand over the
//! lens, swayed there and turned back: what the tracker maps of the wall
//! behind begins a part of the map of its own. The picture cannot say how
//! large that is (the wall is half as far as the one before); the
//! accelerometer, which went on all the while, has it in metres from its
//! first point.
//!
//! `cargo test --release --test metres_ground_truth -- --ignored --nocapture report`
//! prints every session.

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
/// The wall behind the camera as it starts, nearer than the one ahead.
const WALL_BEHIND: f64 = -1.3;

/// How the phone is held.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Hand {
    /// Held out at the room and swayed side to side, about 15 cm either
    /// way, a little up and down and to and fro, turning a few degrees as a
    /// hand does.
    Swaying,
    /// The same, but at a quarter of the pace: what is felt hardly tells
    /// anything apart for the first seconds.
    Slowly,
    /// Held as still as a hand holds it.
    Still,
    /// Turned to and fro on the spot (by the wrist: the camera moves a
    /// little on the arc).
    Turning,
    /// Swayed at the wall ahead until `TURN_AT`, then turned round to the
    /// wall behind, which is half as far, in `over` seconds, swayed there
    /// (side to side as it is seen), and, from `back_at` seconds if given,
    /// turned back to the wall ahead in as long and swayed there again.
    TurnedRound { over: f64, back_at: Option<f64> },
    /// Swayed at the wall ahead until `WALK_AT`, then carried along it
    /// (`wall_places`) at a walk, the phone looking up and down the wall as
    /// it goes.
    Walking,
}

/// When a phone held `Walking` sets out (seconds), and how fast it goes
/// (metres per second).
const WALK_AT: f64 = 6.0;
const PACE: f64 = 0.7;
/// How long that walk lasts (seconds).
const WALKED: f64 = 24.0;

/// How much of the contrast is left where the light is low.
const LOW_LIGHT: f64 = 0.12;

/// When a phone held `TurnedRound` begins to turn, in seconds.
const TURN_AT: f64 = 8.0;
/// How long it takes to turn round (seconds).
const TURN_OVER: f64 = 1.5;
/// When the phone turned round with the lens covered is turned back.
const BACK_AT: f64 = 17.0;

/// How far round (degrees) a phone held `hand` has been turned from the
/// wall ahead at `t` seconds, by the person rather than by the hand's sway.
fn turned_round(hand: Hand, t: f64) -> f64 {
    let Hand::TurnedRound { over, back_at } = hand else {
        return 0.0;
    };
    let smooth = |s: f64| {
        let s = s.clamp(0.0, 1.0);
        s * s * (3.0 - 2.0 * s)
    };
    let back = back_at.map_or(0.0, |at| smooth((t - at) / over));
    -180.0 * (smooth((t - TURN_AT) / over) - back)
}

/// The camera in the room at `t` seconds.
fn held(hand: Hand, t: f64) -> (Mat3, Vec3) {
    let wobble = Vec3::new(
        0.002 * (TAU * 1.3 * t).sin(),
        0.0015 * (TAU * 0.8 * t + 1.0).sin(),
        0.001 * (TAU * 1.1 * t + 2.0).sin(),
    );
    let sway = Vec3::new(
        0.15 * (TAU * 0.45 * t).sin() + 0.02 * (TAU * 1.7 * t + 1.0).sin(),
        0.03 * (TAU * 0.9 * t + 0.5).sin(),
        0.04 * (TAU * 0.35 * t + 2.0).sin(),
    );
    let (yaw, centre) = match hand {
        Hand::Slowly => {
            let (slow, side) = (t / 4.0, 0.25 * (TAU * 0.11 * t).sin());
            let rise = 0.03 * (TAU * 0.9 * slow + 0.5).sin();
            let ahead = 0.04 * (TAU * 0.35 * slow + 2.0).sin();
            (4.0 * (TAU * 0.3 * slow).sin(), Vec3::new(side, rise, ahead))
        }
        Hand::Swaying => (4.0 * (TAU * 0.3 * t).sin(), sway),
        Hand::TurnedRound { .. } => {
            let round = turned_round(hand, t);
            (
                round + 4.0 * (TAU * 0.3 * t).sin(),
                rot_y(round.to_radians()).mul_vec(&sway),
            )
        }
        Hand::Walking => {
            // It comes up to its pace within a second, bobs with each step
            // and rolls from foot to foot.
            let walked = (t - WALK_AT).max(0.0);
            let begun = walked.min(1.0);
            let way = if walked < 1.0 {
                walked * walked * walked * (1.0 - 0.5 * walked)
            } else {
                walked - 0.5
            };
            let steps = Vec3::new(
                0.015 * (TAU * 1.8 * t).sin(),
                0.02 * (TAU * 1.8 * t + 1.0).cos(),
                0.015 * (TAU * 0.9 * t).sin(),
            );
            (
                4.0 * (TAU * 0.3 * t).sin() + begun * 45.0 * (TAU * 0.3 * walked).sin(),
                sway.scale(1.0 - 0.7 * begun)
                    .add(&steps.scale(begun))
                    .add(&Vec3::new(PACE * way, 0.0, 0.0)),
            )
        }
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
    // Behind the camera as it starts, and so never in view of a phone that
    // is not turned round: the wall there and the floor before it. (Added
    // last, so that every place and texture before them is as it was.)
    for _ in 0..450 {
        places.push(Vec3::new(
            rng.symmetric(1.6),
            -1.2 + 2.5 * rng.uniform(),
            WALL_BEHIND,
        ));
    }
    for _ in 0..150 {
        places.push(Vec3::new(
            rng.symmetric(1.6),
            FLOOR,
            WALL_BEHIND + 0.8 * rng.uniform(),
        ));
    }
    places
}

/// A long wall that comes nearer and goes back, bay by bay, with a floor
/// before it: whatever is in view as the phone is carried along it is gone a
/// few seconds later, and nothing says that what follows is as large.
fn wall_places() -> Vec<Vec3> {
    let mut rng = Rng::new(2031);
    let mut places = Vec::new();
    let length = PACE * WALKED + 5.0;
    for _ in 0..(50.0 * length) as usize {
        let along = -2.5 + length * rng.uniform();
        let bay = [2.6, 1.7, 3.2, 2.0][(along + 2.5) as usize / 3 % 4];
        places.push(Vec3::new(along, -1.2 + 2.5 * rng.uniform(), bay));
    }
    for _ in 0..(50.0 * length) as usize {
        let along = -2.5 + length * rng.uniform();
        places.push(Vec3::new(along, FLOOR, 1.0 + 1.6 * rng.uniform()));
    }
    places
}

/// What a page that stood still hears of the readings it missed, stamped
/// with the moment it woke.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Missed {
    Nothing,
    /// Of each sensor the newest alone, as on Android.
    Newest,
    /// All at once, as on an iPhone.
    AllAtOnce,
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
    /// While the lens is covered, if it is (seconds from, to).
    covered: Option<(f64, f64)>,
    /// While the light is low, if it is (seconds from, to): all is drawn
    /// there, but next to nothing stands out as the tracker asks of a corner.
    dim: Option<(f64, f64)>,
    /// Which throw of the camera's noise it is.
    throw: u64,
    /// While the page stands still, if it does (seconds from, to), as one
    /// that loads a model on a tap: no frame comes and no sensor's reading,
    /// and the phone moves on.
    asleep: Option<(f64, f64)>,
    /// What it hears afterwards of the readings it missed.
    missed: Missed,
    /// Only every so many pictures come, as on a slow phone (with 1, all),
    /// and each shows a moment up to so many milliseconds before its time.
    every: usize,
    stamped_late: f64,
    /// From when to when (seconds) no reading comes, while the pictures do.
    silent: Option<(f64, f64)>,
    /// The page starts over (`reset`) at this second.
    begun_again: Option<f64>,
    /// The field of view the page tells, where it is not the camera's (which
    /// is 70 degrees), and how far it may be wrong.
    lens_told: Option<(f64, f64)>,
    /// The phone is turned on its side, back, or from one side to the other:
    /// from when (seconds), and the screen's angle from then on (degrees; it
    /// takes `TIPPED_OVER`). The pictures come turned from where 30 degrees
    /// are left, and the angle is told so many seconds later; with no `angle_late` it is
    /// told as it was at first, as by a page that does not follow it.
    tipped: &'static [(f64, f64)],
    angle_late: Option<f64>,
    /// Held with its top down all the while, the page not turning with it (as
    /// Safari on an iPhone does not), and no word of its orientation.
    top_down: bool,
    /// The pictures come so many milliseconds after the readings; and the
    /// phone is one the page knows, or it has to be found out.
    pictures_late: f64,
    known: bool,
}

/// How long it takes to turn the phone on its side (seconds).
const TIPPED_OVER: f64 = 0.6;

impl Take {
    /// How far the phone is turned at `t` seconds against how it was held at
    /// first, and the angle of the screen that its pictures go by.
    fn tipping(&self, t: f64) -> (f64, f64) {
        let mut held = (0.0, 0.0);
        for &(from, angle) in self.tipped {
            let s = ((t - from) / TIPPED_OVER).clamp(0.0, 1.0);
            held.0 += (angle - held.0) * s * s * (3.0 - 2.0 * s);
            if (angle - held.0).abs() < 30.0 {
                held.1 = angle;
            }
        }
        held
    }

    fn swaying() -> Self {
        // `QUAR_LEVER=x,y,z`: the accelerometer elsewhere (camera's axes, metres).
        let lever: Vec<f64> = std::env::var("QUAR_LEVER")
            .unwrap_or_default()
            .split(',')
            .filter_map(|v| v.trim().parse().ok())
            .collect();
        Take {
            hand: Hand::Swaying,
            seconds: 10.0,
            accel: AccelModel {
                lever: if lever.len() == 3 {
                    Vec3::new(lever[0], lever[1], lever[2])
                } else {
                    AccelModel::iphone().lever
                },
                ..AccelModel::iphone()
            },
            every_ms: 1000.0 / 60.0,
            anchor_at: Some(1.5),
            covered: None,
            dim: None,
            throw: 0,
            asleep: None,
            missed: Missed::Nothing,
            every: 1,
            stamped_late: 0.0,
            silent: None,
            begun_again: None,
            lens_told: None,
            tipped: &[],
            angle_late: Some(0.0),
            top_down: false,
            pictures_late: 30.0,
            known: true,
        }
    }

    /// Swayed at the wall ahead, then turned round to the wall behind in
    /// `over` seconds, with the lens covered while it turns if `covered`.
    fn turned_round(over: f64, covered: bool, back_at: Option<f64>) -> Self {
        Take {
            hand: Hand::TurnedRound { over, back_at },
            seconds: back_at.map_or(18.0, |at| at + over + 8.0),
            covered: covered.then_some((TURN_AT, TURN_AT + over)),
            ..Take::swaying()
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
    /// How far the camera's estimated orientation is from the true one
    /// (degrees), frame by frame.
    turned_off: Vec<f64>,
    /// When the world was put in metres (seconds), and by what factor.
    measured: Option<(f64, f64)>,
    /// Every time the world (or the part of it the tracker stood on) was
    /// made larger or smaller by the measure: second, factor.
    applied: Vec<(f64, f64)>,
    /// Those of them after the first, when the part of the map the tracker
    /// stood on was measured again: second, factor.
    again: Vec<(f64, f64)>,
    /// Every time what was in view had slipped from metres and was put right:
    /// second, factor.
    slipped: Vec<(f64, f64)>,
    /// The anchor: its number, and where it was placed (tracker's world).
    anchor: Option<(u32, Vec3)>,
    /// The pictures after which the anchor counted as not located.
    unlocated: Vec<usize>,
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

    /// The tracker's units per metre over frames `from..to`, by how far it
    /// says the camera moved about its middle place in them against how far
    /// it did: the scale of what it maps there, whatever drift went before.
    fn local_units_per_metre(&self, from: usize, to: usize) -> f64 {
        let to = to.min(self.truth.len());
        let middle = |places: &[Vec3]| {
            places[from..to]
                .iter()
                .fold(Vec3::zero(), |sum, place| sum.add(place))
                .scale(1.0 / (to - from) as f64)
        };
        let (estimated, true_middle) = (middle(&self.estimates), middle(&self.truth));
        let (mut both, mut truth) = (0.0, 0.0);
        for i in from..to {
            let e = self.estimates[i].sub(&estimated);
            let t = self.truth[i].sub(&true_middle);
            both += e.dot(&t);
            truth += t.dot(&t);
        }
        both / truth
    }

    /// The frame shown at `seconds`.
    fn frame_at(seconds: f64) -> usize {
        (seconds * 1000.0 / FRAME_MS).round() as usize
    }

    /// The first frame after the world was put in metres.
    fn measured_from(&self) -> Option<usize> {
        self.measured
            .map(|(at, _)| (at * 1000.0 / FRAME_MS).round() as usize + 1)
    }
}

fn run(take: &Take) -> Session {
    let held = |t: f64| {
        let (upright, centre) = held(take.hand, t);
        let over = if take.top_down { TAU / 2.0 } else { 0.0 };
        (upright.mul(&rot_z(over)), centre)
    };
    let (r0, c0) = held(0.0);
    let to_world = |room: &Vec3| r0.transpose().mul_vec(&room.sub(&c0));
    let places = if take.hand == Hand::Walking {
        wall_places()
    } else {
        room_places()
    };
    let scene = if take.tipped.is_empty() {
        Scene::of_points(31, &places.iter().map(to_world).collect::<Vec<_>>())
    } else {
        // (What is drawn upright however the camera is held does not turn
        // with it.)
        let things: Vec<_> = places.iter().map(|room| (to_world(room), 0.09)).collect();
        let axis = |x: f64, y: f64, z: f64| r0.transpose().mul_vec(&Vec3::new(x, y, z));
        let lying: Vec<_> = places
            .iter()
            .map(|room| {
                Some(if room.y == FLOOR {
                    (axis(1.0, 0.0, 0.0), axis(0.0, 0.0, 1.0))
                } else if room.x == LEFT_WALL {
                    (axis(0.0, 0.0, 1.0), axis(0.0, 1.0, 0.0))
                } else {
                    (axis(1.0, 0.0, 0.0), axis(0.0, 1.0, 0.0))
                })
            })
            .collect();
        Scene::of_things(31, &things).lying_flat(&lying)
    };
    let pose = |t_ms: f64| {
        let (upright, centre) = held(t_ms / 1000.0);
        let tipped = rot_z(-take.tipping(t_ms / 1000.0).0.to_radians());
        let orientation = upright.mul(&tipped);
        (r0.transpose().mul(&orientation), to_world(&centre))
    };
    let up = r0.transpose().mul_vec(&Vec3::new(0.0, -1.0, 0.0));
    let ahead = r0.transpose().mul_vec(&Vec3::new(0.0, 0.0, 1.0));

    let mut noise = Rng::new(4321 + take.throw);
    let mut sensor_noise = Rng::new(77);
    let mut accel_noise = Rng::new(91);
    let mut lateness = Rng::new(17);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    if let Some((degrees, within)) = take.lens_told {
        assert!(tracker.set_field_of_view(degrees));
        tracker.set_finding_the_lens(within);
    }
    let gyro = GyroModel {
        frame_delay_ms: take.pictures_late,
        ..GyroModel::iphone()
    };
    if take.known {
        // It has been here before: how its gyroscope reads is known.
        assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));
    }

    let orientation = |t_ms: f64| pose(t_ms).0;
    let mut next_rate_ms = -200.0;
    let mut next_tilt_ms = -50.0;
    let mut next_accel_ms = -200.0;
    let frames = (take.seconds * 1000.0 / FRAME_MS) as usize;
    let mut session = Session {
        tracker: Tracker6DoF::new(WIDTH, HEIGHT),
        estimates: Vec::new(),
        truth: Vec::new(),
        turned_off: Vec::new(),
        measured: None,
        applied: Vec::new(),
        again: Vec::new(),
        slipped: Vec::new(),
        anchor: None,
        unlocated: Vec::new(),
    };
    for i in 0..frames {
        let shown_ms = i as f64 * FRAME_MS;
        // The camera sits in the phone; its pictures come turned to suit the
        // screen.
        let taken_ms = (shown_ms - take.stamped_late * lateness.uniform()).max(0.0);
        let (in_the_phone, centre) = pose(taken_ms);
        let screen = take.tipping(taken_ms / 1000.0).1;
        let r_wc = in_the_phone.mul(&rot_z(screen.to_radians()));
        let (width, height) = if screen.rem_euclid(180.0) == 0.0 {
            (WIDTH, HEIGHT)
        } else {
            (HEIGHT, WIDTH)
        };
        let intrinsics = Intrinsics::tracker_default(width, height);
        let told = |t_ms: f64| match take.angle_late {
            Some(late) => take.tipping(t_ms / 1000.0 - late).1.rem_euclid(360.0),
            None => 0.0,
        };
        let dim = take
            .dim
            .is_some_and(|(from, to)| shown_ms / 1000.0 >= from && shown_ms / 1000.0 < to);
        let frame = render(
            &scene,
            &intrinsics,
            width as usize,
            height as usize,
            &r_wc,
            &centre,
            9.0,
            if dim { 0.0 } else { 1.5 },
            &mut noise,
        );
        let frame = if dim {
            // The light goes down, and the sensor's noise does not.
            let mut low = frame;
            for pixel in low.chunks_mut(4) {
                let value = 100.0 + LOW_LIGHT * (f64::from(pixel[0]) - 100.0);
                pixel[..3].fill((value + noise.symmetric(1.5)).round() as u8);
            }
            low
        } else {
            frame
        };
        let covered = take
            .covered
            .is_some_and(|(from, to)| shown_ms / 1000.0 >= from && shown_ms / 1000.0 < to);
        let frame = if covered {
            // A hand over the lens: a dark picture with the sensor's noise.
            let mut dark = frame;
            for pixel in dark.chunks_mut(4) {
                let value = (14.0 + noise.symmetric(1.5)).round() as u8;
                pixel[..3].fill(value);
            }
            dark
        } else {
            frame
        };
        let stamped_ms = shown_ms + gyro.frame_delay_ms;
        let sleeps = |ms: f64| {
            take.asleep
                .is_some_and(|(from, to)| ms / 1000.0 >= from && ms / 1000.0 < to)
        };
        if sleeps(shown_ms) {
            // (Nothing is estimated: as it was, for the frames to be in step.)
            let still = session.estimates.last().copied().unwrap_or(Vec3::zero());
            session.estimates.push(still);
            session.truth.push(centre);
            session.turned_off.push(0.0);
            if take.missed != Missed::Nothing {
                continue;
            }
            while next_rate_ms <= stamped_ms {
                next_rate_ms += 10.0;
            }
            while next_tilt_ms <= stamped_ms {
                next_tilt_ms += 1000.0 / 60.0;
            }
            while next_accel_ms <= stamped_ms {
                next_accel_ms += take.every_ms;
            }
            continue;
        }
        if i % take.every != 0 {
            // (No picture, and nothing estimated: as with the last.)
            let last = (session.estimates.len() - 1, session.truth.len() - 1);
            session.estimates.push(session.estimates[last.0]);
            session.truth.push(session.truth[last.1]);
            session.turned_off.push(session.turned_off[last.1]);
            continue;
        }
        if take
            .begun_again
            .is_some_and(|at| i == Session::frame_at(at))
        {
            tracker.reset();
            session.measured = None;
        }
        // When the page hears of a reading, if it does.
        let woke = stamped_ms - 5.0;
        let slept = sleeps(shown_ms - FRAME_MS);
        let heard = |ms: f64, every: f64| {
            if !slept || ms >= woke {
                return Some(ms);
            }
            (take.missed == Missed::AllAtOnce || ms + every >= woke).then_some(woke)
        };
        let silent = |ms: f64| {
            take.silent
                .is_some_and(|(from, to)| ms / 1000.0 >= from && ms / 1000.0 < to)
        };
        while next_rate_ms <= stamped_ms {
            let (alpha, beta, gamma) =
                gyro_reading(&orientation, next_rate_ms, &gyro, &mut sensor_noise);
            if let Some(at) = heard(next_rate_ms, 10.0).filter(|_| !silent(next_rate_ms)) {
                tracker.push_rotation_rate(at, alpha, beta, gamma, told(at));
            }
            next_rate_ms += 10.0;
        }
        while next_tilt_ms <= stamped_ms {
            let (beta, gamma) = orientation_reading(
                &orientation(next_tilt_ms.max(0.0)),
                &up,
                0.4,
                &mut sensor_noise,
            );
            // (The heading is told where it matters: to go without it is what
            // every other session has to do.)
            let alpha = if take.missed == Missed::Nothing {
                0.0
            } else {
                heading_reading(
                    &orientation(next_tilt_ms.max(0.0)),
                    &up,
                    &ahead,
                    0.4,
                    &mut sensor_noise,
                )
            };
            let at = heard(next_tilt_ms, 1000.0 / 60.0)
                .filter(|_| !silent(next_tilt_ms) && !take.top_down);
            if let Some(at) = at {
                tracker.push_orientation(at, alpha, beta, gamma, told(at));
            }
            next_tilt_ms += 1000.0 / 60.0;
        }
        while next_accel_ms <= stamped_ms {
            let (linear, with_gravity) =
                acceleration_reading(&pose, next_accel_ms, &up, &take.accel, &mut accel_noise);
            let at = heard(next_accel_ms, take.every_ms).filter(|_| !silent(next_accel_ms));
            if let Some(at) = at {
                tracker.push_acceleration(at, linear, with_gravity, told(at));
            }
            next_accel_ms += take.every_ms;
        }
        let estimate = tracker
            .process_frame_at(&frame, width, height, stamped_ms)
            .expect("a pose for every frame");
        let report = tracker.frame_report();
        if report.metres_slipped != 0.0 {
            session
                .slipped
                .push((shown_ms / 1000.0, report.metres_slipped as f64));
        }
        if report.metres_applied != 0.0 {
            let applied = (shown_ms / 1000.0, report.metres_applied as f64);
            if report.metres_again {
                session.again.push(applied);
            } else {
                assert!(session.measured.is_none(), "put in metres twice");
                session.measured = Some(applied);
            }
            session.applied.push(applied);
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
        if session
            .anchor
            .is_some_and(|(id, _)| !tracker.anchor_is_located(id))
        {
            session.unlocated.push(session.truth.len());
        }
        let t = estimate.translation;
        session
            .estimates
            .push(Vec3::new(t[0] as f64, t[1] as f64, t[2] as f64));
        session.truth.push(centre);
        session.turned_off.push(rotation_angle_deg(
            &quaternion_to_matrix(&estimate.rotation),
            &r_wc,
        ));
    }
    session.tracker = tracker;
    session
}

fn swaying() -> &'static Session {
    static SESSION: OnceLock<Session> = OnceLock::new();
    SESSION.get_or_init(|| run(&Take::swaying()))
}

/// Swayed at the wall ahead, turned round to the wall behind with the lens
/// covered, swayed there, and turned back in the open.
fn turned_round_and_back() -> &'static Session {
    static SESSION: OnceLock<Session> = OnceLock::new();
    SESSION.get_or_init(|| run(&Take::turned_round(TURN_OVER, true, Some(BACK_AT))))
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
        let lever = session.tracker.metres_lever();
        println!(
            "{:34} the accelerometer found at ({:.4}, {:.4}, {:.4}), truly at {:?}{}",
            "",
            lever.x,
            lever.y,
            lever.z,
            take.accel.lever,
            if session.tracker.acceleration_reversed() == Some(take.accel.reversed) {
                ""
            } else {
                " (the readings' sign not known)"
            }
        );
        println!(
            "{:34} a unit known to {:.1}%; slipped and put right {:.3?}",
            "",
            100.0 * session.tracker.frame_report().metres_doubt,
            session.slipped
        );
    }
}

/// `cargo test --release --test metres_ground_truth -- --ignored --nocapture turned_round_report`
#[test]
#[ignore]
fn turned_round_report() {
    let cases: [(&str, Take); 6] = [
        ("swaying ahead only", Take::swaying()),
        ("turned round in 4 s", Take::turned_round(4.0, false, None)),
        (
            "turned round in 4 s, and back",
            Take::turned_round(4.0, false, Some(BACK_AT)),
        ),
        (
            "turned round in 1.5 s",
            Take::turned_round(TURN_OVER, false, None),
        ),
        (
            "turned round, lens covered",
            Take::turned_round(TURN_OVER, true, None),
        ),
        (
            "turned round, covered, and back",
            Take::turned_round(TURN_OVER, true, Some(BACK_AT)),
        ),
    ];
    for (name, take) in cases.iter() {
        let session = run(take);
        let frames = session.truth.len();
        println!(
            "{name}: {:.0} s, units {}, waiting '{}'",
            take.seconds,
            session.tracker.units().name(),
            session.tracker.metres_waiting_for().name()
        );
        for (at, factor) in &session.applied {
            let again = session.again.contains(&(*at, *factor));
            println!(
                "    {} {factor:.3} times as large at {at:.2} s",
                if again {
                    "measured again, its part made"
                } else {
                    "put in metres, made"
                }
            );
        }
        // The local scale, second by second (two-second windows).
        let mut line = String::from("    units per metre, by two seconds:");
        let mut at = 0.0;
        while at + 2.0 <= take.seconds + 1e-9 {
            let (from, to) = (
                Session::frame_at(at),
                Session::frame_at(at + 2.0).min(frames),
            );
            line += &format!(" {:.0}:{:.3}", at, session.local_units_per_metre(from, to));
            at += 2.0;
        }
        println!("{line}");
        println!(
            "{:34} a unit known to {:.1}%; slipped and put right {:.3?}",
            "",
            100.0 * session.tracker.frame_report().metres_doubt,
            session.slipped
        );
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
    // And what it says since keeps close to the world's units...
    let check = tracker.metres_per_unit().expect("known");
    assert!(
        (check - 1.0).abs() < 0.1,
        "{check:.3} metres per unit since"
    );
    // ...so it was measured once, and not again.
    assert!(
        session.again.is_empty(),
        "measured again: {:?}",
        session.again
    );
    assert_eq!(tracker.metres_measured_again(), 0);
}

#[test]
fn carried_along_a_wall_the_world_keeps_its_size() {
    let take = Take {
        hand: Hand::Walking,
        seconds: WALK_AT + WALKED,
        ..Take::swaying()
    };
    let session = run(&take);
    let (at, _) = session.measured.expect("put in metres");
    assert!(at < WALK_AT, "put in metres only at {at:.1} s");
    // Three seconds at a time, a metre stays a metre. (While the size was
    // found once and then left to the map, it had shrunk by 28% at the end.)
    let sizes: Vec<f64> = (0..(WALKED / 3.0) as usize)
        .map(|k| WALK_AT + 3.0 * k as f64)
        .map(|from| {
            session.local_units_per_metre(Session::frame_at(from), Session::frame_at(from + 3.0))
        })
        .collect();
    println!("{sizes:.3?}, slipped {:.3?}", session.slipped);
    assert!(
        sizes.iter().all(|size| (size - 1.0).abs() < 0.12),
        "units per metre, by three seconds: {sizes:.3?}"
    );
    // And the walk is as long as it was.
    let last = session.truth.len() - 1;
    let (said, truly) = (session.estimates[last].norm(), session.truth[last].norm());
    assert!(
        (said / truly - 1.0).abs() < 0.05,
        "{said:.2} m for {truly:.2} m"
    );
    assert!(session.again.is_empty(), "{:?}", session.again);
}

#[test]
fn carried_along_a_wall_through_low_light_it_goes_on_following() {
    // Ten of the twenty-four seconds in a light so low that hardly anything
    // stands out by as much as a corner has to. (With the second throw of
    // the noise most of the faint points slipped; the solver took itself for
    // lost over them, and the camera ended six metres off.)
    let (from, to) = (WALK_AT + 5.0, WALK_AT + 15.0);
    for throw in [0, 4] {
        let session = run(&Take {
            hand: Hand::Walking,
            seconds: WALK_AT + WALKED,
            dim: Some((from, to)),
            throw,
            ..Take::swaying()
        });
        let last = session.truth.len() - 1;
        let off = |i: usize| 100.0 * session.estimates[i].sub(&session.truth[i]).norm();
        let (before, after) = (off(Session::frame_at(from)), off(Session::frame_at(to)));
        println!(
            "{before:.1} cm off as the light goes down, {after:.1} as it comes back, {:.1} at the end of {:.1} m",
            off(last),
            session.truth[last].norm()
        );
        assert!(after - before < 15.0, "{before:.0} cm off, then {after:.0}");
    }
}

#[test]
fn a_part_mapped_after_the_picture_was_lost_is_in_metres_too() {
    let session = turned_round_and_back();
    let (first_at, _) = session.measured.expect("put in metres before the turn");
    assert!(first_at < TURN_AT, "put in metres only at {first_at:.1} s");
    // The wall behind is half as far as the wall ahead, and nothing in the
    // picture says so: mapped after the picture was lost, its part of the
    // map came out about twice as large as it is, until it had been measured
    // for four seconds and more. The accelerometer says how far the camera
    // goes there from the first moment, and better a second later.
    let turned = TURN_AT + TURN_OVER;
    let (from, to) = (Session::frame_at(turned + 0.5), Session::frame_at(BACK_AT));
    let there = session.local_units_per_metre(from, to);
    assert!((there - 1.0).abs() < 0.1, "{there:.3} units per metre");
    let at_first = session.local_units_per_metre(from, Session::frame_at(turned + 2.5));
    assert!(
        (at_first - 1.0).abs() < 0.2,
        "{at_first:.3} units per metre at first"
    );
    // So there is nothing to measure again, and nothing a page has to follow.
    assert!(session.again.is_empty(), "{:?}", session.again);
    assert_eq!(session.tracker.metres_measured_again(), 0);
}

#[test]
fn turned_back_what_was_anchored_before_the_turn_keeps_its_place_and_its_size() {
    let session = turned_round_and_back();
    let (_, factor) = session.measured.expect("measured");
    let (id, placed) = session.anchor.expect("an anchor was placed");
    // Made larger with the world once, and never since.
    let (now, _, scaled) = session.tracker.anchor(id).expect("kept");
    assert!((scaled - factor).abs() < 1e-6, "{scaled} against {factor}");
    let expected = placed.scale(factor);
    assert!(
        now.sub(&expected).norm() < 0.02 * expected.norm(),
        "{now:?} against {expected:?}"
    );
    assert!(session.tracker.anchor_is_located(id));
    // And the camera is back in metres.
    let from = Session::frame_at(BACK_AT + TURN_OVER + 1.0);
    let after = session.local_units_per_metre(from, session.truth.len());
    assert!((after - 1.0).abs() < 0.07, "{after:.3} units per metre");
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
fn a_page_that_stood_still_finds_its_place_again() {
    // A page that loads a model on a tap stands still for a third of a
    // second, or for one; the phone goes on swaying meanwhile, and no
    // reading of its sensors comes. Followed from the last picture before
    // it into the first one after, points came to rest on their neighbours:
    // the camera was up to 5 degrees and 25 cm off from there on, and the
    // tracker was sure of itself. Its place is found in the first picture
    // there is: what is placed is not lost for one. (It was for a second
    // and more where a page draws one or two pictures a second.)
    let mut sleeps = Vec::new();
    for at in [3.1, 3.6, 4.1] {
        for long in [0.35, 1.0] {
            sleeps.push((at, long));
        }
    }
    let wrong: Vec<String> = sleeps
        .into_iter()
        .filter_map(|(at, long)| {
            let session = run(&Take {
                seconds: 6.5,
                asleep: Some((at, at + long)),
                ..Take::swaying()
            });
            // From a third of a second after it wakes.
            let from = Session::frame_at(at + long + 0.33);
            let units = session.units_per_metre(from, session.truth.len());
            let worst = |values: &mut dyn Iterator<Item = f64>| values.fold(0.0, f64::max);
            let turned = worst(&mut session.turned_off[from..].iter().copied());
            let away = worst(
                &mut (from..session.truth.len())
                    .map(|i| session.estimates[i].sub(&session.truth[i]).norm()),
            );
            let line = format!(
                "asleep at {at} s for {long}: up to {turned:.2} degrees and {:.1} cm off, {units:.3} units to the metre",
                100.0 * away
            );
            let line = format!("{line}, the anchor not located for {} pictures", session.unlocated.len());
            println!("{line}");
            (turned > 0.5 || away > 0.04 || !session.unlocated.is_empty()).then_some(line)
        })
        .collect();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn turned_round_while_the_page_stood_still_it_knows_which_way_it_faces() {
    // Nothing that was in view before is in view after, so only the sensors
    // can tell how far the phone was turned, and the readings of that time
    // come all together, or are lost but for the last. Taken as they were
    // stamped, or passed over, they left the camera facing some other way:
    // on walks through a real room, what had just been put down stood 40 to
    // 140 degrees from its place from then on.
    let mut wrong = Vec::new();
    for (missed, over, back_at) in [
        (Missed::AllAtOnce, 0.7, None),
        (Missed::Newest, 0.9, Some(11.0)),
    ] {
        let woke = TURN_AT + over + 0.05;
        let session = run(&Take {
            seconds: woke + if back_at.is_some() { 4.0 } else { 2.0 },
            asleep: Some((TURN_AT - 0.05, woke)),
            missed,
            ..Take::turned_round(over, false, back_at)
        });
        let from = Session::frame_at(woke + 0.1);
        let turned = session.turned_off[from..]
            .iter()
            .copied()
            .fold(0.0, f64::max);
        let line = format!("{missed:?}, turned round in {over} s: up to {turned:.2} degrees off");
        println!("{line}");
        if turned > 2.5 {
            wrong.push(line);
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn turned_on_its_side_the_phone_stays_in_its_world() {
    // Its pictures come in the other shape then, and from one side to the
    // other upside down; the screen's angle is told with them, some pictures
    // earlier or later, or never, and there may be no picture while the phone
    // is turned. The tracker used to begin again.
    let mut wrong = Vec::new();
    let there_and_back: &[(f64, f64)] = &[(5.0, 90.0), (8.0, 0.0)];
    let from_side_to_side: &[(f64, f64)] = &[(5.0, -90.0), (7.5, 90.0)];
    for (tipped, angle_late, asleep) in [
        (there_and_back, Some(0.0), None),
        (there_and_back, None, None),
        (there_and_back, Some(0.1), Some((5.05, 5.6))),
        (from_side_to_side, Some(0.2), None),
        (from_side_to_side, None, None),
        (from_side_to_side, Some(-0.1), Some((7.55, 8.1))),
        (&[(1.2, 90.0)], Some(-0.2), None),
    ] {
        let session = run(&Take {
            tipped,
            angle_late,
            asleep,
            missed: Missed::AllAtOnce,
            ..Take::swaying()
        });
        let line = format!("{tipped:?}, told {angle_late:?} s late, asleep {asleep:?}");
        let measured = session.measured_from().unwrap_or(usize::MAX);
        let from = Session::frame_at(tipped[0].0).max(measured);
        if from + 60 > session.truth.len() {
            wrong.push(format!("{line}: in metres from {measured}"));
            continue;
        }
        let far = |k: usize| session.estimates[k].sub(&session.truth[k]).norm();
        let astray = (from..session.truth.len()).map(far).fold(0.0, f64::max);
        let after = (session.truth.len() - 30..session.truth.len())
            .map(far)
            .fold(0.0, f64::max);
        let turned = session.turned_off[from..]
            .iter()
            .copied()
            .fold(0.0, f64::max);
        let units = session.units_per_metre(from, session.truth.len());
        let line = format!(
            "{line}: {astray:.3} m, at the end {after:.3}, {turned:.2} degrees off, x{units:.3}"
        );
        println!("{line}, metres after {measured} pictures");
        // (While no picture comes it goes by the readings, as it does where
        // the phone is not turned: 15 to 22 cm in half a second of a swing.)
        let allowed = if asleep.is_some() { 0.25 } else { 0.04 };
        if astray > allowed || after > 0.05 || turned > 2.0 || (units - 1.0).abs() > 0.1 {
            wrong.push(line);
        }
        if !session.unlocated.is_empty() {
            wrong.push(format!("anchor lost at {:?}", session.unlocated));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn turned_faster_than_it_can_be_followed_it_still_knows_which_way_it_faces() {
    // On a slow phone the pictures cannot be followed through a brisk turn,
    // and the gyroscope carries the camera. When each picture was taken is
    // known to some hundredths of a second there, and the readings may stop
    // for a moment. The camera was left up to 76 degrees askew, and stayed so.
    let mut wrong = Vec::new();
    for (every, silent, stamped_late) in [
        (2, Some((5.2, 5.5)), 0.0),
        (3, Some((5.2, 5.35)), 0.0),
        (4, Some((5.1, 5.7)), 0.0),
        (2, None, 80.0),
        (3, None, 80.0),
        (4, None, 80.0),
    ] {
        let session = run(&Take {
            tipped: &[(5.0, 90.0)],
            every,
            silent,
            stamped_late,
            missed: Missed::Newest,
            ..Take::swaying()
        });
        let end = session.truth.len() - 1;
        let turned = session.turned_off[Session::frame_at(6.5)].max(session.turned_off[end]);
        let away = session.estimates[end].sub(&session.truth[end]).norm();
        let line = format!(
            "every {every} pictures, up to {stamped_late} ms late, no readings {silent:?}: {turned:.2} degrees and {:.1} cm off",
            100.0 * away
        );
        println!("{line}");
        if turned > 1.5 || away > 0.06 {
            wrong.push(line);
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn where_the_readings_stop_and_the_pictures_do_not_the_camera_stays_with_them() {
    // An iPhone handed over no reading for 1.8 s and its pictures all the
    // while: led by the last reading there was, the camera flew off by a
    // metre.
    let wrong: Vec<String> = [(6.1, 0.4), (6.6, 1.8), (7.3, 1.8), (8.0, 1.0)]
        .into_iter()
        .filter_map(|(at, long)| {
            let session = run(&Take {
                seconds: at + long + 2.0,
                silent: Some((at, at + long)),
                ..Take::swaying()
            });
            assert_eq!(session.tracker.units(), Units::Metres);
            let from = Session::frame_at(at);
            let worst = |values: &mut dyn Iterator<Item = f64>| values.fold(0.0, f64::max);
            let turned = worst(&mut session.turned_off[from..].iter().copied());
            let away = worst(
                &mut (from..session.truth.len())
                    .map(|i| session.estimates[i].sub(&session.truth[i]).norm()),
            );
            let line = format!(
                "no readings at {at} s for {long}: up to {turned:.2} degrees and {:.1} cm off",
                100.0 * away
            );
            println!("{line}");
            (turned > 0.5 || away > 0.02).then_some(line)
        })
        .collect();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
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

/// Which way its accelerometer counts is guessed wrong then, and found out
/// some moments later (2.2 s here, the solver running by then). Until 0.7.7
/// the solver kept what it had been told upside down: 80 cm off here.
#[test]
fn held_with_its_top_down_it_knows_where_it_began() {
    let session = run(&Take {
        top_down: true,
        hand: Hand::Slowly,
        seconds: 20.0,
        ..Take::swaying()
    });
    let from = session.measured_from().expect("in metres");
    let off = |i: usize| session.estimates[i].sub(&session.truth[i]).norm();
    let worst = (from..session.truth.len()).map(off).fold(0.0, f64::max);
    println!(
        "in metres after {from} pictures, then up to {:.1} cm off",
        100.0 * worst
    );
    assert_eq!(session.tracker.acceleration_reversed(), Some(true));
    assert!(worst < 0.03, "{:.1} cm", 100.0 * worst);
}

/// The solver that led until then has another world: until 27 December 2026
/// the camera went on in that one, and the new one never came into metres.
#[test]
fn a_page_that_starts_over_begins_at_the_origin_and_comes_into_metres_again() {
    let session = run(&Take {
        seconds: 17.0,
        begun_again: Some(8.5),
        anchor_at: None,
        ..Take::swaying()
    });
    let begun = Session::frame_at(8.5);
    let first = session.estimates[begun].norm();
    assert!(first < 0.02, "it began {first:.3} from the origin");
    let (at, _) = session.measured.expect("it came into metres again");
    assert!(at < 14.0, "in metres after {:.1} s", at - 8.5);
    let from = session.measured_from().unwrap();
    let after = session.local_units_per_metre(from, session.truth.len());
    assert!((after - 1.0).abs() < 0.07, "{after:.3} units per metre");
}

/// A page guesses the lens. Told one that is up to a fifth wrong, the tracker
/// finds the right one to within a sixth of that, and every step is as long
/// as it was. Told what was found, the next one comes closer.
#[test]
fn a_lens_told_wrong_is_found_and_the_travel_is_right_all_the_same() {
    for told in [60.0, 66.0, 74.0, 80.0] {
        let look = |told: f64, within: f64| {
            let session = run(&Take {
                seconds: 14.0,
                anchor_at: None,
                lens_told: Some((told, within)),
                ..Take::swaying()
            });
            let from = session.measured_from().expect("it came into metres");
            let after = session.local_units_per_metre(from, session.truth.len());
            assert!(
                (after - 1.0).abs() < 0.05,
                "{after:.3} units per metre, told {told} degrees"
            );
            let doubt = session.tracker.lens_doubt().expect("it found the lens");
            assert!(doubt < 0.04, "{doubt:.3} in doubt, told {told}");
            (session.tracker.get_field_of_view(), doubt)
        };
        let (found, doubt) = look(told, 0.05);
        let off = (found - 70.0).abs();
        assert!(
            off < 0.7 + (told - 70.0_f64).abs() / 6.0,
            "{found:.1} degrees, told {told}"
        );
        let (again, _) = look(found, doubt);
        assert!(
            (again - 70.0).abs() < off.max(0.7),
            "{again:.1} degrees, told {found:.1}"
        );
    }
}

/// A page that draws through a lens of its own is left with it.
#[test]
fn the_lens_told_is_kept_unless_the_page_asks() {
    let session = run(&Take {
        seconds: 6.0,
        anchor_at: None,
        ..Take::swaying()
    });
    assert_eq!(session.tracker.get_field_of_view(), 70.0);
    assert_eq!(session.tracker.lens_doubt(), None);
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

/// Pictures are taken to come some 40 ms after the readings until it is found
/// out how late they do. (Here the last of it is found out nine seconds in;
/// `window/tests.rs` holds that the solver does not begin anew for it.)
#[test]
fn a_phone_whose_pictures_are_not_late_at_all_is_followed_as_well() {
    let session = run(&Take {
        pictures_late: 0.0,
        known: false,
        seconds: 14.0,
        ..Take::swaying()
    });
    let from = session.measured_from().expect("in metres");
    let off = |i: usize| session.estimates[i].sub(&session.truth[i]).norm();
    let worst = (from..session.truth.len()).map(off).fold(0.0, f64::max);
    println!(
        "in metres after {from} pictures, then up to {:.1} cm off",
        100.0 * worst
    );
    assert!(worst < 0.03, "{:.1} cm", 100.0 * worst);
}
