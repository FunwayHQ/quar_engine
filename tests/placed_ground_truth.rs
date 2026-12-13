//! Ground-truth tests for what is placed on a surface: it has to stay where
//! it was put while the camera moves about, also when it has been out of
//! view for a while.
//!
//! A room with things on its walls is drawn along a known camera path, as a
//! phone held upright sees it: a step to the side, which maps the wall
//! ahead; a pause, in which something is hung on that wall where the middle
//! of the picture lands; and then what a person does next. They walk
//! backwards, away from the wall; or they turn away to another wall, walk
//! on, and turn back. The things in the room have sizes of their own, so
//! the picture's detail shrinks as the camera backs away, as it does in a
//! room. What is measured is what a person sees: how far the thing that was
//! hung ends up, in the picture, from the place on the wall it was hung on.
//!
//! `cargo test --release --test placed_ground_truth -- --ignored --nocapture report`
//! prints a line per session (`QUAR_FRAMES=1`: every fifth frame as well).

mod common;

use common::*;
use quar_engine::tracker::gyro::AxisOrder;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::Tracker6DoF;

const WIDTH: u32 = 360;
const HEIGHT: u32 = 640;
const FRAME_MS: f64 = 1000.0 / 30.0;

/// The wall ahead is this far from where the camera starts, the wall to the
/// right this far to the side, and the floor this far below (Y points down).
const WALL: f64 = 2.0;
const RIGHT_WALL: f64 = 2.4;
const LEFT_WALL: f64 = 2.0;
const FLOOR: f64 = 1.3;

/// Seconds: the step to the side ends, the thing is hung.
const STEPPED: f64 = 1.6;
const HUNG: f64 = 2.2;

fn smooth(s: f64) -> f64 {
    let u = s.clamp(0.0, 1.0);
    u * u * (3.0 - 2.0 * u)
}

/// A hand is never still: a degree or two each way, all the time. And each
/// footfall of a walk (`walking`: 0 to 1 over the walk, a little under two
/// steps a second) jolts the phone by `jolt` degrees and settles again.
fn hand(t: f64, walking: Option<f64>, jolt: f64) -> (f64, f64, f64) {
    let turn = std::f64::consts::TAU;
    let mut yaw = 1.5 * (turn * 0.35 * t).sin() + 0.6 * (turn * 1.3 * t + 0.4).sin();
    let mut pitch = 1.2 * (turn * 0.27 * t + 1.0).sin() - 1.2 * 1f64.sin();
    let mut roll = 0.8 * (turn * 0.4 * t).sin();
    if let Some(since) = walking {
        let since = since % 0.55;
        let shake = jolt * (-since / 0.06).exp() * (turn * since / 0.09).sin();
        pitch += shake;
        roll += 0.6 * shake;
        yaw += 0.3 * shake;
    }
    (yaw.to_radians(), pitch.to_radians(), roll.to_radians())
}

/// The camera `t` seconds in, in the room (X right, Y down, Z towards the
/// wall ahead; the camera starts at the origin): a step to the side, a
/// pause, then backwards away from the wall at walking pace.
fn walking_away(t: f64, jolt: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let (from, to, far) = (2.6, 7.6, 2.5);
    let walking = (t > from && t < to).then_some(t - from);
    let (yaw, pitch, roll) = hand(t, walking, jolt);
    let orientation = rot_y(yaw).mul(&rot_x(pitch)).mul(&rot_z(roll));
    let pace = if walking.is_some() { 1.0 } else { 0.0 };
    let centre = Vec3::new(
        0.35 * smooth(t / STEPPED) + pace * 0.02 * (turn * 0.9 * t).sin(),
        0.01 * (turn * 0.5 * t).sin() + pace * 0.015 * (turn * 1.8 * t).sin(),
        -far * smooth((t - from) / (to - from)),
    );
    (orientation, centre)
}

/// A step to the side, a pause; then the holder turns to the wall on the
/// right (the wall ahead leaves the picture altogether), walks a few steps
/// backwards along it, and turns back to the wall ahead, which is now
/// further off. The phone is held at arm's length, so it swings round on
/// an arc as its holder turns.
fn away_and_back(t: f64, jolt: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let arm = 0.35;
    let quarter = 85f64.to_radians();
    // Turned away between 2.6 and 4.4 s, walking until 6.6, back by 8.4.
    let turned = smooth((t - 2.6) / 1.8) - smooth((t - 6.6) / 1.8);
    let (from, to, far) = (4.4, 6.6, 1.2);
    let walking = (t > from && t < to).then_some(t - from);
    let (yaw, pitch, roll) = hand(t, walking, jolt);
    let facing = quarter * turned;
    let orientation = rot_y(facing + yaw).mul(&rot_x(pitch)).mul(&rot_z(roll));
    let pace = if walking.is_some() { 1.0 } else { 0.0 };
    // The holder stands an arm's length behind the phone.
    let holder = Vec3::new(
        0.35 * smooth(t / STEPPED),
        0.01 * (turn * 0.5 * t).sin() + pace * 0.015 * (turn * 1.8 * t).sin(),
        -arm - far * smooth((t - from) / (to - from)),
    );
    let centre = holder.add(&rot_y(facing).mul_vec(&Vec3::new(0.0, 0.0, arm)));
    (orientation, centre)
}

/// Looking down at a floor, as someone who has just stood a thing on it: a
/// step to the side, a pause; then a quick glance at the wall to the left
/// and back, each a swing of the arm fast enough to smear the picture.
/// After that the phone is held on the floor again, never quite still.
fn glance_aside(t: f64, jolt: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let arm = 0.35;
    let down = 40f64.to_radians();
    let aside = 80f64.to_radians();
    // Away between 3.0 and 3.45 s, back between 4.0 and 4.45.
    let turned = smooth((t - 3.0) / 0.45) - smooth((t - 4.0) / 0.45);
    let (yaw, pitch, roll) = hand(t, None, jolt);
    let facing = -aside * turned;
    // Looking at the wall, the phone is raised a little.
    let orientation = rot_y(facing + yaw)
        .mul(&rot_x(-down * (1.0 - 0.6 * turned) + pitch))
        .mul(&rot_z(roll));
    let holder = Vec3::new(
        0.35 * smooth(t / STEPPED) + 0.04 * (turn * 0.21 * t).sin(),
        0.01 * (turn * 0.5 * t).sin(),
        -arm,
    );
    let centre = holder.add(&rot_y(facing).mul_vec(&Vec3::new(0.0, 0.0, arm)));
    (orientation, centre)
}

/// The room's things: three walls with small and large things on them, and
/// a floor. `(place, width)`.
fn room(seed: u64) -> Vec<(Vec3, f64)> {
    let mut rng = Rng::new(seed);
    let mut things = Vec::new();
    // Most of what hangs on a wall is small; some of it is not.
    let width = |i: usize, rng: &mut Rng| match i % 10 {
        0 => 0.25 + 0.2 * rng.uniform(),
        1..=3 => 0.1 + 0.1 * rng.uniform(),
        _ => 0.04 + 0.04 * rng.uniform(),
    };
    for i in 0..300 {
        let wide = width(i, &mut rng);
        things.push((
            Vec3::new(-2.6 + 5.0 * rng.uniform(), -1.7 + 3.0 * rng.uniform(), WALL),
            wide,
        ));
    }
    for i in 0..300 {
        let wide = width(i, &mut rng);
        things.push((
            Vec3::new(
                RIGHT_WALL,
                -1.7 + 3.0 * rng.uniform(),
                -4.0 + 6.0 * rng.uniform(),
            ),
            wide,
        ));
    }
    for _ in 0..260 {
        things.push((
            Vec3::new(
                -2.6 + 5.0 * rng.uniform(),
                FLOOR,
                -4.0 + 6.0 * rng.uniform(),
            ),
            0.05 + 0.1 * rng.uniform(),
        ));
    }
    // The wall to the left, and more of the floor near the holder's feet.
    for i in 0..300 {
        let wide = width(i, &mut rng);
        things.push((
            Vec3::new(
                -LEFT_WALL,
                -1.7 + 3.0 * rng.uniform(),
                -4.0 + 6.0 * rng.uniform(),
            ),
            wide,
        ));
    }
    for _ in 0..220 {
        things.push((
            Vec3::new(
                -1.6 + 3.2 * rng.uniform(),
                FLOOR,
                -0.4 + 2.4 * rng.uniform(),
            ),
            0.03 + 0.07 * rng.uniform(),
        ));
    }
    things
}

/// One session.
#[derive(Clone, Copy)]
struct Take {
    /// Where the camera is `t` seconds in, with footfalls that jolt the
    /// phone by so many degrees.
    path: fn(f64, f64) -> (Mat3, Vec3),
    seconds: f64,
    jolt: f64,
    /// The shutter is open for this many milliseconds (0: a frozen picture).
    shutter_ms: f64,
    seed: u64,
}

/// What a frame of a session showed.
struct Shot {
    seconds: f64,
    /// How far, in pixels, the thing that was hung is from the place on the
    /// wall it was hung on; `None` before it is hung, and while that place
    /// is out of the picture.
    off: Option<f64>,
    mode: &'static str,
    /// Mapped points the pose rests on, and lost ones found again.
    map_points: u32,
    refound: u32,
    tracked: usize,
    /// How far the tracker has the camera from where it truly is, as a share
    /// of the distance to the wall ahead at the start (the tracker's units
    /// are put into the room's by the travel up to the hanging).
    astray: f64,
}

struct Session {
    shots: Vec<Shot>,
    /// What the middle of the picture landed on when the thing was hung.
    landed_on: &'static str,
}

impl Session {
    /// The worst and the last of `off` from `from` seconds on.
    fn off_from(&self, from: f64) -> (f64, f64) {
        let seen: Vec<f64> = self
            .shots
            .iter()
            .filter(|shot| shot.seconds >= from)
            .filter_map(|shot| shot.off)
            .collect();
        (
            seen.iter().cloned().fold(0.0, f64::max),
            seen.last().copied().unwrap_or(f64::NAN),
        )
    }
}

fn run(take: &Take) -> Session {
    let (r0, c0) = (take.path)(0.0, take.jolt);
    // The tracker's world is the first camera's frame.
    let to_world = |room: &Vec3| r0.transpose().mul_vec(&room.sub(&c0));
    let things: Vec<(Vec3, f64)> = room(take.seed)
        .iter()
        .map(|(place, width)| (to_world(place), *width))
        .collect();
    let scene = Scene::of_things(take.seed, &things);
    let pose = |t: f64| {
        let (orientation, centre) = (take.path)(t, take.jolt);
        (r0.transpose().mul(&orientation), to_world(&centre))
    };
    let up = r0.transpose().mul_vec(&Vec3::new(0.0, -1.0, 0.0));

    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(4321);
    let mut sensor_noise = Rng::new(77);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    // The phone has been here before: how its gyroscope reads is known.
    let gyro = GyroModel::iphone();
    assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));

    let orientation = |t_ms: f64| pose(t_ms / 1000.0).0;
    let mut next_rate_ms = -200.0;
    let mut next_tilt_ms = -50.0;
    let frames = (take.seconds * 1000.0 / FRAME_MS) as usize;
    let hang_at = (HUNG * 1000.0 / FRAME_MS) as usize;
    let draw = |at_ms: f64, noise: &mut Rng| {
        let (r, c) = pose(at_ms / 1000.0);
        render(
            &scene,
            &intrinsics,
            WIDTH as usize,
            HEIGHT as usize,
            &r,
            &c,
            9.0,
            1.5,
            noise,
        )
    };

    // The thing that is hung: where the tracker has it (its own world and
    // units), and the place on the wall it was hung on (the true world).
    let mut hung: Option<(Vec3, Vec3)> = None;
    // The tracker's units per unit of the room, by the travel up to there.
    let mut units = 1.0;
    let mut landed_on = "nothing";
    let mut shots = Vec::new();
    for i in 0..frames {
        let shown_ms = i as f64 * FRAME_MS;
        let (r_wc, centre) = pose(shown_ms / 1000.0);
        // The picture gathers light for as long as the shutter is open: it
        // is the mean of what the camera sees over that time. (Where the
        // camera turns by less than a seventh of a degree in that time, as
        // a hand that is merely unsteady does, nothing is smeared by more
        // than a pixel, and one look will do.)
        let turns = {
            let open = take.shutter_ms / 2000.0;
            let (before, _) = pose(shown_ms / 1000.0 - open);
            let (after, _) = pose(shown_ms / 1000.0 + open);
            rotation_angle_deg(&before, &after)
        };
        let frame = if take.shutter_ms > 0.0 && turns > 0.15 {
            let takes = 4;
            let mut sum = vec![0u32; (WIDTH * HEIGHT * 4) as usize];
            for k in 0..takes {
                let at = shown_ms + take.shutter_ms * (k as f64 / (takes - 1) as f64 - 0.5);
                for (total, value) in sum.iter_mut().zip(&draw(at, &mut noise)) {
                    *total += *value as u32;
                }
            }
            sum.iter()
                .map(|total| (total / takes as u32) as u8)
                .collect()
        } else {
            draw(shown_ms, &mut noise)
        };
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
        let estimate = tracker
            .process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
            .expect("a pose for every frame");
        let said = Vec3::new(
            estimate.translation[0] as f64,
            estimate.translation[1] as f64,
            estimate.translation[2] as f64,
        );
        let said_r = quaternion_to_matrix(&estimate.rotation);

        if i == hang_at {
            // Where the middle of the picture lands, by the tracker; and the
            // place on the wall ahead that the middle of the picture truly
            // shows.
            let ahead = r_wc.mul_vec(&Vec3::new(0.0, 0.0, 1.0));
            let wall_normal = r0.transpose().mul_vec(&Vec3::new(0.0, 0.0, 1.0));
            let on_wall = to_world(&Vec3::new(0.0, 0.0, WALL));
            let floor_normal = r0.transpose().mul_vec(&Vec3::new(0.0, 1.0, 0.0));
            let on_floor = to_world(&Vec3::new(0.0, FLOOR, 0.0));
            // The wall ahead or the floor, whichever the line meets first.
            let along = [(on_wall, wall_normal), (on_floor, floor_normal)]
                .iter()
                .map(|(on, normal)| on.sub(&centre).dot(normal) / ahead.dot(normal))
                .filter(|along| *along > 0.0)
                .fold(f64::MAX, f64::min);
            let truly = centre.add(&ahead.scale(along));
            if let Some(landing) = tracker.landing_at(WIDTH as f64 / 2.0, HEIGHT as f64 / 2.0) {
                landed_on = match (landing.upright, landing.kind) {
                    (true, kind) => kind,
                    (false, "surface") => "a level surface",
                    (false, "points") => "level points",
                    (false, _) => "level ground continued",
                };
                hung = Some((landing.position, truly));
            }
            units = said.norm() / centre.norm();
        }
        let off = hung.and_then(|(by_tracker, truly)| {
            // Only while the place itself is in the picture.
            let there = r_wc.transpose().mul_vec(&truly.sub(&centre));
            let (tu, tv) = project(&intrinsics, &r_wc, &centre, &truly);
            let in_view =
                there.z > 0.1 && tu >= 0.0 && tv >= 0.0 && tu < WIDTH as f64 && tv < HEIGHT as f64;
            let seen = said_r.transpose().mul_vec(&by_tracker.sub(&said));
            let (u, v) = (
                intrinsics.fx * seen.x / seen.z + intrinsics.cx,
                intrinsics.fy * seen.y / seen.z + intrinsics.cy,
            );
            (in_view && seen.z > 0.0).then(|| (u - tu).hypot(v - tv))
        });
        let report = tracker.frame_report();
        if std::env::var("QUAR_DETAIL").is_ok() {
            eprintln!(
                "    frame {i:3} {:5.2} s {:9} matches {:3} turn {:3} travel {:3} parallax {:5.2} share {:.2} gap {:6.2} gyro {} {:?} keyframe {} map {:3} refound {:2} size {:4}",
                shown_ms / 1000.0,
                report.mode,
                report.matches,
                report.turn_inliers,
                report.travel_inliers,
                report.parallax_deg,
                report.travel_share,
                report.gyro_gap_deg,
                if report.gyro_used { "used" } else { "not" },
                tracker.gyro_status(),
                if report.new_keyframe { "new" } else { "-" },
                report.map_points,
                report.map_refound,
                report.map_size,
            );
        }
        shots.push(Shot {
            seconds: shown_ms / 1000.0,
            off,
            mode: report.mode,
            map_points: report.map_points,
            refound: report.map_refound,
            tracked: tracker.tracked_point_count(),
            astray: if i >= hang_at {
                said.scale(1.0 / units).sub(&centre).norm() / WALL
            } else {
                f64::NAN
            },
        });
    }
    Session { shots, landed_on }
}

fn walk_away(seed: u64, jolt: f64, shutter_ms: f64) -> Take {
    Take {
        path: walking_away,
        seconds: 8.0,
        jolt,
        shutter_ms,
        seed,
    }
}

fn glance(seed: u64, shutter_ms: f64) -> Take {
    Take {
        path: glance_aside,
        seconds: 7.0,
        jolt: 0.0,
        shutter_ms,
        seed,
    }
}

fn look_away(seed: u64, jolt: f64, shutter_ms: f64) -> Take {
    Take {
        path: away_and_back,
        seconds: 10.0,
        jolt,
        shutter_ms,
        seed,
    }
}

#[test]
fn what_hangs_on_a_wall_stays_put_while_its_holder_walks_backwards() {
    // The wall is in view all the time, further and further off: twice as
    // far at the end as when the thing was hung.
    let session = run(&walk_away(12, 0.0, 0.0));
    assert_eq!(session.landed_on, "surface");
    let (worst, _) = session.off_from(2.6);
    assert!(worst < 1.0, "it is up to {worst:.2} px from its place");
}

#[test]
fn what_was_hung_is_in_its_place_again_after_looking_away() {
    // The holder turns to another wall, walks on along it, and turns back:
    // the wall the thing hangs on was out of the picture for four seconds,
    // and is 1.2 further off than it was. While it was away the pose
    // drifted, as it must with nothing mapped in view; the old points are
    // known again from further off, and the pose is taken back to them.
    let session = run(&look_away(12, 0.0, 0.0));
    assert_eq!(session.landed_on, "surface");
    let (worst, last) = session.off_from(8.6);
    assert!(
        worst < 1.5 && last < 1.0,
        "back in view it is up to {worst:.2} px from its place, {last:.2} at the end"
    );
    let astray = session.shots.last().expect("frames").astray;
    assert!(
        astray < 0.03,
        "the camera ends {:.1}% of the wall's distance from where it is",
        100.0 * astray
    );
    // It was the old map that put it right.
    let found_again: u32 = session
        .shots
        .iter()
        .filter(|shot| shot.seconds > 7.0)
        .map(|shot| shot.refound)
        .sum();
    assert!(
        found_again >= 12,
        "only {found_again} old points were found again"
    );
}

#[test]
fn a_quick_glance_aside_leaves_nothing_displaced() {
    // Something stands on the floor; the holder glances at the wall to the
    // left and back, each a swing of the arm that smears the picture (the
    // shutter is open 16 ms). Half a second after the floor is back in the
    // picture the thing is where it was put. (It used to be left 15 to 20
    // px off for good: a keyframe taken in a smeared picture stood, with
    // the position kept, and what was mapped during the swing outvoted the
    // points mapped before it.)
    let session = run(&glance(12, 16.0));
    assert_eq!(session.landed_on, "a level surface");
    let (worst, last) = session.off_from(5.0);
    assert!(
        worst < 2.0 && last < 1.0,
        "after the glance it is up to {worst:.2} px from its place, {last:.2} at the end"
    );
    // And the tracker did not sit out the seconds after it.
    let stuck = session
        .shots
        .iter()
        .filter(|shot| shot.seconds > 5.0 && shot.mode == "unmatched")
        .count();
    assert_eq!(stuck, 0, "{stuck} frames after the glance went unexplained");
}

#[test]
fn after_a_smeared_swing_the_tracker_does_not_sit_out_what_follows() {
    // The same glance in another room, where the swing back left the
    // tracker with a keyframe taken in a smeared picture. It followed a
    // hundred points for the next seconds and explained none of them, the
    // position kept all the while; the thing on the floor ended 20 px off.
    let session = run(&glance(11, 16.0));
    let unexplained = session
        .shots
        .iter()
        .filter(|shot| shot.seconds > 4.8 && shot.mode == "unmatched")
        .count();
    assert_eq!(
        unexplained, 0,
        "{unexplained} frames after the swing went unexplained"
    );
    let (worst, last) = session.off_from(5.5);
    assert!(
        worst < 4.0 && last < 1.0,
        "after the swing it is up to {worst:.2} px from its place, {last:.2} at the end"
    );
}

/// `cargo test --release --test placed_ground_truth -- --ignored --nocapture report`
/// (`QUAR_SEEDS=11,12,13` for other rooms.)
#[test]
#[ignore]
fn report() {
    let seeds: Vec<u64> = std::env::var("QUAR_SEEDS")
        .ok()
        .map(|list| {
            list.split(',')
                .filter_map(|seed| seed.parse().ok())
                .collect()
        })
        .unwrap_or_else(|| vec![11, 12]);
    let every: usize = std::env::var("QUAR_EVERY")
        .ok()
        .and_then(|every| every.parse().ok())
        .unwrap_or(5);
    for seed in seeds {
        let sessions: [(&str, f64, Take); 8] = [
            (
                "a glance aside and back, frozen pictures",
                5.0,
                glance(seed, 0.0),
            ),
            (
                "a glance aside and back, a shutter of 16 ms",
                5.0,
                glance(seed, 16.0),
            ),
            (
                "walking backwards, a smooth walk",
                2.6,
                walk_away(seed, 0.0, 0.0),
            ),
            (
                "walking backwards, footfalls of 1.5 degrees",
                2.6,
                walk_away(seed, 1.5, 16.0),
            ),
            (
                "walking backwards, footfalls of 3 degrees",
                2.6,
                walk_away(seed, 3.0, 33.0),
            ),
            (
                "away and back, a smooth walk",
                8.6,
                look_away(seed, 0.0, 0.0),
            ),
            (
                "away and back, footfalls of 1.5 degrees",
                8.6,
                look_away(seed, 1.5, 16.0),
            ),
            (
                "away and back, a shutter of 16 ms",
                8.6,
                look_away(seed, 0.0, 16.0),
            ),
        ];
        for (name, from, take) in sessions {
            let session = run(&take);
            let (worst, last) = session.off_from(from);
            let astray = session.shots.last().map_or(f64::NAN, |shot| shot.astray);
            eprintln!(
                "room {seed}, {name}: on {}; from {from} s on, off by at most {worst:.1} px, {last:.1} px at the end; the camera {:.1}% of the wall's distance astray at the end",
                session.landed_on,
                100.0 * astray
            );
            if std::env::var("QUAR_FRAMES").is_ok() {
                for shot in session.shots.iter().step_by(every) {
                    eprintln!(
                        "  {:4.1} s  {:9} map {:3} found again {:2} tracked {:3}  off {}  astray {:5.1}%",
                        shot.seconds,
                        shot.mode,
                        shot.map_points,
                        shot.refound,
                        shot.tracked,
                        shot.off
                            .map_or("   out of view".to_string(), |off| format!("{off:5.1} px")),
                        100.0 * shot.astray
                    );
                }
            }
        }
    }
}
