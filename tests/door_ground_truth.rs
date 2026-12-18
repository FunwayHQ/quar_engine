//! Ground-truth tests for a thing stood on the floor and walked through, as
//! the door to the sea (`docs/portal-demo.html`) is: it has to stay where it
//! was put while its holder walks through it, turns round to look back at
//! it, walks back through it and turns round again.
//!
//! A hall is drawn along a known camera path, as a phone held upright sees
//! it (360 by 640, 70 degrees along the longer side). Everything in it lies
//! flat on its walls and its floor and is drawn in perspective, so that the
//! floor seen from the other side of the door looks as a floor does from
//! there: turned round, and foreshortened as much. The holder steps to the
//! side, looks down at the floor 2.2 m ahead and stands the door where the
//! middle of the picture lands, on one of the tracker's anchors (as
//! `session.hold` does). Then they raise the phone, walk through the place
//! to 1.5 m beyond it, turn round on the spot with the phone held 35 cm in
//! front of them, look back at it for a few seconds, walk back through it to
//! where they began and turn round again to the first view. The tracker is
//! given the gyroscope, the orientation sensor and the accelerometer as an
//! iPhone gives them, and, as the page does on the engine, the world is
//! sized by the phone held 1.4 m above the floor once the floor is found.
//! Frames come 30 a second, or about 20 or 15 at uneven gaps (a page busy
//! drawing), or 8 (a slow phone).
//!
//! What is measured is what a person sees: how far, in the picture, the
//! door's foot (its anchor) is from the place on the floor where it was
//! stood; where on the floor it then seems to stand; and how far the
//! tracker has the camera from where it truly is, against the door.
//!
//! `cargo test --release --test door_ground_truth -- --ignored --nocapture report`
//! prints a line per session (`QUAR_SEEDS=11,12,13`: in other halls;
//! `QUAR_RATES=30,20,15`; `QUAR_STYLES=smooth,steps`; `QUAR_DETAIL=1`: every
//! frame with the tracker's own account of it; `QUAR_FLAT=0`: the hall's
//! things drawn facing the camera instead; `QUAR_SIZING=0`: the world not
//! sized by the phone's height; `QUAR_ACCEL=0`: no accelerometer;
//! `QUAR_TURNS=2,2.5,4.5`: each turn round taking so many seconds, 2.5
//! unless set; `QUAR_THREADS`: sessions at once, 3 unless set).

mod common;

use common::*;
use quar_engine::tracker::gyro::AxisOrder;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::metres::Units;
use quar_engine::tracker::Tracker6DoF;
use quar_engine::tracker::UpSource;
use std::f64::consts::{PI, TAU};

const WIDTH: u32 = 360;
const HEIGHT: u32 = 640;

// The hall, in its own axes: X right, Y down, Z ahead, with the camera
// starting at the origin, 1.4 m above the floor.
const FLOOR: f64 = 1.4;
const AHEAD: f64 = 5.6;
const BEHIND: f64 = 3.0;
const LEFT: f64 = 2.2;
const RIGHT: f64 = 2.6;
/// The walls' things reach this high (Y is down: 1.6 m above the camera).
const TOP: f64 = -1.6;

/// The page sizes the world by the phone held this high above the floor
/// (`phoneHeight` in `docs/portal-demo.html`).
const PHONE_HEIGHT: f64 = 1.4;

/// How far ahead on the floor the door is stood, and how far beyond it
/// the holder walks.
const PLACE_AHEAD: f64 = 2.2;
const BEYOND: f64 = 1.5;
/// The phone is held this far in front of its holder's turning axis.
const ARM: f64 = 0.35;

// Seconds: the step to the side ends; the door is stood; the walk through
// it; the turn round (its length is the session's: `Take::turn`); the walk
// back; the turn round again (as long); the end.
const STEPPED: f64 = 1.6;
const PLACED: f64 = 2.2;
const WALK: (f64, f64) = (3.4, 7.6);
const TURN_FROM: f64 = 8.0;
const WALK_BACK: (f64, f64) = (14.0, 18.2);
const TURN_BACK_FROM: f64 = 18.6;
const END: f64 = 24.0;
/// How long a turn round takes unless a session says otherwise: 180 degrees
/// at up to 108 degrees a second. A person's brisk half turn took about two
/// seconds on the iPhone (2026-12-17), up to 135 degrees a second; a slow
/// one four to five.
const TURN_SECONDS: f64 = 2.5;

/// When the two turns round of a session begin and end.
#[derive(Clone, Copy, Debug)]
struct Turns {
    turn: (f64, f64),
    back: (f64, f64),
}

impl Turns {
    fn lasting(seconds: f64) -> Turns {
        Turns {
            turn: (TURN_FROM, TURN_FROM + seconds),
            back: (TURN_BACK_FROM, TURN_BACK_FROM + seconds),
        }
    }
}

fn smooth(s: f64) -> f64 {
    let u = s.clamp(0.0, 1.0);
    u * u * (3.0 - 2.0 * u)
}

/// Between 0 and 1 over the stretch `(from, to)`, smoothly.
fn over(t: f64, (from, to): (f64, f64)) -> f64 {
    smooth((t - from) / (to - from))
}

/// A hand is never still: a degree or two each way, all the time. And each
/// footfall of a walk (`walking`: seconds since the walk began, a little
/// under two steps a second) jolts the phone by `jolt` degrees and settles.
fn hand(t: f64, walking: Option<f64>, jolt: f64) -> (f64, f64, f64) {
    let mut yaw = 1.5 * (TAU * 0.35 * t).sin() + 0.6 * (TAU * 1.3 * t + 0.4).sin();
    let mut pitch = 1.2 * (TAU * 0.27 * t + 1.0).sin() - 1.2 * 1f64.sin();
    let mut roll = 0.8 * (TAU * 0.4 * t).sin();
    if let Some(since) = walking {
        let since = since % 0.55;
        let shake = jolt * (-since / 0.06).exp() * (TAU * since / 0.09).sin();
        pitch += shake;
        roll += 0.6 * shake;
        yaw += 0.3 * shake;
    }
    (yaw.to_radians(), pitch.to_radians(), roll.to_radians())
}

/// How far down the phone looks (degrees): at the floor where the door is
/// stood; through the doorway (a little down) while walking; at the door's
/// foot after the turn round; ahead again while walking back; at the door
/// from where it was stood after turning round again.
fn looking_down(t: f64, turns: &Turns) -> f64 {
    let at_the_place = (FLOOR / PLACE_AHEAD).atan().to_degrees();
    let ahead = 12.0;
    let back_at_it = 30.0;
    at_the_place
        + (ahead - at_the_place) * over(t, (2.8, WALK.0))
        + (back_at_it - ahead) * over(t, turns.turn)
        + (ahead - back_at_it) * over(t, (WALK_BACK.0, WALK_BACK.0 + 0.6))
        + (at_the_place - ahead) * over(t, turns.back)
}

/// The camera `t` seconds in, in the hall (camera-to-hall orientation and
/// centre).
fn through_the_door(t: f64, jolt: f64, turns: &Turns) -> (Mat3, Vec3) {
    let walking = [WALK, WALK_BACK]
        .iter()
        .find(|(from, to)| t > *from && t < *to)
        .map(|(from, _)| t - from);
    let (yaw, pitch, roll) = hand(t, walking, jolt);
    let facing = PI * (over(t, turns.turn) - over(t, turns.back));
    let orientation = rot_y(facing + yaw)
        .mul(&rot_x(-looking_down(t, turns).to_radians() + pitch))
        .mul(&rot_z(roll));
    let pace = if walking.is_some() { 1.0 } else { 0.0 };
    // The holder walks from an arm's length behind where the camera starts
    // to `BEYOND` past the place, and back.
    let length = ARM + PLACE_AHEAD + BEYOND;
    let holder = Vec3::new(
        0.35 * smooth(t / STEPPED) + pace * 0.02 * (TAU * 0.9 * t).sin(),
        0.01 * (TAU * 0.5 * t).sin() + pace * 0.015 * (TAU * 1.8 * t).sin(),
        -ARM + length * (over(t, WALK) - over(t, WALK_BACK)),
    );
    let centre = holder.add(&rot_y(facing).mul_vec(&Vec3::new(0.0, 0.0, ARM)));
    (orientation, centre)
}

/// The hall's things, `(place, width, lying)`: pictures, frames and marks
/// on its four walls, and tiles on its floor, each flat in its surface
/// (the two directions its texture's columns and rows run along).
fn hall(seed: u64) -> Vec<(Vec3, f64, (Vec3, Vec3))> {
    let mut rng = Rng::new(seed);
    let mut things = Vec::new();
    // Most of what hangs on a wall is small; some of it is not.
    let width = |i: usize, rng: &mut Rng| match i % 10 {
        0 => 0.25 + 0.2 * rng.uniform(),
        1..=3 => 0.1 + 0.1 * rng.uniform(),
        _ => 0.04 + 0.04 * rng.uniform(),
    };
    let height = |wide: f64, rng: &mut Rng| {
        (TOP + (FLOOR - TOP) * rng.uniform()).clamp(TOP + wide / 2.0, FLOOR - wide / 2.0)
    };
    let x = Vec3::new(1.0, 0.0, 0.0);
    let down = Vec3::new(0.0, 1.0, 0.0);
    let z = Vec3::new(0.0, 0.0, 1.0);
    for i in 0..300 {
        let wide = width(i, &mut rng);
        let across = -LEFT + wide / 2.0 + (LEFT + RIGHT - wide) * rng.uniform();
        let y = height(wide, &mut rng);
        things.push((Vec3::new(across, y, AHEAD), wide, (x, down)));
    }
    for i in 0..300 {
        let wide = width(i, &mut rng);
        let across = -LEFT + wide / 2.0 + (LEFT + RIGHT - wide) * rng.uniform();
        let y = height(wide, &mut rng);
        things.push((Vec3::new(across, y, -BEHIND), wide, (x.scale(-1.0), down)));
    }
    for side in [RIGHT, -LEFT] {
        for i in 0..520 {
            let wide = width(i, &mut rng);
            let along = -BEHIND + wide / 2.0 + (AHEAD + BEHIND - wide) * rng.uniform();
            let y = height(wide, &mut rng);
            things.push((Vec3::new(side, y, along), wide, (z, down)));
        }
    }
    // Tiles on the floor, one to a cell of 30 cm, each somewhere in it.
    let cell = 0.3;
    let (columns, rows) = (
        ((LEFT + RIGHT) / cell) as usize,
        ((AHEAD + BEHIND) / cell) as usize,
    );
    for row in 0..rows {
        for column in 0..columns {
            let wide = 0.08 + 0.12 * rng.uniform();
            let room = cell - wide;
            let place = Vec3::new(
                -LEFT + column as f64 * cell + wide / 2.0 + room * rng.uniform(),
                FLOOR,
                -BEHIND + row as f64 * cell + wide / 2.0 + room * rng.uniform(),
            );
            things.push((place, wide, (x, z)));
        }
    }
    things
}

/// One session.
#[derive(Clone, Copy, Debug)]
struct Take {
    seed: u64,
    /// Footfalls jolt the phone by so many degrees.
    jolt: f64,
    /// The shutter is open for this many milliseconds (0: a frozen picture).
    shutter_ms: f64,
    /// Frames the tracker is given a second: 30 evenly, fewer at uneven gaps.
    per_second: f64,
    /// The hall's things lie flat in their surfaces (else they face the camera).
    flat: bool,
    /// The world is sized by the phone's height once the floor is found.
    sizing: bool,
    /// The tracker is given the accelerometer.
    accel: bool,
    /// The session ends here (seconds).
    until: f64,
    /// Each turn round takes this long (seconds).
    turn: f64,
}

impl Take {
    fn new(seed: u64, steps: bool, per_second: f64) -> Take {
        Take {
            seed,
            jolt: if steps { 1.5 } else { 0.0 },
            shutter_ms: if steps { 16.0 } else { 0.0 },
            per_second,
            flat: true,
            sizing: true,
            accel: true,
            until: END,
            turn: TURN_SECONDS,
        }
    }

    fn turns(&self) -> Turns {
        Turns::lasting(self.turn)
    }

    fn name(&self) -> String {
        format!(
            "hall {}, {}, {}/s{}{}{}{}",
            self.seed,
            if self.jolt > 0.0 { "steps" } else { "smooth" },
            self.per_second,
            if self.turn == TURN_SECONDS {
                String::new()
            } else {
                format!(", turn {} s", self.turn)
            },
            if self.flat { "" } else { ", facing" },
            if self.sizing { "" } else { ", no sizing" },
            if self.accel { "" } else { ", no accelerometer" },
        )
    }
}

/// About `per_second` frames a second for `seconds`, at uneven gaps: each
/// from a tenth of the usual gap to 1.9 times it (as in
/// `tests/tracker_ground_truth.rs`); thirty a second evenly.
fn frame_times(per_second: f64, seed: u64, seconds: f64) -> Vec<f64> {
    if per_second >= 30.0 {
        return (0..(seconds * per_second) as usize)
            .map(|i| i as f64 * 1000.0 / per_second)
            .collect();
    }
    let mut rng = Rng::new(seed);
    let mut times = Vec::new();
    let mut t = 0.0;
    while t < seconds * 1000.0 {
        times.push(t);
        t += 1000.0 / per_second * (1.0 + rng.symmetric(0.9));
    }
    times
}

/// What a frame of a session showed.
#[derive(Clone, Debug)]
struct Shot {
    seconds: f64,
    /// How far, in pixels, the door's foot is from the place it was stood
    /// on, while that place is in the picture.
    off: Option<f64>,
    /// The same while the place is within half a picture of it, in front.
    near: Option<f64>,
    /// Where on the floor the door's foot seems to stand, from where the
    /// place truly is (metres along the floor), while the line of sight
    /// through it comes down to the floor in front of the camera.
    slid: Option<f64>,
    /// How far the tracker has the camera from where it truly is, against
    /// the door (metres; the tracker's units put into metres by the travel
    /// up to the placing and what the world has been made larger by since).
    astray: f64,
    located: bool,
    relocalized: bool,
    spread_over: u32,
    /// The world was made larger by this much before this frame, by the
    /// phone's height (1 for no change).
    sized: f64,
    /// ... and by the accelerometer with this frame.
    metres: f32,
    /// How long the tracker took over this frame (milliseconds).
    took_ms: f64,
}

struct Session {
    take: Take,
    shots: Vec<Shot>,
    /// What the middle of the picture landed on when the door was stood,
    /// and how far along the line of sight the tracker had the place
    /// against how far it truly is (1: right).
    landed_on: &'static str,
    depth: f64,
    /// How many points the map held at the end.
    map_size: usize,
}

impl Session {
    /// The shots from `from` to `to` seconds.
    fn during(&self, (from, to): (f64, f64)) -> impl Iterator<Item = &Shot> {
        self.shots
            .iter()
            .filter(move |shot| shot.seconds >= from && shot.seconds < to)
    }

    /// The worst and the last of `off` from `from` to `to` seconds.
    fn off(&self, span: (f64, f64)) -> (f64, f64) {
        let seen: Vec<f64> = self.during(span).filter_map(|shot| shot.off).collect();
        (
            seen.iter().cloned().fold(f64::NAN, f64::max),
            seen.last().copied().unwrap_or(f64::NAN),
        )
    }

    /// The last of `slid` from `from` to `to` seconds (metres), and the
    /// largest.
    fn slid(&self, span: (f64, f64)) -> (f64, f64) {
        let seen: Vec<f64> = self.during(span).filter_map(|shot| shot.slid).collect();
        (
            seen.last().copied().unwrap_or(f64::NAN),
            seen.iter().cloned().fold(f64::NAN, f64::max),
        )
    }

    /// The camera astray at the end of `span` (metres).
    fn astray(&self, span: (f64, f64)) -> f64 {
        self.during(span)
            .last()
            .map_or(f64::NAN, |shot| shot.astray)
    }
}

/// The world sized by the phone's height, as the page has the engine do it
/// (`HeightSizing` in `sdk/src/session/engine/height.ts`): once a floor is
/// found below where the phone started, the world is made as many times
/// larger as puts it `PHONE_HEIGHT` below; again for another floor, or
/// where the same floor has come a tenth from it. Never once in metres.
struct Sizing {
    by: Option<u32>,
}

impl Sizing {
    /// How many times larger the world is to be made before the next frame
    /// (0 for no change).
    fn after(&mut self, tracker: &Tracker6DoF) -> f64 {
        if tracker.units() == Units::Metres || tracker.up_source() == UpSource::Assumed {
            return 0.0;
        }
        let up = tracker.up();
        let Some(floor) = tracker
            .surfaces()
            .iter()
            .find(|surface| surface.floor && !surface.upright)
        else {
            return 0.0;
        };
        let below = -floor.centre.dot(&up) / up.norm();
        if below <= 0.0 {
            return 0.0;
        }
        let factor = PHONE_HEIGHT / below;
        if !(factor > 0.25 && factor < 4.0) {
            return 0.0;
        }
        let same = self.by == Some(floor.id);
        self.by = Some(floor.id);
        if (factor - 1.0).abs() > if same { 0.1 } else { 0.01 } {
            factor
        } else {
            0.0
        }
    }
}

fn run(take: &Take) -> Session {
    let turns = take.turns();
    let (r0, c0) = through_the_door(0.0, take.jolt, &turns);
    // The tracker's world is the first camera's frame (in metres here).
    let to_world = |hall: &Vec3| r0.transpose().mul_vec(&hall.sub(&c0));
    let turn_to_world = |hall: &Vec3| r0.transpose().mul_vec(hall);
    let things = hall(take.seed);
    let placed: Vec<(Vec3, f64)> = things
        .iter()
        .map(|(place, width, _)| (to_world(place), *width))
        .collect();
    let mut scene = Scene::of_things(take.seed, &placed);
    if take.flat {
        let lying: Vec<Option<(Vec3, Vec3)>> = things
            .iter()
            .map(|(_, _, (across, along))| Some((turn_to_world(across), turn_to_world(along))))
            .collect();
        scene = scene.lying_flat(&lying);
    }
    let pose = |t: f64| {
        let (orientation, centre) = through_the_door(t, take.jolt, &turns);
        (r0.transpose().mul(&orientation), to_world(&centre))
    };
    let up = turn_to_world(&Vec3::new(0.0, -1.0, 0.0));
    let floor_point = to_world(&Vec3::new(0.0, FLOOR, 0.0));

    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(4321);
    let mut sensor_noise = Rng::new(77);
    let mut accel_noise = Rng::new(78);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    // The phone has been here before: how its gyroscope reads is known.
    let gyro = GyroModel::iphone();
    assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));
    let accel = AccelModel::iphone();

    let orientation = |t_ms: f64| pose(t_ms / 1000.0).0;
    let pose_ms = |t_ms: f64| pose(t_ms / 1000.0);
    // devicemotion and deviceorientation come 60 times a second on an iPhone.
    let every_ms = 1000.0 / 60.0;
    let mut next_motion_ms = -200.0;
    let mut next_tilt_ms = -50.0;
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

    let mut sizing = Sizing { by: None };
    let mut to_size = 0.0;
    // The door: its anchor, the place it was stood on (the true world), and
    // the tracker's units per metre then.
    let mut door: Option<(u32, Vec3, f64)> = None;
    let mut landed_on = "nothing";
    let mut depth = f64::NAN;
    let mut shots = Vec::new();
    for shown_ms in frame_times(take.per_second, take.seed + 1000, take.until) {
        let (r_wc, centre) = pose(shown_ms / 1000.0);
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
        while next_motion_ms <= stamped_ms {
            let (alpha, beta, gamma) =
                gyro_reading(&orientation, next_motion_ms, &gyro, &mut sensor_noise);
            tracker.push_rotation_rate(next_motion_ms, alpha, beta, gamma, 0.0);
            if take.accel {
                let (linear, with_gravity) =
                    acceleration_reading(&pose_ms, next_motion_ms, &up, &accel, &mut accel_noise);
                tracker.push_acceleration(next_motion_ms, linear, with_gravity, 0.0);
            }
            next_motion_ms += every_ms;
        }
        while next_tilt_ms <= stamped_ms {
            let (beta, gamma) = orientation_reading(
                &orientation(next_tilt_ms.max(0.0)),
                &up,
                0.4,
                &mut sensor_noise,
            );
            tracker.push_orientation(next_tilt_ms, 0.0, beta, gamma, 0.0);
            next_tilt_ms += every_ms;
        }
        // The page makes the world larger just before the frame.
        let sized = if to_size > 0.0 {
            tracker.set_scale(tracker.get_scale() * to_size as f32);
            std::mem::replace(&mut to_size, 0.0)
        } else {
            1.0
        };
        let began = std::time::Instant::now();
        let estimate = tracker
            .process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
            .expect("a pose for every frame");
        let took_ms = began.elapsed().as_secs_f64() * 1000.0;
        let said = Vec3::new(
            estimate.translation[0] as f64,
            estimate.translation[1] as f64,
            estimate.translation[2] as f64,
        );
        let said_r = quaternion_to_matrix(&estimate.rotation);
        let report = tracker.frame_report();

        if door.is_none() && shown_ms >= PLACED * 1000.0 {
            // Where the middle of the picture truly lands on the floor.
            let ahead = r_wc.mul_vec(&Vec3::new(0.0, 0.0, 1.0));
            let truly =
                centre.add(&ahead.scale(floor_point.sub(&centre).dot(&up) / ahead.dot(&up)));
            // Where it lands by the tracker: what it has mapped, or, as the
            // page does where nothing is, a floor 1.2 units below where the
            // phone started.
            let ahead_said = said_r.mul_vec(&Vec3::new(0.0, 0.0, 1.0));
            let (position, on) = match tracker.landing_at(WIDTH as f64 / 2.0, HEIGHT as f64 / 2.0) {
                Some(landing) if !landing.upright => (landing.position, landing.kind),
                _ => {
                    let up_said = tracker.up();
                    let along = (-1.2 - said.dot(&up_said)) / ahead_said.dot(&up_said);
                    (said.add(&ahead_said.scale(along)), "the floor assumed")
                }
            };
            let anchor = tracker.place_anchor(position).expect("a place");
            let units = said.norm() / centre.norm();
            depth = position.sub(&said).norm() / units / truly.sub(&centre).norm();
            landed_on = on;
            door = Some((anchor, truly, units));
        }

        let mut shot = Shot {
            seconds: shown_ms / 1000.0,
            off: None,
            near: None,
            slid: None,
            astray: f64::NAN,
            located: true,
            relocalized: report.relocalized,
            spread_over: report.spread_over,
            sized,
            metres: report.metres_applied,
            took_ms,
        };
        if let Some((anchor, truly, units)) = door {
            let (foot, turned, scaled) = tracker.anchor(anchor).expect("the anchor is kept");
            shot.located = tracker.anchor_is_located(anchor);
            // Where the tracker shows the foot, and where the place truly is.
            let seen = said_r.transpose().mul_vec(&foot.sub(&said));
            let there = r_wc.transpose().mul_vec(&truly.sub(&centre));
            if seen.z > 0.0 && there.z > 0.1 {
                let (u, v) = (
                    intrinsics.fx * seen.x / seen.z + intrinsics.cx,
                    intrinsics.fy * seen.y / seen.z + intrinsics.cy,
                );
                let (tu, tv) = project(&intrinsics, &r_wc, &centre, &truly);
                let off = (u - tu).hypot(v - tv);
                let (w, h) = (WIDTH as f64, HEIGHT as f64);
                if tu >= 0.0 && tv >= 0.0 && tu < w && tv < h {
                    shot.off = Some(off);
                }
                if tu >= -w / 2.0 && tv >= -h / 2.0 && tu < 1.5 * w && tv < 1.5 * h {
                    shot.near = Some(off);
                }
            }
            // Where on the floor the foot seems to stand: the line of sight
            // through where it is shown, from where the camera truly is
            // (while its place is within half a picture of the view).
            if seen.z > 0.0 && shot.near.is_some() {
                let sight = r_wc.mul_vec(&Vec3::new(seen.x / seen.z, seen.y / seen.z, 1.0));
                let down = -sight.dot(&up);
                if down > 1e-6 {
                    let along = centre.sub(&floor_point).dot(&up) / down;
                    shot.slid = Some(centre.add(&sight.scale(along)).sub(&truly).norm());
                }
            }
            // The camera against the door: in the tracker's world, turned
            // and sized back as the world has been under the anchor.
            let against = turned
                .transpose()
                .mul_vec(&said.sub(&foot))
                .scale(1.0 / (units * scaled));
            shot.astray = against.sub(&centre.sub(&truly)).norm();
        }
        if std::env::var("QUAR_DETAIL").is_ok() {
            eprintln!(
                "    {:6.3} s {:9} matches {:3} turn {:3} travel {:3} parallax {:5.2} share {:.2} gap {:5.2} {} map {:3} refound {:2} size {:4} tracked {:3}{}{}{}{}{}",
                shot.seconds,
                report.mode,
                report.matches,
                report.turn_inliers,
                report.travel_inliers,
                report.parallax_deg,
                report.travel_share,
                report.gyro_gap_deg,
                if report.new_keyframe { "new" } else { "-  " },
                report.map_points,
                report.map_refound,
                report.map_size,
                tracker.tracked_point_count(),
                if report.relocalized { " relocalized" } else { "" },
                if report.spread_over > 0 {
                    format!(" spread over {}", report.spread_over)
                } else {
                    String::new()
                },
                if sized != 1.0 { format!(" sized x{sized:.3}") } else { String::new() },
                if report.metres_applied > 0.0 {
                    format!(" metres x{:.3}{}", report.metres_applied, if report.metres_again { " again" } else { "" })
                } else {
                    String::new()
                },
                if door.is_some() {
                    format!(
                        "; the door {} px off ({} near), slid {} cm, camera {:.1} cm astray{}",
                        shot.off.map_or("-".to_string(), |off| format!("{off:.1}")),
                        shot.near.map_or("-".to_string(), |off| format!("{off:.1}")),
                        shot.slid.map_or("-".to_string(), |m| format!("{:.1}", 100.0 * m)),
                        100.0 * shot.astray,
                        if shot.located { "" } else { " (not located)" },
                    )
                } else {
                    String::new()
                },
            );
        }
        shots.push(shot);

        if take.sizing {
            to_size = sizing.after(&tracker);
        }
    }
    Session {
        take: *take,
        shots,
        landed_on,
        depth,
        map_size: tracker.map_point_count(),
    }
}

/// The parts of a session, for the report.
fn parts(turns: &Turns) -> [(&'static str, (f64, f64)); 6] {
    [
        ("walk", (PLACED, turns.turn.0)),
        ("turn", turns.turn),
        ("back", (turns.turn.1, WALK_BACK.0)),
        ("walk back", (WALK_BACK.0, turns.back.0)),
        ("turn again", turns.back),
        ("first view", (turns.back.1, END)),
    ]
}

fn line(session: &Session) -> String {
    let mut out = format!(
        "{:34} on {:18} depth {:.3}",
        session.take.name(),
        session.landed_on,
        session.depth
    );
    let turns = session.take.turns();
    for (name, span) in parts(&turns) {
        let (worst, last) = session.off(span);
        let (slid, _) = session.slid(span);
        out.push_str(&format!(
            " | {name} {worst:5.1} ({last:5.1}) {:4.1} cm {:4.1} cm",
            100.0 * slid,
            100.0 * session.astray(span)
        ));
    }
    let unlocated = session.shots.iter().filter(|shot| !shot.located).count();
    let relocalized = session.shots.iter().filter(|shot| shot.relocalized).count();
    let spread = session
        .shots
        .iter()
        .filter(|shot| shot.spread_over > 0)
        .count();
    let sized: Vec<String> = session
        .shots
        .iter()
        .filter(|shot| shot.sized != 1.0)
        .map(|shot| format!("{:.1}s x{:.2}", shot.seconds, shot.sized))
        .collect();
    let metres: Vec<String> = session
        .shots
        .iter()
        .filter(|shot| shot.metres > 0.0)
        .map(|shot| format!("{:.1}s x{:.2}", shot.seconds, shot.metres))
        .collect();
    let took: Vec<f64> = session
        .during((turns.back.1, END))
        .map(|shot| shot.took_ms)
        .collect();
    out.push_str(&format!(
        " | unlocated {unlocated}, relocalized {relocalized}, spread {spread}, sized [{}], metres [{}] | tracker at the end {:.1} ms a frame ({:.1} at worst), map {}",
        sized.join(" "),
        metres.join(" "),
        took.iter().sum::<f64>() / took.len().max(1) as f64,
        took.iter().cloned().fold(0.0, f64::max),
        session.map_size,
    ));
    out
}

fn list<T: std::str::FromStr>(name: &str, default: &str) -> Vec<T> {
    std::env::var(name)
        .unwrap_or(default.to_string())
        .split(',')
        .filter_map(|s| s.trim().parse().ok())
        .collect()
}

/// Every session, a few at once.
fn run_all(takes: &[Take]) -> Vec<Session> {
    let threads = list::<usize>("QUAR_THREADS", "3")
        .first()
        .copied()
        .unwrap_or(3)
        .max(1);
    let next = std::sync::atomic::AtomicUsize::new(0);
    let done = std::sync::Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..threads.min(takes.len()) {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let Some(take) = takes.get(i) else { break };
                let session = run(take);
                eprintln!("{}", line(&session));
                done.lock().unwrap().push((i, session));
            });
        }
    });
    let mut done = done.into_inner().unwrap();
    done.sort_by_key(|(i, _)| *i);
    done.into_iter().map(|(_, session)| session).collect()
}

/// The door stood on the floor and turned round from inside, up to the
/// walk back: it must be found where it was stood, located all the while,
/// and seen near its place once its holder looks back at it.
fn stays_put_while_turned_round_inside(per_second: f64) {
    let session = run(&Take {
        until: WALK_BACK.0,
        ..Take::new(11, false, per_second)
    });
    assert_eq!(session.landed_on, "surface");
    assert!(
        session.shots.iter().all(|shot| shot.located),
        "the door's anchor was not located in {} frames",
        session.shots.iter().filter(|shot| !shot.located).count()
    );
    let turn = session.take.turns().turn;
    let (turning, _) = session.off(turn);
    let (looking_back, _) = session.off((turn.1, WALK_BACK.0));
    let (_, slid) = session.slid((turn.1, WALK_BACK.0));
    eprintln!(
        "turning {turning:.1} px, looking back {looking_back:.1} px, slid {:.1} cm",
        100.0 * slid
    );
    assert!(turning < 15.0, "{turning:.1} px off while turning round");
    assert!(
        looking_back < 10.0,
        "{looking_back:.1} px off while looking back"
    );
    assert!(slid < 0.05, "{:.1} cm along the floor", 100.0 * slid);
}

#[test]
fn a_door_on_the_floor_stays_put_while_its_holder_turns_round_inside() {
    // Thirty frames a second, as on an iPhone (2026-12-17: "Door to the sea
    // works fine although drifts a bit after you turn around"). The turn
    // round moves the picture up to 29 px between two frames, further than
    // the optical flow reaches from where a point was: the tracker lost the
    // points it followed and the part of the map it stood on, and the door
    // came back into view 10 px from its place, its anchor reported not
    // located for 11.5 of the session's 24 s. With the gyroscope leading
    // the optical flow (`GYRO_LEAD_PX`), 5.7 px while turning and 5.3
    // looking back, located throughout.
    stays_put_while_turned_round_inside(30.0);
}

#[test]
fn a_door_on_the_floor_stays_put_through_a_turn_at_fifteen_frames_a_second() {
    // About fifteen frames a second at uneven gaps, as on a page busy
    // drawing a sea: the turn round moves the picture up to about 115 px
    // between two frames. The tracker lost every point it followed, the
    // travel of the phone round its holder with them (it is held 35 cm in
    // front), and began a part of the map of its own at a guessed scale:
    // the door was 98 px from its place while its holder looked back at
    // it, standing 69 cm along the floor from it. With the gyroscope
    // leading, 2.2 px at most and 1.2 cm.
    stays_put_while_turned_round_inside(15.0);
}

#[test]
fn a_door_on_the_floor_is_in_its_place_again_at_the_first_view_at_eight_frames_a_second() {
    // About eight frames a second at uneven gaps, as a slow phone tracks.
    // The phone travels too far between two frames for the gyroscope to
    // lead the optical flow through a turn (`GYRO_LEAD_LONGEST_GAP_MS`): the
    // turns lose the map, as they always did, and the first view is
    // recognised once its holder is back at it, the door 0.2 px from its
    // place. Led, the tracker went on through the turns on points it was
    // losing and never looked for its place again: the door ended 833 px
    // off.
    let session = run(&Take::new(11, false, 8.0));
    let turns = session.take.turns();
    let (_, at_the_end) = session.off((turns.back.1, END));
    eprintln!("{at_the_end:.1} px off at the end");
    assert!(
        at_the_end < 3.0,
        "{at_the_end:.1} px off once back at the first view"
    );
    assert!(
        session.shots.last().is_some_and(|shot| shot.located),
        "the door's anchor not located at the end"
    );
}

/// `cargo test --release --test door_ground_truth -- --ignored --nocapture report`
#[test]
#[ignore]
fn report() {
    let seeds = list::<u64>("QUAR_SEEDS", "11,12");
    let rates = list::<f64>("QUAR_RATES", "30,20,15");
    let styles = std::env::var("QUAR_STYLES").unwrap_or("smooth,steps".to_string());
    let flat = std::env::var("QUAR_FLAT").map_or(true, |v| v != "0");
    let sizing = std::env::var("QUAR_SIZING").map_or(true, |v| v != "0");
    let accel = std::env::var("QUAR_ACCEL").map_or(true, |v| v != "0");
    let turn_lengths = list::<f64>("QUAR_TURNS", &TURN_SECONDS.to_string());
    let mut takes = Vec::new();
    for seed in &seeds {
        for style in styles.split(',') {
            for turn in &turn_lengths {
                for rate in &rates {
                    takes.push(Take {
                        flat,
                        sizing,
                        accel,
                        turn: *turn,
                        ..Take::new(*seed, style.trim() == "steps", *rate)
                    });
                }
            }
        }
    }
    eprintln!(
        "per part: worst px (last px) where the door's foot seems to stand from its place, the camera astray against the door, at the part's end"
    );
    let sessions = run_all(&takes);
    eprintln!();
    for session in &sessions {
        eprintln!("{}", line(session));
    }
}
