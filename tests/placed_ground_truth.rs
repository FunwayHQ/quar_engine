//! Ground-truth tests for what is placed on a surface: it has to stay where
//! it was put while the camera moves about, also when it has been out of
//! view for a while.
//!
//! A room with things on its walls is drawn along a known camera path, as a
//! phone held upright sees it: a step to the side, which maps the wall
//! ahead; a pause, in which something is hung on that wall where the middle
//! of the picture lands; and then what a person does next. They walk
//! backwards, away from the wall; or they turn away to another wall, walk
//! on, and turn back; or they look down at a floor, stand something on it,
//! and swing the phone to a wall and back fast enough to smear the picture;
//! or a hand covers the lens while they walk a metre back and most of one
//! aside, and the picture comes back in the same room or in another one.
//! In some sessions a second thing is hung on the way, on one of the
//! tracker's anchors, and looked at again later. The things in the room
//! have sizes of their own, so the picture's detail shrinks as the camera
//! backs away, as it does in a room; the holder's hand is never still, and
//! in some sessions each footfall jolts the phone. What is measured is what
//! a person sees: how far the thing that was hung ends up, in the picture,
//! from the place on the wall it was hung on.
//!
//! `cargo test --release --test placed_ground_truth -- --ignored --nocapture report`
//! prints a line per session (`QUAR_FRAMES=1`: every fifth frame as well;
//! `QUAR_DETAIL=1`: every frame with the tracker's own account of it;
//! `QUAR_SEEDS=11,12,13`: in other rooms; `QUAR_ONLY="two swings"`: only the
//! sessions whose names hold that).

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
/// The wall behind, in the room all round (`room_all_round`).
const BACK_WALL: f64 = 4.2;

/// Seconds: the step to the side ends, the thing is hung.
const STEPPED: f64 = 1.6;
const HUNG: f64 = 2.2;

/// What the tests below hold the tracker to (pixels of a 360x640 picture).
const ROUGH_WALK_WORST: f64 = 6.0;
const ROUGH_WALK_LAST: f64 = 4.0;
const TWO_WALLS_ROOM: u64 = 16;
const TWO_WALLS_ANCHORED: f64 = 2.5;
const TWO_WALLS_LEFT: f64 = 3.0;
const ROUND_ROOM: u64 = 13;
const ROUND_FIRST: f64 = 3.0;
const ROUND_SECOND: f64 = 3.0;
/// At the end of a walk round the room, the camera within this share of the
/// distance to the wall ahead of where it truly is.
const ROUND_ASTRAY: f64 = 0.04;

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

/// As `away_and_back`, and then round to the wall on the right once more:
/// a second thing is hung there the first time, and looked at again the
/// second time.
fn away_back_and_away(t: f64, jolt: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let arm = 0.35;
    let quarter = 85f64.to_radians();
    let turned = smooth((t - 2.6) / 1.8) - smooth((t - 6.6) / 1.8) + smooth((t - 9.4) / 1.8);
    let (from, to, far) = (4.4, 6.6, 1.2);
    let walking = (t > from && t < to).then_some(t - from);
    let (yaw, pitch, roll) = hand(t, walking, jolt);
    let facing = quarter * turned;
    let orientation = rot_y(facing + yaw).mul(&rot_x(pitch)).mul(&rot_z(roll));
    let pace = if walking.is_some() { 1.0 } else { 0.0 };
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

/// A thing is stood on the floor; then a swing to the wall on the left,
/// fast enough to smear the picture, a few steps along that wall (which is
/// how the tracker comes to map it, and where a second thing is hung), a
/// swing back to the floor, and a swing to the wall once more.
fn two_swings(t: f64, jolt: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let arm = 0.35;
    let down = 40f64.to_radians();
    let aside = 80f64.to_radians();
    let turned = smooth((t - 3.0) / 0.45) - smooth((t - 5.6) / 0.45) + smooth((t - 7.2) / 0.45);
    let (yaw, pitch, roll) = hand(t, None, jolt);
    let facing = -aside * turned;
    let orientation = rot_y(facing + yaw)
        .mul(&rot_x(-down * (1.0 - 0.6 * turned) + pitch))
        .mul(&rot_z(roll));
    let holder = Vec3::new(
        0.35 * smooth(t / STEPPED) + 0.04 * (turn * 0.21 * t).sin(),
        0.01 * (turn * 0.5 * t).sin(),
        -arm + 0.3 * smooth((t - 3.6) / 1.2),
    );
    let centre = holder.add(&rot_y(facing).mul_vec(&Vec3::new(0.0, 0.0, arm)));
    (orientation, centre)
}

/// A step to the side, a pause; then the lens is covered (a hand over it,
/// the phone in a pocket) while the holder walks a metre back and most of a
/// metre to the left, turning to the right and back on the way, and it is
/// uncovered facing the wall ahead from there, a little turned towards the
/// place where the thing was hung. Nothing in the picture says where the
/// camera went.
fn covered_walk(t: f64, jolt: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let (from, to) = (COVERED.0 + 0.1, COVERED.1 - 0.2);
    let walking = (t > from && t < to).then_some(t - from);
    let (yaw, pitch, roll) = hand(t, walking, jolt);
    let along = smooth((t - from) / (to - from));
    // Turned away by up to 40 degrees on the way, and 15 degrees towards
    // the wall's middle at the end.
    let facing = (40f64.to_radians() * (std::f64::consts::PI * along).sin()
        + 15f64.to_radians() * along)
        * if t > from { 1.0 } else { 0.0 };
    let orientation = rot_y(facing + yaw).mul(&rot_x(pitch)).mul(&rot_z(roll));
    let pace = if walking.is_some() { 1.0 } else { 0.0 };
    let centre = Vec3::new(
        0.35 * smooth(t / STEPPED) - 0.8 * along + pace * 0.02 * (turn * 0.9 * t).sin(),
        0.01 * (turn * 0.5 * t).sin() + pace * 0.015 * (turn * 1.8 * t).sin(),
        -along,
    );
    (orientation, centre)
}

/// As `covered_walk`, but the lens is uncovered before the wall on the right,
/// of which nothing was seen before: the holder looks about there, for longer
/// than the tracker goes on looking for its place, and only then turns and
/// walks back to where the thing was hung.
fn covered_and_elsewhere(t: f64, jolt: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let (from, to) = (COVERED.0 + 0.1, COVERED.1 - 0.2);
    let back = smooth((t - TURNS_BACK) / 3.0);
    let away = smooth((t - from) / (to - from)) - back;
    let walking = (t > from && t < to || t > TURNS_BACK && back < 1.0).then_some(t - from);
    let (yaw, pitch, roll) = hand(t, walking, jolt);
    let orientation = rot_y(90f64.to_radians() * away + yaw)
        .mul(&rot_x(pitch))
        .mul(&rot_z(roll));
    let looking_about = away * 0.25 * (turn * 0.17 * (t - to)).sin();
    let centre = Vec3::new(
        0.35 * smooth(t / STEPPED) + 0.4 * away,
        0.01 * (turn * 0.5 * t).sin(),
        -0.9 * away + looking_about,
    );
    (orientation, centre)
}

/// Round the room (`room_all_round`, which has a wall behind as well): a
/// step to the side, a pause; then four times a quarter turn to the right,
/// each followed by a walk of a metre or so sideways along the wall then
/// ahead. The holder comes back to where the thing was hung, facing it, having
/// seen every wall of the room on the way.
fn round_the_room(t: f64, jolt: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let arm = 0.35;
    let quarter = 90f64.to_radians();
    let turns = ROUND_TURNS.map(|at| smooth((t - at) / 1.8));
    // And on round once more to the wall on the right, without walking.
    let facing = quarter * (turns.iter().sum::<f64>() + smooth((t - ROUND_ONCE_MORE) / 1.8));
    // A walk in the 2.2 seconds after each turn.
    let walking = ROUND_TURNS
        .iter()
        .map(|at| at + 1.8)
        .find(|from| t > *from && t < from + 2.2)
        .map(|from| t - from);
    let (yaw, pitch, roll) = hand(t, walking, jolt);
    let orientation = rot_y(facing + yaw).mul(&rot_x(pitch)).mul(&rot_z(roll));
    let pace = if walking.is_some() { 1.0 } else { 0.0 };
    // Each walk goes to the holder's right: along the right wall towards
    // the back, along the back wall to the left, along the left wall to the
    // front, and along the wall ahead to where it began.
    let legs = [
        Vec3::new(0.0, 0.0, -1.5),
        Vec3::new(-0.9, 0.0, 0.0),
        Vec3::new(0.0, 0.0, 1.5),
        Vec3::new(0.9, 0.0, 0.0),
    ];
    let mut holder = Vec3::new(
        0.35 * smooth(t / STEPPED),
        0.01 * (turn * 0.5 * t).sin() + pace * 0.015 * (turn * 1.8 * t).sin(),
        -arm,
    );
    for (at, leg) in ROUND_TURNS.iter().zip(&legs) {
        holder = holder.add(&leg.scale(smooth((t - at - 1.8) / 2.2)));
    }
    let centre = holder.add(&rot_y(facing).mul_vec(&Vec3::new(0.0, 0.0, arm)));
    (orientation, centre)
}

/// When the quarter turns of `round_the_room` begin, in seconds. The wall
/// ahead is back in view during the last. A fifth turn to the wall on the
/// right, standing where the walk began, begins at `ROUND_ONCE_MORE`.
const ROUND_TURNS: [f64; 4] = [2.6, 6.6, 10.6, 14.6];
const ROUND_ONCE_MORE: f64 = 20.6;

/// When the lens of `covered_walk` is covered, in seconds.
const COVERED: (f64, f64) = (2.8, 5.8);
/// When the holder of `covered_and_elsewhere` turns back.
const TURNS_BACK: f64 = 20.0;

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

/// The room of `room` with a wall behind as well, 300 things on it.
fn room_all_round(seed: u64) -> Vec<(Vec3, f64)> {
    let mut things = room(seed);
    let mut rng = Rng::new(seed.wrapping_mul(31).wrapping_add(7));
    for i in 0..300 {
        let wide = match i % 10 {
            0 => 0.25 + 0.2 * rng.uniform(),
            1..=3 => 0.1 + 0.1 * rng.uniform(),
            _ => 0.04 + 0.04 * rng.uniform(),
        };
        things.push((
            Vec3::new(
                -LEFT_WALL + (LEFT_WALL + RIGHT_WALL) * rng.uniform(),
                -1.7 + 3.0 * rng.uniform(),
                -BACK_WALL,
            ),
            wide,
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
    /// When a second thing is hung, if one is: on an anchor this time,
    /// where the middle of the picture lands then.
    second_at: Option<f64>,
    /// While the lens is covered, if it is (seconds from, to): the picture
    /// is dark and shows nothing.
    covered: Option<(f64, f64)>,
    /// Another room, if the camera is in one when the lens is uncovered: a
    /// room made the same way (the same kinds of things, as many, as large,
    /// on walls as far off), with the things in other places.
    room_after: Option<u64>,
    /// Whether the tracker is given the gyroscope's and the orientation
    /// sensor's readings (a page refused the motion sensors gets neither).
    sensors: bool,
    /// The room has a wall behind as well (`room_all_round`).
    all_round: bool,
}

/// What a frame of a session showed.
struct Shot {
    seconds: f64,
    /// How far, in pixels, the thing that was hung is from the place on the
    /// wall it was hung on; `None` before it is hung, and while that place
    /// is out of the picture.
    off: Option<f64>,
    mode: &'static str,
    /// The tracker found its place in the map again from the picture alone.
    relocalized: bool,
    /// The tracker took out drift by meeting an older part of its map, and
    /// spread the correction over this many keyframes of the walk since it
    /// was left (0 in other frames, and where it moved it all in one piece).
    spread_over: u32,
    /// Mapped points the pose rests on, and lost ones found again.
    map_points: u32,
    refound: u32,
    tracked: usize,
    /// How far the tracker has the camera from where it truly is, as a share
    /// of the distance to the wall ahead at the start (the tracker's units
    /// are put into the room's by the travel up to the hanging).
    astray: f64,
    /// How far (across and down, in pixels) from that place an anchor put
    /// down with the thing is, where it belongs and as it is shown
    /// (`Tracker6DoF::anchor`, `anchor_shown`).
    belongs: Option<[f64; 2]>,
    shown: Option<[f64; 2]>,
}

struct Session {
    shots: Vec<Shot>,
    /// What the middle of the picture landed on when the thing was hung.
    landed_on: &'static str,
    /// The second thing, frame by frame while its place is in the picture:
    /// the time, how far its anchor is from that place in the picture, and
    /// how far it would be had it been left where it was first put.
    second: Vec<(f64, f64, f64)>,
    /// Frame by frame from when the second thing was hung: the time, and
    /// whether the tracker says it knows where the anchor is against what
    /// it sees (it stands on the part of its map that the anchor lies on).
    located: Vec<(f64, bool)>,
}

impl Session {
    /// The largest step from one frame to the next that what is anchored
    /// makes against the picture from `from` seconds on, where it belongs
    /// and as it is shown.
    fn steps_from(&self, from: f64) -> (f64, f64) {
        let mut largest = (0.0_f64, 0.0_f64);
        for pair in self.shots.windows(2).filter(|pair| pair[0].seconds >= from) {
            let step = |a: Option<[f64; 2]>, b: Option<[f64; 2]>| match (a, b) {
                (Some(a), Some(b)) => (b[0] - a[0]).hypot(b[1] - a[1]),
                _ => 0.0,
            };
            largest.0 = largest.0.max(step(pair[0].belongs, pair[1].belongs));
            largest.1 = largest.1.max(step(pair[0].shown, pair[1].shown));
        }
        largest
    }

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
    let room_of = if take.all_round { room_all_round } else { room };
    let things: Vec<(Vec3, f64)> = room_of(take.seed)
        .iter()
        .map(|(place, width)| (to_world(place), *width))
        .collect();
    let scene = Scene::of_things(take.seed, &things);
    let scene_after = take.room_after.map(|seed| {
        let things: Vec<(Vec3, f64)> = room(seed)
            .iter()
            .map(|(place, width)| (to_world(place), *width))
            .collect();
        Scene::of_things(seed, &things)
    });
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
    if take.sensors {
        assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));
    }

    let orientation = |t_ms: f64| pose(t_ms / 1000.0).0;
    let mut next_rate_ms = -200.0;
    let mut next_tilt_ms = -50.0;
    let frames = (take.seconds * 1000.0 / FRAME_MS) as usize;
    let hang_at = (HUNG * 1000.0 / FRAME_MS) as usize;
    let draw = |at_ms: f64, noise: &mut Rng| {
        let (r, c) = pose(at_ms / 1000.0);
        let uncovered = take.covered.is_some_and(|(_, to)| at_ms / 1000.0 >= to);
        render(
            match (&scene_after, uncovered) {
                (Some(after), true) => after,
                _ => &scene,
            },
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
    let mut hung_on = None;
    // The tracker's units per unit of the room, by the travel up to there.
    let mut units = 1.0;
    let mut landed_on = "nothing";
    let mut shots = Vec::new();
    // The second thing: its anchor, where it was first put, and its place
    // in the room.
    let mut second_thing: Option<(u32, Vec3, Vec3)> = None;
    let mut second = Vec::new();
    let mut located = Vec::new();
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
        let covered = take
            .covered
            .is_some_and(|(from, to)| shown_ms / 1000.0 >= from && shown_ms / 1000.0 < to);
        let frame = if covered {
            // A hand over the lens: a dark picture with the sensor's noise.
            let mut dark = vec![255u8; (WIDTH * HEIGHT * 4) as usize];
            for pixel in dark.chunks_mut(4) {
                let value = (14.0 + noise.symmetric(1.5)).round() as u8;
                pixel[..3].fill(value);
            }
            dark
        } else if take.shutter_ms > 0.0 && turns > 0.15 {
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
        while take.sensors && next_rate_ms <= stamped_ms {
            let (alpha, beta, gamma) =
                gyro_reading(&orientation, next_rate_ms, &gyro, &mut sensor_noise);
            tracker.push_rotation_rate(next_rate_ms, alpha, beta, gamma, 0.0);
            next_rate_ms += 10.0;
        }
        while take.sensors && next_tilt_ms <= stamped_ms {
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

        // The place of the room that the middle of the picture truly shows:
        // on whichever of the walls and the floor the line meets first.
        let truly_ahead = || {
            let ahead = r_wc.mul_vec(&Vec3::new(0.0, 0.0, 1.0));
            let faces = [
                (Vec3::new(0.0, 0.0, WALL), Vec3::new(0.0, 0.0, 1.0)),
                (Vec3::new(RIGHT_WALL, 0.0, 0.0), Vec3::new(1.0, 0.0, 0.0)),
                (Vec3::new(-LEFT_WALL, 0.0, 0.0), Vec3::new(1.0, 0.0, 0.0)),
                (Vec3::new(0.0, FLOOR, 0.0), Vec3::new(0.0, 1.0, 0.0)),
                (Vec3::new(0.0, 0.0, -BACK_WALL), Vec3::new(0.0, 0.0, 1.0)),
            ];
            let along = faces
                .iter()
                .map(|(on, normal)| {
                    let normal = r0.transpose().mul_vec(normal);
                    to_world(on).sub(&centre).dot(&normal) / ahead.dot(&normal)
                })
                .filter(|along| *along > 0.0)
                .fold(f64::MAX, f64::min);
            centre.add(&ahead.scale(along))
        };
        // How far in the picture a place the tracker has (its own world)
        // is from a place of the room, while that is in the picture.
        let off_across_and_down = |by_tracker: &Vec3, truly: &Vec3| {
            let there = r_wc.transpose().mul_vec(&truly.sub(&centre));
            let (tu, tv) = project(&intrinsics, &r_wc, &centre, truly);
            let in_view =
                there.z > 0.1 && tu >= 0.0 && tv >= 0.0 && tu < WIDTH as f64 && tv < HEIGHT as f64;
            let seen = said_r.transpose().mul_vec(&by_tracker.sub(&said));
            let (u, v) = (
                intrinsics.fx * seen.x / seen.z + intrinsics.cx,
                intrinsics.fy * seen.y / seen.z + intrinsics.cy,
            );
            (in_view && seen.z > 0.0).then_some([u - tu, v - tv])
        };
        let off_by = |by_tracker: &Vec3, truly: &Vec3| {
            off_across_and_down(by_tracker, truly).map(|[x, y]| x.hypot(y))
        };
        if take
            .second_at
            .is_some_and(|at| i == (at * 1000.0 / FRAME_MS) as usize)
        {
            if let Some(landing) = tracker.landing_at(WIDTH as f64 / 2.0, HEIGHT as f64 / 2.0) {
                let anchor = tracker
                    .place_anchor(landing.position)
                    .expect("a landing is a place");
                second_thing = Some((anchor, landing.position, truly_ahead()));
            }
        }
        if let Some((anchor, first_put, truly)) = &second_thing {
            located.push((shown_ms / 1000.0, tracker.anchor_is_located(*anchor)));
            let (now, _, _) = tracker.anchor(*anchor).expect("the anchor is kept");
            if let (Some(anchored), Some(left)) = (off_by(&now, truly), off_by(first_put, truly)) {
                second.push((shown_ms / 1000.0, anchored, left));
            }
        }
        if i == hang_at {
            // Where the middle of the picture lands, by the tracker.
            let truly = truly_ahead();
            if let Some(landing) = tracker.landing_at(WIDTH as f64 / 2.0, HEIGHT as f64 / 2.0) {
                landed_on = match (landing.upright, landing.kind) {
                    (true, kind) => kind,
                    (false, "surface") => "a level surface",
                    (false, "points") => "level points",
                    (false, _) => "level ground continued",
                };
                hung = Some((landing.position, truly));
                hung_on = tracker.place_anchor(landing.position);
            }
            units = said.norm() / centre.norm();
        }
        let off = hung.and_then(|(by_tracker, truly)| off_by(&by_tracker, &truly));
        let anchored = |shown: bool| {
            let ((_, truly), id) = (hung?, hung_on?);
            let (place, ..) = if shown {
                tracker.anchor_shown(id)?
            } else {
                tracker.anchor(id)?
            };
            off_across_and_down(&place, &truly)
        };
        let (belongs, shown) = (anchored(false), anchored(true));
        let astray = if i >= hang_at {
            said.scale(1.0 / units).sub(&centre).norm() / WALL
        } else {
            f64::NAN
        };
        let report = tracker.frame_report();
        if std::env::var("QUAR_DETAIL").is_ok() {
            eprintln!(
                "    frame {i:3} {:5.2} s {:9} matches {:3} turn {:3} travel {:3} parallax {:5.2} share {:.2} gap {:6.2} gyro {} {:?} keyframe {} map {:3} refound {:2} size {:4}{}{}{}{}",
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
                if report.relocalized { " relocalized" } else { "" },
                if report.spread_over > 0 {
                    format!(" drift spread over {} keyframes", report.spread_over)
                } else {
                    String::new()
                },
                match (&second_thing, second.last()) {
                    (Some((anchor, ..)), Some((at, anchored, _))) if *at == shown_ms / 1000.0 => format!(
                        "; the second thing {anchored:.1} px off{}",
                        if tracker.anchor_is_located(*anchor) { "" } else { " (not located)" }
                    ),
                    _ => String::new(),
                },
                if i >= hang_at {
                    format!(
                        "; the thing hung {} px off, the camera {:.1}% astray",
                        off.map_or("-".to_string(), |off| format!("{off:.1}")),
                        100.0 * astray
                    )
                } else {
                    String::new()
                },
            );
        }
        shots.push(Shot {
            seconds: shown_ms / 1000.0,
            off,
            mode: report.mode,
            relocalized: report.relocalized,
            spread_over: report.spread_over,
            map_points: report.map_points,
            refound: report.map_refound,
            tracked: tracker.tracked_point_count(),
            astray,
            belongs,
            shown,
        });
    }
    Session {
        shots,
        landed_on,
        second,
        located,
    }
}

fn walk_away(seed: u64, jolt: f64, shutter_ms: f64) -> Take {
    Take {
        path: walking_away,
        seconds: 8.0,
        jolt,
        shutter_ms,
        seed,
        second_at: None,
        covered: None,
        room_after: None,
        sensors: true,
        all_round: false,
    }
}

fn glance(seed: u64, shutter_ms: f64) -> Take {
    Take {
        path: glance_aside,
        seconds: 7.0,
        jolt: 0.0,
        shutter_ms,
        seed,
        second_at: None,
        covered: None,
        room_after: None,
        sensors: true,
        all_round: false,
    }
}

fn swing_twice(seed: u64) -> Take {
    Take {
        path: two_swings,
        seconds: 9.5,
        jolt: 0.0,
        shutter_ms: 16.0,
        seed,
        second_at: Some(5.2),
        covered: None,
        room_after: None,
        sensors: true,
        all_round: false,
    }
}

fn two_walls(seed: u64) -> Take {
    Take {
        path: away_back_and_away,
        seconds: 12.6,
        jolt: 0.0,
        shutter_ms: 0.0,
        seed,
        second_at: Some(6.0),
        covered: None,
        room_after: None,
        sensors: true,
        all_round: false,
    }
}

/// As `two_walls`, with footfalls that jolt the phone while its holder walks
/// along the second wall, which is when the second thing is hung.
fn two_walls_roughly(seed: u64) -> Take {
    Take {
        path: away_back_and_away,
        seconds: 12.6,
        jolt: 1.5,
        shutter_ms: 16.0,
        seed,
        second_at: Some(6.0),
        covered: None,
        room_after: None,
        sensors: true,
        all_round: false,
    }
}

/// The lens covered on a walk to another spot, with a second thing hung on
/// an anchor just before.
fn walk_covered(seed: u64) -> Take {
    Take {
        path: covered_walk,
        seconds: 9.0,
        jolt: 0.0,
        shutter_ms: 0.0,
        seed,
        second_at: Some(2.5),
        covered: Some(COVERED),
        room_after: None,
        sensors: true,
        all_round: false,
    }
}

/// The lens covered on the way to another wall, and back a good while later.
fn walk_covered_and_back(seed: u64) -> Take {
    Take {
        path: covered_and_elsewhere,
        seconds: 26.0,
        ..walk_covered(seed)
    }
}

/// As `walk_covered`, but the lens is uncovered in another room.
fn walk_covered_into(seed: u64, other: u64) -> Take {
    Take {
        room_after: Some(other),
        ..walk_covered(seed)
    }
}

/// As `walk_covered`, for a page that was refused the motion sensors.
fn walk_covered_camera_only(seed: u64) -> Take {
    Take {
        sensors: false,
        ..walk_covered(seed)
    }
}

/// Round the room and back to the thing hung at the start.
fn walk_round(seed: u64, jolt: f64, shutter_ms: f64) -> Take {
    Take {
        path: round_the_room,
        seconds: ROUND_ONCE_MORE,
        jolt,
        shutter_ms,
        seed,
        second_at: None,
        covered: None,
        room_after: None,
        sensors: true,
        all_round: true,
    }
}

fn look_away(seed: u64, jolt: f64, shutter_ms: f64) -> Take {
    Take {
        path: away_and_back,
        seconds: 10.0,
        jolt,
        shutter_ms,
        seed,
        second_at: None,
        covered: None,
        room_after: None,
        sensors: true,
        all_round: false,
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

#[test]
fn a_rough_walk_backwards_leaves_the_thing_within_a_few_pixels() {
    // Each footfall jolts the phone by a degree and a half, with the
    // shutter open 16 ms: the picture is smeared for a frame or two, and
    // the followed points slip along the smear. Each that then looks
    // unlike its map point is put back on it or let go.
    let session = run(&walk_away(12, 1.5, 16.0));
    assert_eq!(session.landed_on, "surface");
    let (worst, last) = session.off_from(2.6);
    assert!(
        worst < ROUGH_WALK_WORST && last < ROUGH_WALK_LAST,
        "on a rough walk it is up to {worst:.2} px from its place, {last:.2} at the end"
    );
}

#[test]
fn drift_gathered_on_a_rough_walk_elsewhere_is_taken_out_when_the_wall_is_back() {
    // The holder turns to another wall and walks along it, each footfall a
    // jolt. The tracker is on its map all the while, and what the jolts
    // cost is built into everything it maps on the way. Back at the first
    // wall, the points it left there say where the camera is; they are
    // fewer than the points mapped on the way, and used to be outvoted:
    // the thing stayed five pixels beside its place for good.
    let session = run(&look_away(16, 1.5, 16.0));
    assert_eq!(session.landed_on, "surface");
    let (worst, last) = session.off_from(8.6);
    assert!(
        worst < 2.5 && last < 1.5,
        "back in view it is up to {worst:.2} px from its place, {last:.2} at the end"
    );
}

#[test]
fn after_two_smeared_swings_both_things_are_where_they_were_put() {
    // A thing is stood on a floor. A swing of the arm to a wall, which
    // smears the picture: nothing says how far the phone travelled in it,
    // so the wall is mapped as a part of its own, and a second thing is
    // hung there on an anchor. A swing back to the floor: the floor's
    // points are a third of the picture from where the pose expects them,
    // and no followed point sits on them; they are found among the corners
    // of the picture. A swing to the wall again, and its part likewise.
    let session = run(&swing_twice(14));
    assert_eq!(session.landed_on, "a level surface");
    let first = session
        .shots
        .iter()
        .filter(|shot| shot.seconds > 6.6 && shot.seconds < 7.2)
        .filter_map(|shot| shot.off)
        .fold(f64::NAN, f64::max);
    assert!(
        first < 2.0,
        "back at the floor the first thing is up to {first:.2} px from its place"
    );
    let second = |from: f64, to: f64| {
        session
            .second
            .iter()
            .filter(|(at, ..)| *at >= from && *at < to)
            .map(|(_, anchored, _)| *anchored)
            .fold(f64::NAN, f64::max)
    };
    assert!(
        second(5.2, 5.6) < 1.0,
        "the second thing is {:.2} px from its place while it is being hung",
        second(5.2, 5.6)
    );
    assert!(
        second(8.6, 10.0) < 3.0,
        "back at the wall the second thing is up to {:.2} px from its place",
        second(8.6, 10.0)
    );
    // While the tracker stands on the floor's part of the map it does not
    // claim to know where the wall's anchor is; back at the wall it does.
    let located = |at: f64| {
        session
            .located
            .iter()
            .find(|(time, _)| *time >= at)
            .map(|(_, located)| *located)
    };
    assert_eq!(located(5.3), Some(true));
    assert_eq!(located(6.9), Some(false));
    assert_eq!(located(9.0), Some(true));
}

#[test]
fn what_is_hung_on_the_way_moves_with_the_wall_it_hangs_on() {
    // As the rough walk along another wall, with a second thing hung on
    // that wall on the way, on one of the tracker's anchors. When the first
    // wall comes back and the drift is taken out, what was mapped on the
    // way is moved, and the anchor with it: looked at again, the second
    // thing is on its place. Left where it was first put, it would be
    // beside it by the drift.
    let session = run(&two_walls_roughly(TWO_WALLS_ROOM));
    let (first, _) = session.off_from(8.6);
    assert!(first < 2.5, "the first thing is up to {first:.2} px off");
    let seen_again: Vec<&(f64, f64, f64)> = session
        .second
        .iter()
        .filter(|(at, ..)| *at >= 11.4)
        .collect();
    assert!(
        seen_again.len() >= 10,
        "the second thing is hardly seen again"
    );
    let anchored = seen_again.iter().map(|shot| shot.1).fold(0.0, f64::max);
    let left = seen_again.iter().map(|shot| shot.2).fold(0.0, f64::max);
    assert!(
        anchored < TWO_WALLS_ANCHORED,
        "on its anchor the second thing is up to {anchored:.2} px off"
    );
    assert!(
        left > TWO_WALLS_LEFT,
        "left where it was put it would be only {left:.2} px off: nothing was moved"
    );
}

#[test]
fn after_a_walk_round_the_room_what_was_hung_is_in_its_place() {
    // A thing is hung on the wall ahead; the holder turns to the wall on
    // the right and hangs a second thing there on an anchor, then walks
    // round the room along every wall, each footfall a jolt, back to where
    // the walk began, facing the first wall; then turns to the right wall
    // again. What the footfalls cost is built into everything mapped on the
    // way, and the tracker looked for what it had mapped at the start only
    // about where the drifted pose expected it: both things stayed beside
    // their places for good (in this room 29 px and 66 px). The first wall's
    // points are now looked for anywhere in the picture once they have
    // been out of view a while, and what was mapped on the way is moved
    // onto them, rescaled where its scale has drifted, each part of it by
    // its share of the correction (moved in one piece, the camera ended
    // 17.5% of the wall's distance astray here).
    let session = run(&Take {
        seconds: ROUND_ONCE_MORE + 3.0,
        second_at: Some(5.0),
        ..walk_round(ROUND_ROOM, 1.5, 16.0)
    });
    assert_eq!(session.landed_on, "surface");
    let first = session
        .shots
        .iter()
        .filter(|shot| shot.seconds >= ROUND_ONCE_MORE - 1.6 && shot.seconds < ROUND_ONCE_MORE)
        .filter_map(|shot| shot.off)
        .fold(0.0, f64::max);
    assert!(
        first < ROUND_FIRST,
        "back where the walk began the first thing is up to {first:.2} px from its place"
    );
    second_thing_in_its_place(&session);
}

#[test]
fn what_was_hung_early_on_a_long_walk_stays_in_its_place() {
    // As the walk round the room, smoothly, in a room in which it drifts by
    // 14% of the wall's distance before the first wall comes back into
    // view. The second thing was hung early in the walk, when the camera
    // had drifted by little. Moved with everything mapped since by the
    // whole of the drift, it was 95 px from its place when it was looked at
    // again, and the camera 13% astray at the end. Each keyframe of the walk
    // now moves by its share of the correction, and what was placed from it
    // with it.
    let session = run(&Take {
        seconds: ROUND_ONCE_MORE + 3.0,
        second_at: Some(5.0),
        ..walk_round(14, 0.0, 0.0)
    });
    second_thing_in_its_place(&session);
}

#[test]
fn what_was_hung_early_on_a_rough_walk_stays_in_its_place() {
    // The same with footfalls, in another room: the second thing was 63 px
    // from its place when it was looked at again, and the camera 21% astray
    // at the end.
    let session = run(&Take {
        seconds: ROUND_ONCE_MORE + 3.0,
        second_at: Some(5.0),
        ..walk_round(16, 1.5, 16.0)
    });
    second_thing_in_its_place(&session);

    // The correction is made in one frame, while the first wall comes back
    // into view: what was hung there would step 10 px across the picture.
    // It glides there instead...
    let (at_once, shown) = session.steps_from(HUNG + 0.1);
    assert!(at_once > 6.0, "nothing to ease: {at_once:.1} px at most");
    assert!(
        shown < 4.0,
        "it steps {shown:.1} px in one frame as it is shown, {at_once:.1} px without the easing"
    );
    // ...and is shown where it belongs once that is over.
    let end = session.shots.last().expect("a session");
    if let (Some(shown), Some(belongs)) = (end.shown, end.belongs) {
        assert!((shown[0] - belongs[0]).hypot(shown[1] - belongs[1]) < 0.1);
    }
}

/// After a walk round the room: the drift was taken out and spread along
/// the walk; the second thing, looked at again once the walk is over, is
/// on its place; the camera ends where it truly is.
fn second_thing_in_its_place(session: &Session) {
    assert!(
        session.shots.iter().any(|shot| shot.spread_over > 0),
        "no correction was spread along the walk"
    );
    let seen_again: Vec<&(f64, f64, f64)> = session
        .second
        .iter()
        .filter(|(at, ..)| *at >= ROUND_ONCE_MORE + 1.8)
        .collect();
    assert!(
        seen_again.len() >= 10,
        "the second thing is hardly seen again"
    );
    let anchored = seen_again.iter().map(|shot| shot.1).fold(0.0, f64::max);
    assert!(
        anchored < ROUND_SECOND,
        "on its anchor the second thing is up to {anchored:.2} px off"
    );
    let astray = session.shots.last().map_or(f64::NAN, |shot| shot.astray);
    assert!(
        astray < ROUND_ASTRAY,
        "the camera ends {:.1}% of the wall's distance astray",
        100.0 * astray
    );
}

/// When the session's tracker found its place in its map again from the
/// picture alone, in seconds.
fn found_again(session: &Session) -> Vec<f64> {
    session
        .shots
        .iter()
        .filter(|shot| shot.relocalized)
        .map(|shot| shot.seconds)
        .collect()
}

#[test]
fn after_the_lens_is_covered_on_a_walk_the_tracker_finds_its_place_again() {
    // A thing is hung on the wall, and a second one beside it on an anchor.
    // Then a hand covers the lens for three seconds while its holder walks
    // a metre back and most of one to the side, turning away and back:
    // nothing in the picture says where the camera went, and when the hand
    // comes away the tracker begins again from where it lost the picture.
    // The map is recognised in the first picture there is, and the pose put
    // where the map says.
    let session = run(&walk_covered(12));
    assert_eq!(session.landed_on, "surface");
    let found = found_again(&session);
    assert!(
        found.first().is_some_and(|at| *at < COVERED.1 + 0.3),
        "found its place again at {found:?} s (the lens was uncovered at {} s)",
        COVERED.1
    );
    let (worst, last) = session.off_from(COVERED.1 + 0.5);
    assert!(
        worst < 1.0 && last < 0.5,
        "after the walk the thing is up to {worst:.2} px from its place, {last:.2} at the end"
    );
    let astray = session.shots.last().expect("frames").astray;
    assert!(
        astray < 0.02,
        "the camera ends {:.1}% of the wall's distance from where it is",
        100.0 * astray
    );
    // The thing on the anchor: not located while the tracker stood on what
    // it mapped after the loss, located again once it was back on its map,
    // and in its place.
    let while_covered = |at: f64| at > COVERED.0 + 0.5 && at < COVERED.1;
    assert!(session
        .located
        .iter()
        .filter(|(at, _)| while_covered(*at))
        .all(|(_, located)| !located));
    assert!(session.located.last().is_some_and(|(_, located)| *located));
    let anchored = session
        .second
        .iter()
        .filter(|(at, ..)| *at >= COVERED.1 + 0.5)
        .map(|(_, anchored, _)| *anchored)
        .fold(0.0, f64::max);
    assert!(
        anchored < 1.0,
        "the anchored thing is up to {anchored:.2} px from its place"
    );
    // It is there, and shown there, in the very first picture. (Looked for
    // only in the second, it came in 128 px away, and glided home over half
    // a second.)
    let away = |place: Option<[f64; 2]>| place.map_or(0.0, |at| at[0].hypot(at[1]));
    let (mut belongs, mut shown) = (0.0_f64, 0.0_f64);
    for shot in session.shots.iter().filter(|s| s.seconds >= COVERED.1) {
        belongs = belongs.max(away(shot.belongs));
        shown = shown.max(away(shot.shown));
    }
    assert!(
        belongs < 1.0 && shown < 1.0,
        "from the first picture on it is up to {belongs:.1} px from its place, and shown {shown:.1} px from it"
    );
}

#[test]
fn what_was_hung_is_known_again_a_good_while_after_the_way_was_lost() {
    let session = run(&walk_covered_and_back(12));
    let (worst, last) = session.off_from(TURNS_BACK + 4.5);
    let astray = session.shots.last().expect("frames").astray;
    assert!(
        worst < 2.0 && last < 2.0 && astray < 0.03,
        "back at the wall the thing is up to {worst:.2} px from its place, {last:.2} at the end, and the camera {:.1}% of the wall's distance astray",
        100.0 * astray
    );
}

#[test]
fn with_the_camera_alone_the_tracker_finds_its_place_again_too() {
    // The same walk under a covered lens, for a page that was refused the
    // motion sensors: the orientation is lost with the picture as well,
    // and which way is up is the top of the first picture. Three points
    // recognised say where the camera stands and which way it faces.
    let session = run(&walk_covered_camera_only(13));
    let found = found_again(&session);
    assert!(
        found.first().is_some_and(|at| *at < COVERED.1 + 0.3),
        "found its place again at {found:?} s"
    );
    let (worst, last) = session.off_from(COVERED.1 + 0.5);
    assert!(
        worst < 1.0 && last < 0.5,
        "after the walk the thing is up to {worst:.2} px from its place, {last:.2} at the end"
    );
}

#[test]
fn a_room_like_the_mapped_one_is_not_taken_for_it() {
    // The lens is uncovered in another room, made the same way: the same
    // kinds of things, as many and as large, on walls as far off, in other
    // places. Corners there look like corners of the map often enough; no
    // pose that they agree on stands up to the map's own points.
    let session = run(&walk_covered_into(12, 112));
    let found = found_again(&session);
    assert!(found.is_empty(), "taken for the mapped room at {found:?} s");
    assert!(session.located.last().is_some_and(|(_, located)| !located));
}

/// `cargo test --release --test placed_ground_truth -- --ignored --nocapture report`
/// (`QUAR_SEEDS=11,12,13` for other rooms; `QUAR_ONLY="footfalls of 3"` for
/// the sessions whose names hold that.)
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
    let only = std::env::var("QUAR_ONLY").ok();
    let wanted = |name: &str| {
        only.as_ref()
            .is_none_or(|only| name.contains(only.as_str()))
    };
    for seed in seeds {
        let sessions: [(&str, f64, Take); 13] = [
            (
                "round the room, a smooth walk",
                ROUND_TURNS[3],
                walk_round(seed, 0.0, 0.0),
            ),
            (
                "round the room, footfalls of 1.5 degrees",
                ROUND_TURNS[3],
                walk_round(seed, 1.5, 16.0),
            ),
            (
                "the lens covered on a walk to another spot",
                COVERED.1 + 1.0,
                walk_covered(seed),
            ),
            (
                "the lens covered on a walk to another spot, camera only",
                COVERED.1 + 1.0,
                walk_covered_camera_only(seed),
            ),
            (
                "the lens covered on a walk into another room",
                COVERED.1 + 1.0,
                walk_covered_into(seed, seed + 100),
            ),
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
        if wanted("a second thing on a second wall") {
            let again = run(&two_walls(seed));
            let from = |t: f64| again.second.iter().filter(move |(at, ..)| *at >= t);
            eprintln!(
                "room {seed}, a second thing hung on the second wall while adrift, seen again after the map was put together: on its anchor at most {:.1} px off, left where it was first put {:.1} px",
                from(11.4).map(|(_, anchored, _)| *anchored).fold(0.0, f64::max),
                from(11.4).map(|(_, _, left)| *left).fold(0.0, f64::max),
            );
        }
        if wanted("a second thing on a second wall, footfalls") {
            let again = run(&two_walls_roughly(seed));
            let from = |t: f64| again.second.iter().filter(move |(at, ..)| *at >= t);
            let (first, _) = again.off_from(8.6);
            eprintln!(
                "room {seed}, a second thing hung on the second wall on a walk with footfalls, seen again after the first wall was: on its anchor at most {:.1} px off, left where it was first put {:.1} px; the first thing back in view at most {first:.1} px off",
                from(11.4).map(|(_, anchored, _)| *anchored).fold(0.0, f64::max),
                from(11.4).map(|(_, _, left)| *left).fold(0.0, f64::max),
            );
        }
        if wanted("two swings") {
            two_swings_report(seed, every);
        }
        for (name, jolt, shutter_ms) in [
            (
                "round the room and on to the second wall, a smooth walk",
                0.0,
                0.0,
            ),
            (
                "round the room and on to the second wall, footfalls of 1.5 degrees",
                1.5,
                16.0,
            ),
        ] {
            if !wanted(name) {
                continue;
            }
            let round = run(&Take {
                seconds: ROUND_ONCE_MORE + 3.0,
                second_at: Some(5.0),
                ..walk_round(seed, jolt, shutter_ms)
            });
            let (first, first_last) = round.off_from(ROUND_TURNS[3]);
            let after = |t: f64| round.second.iter().filter(move |(at, ..)| *at >= t);
            let last = round.second.last();
            let astray = round.shots.last().map_or(f64::NAN, |shot| shot.astray);
            eprintln!(
                "room {seed}, {name}: the first thing at most {first:.1} px off once back, {first_last:.1} at the end; the second, hung at 5 s, seen again: on its anchor at most {:.1} px off, {:.1} at the end (left where it was first put {:.1}); located at the end: {}; the camera {:.1}% of the wall's distance astray at the end",
                after(ROUND_ONCE_MORE + 1.8).map(|(_, anchored, _)| *anchored).fold(0.0, f64::max),
                last.map_or(f64::NAN, |(_, anchored, _)| *anchored),
                last.map_or(f64::NAN, |(_, _, left)| *left),
                round.located.last().is_some_and(|(_, located)| *located),
                100.0 * astray
            );
        }
        for (name, from, take) in sessions {
            if !wanted(name) {
                continue;
            }
            let session = run(&take);
            let (worst, last) = session.off_from(from);
            let astray = session.shots.last().map_or(f64::NAN, |shot| shot.astray);
            let found: Vec<String> = session
                .shots
                .iter()
                .filter(|shot| shot.relocalized)
                .map(|shot| format!("{:.2} s", shot.seconds))
                .collect();
            eprintln!(
                "room {seed}, {name}: on {}; from {from} s on, off by at most {worst:.1} px, {last:.1} px at the end; the camera {:.1}% of the wall's distance astray at the end{}",
                session.landed_on,
                100.0 * astray,
                if found.is_empty() {
                    String::new()
                } else {
                    format!("; found its place again at {}", found.join(", "))
                }
            );
            let (at_once, eased) = session.steps_from(HUNG + 0.1);
            eprintln!(
                "    anchored with it: its largest step in one frame {eased:.1} px as shown, {at_once:.1} px without the easing"
            );
            if take.second_at.is_some() {
                let after = |t: f64| session.second.iter().filter(move |(at, ..)| *at >= t);
                eprintln!(
                    "    the thing on an anchor: from {from} s on at most {:.1} px off ({} frames in view), located at the end: {}",
                    after(from).map(|(_, anchored, _)| *anchored).fold(0.0, f64::max),
                    after(from).count(),
                    session.located.last().is_some_and(|(_, located)| *located)
                );
            }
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

/// The report's line for the two swings in one room.
fn two_swings_report(seed: u64, every: usize) {
    {
        let swung = run(&swing_twice(seed));
        let first: Vec<f64> = swung
            .shots
            .iter()
            .filter(|shot| shot.seconds > 6.6 && shot.seconds < 7.2)
            .filter_map(|shot| shot.off)
            .collect();
        let second = |from: f64, to: f64| {
            swung
                .second
                .iter()
                .filter(|(at, ..)| *at >= from && *at < to)
                .map(|(_, anchored, _)| *anchored)
                .fold(f64::NAN, f64::max)
        };
        eprintln!(
            "room {seed}, two swings: the first thing (on {}) back in view at most {:.1} px off; the second thing {:.1} px off while it was hung, {:.1} px from a second after the second swing ({} frames in view), back in place {}",
            swung.landed_on,
            first.iter().cloned().fold(f64::NAN, f64::max),
            second(5.2, 5.6),
            second(8.6, 10.0),
            swung.second.iter().filter(|(at, ..)| *at >= 8.6).count(),
            swung
                .second
                .iter()
                .filter(|(at, ..)| *at > 7.2)
                .find(|(_, anchored, _)| *anchored < 3.0)
                .map_or("never".to_string(), |(at, ..)| format!("at {at:.1} s"))
        );
        if std::env::var("QUAR_FRAMES").is_ok() {
            for shot in swung.shots.iter().step_by(every) {
                let second = swung
                    .second
                    .iter()
                    .find(|(at, ..)| (*at - shot.seconds).abs() < 1e-6)
                    .map_or("      ".to_string(), |(_, anchored, _)| {
                        format!("{anchored:5.1} px")
                    });
                eprintln!(
                    "  {:4.1} s  {:9} map {:3} found again {:2} tracked {:3}  first {}  second {second}",
                    shot.seconds,
                    shot.mode,
                    shot.map_points,
                    shot.refound,
                    shot.tracked,
                    shot.off
                        .map_or("   out of view".to_string(), |off| format!("{off:5.1} px")),
                );
            }
        }
    }
}
