//! Real distances, from the accelerometer.
//!
//! One camera cannot tell how far anything is: the tracker's world is in
//! units of its own, set when its map begins so that the typical scene point
//! is `scale` units away. The accelerometer says how the phone moved in
//! metres. Over a stretch of two seconds the tracker's positions, and the
//! accelerometer's readings integrated twice in the tracker's world with the
//! tracker's own orientation, describe the same motion, each leaving open
//! what it cannot know. The accelerometer does not know where the phone was
//! or how fast it went when the stretch began, nor its own bias, nor (in the
//! reading that includes it) gravity: these add to its account of the
//! motion a constant, a part that grows with time and one that grows with
//! its square. So both accounts are stripped of the quadratic in time that
//! fits each best, and what is left of the motion, the sway and steps of a
//! hand, is compared. The ratio of the one to the other is metres per unit.
//!
//! How the ratio is worked out matters, because neither account is exact.
//! Fitting the accelerometer's account to the tracker's (the sum of their
//! products over the tracker's sum of squares) is right only where the
//! tracker's account is: the disagreement that lies in the tracker's
//! positions (the jitter of each frame, a step where a new keyframe is
//! taken, a wander over a second) makes that ratio short by the share of
//! the motion it amounts to, and the world too small. Fitting the other
//! way about (the accelerometer's sum of squares over the sum of products)
//! is right only where the accelerometer's account is exact, and long by
//! the share its own noise amounts to. On the iPhone's recordings the
//! accelerometer's own noise (0.2 to 0.4 mm a frame in its account, held
//! still) came to a few percent of the disagreement at most, which lay
//! mostly in the tracker's positions: steps where a keyframe was taken and
//! offsets over a second or so, which the accelerometer did not feel (by the
//! forward fit, a bank card and an A4 sheet measured 6 to 7% short). So each
//! stretch's ratio is the reverse fit with the accelerometer's own noise
//! taken out: the noise its readings would leave in its account
//! (`noise_energy`, at `ACCEL_NOISE`, or more where the readings have shown
//! more even at their quietest: `Metres::noise`) is set against the
//! disagreement, and only the rest is put down to the tracker. Where the
//! readings' noise could account for all of it, this is the forward fit.
//! The ratio lies between the two fits, as the true ratio does wherever the
//! errors of each account have nothing to do with the motion.
//!
//! The accelerometer's readings may also show the motion a little later
//! than the frames do (as the gyroscope's delay puts them; on an iPhone, up
//! to 32 ms later): a lag makes the forward fit short and the reverse one
//! long. So within each stretch the accelerometer's account is made with
//! the frames taken that much later, the lag (`LAG_FROM_MS` to
//! `LAG_TO_MS`) that makes the two agree best.
//!
//! The accelerometer is not where the camera is: it sits a few centimetres
//! away (`tests/common`'s `AccelModel::lever`), and a phone turned as it is
//! swayed moves the one more or less than the other. What the readings add
//! up to is where the accelerometer went: the camera's path, and on top of
//! it the arc the accelerometer swings through about the camera as the
//! phone turns. A hand that keeps something in the middle of the picture
//! while it sways turns the phone with the sway, and the swing then goes
//! mostly along the line of sight, square to the camera's own travel: the
//! tracker's account has nothing of it, so the ratio, which puts what the
//! accelerometer's account holds beyond the tracker's down to the
//! tracker's errors, came out long (in `tests/tape_ground_truth.rs`, 10 to
//! 11%, with the accelerometer 2 cm across and 5 cm along the phone from the
//! camera). Where the phone's accelerometer sits is not known, so it is
//! found (`Lever`): the swing at each frame is the tracker's own
//! orientation applied to one fixed place in the camera's axes, so the
//! place that best accounts for what the readings hold beyond any multiple
//! of the tracker's account is worked out over every stretch compared
//! (those of turning on the spot, which hold little else, the most), and
//! each stretch's ratio is worked out with that swing taken out. What lies
//! along the turn's own axis cannot be told from the turning and is taken
//! to be none, and the accelerometer is held to within a few millimetres of
//! the camera along the line of sight (`LEVER_HELD`: a phone is thin), which
//! is what tells a lever from a change of scale where the camera travels
//! only by turning about a pivot ahead of it or behind it.
//!
//! A stretch counts only where the two accounts agree closely (a
//! correlation of `AGREEMENT` once the quadratics are taken out) and the
//! phone moved enough for the accelerometer to say so (`LEAST_MOTION_M`).
//! Browsers disagree about the sign of the readings (WebKit reports the
//! opposite of the standard), so the sign is found from the stretches
//! themselves. Once `STRETCHES` stretches agree, within `SPREAD` of each
//! other and with their ratio known to `SURE`, the world is put in metres,
//! once.
//!
//! On the four recordings from an iPhone in which the phone travelled, the
//! correlation was 0.97 to 1.00 in every stretch that counted; held still,
//! or only turned, no stretch agreed.
//!
//! Once the world is in metres the stretches go on being compared, each
//! noting the part of the map the tracker stood on while it was measured.
//! One camera's map can come away from the scale it was given: slowly, as
//! it grows into what the camera had not seen, or at once, where a part of
//! the map was begun after the picture was lost and its scale could only be
//! guessed. Where the latest stretches on the part the tracker stands on
//! agree, as for the first measure, on a ratio that stands clearly apart
//! from 1, that part (and not the rest of the world, which may well be
//! right) is made larger or smaller with the camera (`Measured::Part`):
//! about the place where the tracker walked onto it from another part
//! without a break, so that the two stay joined, and otherwise about the
//! world's origin (the tracker's `rescale_own_part` decides which). Only
//! stretches in which the camera itself travelled count towards that
//! (`AGAIN_TRAVEL`): a phone turned from one end of a thing to the other,
//! to measure it, swings its accelerometer about the camera, and the swing
//! is no measure of the world.

use std::collections::VecDeque;

use super::essential_pure::rotation_from_vector;
use super::gyro::rotation_vector;
use super::linalg::{solve_linear, Mat3, Vec3};

/// How long a stretch of motion is, in milliseconds.
pub const STRETCH_MS: f64 = 2000.0;
/// A stretch begins every so many milliseconds: stretches overlap by half.
pub const STRETCH_EVERY_MS: f64 = 1000.0;
/// Fewest frames a stretch is compared over (a phone that hands over 5
/// frames a second gives 10 in two seconds).
pub const STRETCH_FRAMES: usize = 10;
/// How closely the two accounts of a stretch must agree for it to count:
/// their correlation, once what neither can know is taken out of each.
pub const AGREEMENT: f64 = 0.9;
/// How far the phone must have moved in a stretch, by the accelerometer
/// (metres, rms once the quadratic is taken out), for it to count. Held
/// still, an iPhone's readings come to 0.3 to 0.4 mm.
pub const LEAST_MOTION_M: f64 = 0.0015;
/// How many stretches must agree before the world is put in metres...
pub const STRETCHES: usize = 4;
/// ...how far their ratios may spread (rms, as a share of the ratio)...
pub const SPREAD: f64 = 0.1;
/// ...and how well the ratio must be known (as a share of it). Stretches
/// overlap by half, so two of them are taken to say as much as one.
pub const SURE: f64 = 0.04;
/// Once the world is in metres, the part of the map the tracker stands on
/// is measured again from the latest of its stretches (at least
/// `STRETCHES`, at most this many)...
pub const AGAIN_LATEST: usize = 4;
/// ...and made larger or smaller where they agree (as for the first
/// measure: `SPREAD`, `SURE`) on a ratio at least this far from 1 (a share)...
pub const AGAIN_LEAST: f64 = 0.05;
/// ...and this many times as far from 1 as the ratio could be out.
pub const AGAIN_CLEAR: f64 = 3.0;
/// Once the world is in metres, a stretch counts towards measuring a part
/// again only where the camera itself travelled this far (metres, rms by
/// the tracker, once the quadratic is taken out). Aimed from one end of a
/// thing to the other, as to measure it, a phone turns 20 to 40 degrees
/// while the camera hardly moves, and the accelerometer, some centimetres
/// from the camera, swings with the turn: a stretch of that can agree well
/// enough with the tracker's small account to count, and its ratio says
/// more of the swing than of the world (in simulation, 0.7 to 4.9 times
/// the truth). In `tests/tape_ground_truth.rs` the camera travelled at
/// most 13 mm in a stretch of aiming (6 mm from one spot), and 51 mm or
/// more in one of swaying; on the iPhone's recordings, the stretches that
/// counted travelled 17 to 62 mm. The first measure is not held to this.
pub const AGAIN_TRAVEL: f64 = 0.015;
/// The most stretches kept.
const KEPT: usize = 12;
/// How firmly the place of the accelerometer is held to the camera's own
/// where the turning says little of it, along the camera's X, Y and Z: the
/// square of how far a frame's two accounts may disagree beyond any multiple
/// of each other (2 mm) over the square of how far from the camera the
/// accelerometer may be that way: 4 cm across the phone, 5 mm through it
/// (a phone is under a centimetre thick, and its camera looks out of its
/// back). Without the last, a camera that travels only as the phone turns
/// about a pivot (a hand's tremor about the wrist, a sway that keeps
/// something in the middle of the picture) left the place along the line
/// to the pivot, and the scale with it, to chance: on the recording of
/// 2026-12-16 it put the accelerometer 9.7 cm ahead of the camera.
const LEVER_HELD: [f64; 3] = [0.0025, 0.0025, 0.16];
/// No phone's accelerometer sits further from its camera than this
/// (metres): a place found further off is not believed.
const LEVER_MOST_M: f64 = 0.12;
/// Readings further apart than this (milliseconds) leave a hole in the
/// accelerometer's account.
const HOLE_MS: f64 = 100.0;
/// How long readings are kept, in milliseconds.
const KEEP_MS: f64 = 5000.0;
/// Frames in a row that cannot be compared (no map, or the pose interrupted)
/// before the reason is the one the measure is waiting for.
const UNSTEADY_FRAMES: u32 = 15;
/// How much later than the motion it shows a frame is taken to be stamped,
/// in milliseconds, where the gyroscope has not said (an iPhone's frames
/// come 27 to 42 ms late; the ratio changed by 3% between 0 and 70).
pub const USUAL_DELAY_MS: f64 = 40.0;
/// The accelerometer's noise taken at least (metres per second squared, rms,
/// on each axis of each reading): an iPhone's readings held still show 0.02
/// to 0.03. Where the readings have shown more even at their quietest, that
/// is taken instead.
pub const ACCEL_NOISE: f64 = 0.03;
/// How much later than the frames (as the delay puts them) the readings are
/// looked for showing the same motion, milliseconds: from...
pub const LAG_FROM_MS: f64 = -40.0;
/// ...to...
pub const LAG_TO_MS: f64 = 80.0;
/// ...in steps of (and then between the steps).
const LAG_STEP_MS: f64 = 8.0;
/// Readings in each window over which the readings' noise is estimated.
const QUIET_READINGS: usize = 15;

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
    /// Nothing: stretches are being compared, or the measure is taken.
    Nothing,
    /// The accelerometer's readings: none have come, or they come more than
    /// a tenth of a second apart.
    Readings,
    /// Frames come without the time they were captured.
    Times,
    /// The phone has to move (side to side, say): nothing is mapped yet, or
    /// the last stretch showed too little motion, or the two accounts of it
    /// did not agree.
    Motion,
    /// The tracker's pose did not run on for a whole stretch: it was held
    /// back, lost, found again or put right.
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

/// An accelerometer reading as the browser gave it, in the device's axes.
#[derive(Clone, Copy, Debug)]
struct Reading {
    t_ms: f64,
    /// `acceleration`: without gravity, where the browser gives it.
    linear: Option<Vec3>,
    /// `accelerationIncludingGravity`.
    with_gravity: Option<Vec3>,
    /// The screen's angle, radians.
    screen_angle: f64,
}

/// A frame's place, on the readings' clock.
#[derive(Clone, Copy, Debug)]
struct Frame {
    t_ms: f64,
    rotation: Mat3,
    centre: Vec3,
}

/// What the measure asks of the tracker, when it asks anything.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Measured {
    /// Make the world this many times larger about its origin: it is then
    /// in metres. Asked once.
    World(f64),
    /// Make the part of the map the tracker stands on this many times
    /// larger, with the camera (about where it joins the part walked from
    /// without a break, else about the world's origin): it had come away
    /// from metres. The world's units stay what they are.
    Part(f64),
}

/// What a stretch came to.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stretch {
    /// Metres per unit of the world, with the sign the readings came with.
    pub per_unit: f64,
    /// Correlation of the two accounts of the motion.
    pub agreement: f64,
    /// How far the phone moved by the accelerometer (metres, rms, once the
    /// quadratic is taken out).
    pub motion_m: f64,
    /// How far the camera moved by the tracker (the world's units, rms, once
    /// the quadratic is taken out).
    pub travel: f64,
    /// How much later than the frames the readings were found to show the
    /// same motion, in milliseconds (see `LAG_FROM_MS`).
    pub lag_ms: f64,
    /// The part of the map the tracker stood on (see the tracker's
    /// `island`): its positions are in that part's units.
    pub part: u32,
    /// Sums over the stretch: of the tracker's account squared, of the two
    /// accounts multiplied, and of the accelerometer's account squared less
    /// what the accelerometer's own noise would leave of the disagreement,
    /// all with the accelerometer's swing about the camera taken out as
    /// `Lever` has it. The ratio is `felt / both`.
    seen: f64,
    both: f64,
    felt: f64,
    /// The same with nothing taken out, and what is needed to take out the
    /// swing of an accelerometer at any place `r` in the camera's axes: the
    /// swing's account is `D r` (`D`, a matrix a frame, the tracker's
    /// orientations stripped of their quadratic as the two accounts are),
    /// and `swing_seen` is the sum of `Dᵀ seen`, `swing_felt` of `Dᵀ felt`,
    /// `swing` of `Dᵀ D`.
    raw_both: f64,
    raw_felt: f64,
    swing_seen: Vec3,
    swing_felt: Vec3,
    swing: Mat3,
    /// What the accelerometer's own noise would leave in its account, and
    /// over how many frames.
    noise: f64,
    frames: usize,
}

impl Stretch {
    /// Work the stretch out again with the accelerometer at `lever` (the
    /// camera's axes, metres).
    fn with_lever(&mut self, lever: &Vec3) {
        let both = self.raw_both - self.swing_seen.dot(lever);
        let felt = self.raw_felt - 2.0 * self.swing_felt.dot(lever)
            + lever.dot(&self.swing.mul_vec(lever));
        let (ss, frames) = (self.seen, self.frames as f64);
        let disagreement = if ss > 0.0 {
            (felt - both * both / ss).max(0.0)
        } else {
            0.0
        };
        let share = if disagreement > 0.0 {
            (self.noise / disagreement).min(1.0)
        } else {
            1.0
        };
        self.both = both;
        self.felt = felt - share * disagreement;
        self.per_unit = if both != 0.0 { self.felt / both } else { 0.0 };
        self.agreement = if felt > 0.0 && ss > 0.0 {
            both / (ss * felt).sqrt()
        } else {
            0.0
        };
        self.motion_m = (felt.max(0.0) / frames).sqrt();
    }

    /// A stretch whose sums with nothing taken out are `both` and `felt`,
    /// with no swing and no noise (for the tests to make stretches of).
    #[cfg(test)]
    fn plain(both: f64, felt: f64) -> Self {
        Stretch {
            per_unit: 0.0,
            agreement: 0.0,
            motion_m: 0.0,
            travel: 0.0,
            lag_ms: 0.0,
            part: 0,
            seen: 0.0,
            both,
            felt,
            raw_both: both,
            raw_felt: felt,
            swing_seen: Vec3::zero(),
            swing_felt: Vec3::zero(),
            swing: Mat3::zeros(),
            noise: 0.0,
            frames: 60,
        }
    }

    /// The stretch's world rescaled by `factor`: the tracker's account in
    /// the new units.
    fn rescale(&mut self, factor: f64) {
        self.per_unit /= factor;
        self.travel *= factor;
        self.seen *= factor * factor;
        self.both *= factor;
        self.raw_both *= factor;
        self.swing_seen = self.swing_seen.scale(factor);
    }
}

/// Where the accelerometer sits from the camera (`Metres::lever`): what the
/// stretches compared say of it, put together. Each stretch's accelerometer
/// account, less whatever multiple of the tracker's account fits it best,
/// is set against the swing an accelerometer at `r` would have made: its
/// normal equations are added up (they do not change with the world's
/// units), and `r` is their solution, held towards the camera itself as
/// much as `LEVER_HELD` says, so that what the turning cannot tell (along
/// its axis) is taken to be nothing.
#[derive(Clone, Copy, Debug)]
struct Lever {
    normal: Mat3,
    right: Vec3,
    /// The screen's angle the readings came with: the camera's axes turn
    /// with it about the device's, and a new angle begins again.
    screen_angle: Option<f64>,
    at: Vec3,
}

impl Lever {
    fn new() -> Self {
        Lever {
            normal: Mat3::zeros(),
            right: Vec3::zero(),
            screen_angle: None,
            at: Vec3::zero(),
        }
    }

    /// Learn from a stretch; whether the place changed.
    fn learn(&mut self, stretch: &Stretch) -> bool {
        if stretch.seen <= 0.0 || stretch.frames == 0 {
            return false;
        }
        let seen = stretch.seen;
        for row in 0..3 {
            for column in 0..3 {
                let value = stretch.swing.get(row, column)
                    - stretch.swing_seen.to_array()[row] * stretch.swing_seen.to_array()[column]
                        / seen;
                self.normal
                    .set(row, column, self.normal.get(row, column) + value);
            }
        }
        self.right = self.right.add(
            &stretch
                .swing_felt
                .sub(&stretch.swing_seen.scale(stretch.raw_both / seen)),
        );
        let mut held = self.normal.data;
        for (axis, row) in held.iter_mut().enumerate() {
            row[axis] += LEVER_HELD[axis];
        }
        let Some(at) = solve_linear(&held, &self.right.to_array()) else {
            return false;
        };
        let at = Vec3::new(at[0], at[1], at[2]);
        // Further off than any phone's accelerometer sits, the turning says
        // something else (the tracker's orientation is off): none is taken.
        let at = if at.norm() <= LEVER_MOST_M {
            at
        } else {
            Vec3::zero()
        };
        let changed = at != self.at;
        self.at = at;
        changed
    }
}

/// The measure of metres per unit (see the module's documentation).
#[derive(Clone, Debug)]
pub struct Metres {
    readings: VecDeque<Reading>,
    frames: VecDeque<Frame>,
    /// Where (readings' clock) the stretch being gathered begins.
    from: Option<f64>,
    /// The part of the map the frames being gathered were placed on.
    part: u32,
    /// How many times a part of the map has been measured again and made
    /// larger or smaller.
    again: u32,
    /// Stretches that agreed, in the world's present units.
    stretches: VecDeque<Stretch>,
    units: Units,
    /// The page set a scale of its own after the world was put in metres:
    /// its word holds until tracking starts afresh.
    told: bool,
    waiting: Waiting,
    /// Frames in a row that could not be compared.
    unsteady: u32,
    /// Whether the readings come with their sign reversed, once known.
    reversed: Option<bool>,
    /// The stretch finished with the last frame, if one was.
    last: Option<Stretch>,
    /// The least noise the readings have shown (metres per second squared,
    /// rms, see `noise_of`), over windows of `QUIET_READINGS`, and how many
    /// readings have come since the last window.
    quietest: Option<f64>,
    since_quiet: usize,
    /// Where the accelerometer sits from the camera, as found so far.
    lever: Lever,
    /// Work each stretch out otherwise, for the tests to set the ways side
    /// by side, and whether to find where the accelerometer sits.
    #[cfg(test)]
    fit: Fit,
    #[cfg(test)]
    learn_lever: bool,
}

/// How a stretch's ratio is worked out (in the tests).
#[cfg(test)]
#[derive(Clone, Copy, Debug, PartialEq)]
enum Fit {
    /// As `compare` does.
    Now,
    /// As before 2026-12-17: the forward fit, with no lag (but with the
    /// cubic between readings, `between`).
    Forward,
    /// The reverse fit, with the lag: the accelerometer's account taken to
    /// be exact.
    Reverse,
}

impl Default for Metres {
    fn default() -> Self {
        Self::new()
    }
}

impl Metres {
    pub fn new() -> Self {
        Metres {
            readings: VecDeque::new(),
            frames: VecDeque::new(),
            from: None,
            part: 0,
            again: 0,
            stretches: VecDeque::new(),
            units: Units::Assumed,
            told: false,
            waiting: Waiting::Readings,
            unsteady: 0,
            reversed: None,
            last: None,
            quietest: None,
            since_quiet: 0,
            lever: Lever::new(),
            #[cfg(test)]
            fit: Fit::Now,
            #[cfg(test)]
            learn_lever: true,
        }
    }

    /// Tracking starts afresh: the world is in units of its own again. The
    /// readings are kept, and so is the sign they were found to come with
    /// (and how noisy they are, and where the accelerometer sits).
    pub fn reset(&mut self) {
        self.frames.clear();
        self.from = None;
        self.stretches.clear();
        self.units = Units::Assumed;
        self.told = false;
        self.last = None;
        self.again = 0;
    }

    /// Add a reading as the browser gave it: the event's time in
    /// milliseconds, `acceleration` and `accelerationIncludingGravity` (x,
    /// y, z in metres per second squared; not numbers where the browser
    /// gives none), and the screen's angle in degrees.
    pub fn push(
        &mut self,
        t_ms: f64,
        linear: [f64; 3],
        with_gravity: [f64; 3],
        screen_angle_deg: f64,
    ) {
        if !t_ms.is_finite() || !screen_angle_deg.is_finite() {
            return;
        }
        let vector = |v: [f64; 3]| {
            v.iter()
                .all(|value| value.is_finite())
                .then(|| Vec3::new(v[0], v[1], v[2]))
        };
        let (linear, with_gravity) = (vector(linear), vector(with_gravity));
        if linear.is_none() && with_gravity.is_none() {
            return;
        }
        // Readings must arrive in order; a stray earlier one is dropped, and
        // one earlier than everything kept begins the record again: it is by
        // another clock (see `Gyro::push`).
        if let Some(last) = self.readings.back() {
            if t_ms <= last.t_ms {
                if t_ms > last.t_ms - KEEP_MS {
                    return;
                }
                self.readings.clear();
                self.since_quiet = 0;
            }
        }
        let angle = screen_angle_deg.to_radians();
        if self.lever.screen_angle != Some(angle) {
            // The camera's axes have turned about the device's: where the
            // accelerometer sits in them is found again.
            self.lever = Lever {
                screen_angle: Some(angle),
                ..Lever::new()
            };
            for stretch in self.stretches.iter_mut() {
                stretch.with_lever(&Vec3::zero());
            }
        }
        self.readings.push_back(Reading {
            t_ms,
            linear,
            with_gravity,
            screen_angle: angle,
        });
        while self
            .readings
            .front()
            .is_some_and(|first| first.t_ms < t_ms - KEEP_MS)
        {
            self.readings.pop_front();
        }
        self.since_quiet += 1;
        if self.since_quiet >= QUIET_READINGS {
            self.since_quiet = 0;
            let window = self.readings.len().saturating_sub(QUIET_READINGS);
            let latest: Vec<&Reading> = self.readings.range(window..).collect();
            if let Some(noise) = noise_of(&latest) {
                self.quietest = Some(self.quietest.map_or(noise, |q| q.min(noise)));
            }
        }
    }

    /// The accelerometer's noise taken for the readings (metres per second
    /// squared, rms, each axis of each reading): `ACCEL_NOISE`, or the least
    /// they have shown (`noise_of`, over windows of `QUIET_READINGS`) if that
    /// is more. Readings taken while the phone moves show some of its motion
    /// as well, so this errs high, and a ratio worked out with it errs
    /// towards the forward fit (see the module's documentation).
    pub fn noise(&self) -> f64 {
        self.quietest.map_or(ACCEL_NOISE, |q| q.max(ACCEL_NOISE))
    }

    /// What the world's units are.
    pub fn units(&self) -> Units {
        self.units
    }

    /// What the measure is waiting for (`Nothing` once it is taken).
    pub fn waiting_for(&self) -> Waiting {
        if self.units == Units::Metres || self.told {
            Waiting::Nothing
        } else {
            self.waiting
        }
    }

    /// How far the measure has come: the share of the stretches it needs
    /// that have agreed so far (1 once the world is in metres).
    pub fn progress(&self) -> f64 {
        if self.units == Units::Metres {
            1.0
        } else {
            (self.on_this_part().count() as f64 / STRETCHES as f64).min(1.0)
        }
    }

    /// Metres per unit of the world, by the stretches on the part of the
    /// map the tracker stands on that agreed so far (once the world is in
    /// metres, since that part was last measured: close to 1 while it keeps
    /// its scale). `None` before any has.
    pub fn per_unit(&self) -> Option<f64> {
        // Each stretch weighs as much as it says of the motion, whatever its
        // sign (before the sign is known, stretches of both may be kept).
        let (felt, both) = self
            .stretches
            .iter()
            .filter(|s| s.part == self.part)
            .fold((0.0, 0.0), |(felt, both), s| {
                (felt + s.felt, both + s.both.abs())
            });
        (both > 0.0).then_some(felt / both)
    }

    /// Where the accelerometer has been found to sit from the camera, in the
    /// camera's axes (X right, Y down, Z ahead), in metres, with the sign
    /// the readings come with (WebKit's reversed readings give it reversed).
    pub fn lever(&self) -> Vec3 {
        self.lever.at
    }

    /// How many times a part of the map has been measured again and made
    /// larger or smaller since the world was put in metres.
    pub fn measured_again(&self) -> u32 {
        self.again
    }

    /// Whether the readings come with their sign reversed (as WebKit gives
    /// them), once the world has been put in metres.
    pub fn reversed(&self) -> Option<bool> {
        self.reversed
    }

    /// The stretch finished with the frame last noted, if one was.
    pub fn last_stretch(&self) -> Option<Stretch> {
        self.last
    }

    /// The pose has jumped (held back, lost, found again, put right): the
    /// stretch being gathered cannot run across it.
    pub fn interrupt(&mut self) {
        self.frames.clear();
        self.from = None;
    }

    /// The world has been rescaled by `factor` (every position multiplied
    /// by it), by the page or as parts of the map were put together: what
    /// the stretches found is put in the new units (the accelerometer's
    /// account, in metres, stays as it was). `None`: the world's scale
    /// changed by an amount not known (the map began again), and what was
    /// found is let go.
    pub fn rescaled(&mut self, factor: Option<f64>) {
        self.interrupt();
        match factor {
            Some(factor) if factor.is_finite() && factor > 0.0 => {
                for stretch in self.stretches.iter_mut() {
                    stretch.rescale(factor);
                }
            }
            _ => self.stretches.clear(),
        }
    }

    /// The part of the map `from` has been carried over into the part
    /// `into`, every position of it multiplied by `size` (and turned and
    /// moved): what its stretches found is put in the units of `into`, and
    /// counts for it from now on. (Where the tracker stood on `from`, the
    /// stretch being gathered is cut short at the next frame, which stands
    /// on `into`.)
    pub fn carried(&mut self, from: u32, into: u32, size: f64) {
        if !(size.is_finite() && size > 0.0) {
            self.stretches.retain(|stretch| stretch.part != from);
            return;
        }
        for stretch in self.stretches.iter_mut().filter(|s| s.part == from) {
            stretch.rescale(size);
            stretch.part = into;
        }
    }

    /// What was found on the part of the map `part` no longer counts.
    pub fn forget(&mut self, part: u32) {
        self.interrupt();
        self.stretches.retain(|stretch| stretch.part != part);
    }

    /// The page has set a scale of its own (every position multiplied by
    /// `factor`). Before the world is in metres, the measure goes on and
    /// will replace the page's guess; after, the page's word holds and the
    /// world is no longer in metres.
    pub fn told(&mut self, factor: f64) {
        if self.units == Units::Metres {
            self.units = Units::Assumed;
            self.told = true;
        }
        self.rescaled(Some(factor));
    }

    /// A frame the tracker has placed: `time_ms` its capture time on the
    /// readings' clock (the page's), `delay_ms` how much later than the
    /// motion it shows it is stamped, its orientation (camera to world) and
    /// position, whether there is a map (`mapped`: the world's units are the
    /// map's scale, and before it they are not settled), whether its pose
    /// runs on from the frame before (`steady`: not held back, lost, found
    /// again or put right) and the part of the map it stands on. Returns
    /// what the tracker is to do for its world to be in metres: make the
    /// world larger or smaller, once, when the measure is taken, and after
    /// that the part it stands on, where that has come away from metres.
    #[allow(clippy::too_many_arguments)]
    pub fn note_frame(
        &mut self,
        time_ms: Option<f64>,
        delay_ms: f64,
        rotation: &Mat3,
        centre: &Vec3,
        mapped: bool,
        steady: bool,
        part: u32,
    ) -> Option<Measured> {
        self.last = None;
        if part != self.part {
            // A stretch is measured on one part of the map: the tracker's
            // positions on another are in units of that part's own.
            self.interrupt();
            self.part = part;
        }
        let Some(time_ms) = time_ms.filter(|t| t.is_finite()) else {
            self.waiting = Waiting::Times;
            self.interrupt();
            return None;
        };
        if self.readings.is_empty() {
            self.waiting = Waiting::Readings;
            self.interrupt();
            return None;
        }
        if !mapped || !steady || !centre.norm().is_finite() {
            // A stretch cut short, or none begun for a while: this is what
            // the measure waits for.
            self.unsteady = self.unsteady.saturating_add(1);
            if !self.frames.is_empty() || self.unsteady >= UNSTEADY_FRAMES {
                self.waiting = if mapped {
                    Waiting::Tracking
                } else {
                    Waiting::Motion
                };
            }
            self.interrupt();
            return None;
        }
        self.unsteady = 0;
        let t_ms = time_ms - delay_ms;
        if self.frames.back().is_some_and(|last| t_ms <= last.t_ms) {
            // A frame stamped no later than the one before it.
            self.interrupt();
        }
        self.frames.push_back(Frame {
            t_ms,
            rotation: *rotation,
            centre: *centre,
        });
        let from = *self.from.get_or_insert(t_ms);
        if t_ms - from < STRETCH_MS {
            return None;
        }

        // A stretch is complete. The next begins a step on, at the first
        // frame from there.
        let outcome = self.compare(from, t_ms);
        while self
            .frames
            .front()
            .is_some_and(|frame| frame.t_ms < from + STRETCH_EVERY_MS)
        {
            self.frames.pop_front();
        }
        self.from = self.frames.front().map(|frame| frame.t_ms);
        let mut stretch = match outcome {
            Ok(stretch) => stretch,
            Err(waiting) => {
                self.waiting = waiting;
                return None;
            }
        };
        // Every stretch says something of where the accelerometer sits,
        // those of turning on the spot most: what was found is worked out
        // again with it.
        #[cfg(test)]
        let learning = self.learn_lever;
        #[cfg(not(test))]
        let learning = true;
        if learning && self.lever.learn(&stretch) {
            let at = self.lever.at;
            for kept in self.stretches.iter_mut() {
                kept.with_lever(&at);
            }
        }
        stretch.with_lever(&self.lever.at);
        self.last = Some(stretch);
        if stretch.agreement.abs() < AGREEMENT || stretch.motion_m < LEAST_MOTION_M {
            self.waiting = Waiting::Motion;
            return None;
        }
        if self.units == Units::Metres && stretch.travel < AGAIN_TRAVEL {
            // The phone was turned more than it was moved (aimed, say): what
            // the stretch says is the accelerometer's swing about the camera.
            return None;
        }
        self.waiting = Waiting::Nothing;
        self.stretches.push_back(stretch);
        while self.stretches.len() > KEPT {
            self.stretches.pop_front();
        }
        if self.told {
            return None;
        }
        if self.units == Units::Metres {
            let factor = self.again(part)?;
            // What was found on this part, and the frames being gathered,
            // are in its old units.
            self.stretches.retain(|stretch| stretch.part != part);
            self.interrupt();
            self.again += 1;
            return Some(Measured::Part(factor));
        }
        let ratio = self.agreed()?;
        // The world goes into metres; what was found, and the frames being
        // gathered, are in the old units.
        self.units = Units::Metres;
        self.reversed = Some(ratio < 0.0);
        self.stretches.clear();
        self.interrupt();
        Some(Measured::World(ratio.abs()))
    }

    /// Once the world is in metres: the factor by which the part of the map
    /// `part` is to be made larger for it to be in metres again, if its
    /// latest stretches say so clearly.
    fn again(&self, part: u32) -> Option<f64> {
        // The sign the readings come with is known by now: a stretch with
        // the other agrees with nothing.
        let sign = if self.reversed? { -1.0 } else { 1.0 };
        let latest: Vec<&Stretch> = self
            .stretches
            .iter()
            .rev()
            .filter(|s| s.part == part && s.per_unit * sign > 0.0)
            .take(AGAIN_LATEST)
            .collect();
        // (The latest first: `summed` does not mind the order.)
        if latest.len() < STRETCHES {
            return None;
        }
        let (ratio, spread, sure) = summed(latest.into_iter());
        let off = (ratio.abs() - 1.0).abs();
        (spread <= SPREAD && sure <= SURE && off >= AGAIN_LEAST && off >= AGAIN_CLEAR * sure)
            .then_some(ratio.abs())
    }

    /// The stretches measured on the part of the map the tracker stands on.
    fn on_this_part(&self) -> impl Iterator<Item = &Stretch> + Clone {
        self.stretches.iter().filter(move |s| s.part == self.part)
    }

    /// The ratio the stretches on the part of the map the tracker stands on
    /// agree on (with its sign), if they agree well enough for the world to
    /// be put in metres. (Parts of the map begun after the picture was lost
    /// have scales of their own until they are put together.)
    fn agreed(&self) -> Option<f64> {
        if self.on_this_part().count() < STRETCHES {
            return None;
        }
        let positive = self.on_this_part().all(|s| s.per_unit > 0.0);
        let negative = self.on_this_part().all(|s| s.per_unit < 0.0);
        if !positive && !negative {
            return None;
        }
        let (ratio, spread, sure) = summed(self.on_this_part());
        (spread <= SPREAD && sure <= SURE).then_some(ratio)
    }

    /// Compare the two accounts of the motion between `from` and `to`
    /// (readings' clock).
    fn compare(&self, from: f64, to: f64) -> Result<Stretch, Waiting> {
        let frames: Vec<&Frame> = self
            .frames
            .iter()
            .filter(|frame| frame.t_ms >= from && frame.t_ms <= to)
            .collect();
        if frames.len() < STRETCH_FRAMES {
            return Err(Waiting::Tracking);
        }
        // Readings from just before the first frame to just after the
        // last, with no hole.
        let readings: Vec<&Reading> = self
            .readings
            .iter()
            .filter(|r| r.t_ms >= from - HOLE_MS && r.t_ms <= to + HOLE_MS)
            .collect();
        let covered = readings.first().is_some_and(|r| r.t_ms <= from)
            && readings.last().is_some_and(|r| r.t_ms >= to)
            && readings
                .windows(2)
                .all(|pair| pair[1].t_ms - pair[0].t_ms <= HOLE_MS);
        if !covered {
            return Err(Waiting::Readings);
        }
        // Without gravity where every reading has it (the browser took
        // gravity out with its own, better, orientation); otherwise with.
        let linear = readings.iter().all(|r| r.linear.is_some());
        if !linear && !readings.iter().all(|r| r.with_gravity.is_some()) {
            return Err(Waiting::Readings);
        }

        let times: Vec<f64> = frames.iter().map(|frame| frame.t_ms).collect();
        let seen: Vec<Vec3> = frames.iter().map(|frame| frame.centre).collect();
        let Some(seen) = detrended(&times, &seen) else {
            return Err(Waiting::Tracking);
        };
        let ss: f64 = seen.iter().map(|s| s.dot(s)).sum();
        if ss <= 0.0 {
            return Err(Waiting::Motion);
        }
        // The swing of an accelerometer at `r` about the camera, at each
        // frame: the frame's orientation applied to `r`, stripped of its
        // quadratic as the two accounts are (`D r`, `swings` holding `D`).
        let mut columns = Vec::with_capacity(3);
        for column in 0..3 {
            let axis: Vec<Vec3> = frames
                .iter()
                .map(|frame| {
                    Vec3::new(
                        frame.rotation.get(0, column),
                        frame.rotation.get(1, column),
                        frame.rotation.get(2, column),
                    )
                })
                .collect();
            let Some(axis) = detrended(&times, &axis) else {
                return Err(Waiting::Tracking);
            };
            columns.push(axis);
        }
        let swings: Vec<Mat3> = (0..frames.len())
            .map(|i| {
                let (a, b, c) = (columns[0][i], columns[1][i], columns[2][i]);
                Mat3::new(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z)
            })
            .collect();
        let mut swing_seen = Vec3::zero();
        let mut swing = Mat3::zeros();
        for (d, s) in swings.iter().zip(&seen) {
            swing_seen = swing_seen.add(&d.transpose().mul_vec(s));
            let product = d.transpose().mul(d);
            for row in 0..3 {
                for column in 0..3 {
                    swing.set(
                        row,
                        column,
                        swing.get(row, column) + product.get(row, column),
                    );
                }
            }
        }
        let lever = self.lever.at;

        // The accelerometer's account with the frames taken `lag` ms later,
        // where the readings cover them, with its swing about the camera
        // taken out as found so far: the lag that makes the two agree best,
        // on a grid and then between its steps.
        let turns = Orientations::of(&frames);
        let account = |lag: f64| {
            self.felt_account(&turns, &seen, &swings, linear, lag)
                .map(|account| account.less_swing(&lever, &swing_seen, &swing))
        };
        let mut best: Option<Account> = None;
        let mut grid: Vec<(f64, f64)> = Vec::new();
        let steps = ((LAG_TO_MS - LAG_FROM_MS) / LAG_STEP_MS).round() as usize;
        for step in 0..=steps {
            let lag = LAG_FROM_MS + step as f64 * LAG_STEP_MS;
            #[cfg(test)]
            if self.fit == Fit::Forward && lag != 0.0 {
                continue;
            }
            let Some(tried) = account(lag) else {
                continue;
            };
            grid.push((lag, tried.agreement(ss).abs()));
            if best
                .as_ref()
                .is_none_or(|b| tried.agreement(ss).abs() > b.agreement(ss).abs())
            {
                best = Some(tried);
            }
        }
        let Some(mut best) = best else {
            return Err(Waiting::Motion);
        };
        if let Some(at) = grid.iter().position(|(lag, _)| *lag == best.lag) {
            if at > 0
                && at + 1 < grid.len()
                && (grid[at + 1].0 - grid[at - 1].0 - 2.0 * LAG_STEP_MS).abs() < 1e-9
            {
                let (a, b, c) = (grid[at - 1].1, grid[at].1, grid[at + 1].1);
                let curve = a - 2.0 * b + c;
                if curve < 0.0 {
                    let between = best.lag + 0.5 * (a - c) / curve * LAG_STEP_MS;
                    if let Some(tried) = account(between) {
                        if tried.agreement(ss).abs() >= best.agreement(ss).abs() {
                            best = tried;
                        }
                    }
                }
            }
        }

        let Account {
            lag,
            raw_both,
            raw_felt,
            swing_felt,
            both: sf,
            felt: ff,
            readings: taken,
        } = best;
        if ff <= 0.0 || sf == 0.0 {
            return Err(Waiting::Motion);
        }
        // How much of the disagreement between the two accounts the
        // accelerometer's own noise would come to: the rest is put down to
        // the tracker's positions (`Stretch::with_lever`).
        let shifted: Vec<f64> = times.iter().map(|t| t + lag).collect();
        let noise = noise_energy(&taken, &shifted, self.noise());
        #[cfg(test)]
        let noise = match self.fit {
            Fit::Now => noise,
            Fit::Forward => f64::INFINITY,
            Fit::Reverse => 0.0,
        };
        let mut stretch = Stretch {
            per_unit: 0.0,
            agreement: 0.0,
            motion_m: 0.0,
            travel: (ss / frames.len() as f64).sqrt(),
            lag_ms: lag,
            part: self.part,
            seen: ss,
            both: 0.0,
            felt: 0.0,
            raw_both,
            raw_felt,
            swing_seen,
            swing_felt,
            swing,
            noise,
            frames: frames.len(),
        };
        stretch.with_lever(&lever);
        Ok(stretch)
    }

    /// The accelerometer's account of the frames' motion (stripped of its
    /// quadratic as `seen`, the tracker's, has been), with the frames taken
    /// `lag` ms later than their times: its sums with `seen`, or `None` where
    /// the readings do not cover the frames so taken.
    fn felt_account(
        &self,
        turns: &Orientations,
        seen: &[Vec3],
        swings: &[Mat3],
        linear: bool,
        lag: f64,
    ) -> Option<Account> {
        let frames = turns.frames;
        let (first, last) = (frames.first()?.t_ms + lag, frames.last()?.t_ms + lag);
        let readings: Vec<&Reading> = self
            .readings
            .iter()
            .filter(|r| r.t_ms >= first - HOLE_MS && r.t_ms <= last + HOLE_MS)
            .collect();
        let covered = readings.first().is_some_and(|r| r.t_ms <= first)
            && readings.last().is_some_and(|r| r.t_ms >= last)
            && readings
                .windows(2)
                .all(|pair| pair[1].t_ms - pair[0].t_ms <= HOLE_MS);
        if !covered || readings.len() < 2 {
            return None;
        }
        // Each reading in the world, by the tracker's orientation when it
        // shows the phone (`lag` earlier).
        let mut world = Vec::with_capacity(readings.len());
        for r in &readings {
            let device = if linear { r.linear } else { r.with_gravity }?;
            world.push(
                turns
                    .at(r.t_ms - lag)
                    .mul_vec(&camera_axes(&device, r.screen_angle)),
            );
        }
        // Integrated twice, from the first reading on.
        let times: Vec<f64> = readings.iter().map(|r| r.t_ms).collect();
        let (places, speeds) = integrated(&times, &world);
        // Where that puts the phone at each frame.
        let felt: Vec<Vec3> = frames
            .iter()
            .map(|frame| between(&times, &places, &speeds, frame.t_ms + lag))
            .collect();
        let frame_times: Vec<f64> = frames.iter().map(|frame| frame.t_ms).collect();
        let felt = detrended(&frame_times, &felt)?;
        let (mut both, mut squared, mut swing_felt) = (0.0, 0.0, Vec3::zero());
        for ((s, f), d) in seen.iter().zip(&felt).zip(swings) {
            both += s.dot(f);
            squared += f.dot(f);
            swing_felt = swing_felt.add(&d.transpose().mul_vec(f));
        }
        Some(Account {
            lag,
            raw_both: both,
            raw_felt: squared,
            swing_felt,
            both,
            felt: squared,
            readings: times,
        })
    }
}

/// The accelerometer's account of a stretch with the frames taken `lag` ms
/// later: its sums with the tracker's (as made, and with the swing about the
/// camera taken out), and the times of the readings it was made from.
struct Account {
    lag: f64,
    raw_both: f64,
    raw_felt: f64,
    swing_felt: Vec3,
    both: f64,
    felt: f64,
    readings: Vec<f64>,
}

impl Account {
    /// The same with the swing of an accelerometer at `lever` taken out
    /// (`swing_seen` and `swing` as `Stretch` has them).
    fn less_swing(mut self, lever: &Vec3, swing_seen: &Vec3, swing: &Mat3) -> Self {
        self.both = self.raw_both - swing_seen.dot(lever);
        self.felt =
            self.raw_felt - 2.0 * self.swing_felt.dot(lever) + lever.dot(&swing.mul_vec(lever));
        self
    }

    /// Its correlation with the tracker's account, whose sum of squares is
    /// `seen`.
    fn agreement(&self, seen: f64) -> f64 {
        if self.felt > 0.0 {
            self.both / (seen * self.felt).sqrt()
        } else {
            0.0
        }
    }
}

/// The tracker's orientations over a stretch, and the turn from each frame to
/// the next, for the orientation at any time between them.
struct Orientations<'a> {
    frames: &'a [&'a Frame],
    turns: Vec<Vec3>,
}

impl<'a> Orientations<'a> {
    fn of(frames: &'a [&'a Frame]) -> Self {
        let turns = frames
            .windows(2)
            .map(|pair| rotation_vector(&pair[0].rotation.transpose().mul(&pair[1].rotation)))
            .collect();
        Orientations { frames, turns }
    }

    /// The orientation at a time, turned evenly between the frames either
    /// side (the first's or the last's beyond them).
    fn at(&self, t_ms: f64) -> Mat3 {
        let frames = self.frames;
        let after = frames.partition_point(|frame| frame.t_ms < t_ms);
        if after == 0 {
            return frames[0].rotation;
        }
        if after >= frames.len() {
            return frames[frames.len() - 1].rotation;
        }
        let (a, b) = (frames[after - 1], frames[after]);
        let share = (t_ms - a.t_ms) / (b.t_ms - a.t_ms);
        a.rotation
            .mul(&rotation_from_vector(&self.turns[after - 1].scale(share)))
    }
}

/// What stretches of one sign say together: their ratio (each weighing as
/// much as it says of the motion), how far their ratios spread (rms, as a
/// share of it), and how well the ratio is known (as a share of it;
/// stretches overlap by half, so two of them are taken to say as much as
/// one).
fn summed<'a>(stretches: impl Iterator<Item = &'a Stretch> + Clone) -> (f64, f64, f64) {
    let total: f64 = stretches.clone().map(|s| s.both.abs()).sum();
    let ratio = stretches.clone().map(|s| s.felt).sum::<f64>()
        / stretches.clone().map(|s| s.both).sum::<f64>();
    let spread = (stretches
        .clone()
        .map(|s| s.both.abs() * (s.per_unit - ratio).powi(2))
        .sum::<f64>()
        / total)
        .sqrt()
        / ratio.abs();
    let squares: f64 = stretches.map(|s| s.both * s.both).sum();
    let count = total * total / squares;
    let sure = spread / (0.5 * count).max(1.0).sqrt();
    (ratio, spread, sure)
}

/// How noisy readings are (metres per second squared, rms, each axis of
/// each reading), from their third differences (each four readings running,
/// weighed -1, 3, -3, 1): the middle of their sizes. A hand's sway hardly
/// changes over four readings, but its tremor and footfalls do, so readings
/// taken while the phone is carried come out noisier than they are (on the
/// iPhone's recordings typically 0.04 to 0.12 in motion, against 0.024 held
/// still; their quietest quarter of a second 0.015 to 0.036). `None` where
/// the readings leave a hole or lack the values.
fn noise_of(readings: &[&Reading]) -> Option<f64> {
    if readings.len() < 4
        || readings
            .windows(2)
            .any(|pair| pair[1].t_ms - pair[0].t_ms > HOLE_MS)
    {
        return None;
    }
    let linear = readings.iter().all(|r| r.linear.is_some());
    let values: Vec<Vec3> = readings
        .iter()
        .map(|r| if linear { r.linear } else { r.with_gravity })
        .collect::<Option<_>>()?;
    let mut sizes: Vec<f64> = values
        .windows(4)
        .flat_map(|four| {
            let d = four[3].sub(&four[0]).add(&four[1].sub(&four[2]).scale(3.0));
            [d.x.abs(), d.y.abs(), d.z.abs()]
        })
        .collect();
    sizes.sort_unstable_by(f64::total_cmp);
    let middle = sizes[sizes.len() / 2];
    // For white noise each difference has 20 times its variance; the middle
    // of the sizes of a normal variable is 0.6745 of its spread.
    Some(middle / 0.6745 / 20f64.sqrt())
}

/// What white noise of `sigma` (metres per second squared, rms) on each axis
/// of readings taken at `readings` (milliseconds) leaves in the
/// accelerometer's account: integrated twice, placed at the frames' times
/// `at` and stripped of its quadratic as the account is, its expected sum of
/// squares over the frames (square metres).
fn noise_energy(readings: &[f64], at: &[f64], sigma: f64) -> f64 {
    let n = readings.len();
    if n < 2 || at.is_empty() {
        return 0.0;
    }
    let mut pushed = vec![Vec3::zero(); n];
    let mut total = 0.0;
    for one in 0..n {
        // A reading of 1 at `one` alone, integrated twice as the readings
        // are and placed at the frames as they are.
        pushed[one] = Vec3::new(1.0, 0.0, 0.0);
        let (places, speeds) = integrated(readings, &pushed);
        pushed[one] = Vec3::zero();
        let felt: Vec<Vec3> = at
            .iter()
            .map(|t| between(readings, &places, &speeds, *t))
            .collect();
        if let Some(left) = detrended(at, &felt) {
            total += left.iter().map(|v| v.x * v.x).sum::<f64>();
        }
    }
    3.0 * sigma * sigma * total
}

/// Accelerations at `times` (milliseconds) integrated twice from the first
/// on (trapezoids): where the phone was then and how fast it went, from
/// where and how fast it went at the first.
fn integrated(times: &[f64], pushed: &[Vec3]) -> (Vec<Vec3>, Vec<Vec3>) {
    let mut places = Vec::with_capacity(times.len());
    let mut speeds = Vec::with_capacity(times.len());
    places.push(Vec3::zero());
    speeds.push(Vec3::zero());
    for i in 1..times.len() {
        let dt = (times[i] - times[i - 1]) / 1000.0;
        let speed = speeds[i - 1].add(&pushed[i - 1].add(&pushed[i]).scale(0.5 * dt));
        places.push(places[i - 1].add(&speeds[i - 1].add(&speed).scale(0.5 * dt)));
        speeds.push(speed);
    }
    (places, speeds)
}

/// Where the phone was at `t` (milliseconds) between the integrated
/// readings either side (the first's or the last's beyond them), by where
/// it was and how fast it went at each (a cubic: drawn straight between the
/// two, a sway of 2 Hz would come out half a percent short where a frame
/// fell halfway between readings 60 a second).
fn between(times: &[f64], places: &[Vec3], speeds: &[Vec3], t: f64) -> Vec3 {
    let after = times.partition_point(|r| *r < t).clamp(1, times.len() - 1);
    let (a, b) = (after - 1, after);
    let h = times[b] - times[a];
    let s = ((t - times[a]) / h).clamp(0.0, 1.0);
    let h = h / 1000.0;
    let (s2, s3) = (s * s, s * s * s);
    places[a]
        .scale(2.0 * s3 - 3.0 * s2 + 1.0)
        .add(&speeds[a].scale((s3 - 2.0 * s2 + s) * h))
        .add(&places[b].scale(-2.0 * s3 + 3.0 * s2))
        .add(&speeds[b].scale((s3 - s2) * h))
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

/// What is left of `values` (one at each time) once the quadratic in time
/// that fits them best is taken out, axis by axis. `None` for times that
/// do not spread.
#[allow(clippy::needless_range_loop)]
fn detrended(times: &[f64], values: &[Vec3]) -> Option<Vec<Vec3>> {
    let (first, last) = (*times.first()?, *times.last()?);
    let (middle, half) = (0.5 * (first + last), 0.5 * (last - first));
    if half <= 0.0 || times.len() < 4 {
        return None;
    }
    let mut normal = [[0.0; 3]; 3];
    let mut right = [[0.0; 3]; 3];
    for (t, value) in times.iter().zip(values) {
        let u = (t - middle) / half;
        let basis = [1.0, u, u * u];
        let value = [value.x, value.y, value.z];
        for j in 0..3 {
            for k in 0..3 {
                normal[j][k] += basis[j] * basis[k];
            }
            for (axis, v) in value.iter().enumerate() {
                right[axis][j] += basis[j] * v;
            }
        }
    }
    let mut fits = [[0.0; 3]; 3];
    for axis in 0..3 {
        fits[axis] = solve_linear(&normal, &right[axis])?;
    }
    Some(
        times
            .iter()
            .zip(values)
            .map(|(t, value)| {
                let u = (t - middle) / half;
                let fitted = |c: &[f64; 3]| c[0] + c[1] * u + c[2] * u * u;
                Vec3::new(
                    value.x - fitted(&fits[0]),
                    value.y - fitted(&fits[1]),
                    value.z - fitted(&fits[2]),
                )
            })
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::TAU;

    /// A hand swaying a phone: where it is (metres) at a time in seconds,
    /// and its acceleration.
    fn sway(t: f64) -> (Vec3, Vec3) {
        let wave = |amplitude: f64, hz: f64, phase: f64| {
            let w = TAU * hz;
            (
                amplitude * (w * t + phase).sin(),
                -amplitude * w * w * (w * t + phase).sin(),
            )
        };
        let x = [wave(0.05, 0.7, 0.0), wave(0.02, 1.9, 1.0)];
        let y = wave(0.015, 1.3, 0.5);
        let z = wave(0.01, 0.9, 2.0);
        (
            Vec3::new(x[0].0 + x[1].0, y.0, z.0),
            Vec3::new(x[0].1 + x[1].1, y.1, z.1),
        )
    }

    /// The phone turns slowly about its vertical axis as it sways.
    fn turned(t: f64) -> Mat3 {
        rotation_from_vector(&Vec3::new(0.0, 0.08 * (TAU * 0.4 * t).sin(), 0.02))
    }

    /// The device's axes from the rear camera's (the inverse of
    /// `camera_axes` for an upright screen).
    fn device_axes(camera: &Vec3) -> Vec3 {
        Vec3::new(camera.x, -camera.y, -camera.z)
    }

    struct Phone {
        /// Metres per unit of the tracker's world.
        per_unit: f64,
        /// The readings come with their sign reversed.
        reversed: bool,
        /// Only `accelerationIncludingGravity`.
        gravity_only: bool,
        /// Milliseconds between readings.
        every_ms: f64,
        /// Frames are stamped this late.
        delay_ms: f64,
        /// The phone is held still.
        still: bool,
        /// How large the sway is (1: `sway`'s).
        sway: f64,
        /// Each axis of each reading is off by up to this, evenly (metres
        /// per second squared: rms 0.58 of it).
        noise: f64,
        /// The readings show the phone this much later than the frames do
        /// (milliseconds).
        lag_ms: f64,
        /// The tracker's positions are off (metres, each axis, rms): by
        /// jitter, frame by frame...
        jitter_m: f64,
        /// ...by a wander over a second or two...
        wander_m: f64,
        /// ...and by steps every half second, as where a keyframe is taken
        /// (each axis up to this, evenly).
        steps_m: f64,
        /// Where the errors and the noise begin.
        seed: u64,
        /// How the stretches are worked out.
        fit: Fit,
        /// Only compare stretches: the world is never put in metres (as
        /// where the page has said what its scale is), and every stretch is
        /// in the tracker's first units.
        compare_only: bool,
        /// Where the accelerometer sits from the camera, in the camera's
        /// axes (metres).
        lever: Vec3,
        /// The phone is turned as it sways so as to keep this point (the
        /// world's axes, Y down, metres) in the middle of the picture, its
        /// X axis kept level, as a hand does that keeps something in view;
        /// otherwise `turned`.
        aim_at: Option<Vec3>,
        /// Whether the measure finds where the accelerometer sits.
        learn_lever: bool,
        /// The phone travels only as a hand's tremor turns it about a wrist
        /// here (the camera's axes at rest, metres), and does not sway.
        wrist: Option<Vec3>,
    }

    impl Phone {
        fn iphone(per_unit: f64) -> Self {
            Phone {
                per_unit,
                reversed: true,
                gravity_only: false,
                every_ms: 1000.0 / 60.0,
                delay_ms: 35.0,
                still: false,
                sway: 1.0,
                noise: 0.02,
                lag_ms: 0.0,
                jitter_m: 0.0,
                wander_m: 0.0,
                steps_m: 0.0,
                seed: 0x2545F4914F6CDD1D,
                fit: Fit::Now,
                compare_only: false,
                lever: Vec3::zero(),
                aim_at: None,
                learn_lever: true,
                wrist: None,
            }
        }
    }

    /// Numbers from -1 to 1, evenly, from a seed.
    struct Numbers(u64);

    impl Numbers {
        /// Seeds that differ little give numbers that do not.
        fn from_seed(seed: u64) -> Self {
            let mut z = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            Numbers((z ^ (z >> 31)) | 1)
        }

        fn next(&mut self) -> f64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            (self.0 % 2001) as f64 / 1000.0 - 1.0
        }
    }

    /// Run `seconds` of a phone at 30 frames a second; return the factor
    /// the measure asked for (and at which second), and the measure.
    fn run(phone: &Phone, seconds: f64) -> (Option<(f64, f64)>, Metres) {
        let (asked, metres, _) = run_drifting(phone, seconds, &|_| 1.0);
        (first_measure(&asked), metres)
    }

    /// The factor the world was put in metres with, and when.
    fn first_measure(asked: &[(Measured, f64)]) -> Option<(f64, f64)> {
        asked.iter().find_map(|(asked, at)| match asked {
            Measured::World(factor) => Some((*factor, *at)),
            Measured::Part(_) => None,
        })
    }

    /// As `run`, with the tracker's map coming away from the scale it was
    /// given as the session goes on: at `t` seconds its positions are
    /// `drift(t)` times what they would be. Every factor asked for is
    /// applied to the positions from then on; all that was asked is
    /// returned, with when, and every stretch compared.
    fn run_drifting(
        phone: &Phone,
        seconds: f64,
        drift: &dyn Fn(f64) -> f64,
    ) -> (Vec<(Measured, f64)>, Metres, Vec<Stretch>) {
        let mut metres = Metres::new();
        metres.fit = phone.fit;
        metres.told = phone.compare_only;
        metres.learn_lever = phone.learn_lever;
        let up = Vec3::new(0.0, -1.0, 0.0);
        let mut next_reading = -0.2;
        let mut asked = Vec::new();
        let mut compared = Vec::new();
        let mut applied = 1.0;
        let mut noise = Numbers::from_seed(phone.seed);
        let mut errors = Numbers::from_seed(phone.seed ^ 0x5851_F42D_4C95_7F2D);
        // A hand's tremor: a degree or two about each axis.
        let tremor = |t: f64| {
            rotation_from_vector(&Vec3::new(
                0.025 * (TAU * 1.1 * t + 0.3).sin() + 0.008 * (TAU * 3.1 * t).sin(),
                0.03 * (TAU * 0.8 * t + 1.0).sin() + 0.006 * (TAU * 2.6 * t + 0.4).sin(),
                0.015 * (TAU * 1.7 * t + 2.0).sin(),
            ))
        };
        let about_the_wrist = |t: f64| {
            let wrist = phone.wrist.unwrap_or(Vec3::zero());
            wrist.sub(&tremor(t).mul_vec(&wrist))
        };
        let place = |t: f64| {
            if phone.still {
                (Vec3::zero(), Vec3::zero())
            } else if phone.wrist.is_some() {
                let h = 0.001;
                let pushed = about_the_wrist(t + h)
                    .sub(&about_the_wrist(t).scale(2.0))
                    .add(&about_the_wrist(t - h))
                    .scale(1.0 / (h * h));
                (about_the_wrist(t), pushed)
            } else {
                let (at, pushed) = sway(t);
                (at.scale(phone.sway), pushed.scale(phone.sway))
            }
        };
        let turn = |t: f64| match phone.aim_at {
            _ if phone.wrist.is_some() => tremor(t),
            Some(target) => {
                let z = target.sub(&place(t).0).normalize();
                let x = Vec3::new(0.0, 1.0, 0.0).cross(&z).normalize();
                let y = z.cross(&x);
                Mat3::new(x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z)
            }
            None => turned(t),
        };
        // The accelerometer's own acceleration beyond the camera's: its
        // swing about the camera, twice differentiated.
        let swung = |t: f64| {
            let h = 0.001;
            let at = |u: f64| turn(u).mul_vec(&phone.lever);
            at(t + h)
                .sub(&at(t).scale(2.0))
                .add(&at(t - h))
                .scale(1.0 / (h * h))
        };
        // The tracker's errors: a wander of three slow waves on each axis
        // (rms `wander_m`), steps every half second, and jitter.
        let phases: Vec<f64> = (0..9).map(|_| errors.next() * TAU).collect();
        let wander = |t: f64| {
            let wave = |axis: usize| {
                [0.31, 0.77, 1.23]
                    .iter()
                    .enumerate()
                    .map(|(k, hz)| (TAU * hz * t + phases[3 * axis + k]).sin())
                    .sum::<f64>()
                    * phone.wander_m
                    / 1.5f64.sqrt()
            };
            Vec3::new(wave(0), wave(1), wave(2))
        };
        let mut step = Vec3::zero();
        let jitter = phone.jitter_m * 3f64.sqrt();
        let frames = (seconds * 30.0) as usize;
        for i in 0..frames {
            let shown = i as f64 / 30.0;
            let stamped_ms = shown * 1000.0 + phone.delay_ms;
            while next_reading * 1000.0 <= stamped_ms {
                let t = next_reading;
                // What the readings show at `t` happened `lag_ms` before.
                let then = t - phone.lag_ms / 1000.0;
                let world = place(then).1.add(&swung(then));
                let felt = if phone.gravity_only {
                    // What an accelerometer feels: its acceleration and the
                    // floor's push against gravity.
                    world.add(&up.scale(9.81))
                } else {
                    world
                };
                let mut device = device_axes(&turn(then).transpose().mul_vec(&felt));
                device = device
                    .add(&Vec3::new(noise.next(), noise.next(), noise.next()).scale(phone.noise));
                if phone.reversed {
                    device = device.scale(-1.0);
                }
                let values = [device.x, device.y, device.z];
                let none = [f64::NAN; 3];
                let (linear, with_gravity) = if phone.gravity_only {
                    (none, values)
                } else {
                    (values, none)
                };
                metres.push(t * 1000.0, linear, with_gravity, 0.0);
                next_reading += phone.every_ms / 1000.0;
            }
            if i % 15 == 0 {
                step = Vec3::new(errors.next(), errors.next(), errors.next()).scale(phone.steps_m);
            }
            let off = wander(shown)
                .add(&step)
                .add(&Vec3::new(errors.next(), errors.next(), errors.next()).scale(jitter));
            let centre = place(shown)
                .0
                .add(&off)
                .scale(drift(shown) * applied / phone.per_unit);
            if let Some(measured) = metres.note_frame(
                Some(stamped_ms),
                phone.delay_ms,
                &turn(shown),
                &centre,
                true,
                true,
                0,
            ) {
                applied *= match measured {
                    Measured::World(factor) | Measured::Part(factor) => factor,
                };
                asked.push((measured, shown));
            }
            compared.extend(metres.last_stretch());
        }
        (asked, metres, compared)
    }

    /// The first measure made over each of `seeds` (mean, and each),
    /// with a phone made by `phone` from the seed.
    fn first_measures(seeds: u64, phone: &dyn Fn(u64) -> Phone) -> (f64, Vec<f64>) {
        let taken: Vec<f64> = (1..=seeds)
            .map(|seed| {
                let phone = phone(seed);
                let (taken, _) = run(&phone, 10.0);
                taken.expect("the measure is taken").0 / phone.per_unit
            })
            .collect();
        (taken.iter().sum::<f64>() / taken.len() as f64, taken)
    }

    /// A phone with its accelerometer 2 cm across and 5 cm down from the
    /// camera (as `tests/common`'s `AccelModel::iphone`), swayed while it
    /// keeps a point on a table 30 cm ahead and 32 cm below in the middle
    /// of the picture (as in `tests/tape_ground_truth.rs`).
    fn aimed_with_a_lever(seed: u64) -> Phone {
        Phone {
            lever: Vec3::new(0.02, 0.05, 0.0),
            aim_at: Some(Vec3::new(0.0, 0.32, 0.30)),
            seed,
            ..Phone::iphone(0.7)
        }
    }

    #[test]
    fn an_accelerometer_off_the_camera_does_not_make_the_world_long() {
        let (unheeded, _) = first_measures(6, &|seed| Phone {
            learn_lever: false,
            ..aimed_with_a_lever(seed)
        });
        let (taken, each) = first_measures(6, &aimed_with_a_lever);
        println!("unheeded {unheeded:.4}, found {taken:.4} {each:?}");
        // Unheeded, the swing came out as distance.
        assert!(unheeded > 1.03, "{unheeded}");
        assert!((taken - 1.0).abs() < 0.01, "{taken} {each:?}");
        for one in each {
            assert!((one - 1.0).abs() < 0.02, "{one}");
        }
        // And it is found where it is (WebKit's readings give it reversed).
        let (_, metres) = run(&aimed_with_a_lever(3), 10.0);
        let at = metres.lever();
        println!("found at {at:?}");
        assert!((at.x + 0.02).abs() < 0.005, "{at:?}");
    }

    #[test]
    fn a_phone_turned_about_the_wrist_is_measured_with_its_accelerometer_off_the_camera() {
        // Held out, it travels only as the hand trembles (a few millimetres),
        // its accelerometer 4.5 cm to the camera's left, as on the iPhone's
        // recordings, and 3 cm below it, towards the wrist: the turning
        // cannot tell how far it lies along the line to the wrist, and only
        // the phone's thinness says it is not ahead of the camera or behind
        // it (`LEVER_HELD`). Every stretch is compared in the tracker's
        // first units.
        let phone = |learn_lever: bool| Phone {
            wrist: Some(Vec3::new(0.0, 0.06, -0.14)),
            lever: Vec3::new(-0.045, 0.03, 0.002),
            compare_only: true,
            learn_lever,
            ..Phone::iphone(0.7)
        };
        let measured = |learn: bool| {
            let phone = phone(learn);
            let (_, metres) = run(&phone, 12.0);
            (
                metres.per_unit().expect("stretches agreed") / phone.per_unit,
                metres.lever(),
            )
        };
        let (unheeded, _) = measured(false);
        let (taken, at) = measured(true);
        println!("unheeded {unheeded:.4}, found {taken:.4} with the accelerometer at {at:?}");
        assert!((unheeded - 1.0).abs() > 0.03, "{unheeded}");
        assert!((taken - 1.0).abs() < 0.02, "{taken}");
        assert!(
            (at.x - 0.045).abs() < 0.005 && (at.y + 0.03).abs() < 0.005 && at.z.abs() < 0.005,
            "{at:?}"
        );
    }

    #[test]
    fn a_swaying_phone_gives_metres_per_unit() {
        let (taken, metres) = run(&Phone::iphone(0.7), 8.0);
        let (factor, at) = taken.expect("the measure is taken");
        assert!((factor - 0.7).abs() < 0.02, "{factor}");
        assert!(at < 6.0, "taken at {at} s");
        assert_eq!(metres.units(), Units::Metres);
        assert_eq!(metres.reversed(), Some(true));
        assert_eq!(metres.waiting_for(), Waiting::Nothing);
    }

    #[test]
    fn the_sign_is_found_either_way() {
        let phone = Phone {
            reversed: false,
            ..Phone::iphone(2.5)
        };
        let (taken, metres) = run(&phone, 8.0);
        let (factor, _) = taken.expect("the measure is taken");
        assert!((factor - 2.5).abs() < 0.07, "{factor}");
        assert_eq!(metres.reversed(), Some(false));
    }

    #[test]
    fn readings_with_gravity_do_as_well() {
        let phone = Phone {
            gravity_only: true,
            ..Phone::iphone(1.2)
        };
        let (taken, _) = run(&phone, 8.0);
        let (factor, _) = taken.expect("the measure is taken");
        assert!((factor - 1.2).abs() < 0.04, "{factor}");
    }

    #[test]
    fn a_phone_held_still_is_not_measured() {
        let phone = Phone {
            still: true,
            ..Phone::iphone(1.0)
        };
        let (taken, metres) = run(&phone, 8.0);
        assert_eq!(taken, None);
        assert_eq!(metres.units(), Units::Assumed);
        assert_eq!(metres.waiting_for(), Waiting::Motion);
        assert_eq!(metres.progress(), 0.0);
    }

    #[test]
    fn readings_far_apart_are_not_enough() {
        let phone = Phone {
            every_ms: 180.0,
            ..Phone::iphone(1.0)
        };
        let (taken, metres) = run(&phone, 8.0);
        assert_eq!(taken, None);
        assert_eq!(metres.waiting_for(), Waiting::Readings);
    }

    #[test]
    fn without_readings_or_times_nothing_is_measured() {
        let mut metres = Metres::new();
        let none = metres.note_frame(
            Some(0.0),
            40.0,
            &Mat3::identity(),
            &Vec3::zero(),
            true,
            true,
            0,
        );
        assert_eq!(none, None);
        assert_eq!(metres.waiting_for(), Waiting::Readings);
        metres.push(0.0, [0.0; 3], [f64::NAN; 3], 0.0);
        metres.note_frame(None, 40.0, &Mat3::identity(), &Vec3::zero(), true, true, 0);
        assert_eq!(metres.waiting_for(), Waiting::Times);
    }

    #[test]
    fn a_pose_that_keeps_jumping_is_not_measured() {
        let mut metres = Metres::new();
        let phone = Phone::iphone(1.0);
        let mut next_reading = 0.0;
        for i in 0..300 {
            let shown = i as f64 / 30.0;
            while next_reading <= shown {
                let a = device_axes(&sway(next_reading).1).scale(-1.0);
                metres.push(next_reading * 1000.0, [a.x, a.y, a.z], [f64::NAN; 3], 0.0);
                next_reading += phone.every_ms / 1000.0;
            }
            // Held back every second or so.
            let steady = i % 40 != 0;
            let taken = metres.note_frame(
                Some(shown * 1000.0),
                0.0,
                &Mat3::identity(),
                &sway(shown).0,
                true,
                steady,
                0,
            );
            assert_eq!(taken, None);
        }
        assert_eq!(metres.waiting_for(), Waiting::Tracking);
    }

    #[test]
    fn with_nothing_mapped_the_measure_waits_for_motion() {
        let mut metres = Metres::new();
        metres.push(0.0, [0.0; 3], [f64::NAN; 3], 0.0);
        for i in 0..UNSTEADY_FRAMES {
            let t = Some(i as f64 * 33.0);
            metres.note_frame(t, 0.0, &Mat3::identity(), &Vec3::zero(), false, true, 0);
        }
        assert_eq!(metres.waiting_for(), Waiting::Motion);
        // Mapped, but every frame held back.
        for i in 0..UNSTEADY_FRAMES {
            let t = Some(1000.0 + i as f64 * 33.0);
            metres.note_frame(t, 0.0, &Mat3::identity(), &Vec3::zero(), true, false, 0);
        }
        assert_eq!(metres.waiting_for(), Waiting::Tracking);
    }

    #[test]
    fn a_rescaled_world_keeps_what_was_found_in_its_new_units() {
        let mut metres = Metres::new();
        for _ in 0..3 {
            metres.stretches.push_back(Stretch {
                per_unit: -0.5,
                agreement: -0.99,
                motion_m: 0.02,
                travel: 0.04,
                lag_ms: 0.0,
                part: 0,
                seen: 4.0,
                both: -2.0,
                felt: 1.0,
                ..Stretch::plain(-2.0, 1.0)
            });
        }
        assert_eq!(metres.per_unit(), Some(0.5));
        // Every position doubled: a unit is half as long.
        metres.rescaled(Some(2.0));
        assert!((metres.per_unit().unwrap() - 0.25).abs() < 1e-12);
        metres.rescaled(None);
        assert_eq!(metres.per_unit(), None);
    }

    #[test]
    fn a_world_that_keeps_its_scale_is_measured_once() {
        let (asked, metres, _) = run_drifting(&Phone::iphone(0.7), 30.0, &|_| 1.0);
        assert_eq!(asked.len(), 1, "{asked:?}");
        assert!(matches!(asked[0].0, Measured::World(_)));
        assert_eq!(metres.measured_again(), 0);
        let since = metres.per_unit().expect("stretches agreed since");
        assert!((since - 1.0).abs() < 0.03, "{since}");
    }

    #[test]
    fn a_part_that_comes_away_from_metres_is_measured_again() {
        // From 12 s on, a unit of the map is 1.15 metres: what the tracker
        // maps there is 15% too small.
        let drift = |t: f64| if t < 12.0 { 1.0 } else { 1.0 / 1.15 };
        let (asked, metres, _) = run_drifting(&Phone::iphone(0.7), 24.0, &drift);
        assert!(matches!(asked[0].0, Measured::World(_)), "{asked:?}");
        let again: Vec<(f64, f64)> = asked
            .iter()
            .filter_map(|(asked, at)| match asked {
                Measured::Part(factor) => Some((*factor, *at)),
                Measured::World(_) => None,
            })
            .collect();
        assert_eq!(again.len(), 1, "{asked:?}");
        let (factor, at) = again[0];
        assert!((factor - 1.15).abs() < 0.03, "{factor}");
        assert!(at > 12.0 && at < 19.0, "measured again at {at} s");
        assert_eq!(metres.measured_again(), 1);
        assert_eq!(metres.units(), Units::Metres);
    }

    #[test]
    fn a_part_is_measured_again_only_where_the_camera_travelled() {
        // Swayed a quarter as far: about 8 mm, as when a phone is only
        // turned from one thing to another and the hand moves with it. The
        // world is put in metres, but the part that comes away from them
        // at 12 s is not measured again from that.
        let drift = |t: f64| if t < 12.0 { 1.0 } else { 1.0 / 1.15 };
        let phone = Phone {
            sway: 0.25,
            ..Phone::iphone(0.7)
        };
        let (asked, metres, compared) = run_drifting(&phone, 24.0, &drift);
        assert!(matches!(asked[0].0, Measured::World(_)), "{asked:?}");
        assert_eq!(asked.len(), 1, "{asked:?}");
        assert_eq!(metres.measured_again(), 0);
        // Not for want of stretches that agree.
        let late: Vec<&Stretch> = compared
            .iter()
            .filter(|s| s.agreement.abs() >= AGREEMENT && s.travel < AGAIN_TRAVEL)
            .collect();
        assert!(late.len() >= 8, "{} stretches agreed", late.len());
    }

    #[test]
    fn a_part_carried_over_takes_its_stretches_with_it() {
        let mut metres = Metres::new();
        let stretch = |part: u32, per_unit: f64| Stretch {
            per_unit,
            agreement: 0.99,
            motion_m: 0.02,
            travel: 0.02,
            lag_ms: 0.0,
            part,
            seen: 4.0,
            both: 4.0 * per_unit,
            felt: 4.0 * per_unit * per_unit,
            ..Stretch::plain(4.0 * per_unit, 4.0 * per_unit * per_unit)
        };
        metres.units = Units::Metres;
        metres.reversed = Some(false);
        metres.part = 0;
        for _ in 0..3 {
            metres.stretches.push_back(stretch(0, 1.0));
            metres.stretches.push_back(stretch(1, 0.8));
        }
        // On part 0, only part 0's stretches count.
        assert!((metres.per_unit().unwrap() - 1.0).abs() < 1e-12);
        // Part 1 is carried into part 0, every position of it made 0.8
        // times as large: a unit of it was 0.8 metres, and is now 1.
        metres.carried(1, 0, 0.8);
        assert!((metres.per_unit().unwrap() - 1.0).abs() < 1e-12);
        assert!(metres.stretches.iter().all(|s| s.part == 0));
        // Six that agree on 1 ask for nothing.
        assert_eq!(metres.again(0), None);
    }

    #[test]
    fn the_page_word_holds_once_given_after_the_measure() {
        let (_, mut metres) = run(&Phone::iphone(0.7), 8.0);
        assert_eq!(metres.units(), Units::Metres);
        metres.told(2.0);
        assert_eq!(metres.units(), Units::Assumed);
        assert_eq!(metres.waiting_for(), Waiting::Nothing);
        metres.reset();
        assert_eq!(metres.units(), Units::Assumed);
        assert_eq!(metres.reversed(), Some(true));
    }

    /// A hand whose phone's tracker is off as on the iPhone's recordings:
    /// jitter, a wander and steps at keyframes, together a few percent of a
    /// smaller sway than `sway`'s (the two accounts' correlation is then 0.97
    /// to 0.99, as there).
    fn rough_tracker(seed: u64) -> Phone {
        Phone {
            sway: 0.6,
            jitter_m: 0.001,
            wander_m: 0.003,
            steps_m: 0.002,
            seed,
            ..Phone::iphone(0.7)
        }
    }

    /// A sway of 2 mm (rms) with the accelerometer's noise at the level
    /// taken for it: its noise is a few percent of what it feels.
    fn noisy_accelerometer(seed: u64) -> Phone {
        Phone {
            sway: 0.06,
            noise: ACCEL_NOISE * 3f64.sqrt(),
            seed,
            ..Phone::iphone(0.7)
        }
    }

    /// Readings that show the phone 25 ms after the frames do.
    fn late_readings(seed: u64) -> Phone {
        Phone {
            lag_ms: 25.0,
            seed,
            ..Phone::iphone(0.7)
        }
    }

    /// All of these at once.
    fn all_together(seed: u64) -> Phone {
        Phone {
            noise: ACCEL_NOISE * 3f64.sqrt(),
            lag_ms: 25.0,
            ..rough_tracker(seed)
        }
    }

    /// What the stretches of `seconds` of each of `seeds` phones say
    /// together, worked out `fit`'s way, against the truth (1 is right): a
    /// stretch's errors happen to go with or against the motion, and over
    /// half a minute and several hands what is left is the way's own.
    fn in_the_long_run(seeds: u64, seconds: f64, fit: Fit, phone: &dyn Fn(u64) -> Phone) -> f64 {
        let (mut felt, mut both) = (0.0, 0.0);
        let mut truth = 0.0;
        for seed in 1..=seeds {
            let phone = Phone {
                fit,
                compare_only: true,
                ..phone(seed)
            };
            truth = phone.per_unit;
            let (asked, _, compared) = run_drifting(&phone, seconds, &|_| 1.0);
            assert!(asked.is_empty());
            for stretch in compared
                .iter()
                .filter(|s| s.agreement.abs() >= AGREEMENT && s.motion_m >= LEAST_MOTION_M)
            {
                felt += stretch.felt;
                both += stretch.both.abs();
            }
        }
        felt / both / truth
    }

    /// `cargo test --lib metres::tests::report -- --ignored --nocapture`:
    /// each kind of error, the measure as now, as before, and by the
    /// reverse fit alone; over half a minute, and as first taken.
    #[test]
    #[ignore]
    fn report() {
        let kinds: [(&str, &dyn Fn(u64) -> Phone); 4] = [
            ("a rough tracker", &rough_tracker),
            ("a noisy accelerometer", &noisy_accelerometer),
            ("late readings", &late_readings),
            ("all together", &all_together),
        ];
        for (name, phone) in kinds {
            let long = |fit| in_the_long_run(8, 30.0, fit, phone);
            println!(
                "{name}: over 30 s, now {:.4}, before {:.4}, reverse {:.4}",
                long(Fit::Now),
                long(Fit::Forward),
                long(Fit::Reverse)
            );
            let (now, each) = first_measures(12, phone);
            let before = |seed| Phone {
                fit: Fit::Forward,
                ..phone(seed)
            };
            let (was, each_was) = first_measures(12, &before);
            println!("  first taken: now {now:.4} {each:.3?}\n  before {was:.4} {each_was:.3?}");
        }
        // What working a stretch out costs (with --release, as shipped): a
        // stretch's readings and frames, compared again and again.
        let mut metres = Metres::new();
        for i in 0..140 {
            let t = -0.2 + i as f64 / 60.0;
            let a = device_axes(&sway(t).1);
            metres.push(t * 1000.0, [a.x, a.y, a.z], [f64::NAN; 3], 0.0);
        }
        for i in 0..61 {
            let t = i as f64 / 30.0;
            metres.frames.push_back(Frame {
                t_ms: t * 1000.0,
                rotation: Mat3::identity(),
                centre: sway(t).0,
            });
        }
        let runs = 200;
        let started = std::time::Instant::now();
        for _ in 0..runs {
            assert!(metres.compare(0.0, 2000.0).is_ok());
        }
        let each = started.elapsed().as_secs_f64() * 1000.0 / runs as f64;
        println!("a stretch of 61 frames and 140 readings worked out in {each:.3} ms");
    }

    #[test]
    fn errors_in_the_trackers_positions_do_not_make_the_world_small() {
        let now = in_the_long_run(8, 30.0, Fit::Now, &rough_tracker);
        let before = in_the_long_run(8, 30.0, Fit::Forward, &rough_tracker);
        assert!(before < 0.98, "the forward fit made it {before}");
        assert!((now - 1.0).abs() < 0.01, "{now}");
        let (first, each) = first_measures(12, &rough_tracker);
        assert!((first - 1.0).abs() < 0.02, "{first} ({each:?})");
    }

    #[test]
    fn the_accelerometers_noise_is_not_put_down_to_the_tracker() {
        let now = in_the_long_run(8, 30.0, Fit::Now, &noisy_accelerometer);
        let reverse = in_the_long_run(8, 30.0, Fit::Reverse, &noisy_accelerometer);
        assert!(reverse > 1.015, "the reverse fit made it {reverse}");
        assert!((now - 1.0).abs() < 0.01, "{now}");
    }

    #[test]
    fn a_lag_in_the_readings_is_found() {
        let (now, each) = first_measures(4, &late_readings);
        for one in &each {
            assert!((one - 1.0).abs() < 0.01, "{each:?}");
        }
        let before = |seed| Phone {
            fit: Fit::Forward,
            ..late_readings(seed)
        };
        let (was, _) = first_measures(4, &before);
        assert!(was < 0.99, "the forward fit was {was}");
        assert!((now - 1.0).abs() < 0.005, "{now}");
        let (_, _, compared) = run_drifting(&late_readings(1), 10.0, &|_| 1.0);
        for stretch in compared {
            assert!((stretch.lag_ms - 25.0).abs() < 6.0, "{stretch:?}");
        }
    }

    #[test]
    fn all_of_it_at_once() {
        let now = in_the_long_run(8, 30.0, Fit::Now, &all_together);
        let before = in_the_long_run(8, 30.0, Fit::Forward, &all_together);
        assert!(before < 0.97, "the forward fit made it {before}");
        assert!((now - 1.0).abs() < 0.01, "{now}");
        let (first, each) = first_measures(12, &all_together);
        assert!((first - 1.0).abs() < 0.02, "{first} ({each:?})");
    }

    #[test]
    fn the_noise_taken_for_the_readings_is_their_quietest() {
        // Noisier than `ACCEL_NOISE` even held still: that is taken, or
        // most of it (the least of twenty windows' estimates comes out
        // below the truth).
        let mut metres = Metres::new();
        let mut noise = Numbers::from_seed(7);
        for i in 0..300 {
            let a = [noise.next(), noise.next(), noise.next()].map(|v| v * 0.1);
            metres.push(i as f64 * 1000.0 / 60.0, a, [f64::NAN; 3], 0.0);
        }
        let taken = metres.noise() / (0.1 / 3f64.sqrt());
        assert!(taken > 0.6 && taken <= 1.0, "{taken}");
        // Quieter: `ACCEL_NOISE` stands.
        let phone = Phone {
            noise: 0.01,
            still: true,
            ..Phone::iphone(1.0)
        };
        let (_, metres) = run(&phone, 4.0);
        assert_eq!(metres.noise(), ACCEL_NOISE);
    }

    #[test]
    fn the_noise_left_in_the_accelerometers_account_is_as_worked_out() {
        // Readings of nothing but noise, through the account itself, against
        // `noise_energy`.
        let frames: Vec<Frame> = (0..61)
            .map(|i| Frame {
                t_ms: i as f64 * 1000.0 / 30.0,
                rotation: Mat3::identity(),
                centre: Vec3::new(i as f64, 0.0, 0.0),
            })
            .collect();
        let frames: Vec<&Frame> = frames.iter().collect();
        let turns = Orientations::of(&frames);
        let seen = detrended(
            &frames.iter().map(|f| f.t_ms).collect::<Vec<_>>(),
            &frames.iter().map(|f| f.centre).collect::<Vec<_>>(),
        )
        .unwrap();
        let sigma = 0.05;
        let (mut total, mut worked_out) = (0.0, 0.0);
        let trials = 300;
        for trial in 0..trials {
            let mut metres = Metres::new();
            let mut noise = Numbers::from_seed(1000 + trial);
            for i in 0..140 {
                let a = [noise.next(), noise.next(), noise.next()].map(|v| v * sigma * 3f64.sqrt());
                metres.push(-200.0 + i as f64 * 1000.0 / 60.0, a, [f64::NAN; 3], 0.0);
            }
            let swings = vec![Mat3::zeros(); frames.len()];
            let account = metres
                .felt_account(&turns, &seen, &swings, true, 0.0)
                .unwrap();
            total += account.felt;
            let times: Vec<f64> = frames.iter().map(|f| f.t_ms).collect();
            worked_out = noise_energy(&account.readings, &times, sigma);
        }
        let mean = total / trials as f64;
        assert!(
            (mean / worked_out - 1.0).abs() < 0.1,
            "{mean} against {worked_out}"
        );
    }

    #[test]
    fn a_quadratic_leaves_nothing_behind() {
        let times: Vec<f64> = (0..20).map(|i| i as f64 * 33.0).collect();
        let values: Vec<Vec3> = times
            .iter()
            .map(|t| Vec3::new(1.0 + 0.1 * t, -2.0 + 0.003 * t * t, 5.0))
            .collect();
        for left in detrended(&times, &values).unwrap() {
            assert!(left.norm() < 1e-9, "{left:?}");
        }
    }
}
