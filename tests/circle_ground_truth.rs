//! Ground-truth tests for a walk all the way round a thing: where it ends is
//! where it began, and what stands at the thing's foot must be there still.
//!
//! A little table with a cloth of small squares, all of two kinds, and a
//! thing in the middle; things lie about on the floor. A phone is carried
//! round the table once and a quarter, 70 cm from the thing and looking down
//! at it, with an iPhone-like gyroscope and orientation sensor. On the way
//! every point is mapped from a pose that rests on the points before it, and
//! by the end of the round the map has slipped: the cloth where the walk
//! began is seen a few pixels from where it was mapped. Its squares look so
//! alike that no point by itself says so. What is measured is what a person
//! sees: how far, in the picture, the foot of the thing by the tracker lies
//! from where it truly is.
//!
//! `cargo test --release --test circle_ground_truth -- --ignored --nocapture report`
//! prints each eighth of the walk for several rooms.

mod common;

use common::*;
use quar_engine::tracker::gyro::AxisOrder;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::Tracker6DoF;
use std::f64::consts::TAU;

const WIDTH: u32 = 360;
const HEIGHT: u32 = 640;
const FRAME_MS: f64 = 1000.0 / 30.0;

/// The walk: this long for a round, and so many rounds.
const ROUND_S: f64 = 26.0;
const ROUNDS: f64 = 1.25;

/// Where the foot of the thing is put on an anchor, in rounds.
const PUT_AT: f64 = 0.08;

/// The cloth's squares are this wide, and the table this far each way.
const SQUARE: f64 = 0.03;
const TABLE: f64 = 0.51;

/// The camera at `seconds` in the room (Y down, the thing's foot at the
/// origin): its orientation and its place.
fn walk(seconds: f64) -> (Mat3, Vec3) {
    // Under way within a second and a half.
    let on = if seconds < 1.5 {
        seconds * seconds / 3.0
    } else {
        seconds - 0.75
    };
    let round = TAU * on / ROUND_S;
    let step = (seconds / 1.0).min(1.0);
    let far = 0.58 + 0.015 * (2.0 * round + 0.4).sin() + 0.006 * step * (TAU * 0.9 * seconds).sin();
    let centre = Vec3::new(
        far * round.sin(),
        -0.39 - 0.02 * (1.5 * round).sin() + 0.008 * step * (TAU * 1.8 * seconds).sin(),
        -far * round.cos(),
    );
    let looks_at = Vec3::new(
        0.012 * (3.0 * round).sin(),
        -0.06,
        0.012 * (2.0 * round).cos(),
    );
    let ahead = looks_at.sub(&centre).normalize();
    let right = Vec3::new(0.0, 1.0, 0.0).cross(&ahead).normalize();
    let down = ahead.cross(&right);
    let rows = [right, down, ahead].map(|axis| [axis.x, axis.y, axis.z]);
    (Mat3 { data: rows }.transpose(), centre)
}

/// What is in the room: each thing's place, its width, and for a flat one
/// the two directions it lies along. The cloth's squares come first.
type Thing = (Vec3, f64, Option<(Vec3, Vec3)>);

fn room(seed: u64) -> (Vec<Thing>, usize) {
    let mut rng = Rng::new(seed);
    let (x, z) = (Vec3::new(1.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 1.0));
    let mut things: Vec<Thing> = Vec::new();
    // The floor under the table, so that the cloth is painted over it.
    let mut under: Vec<Thing> = Vec::new();
    for _ in 0..160 {
        let at = Vec3::new(rng.symmetric(2.2), 0.72, rng.symmetric(2.2));
        under.push((at, 0.16, Some((x, z))));
    }
    let squares = (2.0 * TABLE / SQUARE).round() as usize;
    let first = under.len();
    things.append(&mut under);
    for row in 0..squares {
        for col in 0..squares {
            let at = |k: usize| -TABLE + SQUARE * (k as f64 + 0.5);
            things.push((Vec3::new(at(col), 0.0, at(row)), SQUARE, Some((x, z))));
        }
    }
    // The thing itself: a heap of bits, 24 cm across and 20 cm high.
    for _ in 0..45 {
        let (turn, out) = (TAU * rng.uniform(), 0.12 * rng.uniform().sqrt());
        let at = Vec3::new(out * turn.cos(), -0.2 * rng.uniform(), out * turn.sin());
        things.push((at, 0.035, None));
    }
    (things, first)
}

/// How far off the foot of the thing is in one frame.
struct Shot {
    rounds: f64,
    /// In the picture, in pixels.
    px: f64,
    /// The tracker's orientation against the true one, in degrees.
    turned: f64,
}

fn run(seed: u64) -> Vec<Shot> {
    let (r0, c0) = walk(0.0);
    // The tracker's world is the first camera's frame.
    let to_world = |room: &Vec3| r0.transpose().mul_vec(&room.sub(&c0));
    let turned = |way: &Vec3| r0.transpose().mul_vec(way);
    let (things, first) = room(seed);
    let squares = (2.0 * TABLE / SQUARE).round() as usize;
    let lying: Vec<Option<(Vec3, Vec3)>> = things
        .iter()
        .map(|(_, _, lying)| lying.map(|(across, along)| (turned(&across), turned(&along))))
        .collect();
    let places: Vec<(Vec3, f64)> = things
        .iter()
        .map(|(place, width, _)| (to_world(place), *width))
        .collect();
    let scene = Scene::of_things(seed, &places)
        .lying_flat(&lying)
        // Two kinds of squares, turn and turn about, each like the next but one.
        .painted_like(&|index| {
            if index < first || index >= first + squares * squares {
                return index;
            }
            let square = index - first;
            first + (square / squares + square % squares) % 2
        });
    let pose = |t_ms: f64| {
        let (orientation, centre) = walk(t_ms.max(0.0) / 1000.0);
        (r0.transpose().mul(&orientation), to_world(&centre))
    };
    let orientation = |t_ms: f64| pose(t_ms).0;
    let up = turned(&Vec3::new(0.0, -1.0, 0.0));
    let foot = to_world(&Vec3::new(0.0, 0.0, 0.0));

    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let (mut noise, mut sensor_noise) = (Rng::new(4321 + seed), Rng::new(77 + seed));
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    let gyro = GyroModel::iphone();
    assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));

    let (mut next_rate_ms, mut next_tilt_ms) = (-200.0, -50.0);
    let mut anchor = None;
    let mut shots = Vec::new();
    for i in 0..(ROUNDS * ROUND_S * 1000.0 / FRAME_MS) as usize {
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
            let (beta, gamma) =
                orientation_reading(&orientation(next_tilt_ms), &up, 0.4, &mut sensor_noise);
            tracker.push_orientation(next_tilt_ms, 0.0, beta, gamma, 0.0);
            next_tilt_ms += 1000.0 / 60.0;
        }
        let estimate = tracker
            .process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
            .expect("a pose for every frame");
        let said = Vec3::new(
            estimate.translation[0] as f64,
            estimate.translation[1] as f64,
            estimate.translation[2] as f64,
        );
        let said_r = quaternion_to_matrix(&estimate.rotation);
        let rounds = shown_ms / 1000.0 / ROUND_S;
        if anchor.is_none() && rounds >= PUT_AT {
            // Where the tracker sees it: the way it truly lies, as far off
            // as the tracker's units have it.
            let units = said.norm() / centre.norm();
            let from_here = r_wc.transpose().mul_vec(&foot.sub(&centre)).scale(units);
            anchor = tracker.place_anchor(said.add(&said_r.mul_vec(&from_here)));
        }
        let Some((by_tracker, _, _)) = anchor.and_then(|id| tracker.anchor(id)) else {
            continue;
        };
        let seen = said_r.transpose().mul_vec(&by_tracker.sub(&said));
        let (u, v) = (
            intrinsics.fx * seen.x / seen.z + intrinsics.cx,
            intrinsics.fy * seen.y / seen.z + intrinsics.cy,
        );
        let (tu, tv) = project(&intrinsics, &r_wc, &centre, &foot);
        shots.push(Shot {
            rounds,
            px: (u - tu).hypot(v - tv),
            turned: rotation_angle_deg(&said_r, &r_wc),
        });
    }
    shots
}

/// The typical distance and turn over a part of the walk (in rounds).
fn typical(shots: &[Shot], from: f64, to: f64) -> (f64, f64) {
    let part = || {
        shots
            .iter()
            .filter(|shot| shot.rounds >= from && shot.rounds < to)
    };
    let mut px: Vec<f64> = part().map(|shot| shot.px).collect();
    let mut turned: Vec<f64> = part().map(|shot| shot.turned).collect();
    (percentile(&mut px, 0.5), percentile(&mut turned, 0.5))
}

/// The last eighth of the walk, over the cloth where it began: the map has
/// been put right there, in direction and in place.
fn ends_where_it_began(seed: u64, px: f64, turn: f64) {
    let shots = run(seed);
    let (off, turned) = typical(&shots, ROUNDS - 0.125, ROUNDS);
    assert!(
        off < px && turned < turn,
        "after a round the thing's foot is {off:.1} px off, the tracker turned by {turned:.2} degrees"
    );
}

/// Without `circle.rs` it is 3.0 px off, and 0.65 degrees.
#[test]
fn a_walk_round_a_table_ends_where_it_began() {
    ends_where_it_began(14, 1.5, 0.4);
}

/// Without it 5.0 px and 0.83 degrees; and 6 px and more where the direction
/// is put right and the size is left as it was.
#[test]
fn and_walks_on_at_the_size_it_began_with() {
    ends_where_it_began(21, 3.5, 0.5);
}

fn rooms() -> Vec<u64> {
    std::env::var("QUAR_SEEDS").map_or((11..17).collect(), |seeds| {
        seeds.split(',').filter_map(|s| s.parse().ok()).collect()
    })
}

#[test]
#[ignore = "prints each eighth of the walk for several rooms"]
fn report() {
    for seed in rooms() {
        let shots = run(seed);
        let eighths: Vec<String> = (0..(8.0 * ROUNDS) as usize)
            .map(|k| {
                let (px, turned) = typical(&shots, k as f64 / 8.0, (k + 1) as f64 / 8.0);
                format!("{px:5.1} px {turned:4.2}°")
            })
            .collect();
        println!("room {seed}: {}", eighths.join(" | "));
    }
}
