//! Ground-truth tests for a thing on the floor that a person walks round.
//!
//! A phone is held at the height of a chest, swayed a little until the page
//! can put something down, and a thing is put on the floor two metres ahead,
//! where the tracker says the floor is. Then its holder walks half way round
//! it and back, stopping now and then. The size of the world, known to a tenth
//! or so when the thing is put down, is put right on the way. What is measured
//! is what a person sees: how far from its place on the floor the thing
//! stands, by where it is in the picture, in centimetres of that floor.
//!
//! `cargo test --release --test round_ground_truth -- --ignored --nocapture report`
//! prints several rooms (`QUAR_SEEDS=11,12`).

mod common;

use common::*;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::metres::Units;
use quar_engine::tracker::Tracker6DoF;
use std::f64::consts::{PI, TAU};

const WIDTH: u32 = 360;
const HEIGHT: u32 = 640;
const FRAME_MS: f64 = 1000.0 / 30.0;

/// How high the phone is held over the floor, how far ahead the thing is.
const HIGH: f64 = 1.45;
const AHEAD: f64 = 2.0;
/// Seconds: the thing is put down; an eighth of a round, and the stop after it.
const PUT_AT: f64 = 8.0;
const EIGHTH_S: f64 = 3.0;
const STOP_S: f64 = 0.8;
/// How a phone is moved before a page can put something down: a hand's width
/// to and fro, slowly (0.3 m/s² at most), and as our pages ask for it.
const GENTLY: (f64, f64) = (0.10, 0.28);
const USUALLY: (f64, f64) = (0.12, 0.42);
/// What an accelerometer reads too much on each axis, at most (m/s²).
const READS_WRONG_BY: f64 = 0.05;
const SECONDS: f64 = PUT_AT + 1.0 + 6.0 * (EIGHTH_S + STOP_S);

fn smooth(s: f64) -> f64 {
    let u = s.clamp(0.0, 1.0);
    u * u * (3.0 - 2.0 * u)
}

/// How far round the walk has come (radians): four eighths out, two of twice
/// the length back.
fn round_at(seconds: f64) -> f64 {
    let since = seconds - PUT_AT - 1.0;
    let mut round = 0.0;
    for leg in 0..6 {
        let on = smooth((since - leg as f64 * (EIGHTH_S + STOP_S)) / EIGHTH_S);
        round += on * if leg < 4 { PI / 4.0 } else { -PI / 2.0 };
    }
    round
}

/// The camera in the room (Y down, the floor at nought, the thing at the
/// origin). `sway`: how far it is swayed to either side (metres), and how
/// often (a second); less so on the walk. No two start at the same moment.
fn walk(seconds: f64, sway: (f64, f64), seed: u64) -> (Mat3, Vec3) {
    let (wide, often) = sway;
    let t = seconds + 0.3 * seed as f64;
    let round = round_at(seconds);
    let pace = ((round_at(seconds + 0.05) - round_at(seconds - 0.05)).abs() / 0.03).min(1.0);
    let going = smooth((seconds - PUT_AT - 1.0) / 0.8);
    let hand = smooth(t / 1.5) * (1.0 - 0.7 * going);
    let aside = hand * (wide * (TAU * often * t).sin() + 0.006 * (7.1 * t).sin());
    let near = hand * 0.015 * (1.9 * t).sin();
    let up = hand * 0.012 * (2.3 * t + 1.0).sin() + 0.012 * pace * (TAU * 1.7 * t).sin();
    let far = AHEAD - near;
    let centre = Vec3::new(
        far * round.sin() + aside * round.cos(),
        -HIGH - up,
        -far * round.cos() + aside * round.sin(),
    );
    let ahead = Vec3::new(0.0, -0.2, 0.0).sub(&centre).normalize();
    let right = Vec3::new(0.0, 1.0, 0.0).cross(&ahead).normalize();
    let down = ahead.cross(&right);
    let rows = [right, down, ahead].map(|axis| [axis.x, axis.y, axis.z]);
    let yaw = hand * (0.012 * (1.7 * t + 2.0).sin() + 0.004 * (6.3 * t).sin());
    let pitch = hand * (0.010 * (2.1 * t).sin() + 0.003 * (8.1 * t).sin());
    let roll = hand * 0.012 * (1.3 * t + 4.0).sin() + 0.006 * pace * (PI * 1.7 * t).sin();
    let unrest = rot_y(yaw).mul(&rot_x(pitch)).mul(&rot_z(roll));
    (Mat3 { data: rows }.transpose().mul(&unrest), centre)
}

/// A floor with a good deal to see on it, and things along the walls.
fn room(seed: u64) -> Vec<(Vec3, f64, bool)> {
    let mut rng = Rng::new(seed);
    let mut things = Vec::new();
    for _ in 0..520 {
        let at = Vec3::new(rng.symmetric(3.4), 0.0, rng.symmetric(3.4));
        things.push((at, 0.09, true));
    }
    for _ in 0..120 {
        let (turn, out) = (TAU * rng.uniform(), 3.0 + 0.8 * rng.uniform());
        let at = Vec3::new(out * turn.cos(), -1.6 * rng.uniform(), out * turn.sin());
        things.push((at, 0.14, false));
    }
    things
}

struct Outcome {
    /// Seconds, and how far off the thing stands (centimetres).
    off: Vec<(f64, f64)>,
    /// How large the thing's distance was against the true one when it was
    /// put down, in metres or not.
    put: f64,
    metres: Option<f64>,
}

fn run(seed: u64, sway: (f64, f64)) -> Outcome {
    let walk = |seconds: f64| walk(seconds, sway, seed);
    let (r0, c0) = walk(0.0);
    let to_world = |room: &Vec3| r0.transpose().mul_vec(&room.sub(&c0));
    let turned = |way: Vec3| r0.transpose().mul_vec(&way);
    let things = room(seed);
    let flat = (
        turned(Vec3::new(1.0, 0.0, 0.0)),
        turned(Vec3::new(0.0, 0.0, 1.0)),
    );
    let lying: Vec<Option<(Vec3, Vec3)>> = things.iter().map(|t| t.2.then_some(flat)).collect();
    let places: Vec<(Vec3, f64)> = things.iter().map(|t| (to_world(&t.0), t.1)).collect();
    let scene = Scene::of_things(seed, &places).lying_flat(&lying);
    let pose = |t_ms: f64| {
        let (orientation, centre) = walk(t_ms.max(0.0) / 1000.0);
        (r0.transpose().mul(&orientation), to_world(&centre))
    };
    let orientation = |t_ms: f64| pose(t_ms).0;
    let up = turned(Vec3::new(0.0, -1.0, 0.0));
    let thing = to_world(&Vec3::new(0.0, 0.0, 0.0));

    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(4321 + seed);
    let (mut sensor_noise, mut accel_noise) = (Rng::new(77 + seed), Rng::new(91 + seed));
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    // No two phones read wrong by the same.
    let mut own = Rng::new(1000 + seed);
    let gyro = GyroModel::iphone();
    let accel = AccelModel {
        bias: [(); 3].map(|_| own.symmetric(READS_WRONG_BY)),
        ..AccelModel::iphone()
    };

    let (mut next_rate_ms, mut next_tilt_ms, mut next_accel_ms) = (-200.0, -50.0, -200.0);
    let mut anchor: Option<(u32, Vec3)> = None;
    let mut outcome = Outcome {
        off: Vec::new(),
        put: f64::NAN,
        metres: None,
    };
    for i in 0..(SECONDS * 1000.0 / FRAME_MS) as usize {
        let shown_ms = i as f64 * FRAME_MS;
        let seconds = shown_ms / 1000.0;
        let (r_wc, centre) = pose(shown_ms);
        let (w, h) = (WIDTH as usize, HEIGHT as usize);
        let frame = render(
            &scene,
            &intrinsics,
            w,
            h,
            &r_wc,
            &centre,
            12.0,
            1.5,
            &mut noise,
        );
        let stamped_ms = shown_ms + gyro.frame_delay_ms;
        while next_rate_ms <= stamped_ms {
            let (alpha, beta, gamma) =
                gyro_reading(&orientation, next_rate_ms, &gyro, &mut sensor_noise);
            tracker.push_rotation_rate(next_rate_ms, alpha, beta, gamma, 0.0);
            next_rate_ms += 1000.0 / 60.0;
        }
        while next_tilt_ms <= stamped_ms {
            let (beta, gamma) =
                orientation_reading(&orientation(next_tilt_ms), &up, 0.4, &mut sensor_noise);
            tracker.push_orientation(next_tilt_ms, 0.0, beta, gamma, 0.0);
            next_tilt_ms += 1000.0 / 60.0;
        }
        while next_accel_ms <= stamped_ms {
            let (linear, with_gravity) =
                acceleration_reading(&pose, next_accel_ms, &up, &accel, &mut accel_noise);
            tracker.push_acceleration(next_accel_ms, linear, with_gravity, 0.0);
            next_accel_ms += 1000.0 / 60.0;
        }
        let estimate = tracker
            .process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
            .expect("a pose for every frame");
        let said = Vec3::from_array(estimate.translation.map(|v| v as f64));
        let said_r = quaternion_to_matrix(&estimate.rotation);
        if outcome.metres.is_none() && tracker.units() == Units::Metres {
            outcome.metres = Some(seconds);
        }
        // Where on the true floor something is that is seen in this direction.
        let on_the_floor = |seen: &Vec3| {
            let ray = r_wc.mul_vec(seen);
            let down = -ray.dot(&up);
            let high = thing.sub(&centre).dot(&up).abs();
            (down > 0.0).then(|| centre.add(&ray.scale(high / down)))
        };
        if anchor.is_none() && seconds >= PUT_AT {
            let (u, v) = project(&intrinsics, &r_wc, &centre, &thing);
            if let Some(hit) = tracker.landing_at(u, v) {
                let there = said_r.transpose().mul_vec(&hit.position.sub(&said));
                outcome.put = there.norm() / thing.sub(&centre).norm();
                let id = tracker.place_anchor(hit.position).expect("an anchor");
                anchor = Some((id, on_the_floor(&there).expect("below the camera")));
            }
        }
        if let Some((id, stood)) = &anchor {
            let (by_tracker, _, _) = tracker.anchor(*id).expect("the anchor stands");
            let seen = said_r.transpose().mul_vec(&by_tracker.sub(&said));
            if seen.z > 0.0 {
                if let Some(stands) = on_the_floor(&seen) {
                    outcome
                        .off
                        .push((seconds, 100.0 * stands.sub(stood).norm()));
                }
            }
        }
    }
    outcome
}

/// The typical distance in the stop after so many eighths.
fn stop(outcome: &Outcome, legs: usize) -> f64 {
    let from = PUT_AT + 1.0 + legs as f64 * (EIGHTH_S + STOP_S) - STOP_S;
    let within = |at: f64| at >= from && at < from + STOP_S;
    let there = outcome.off.iter().filter(|(at, _)| within(*at));
    percentile(&mut there.map(|(_, off)| *off).collect::<Vec<_>>(), 0.5)
}

/// The thing stands no further than this from its place all the way (cm).
fn stays_within(seed: u64, sway: (f64, f64), cm: f64) {
    let outcome = run(seed, sway);
    assert!(outcome.put.is_finite(), "nothing was put down");
    let most = outcome.off.iter().map(|(_, off)| *off).fold(0.0, f64::max);
    assert!(most < cm, "the thing stood {most:.1} cm from its place");
}

/// Left where it was put (no `company.rs`) it was 13.8 cm off: put down 4%
/// too near, while the floor about it was put right.
#[test]
fn a_thing_put_down_too_near_goes_to_its_place_with_the_floor() {
    stays_within(3, GENTLY, 7.0);
}

/// And 12.1 cm here.
#[test]
fn and_so_it_does_in_another_room() {
    stays_within(14, USUALLY, 6.0);
}

fn rooms() -> Vec<u64> {
    std::env::var("QUAR_SEEDS").map_or((1..9).collect(), |seeds| {
        seeds.split(',').filter_map(|s| s.parse().ok()).collect()
    })
}

#[test]
#[ignore = "prints several rooms"]
fn report() {
    let runs: Vec<(u64, (f64, f64))> = [GENTLY, USUALLY]
        .iter()
        .flat_map(|sway| rooms().into_iter().map(move |seed| (seed, *sway)))
        .collect();
    let next = std::sync::atomic::AtomicUsize::new(0);
    let told = std::sync::Mutex::new(vec![String::new(); runs.len()]);
    let worst = std::sync::Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..3 {
            scope.spawn(|| loop {
                let k = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let Some((seed, sway)) = runs.get(k) else {
                    break;
                };
                let o = run(*seed, *sway);
                let stops: Vec<String> =
                    (1..=6).map(|n| format!("{:5.1}", stop(&o, n))).collect();
                let most = o.off.iter().map(|(_, off)| *off).fold(0.0, f64::max);
                worst.lock().unwrap().push(most);
                told.lock().unwrap()[k] = format!(
                    "room {seed:2} swayed {:.2}: metres {:4.1} s, put at x{:.3}; off after each stop (cm) {}; at most {most:.1}",
                    sway.0, o.metres.unwrap_or(f64::NAN), o.put, stops.join(" ")
                );
            });
        }
    });
    told.lock()
        .unwrap()
        .iter()
        .for_each(|line| println!("{line}"));
    let mut worst = worst.into_inner().unwrap();
    let kept = worst.iter().filter(|most| **most < 10.0).count();
    println!(
        "{kept} of {} never more than 10 cm off; at most, typically {:.1}, the worst tenth {:.1}",
        worst.len(),
        percentile(&mut worst.clone(), 0.5),
        percentile(&mut worst, 0.9)
    );
}
