//! Real distances, from the accelerometer, all the time.
//!
//! One camera sees which way it travelled, and how far only as a share of
//! how far away things are. What is mapped keeps that measure from one
//! keyframe to the next; where little is mapped, or the picture is lost for
//! a moment, it slips (on walks round a room, recorded with a rig in a hand,
//! the size of the world wandered by a factor of two and more within
//! seconds). The accelerometer has no such trouble, but its word, added up,
//! wanders off within a second or two. So the two are kept in one reckoning
//! (a Kalman filter), from the first frame on. It holds seventeen numbers,
//! all told in the world's units:
//!
//! - the way the accelerometer has travelled since the keyframe (3), and
//!   its speed (3), in the world's axes;
//! - what it reads too much (3, in the camera's axes), what it reads
//!   because of gravity (3, in the world's), and where it sits from the
//!   camera (3, in the camera's): a phone turned about the wrist swings its
//!   accelerometer further than its camera, or less far;
//! - how many units a metre is;
//! - how far away the typical point seen from the keyframe is.
//!
//! Told in the world's units, and not in metres, all of it is linear in
//! those numbers while the size of a unit is still quite unknown: the
//! readings come in metres and are multiplied by the units a metre is, and
//! where the picture puts the camera is in units already. (Told in metres
//! it is not: the first guess of a unit then leaned on every later one, and
//! a camera held still, whose place trembles in the picture, said with each
//! tremble that a unit must be next to nothing.) How the camera is held is
//! taken as the gyroscope and the picture have it.
//!
//! Between two frames the readings carry it on. A frame placed by the map
//! says where the camera is from the keyframe (`saw_the_way`); one that
//! rests on two views alone says it as a share of the typical point's
//! distance (`saw_the_course`); one that only turned says that the camera
//! has not moved (`saw_no_way`). Each narrows all seventeen. What it gives
//! back: how large a unit is and how surely (`unit`), how far away the
//! typical point is when the map does not say (`depth`), and where the
//! camera is when the picture does not (`way`).

use std::collections::VecDeque;

use super::essential_pure::rotation_from_vector;
use super::gyro::{rotation_vector, KEEP_FOR_THE_SOLVER_MS};
use super::linalg::{Mat3, Vec3};

/// How much later than the motion it shows a frame is taken to be stamped,
/// in milliseconds, where the gyroscope has not said (an iPhone's frames
/// come 27 to 42 ms late).
pub const USUAL_DELAY_MS: f64 = 40.0;
/// The world is put in metres once a unit is known this well (as a share,
/// one standard deviation)...
const SURE: f64 = 0.05;
/// ...or, where it takes longer than so many seconds, less well by so much
/// with each second more, and at worst this well: a world whose size nothing
/// holds goes on slipping meanwhile.
const LONG_S: f64 = 10.0;
const LESS_SURE: f64 = 0.005;
const SURE_ENOUGH: f64 = 0.12;
/// Once it is, what is found to have slipped from metres is put right where
/// a unit is known this well, and is this far from a metre (a share) and
/// this many times as far as it could be out. (Known less well than that,
/// nothing is: a hand before the lens left it unsure by half, and it made the
/// world 6.6 times as large, a code of 14.5 cm reading 81. And unsure by a
/// fifth, with the phone hardly moved, it was wrong by two or three times.)
const AGAIN_SURE: f64 = 0.1;
const AGAIN_LEAST: f64 = 0.04;
const AGAIN_CLEAR: f64 = 1.0;

// Where each of the numbers held stands.
const WAY: usize = 0;
const SPEED: usize = 3;
const BIAS: usize = 6;
const GRAVITY: usize = 9;
const LEVER: usize = 12;
const METRE: usize = 15;
const DEPTH: usize = 16;
const N: usize = 17;

/// How strong gravity is (metres per second squared).
const G: f64 = 9.81;

// What is thought before anything is seen (metres and seconds, one standard
// deviation each). A hand moves the phone...
const FIRST_SPEED: f64 = 1.5;
/// ...and has moved it since the keyframe by who knows how much.
const FIRST_WAY: f64 = 1.0;
/// ...and what the first readings say of gravity is off by how it is being
/// pushed at that moment.
const FIRST_GRAVITY: f64 = 1.0;
const FIRST_BIAS: f64 = 0.1;
/// Where a phone's accelerometer may sit from its camera: across, along the
/// phone and through it.
const FIRST_LEVER: [f64; 3] = [0.05, 0.08, 0.02];
/// The typical point of a scene is about this far away, in metres...
const FIRST_DEPTH_M: f64 = 1.5;
/// ...give or take so many times as much.
const FIRST_METRE: f64 = 6.0;

// What each second adds to the doubt: the readings' own noise and what is
// wrong with how the phone is thought to be held...
const READINGS: f64 = 0.015;
/// ...a second without any readings...
const NO_READINGS: f64 = 2.0;
/// ...and how the bias and the world's idea of down wander.
const BIAS_WANDERS: f64 = 0.005;
const GRAVITY_WANDERS: f64 = 0.03;
/// What the phone did between two readings is only guessed, the more
/// roughly the more they differ, by this share of it...
const JUMP: f64 = 0.2;
/// ...and by as much as this where they differ by so many metres per second
/// squared or more: a hand trembles on from one reading to the next, a knock
/// or a footfall may be all of one of them.
const KNOCK: f64 = 0.6;
const KNOCKED: f64 = 10.0;

/// How far off a place the map gives may be: a share of the typical point's
/// distance, and a share of the way since the keyframe.
const PLACES: f64 = 0.002;
const WAYS: f64 = 0.02;
/// How many times further off a place that rests on two views alone is...
const TWO_VIEWS: f64 = 1.5;
/// ...and how far a camera that seems only to have turned may have moved, as
/// a share of the typical point's distance.
const TURNED: f64 = 0.01;
/// The map's own word on the typical point's distance (a share).
const MAPPED_DEPTH: f64 = 0.2;
/// The typical point in view is another one at each keyframe: by what share
/// its distance may differ...
const NEW_DEPTH: f64 = 0.1;
/// ...and by what more where every point followed is a new one, in
/// proportion where some are. (A phone swung over the edge of a book looked
/// at the floor from one keyframe to the next, two to five times as far
/// away. Held to a tenth, the reckoning read the slower picture as a slower
/// phone, and all that was mapped from there on came out at 0.38 of its
/// size. Between 1 and 4 it makes no odds; at half as much the size slipped
/// still.)
const ANOTHER_VIEW: f64 = 1.0;

/// What is mapped first after everything was lost from view has its size from
/// the way travelled in a moment: it may be off by this share.
const AFRESH: f64 = 0.05;

/// A sight this many standard deviations off is not believed.
const GATE: f64 = 5.0;
/// So many in a row that rest on `FIRM_POINTS` mapped points or more, and it
/// is the reckoning that is wrong: it begins again...
const REFUSED_FIRM: u32 = 8;
const FIRM_POINTS: u32 = 20;
/// ...or so many of any others.
const REFUSED: u32 = 40;
/// How many sights their fit is judged over.
const FITS_OVER: f64 = 60.0;

/// The readings point up or down plainly where so much of them (a share) goes
/// the way the orientation sensor has gravity.
const PLAINLY: f64 = 0.8;

/// It has found its feet after so many seconds, once a unit is known this
/// well (a share).
const FEET_S: f64 = 2.0;
const FEET_SURE: f64 = 0.15;
/// Where the camera is by the readings alone is of use while it is known
/// this well (metres).
const WAY_SURE_M: f64 = 0.15;
/// Without a sight for so many seconds, it is not...
const BRIDGE_S: f64 = 1.5;
/// ...and after so many, how fast it goes is anybody's guess: until then it
/// says better how large what comes into view is than a new beginning does.
const SPEED_LOST_S: f64 = 3.0;
/// Nobody carries a phone faster than this and looks through it (metres per
/// second).
const FASTEST: f64 = 3.0;
/// How strong gravity is helps once a unit is known this well: before, the
/// reckoning may have it pull any way at all.
const GRAVITY_FROM: f64 = 0.3;
const GRAVITY_SURE: f64 = 0.1;

/// No phone's accelerometer reads more than this (eight times gravity, in
/// metres per second squared): what says so is a fault, and how the phone was
/// pushed at that moment is not known. A step with the phone in the hand
/// reads up to five.
const HARDEST: f64 = 80.0;
/// Readings further apart than this leave a hole (milliseconds).
const HOLE_MS: f64 = 100.0;
/// So many in a row with no hole between them, and they are coming.
const NEAR_READINGS: usize = 4;
/// How far back they are of use here. (They are kept for as long as the
/// gyroscope's: the solver may be told of them later.)
const KEEP_MS: f64 = 1000.0;
/// Pushed less than this (metres per second squared, over the last second or
/// so) the phone is not being moved: an iPhone held still reads 0.02 to 0.03
/// on each axis.
const STILL: f64 = 0.15;
/// Pushed less than this, once the world is in metres, it says no more of how
/// long one is: a phone aimed here and there reads 0.4, a phone swayed or
/// walked with 1 to 3, and what little it moves is less than its place in
/// the picture is off by.
const PUSHED: f64 = 0.6;

const AXES: [Vec3; 3] = [
    Vec3 {
        x: 1.0,
        y: 0.0,
        z: 0.0,
    },
    Vec3 {
        x: 0.0,
        y: 1.0,
        z: 0.0,
    },
    Vec3 {
        x: 0.0,
        y: 0.0,
        z: 1.0,
    },
];

/// What the world's units are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Units {
    /// The tracker's own: the typical scene point is `scale` units away.
    Assumed,
    /// Metres, measured with the accelerometer.
    Metres,
}

impl Units {
    pub fn name(&self) -> &'static str {
        match self {
            Units::Assumed => "assumed",
            Units::Metres => "metres",
        }
    }
}

/// What the measure is waiting for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Waiting {
    /// Nothing: it is measuring, or the measure is taken.
    Nothing,
    /// The accelerometer's readings: none have come, or they come more than
    /// a tenth of a second apart.
    Readings,
    /// Frames come without the time they were captured.
    Times,
    /// The phone has to move (side to side, say): nothing is mapped yet, or
    /// it is held still.
    Motion,
    /// The tracker's pose is held back or lost.
    Tracking,
}

impl Waiting {
    pub fn name(&self) -> &'static str {
        match self {
            Waiting::Nothing => "",
            Waiting::Readings => "readings",
            Waiting::Times => "times",
            Waiting::Motion => "motion",
            Waiting::Tracking => "tracking",
        }
    }
}

/// How the numbers held become others: each new one as a sum of the old.
type Change = [[f64; N]; N];

/// They stay as they are.
const SAME: Change = {
    let mut same = [[0.0; N]; N];
    let mut k = 0;
    while k < N {
        same[k][k] = 1.0;
        k += 1;
    }
    same
};

/// The numbers held, and how they are doubted together.
#[derive(Clone)]
struct Held {
    x: [f64; N],
    p: [[f64; N]; N],
}

/// The reckoning (see the module's documentation).
pub struct Metres {
    /// Time (milliseconds) and what the accelerometer felt, in the camera's
    /// axes, with the sign the readings came with.
    readings: VecDeque<(f64, Vec3)>,
    /// The readings come without gravity in them.
    without_gravity: bool,
    screen_angle: f64,
    /// The readings' sign: 1 as the standard has it, -1 as WebKit, 0 while
    /// it is not known.
    sign: f64,
    /// Whether that is certain: gravity points the way the orientation
    /// sensor has it, or the world has been put in metres with it.
    sign_proven: bool,
    /// The moment the reckoning stands at (by the readings' clock), and the
    /// camera's orientation then.
    at: Option<(f64, Mat3)>,
    held: Held,
    /// How far off the sights are, squared, against what is allowed for (1
    /// were they as far off as that).
    fits: f64,
    /// Sights in a row that were not believed.
    refused: u32,
    /// How many units a metre is and how surely, when last known.
    metre_was: Option<(f64, f64)>,
    /// Seconds reckoned since it began, and since a sight was last believed.
    reckoned_s: f64,
    unseen_s: f64,
    /// How hard the phone is pushed, over the last second or so.
    pushed: f64,
    units: Units,
    /// The page has set a scale of its own since the world was in metres.
    told: bool,
    /// How far a unit of the part of the map the tracker stands on may be
    /// from a metre as a whole, squared (a share), and how far what is in
    /// view may have slipped from the rest of it since that was found.
    whole: f64,
    slipped: f64,
    /// Nothing seen before was in view when the last keyframe was made.
    afresh: bool,
}

impl Default for Metres {
    fn default() -> Self {
        Self::new()
    }
}

impl Metres {
    pub fn new() -> Self {
        Self {
            readings: VecDeque::new(),
            without_gravity: false,
            screen_angle: 0.0,
            sign: 0.0,
            sign_proven: false,
            at: None,
            held: Held {
                x: [0.0; N],
                p: [[0.0; N]; N],
            },
            fits: 1.0,
            refused: 0,
            metre_was: None,
            reckoned_s: 0.0,
            unseen_s: 0.0,
            pushed: 0.0,
            units: Units::Assumed,
            told: false,
            whole: f64::INFINITY,
            slipped: 0.0,
            afresh: false,
        }
    }

    /// A new world, in units of its own. The readings, and their sign, are
    /// the device's: they stay.
    pub fn reset(&mut self) {
        self.units = Units::Assumed;
        self.told = false;
        self.forget();
    }

    /// The world's units may be anything from here on.
    pub fn forget(&mut self) {
        self.metre_was = None;
        self.begin_again();
        (self.whole, self.slipped) = (f64::INFINITY, 0.0);
    }

    /// The world is in metres by somebody else's word, and to be kept there
    /// from here on: a unit is one, give or take a tenth. (While the solver
    /// led, nothing held this reckoning to the world, and it wandered off:
    /// left with its own word, it once made a walk eight times longer the
    /// moment the solver had lost its way.)
    pub fn is_left_in_metres(&mut self) {
        self.metre_was = Some((1.0, 0.1));
        self.begin_again();
    }

    /// A part of the map begins: its units are those of the reckoning, if
    /// that has once found its feet, and otherwise anybody's guess.
    pub fn a_part_begins(&mut self) {
        self.whole = if self.metre_was.is_some() {
            0.0
        } else {
            f64::INFINITY
        };
    }

    /// The reckoning begins again; how large a unit was is remembered.
    fn begin_again(&mut self) {
        self.at = None;
        self.reckoned_s = 0.0;
        self.fits = 1.0;
        self.refused = 0;
    }

    /// The same, from the frame it stands at.
    fn begin_here(&mut self) {
        if let Some((at, rotation)) = self.at {
            let depth = self.held.x[DEPTH];
            self.begin_again();
            self.start(at, &rotation, depth, None);
        }
    }

    /// Add a reading as the browser gave it: the event's time in
    /// milliseconds, `acceleration` and `accelerationIncludingGravity` (x,
    /// y, z in metres per second squared; not numbers where the browser
    /// gives none), and the screen's angle in degrees. The one with gravity
    /// in it is used where there is one.
    pub fn push(
        &mut self,
        t_ms: f64,
        linear: [f64; 3],
        with_gravity: [f64; 3],
        screen_angle_deg: f64,
    ) {
        let without_gravity = !with_gravity.iter().all(|v| v.is_finite());
        let [x, y, z] = if without_gravity {
            linear
        } else {
            with_gravity
        };
        let mut felt = camera_axes(&Vec3::new(x, y, z), screen_angle_deg.to_radians());
        if !(t_ms + felt.norm()).is_finite() {
            return;
        }
        if felt.norm() > HARDEST {
            // How it was pushed here nobody knows.
            felt = felt.scale(f64::NAN);
        }
        if (without_gravity, screen_angle_deg) != (self.without_gravity, self.screen_angle) {
            // Readings of another kind, or the camera's axes have turned
            // about the device's.
            (self.without_gravity, self.screen_angle) = (without_gravity, screen_angle_deg);
            self.readings.clear();
            self.begin_again();
        }
        // Readings must arrive in order; a stray earlier one is dropped, and
        // one earlier than everything kept is by another clock.
        if let Some(last) = self.readings.back() {
            if t_ms <= last.0 {
                if t_ms > last.0 - KEEP_MS {
                    return;
                }
                self.readings.clear();
                self.begin_again();
            }
        }
        self.readings.push_back((t_ms, felt));
        while self
            .readings
            .front()
            .is_some_and(|r| r.0 < t_ms - KEEP_FOR_THE_SOLVER_MS)
        {
            self.readings.pop_front();
        }
    }

    /// What was felt after the moment `after_ms` (by the sensor's clock), in
    /// the camera's axes; nothing while it is not known which way its
    /// numbers are counted.
    pub fn felt_since(&self, after_ms: f64) -> Option<Vec<(f64, Vec3)>> {
        let new = self.readings.iter().filter(|r| r.0 > after_ms);
        let felt = new.map(|r| (r.0, r.1.scale(self.sign))).collect();
        (self.sign != 0.0).then_some(felt)
    }

    /// Which way the readings are taken to be counted (`sign`).
    pub fn counted(&self) -> f64 {
        self.sign
    }

    /// What was felt at a moment, between the readings before and after it.
    fn felt_at(&self, t_ms: f64) -> Option<Vec3> {
        let after = self.readings.partition_point(|r| r.0 < t_ms);
        let before = self.readings.get(after.checked_sub(1)?)?;
        let Some(next) = self.readings.get(after) else {
            // The next has not come yet.
            return (t_ms - before.0 <= HOLE_MS / 2.0 && before.1.x.is_finite())
                .then_some(before.1.scale(self.sign));
        };
        if next.0 - before.0 > HOLE_MS {
            return None;
        }
        let share = (t_ms - before.0) / (next.0 - before.0);
        let felt = before.1.scale(1.0 - share).add(&next.1.scale(share));
        felt.x.is_finite().then(|| felt.scale(self.sign))
    }

    /// Carry the reckoning on to a frame: its time by the readings' clock,
    /// how the camera is held in it, how far away the scene is taken to be
    /// (for the beginning) and which way is up as the camera sees it, by the
    /// orientation sensor.
    pub fn carry_on(&mut self, to_ms: f64, rotation: &Mat3, depth: f64, up: Option<Vec3>) {
        let Some((from_ms, before)) = self.at.filter(|at| to_ms > at.0 && to_ms - at.0 <= KEEP_MS)
        else {
            self.begin_again();
            self.start(to_ms, rotation, depth, up);
            return;
        };
        let turn = rotation_vector(&before.transpose().mul(rotation));
        let mut from = from_ms;
        while from < to_ms {
            let next = self.readings.partition_point(|r| r.0 <= from);
            let to = self.readings.get(next).map_or(to_ms, |r| r.0.min(to_ms));
            let middle = 0.5 * (from + to);
            let share = (middle - from_ms) / (to_ms - from_ms);
            let held = before.mul(&rotation_from_vector(&turn.scale(share)));
            let jump = match (self.felt_at(from), self.felt_at(to)) {
                (Some(a), Some(b)) => b.sub(&a).norm(),
                _ => 0.0,
            };
            self.step((to - from) / 1000.0, &held, self.felt_at(middle), jump);
            from = to;
        }
        self.at = Some((to_ms, *rotation));
        self.reckoned_s += (to_ms - from_ms) / 1000.0;
        self.unseen_s += (to_ms - from_ms) / 1000.0;
        let x = &self.held.x;
        let speed = Vec3::new(x[SPEED], x[SPEED + 1], x[SPEED + 2]).norm();
        let runs_away = self.metre_was.is_some() && speed > FASTEST * self.metre();
        if self.unseen_s > SPEED_LOST_S || runs_away {
            self.begin_here();
        }
    }

    fn start(&mut self, to_ms: f64, rotation: &Mat3, depth: f64, up: Option<Vec3>) {
        let recent = self
            .readings
            .iter()
            .filter(|r| r.0 <= to_ms + 50.0 && r.0 > to_ms - 300.0 && r.1.x.is_finite());
        let (sum, count) = recent.fold((Vec3::zero(), 0), |(sum, n), r| (sum.add(&r.1), n + 1));
        if count < 5 {
            return;
        }
        let mean = sum.scale(1.0 / count as f64);
        if self.sign == 0.0 {
            // The standard has what holds the phone up in the readings: they
            // point up. Without the orientation sensor's word, a phone is
            // held with its top or its screen up.
            let guess = up.unwrap_or(Vec3::new(0.0, -1.0, -1.0));
            let along = mean.dot(&guess);
            self.sign = if along >= 0.0 { 1.0 } else { -1.0 };
            self.sign_proven = !self.without_gravity
                && up.is_some_and(|up| along.abs() > PLAINLY * mean.norm() * up.norm());
        }
        let (metre, doubt) = self.metre_was.map_or(
            (depth / FIRST_DEPTH_M, FIRST_METRE * depth / FIRST_DEPTH_M),
            |(metre, sure)| (metre, 1.5 * sure.max(0.03) * metre),
        );
        let down = if self.without_gravity {
            Vec3::zero()
        } else {
            rotation.mul_vec(&mean.normalize().scale(-G * self.sign))
        };
        let down = down.to_array();
        let size = metre * metre + doubt * doubt;
        let mut held = Held {
            x: [0.0; N],
            p: [[0.0; N]; N],
        };
        held.x[METRE] = metre;
        held.p[METRE][METRE] = doubt * doubt;
        for k in 0..3 {
            // Gravity is so many metres, however many units those are.
            held.x[GRAVITY + k] = down[k] * metre;
            for c in 0..3 {
                held.p[GRAVITY + k][GRAVITY + c] = down[k] * down[c] * doubt * doubt;
            }
            held.p[GRAVITY + k][METRE] = down[k] * doubt * doubt;
            held.p[METRE][GRAVITY + k] = down[k] * doubt * doubt;
            for (at, sigma) in [
                (WAY, FIRST_WAY),
                (GRAVITY, FIRST_GRAVITY),
                (SPEED, FIRST_SPEED),
                (BIAS, FIRST_BIAS),
                (LEVER, FIRST_LEVER[k]),
            ] {
                held.p[at + k][at + k] += sigma * sigma * size;
            }
        }
        held.x[DEPTH] = depth;
        held.p[DEPTH][DEPTH] = 0.01 * depth * depth;
        self.held = held;
        self.at = Some((to_ms, *rotation));
    }

    fn step(&mut self, dt: f64, held: &Mat3, felt: Option<Vec3>, jump: f64) {
        // What pushes it, axis by axis, as a row over the numbers held: the
        // reading times the units a metre is, less what it reads too much,
        // plus gravity.
        let mut pushes = [[0.0; N]; 3];
        if let Some(felt) = felt {
            let felt = held.mul_vec(&felt).to_array();
            for (k, push) in pushes.iter_mut().enumerate() {
                push[METRE] = felt[k];
                push[GRAVITY + k] = 1.0;
                for c in 0..3 {
                    push[BIAS + c] = -held.get(k, c);
                }
            }
        }
        // Where that takes the way and the speed.
        let mut moves = SAME;
        for (k, push) in pushes.iter().enumerate() {
            for c in BIAS..DEPTH {
                moves[WAY + k][c] = 0.5 * push[c] * dt * dt;
                moves[SPEED + k][c] = push[c] * dt;
            }
            moves[WAY + k][SPEED + k] = dt;
        }
        self.change(&moves);
        let metre = self.metre();
        let push: f64 = pushes
            .iter()
            .map(|push| {
                let push: f64 = (0..N).map(|c| push[c] * self.held.x[c]).sum();
                push * push
            })
            .sum();
        self.pushed += (push.sqrt() / metre - self.pushed) * dt.min(1.0);
        let noise = if felt.is_some() {
            READINGS
        } else {
            NO_READINGS
        };
        let guessed = jump * (JUMP + (KNOCK - JUMP) * (jump / KNOCKED).min(1.0));
        let q = metre * metre * (noise * noise + guessed * guessed * dt) * dt;
        let p = &mut self.held.p;
        for k in 0..3 {
            p[SPEED + k][SPEED + k] += q;
            p[WAY + k][WAY + k] += q * dt * dt / 3.0;
            p[WAY + k][SPEED + k] += q * dt / 2.0;
            p[SPEED + k][WAY + k] += q * dt / 2.0;
            p[BIAS + k][BIAS + k] += (BIAS_WANDERS * metre).powi(2) * dt;
            if !self.without_gravity {
                p[GRAVITY + k][GRAVITY + k] += (GRAVITY_WANDERS * metre).powi(2) * dt;
            }
        }
    }

    /// Units in a metre, never quite none.
    fn metre(&self) -> f64 {
        self.held.x[METRE].max(0.1 * self.sigma(METRE)).max(1e-6)
    }

    fn sigma(&self, k: usize) -> f64 {
        self.held.p[k][k].max(0.0).sqrt()
    }

    fn says(&self, h: &[f64; N]) -> f64 {
        (0..N).map(|k| h[k] * self.held.x[k]).sum()
    }

    /// One sight: `h` of the numbers held was seen to be `z`, give or take
    /// `sigma`. Returns by how many standard deviations it was off; past the
    /// gate nothing is learnt from it.
    fn learn(&mut self, h: &[f64; N], z: f64, sigma: f64) -> f64 {
        let off = z - self.says(h);
        let rests = self.pushed < PUSHED && self.units == Units::Metres;
        let Held { x, p } = &mut self.held;
        let ph: [f64; N] = std::array::from_fn(|r| (0..N).map(|c| p[r][c] * h[c]).sum());
        let s = sigma * sigma + (0..N).map(|r| h[r] * ph[r]).sum::<f64>();
        let far = off.abs() / s.sqrt();
        if far <= GATE {
            let was = (x[METRE], p[METRE][METRE]);
            for r in 0..N {
                x[r] += ph[r] * off / s;
                for c in 0..N {
                    p[r][c] -= ph[r] * ph[c] / s;
                }
            }
            if rests {
                (x[METRE], p[METRE][METRE]) = was;
            }
            return far;
        }
        f64::INFINITY
    }

    /// The camera's own way since the keyframe along `e`: the
    /// accelerometer's, less what it is off the camera.
    fn along(&self, e: &Vec3) -> [f64; N] {
        let rotation = self.at.map_or_else(Mat3::identity, |at| at.1);
        let lever = rotation.transpose().mul_vec(e);
        let mut h = [0.0; N];
        h[WAY..SPEED].copy_from_slice(&e.to_array());
        h[LEVER..METRE].copy_from_slice(&lever.neg().to_array());
        h
    }

    fn whole_way(&self) -> Vec3 {
        let [x, y, z] = AXES.map(|e| self.says(&self.along(&e)));
        Vec3::new(x, y, z)
    }

    /// The camera's way since the keyframe, in the world's units, while it
    /// is known well enough to be of use.
    pub fn way(&self) -> Option<Vec3> {
        let sure = WAY_SURE_M * self.held.x[METRE];
        let bridged = self.unseen_s < BRIDGE_S && self.way_off().is_some_and(|off| off < sure);
        bridged.then(|| self.whole_way())
    }

    /// Whether it has found its feet: how large a unit is, is known well
    /// enough to go by.
    pub fn knows(&self) -> bool {
        self.at.is_some()
            && (self.reckoned_s > FEET_S || self.metre_was.is_some())
            && self.unit().1 < FEET_SURE
    }

    /// Metres in a unit of the world, and how surely (as a share of it).
    /// Before anything is known the share is large.
    pub fn unit(&self) -> (f64, f64) {
        if self.at.is_none() {
            return (1.0, f64::INFINITY);
        }
        let metre = self.held.x[METRE].max(1e-6);
        (1.0 / metre, self.sigma(METRE) / metre * self.surer())
    }

    /// How much surer it is than its numbers have it: they allow for a poor
    /// picture, and most are better. (By how far off the sights have been of
    /// late, with as much again to spare: they are off together.)
    fn surer(&self) -> f64 {
        (2.0 * self.fits.sqrt()).clamp(0.2, 1.0)
    }

    /// How far away the typical point seen from the keyframe is, in the
    /// world's units, once the world is in metres. (Until then nothing holds
    /// the size of a unit, and the two could shrink or grow together without
    /// end.)
    pub fn depth(&self) -> Option<f64> {
        let depth = self.held.x[DEPTH];
        (self.at.is_some() && self.units == Units::Metres && depth > 0.0).then_some(depth)
    }

    /// The camera is at `way` from the keyframe, by so many mapped points.
    pub fn saw_the_way(&mut self, way: &Vec3, points: u32) {
        let sigma = PLACES * self.held.x[DEPTH].abs() + WAYS * way.norm();
        let patience = if points >= FIRM_POINTS {
            REFUSED_FIRM
        } else {
            REFUSED
        };
        self.saw(way.to_array().map(|w| (w, 0.0)), sigma, patience);
    }

    /// The camera went along `course` (of length one), as far as `share`
    /// times the typical point's distance.
    pub fn saw_the_course(&mut self, course: &Vec3, share: f64) {
        // A course that is off to a side makes the way along the true one no
        // shorter: lengths are held against lengths.
        let expected = self.whole_way();
        let ahead = expected.normalize();
        let same = course.dot(&ahead);
        let course = if same > 0.7 {
            course.add(&ahead.scale(1.0 - same))
        } else {
            *course
        };
        // Held against the way expected as a share of the distance, which
        // is what the picture shows.
        let depth = self.held.x[DEPTH].max(1e-6);
        let sigma = TWO_VIEWS * (PLACES + 1.5 * WAYS * share) * depth;
        let expected = expected.to_array();
        let course = course.to_array();
        self.saw(
            std::array::from_fn(|k| (course[k] * share * depth, expected[k] / depth)),
            sigma,
            REFUSED,
        );
    }

    /// The camera has only turned.
    pub fn saw_no_way(&mut self) {
        let sigma = TURNED * self.held.x[DEPTH].abs();
        self.saw([(0.0, 0.0); 3], sigma, REFUSED);
    }

    /// The way along each axis, and what of it goes with the typical
    /// point's distance. A sight that does not fit is left out whole; where
    /// `patience` of them in a row do not, the reckoning is off, and begins
    /// again.
    fn saw(&mut self, way: [(f64, f64); 3], sigma: f64, patience: u32) {
        if self.at.is_none() {
            return;
        }
        let was = self.held.clone();
        let mut worst: f64 = 0.0;
        for (e, (way, by_depth)) in AXES.iter().zip(way) {
            let mut h = self.along(e);
            h[DEPTH] = -by_depth;
            let off = -by_depth * self.held.x[DEPTH];
            worst = worst.max(self.learn(&h, way + off, sigma));
        }
        if worst > GATE {
            self.held = was;
            self.refused += 1;
            if self.refused >= patience {
                self.begin_here();
            }
            return;
        }
        (self.refused, self.unseen_s) = (0, 0.0);
        self.fits += (worst * worst - self.fits) / FITS_OVER;
        if self.held.x[METRE] < -3.0 * self.sigma(METRE) {
            // It went the other way from where it felt itself pushed: the
            // readings' sign was taken wrongly. If that is certain, it is
            // the reckoning that is off. (Begun again after a fast turn and
            // hardly knowing how large a unit is, it once took the sign for
            // wrong, and the solver, told of everything upside down, had the
            // camera fall at twice its weight for half a second.)
            if !self.sign_proven {
                self.sign = -self.sign;
            }
            self.begin_here();
            return;
        }
        if self.unit().1 < GRAVITY_FROM && !self.without_gravity {
            // Gravity is as strong as it is, whichever way it pulls.
            let mut h = [0.0; N];
            h[GRAVITY..LEVER].copy_from_slice(&self.held.x[GRAVITY..LEVER]);
            let pull = h.iter().map(|v| v * v).sum::<f64>().sqrt().max(1e-9);
            h.iter_mut().for_each(|v| *v /= pull);
            h[METRE] = -G;
            self.learn(&h, 0.0, GRAVITY_SURE * self.metre());
        }
        if self.knows() {
            self.metre_was = Some((self.held.x[METRE], self.unit().1));
        }
    }

    /// The frame it stands at is a keyframe from here on: the way begins
    /// again, the accelerometer being off the camera by the lever. The
    /// typical point in view is another one, the further from the one before
    /// the larger a share of the points followed is `fresh` since then, and
    /// the size of a unit may have slipped by a share of `slip` with what is
    /// newly mapped (none where nothing is).
    pub fn keyframe(&mut self, rotation: &Mat3, slip: f64, fresh: f64) -> f64 {
        if self.at.is_none() {
            return 1.0;
        }
        let mut off = SAME;
        for r in 0..3 {
            off[WAY + r] = [0.0; N];
            for c in 0..3 {
                off[WAY + r][LEVER + c] = rotation.get(r, c);
            }
        }
        self.change(&off);
        let slip = if self.afresh && slip > 0.0 {
            self.afresh = false;
            slip.max(AFRESH)
        } else {
            slip
        };
        let another = NEW_DEPTH.hypot(ANOTHER_VIEW * fresh);
        self.held.p[DEPTH][DEPTH] += (another * self.held.x[DEPTH]).powi(2);
        self.slips(slip)
    }

    /// A unit may be longer or shorter from here on, by this share. How much
    /// of what is found of it later goes for the time before as well: as
    /// much as what was in doubt of it then is of what is in doubt now.
    pub fn slips(&mut self, slip: f64) -> f64 {
        let before = (self.sigma(METRE) / self.held.x[METRE]).powi(2);
        self.doubt_the_unit(slip);
        self.slipped += slip * slip;
        if self.at.is_some() && before.is_finite() {
            before / (before + slip * slip).max(1e-12)
        } else {
            1.0
        }
    }

    /// How far off the way since the keyframe may be, once it is reckoned.
    pub fn way_off(&self) -> Option<f64> {
        self.knows()
            .then(|| (0..3).map(|k| self.sigma(WAY + k)).fold(0.0, f64::max))
    }

    /// Change the numbers held, and how they are doubted with them.
    #[inline(never)]
    fn change(&mut self, by: &Change) {
        let was = self.held.x;
        for (new, by) in self.held.x.iter_mut().zip(by) {
            *new = by.iter().zip(&was).map(|(by, was)| by * was).sum();
        }
        // (Twice over: each turns the table round.)
        for _ in 0..2 {
            let was = self.held.p;
            for r in 0..N {
                let mut row = [0.0; N];
                for (by, was) in by[r].iter().zip(&was).filter(|(by, _)| **by != 0.0) {
                    row.iter_mut()
                        .zip(was)
                        .for_each(|(sum, was)| *sum += by * was);
                }
                for c in 0..N {
                    self.held.p[c][r] = row[c];
                }
            }
        }
    }

    /// The typical point is this far off, by the map (world's units).
    pub fn told_depth(&mut self, units: f64) {
        let mut h = [0.0; N];
        h[DEPTH] = 1.0;
        self.learn(&h, units, MAPPED_DEPTH * units);
    }

    /// How the camera is held was put right by the picture.
    pub fn held_so(&mut self, rotation: &Mat3) {
        if let Some((_, held)) = &mut self.at {
            *held = *rotation;
        }
    }

    /// The world's units may have become others by this share: every number
    /// held is told in them, and in doubt together.
    fn doubt_the_unit(&mut self, share: f64) {
        let Held { x, p } = &mut self.held;
        for r in 0..N {
            for c in 0..N {
                p[r][c] += share * share * x[r] * x[c];
            }
        }
    }

    /// The camera stands on another part of the map, or was found in it
    /// again: the world it is in is turned by `turn` against the one it was
    /// in and seems `size` times larger, and how far away what is in view is
    /// has nothing to do with what it was. Where a unit is known, one is as
    /// long there, give or take a share: every part was mapped by the same
    /// reckoning.
    pub fn elsewhere(&mut self, turn: &Mat3, size: f64, share: f64) {
        if !self.knows() {
            self.rescaled(size);
        }
        self.a_part_begins();
        let mut turned = SAME;
        for at in [WAY, SPEED, GRAVITY] {
            for r in 0..3 {
                for c in 0..3 {
                    turned[at + r][at + c] = turn.get(r, c);
                }
            }
        }
        self.change(&turned);
        self.doubt_the_unit(share / self.surer());
        self.sees_something_else();
        self.afresh = false;
    }

    /// Nothing that was followed is in view any more. What is in view now
    /// may be any distance away, if a unit was ever known; if not, that
    /// distance is what the tracker takes its units from, and it is a unit
    /// that may be any length.
    pub fn lost_sight(&mut self) {
        self.afresh = true;
        if self.metre_was.is_some() {
            self.sees_something_else();
        } else {
            self.begin_here();
        }
    }

    fn sees_something_else(&mut self) {
        let Held { x, p } = &mut self.held;
        for k in 0..N {
            (p[DEPTH][k], p[k][DEPTH]) = (0.0, 0.0);
        }
        p[DEPTH][DEPTH] = x[DEPTH] * x[DEPTH];
    }

    /// The world was made `factor` times larger.
    pub fn rescaled(&mut self, factor: f64) {
        let Held { x, p } = &mut self.held;
        x.iter_mut().for_each(|x| *x *= factor);
        p.iter_mut().flatten().for_each(|p| *p *= factor * factor);
        if let Some((metre, _)) = &mut self.metre_was {
            *metre *= factor;
        }
    }

    /// The page has set a scale of its own (every position is multiplied by
    /// `factor`). Before the world is in metres the measure goes on and will
    /// replace the page's guess; after, the page's word holds and the world
    /// is no longer in metres.
    pub fn told(&mut self) {
        if self.units == Units::Metres {
            self.units = Units::Assumed;
            self.told = true;
        }
    }

    /// Whether a unit is known well enough to put the world in metres.
    pub fn sure(&self) -> bool {
        let longer = (self.reckoned_s - LONG_S).max(0.0);
        self.knows() && self.unit().1 < (SURE + LESS_SURE * longer).min(SURE_ENOUGH)
    }

    /// Whether the world may still be put in metres: it is not, and the page
    /// has not taken it out of them.
    pub fn wanted(&self) -> bool {
        self.units == Units::Assumed && !self.told
    }

    /// The world has been put in metres, or the part of the map the tracker
    /// stands on has been put in them again.
    pub fn settled(&mut self) {
        self.units = Units::Metres;
        self.sign_proven = true;
        (self.whole, self.slipped) = (self.unit().1.powi(2), 0.0);
    }

    /// By how much the world has to be made larger for a unit to be a metre
    /// again, once that is clear, and whether that goes for the whole part
    /// of the map the tracker stands on. (Otherwise the size has slipped
    /// with what was mapped since, and is put right along the walk.)
    pub fn out_of_metres(&self) -> Option<(f64, bool)> {
        let (unit, sure) = self.unit();
        let clear = sure < AGAIN_SURE && unit.ln().abs() > (AGAIN_CLEAR * sure).max(AGAIN_LEAST);
        (self.units == Units::Metres && self.at.is_some() && clear)
            .then_some((unit, self.may_be_the_whole()))
    }

    /// Whether the whole part of the map may still be further from metres
    /// than what is in view may have slipped from the rest of it.
    pub fn may_be_the_whole(&self) -> bool {
        self.whole > self.slipped
    }

    /// What the world's units are.
    pub fn units(&self) -> Units {
        self.units
    }

    /// Whether readings are coming, and close enough together: at the frame it
    /// stands at, or by the latest of them while it has not begun (a
    /// gyroscope still being weighed keeps it waiting).
    pub fn feels(&self) -> bool {
        match self.at {
            Some((at, _)) => self.felt_at(at).is_some(),
            None => {
                let times = self.readings.iter().rev().map(|r| r.0);
                let (last, before) = (times.clone(), times.skip(1));
                let near = last.zip(before).take_while(|(b, a)| b - a <= HOLE_MS);
                near.take(NEAR_READINGS).count() == NEAR_READINGS
            }
        }
    }

    /// Whether the phone is being moved, as far as the readings say.
    pub fn moves(&self) -> bool {
        self.pushed > STILL
    }

    /// How far the measure has come, 0 to 1 (1 once the world is in metres):
    /// how much of the first doubt about the size of a unit is gone.
    pub fn progress(&self) -> f64 {
        if self.units == Units::Metres {
            return 1.0;
        }
        ((FIRST_METRE / self.unit().1).ln() / (FIRST_METRE / SURE).ln()).clamp(0.0, 1.0)
    }

    /// Where the accelerometer has been found to sit from the camera, in the
    /// camera's axes (X right, Y down, Z ahead), in metres.
    pub fn lever(&self) -> Vec3 {
        let x = &self.held.x;
        Vec3::new(x[LEVER], x[LEVER + 1], x[LEVER + 2]).scale(1.0 / self.metre())
    }

    /// Whether the readings come with their sign reversed (as WebKit gives
    /// them), once that is known.
    pub fn reversed(&self) -> Option<bool> {
        (self.sign != 0.0 && self.metre_was.is_some()).then_some(self.sign < 0.0)
    }
}

/// A reading in the rear camera's axes (X right, Y down, Z forward), from
/// the device's (X to the right edge, Y to the top edge, Z out of the
/// screen), for the screen turned by `screen_angle` radians.
fn camera_axes(device: &Vec3, screen_angle: f64) -> Vec3 {
    let (sin, cos) = screen_angle.sin_cos();
    let screen_x = device.x * cos - device.y * sin;
    let screen_y = device.x * sin + device.y * cos;
    Vec3::new(screen_x, -screen_y, -device.z)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// How long a unit of the made-up tracker's world is, in metres.
    const UNIT: f64 = 0.4;
    const FRAME_MS: f64 = 1000.0 / 30.0;
    const READING_MS: f64 = 1000.0 / 60.0;
    const DELAY_MS: f64 = 35.0;

    /// A phone swayed by a hand: where the camera is (metres, X right, Y
    /// down, Z ahead, the world as the camera first stood), and how it is
    /// held.
    fn swayed(t: f64) -> (Vec3, Mat3) {
        let centre = Vec3::new(
            0.14 * (1.7 * t).sin() + 0.02 * (4.1 * t).sin(),
            0.05 * (2.3 * t + 0.4).sin(),
            0.06 * (1.1 * t + 1.0).sin(),
        );
        let turn = Vec3::new(
            0.05 * (1.3 * t).sin(),
            0.1 * (1.7 * t).sin(),
            0.02 * t.sin(),
        );
        (centre, rotation_from_vector(&turn))
    }

    fn still(_: f64) -> (Vec3, Mat3) {
        (Vec3::zero(), Mat3::identity())
    }

    #[derive(Clone, Copy)]
    struct Phone {
        moves: fn(f64) -> (Vec3, Mat3),
        /// Where the accelerometer sits from the camera.
        lever: Vec3,
        sign: f64,
        gravity: bool,
        every_ms: f64,
        /// The frames for which the picture is lost: from, to (seconds).
        blind: (f64, f64),
        /// Every so many seconds a reading comes that no phone can give.
        glitch_s: f64,
    }

    impl Phone {
        fn usual() -> Self {
            Self {
                moves: swayed,
                lever: Vec3::new(0.02, 0.05, 0.0),
                sign: -1.0,
                gravity: true,
                every_ms: READING_MS,
                blind: (0.0, 0.0),
                glitch_s: f64::INFINITY,
            }
        }

        /// What it feels at `t` seconds, in the device's axes, with a little
        /// noise and a bias.
        fn feels(&self, t: f64, noise: f64) -> [f64; 3] {
            let at = |t: f64| {
                let (centre, held) = (self.moves)(t);
                centre.add(&held.mul_vec(&self.lever))
            };
            let h = 1e-3;
            let push = at(t + h)
                .add(&at(t - h))
                .sub(&at(t).scale(2.0))
                .scale(1.0 / (h * h));
            // (What holds it up points up: against Y.)
            let holds = Vec3::new(0.0, if self.gravity { -G } else { 0.0 }, 0.0);
            let felt = (self.moves)(t).1.transpose().mul_vec(&push.add(&holds));
            let felt = felt
                .add(&Vec3::new(0.03, -0.02 + noise, 0.02))
                .scale(self.sign);
            [felt.x, -felt.y, -felt.z]
        }
    }

    /// The reckoning after `seconds` of `phone`, told where the camera is in
    /// units of `UNIT` metres, a keyframe every `KEYFRAME` frames; and how
    /// far its own word on where the camera is was off, at worst, while the
    /// picture was lost (metres).
    fn run(phone: &Phone, seconds: f64) -> (Metres, f64) {
        const KEYFRAME: usize = 12;
        let mut metres = Metres::new();
        let nothing = [f64::NAN; 3];
        let mut next_ms = 0.0;
        let mut keyframe = Vec3::zero();
        let mut worst: f64 = 0.0;
        let mut next_glitch_ms = phone.glitch_s * 1000.0;
        for i in 0..(seconds * 1000.0 / FRAME_MS) as usize {
            let shown_ms = i as f64 * FRAME_MS;
            while next_ms <= shown_ms + DELAY_MS {
                let noise = 0.03 * (next_ms * 12.9898).sin();
                let mut felt = phone.feels(next_ms / 1000.0, noise);
                if next_ms >= next_glitch_ms {
                    felt = [900.0, -400.0, 2000.0];
                    next_glitch_ms += phone.glitch_s * 1000.0;
                }
                if phone.gravity {
                    metres.push(next_ms, nothing, felt, 0.0);
                } else {
                    metres.push(next_ms, felt, nothing, 0.0);
                }
                next_ms += phone.every_ms;
            }
            let (centre, held) = (phone.moves)(shown_ms / 1000.0);
            let place = centre.scale(1.0 / UNIT);
            metres.carry_on(shown_ms, &held, 1.5, None);
            let t = shown_ms / 1000.0;
            if t >= phone.blind.0 && t < phone.blind.1 {
                let way = metres.way().expect("it knows the way");
                worst = worst.max(way.add(&keyframe).sub(&place).norm() * UNIT);
                continue;
            }
            // A place is off by a few millimetres, never the same.
            let off = Vec3::new((7.1 * i as f64).sin(), (3.7 * i as f64).cos(), 0.0);
            let way = place.sub(&keyframe).add(&off.scale(0.004));
            metres.saw_the_way(&way, 60);
            if i % KEYFRAME == 0 {
                keyframe = place;
                metres.keyframe(&held, 0.003, 0.0);
            }
        }
        (metres, worst)
    }

    #[test]
    fn swung_over_an_edge_a_unit_stays_as_long_as_it_was() {
        // Two seconds at a thing close by, moved a few centimetres to and
        // fro: too little to be sure of a unit. Then the phone looks past
        // its edge, at a floor four times as far away, and two views alone
        // say how far it goes there: as a share of a distance that nobody
        // has told.
        const EDGE: usize = 60;
        fn gently(t: f64) -> (Vec3, Mat3) {
            let (centre, held) = swayed(t);
            (centre.scale(0.4), held)
        }
        let unit_after = |fresh: f64| {
            let phone = Phone {
                moves: gently,
                ..Phone::usual()
            };
            let (near, far) = (0.4 / UNIT, 1.6 / UNIT);
            let mut metres = Metres::new();
            let (mut keyframe, mut next_ms) = (Vec3::zero(), 0.0);
            for i in 0..2 * EDGE {
                let shown_ms = i as f64 * FRAME_MS;
                while next_ms <= shown_ms + DELAY_MS {
                    let felt = phone.feels(next_ms / 1000.0, 0.0);
                    metres.push(next_ms, [f64::NAN; 3], felt, 0.0);
                    next_ms += phone.every_ms;
                }
                let (centre, held) = (phone.moves)(shown_ms / 1000.0);
                let place = centre.scale(1.0 / UNIT);
                metres.carry_on(shown_ms, &held, near, None);
                let way = place.sub(&keyframe);
                if i < EDGE {
                    metres.saw_the_way(&way, 60);
                } else if way.norm() > 0.01 * far {
                    metres.saw_the_course(&way.normalize(), way.norm() / far);
                }
                if i % 12 == 0 {
                    keyframe = place;
                    metres.keyframe(&held, 0.003, if i == EDGE { fresh } else { 0.0 });
                }
            }
            metres.unit().0 / UNIT
        };
        let told = unit_after(1.0);
        assert!((told - 1.0).abs() < 0.15, "{told:.3} of a unit");
        // (Thought to be about as far away as what was in view before, the
        // floor would have made a unit much longer than it is.)
        let untold = unit_after(0.0);
        assert!((untold - 1.0).abs() > 0.3, "{untold:.3} of a unit");
    }

    #[test]
    fn a_swayed_phone_says_how_long_a_unit_is_and_where_it_feels() {
        let (metres, _) = run(&Phone::usual(), 6.0);
        let (unit, sure) = metres.unit();
        assert!((unit / UNIT - 1.0).abs() < 0.03, "{unit:.3} m");
        assert!(metres.knows() && sure < SURE, "known to {sure:.3}");
        assert!(metres.feels() && metres.moves());
        assert_eq!(metres.reversed(), Some(true));
        // (Where it sits takes longer: this phone is hardly turned.)
        let lever = run(&Phone::usual(), 40.0).0.lever();
        assert!(
            lever.sub(&Vec3::new(0.02, 0.05, 0.0)).norm() < 0.02,
            "{lever:?}"
        );
    }

    #[test]
    fn either_sign_with_gravity_or_without_it_will_do() {
        for gravity in [true, false] {
            for sign in [1.0, -1.0] {
                let phone = Phone {
                    sign,
                    gravity,
                    ..Phone::usual()
                };
                let (metres, _) = run(&phone, 8.0);
                let (unit, _) = metres.unit();
                assert!(
                    (unit / UNIT - 1.0).abs() < 0.05,
                    "sign {sign}, gravity {gravity}: {unit:.3} m"
                );
                assert_eq!(metres.reversed(), Some(sign < 0.0));
            }
        }
    }

    #[test]
    fn a_sign_that_is_certain_is_not_taken_back() {
        // Begun again it hardly knows how long a unit is, and that may come
        // out below nought: a wrong sign, unless the sign is certain.
        for certain in [true, false] {
            let (mut metres, _) = run(&Phone::usual(), 8.0);
            assert_eq!(metres.reversed(), Some(true));
            if certain {
                metres.settled();
            }
            metres.held.x[METRE] *= -1.0;
            metres.saw([(0.0, 0.0); 3], 1e3, 1000);
            assert_eq!(metres.sign, if certain { -1.0 } else { 1.0 });
        }
    }

    #[test]
    fn gravity_where_the_orientation_sensor_has_it_makes_the_sign_certain() {
        let phone = Phone::usual();
        let up = Vec3::new(0.0, -1.0, 0.0);
        for (said, certain) in [
            (Some(up), true),
            (Some(up.scale(-1.0)), true),
            (Some(Vec3::new(1.0, -0.1, 0.0)), false),
            (None, false),
        ] {
            let mut metres = Metres::new();
            for i in 0..20 {
                let at = i as f64 * READING_MS;
                metres.push(at, [f64::NAN; 3], phone.feels(at / 1000.0, 0.0), 0.0);
            }
            metres.carry_on(300.0, &Mat3::identity(), 1.5, said);
            assert_eq!(metres.sign_proven, certain, "{said:?}");
        }
    }

    #[test]
    fn a_phone_held_still_does_not_say_how_long_a_unit_is() {
        let phone = Phone {
            moves: still,
            ..Phone::usual()
        };
        let (metres, _) = run(&phone, 20.0);
        assert!(!metres.knows(), "known to {:.3}", metres.unit().1);
        assert!(metres.feels() && !metres.moves());
        assert!(metres.progress() < 0.8, "{}", metres.progress());
    }

    #[test]
    fn readings_too_far_apart_say_nothing() {
        let phone = Phone {
            every_ms: 200.0,
            ..Phone::usual()
        };
        let (metres, _) = run(&phone, 6.0);
        assert!(!metres.knows() && !metres.feels());
    }

    #[test]
    fn readings_are_felt_before_the_reckoning_begins() {
        // While the gyroscope is weighed no frame carries it on: whoever
        // holds the phone still is to be asked to move it all the same.
        let phone = |every_ms: f64| {
            let mut metres = Metres::new();
            for k in 0..60 {
                let held_up = [0.0, -G, 0.0];
                metres.push(k as f64 * every_ms, [0.0; 3], held_up, 0.0);
            }
            metres
        };
        assert!(phone(READING_MS).feels() && !phone(READING_MS).moves());
        assert!(!phone(200.0).feels());
        assert!(!Metres::new().feels());
    }

    #[test]
    fn a_reading_no_phone_can_give_is_not_believed() {
        let phone = Phone {
            glitch_s: 1.3,
            ..Phone::usual()
        };
        let (metres, _) = run(&phone, 8.0);
        let (unit, sure) = metres.unit();
        assert!((unit / UNIT - 1.0).abs() < 0.04, "{unit:.3} m");
        assert!(metres.knows() && sure < SURE, "known to {sure:.3}");
    }

    #[test]
    fn where_the_picture_is_lost_the_way_goes_on() {
        let phone = Phone {
            blind: (6.0, 7.0),
            ..Phone::usual()
        };
        let (metres, worst) = run(&phone, 9.0);
        assert!(worst < 0.04, "{:.1} cm off", 100.0 * worst);
        let (unit, _) = metres.unit();
        assert!((unit / UNIT - 1.0).abs() < 0.03, "{unit:.3} m");
    }

    #[test]
    fn the_world_made_larger_is_told_in_its_new_units() {
        let (mut metres, _) = run(&Phone::usual(), 6.0);
        let (unit, sure) = metres.unit();
        let way = metres.way().expect("it knows the way");
        metres.rescaled(unit);
        assert!((metres.unit().0 - 1.0).abs() < 1e-9);
        assert!((metres.unit().1 - sure).abs() < 1e-9);
        let now = metres.way().expect("still");
        assert!(now.sub(&way.scale(unit)).norm() < 1e-9);
    }

    #[test]
    fn out_of_metres_the_whole_world_is_put_right_at_first_and_then_what_is_in_view() {
        let (mut metres, _) = run(&Phone::usual(), 6.0);
        assert_eq!(metres.out_of_metres(), None, "not in metres yet");
        assert!(metres.wanted());
        let (unit, _) = metres.unit();
        metres.rescaled(unit);
        metres.settled();
        assert_eq!((metres.units(), metres.wanted()), (Units::Metres, false));
        assert_eq!(metres.out_of_metres(), None);
        // Said to be a tenth larger than it is...
        metres.rescaled(1.0 / 1.1);
        let (factor, whole) = metres.out_of_metres().expect("clearly out");
        assert!((factor - 1.1).abs() < 1e-6 && whole);
        // ...and once it had time to slip as far with what was mapped since,
        // it may be that.
        for _ in 0..400 {
            metres.keyframe(&Mat3::identity(), 0.0, 0.0);
            metres.slipped += 0.003 * 0.003;
        }
        assert!(!metres.out_of_metres().expect("still").1);
        // A part begun by a reckoning that knows is as long as it says.
        metres.settled();
        metres.a_part_begins();
        assert!(!metres.out_of_metres().expect("still").1);
        // Lost altogether, a unit is anybody's guess.
        metres.forget();
        metres.a_part_begins();
        assert!(metres.whole.is_infinite() && !metres.knows());
    }

    #[test]
    fn a_unit_hardly_known_puts_nothing_right_however_far_off() {
        let (mut metres, _) = run(&Phone::usual(), 6.0);
        let (unit, _) = metres.unit();
        metres.rescaled(unit);
        metres.settled();
        metres.rescaled(1.0 / 3.0);
        assert!(metres.unit().1 < AGAIN_SURE);
        let (factor, _) = metres.out_of_metres().expect("clearly out");
        assert!((factor - 3.0).abs() < 1e-6, "{factor}");
        // Known to a fifth, or to no better than a half, it is left as it is.
        for sure in [0.2, 0.5] {
            metres.doubt_the_unit(sure / metres.surer());
            assert!(metres.unit().1 > AGAIN_SURE);
            assert_eq!(metres.out_of_metres(), None);
        }
    }

    #[test]
    fn what_is_found_after_a_slip_goes_little_for_the_time_before() {
        let (mut metres, _) = run(&Phone::usual(), 6.0);
        let (unit, _) = metres.unit();
        metres.rescaled(unit);
        metres.settled();
        // Known to a few hundredths and doubted by hardly anything more, a
        // unit is what it was; doubted by a third, it may be any other.
        assert!(metres.slips(0.001) > 0.95);
        assert!(metres.slips(0.3) < 0.1);
        assert!(metres.unit().1 > 0.1);
        // Before there is a reckoning there is nothing to doubt.
        assert_eq!(Metres::new().slips(0.3), 1.0);
    }

    #[test]
    fn the_page_word_holds_once_given_after_the_measure() {
        let mut metres = Metres::new();
        metres.told();
        assert!(metres.wanted(), "a guess, which the measure will replace");
        metres.settled();
        metres.told();
        assert_eq!((metres.units(), metres.wanted()), (Units::Assumed, false));
        assert_eq!(metres.out_of_metres(), None);
        metres.reset();
        assert!(metres.wanted());
    }

    #[test]
    fn carried_to_another_part_it_turns_with_the_world() {
        let (mut metres, _) = run(&Phone::usual(), 6.0);
        let gravity = |m: &Metres| {
            let x = &m.held.x;
            Vec3::new(x[GRAVITY], x[GRAVITY + 1], x[GRAVITY + 2])
        };
        let (before, unit) = (gravity(&metres), metres.unit().0);
        let turn = rotation_from_vector(&Vec3::new(0.1, 0.0, 0.2));
        metres.elsewhere(&turn, 1.3, 0.1);
        assert!(gravity(&metres).sub(&turn.mul_vec(&before)).norm() < 1e-9);
        // (A unit is known, and is as long there.)
        assert!((metres.unit().0 - unit).abs() < 1e-9);
        assert!(metres.unit().1 > 0.09);
    }
}
