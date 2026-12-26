//! Ground-truth tests for a map that drops out of view for a moment close to
//! a thing: what is mapped after it must be as large as what was before, and
//! what was put down before must be where it was.
//!
//! A phone is carried round a small thing on a table, 45 cm from it, as fast
//! as a person goes who films it from all sides, with an iPhone-like
//! gyroscope, orientation sensor and accelerometer. On the way it is swung
//! aside within a fifth of a second. The pictures of the swing are smeared,
//! the followed points are gone, and the tracker maps anew what it sees,
//! from a way of a few millimetres that it knows only by the accelerometer.
//! What is measured is what a person sees: how far, in the picture, a ring
//! put round the thing before the swing lies from where it truly is.
//!
//! `cargo test --release --test slip_ground_truth -- --ignored --nocapture report`
//! prints several rooms.

mod common;

use common::*;
use quar_engine::tracker::gyro::AxisOrder;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::metres::Units;
use quar_engine::tracker::Tracker6DoF;
use std::f64::consts::TAU;

const WIDTH: u32 = 360;
const HEIGHT: u32 = 640;
const FRAME_MS: f64 = 1000.0 / 30.0;

/// How long the walk lasts, and a round of it (seconds).
const SECONDS: f64 = 14.0;
const ROUND_S: f64 = 14.0;

/// When the ring is put down, and when the phone is swung aside (seconds),
/// by so many degrees and in so long.
const PUT_AT: f64 = 5.0;
const SWUNG_AT: f64 = 7.0;
const SWUNG_BY: f64 = 24.0;
const SWUNG_IN: f64 = 0.2;

/// The camera at `seconds` in the room (Y down, the thing's foot at the
/// origin): its orientation and its place.
fn walk(seconds: f64) -> (Mat3, Vec3) {
    // The first two seconds it is swayed before the thing, then it sets out.
    let on = (seconds - 2.0).max(0.0);
    let on = if on < 1.0 { on * on / 2.0 } else { on - 0.5 };
    let round = TAU * on / ROUND_S + 0.14 * (TAU * 0.45 * seconds).sin();
    let far = 0.40 + 0.02 * (TAU * 0.5 * seconds).sin();
    let centre = Vec3::new(
        far * round.sin(),
        -0.26 + 0.012 * (TAU * 1.8 * seconds).sin() + 0.02 * (TAU * 0.4 * seconds).sin(),
        -far * round.cos(),
    );
    let ahead = Vec3::new(0.0, -0.06, 0.0).sub(&centre).normalize();
    let right = Vec3::new(0.0, 1.0, 0.0).cross(&ahead).normalize();
    let down = ahead.cross(&right);
    let rows = [right, down, ahead].map(|axis| [axis.x, axis.y, axis.z]);
    // Swung aside, and brought back slowly.
    let since = seconds - SWUNG_AT;
    let aside = if since < SWUNG_IN {
        let s = (since / SWUNG_IN).max(0.0);
        s * s * (3.0 - 2.0 * s)
    } else {
        (-(since - SWUNG_IN) / 1.5).exp()
    };
    let swing = rot_y((SWUNG_BY * aside).to_radians());
    (Mat3 { data: rows }.transpose().mul(&swing), centre)
}

/// What is in the room: a heap of bits on a table that has little to see on
/// it, and a floor with a good deal.
fn room(seed: u64) -> Vec<(Vec3, f64, bool)> {
    let mut rng = Rng::new(seed);
    let mut things = Vec::new();
    for _ in 0..260 {
        let at = Vec3::new(rng.symmetric(1.8), 0.45, rng.symmetric(1.8));
        things.push((at, 0.12, true));
    }
    for _ in 0..60 {
        let at = Vec3::new(rng.symmetric(0.2), 0.0, rng.symmetric(0.2));
        things.push((at, 0.03, true));
    }
    for _ in 0..60 {
        let (turn, out) = (TAU * rng.uniform(), 0.08 * rng.uniform().sqrt());
        let at = Vec3::new(out * turn.cos(), -0.18 * rng.uniform(), out * turn.sin());
        things.push((at, 0.025, false));
    }
    things
}

/// What became of the ring: how far off it is in the picture, in pixels, by
/// the second; how long the tracker's steps were after the swing against the
/// true ones.
struct Outcome {
    off: Vec<(f64, f64)>,
    steps: f64,
    metres: bool,
}

/// When a busy page is told of a reading taken at `t_ms`: at once, or once it
/// is through with the picture at hand, the longest wait 42 ms; in whole
/// milliseconds, as Safari stamps it. So an iPhone's came (`reading_clock.rs`).
fn told(t_ms: f64) -> f64 {
    let picture = (t_ms / FRAME_MS).floor();
    let busy = match picture.rem_euclid(9.0) as u32 {
        2 => 42.0 - FRAME_MS,
        1 => FRAME_MS,
        5 => 21.0,
        _ => 9.0,
    };
    t_ms.max(picture * FRAME_MS + busy).floor()
}

fn run(seed: u64, late: bool) -> Outcome {
    let (r0, c0) = walk(0.0);
    // The tracker's world is the first camera's frame.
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
    // Eight places on a ring round the thing.
    let ring: Vec<Vec3> = (0..8)
        .map(|k| TAU * k as f64 / 8.0)
        .map(|a| to_world(&Vec3::new(0.12 * a.cos(), 0.0, 0.12 * a.sin())))
        .collect();

    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(4321 + seed);
    let (mut sensor_noise, mut accel_noise) = (Rng::new(77 + seed), Rng::new(91 + seed));
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    let (gyro, accel) = (GyroModel::iphone(), AccelModel::iphone());
    assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));

    let (mut next_rate_ms, mut next_tilt_ms, mut next_accel_ms) = (-200.0, -50.0, -200.0);
    let mut anchors: Vec<u32> = Vec::new();
    let mut outcome = Outcome {
        off: Vec::new(),
        steps: 0.0,
        metres: false,
    };
    let (mut went, mut truly, mut before) = (0.0, 0.0, None::<(Vec3, Vec3)>);
    for i in 0..(SECONDS * 1000.0 / FRAME_MS) as usize {
        let shown_ms = i as f64 * FRAME_MS;
        let seconds = shown_ms / 1000.0;
        // The shutter is open for most of a frame: a swing smears it.
        let swinging = seconds > SWUNG_AT - 0.05 && seconds < SWUNG_AT + SWUNG_IN + 0.05;
        let open = if swinging { 12 } else { 1 };
        let mut sum = vec![0u32; (WIDTH * HEIGHT * 4) as usize];
        for k in 0..open {
            let (r_wc, centre) = pose(shown_ms + 24.0 * (k as f64 / open as f64 - 0.5));
            let (w, h) = (WIDTH as usize, HEIGHT as usize);
            let grain = if open > 1 { 0.0 } else { 1.5 };
            let part = render(
                &scene,
                &intrinsics,
                w,
                h,
                &r_wc,
                &centre,
                9.0,
                grain,
                &mut noise,
            );
            sum.iter_mut().zip(&part).for_each(|(s, p)| *s += *p as u32);
        }
        let frame: Vec<u8> = sum.iter().map(|s| (s / open) as u8).collect();
        let (r_wc, centre) = pose(shown_ms);
        let stamped_ms = shown_ms + gyro.frame_delay_ms;
        while next_rate_ms <= stamped_ms {
            let (alpha, beta, gamma) =
                gyro_reading(&orientation, next_rate_ms, &gyro, &mut sensor_noise);
            let stamp = if late {
                told(next_rate_ms)
            } else {
                next_rate_ms
            };
            tracker.push_rotation_rate(stamp, alpha, beta, gamma, 0.0);
            next_rate_ms += if late { 1000.0 / 60.0 } else { 10.0 };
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
            let stamp = if late {
                told(next_accel_ms)
            } else {
                next_accel_ms
            };
            tracker.push_acceleration(stamp, linear, with_gravity, 0.0);
            next_accel_ms += 1000.0 / 60.0;
        }
        let estimate = tracker
            .process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
            .expect("a pose for every frame");
        let said = Vec3::from_array(estimate.translation.map(|v| v as f64));
        let said_r = quaternion_to_matrix(&estimate.rotation);
        if std::env::var("QUAR_SHOW").is_ok() {
            let r = tracker.frame_report();
            println!(
                "{seconds:.2} {} map {} slipped {:.3} applied {:.3}",
                r.mode, r.map_points, r.metres_slipped, r.metres_applied
            );
        }
        if anchors.is_empty() && seconds >= PUT_AT {
            outcome.metres = tracker.units() == Units::Metres;
            for place in &ring {
                let from_here = r_wc.transpose().mul_vec(&place.sub(&centre));
                anchors.extend(tracker.place_anchor(said.add(&said_r.mul_vec(&from_here))));
            }
        }
        if seconds > SWUNG_AT + 1.0 {
            if let Some((said_then, then)) = before {
                went += said.sub(&said_then).norm();
                truly += centre.sub(&then).norm();
            }
            before = Some((said, centre));
        }
        let mut px: Vec<f64> = Vec::new();
        for (id, place) in anchors.iter().zip(&ring) {
            let (by_tracker, _, _) = tracker.anchor(*id).expect("the anchor stands");
            let seen = said_r.transpose().mul_vec(&by_tracker.sub(&said));
            let (u, v) = (
                intrinsics.fx * seen.x / seen.z + intrinsics.cx,
                intrinsics.fy * seen.y / seen.z + intrinsics.cy,
            );
            let (tu, tv) = project(&intrinsics, &r_wc, &centre, place);
            px.push((u - tu).hypot(v - tv));
        }
        if !px.is_empty() {
            outcome.off.push((seconds, percentile(&mut px, 0.5)));
        }
    }
    outcome.steps = went / truly;
    outcome
}

/// The typical distance over a part of the walk (seconds).
fn typical(outcome: &Outcome, from: f64, to: f64) -> f64 {
    let mut px: Vec<f64> = outcome
        .off
        .iter()
        .filter(|(at, _)| *at >= from && *at < to)
        .map(|(_, px)| *px)
        .collect();
    percentile(&mut px, 0.5)
}

/// The ring is where it was put for the rest of the walk, and the tracker
/// goes on in metres.
fn stays_where_it_was_put(seed: u64) {
    let o = run(seed, false);
    assert!(o.metres, "the world was not in metres when it was put down");
    let off = typical(&o, SECONDS - 3.0, SECONDS);
    assert!(
        off < 40.0 && (o.steps - 1.0).abs() < 0.1,
        "the ring is {off:.1} px off at the end, and the steps are {:.3} of the true ones",
        o.steps
    );
}

/// In 0.7.0 it was 91 px off (26 now), the steps 0.86 of the true ones.
#[test]
fn a_ring_stays_put_when_the_phone_is_swung_aside() {
    stays_where_it_was_put(2);
}

/// In 0.7.0 101 px (32 now), and 0.82.
#[test]
fn and_in_another_room() {
    stays_where_it_was_put(5);
}

/// The page is busy, and hears of the phone's motion late: until the swing
/// the ring is 6 px off by the stamps as they come, and 1.4 with the readings
/// put where they were taken. (After the swing the slip outweighs it.)
#[test]
fn readings_that_come_late_do_not_move_it() {
    let o = run(4, true);
    let off = typical(&o, PUT_AT, SWUNG_AT);
    assert!(off < 3.0, "the ring is {off:.1} px off before the swing");
}

fn rooms() -> Vec<u64> {
    std::env::var("QUAR_SEEDS").map_or((1..7).collect(), |seeds| {
        seeds.split(',').filter_map(|s| s.parse().ok()).collect()
    })
}

#[test]
#[ignore = "prints several rooms"]
fn report() {
    for seed in rooms() {
        let o = run(seed, std::env::var("QUAR_LATE").is_ok());
        println!(
            "room {seed}: in metres {}, the ring off by {:.1} px before the swing, {:.1} in the two seconds after it, {:.1} at the end; steps x{:.3}",
            o.metres,
            typical(&o, PUT_AT, SWUNG_AT),
            typical(&o, SWUNG_AT + SWUNG_IN, SWUNG_AT + 2.0),
            typical(&o, SECONDS - 3.0, SECONDS),
            o.steps,
        );
    }
}
