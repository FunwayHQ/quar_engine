//! The tutorials' measuring tape on a table top: where its marks land, and
//! whether marking makes the world larger or smaller between marks.
//!
//! A table with things on it and an A4 sheet printed with small marks, seen
//! by a phone held in portrait 32 cm above the table. The phone is swayed
//! side to side for nine seconds, as the tape's page asks, so that the
//! accelerometer puts the world in metres; then it is aimed at one end of
//! the sheet and the other in turn, mark after mark, from one spot (only
//! turned) or from places a few centimetres apart, and a mark is put where
//! the middle of the picture lands (`landing_at`), on an anchor, as the tape
//! does. Each mark is set against where the true line of sight meets the
//! true table, and each pair's length against the true one.
//!
//! From one end of the sheet to the other the phone turns 20 to 40 degrees,
//! and its accelerometer, some centimetres from the camera, swings with it
//! while the camera hardly moves. A stretch of that can agree well enough
//! with the tracker's account of the camera's small travel to count, and
//! say that the world has another scale. Until 2026-12-17 the part of the
//! map the phone stood on was measured again from such stretches. With the
//! marks put down from places a few centimetres apart it was, 11 times in 9
//! of 24 sessions (the sheet along the view and across it), by 0.91 to
//! 1.43 times, so that in one session the same sheet read up to 44% apart
//! from one marking to the next; from one spot, in none of 12. Once the
//! world is in metres, a stretch counts towards measuring it again only
//! where the camera itself travelled (`metres::AGAIN_TRAVEL`), and none of
//! those sessions is measured again.
//!
//! `cargo test --release --test tape_ground_truth -- --ignored --nocapture report`
//! prints every session; `QUAR_SEEDS=1,2,3` chooses them, `QUAR_VERBOSE=1`
//! adds every stretch and mark, and the rest of `Setup::from_env` changes
//! the table, the sheet and the hand.

mod common;

use common::*;
use quar_engine::tracker::gyro::AxisOrder;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::{Landing, Tracker6DoF};
use std::collections::BTreeMap;
use std::f64::consts::TAU;

const WIDTH: u32 = 360;
const HEIGHT: u32 = 640;
const FRAME_MS: f64 = 1000.0 / 30.0;
/// An A4 sheet's sides, metres.
const A4_LONG: f64 = 0.297;
const A4_SHORT: f64 = 0.21;

fn env_f(name: &str, fallback: f64) -> f64 {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(fallback)
}

fn env_list(name: &str, fallback: &str) -> Vec<f64> {
    std::env::var(name)
        .unwrap_or_else(|_| fallback.to_string())
        .split(',')
        .filter_map(|v| v.trim().parse().ok())
        .collect()
}

fn smooth(s: f64) -> f64 {
    let u = s.clamp(0.0, 1.0);
    u * u * (3.0 - 2.0 * u)
}

/// How a session goes.
#[derive(Clone, Copy, Debug)]
struct Setup {
    /// Things lying on the table about the sheet, and marks printed on it.
    on_table: usize,
    on_sheet: usize,
    /// Things standing on the table (a keyboard, books, a cup), up to
    /// `standing_high` metres above it, away from the sheet.
    standing: usize,
    standing_high: f64,
    /// Flat things lying beside the sheet (books, a keyboard, a box), each
    /// a few centimetres high with marks on its top: how high (metres, the
    /// least and the most), and how far from the sheet.
    books: usize,
    book_high: (f64, f64),
    book_gap: (f64, f64),
    /// The table's top, this far below the phone where it starts (metres).
    drop: f64,
    /// Whether the sheet's long side runs across the view (else along it,
    /// away from the phone).
    across: bool,
    /// Pairs of marks put down, one at each end of the sheet.
    pairs: usize,
    /// Every mark put down from one spot, the phone only turned to aim at
    /// each end (else from places a few centimetres apart).
    one_spot: bool,
    /// How long the phone is swayed side to side first (seconds), and how
    /// far (metres, the amplitude).
    sway_s: f64,
    sway: f64,
    /// How much the phone turns as it sways, to keep the sheet's middle in
    /// the middle of the picture: 1 all the way, 0 not at all (it slides,
    /// kept square).
    sway_turn: f64,
    /// Where the accelerometer sits from the camera (camera's axes, metres).
    lever: Vec3,
    /// The lens's field of view, and the one the tracker assumes (degrees).
    fov: f64,
    assumed_fov: f64,
}

impl Setup {
    /// A busy table: things lying and standing about the sheet, the sheet
    /// printed, and every mark put down from one spot.
    fn busy() -> Self {
        Setup {
            on_table: 250,
            on_sheet: 60,
            standing: 40,
            standing_high: 0.08,
            books: 3,
            book_high: (0.015, 0.05),
            book_gap: (0.02, 0.08),
            drop: 0.32,
            across: false,
            pairs: 5,
            one_spot: true,
            sway_s: 9.0,
            sway: 0.07,
            sway_turn: 1.0,
            lever: AccelModel::iphone().lever,
            fov: 70.0,
            assumed_fov: 70.0,
        }
    }

    /// `busy`, with what the environment sets: `QUAR_TABLE`, `QUAR_SHEET`,
    /// `QUAR_STANDING` (and `QUAR_STANDING_HIGH`, metres), `QUAR_BOOKS`
    /// (and `QUAR_BOOK_HIGH=least,most`, `QUAR_BOOK_GAP=least,most`,
    /// metres), `QUAR_DROP`, `QUAR_ACROSS=1`, `QUAR_PAIRS`, `QUAR_ONE_SPOT=0`, `QUAR_SWAY_S`,
    /// `QUAR_SWAY`, `QUAR_SWAY_TURN`, `QUAR_LEVER=x,y,z`, `QUAR_FOV`,
    /// `QUAR_ASSUMED_FOV`.
    fn from_env() -> Self {
        let busy = Setup::busy();
        let lever = env_list("QUAR_LEVER", "");
        let range = |name: &str, fallback: (f64, f64)| match env_list(name, "")[..] {
            [least, most] => (least, most),
            _ => fallback,
        };
        Setup {
            on_table: env_f("QUAR_TABLE", busy.on_table as f64) as usize,
            on_sheet: env_f("QUAR_SHEET", busy.on_sheet as f64) as usize,
            standing: env_f("QUAR_STANDING", busy.standing as f64) as usize,
            standing_high: env_f("QUAR_STANDING_HIGH", busy.standing_high),
            books: env_f("QUAR_BOOKS", busy.books as f64) as usize,
            book_high: range("QUAR_BOOK_HIGH", busy.book_high),
            book_gap: range("QUAR_BOOK_GAP", busy.book_gap),
            drop: env_f("QUAR_DROP", busy.drop),
            across: env_f("QUAR_ACROSS", 0.0) > 0.5,
            pairs: env_f("QUAR_PAIRS", busy.pairs as f64) as usize,
            one_spot: env_f("QUAR_ONE_SPOT", 1.0) > 0.5,
            sway_s: env_f("QUAR_SWAY_S", busy.sway_s),
            sway: env_f("QUAR_SWAY", busy.sway),
            sway_turn: env_f("QUAR_SWAY_TURN", busy.sway_turn),
            lever: if lever.len() == 3 {
                Vec3::new(lever[0], lever[1], lever[2])
            } else {
                busy.lever
            },
            fov: env_f("QUAR_FOV", busy.fov),
            assumed_fov: env_f("QUAR_ASSUMED_FOV", busy.assumed_fov),
        }
    }
}

/// The room (X right, Y down, Z forward; the camera starts at the origin).
struct Room {
    /// The table's top, this far below the camera's start.
    drop: f64,
    table_x: (f64, f64),
    table_z: (f64, f64),
    floor: f64,
    wall: f64,
    /// The sheet's middle (on the table), and its half-sides across the
    /// view and along it.
    sheet: Vec3,
    half: (f64, f64),
    across: bool,
}

impl Room {
    fn new(setup: &Setup) -> Self {
        let half = if setup.across {
            (A4_LONG / 2.0, A4_SHORT / 2.0)
        } else {
            (A4_SHORT / 2.0, A4_LONG / 2.0)
        };
        Room {
            drop: setup.drop,
            table_x: (-0.6, 0.6),
            table_z: (-0.05, 0.85),
            floor: setup.drop + 0.73,
            wall: 1.6,
            sheet: Vec3::new(0.0, setup.drop, 0.30),
            half,
            across: setup.across,
        }
    }

    /// The sheet's two ends (the middles of its short sides).
    fn ends(&self) -> (Vec3, Vec3) {
        let step = if self.across {
            Vec3::new(self.half.0, 0.0, 0.0)
        } else {
            Vec3::new(0.0, 0.0, self.half.1)
        };
        (self.sheet.sub(&step), self.sheet.add(&step))
    }

    fn near_sheet(&self, x: f64, z: f64, margin: f64) -> bool {
        (x - self.sheet.x).abs() <= self.half.0 + margin
            && (z - self.sheet.z).abs() <= self.half.1 + margin
    }

    /// Whether the table top hides `place` from `eye`.
    fn hidden(&self, eye: &Vec3, place: &Vec3) -> bool {
        let drop = place.y - eye.y;
        if drop.abs() < 1e-9 {
            return false;
        }
        let along = (self.drop - eye.y) / drop;
        if along <= 0.0 || along >= 0.999 {
            return false;
        }
        let x = eye.x + along * (place.x - eye.x);
        let z = eye.z + along * (place.z - eye.z);
        x > self.table_x.0 && x < self.table_x.1 && z > self.table_z.0 && z < self.table_z.1
    }

    /// The things to see, with their sizes: on the table, printed on the
    /// sheet, standing on the table, on the tops of flat things beside the
    /// sheet, on the floor about the table and on the wall ahead.
    fn things(&self, seed: u64, setup: &Setup) -> Vec<(Vec3, f64)> {
        let mut rng = Rng::new(seed * 7919 + 13);
        let mut things = Vec::new();
        // Flat things beside the sheet, in turn to its left, to its right
        // and beyond its far end, `book_gap` from it: their middles, their
        // half-sides, and how high they are.
        let mut books = Vec::new();
        for book in 0..setup.books {
            let half = (0.06 + 0.04 * rng.uniform(), 0.075 + 0.05 * rng.uniform());
            let (low, tall) = setup.book_high;
            let high = low + (tall - low) * rng.uniform();
            let (near, far) = setup.book_gap;
            let gap = near + (far - near) * rng.uniform();
            let (x, z) = match book % 3 {
                0 => (
                    self.sheet.x - self.half.0 - gap - half.0,
                    self.sheet.z + rng.symmetric(self.half.1),
                ),
                1 => (
                    self.sheet.x + self.half.0 + gap + half.0,
                    self.sheet.z + rng.symmetric(self.half.1),
                ),
                _ => (
                    self.sheet.x + rng.symmetric(self.half.0),
                    self.sheet.z + self.half.1 + gap + half.1,
                ),
            };
            books.push((x, z, half, high));
        }
        let under_a_book = |x: f64, z: f64| {
            books
                .iter()
                .any(|(bx, bz, half, _)| (x - bx).abs() <= half.0 && (z - bz).abs() <= half.1)
        };
        let place_on_table = |rng: &mut Rng| {
            (
                self.table_x.0 + (self.table_x.1 - self.table_x.0) * rng.uniform(),
                self.table_z.0 + (self.table_z.1 - self.table_z.0) * rng.uniform(),
            )
        };
        while things.len() < setup.on_table {
            let (x, z) = place_on_table(&mut rng);
            if !self.near_sheet(x, z, 0.0) && !under_a_book(x, z) {
                things.push((Vec3::new(x, self.drop, z), 0.012));
            }
        }
        for _ in 0..setup.on_sheet {
            let x = self.sheet.x + rng.symmetric(self.half.0 * 0.9);
            let z = self.sheet.z + rng.symmetric(self.half.1 * 0.9);
            things.push((Vec3::new(x, self.drop, z), 0.008));
        }
        let mut standing = 0;
        while standing < setup.standing {
            let (x, z) = place_on_table(&mut rng);
            if !self.near_sheet(x, z, 0.05) && !under_a_book(x, z) {
                let high = setup.standing_high * rng.uniform();
                things.push((Vec3::new(x, self.drop - high, z), 0.015));
                standing += 1;
            }
        }
        for (bx, bz, half, high) in &books {
            for _ in 0..25 {
                let x = bx + rng.symmetric(half.0);
                let z = bz + rng.symmetric(half.1);
                things.push((Vec3::new(x, self.drop - high, z), 0.01));
            }
        }
        for _ in 0..400 {
            let place = Vec3::new(rng.symmetric(1.6), self.floor, -0.6 + 2.2 * rng.uniform());
            things.push((place, 0.03));
        }
        for _ in 0..300 {
            let place = Vec3::new(
                rng.symmetric(1.6),
                self.floor - 1.8 * rng.uniform(),
                self.wall,
            );
            things.push((place, 0.05));
        }
        things
    }
}

/// The camera looking from `eye` at `target`, rolled by `roll` radians.
fn look_at(eye: &Vec3, target: &Vec3, roll: f64) -> Mat3 {
    let z = target.sub(eye).normalize();
    let down = Vec3::new(0.0, 1.0, 0.0);
    let x = down.cross(&z).normalize();
    let y = z.cross(&x);
    let r = Mat3::new(x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z);
    r.mul(&rot_z(roll))
}

/// One aim: where the eye is, what it looks at, and which end of the sheet
/// that is (0 or 1).
#[derive(Clone, Copy)]
struct Aim {
    eye: Vec3,
    target: Vec3,
    end: usize,
}

/// The hand: a sway, then aims, each turned to in `turn_s` and held for
/// `hold_s` before its mark is put down.
struct Hand {
    sway_s: f64,
    turn_s: f64,
    hold_s: f64,
    aims: Vec<Aim>,
    sway_target: Vec3,
    sway: f64,
    sway_turn: f64,
    hz: f64,
    phases: [f64; 8],
}

impl Hand {
    fn new(room: &Room, seed: u64, setup: &Setup) -> Self {
        let mut rng = Rng::new(seed * 104729 + 7);
        let (a, b) = room.ends();
        let spot = Vec3::new(
            rng.symmetric(0.04),
            rng.symmetric(0.02),
            rng.symmetric(0.04),
        );
        let mut aims = Vec::new();
        for k in 0..2 * setup.pairs {
            let end = k % 2;
            let eye = if setup.one_spot {
                spot
            } else {
                Vec3::new(
                    rng.symmetric(0.06),
                    rng.symmetric(0.03),
                    rng.symmetric(0.05),
                )
            };
            let at = if end == 0 { a } else { b };
            let target = at.add(&Vec3::new(rng.symmetric(0.005), 0.0, rng.symmetric(0.005)));
            aims.push(Aim { eye, target, end });
        }
        let mut phases = [0.0; 8];
        for phase in phases.iter_mut() {
            *phase = TAU * rng.uniform();
        }
        Hand {
            sway_s: setup.sway_s,
            turn_s: 1.2,
            hold_s: 0.9,
            aims,
            sway_target: room.sheet,
            sway: setup.sway,
            sway_turn: setup.sway_turn,
            hz: 0.9,
            phases,
        }
    }

    fn seconds(&self) -> f64 {
        self.sway_s + self.aims.len() as f64 * (self.turn_s + self.hold_s) + 1.6
    }

    /// When the mark of aim `k` is put down (seconds).
    fn mark_at(&self, k: usize) -> f64 {
        self.sway_s + (k + 1) as f64 * (self.turn_s + self.hold_s) - 0.05
    }

    /// A hand's tremor: a millimetre or two, and the aim a few millimetres.
    fn tremor(&self, t: f64) -> (Vec3, Vec3) {
        let p = &self.phases;
        (
            Vec3::new(
                0.0012 * (TAU * 1.9 * t + p[0]).sin() + 0.0006 * (TAU * 4.3 * t + p[1]).sin(),
                0.0010 * (TAU * 1.4 * t + p[2]).sin(),
                0.0010 * (TAU * 2.3 * t + p[3]).sin(),
            ),
            Vec3::new(
                0.003 * (TAU * 1.1 * t + p[4]).sin(),
                0.0,
                0.003 * (TAU * 1.6 * t + p[5]).sin(),
            ),
        )
    }

    /// The eye, and where it looks, while the phone is swayed.
    fn sway_at(&self, t: f64) -> (Vec3, Vec3) {
        let p = &self.phases;
        // Faded in over the first half second, so the start is still.
        let fade = smooth(t / 0.5);
        let eye = Vec3::new(
            fade * (self.sway * (TAU * self.hz * t + p[6]).sin()
                + 0.012 * (TAU * 1.7 * t + p[7]).sin()),
            fade * 0.012 * (TAU * 0.7 * t + p[1]).sin(),
            fade * 0.015 * (TAU * 0.4 * t + p[2]).sin(),
        );
        (eye, self.sway_target.add(&eye.scale(1.0 - self.sway_turn)))
    }

    /// The camera at `t` seconds (room axes): its orientation and centre.
    fn pose(&self, t: f64) -> (Mat3, Vec3) {
        let (shake, aim_shake) = self.tremor(t);
        let (eye, target) = if t <= self.sway_s {
            self.sway_at(t)
        } else {
            let step = self.turn_s + self.hold_s;
            let k = (((t - self.sway_s) / step).floor() as usize).min(self.aims.len() - 1);
            let into = t - self.sway_s - k as f64 * step;
            let (from_eye, from_target) = if k == 0 {
                self.sway_at(self.sway_s)
            } else {
                (self.aims[k - 1].eye, self.aims[k - 1].target)
            };
            let s = smooth(into / self.turn_s);
            let to = self.aims[k];
            (
                from_eye.add(&to.eye.sub(&from_eye).scale(s)),
                from_target.add(&to.target.sub(&from_target).scale(s)),
            )
        };
        let eye = eye.add(&shake);
        let roll = (1.2 * (TAU * 0.6 * t + self.phases[3]).sin()).to_radians();
        (look_at(&eye, &target.add(&aim_shake), roll), eye)
    }
}

/// A mark put down.
struct Mark {
    end: usize,
    frame: usize,
    landing: Option<Landing>,
    anchor: Option<u32>,
    /// Where the true line of sight meets the true table (room axes), how
    /// far along the line that is (metres), and the sine of the angle at
    /// which the line comes down to the table.
    truth: Vec3,
    true_distance: f64,
    descent: f64,
}

/// A pair of marks: the second's index, and the length between their
/// anchors right after it was put down and a second and a half later (the
/// tracker's units; NaN where the session ended first).
struct Pair {
    second: usize,
    length: f64,
    later: f64,
}

struct Outcome {
    marks: Vec<Mark>,
    pairs: Vec<Pair>,
    /// The frame at which the aiming begins.
    aiming: usize,
    /// Per frame: the tracker's camera centre, the true one (tracker's
    /// world axes, metres), the true orientation, and the time (seconds).
    estimates: Vec<Vec3>,
    truth: Vec<Vec3>,
    rotations: Vec<Mat3>,
    times: Vec<f64>,
    /// Frames at which the world, or the part of the map the tracker stood
    /// on (`true`), was made larger or smaller, and by what.
    applied: Vec<(usize, f64, bool)>,
    /// Stretches compared: frame, metres per unit, agreement.
    stretches: Vec<(usize, f64, f64)>,
    r0: Mat3,
    /// How far below the camera's start the table top is (metres).
    drop: f64,
    tracker: Tracker6DoF,
}

fn run(seed: u64, setup: &Setup) -> Outcome {
    let room = Room::new(setup);
    let hand = Hand::new(&room, seed, setup);
    let (r0, c0) = hand.pose(0.0);
    let to_world = |p: &Vec3| r0.transpose().mul_vec(&p.sub(&c0));
    let scene = Scene::of_things(seed, &room.things(seed, setup));
    let pose = |t_ms: f64| {
        let (r, c) = hand.pose(t_ms / 1000.0);
        (r0.transpose().mul(&r), to_world(&c))
    };
    let up = r0.transpose().mul_vec(&Vec3::new(0.0, -1.0, 0.0));
    let intrinsics = Intrinsics::with_field_of_view(WIDTH, HEIGHT, setup.fov);
    let mut noise = Rng::new(4321 + seed);
    let mut sensor_noise = Rng::new(77 + seed);
    let mut accel_noise = Rng::new(91 + seed);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    if (setup.assumed_fov - 70.0).abs() > 1e-9 {
        assert!(tracker.set_field_of_view(setup.assumed_fov));
    }
    let gyro = GyroModel::iphone();
    assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));
    let accel = AccelModel {
        lever: setup.lever,
        ..AccelModel::iphone()
    };

    let orientation = |t_ms: f64| pose(t_ms).0;
    let mut next_rate_ms = -200.0;
    let mut next_tilt_ms = -50.0;
    let mut next_accel_ms = -200.0;
    let frames = (hand.seconds() * 1000.0 / FRAME_MS) as usize;
    let mark_frames: Vec<usize> = (0..hand.aims.len())
        .map(|k| (hand.mark_at(k) * 1000.0 / FRAME_MS).round() as usize)
        .collect();
    let mut outcome = Outcome {
        marks: Vec::new(),
        pairs: Vec::new(),
        aiming: (hand.sway_s * 1000.0 / FRAME_MS).ceil() as usize,
        estimates: Vec::new(),
        truth: Vec::new(),
        rotations: Vec::new(),
        times: Vec::new(),
        applied: Vec::new(),
        stretches: Vec::new(),
        r0,
        drop: room.drop,
        tracker: Tracker6DoF::new(WIDTH, HEIGHT),
    };
    let mut last_stretch = (0.0f32, 0.0f32);
    // Pairs to read again later: the pair's index, the frame to read at, and
    // the two anchors.
    let mut to_read: Vec<(usize, usize, u32, u32)> = Vec::new();
    for i in 0..frames {
        let shown_ms = i as f64 * FRAME_MS;
        let (rotation, centre) = pose(shown_ms);
        outcome.rotations.push(rotation);
        outcome.times.push(shown_ms / 1000.0);
        // The scene is in room axes: drawn from the room pose.
        let (r_room, eye_room) = hand.pose(shown_ms / 1000.0);
        let seen = scene.without(&|p: &Vec3| room.hidden(&eye_room, p));
        let frame = render(
            &seen,
            &intrinsics,
            WIDTH as usize,
            HEIGHT as usize,
            &r_room,
            &eye_room,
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
                acceleration_reading(&pose, next_accel_ms, &up, &accel, &mut accel_noise);
            tracker.push_acceleration(next_accel_ms, linear, with_gravity, 0.0);
            next_accel_ms += 1000.0 / 60.0;
        }
        let estimate = tracker
            .process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
            .expect("a pose for every frame");
        let report = tracker.frame_report();
        if (report.metres_stretch, report.metres_agreement) != last_stretch {
            last_stretch = (report.metres_stretch, report.metres_agreement);
            if report.metres_stretch != 0.0 {
                outcome.stretches.push((
                    i,
                    report.metres_stretch as f64,
                    report.metres_agreement as f64,
                ));
            }
        }
        if report.metres_applied != 0.0 {
            outcome
                .applied
                .push((i, report.metres_applied as f64, report.metres_again));
        }
        let t = estimate.translation;
        outcome
            .estimates
            .push(Vec3::new(t[0] as f64, t[1] as f64, t[2] as f64));
        outcome.truth.push(centre);

        if let Some(k) = mark_frames.iter().position(|&f| f == i) {
            let aim = hand.aims[k];
            let landing = tracker.landing_at(WIDTH as f64 / 2.0, HEIGHT as f64 / 2.0);
            let anchor = landing.and_then(|l| tracker.place_anchor(l.position));
            // The true line of sight through the middle of the picture.
            let ahead = r_room.mul_vec(&Vec3::new(0.0, 0.0, 1.0));
            let along = (room.drop - eye_room.y) / ahead.y;
            outcome.marks.push(Mark {
                end: aim.end,
                frame: i,
                landing,
                anchor,
                truth: eye_room.add(&ahead.scale(along)),
                true_distance: along,
                descent: ahead.y,
            });
            if k % 2 == 1 {
                if let (Some(a), Some(b)) = (outcome.marks[k - 1].anchor, outcome.marks[k].anchor) {
                    to_read.push((outcome.pairs.len(), i + 45, a, b));
                    outcome.pairs.push(Pair {
                        second: k,
                        length: apart(&tracker, a, b),
                        later: f64::NAN,
                    });
                }
            }
        }
        for &(pair, at, a, b) in &to_read {
            if i == at {
                outcome.pairs[pair].later = apart(&tracker, a, b);
            }
        }
    }
    outcome.tracker = tracker;
    outcome
}

/// How far apart two anchors are, as the tape reads them.
fn apart(tracker: &Tracker6DoF, a: u32, b: u32) -> f64 {
    let (pa, _, _) = tracker.anchor(a).expect("an anchor");
    let (pb, _, _) = tracker.anchor(b).expect("an anchor");
    pa.sub(&pb).norm()
}

/// The tracker's units per metre over frames `from..to`: how far it says the
/// camera moved about its middle place against how far it did.
fn units_per_metre(o: &Outcome, from: usize, to: usize) -> f64 {
    let to = to.min(o.truth.len());
    if to <= from + 2 {
        return f64::NAN;
    }
    let n = (to - from) as f64;
    let middle = |v: &[Vec3]| {
        v[from..to]
            .iter()
            .fold(Vec3::zero(), |s, p| s.add(p))
            .scale(1.0 / n)
    };
    let (me, mt) = (middle(&o.estimates), middle(&o.truth));
    let (mut both, mut truth) = (0.0, 0.0);
    for i in from..to {
        let e = o.estimates[i].sub(&me);
        let t = o.truth[i].sub(&mt);
        both += e.dot(&t);
        truth += t.dot(&t);
    }
    both / truth
}

fn mean_sd(values: &[f64]) -> (f64, f64) {
    let values: Vec<f64> = values.iter().copied().filter(|v| v.is_finite()).collect();
    let n = values.len() as f64;
    if n == 0.0 {
        return (f64::NAN, f64::NAN);
    }
    let mean = values.iter().sum::<f64>() / n;
    let var = values.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / (n - 1.0).max(1.0);
    (mean, var.sqrt())
}

/// `values` less the quadratic in `times` that fits them best.
fn detrended(times: &[f64], values: &[Vec3]) -> Vec<Vec3> {
    let n = times.len();
    let t0 = times[0];
    let mut m = [[0.0f64; 3]; 3];
    let mut b = [[0.0f64; 3]; 3];
    for i in 0..n {
        let t = times[i] - t0;
        let basis = [1.0, t, t * t];
        let v = [values[i].x, values[i].y, values[i].z];
        for r in 0..3 {
            for c in 0..3 {
                m[r][c] += basis[r] * basis[c];
            }
            for k in 0..3 {
                b[k][r] += basis[r] * v[k];
            }
        }
    }
    let det3 = |a: [[f64; 3]; 3]| {
        a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1])
            - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
            + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])
    };
    let d = det3(m);
    // Cramer's rule, for each of the three coordinates.
    let solve = |rhs: [f64; 3]| {
        let column = |c: usize| {
            let mut a = m;
            for r in 0..3 {
                a[r][c] = rhs[r];
            }
            det3(a) / d
        };
        [column(0), column(1), column(2)]
    };
    let coefficients: Vec<[f64; 3]> = (0..3).map(|k| solve(b[k])).collect();
    (0..n)
        .map(|i| {
            let t = times[i] - t0;
            let fit = |k: usize| {
                let c = coefficients[k];
                c[0] + c[1] * t + c[2] * t * t
            };
            Vec3::new(
                values[i].x - fit(0),
                values[i].y - fit(1),
                values[i].z - fit(2),
            )
        })
        .collect()
}

/// How far the camera travelled in frames `from..to` (rms, once the
/// quadratic in time is taken out), and how far it turned from its middle
/// orientation at most (degrees), by the truth.
fn travel_and_turn(o: &Outcome, from: usize, to: usize) -> (f64, f64) {
    let camera = detrended(&o.times[from..to], &o.truth[from..to]);
    let travel = (camera.iter().map(|c| c.dot(c)).sum::<f64>() / camera.len() as f64).sqrt();
    let middle = o.rotations[from + (to - from) / 2];
    let mut turned: f64 = 0.0;
    for r in &o.rotations[from..to] {
        let d = middle.transpose().mul(r);
        let c = ((d.get(0, 0) + d.get(1, 1) + d.get(2, 2) - 1.0) / 2.0).clamp(-1.0, 1.0);
        turned = turned.max(c.acos().to_degrees());
    }
    (travel, turned)
}

/// What a session came to.
struct Summary {
    /// Each pair's length against the true one: at the true scale (the
    /// tape's geometry alone), and in the engine's metres where it was in
    /// metres.
    geometry: Vec<f64>,
    engine: Vec<f64>,
    /// The true units per metre once the world was put in metres.
    first: Option<f64>,
    /// Each time a part was measured again: the true units per metre
    /// before and after, the factor, and whether that was while aiming.
    again: Vec<(f64, f64, f64, bool)>,
    /// What each mark landed on, and how far above the table that is
    /// (metres, along the line of sight's descent).
    landed: Vec<(&'static str, f64)>,
    /// Pairs whose two marks landed on one surface, and pairs in all.
    on_one_surface: usize,
}

fn summarise(o: &Outcome, verbose: bool) -> Summary {
    let n = o.truth.len();
    // Stretches of the session at one scale: between the frames at which
    // the world was made larger or smaller (the pose of such a frame is in
    // the new units already).
    let mut bounds: Vec<usize> = vec![0];
    bounds.extend(o.applied.iter().map(|a| a.0));
    bounds.push(n);
    let segments: Vec<(usize, usize, f64)> = bounds
        .windows(2)
        .map(|w| (w[0], w[1], units_per_metre(o, w[0] + 2, w[1])))
        .collect();
    let u_at = |frame: usize| {
        segments
            .iter()
            .find(|(a, b, _)| frame >= *a && frame < *b)
            .map_or(f64::NAN, |s| s.2)
    };
    println!(
        "  {} mapped, units {}; true units per metre: {}",
        o.tracker.map_point_count(),
        o.tracker.units().name(),
        segments
            .iter()
            .enumerate()
            .map(|(k, (a, b, u))| format!(
                "{:.1}-{:.1} s {:.4}{}",
                *a as f64 * FRAME_MS / 1000.0,
                *b as f64 * FRAME_MS / 1000.0,
                u,
                if k > 0 {
                    let (_, f, again) = o.applied[k - 1];
                    format!(" (x{f:.4}{})", if again { " again" } else { "" })
                } else {
                    String::new()
                }
            ))
            .collect::<Vec<_>>()
            .join(", ")
    );
    if verbose {
        for &(frame, per_unit, agreement) in &o.stretches {
            let to = frame + 1;
            let from = to.saturating_sub(60);
            if from == 0 {
                continue;
            }
            let (travel, turned) = travel_and_turn(o, from, to);
            let tracked = detrended(&o.times[from..to], &o.estimates[from..to]);
            let tracked =
                (tracked.iter().map(|c| c.dot(c)).sum::<f64>() / tracked.len() as f64).sqrt();
            println!(
                "    stretch at {:.1} s{}: agreement {agreement:+.3}, metres per unit {:.4} = x{:.3} the truth; the camera travelled {:.1} mm (the tracker: {:.1} milli-units) and turned {turned:.0} degrees",
                frame as f64 * FRAME_MS / 1000.0,
                if frame >= o.aiming { " (aiming)" } else { "" },
                per_unit.abs(),
                per_unit.abs() * u_at(frame.saturating_sub(1)),
                travel * 1000.0,
                tracked * 1000.0,
            );
        }
    }
    let up = o.r0.transpose().mul_vec(&Vec3::new(0.0, -1.0, 0.0));
    let last = n - 1;
    for s in o.tracker.surfaces() {
        let tilt = s.normal.dot(&up).abs().clamp(-1.0, 1.0).acos().to_degrees();
        let u = u_at(last);
        let height = s.centre.sub(&o.estimates[last]).dot(&up) / u;
        let table = o.truth[last].scale(-1.0).dot(&up) - o.drop;
        println!(
            "    surface {} {}{} on {} points, {:.2} cm thick, tilted {tilt:.2} degrees, its middle {:+.2} cm above the table",
            s.id,
            if s.upright { "upright" } else { "level" },
            if s.floor { " floor" } else { "" },
            s.points,
            s.thickness / u * 100.0,
            (height - table) * 100.0
        );
    }
    let mut landed = Vec::new();
    for m in &o.marks {
        let u = u_at(m.frame);
        let (kind, along, surface) = match &m.landing {
            Some(l) => (
                l.kind,
                l.distance / u - m.true_distance,
                l.surface.map_or(-1, |s| s as i64),
            ),
            None => ("nothing", f64::NAN, -1),
        };
        let above = -along * m.descent;
        landed.push((kind, above));
        if verbose {
            println!(
                "    mark at end {} at {:.1} s: {kind} {surface}, {:+.2} cm along the line of sight ({:.1} cm, coming down at {:.0} degrees), {:+.2} cm above the table",
                m.end,
                m.frame as f64 * FRAME_MS / 1000.0,
                along * 100.0,
                m.true_distance * 100.0,
                m.descent.asin().to_degrees(),
                above * 100.0
            );
        }
    }
    let in_metres = |frame: usize| o.applied.iter().any(|a| a.0 <= frame);
    let (mut geometry, mut engine) = (Vec::new(), Vec::new());
    let mut on_one_surface = 0;
    for pair in &o.pairs {
        let (a, b) = (&o.marks[pair.second - 1], &o.marks[pair.second]);
        let truth = a.truth.sub(&b.truth).norm();
        let ratio = pair.length / u_at(b.frame) / truth;
        let in_engine = if in_metres(b.frame) {
            pair.length / truth
        } else {
            f64::NAN
        };
        let surfaces = (
            a.landing.and_then(|l| l.surface),
            b.landing.and_then(|l| l.surface),
        );
        let one = surfaces.0.is_some() && surfaces.0 == surfaces.1;
        on_one_surface += one as usize;
        println!(
            "    pair {} at {:.1} s: {} / {}{} -> x{ratio:.3} at the true scale; {:.1} cm in the engine's metres for {:.1} (x{in_engine:.3}), x{:.3} a second and a half later",
            pair.second / 2,
            b.frame as f64 * FRAME_MS / 1000.0,
            a.landing.map_or("nothing", |l| l.kind),
            b.landing.map_or("nothing", |l| l.kind),
            if one { "" } else { " (not one surface)" },
            pair.length * 100.0,
            truth * 100.0,
            pair.later / truth
        );
        geometry.push(ratio);
        engine.push(in_engine);
    }
    let again = o
        .applied
        .iter()
        .enumerate()
        .filter(|(_, a)| a.2)
        .map(|(k, a)| (segments[k].2, segments[k + 1].2, a.1, a.0 >= o.aiming))
        .collect();
    Summary {
        geometry,
        engine,
        first: (segments.len() > 1).then(|| segments[1].2),
        again,
        landed,
        on_one_surface,
    }
}

fn spread(values: &[f64]) -> f64 {
    let values: Vec<f64> = values.iter().copied().filter(|v| v.is_finite()).collect();
    if values.is_empty() {
        return f64::NAN;
    }
    let most = values.iter().cloned().fold(f64::MIN, f64::max);
    let least = values.iter().cloned().fold(f64::MAX, f64::min);
    most / least - 1.0
}

#[test]
#[ignore]
fn report() {
    let seeds: Vec<u64> = env_list("QUAR_SEEDS", "1,2,3,4,5,6")
        .iter()
        .map(|s| *s as u64)
        .collect();
    let verbose = env_f("QUAR_VERBOSE", 0.0) > 0.5;
    let setup = Setup::from_env();
    println!("{setup:?}");
    let (mut geometry, mut engine) = (Vec::new(), Vec::new());
    let (mut session_spreads, mut engine_spreads) = (Vec::new(), Vec::new());
    let mut firsts = Vec::new();
    let mut agains = Vec::new();
    let mut kinds: BTreeMap<&'static str, Vec<f64>> = BTreeMap::new();
    let (mut on_one, mut pairs) = (0, 0);
    for &seed in &seeds {
        println!("seed {seed}:");
        let o = run(seed, &setup);
        let s = summarise(&o, verbose);
        println!(
            "  seed {seed}: at the true scale x{:.3}, spread {:.1}%; in the engine's metres x{:.3}, spread {:.1}%; measured again {} times ({} while aiming)",
            mean_sd(&s.geometry).0,
            spread(&s.geometry) * 100.0,
            mean_sd(&s.engine).0,
            spread(&s.engine) * 100.0,
            s.again.len(),
            s.again.iter().filter(|a| a.3).count()
        );
        session_spreads.push(spread(&s.geometry));
        engine_spreads.push(spread(&s.engine));
        geometry.extend(s.geometry.iter().copied());
        engine.extend(s.engine.iter().copied());
        firsts.extend(s.first);
        agains.extend(s.again.iter().copied());
        for (kind, above) in s.landed {
            kinds.entry(kind).or_default().push(above);
        }
        on_one += s.on_one_surface;
        pairs += o.pairs.len();
    }
    let (gm, gs) = mean_sd(&geometry);
    let (em, es) = mean_sd(&engine);
    let (fm, fs) = mean_sd(&firsts);
    println!("SUMMARY over {} sessions, {pairs} pairs", seeds.len());
    println!(
        "  at the true scale (the tape's geometry alone): x{gm:.3} +- {gs:.3}; spread within a session {:.1}% typically, {:.1}% at most",
        mean_sd(&session_spreads).0 * 100.0,
        session_spreads.iter().cloned().fold(0.0, f64::max) * 100.0
    );
    println!(
        "  in the engine's metres: x{em:.3} +- {es:.3}; spread within a session {:.1}% typically, {:.1}% at most",
        mean_sd(&engine_spreads).0 * 100.0,
        engine_spreads.iter().cloned().fold(0.0, f64::max) * 100.0
    );
    println!(
        "  put in metres in {} sessions: true units per metre x{fm:.3} +- {fs:.3}",
        firsts.len()
    );
    println!(
        "  measured again {} times, {} of them while aiming: {}",
        agains.len(),
        agains.iter().filter(|a| a.3).count(),
        agains
            .iter()
            .map(|(before, after, f, _)| format!("{before:.3} -> {after:.3} (x{f:.3})"))
            .collect::<Vec<_>>()
            .join(", ")
    );
    println!("  pairs with both ends on one surface: {on_one} of {pairs}");
    for (kind, above) in &kinds {
        let cm: Vec<f64> = above.iter().map(|x| x * 100.0).collect();
        let (m, s) = mean_sd(&cm);
        println!(
            "  landed on {kind}: {} marks, {m:+.2} +- {s:.2} cm above the table",
            cm.len()
        );
    }
}

/// Marking the two ends of a sheet again and again turns the phone to and
/// fro, and its accelerometer swings about the camera with it. That must
/// not make the world larger or smaller between marks: the world is put in
/// metres while the phone is swayed, then never measured again while it is
/// aimed, and the same sheet reads the same each time. From one spot, and
/// from places a few centimetres apart; before `metres::AGAIN_TRAVEL`, the
/// part was measured again while aiming in both sessions of the second kind
/// below (seed 5 once, seed 8 twice). Each session is a test of its own, so
/// that they run side by side: one takes two to three minutes unoptimised.
fn marking_again_and_again_keeps_the_worlds_size(seed: u64, one_spot: bool) {
    let setup = Setup {
        one_spot,
        ..Setup::busy()
    };
    let o = run(seed, &setup);
    let measured = o.applied.iter().find(|a| !a.2);
    assert!(
        measured.is_some_and(|a| a.0 < o.aiming),
        "seed {seed}: the sway did not put the world in metres ({:?})",
        o.applied
    );
    assert_eq!(
        o.tracker.metres_measured_again(),
        0,
        "seed {seed}: measured again while marking ({:?})",
        o.applied
    );
    assert_eq!(
        o.pairs.len(),
        setup.pairs,
        "seed {seed}: a mark found nothing"
    );
    // Each length against the true distance between where its two lines of
    // sight meet the table (the hand aims a little differently each time).
    let read: Vec<f64> = o
        .pairs
        .iter()
        .map(|p| {
            let (a, b) = (&o.marks[p.second - 1], &o.marks[p.second]);
            p.length / a.truth.sub(&b.truth).norm()
        })
        .collect();
    assert!(
        spread(&read) < 0.03,
        "seed {seed}: the sheet read {:?} times its length",
        read
    );
    for pair in &o.pairs {
        assert!(
            (pair.later / pair.length - 1.0).abs() < 1e-6,
            "seed {seed}: a pair read {} m, then {} m",
            pair.length,
            pair.later
        );
    }
}

#[test]
fn marking_from_one_spot_keeps_the_worlds_size_1() {
    marking_again_and_again_keeps_the_worlds_size(1, true);
}

#[test]
fn marking_from_one_spot_keeps_the_worlds_size_2() {
    marking_again_and_again_keeps_the_worlds_size(2, true);
}

#[test]
fn marking_from_places_apart_keeps_the_worlds_size_5() {
    marking_again_and_again_keeps_the_worlds_size(5, false);
}

#[test]
fn marking_from_places_apart_keeps_the_worlds_size_8() {
    marking_again_and_again_keeps_the_worlds_size(8, false);
}
