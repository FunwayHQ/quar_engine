//! The phone's gyroscope as a second witness of rotation.
//!
//! A gyroscope measures how fast the device turns, hundreds of times more
//! steadily than a camera can tell from one frame to the next. What it does
//! not come with, in a browser, is a dependable description of itself:
//!
//! - The standard says the three rates are about the device's Z, X and Y
//!   axes ("alpha", "beta", "gamma"). WebKit, and so every browser on an
//!   iPhone, reports them about X, Y and Z instead.
//! - A camera frame reaches the page some tens of milliseconds after the
//!   motion it shows, by an amount that differs between devices.
//!
//! So nothing is assumed. Readings are kept as the browser reported them,
//! and each combination of axis order and delay is treated as a way of
//! reading them. Every such reading says how the camera turned since the
//! keyframe, and is weighed against the one thing in a frame that owes
//! nothing to any estimate: the matches themselves. Either the turn alone
//! puts the keyframe's points where they are now seen, or it does so
//! together with some direction of travel, or the reading is wrong.
//!
//! The camera's own account of its turning is deliberately not what the
//! gyroscope is held to. A camera sliding past a flat or distant scene sees
//! what it would see if it turned, and takes the one for the other; held to
//! that, a gyroscope that rightly reports no turn would be thrown out
//! exactly where it is needed most.
//!
//! Only when one axis order clearly explains the matches, and the other does
//! not do as well, is the gyroscope believed; from then on the tracker asks
//! it how the camera turned between any two frames. The weighing goes on
//! while it is in use, with old evidence fading: the delay keeps settling,
//! and a gyroscope that stops agreeing is dropped again. If no reading ever
//! agrees, the gyroscope is left out and the tracker carries on with the
//! camera alone.
//!
//! There is a second witness: gravity, as the accelerometer feels it, turns
//! under the phone just as the gyroscope says, or its axes are others. It is
//! not enough by itself (of 1846 starts in recordings it had the axes wrong
//! in 22, by a jolt or a hole in the readings). But where it and the picture
//! are for the same axis order, the picture need not explain nearly all it
//! sees: on a brisk walk the matches are poor just while the gyroscope is
//! wanted, and the right reading was refused for up to twenty seconds.

use std::collections::VecDeque;

use super::essential_pure::{rotation_from_vector, sampson_distance};
use super::linalg::{jacobi_eigen_symmetric, Mat3, Vec2, Vec3};
use super::rotation_fit::{pairs, rotation_residual};

/// How the browser names the gyroscope's axes. The two names are the engine's
/// own: `Standard` is the order the W3C's text gave when this was written;
/// its draft of 18 November 2026 has the other, as WebKit always had. Both
/// are tried on every device.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AxisOrder {
    /// Alpha about Z, beta about X, gamma about Y.
    Standard,
    /// Alpha about X, beta about Y, gamma about Z.
    WebKit,
}

impl AxisOrder {
    /// Short name, for status reports.
    pub fn name(&self) -> &'static str {
        match self {
            AxisOrder::Standard => "standard",
            AxisOrder::WebKit => "webkit",
        }
    }
}

/// Whether the gyroscope is being used, and if not, why not.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GyroStatus {
    /// No readings have arrived.
    None,
    /// Readings are arriving and being weighed against the picture.
    Checking,
    /// One way of reading the gyroscope explains the picture: it is in use.
    Used,
    /// The phone has turned plenty and no way of reading the gyroscope
    /// explains the picture. It is left out, and stays on trial.
    Rejected,
}

impl GyroStatus {
    /// Short name, for status reports.
    pub fn name(&self) -> &'static str {
        match self {
            GyroStatus::None => "none",
            GyroStatus::Checking => "checking",
            GyroStatus::Used => "used",
            GyroStatus::Rejected => "rejected",
        }
    }
}

/// One reading, as the browser reported it.
#[derive(Debug, Clone, Copy)]
struct Reading {
    /// Time in milliseconds on the page's clock.
    t_ms: f64,
    /// `rotationRate.alpha`, `.beta`, `.gamma` in radians per second.
    reported: [f64; 3],
    /// How far the screen was turned from the device's natural position, in
    /// radians.
    screen_angle: f64,
}

/// Delays tried, in milliseconds: how long after the motion it shows a frame
/// is stamped, by the gyroscope's clock. Found on an iPhone: about 40. A
/// little below zero is possible where the gyroscope's own readings are
/// stamped late. The delay in use is found between these values, from how
/// well each of them does.
const DELAYS_MS: [f64; 14] = [
    -20.0, -10.0, 0.0, 10.0, 20.0, 30.0, 40.0, 50.0, 60.0, 70.0, 80.0, 100.0, 120.0, 150.0,
];

/// The delay to expect when nothing says otherwise (an iPhone's), and what
/// each millisecond away from it costs a reading at the outset, as a share
/// of the matches. The cost fades as frames are weighed (as the square of
/// `DELAY_SETTLES_OVER` against that many frames more than were weighed), so
/// that it decides while the picture has said little about the delay, which
/// it does only where the turn rate changes, and is all but gone once the
/// picture has had its say: by then the cost of a reading rises by a
/// hundredth or more within ten milliseconds of the true delay, and this by
/// a twentieth of that.
const USUAL_DELAY_MS: f64 = 40.0;
const COST_OF_AN_UNUSUAL_DELAY: f64 = 0.004;
const DELAY_SETTLES_OVER: f64 = 10.0;

/// Readings older than this are of no more use here. (A keyframe lasts a
/// second and a half at most, and the turn since it began must stay within
/// reach.)
const KEEP_MS: f64 = 3000.0;
/// They are kept for longer than that: once they are believed, the solver is
/// told of all that was read while they were on trial (`so_far.rs`).
pub(super) const KEEP_FOR_THE_SOLVER_MS: f64 = 12_000.0;

/// How much of the evidence is kept from one weighed frame to the next: what
/// happened three seconds ago counts for about a third of what happens now.
const FORGET: f64 = 0.99;

/// A frame tells the readings of the gyroscope apart once the phone has
/// turned this far since the keyframe, in radians (one degree): by then a
/// turn about the wrong axis puts points a few pixels from where they are.
/// A frame with less turning counts in proportion, and below a tenth of it
/// not at all.
const TURN_THAT_TELLS: f64 = 0.01745;
const LEAST_WEIGHT: f64 = 0.1;

/// Frames' worth of such turning (older ones fading) before a verdict is
/// given: a third of a second of ordinary hand movement.
const TURNING_FOR_VERDICT: f64 = 10.0;

/// With this much turning seen and no reading explaining the picture, the
/// gyroscope is reported as rejected.
const TURNING_TO_REJECT: f64 = 25.0;

/// Share of the matches a reading must explain to be believed, and the
/// share of the frames it may have failed (explaining less than
/// `EXPLAINED_IN_A_FRAME` of a frame's matches).
///
/// The second is the sharper test. A gyroscope with one axis reading
/// backwards explains most matches in most frames, because a phone in a
/// hand turns about its other two axes most of the time, and comes to 85% or
/// so over all; what gives it away is that it fails outright in the frames
/// where that axis turns, a quarter of them or more. The right reading, on
/// the recordings made so far, explains 92% and more while it is being
/// weighed against a camera tracking by itself (whose own account of a
/// frame decides which matches count, and is not always a good one), and
/// fails a frame in ten at most, at the jolt with which a step begins.
const EXPLAINED_TO_USE: f64 = 0.9;
const FAILED_TO_USE: f64 = 0.15;

/// A gyroscope in use is dropped again when it explains less than this
/// share of the matches of late, or has failed more than this share of the
/// frames. (Once it is in use it does better than it had to do to be
/// believed: on the same recordings it explains 98% and more and fails no
/// frame at all. So one that was believed by mistake does not last.)
const EXPLAINED_TO_KEEP: f64 = 0.85;
const FAILED_TO_KEEP: f64 = 0.15;

/// A gyroscope not in use is reported as rejected when, with plenty of
/// turning seen, its best reading explains less than this share of the
/// matches or has failed more than this share of the frames: a reading that
/// was right would have done better by then. (It is taken back on trial
/// once one does well enough to be believed, which is better than this, so
/// that a gyroscope hovering about one level is not reported now one way,
/// now the other. The report changes nothing else: a gyroscope reported as
/// rejected is weighed like any other, and believed as soon as it earns it.)
const EXPLAINED_TO_STAY_ON_TRIAL: f64 = 0.85;
const FAILED_TO_STAY_ON_TRIAL: f64 = 0.2;

/// And by how much the other axis order must do worse, in the cost below.
const MARGIN_OVER_OTHER_ORDER: f64 = 0.08;

/// Where gravity is for the axis order that does better, less will do: it is
/// believed after this much turning, and explaining this share of the matches;
/// and it is kept for as long as it explains that and fails no more than this
/// share of the frames.
const TURNING_WITH_GRAVITY: f64 = 3.0;
const EXPLAINED_WITH_GRAVITY: f64 = 0.6;
const FAILED_WITH_GRAVITY: f64 = 0.4;

/// Gravity is for an axis order when what is felt strays by this much
/// ((m/s2)2 s) under the other, and by less than this share of that under it.
/// It is what was felt over this long (s), held as the gyroscope says the
/// phone turned; a straying counts when it lasts (s); and it is forgotten in
/// time (s).
const GRAVITY_TELLS: f64 = 0.3;
const GRAVITY_FOR: f64 = 0.5;
const GRAVITY_OVER: f64 = 1.5;
const STRAYS_FOR: f64 = 0.25;
const STRAYS_KEPT: f64 = 20.0;

/// A reading has failed a frame if it explains less than this share of the
/// frame's matches.
const EXPLAINED_IN_A_FRAME: f64 = 0.7;

/// What it costs a reading to need travel as well as its turn to explain a
/// frame, as a share of the matches. A reading whose turn alone puts the
/// points where they are seen has explained more than one that must call on
/// a direction of travel chosen to suit: between two readings that both
/// account for a frame, this is what tells them apart while the phone has
/// turned too little for the wrong one to fail outright.
const TRAVEL_HANDICAP: f64 = 0.1;

/// At most this many matches are weighed in a frame (evenly picked), and at
/// least this many are needed.
const MOST_MATCHES_WEIGHED: usize = 80;
const FEWEST_MATCHES_WEIGHED: usize = 20;

/// The newest reading is taken to hold for this long, in milliseconds, when
/// a frame needs the gyroscope a little past it.
const STRETCH_MS: f64 = 25.0;

/// Readings further apart than this, in milliseconds, leave a hole: how the
/// device turned in it is unknown.
const HOLE_MS: f64 = 100.0;

/// How the phone says it was held is kept for this long (ms), and says no more
/// than that how it turned: a page put away and called back is told of another
/// heading.
const POSES_KEPT_MS: f64 = 2500.0;
/// A pose this near in time will do (ms): the readings there say the rest.
const NEAR_MS: f64 = 100.0;
/// Its poses are believed while they say the same as the readings, over so
/// many of them (a quarter of a second), or a quarter as many: so far off at most (radians, about a
/// degree), and this share of the turn. (Held against 11,800 stretches of an
/// iPhone's readings, 0.3 s each, they were 0.06 degrees off in the middle, and
/// 1.1 in one of a hundred.) After so many comparisons, of which older ones
/// fade.
const POSES_COMPARED_OVER: usize = 16;
const POSES_OFF: f64 = 0.0175;
const POSES_OFF_BY_THE_TURN: f64 = 0.2;
const POSES_COMPARED: f64 = 10.0;
const POSES_FADE: f64 = 0.98;

/// Tracking begins with the first frame, which shows a moment a little
/// before the first reading can have arrived (by the delay between the two
/// clocks, which is what has yet to be found). So the oldest reading is
/// taken to hold for up to this long before it, in milliseconds. Without
/// this, no reading with a delay longer than a few milliseconds could say
/// how the camera turned since the first keyframe, and the right one would
/// go unweighed until the second.
const BEFORE_THE_FIRST_MS: f64 = 200.0;

/// What became of weighing the gyroscope against a frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Weighing {
    /// The readings were weighed against the frame's matches.
    Done,
    /// There is no gyroscope to weigh, or the frame came without the time
    /// it was captured at.
    NoTime,
    /// No way of reading the gyroscope has a record of the turn that
    /// reaches from the keyframe to this frame: its readings come too far
    /// apart (`HOLE_MS`), or stop short of the frame.
    NoRecord,
    /// Too few matches with the keyframe to weigh anything against.
    FewMatches,
    /// The phone has hardly turned since the keyframe: every reading of the
    /// gyroscope says much the same, and the frame tells nothing.
    HardlyTurned,
}

impl Weighing {
    /// What the check is waiting for when a frame went by unweighed, in a
    /// word: "" (nothing: it was weighed), "times", "readings", "matches"
    /// or "turning".
    pub fn waits_for(&self) -> &'static str {
        match self {
            Weighing::Done => "",
            Weighing::NoTime => "times",
            Weighing::NoRecord => "readings",
            Weighing::FewMatches => "matches",
            Weighing::HardlyTurned => "turning",
        }
    }
}

/// How much of the tally of what became of the frames is kept from one
/// frame to the next: the last ten or so decide.
const TALLY_KEPT: f64 = 0.9;

/// A way of reading the gyroscope, and how well it has done.
#[derive(Debug, Clone, Copy)]
struct Hypothesis {
    order: AxisOrder,
    delay_ms: f64,
    /// How the camera has turned since the keyframe by this reading (the
    /// rotation D with R_now = R_keyframe * D for camera-to-world
    /// orientations), as far as `until_ms` on the gyroscope's clock. `None`
    /// where the readings left a hole, or there is no keyframe with a time.
    since_keyframe: Option<Mat3>,
    until_ms: f64,
    /// The same since tracking began, as far as `start_until_ms`.
    since_start: Option<Mat3>,
    start_until_ms: f64,
    /// The frames it was weighed in, each counted by how much it could tell
    /// (older ones fading).
    weight: f64,
    /// How it did in them, with the way of travel fitted to all matches and,
    /// while the gyroscope is on trial, found from pairs of them
    /// (`explained_by`).
    did: [Did; 2],
}

/// How a way of reading the gyroscope did, summed over the frames.
#[derive(Debug, Clone, Copy, Default)]
struct Did {
    /// Share of the matches it explained.
    explained: f64,
    /// Share of the matches it left unexplained, counted softly (a match
    /// just inside the tolerance is nearly unexplained) and with the
    /// handicap for needing travel.
    cost: f64,
    /// The frames in which it explained fewer than `EXPLAINED_IN_A_FRAME`
    /// of the matches.
    failed: f64,
}

impl Hypothesis {
    fn new(order: AxisOrder, delay_ms: f64) -> Self {
        Self {
            order,
            delay_ms,
            since_keyframe: None,
            until_ms: 0.0,
            since_start: None,
            start_until_ms: 0.0,
            weight: 0.0,
            did: [Did::default(); 2],
        }
    }
}

/// Gravity in the phone's own axes, turned as the gyroscope says under one
/// axis order, and how far what is felt strays from it.
#[derive(Debug, Clone, Copy, Default)]
struct Pull {
    down: Vec3,
    off: Vec3,
    strayed: f64,
}

/// The gyroscope's readings, and the verdict on how to read them.
#[derive(Debug, Clone)]
pub struct Gyro {
    readings: VecDeque<Reading>,
    hypotheses: Vec<Hypothesis>,
    status: GyroStatus,
    /// The axis order and delay in use, while the status is `Used`.
    chosen: Option<(AxisOrder, f64)>,
    /// The delay is known well enough for the solver to go by.
    timed: bool,
    /// By which of the two measures it was found.
    found_by: usize,
    /// Share of the matches the best reading explains.
    agreement: f64,
    /// A reading found on this device before, to be believed as soon as
    /// readings arrive.
    remembered: Option<(AxisOrder, f64)>,
    /// When the first frame was captured, if it came with a time.
    start_ms: Option<f64>,
    /// What became of weighing the last frames, each outcome counted (older
    /// frames fading), in the order of `Weighing`.
    tally: [f64; 5],
    /// Gravity under either axis order (standard, WebKit), when it was felt
    /// last, and how many times without a hole.
    pulls: [Pull; 2],
    felt_ms: f64,
    felt: u32,
    /// How the camera was held lately by the phone's own reckoning (when, and
    /// camera to earth), and how that compares with the readings: the squares
    /// of how far off it was, those of the turns, and how many.
    poses: VecDeque<(f64, Mat3)>,
    poses_off: [f64; 3],
}

impl Default for Gyro {
    fn default() -> Self {
        Self::new()
    }
}

impl Gyro {
    pub fn new() -> Self {
        let mut hypotheses = Vec::with_capacity(2 * DELAYS_MS.len());
        for order in [AxisOrder::Standard, AxisOrder::WebKit] {
            for delay_ms in DELAYS_MS {
                hypotheses.push(Hypothesis::new(order, delay_ms));
            }
        }
        Self {
            readings: VecDeque::new(),
            hypotheses,
            status: GyroStatus::None,
            chosen: None,
            timed: false,
            found_by: 0,
            agreement: 0.0,
            remembered: None,
            start_ms: None,
            tally: [0.0; 5],
            pulls: [Pull::default(); 2],
            felt_ms: 0.0,
            felt: 0,
            poses: VecDeque::new(),
            poses_off: [0.0; 3],
        }
    }

    /// Note what became of weighing a frame.
    pub fn note(&mut self, weighing: Weighing) -> Weighing {
        for count in &mut self.tally {
            *count *= TALLY_KEPT;
        }
        self.tally[weighing as usize] += 1.0;
        weighing
    }

    /// What the check has mostly been waiting for of late, while the
    /// gyroscope is not in use: "times" (frames given with the time they
    /// were captured at), "readings" (readings close enough together to
    /// follow the turn from the keyframe to each frame), "matches" (enough
    /// points in view) or "turning" (the phone to turn, which is what tells
    /// one way of reading the gyroscope from another). "" when frames are
    /// being weighed, when the gyroscope is in use, or when there is none.
    pub fn waiting_for(&self) -> &'static str {
        if matches!(self.status, GyroStatus::None | GyroStatus::Used) {
            return "";
        }
        let kinds = [
            Weighing::NoTime,
            Weighing::NoRecord,
            Weighing::FewMatches,
            Weighing::HardlyTurned,
        ];
        let mut most = Weighing::Done;
        for kind in kinds {
            if self.tally[kind as usize] > self.tally[most as usize] {
                most = kind;
            }
        }
        most.waits_for()
    }

    pub fn status(&self) -> GyroStatus {
        self.status
    }

    /// The axis order and delay (milliseconds) in use, while the gyroscope
    /// is believed.
    pub fn chosen(&self) -> Option<(AxisOrder, f64)> {
        self.chosen
    }

    /// Share of the matches that the best reading of the gyroscope has
    /// explained of late (1 is all of them), in frames where the phone had
    /// turned. Meaningful once some turning was seen.
    pub fn agreement(&self) -> f64 {
        self.agreement
    }

    /// Take a reading of the gyroscope on trust: the axis order and delay
    /// (milliseconds) that were found on this device before. It is used from
    /// the first readings on instead of after the second or so a fresh check
    /// takes, and it stays on trial like any other: if the picture comes to
    /// contradict it, it is dropped and the check starts from nothing.
    /// Returns false, changing nothing, for a delay that is not a number or
    /// lies outside what is tried.
    pub fn believe(&mut self, order: AxisOrder, delay_ms: f64) -> bool {
        let (earliest, latest) = (DELAYS_MS[0], DELAYS_MS[DELAYS_MS.len() - 1]);
        if !delay_ms.is_finite() || delay_ms < earliest || delay_ms > latest {
            return false;
        }
        match self.status {
            GyroStatus::None => self.remembered = Some((order, delay_ms)),
            GyroStatus::Used => {}
            GyroStatus::Checking | GyroStatus::Rejected => {
                self.chosen = Some((order, delay_ms));
                self.timed = true;
                self.status = GyroStatus::Used;
            }
        }
        true
    }

    /// Add a reading as the browser reported it: `rotationRate.alpha`,
    /// `.beta`, `.gamma` in degrees per second, the event's time in
    /// milliseconds, and the screen's angle in degrees.
    #[inline(never)]
    pub fn push(&mut self, t_ms: f64, alpha: f64, beta: f64, gamma: f64, screen_angle_deg: f64) {
        let values = [t_ms, alpha, beta, gamma, screen_angle_deg];
        if values.iter().any(|v| !v.is_finite()) {
            return;
        }
        // Readings must arrive in order; a stray earlier one is dropped. One
        // earlier than everything kept is by another clock (a second
        // recording on the same tracker, or a stray stamp far ahead before
        // it), and the record begins again with it: dropped, it and all that
        // followed went unheard for good.
        if let Some(last) = self.readings.back() {
            if t_ms <= last.t_ms {
                if t_ms > last.t_ms - KEEP_MS {
                    return;
                }
                self.readings.clear();
            }
        }
        self.readings.push_back(Reading {
            t_ms,
            reported: [alpha.to_radians(), beta.to_radians(), gamma.to_radians()],
            screen_angle: screen_angle_deg.to_radians(),
        });
        while self
            .readings
            .front()
            .is_some_and(|first| first.t_ms < t_ms - KEEP_FOR_THE_SOLVER_MS)
        {
            self.readings.pop_front();
        }
        if self.status == GyroStatus::None {
            match self.remembered.take() {
                Some(reading) => {
                    self.chosen = Some(reading);
                    self.timed = true;
                    self.status = GyroStatus::Used;
                }
                None => self.status = GyroStatus::Checking,
            }
        }
    }

    /// How the phone says it is held (`deviceorientation`: `alpha`, `beta`,
    /// `gamma` and the screen's angle in degrees), at a time by the clock of
    /// the gyroscope's readings.
    pub fn held(&mut self, t_ms: f64, alpha: f64, beta: f64, gamma: f64, screen_angle_deg: f64) {
        let values = [t_ms, alpha, beta, gamma, screen_angle_deg];
        if values.iter().any(|v| !v.is_finite()) {
            return;
        }
        // (By another clock, it begins again.)
        self.poses
            .retain(|pose| pose.0 < t_ms && pose.0 > t_ms - POSES_KEPT_MS);
        let pose = camera_to_earth(alpha, beta, gamma, screen_angle_deg);
        self.poses.push_back((t_ms, pose));

        // How well it goes with the readings, over as long as there is no
        // hole in them. (On a busy page there nearly always is one in the
        // longest stretch.)
        let Some((order, _)) = self.chosen else {
            return;
        };
        let since = |over: usize| {
            let (before, was) = self.poses[self.poses.len().saturating_sub(over)];
            Some((was, Self::turn_as(&self.readings, before, t_ms, order)?))
        };
        let over = POSES_COMPARED_OVER;
        let Some((was, turn)) = since(over).or_else(|| since(over / 4)) else {
            return;
        };
        let off = (was * turn).transpose() * pose;
        let square = |turn: &Mat3| {
            let turn = rotation_vector(turn);
            turn.dot(&turn)
        };
        let more = [square(&off), square(&turn), 1.0];
        for (sum, more) in self.poses_off.iter_mut().zip(more) {
            *sum = *sum * POSES_FADE + more;
        }
    }

    /// How the camera turned between two frame times while the page stood
    /// still, as `turn_between`, by how the phone says it was held before and
    /// after.
    ///
    /// It adds its gyroscope up by itself, and goes on when a page does not:
    /// the readings of that time are lost, and how far it turned meanwhile is
    /// in what it says next. That is taken for such a gap alone. (Its heading
    /// may leap where a compass has a say in it, and from one picture to the
    /// next the readings and the picture are far more exact.)
    pub fn turn_over(&self, from_ms: f64, to_ms: f64) -> Option<Mat3> {
        let (order, delay_ms) = self.chosen?;
        let [off, turned, count] = self.poses_off;
        let most = POSES_OFF.powi(2) * count + POSES_OFF_BY_THE_TURN.powi(2) * turned;
        if count < POSES_COMPARED || off > most {
            return None;
        }
        let held_at = |frame_ms: f64| {
            let t = frame_ms - delay_ms;
            let near = |t_ms: f64| (t_ms - t).abs() < NEAR_MS;
            let after = self.poses.iter().find(|pose| pose.0 >= t && near(pose.0));
            let before = || {
                self.poses
                    .iter()
                    .rev()
                    .find(|pose| pose.0 < t && near(pose.0))
            };
            let &(at, pose) = after.or_else(before)?;
            let reading = self.readings.iter().rev().find(|r| r.t_ms <= at + 1.0)?;
            let rate = Self::camera_rate(reading, order);
            Some(pose * rotation_from_vector(&rate.scale((t - at) / 1000.0)))
        };
        Some(held_at(from_ms)?.transpose() * held_at(to_ms)?)
    }

    /// What the accelerometer feels, gravity and all, in the phone's own
    /// axes (their sign does not matter), at a time by the clock of the
    /// gyroscope's readings.
    pub fn feel(&mut self, t_ms: f64, felt: [f64; 3]) {
        let felt = Vec3::new(felt[0], felt[1], felt[2]);
        let Some(reading) = self.readings.back() else {
            return;
        };
        if !felt.norm().is_finite() {
            return;
        }
        let gap = t_ms - self.felt_ms;
        self.felt_ms = t_ms;
        if !(0.0..HOLE_MS).contains(&gap) {
            self.felt = 0;
        }
        self.felt += 1;
        let seconds = gap / 1000.0;
        for (pull, order) in self
            .pulls
            .iter_mut()
            .zip([AxisOrder::Standard, AxisOrder::WebKit])
        {
            if self.felt == 1 {
                (pull.down, pull.off) = (felt, Vec3::zero());
                continue;
            }
            let (x, y, z) = Self::device_rate(reading, order);
            let turned = rotation_from_vector(&(Vec3::new(x, y, z) * -seconds));
            let down = turned.mul_vec(&pull.down);
            let off = felt - down;
            let share = (seconds / GRAVITY_OVER).max(1.0 / f64::from(self.felt));
            pull.down = down + off * share;
            pull.off = pull.off + (off - pull.off) * (seconds / STRAYS_FOR).min(1.0);
            pull.strayed =
                pull.strayed * (1.0 - seconds / STRAYS_KEPT) + pull.off.dot(&pull.off) * seconds;
        }
    }

    /// Which axis order gravity is for, if it can say.
    fn gravity_is_for(&self) -> Option<AxisOrder> {
        let [standard, webkit] = self.pulls.map(|pull| pull.strayed);
        let told = standard.max(webkit) > GRAVITY_TELLS
            && standard.min(webkit) < GRAVITY_FOR * standard.max(webkit);
        told.then_some(if webkit < standard {
            AxisOrder::WebKit
        } else {
            AxisOrder::Standard
        })
    }

    /// The rates about the device's own axes: X to the right edge, Y to the
    /// top edge, Z out of the screen.
    fn device_rate(reading: &Reading, order: AxisOrder) -> (f64, f64, f64) {
        let [alpha, beta, gamma] = reading.reported;
        match order {
            AxisOrder::Standard => (beta, gamma, alpha),
            AxisOrder::WebKit => (alpha, beta, gamma),
        }
    }

    /// A reading's turn rate in the rear camera's axes (X right, Y down, Z
    /// forward), in radians per second, for one axis order.
    fn camera_rate(reading: &Reading, order: AxisOrder) -> Vec3 {
        let (x, y, z) = Self::device_rate(reading, order);
        // The picture is upright for however the device is turned.
        let (sin, cos) = reading.screen_angle.sin_cos();
        let screen_x = x * cos - y * sin;
        let screen_y = x * sin + y * cos;
        // Screen axes are X right, Y up, Z towards the viewer; the camera on
        // the back looks the other way.
        Vec3::new(screen_x, -screen_y, -z)
    }

    /// How the camera turned between two times on the gyroscope's clock, for
    /// one axis order: the rotation D with which a camera-to-world
    /// orientation R grows, R(t1) = R(t0) * D. `None` if the readings do not
    /// cover the whole interval.
    fn turn_as(
        readings: &VecDeque<Reading>,
        from_ms: f64,
        to_ms: f64,
        order: AxisOrder,
    ) -> Option<Mat3> {
        if to_ms <= from_ms {
            return Some(Mat3::identity());
        }
        let first = readings.front()?;
        let last = readings.back()?;
        if first.t_ms > from_ms + BEFORE_THE_FIRST_MS || last.t_ms + STRETCH_MS < to_ms {
            return None;
        }
        let mut turn = Mat3::identity();
        let mut t = from_ms;
        if first.t_ms > from_ms {
            // Before the oldest reading: it is taken to hold.
            let until = first.t_ms.min(to_ms);
            let rate = Self::camera_rate(first, order);
            turn = rotation_from_vector(&rate.scale((until - t) / 1000.0));
            t = until;
            if t >= to_ms {
                return Some(turn);
            }
        }
        // The last reading at or before the start.
        let mut index = readings.partition_point(|r| r.t_ms <= t) - 1;
        while t < to_ms {
            let reading = &readings[index];
            let (rate, until) = match readings.get(index + 1) {
                Some(next) => {
                    let until = next.t_ms.min(to_ms);
                    if next.t_ms - reading.t_ms > HOLE_MS {
                        return None;
                    }
                    // Between two readings the rate is taken to change
                    // evenly; over a piece of that stretch, the rate at the
                    // piece's middle stands for all of it.
                    let share = (0.5 * (t + until) - reading.t_ms) / (next.t_ms - reading.t_ms);
                    let a = Self::camera_rate(reading, order);
                    let b = Self::camera_rate(next, order);
                    (a.scale(1.0 - share).add(&b.scale(share)), until)
                }
                // Past the newest reading: it is taken to hold.
                None => (Self::camera_rate(reading, order), to_ms),
            };
            turn = turn.mul(&rotation_from_vector(&rate.scale((until - t) / 1000.0)));
            t = until;
            if index + 1 < readings.len() && readings[index + 1].t_ms <= t {
                index += 1;
            }
        }
        Some(turn)
    }

    /// What was read after the moment `after_ms` (by the sensor's clock), in
    /// the camera's axes, and how much later the frames' clock is; nothing
    /// while the gyroscope is not believed, or how much later is not known.
    pub fn read_since(&self, after_ms: f64) -> Option<(f64, Vec<(f64, Vec3)>)> {
        let (order, delay_ms) = self.chosen.filter(|_| self.timed)?;
        let new = self.readings.iter().filter(|r| r.t_ms > after_ms);
        let read = new.map(|r| (r.t_ms, Self::camera_rate(r, order)));
        Some((delay_ms, read.collect()))
    }

    /// How the camera turned between two frame times according to the
    /// gyroscope, while it is believed: the rotation D with
    /// R(t1) = R(t0) * D for camera-to-world orientations. `None` when the
    /// gyroscope is not in use or its readings do not cover the interval.
    pub fn turn_between(&self, from_ms: f64, to_ms: f64) -> Option<Mat3> {
        let (order, delay_ms) = self.chosen?;
        Self::turn_as(&self.readings, from_ms - delay_ms, to_ms - delay_ms, order)
    }

    /// Tracking begins (again) with the frame captured at `time_ms`, or with
    /// a frame that came without a time: every reading's record of the turn
    /// since then starts over.
    pub fn mark_start(&mut self, time_ms: Option<f64>) {
        self.start_ms = time_ms;
        for hypothesis in &mut self.hypotheses {
            match time_ms {
                Some(time_ms) => {
                    hypothesis.since_start = Some(Mat3::identity());
                    hypothesis.start_until_ms = time_ms - hypothesis.delay_ms;
                }
                None => hypothesis.since_start = None,
            }
        }
    }

    /// How the camera has turned since tracking began, as far as the frame
    /// captured at `time_ms`, by the reading in use: the rotation D with
    /// R_now = R_start * D for camera-to-world orientations. `None` while
    /// the gyroscope is not in use, or if its readings since then had a hole
    /// (or began long after the first frame).
    pub fn turn_since_start(&mut self, time_ms: f64) -> Option<Mat3> {
        let (order, delay_ms) = self.chosen?;
        // Straight from the readings, under the very delay in use, while
        // they still reach back that far.
        if let Some(start_ms) = self.start_ms {
            let exact = Self::turn_as(
                &self.readings,
                start_ms - delay_ms,
                time_ms - delay_ms,
                order,
            );
            if exact.is_some() {
                return exact;
            }
        }
        // Otherwise the record kept under the delay nearest the one in use.
        // (The delay in use lies between the values records are kept for;
        // the turn made in the few milliseconds between them is small beside
        // what this is wanted for, which is undoing a turn of degrees.)
        self.advance(time_ms);
        let nearest = self
            .hypotheses
            .iter()
            .filter(|h| h.order == order)
            .min_by(|a, b| {
                (a.delay_ms - delay_ms)
                    .abs()
                    .partial_cmp(&(b.delay_ms - delay_ms).abs())
                    .unwrap_or(std::cmp::Ordering::Equal)
            })?;
        let up_to_date = (nearest.start_until_ms - (time_ms - nearest.delay_ms)).abs() < 1e-6;
        nearest.since_start.filter(|_| up_to_date)
    }

    /// Bring every reading's records of the turn (since the keyframe, and
    /// since tracking began) up to the frame captured at `time_ms`. One that
    /// cannot be brought up yet (the readings it needs have not arrived)
    /// stays where it is and catches up later.
    fn advance(&mut self, time_ms: f64) {
        let readings = &self.readings;
        for hypothesis in &mut self.hypotheses {
            let target = time_ms - hypothesis.delay_ms;
            if let Some(so_far) = hypothesis.since_keyframe {
                if target > hypothesis.until_ms {
                    if let Some(turn) =
                        Self::turn_as(readings, hypothesis.until_ms, target, hypothesis.order)
                    {
                        hypothesis.since_keyframe = Some(so_far.mul(&turn));
                        hypothesis.until_ms = target;
                    }
                }
            }
            if let Some(so_far) = hypothesis.since_start {
                if target > hypothesis.start_until_ms {
                    if let Some(turn) = Self::turn_as(
                        readings,
                        hypothesis.start_until_ms,
                        target,
                        hypothesis.order,
                    ) {
                        hypothesis.since_start = Some(so_far.mul(&turn));
                        hypothesis.start_until_ms = target;
                    }
                }
            }
        }
    }

    /// A keyframe begins at the frame captured at `time_ms` (or at a frame
    /// that came without a time): every reading's record of the turn since
    /// the keyframe starts over.
    pub fn mark_keyframe(&mut self, time_ms: Option<f64>) {
        for hypothesis in &mut self.hypotheses {
            match time_ms {
                Some(time_ms) => {
                    hypothesis.since_keyframe = Some(Mat3::identity());
                    hypothesis.until_ms = time_ms - hypothesis.delay_ms;
                }
                None => hypothesis.since_keyframe = None,
            }
        }
    }

    /// Weigh every way of reading the gyroscope against the picture: the
    /// matches between the keyframe (`first`) and the frame captured at
    /// `time_ms` (`second`), in normalized image coordinates.
    ///
    /// The matches must be ones the picture itself can account for (points
    /// of the still scene, rightly followed), chosen without the
    /// gyroscope's help. `turn_tolerance` is how far from where a turn puts
    /// it a match may be, `threshold` how far from its epipolar line, both
    /// in normalized image units, as the tracker itself judges them.
    ///
    /// Returns whether the frame told anything (it does not while the phone
    /// has hardly turned since the keyframe).
    pub fn weigh_matches(
        &mut self,
        time_ms: f64,
        first: &[Vec2],
        second: &[Vec2],
        turn_tolerance: f64,
        threshold: f64,
    ) -> Weighing {
        if self.status == GyroStatus::None || !time_ms.is_finite() {
            return self.note(Weighing::NoTime);
        }
        // A reading whose record of the turn cannot be brought up to this
        // frame yet sits the frame out.
        self.advance(time_ms);
        let mut most_turned: f64 = 0.0;
        let mut reached = false;
        for hypothesis in &self.hypotheses {
            let up_to_date = (hypothesis.until_ms - (time_ms - hypothesis.delay_ms)).abs() < 1e-6;
            if let Some(turn) = hypothesis.since_keyframe.filter(|_| up_to_date) {
                most_turned = most_turned.max(rotation_vector(&turn).norm());
                reached = true;
            }
        }
        if !reached {
            return self.note(Weighing::NoRecord);
        }

        let available = first.len().min(second.len());
        let weight = (most_turned / TURN_THAT_TELLS).min(1.0);
        if available < FEWEST_MATCHES_WEIGHED || turn_tolerance <= 0.0 || threshold <= 0.0 {
            return self.note(Weighing::FewMatches);
        }
        if weight < LEAST_WEIGHT {
            return self.note(Weighing::HardlyTurned);
        }
        let step = (available as f64 / MOST_MATCHES_WEIGHED as f64).max(1.0);
        let picked: Vec<usize> = (0..MOST_MATCHES_WEIGHED)
            .map(|k| (k as f64 * step) as usize)
            .take_while(|&i| i < available)
            .collect();
        let first: Vec<Vec2> = picked.iter().map(|&i| first[i]).collect();
        let second: Vec<Vec2> = picked.iter().map(|&i| second[i]).collect();

        let mut weighed = false;
        let on_trial = self.chosen.is_none();
        for hypothesis in &mut self.hypotheses {
            hypothesis.weight *= FORGET;
            for did in &mut hypothesis.did {
                did.explained *= FORGET;
                did.cost *= FORGET;
                did.failed *= FORGET;
            }
            let up_to_date = (hypothesis.until_ms - (time_ms - hypothesis.delay_ms)).abs() < 1e-6;
            let Some(turn) = hypothesis.since_keyframe.filter(|_| up_to_date) else {
                continue;
            };
            let both = explained_by(
                &turn.transpose(),
                &first,
                &second,
                turn_tolerance,
                threshold,
                on_trial,
            );
            hypothesis.weight += weight;
            for (did, (explained, cost)) in hypothesis.did.iter_mut().zip(both) {
                did.explained += weight * explained;
                did.cost += weight * cost;
                if explained < EXPLAINED_IN_A_FRAME {
                    did.failed += weight;
                }
            }
            weighed = true;
        }
        if weighed {
            self.judge();
        }
        self.note(Weighing::Done)
    }

    /// The readings of one axis order that have been weighed in enough of
    /// the frames for their scores to be set beside the others': delay,
    /// cost per frame, share explained, share of the frames failed, by one
    /// of the two measures.
    fn scored(&self, order: AxisOrder, by: usize) -> Vec<Score> {
        let most = self.hypotheses.iter().map(|h| h.weight).fold(0.0, f64::max);
        self.hypotheses
            .iter()
            .filter(|h| h.order == order && h.weight > 0.0 && h.weight >= 0.8 * most)
            .map(|h| {
                let fading = DELAY_SETTLES_OVER / (DELAY_SETTLES_OVER + most);
                let unusual = COST_OF_AN_UNUSUAL_DELAY
                    * fading
                    * fading
                    * (h.delay_ms - USUAL_DELAY_MS).abs();
                Score {
                    delay_ms: h.delay_ms,
                    cost: h.did[by].cost / h.weight + unusual,
                    explained: h.did[by].explained / h.weight,
                    failed: h.did[by].failed / h.weight,
                }
            })
            .collect()
    }

    /// The best that one axis order does: its delay (the best of the values
    /// tried, moved towards whichever neighbour did nearly as well), and how
    /// the reading at the best of the values tried has done.
    fn best_of(&self, order: AxisOrder, by: usize) -> Option<Score> {
        let scored = self.scored(order, by);
        let best = (0..scored.len()).min_by(|&a, &b| {
            scored[a]
                .cost
                .partial_cmp(&scored[b].cost)
                .unwrap_or(std::cmp::Ordering::Equal)
        })?;
        let at_best = scored[best];
        if best == 0 || best + 1 == scored.len() {
            return Some(at_best);
        }
        // The lowest point of the parabola through the best value and its
        // two neighbours.
        let (d0, c0) = (scored[best - 1].delay_ms, scored[best - 1].cost);
        let (d1, c1) = (at_best.delay_ms, at_best.cost);
        let (d2, c2) = (scored[best + 1].delay_ms, scored[best + 1].cost);
        let slope_before = (c1 - c0) / (d1 - d0);
        let slope_after = (c2 - c1) / (d2 - d1);
        let curvature = (slope_after - slope_before) / (d2 - d0);
        if curvature.is_nan() || curvature <= 0.0 {
            return Some(at_best);
        }
        let lowest = 0.5 * (d0 + d1) - slope_before / (2.0 * curvature);
        Some(Score {
            delay_ms: lowest.max(d0).min(d2),
            ..at_best
        })
    }

    /// Decide whether the evidence is enough to believe a way of reading the
    /// gyroscope, to go on believing it, or to report it as contradicting
    /// the picture.
    fn judge(&mut self) {
        let turning = self.hypotheses.iter().map(|h| h.weight).fold(0.0, f64::max);
        let enough_turning = turning >= TURNING_FOR_VERDICT;
        let gravity = self.gravity_is_for();
        let of = |gyro: &Self, order, by| gyro.best_of(order, by);
        let other = |order: AxisOrder| match order {
            AxisOrder::Standard => AxisOrder::WebKit,
            AxisOrder::WebKit => AxisOrder::Standard,
        };
        // One order clearly does better than the other: it explains the
        // matches, frame after frame, and the other either explains fewer or
        // needs travel to explain what this one explains as a turn.
        let clearly = |score: &Score, other: Option<Score>| {
            score.explained >= EXPLAINED_TO_USE
                && score.failed <= FAILED_TO_USE
                && other.map_or(f64::INFINITY, |other| other.cost) - score.cost
                    >= MARGIN_OVER_OTHER_ORDER
        };

        if let Some((order, delay_ms)) = self.chosen {
            // In use: keep to the axis order that was believed for as long
            // as it goes on explaining the picture, and let the delay settle
            // as the evidence grows.
            let Some(score) = of(self, order, self.found_by) else {
                return;
            };
            let rival = of(self, other(order), self.found_by);
            self.agreement = score.explained;
            let (explains, fails) = if gravity == Some(order) {
                (EXPLAINED_WITH_GRAVITY, FAILED_WITH_GRAVITY)
            } else {
                (EXPLAINED_TO_KEEP, FAILED_TO_KEEP)
            };
            let failing = score.explained < explains || score.failed > fails;
            let beaten = rival.is_some_and(|rival| clearly(&rival, Some(score)));
            if enough_turning && (failing || beaten) {
                self.chosen = None;
                self.status = GyroStatus::Checking;
            } else if enough_turning {
                self.chosen = Some((order, score.delay_ms));
                self.timed = true;
            } else {
                // Too little seen yet to move a delay taken on trust.
                self.chosen = Some((order, delay_ms));
            }
            return;
        }

        // On trial: believed as soon as either measure tells the two orders
        // apart. (The way found from pairs is right in quick motion, where a
        // few wrong matches spoil a fit to all; but it suits a wrong turn
        // better too, and by it alone a gyroscope was turned down in a swing
        // that the fit to all had believed.)
        self.agreement = 0.0;
        let (mut believable, mut hopeless) = (false, true);
        for by in [0, 1] {
            let standard = of(self, AxisOrder::Standard, by);
            let webkit = of(self, AxisOrder::WebKit, by);
            let (order, best, rival) = match (standard, webkit) {
                (Some(s), Some(w)) if w.cost <= s.cost => (AxisOrder::WebKit, w, standard),
                (Some(s), _) => (AxisOrder::Standard, s, webkit),
                (None, Some(w)) => (AxisOrder::WebKit, w, None),
                (None, None) => return,
            };
            self.agreement = self.agreement.max(best.explained);
            if enough_turning && clearly(&best, rival) {
                self.status = GyroStatus::Used;
                self.chosen = Some((order, best.delay_ms));
                self.timed = true;
                self.found_by = by;
                return;
            }
            let better =
                rival.is_none_or(|rival| rival.cost - best.cost >= MARGIN_OVER_OTHER_ORDER);
            if turning >= TURNING_WITH_GRAVITY
                && better
                && gravity == Some(order)
                && best.explained >= EXPLAINED_WITH_GRAVITY
            {
                self.status = GyroStatus::Used;
                self.chosen = Some((order, best.delay_ms));
                self.found_by = by;
                self.timed = enough_turning;
                // Whether it is kept is for what is seen with it to say. (What
                // was seen of the delay stays.)
                for hypothesis in &mut self.hypotheses {
                    for did in &mut hypothesis.did {
                        did.explained = hypothesis.weight;
                        did.failed = 0.0;
                    }
                }
                return;
            }
            believable |= best.explained >= EXPLAINED_TO_USE && best.failed <= FAILED_TO_USE;
            hopeless &= best.explained < EXPLAINED_TO_STAY_ON_TRIAL
                || best.failed > FAILED_TO_STAY_ON_TRIAL;
        }
        if turning >= TURNING_TO_REJECT && hopeless {
            self.status = GyroStatus::Rejected;
        } else if self.status == GyroStatus::Rejected && believable {
            // It has started to agree again: back on trial.
            self.status = GyroStatus::Checking;
        }
    }
}

/// How one way of reading the gyroscope has done.
#[derive(Debug, Clone, Copy)]
struct Score {
    /// The delay it assumes (or, for the best of an axis order, the delay
    /// between the values tried at which that order does best).
    delay_ms: f64,
    /// Share of the matches left unexplained, counted softly, with what a
    /// reading pays for needing travel and for an unusual delay.
    cost: f64,
    /// Share of the matches explained.
    explained: f64,
    /// Share of the frames in which it explained too few.
    failed: f64,
}

/// How well a turn `rotation` (first-view to second-view coordinates)
/// accounts for matches, by itself or with some direction of travel:
/// the share of the matches explained (the better of the two), and the share
/// left unexplained counted softly, with the handicap for needing travel.
///
/// The two figures are not counted alike. A match is explained if it lies
/// within `turn_tolerance` of where the turn puts it, or within the same
/// distance of its epipolar line: the wider of the tracker's two tolerances,
/// since that is what let the match in to begin with, and a reading that is
/// right should not be marked down for matches that are merely not placed
/// finely. The cost, which is what readings are told apart by, holds travel
/// to the narrower `threshold`: the finer measure tells more.
///
/// Both figures twice: with the way of travel fitted to all matches, and
/// with the one found from pairs of them, if that is better (looked for only
/// `on_trial`).
#[allow(clippy::needless_range_loop)]
fn explained_by(
    rotation: &Mat3,
    first: &[Vec2],
    second: &[Vec2],
    turn_tolerance: f64,
    threshold: f64,
    on_trial: bool,
) -> [(f64, f64); 2] {
    let n = first.len() as f64;

    // As a turn alone: each point where the turn puts it.
    let (mut fits_turn, mut soft_turn) = (0.0f64, 0.0f64);
    // With travel as well: each match's two sight lines then lie in a plane
    // that holds the direction of travel, so that direction is the one most
    // nearly square to all the planes' normals.
    let mut normals = Vec::with_capacity(first.len());
    for (p1, p2) in first.iter().zip(second.iter()) {
        let off = rotation_residual(p1, p2, rotation) / turn_tolerance;
        if off <= 1.0 {
            fits_turn += 1.0;
        }
        soft_turn += (off * off).min(1.0);
        let a = rotation.mul_vec(&Vec3::new(p1.x, p1.y, 1.0)).normalize();
        let b = Vec3::new(p2.x, p2.y, 1.0).normalize();
        normals.push(b.cross(&a).to_array());
    }
    let threshold_sq = threshold * threshold;
    let wide_sq = turn_tolerance * turn_tolerance;
    let with_travel = |which: &dyn Fn(usize) -> bool| -> (f64, f64, Vec<bool>) {
        let mut scatter = [[0.0f64; 3]; 3];
        for (i, v) in normals.iter().enumerate() {
            if which(i) {
                for row in 0..3 {
                    for col in 0..3 {
                        scatter[row][col] += v[row] * v[col];
                    }
                }
            }
        }
        let (_, vectors) = jacobi_eigen_symmetric::<3>(&scatter);
        let t = Vec3::new(vectors[0][0], vectors[0][1], vectors[0][2]);
        let e = Mat3::new(0.0, -t.z, t.y, t.z, 0.0, -t.x, -t.y, t.x, 0.0).mul(rotation);
        let (mut fits, mut soft) = (0.0f64, 0.0f64);
        let mut which_fit = Vec::with_capacity(first.len());
        for (p1, p2) in first.iter().zip(second.iter()) {
            let off = sampson_distance(p1, p2, &e);
            which_fit.push(off <= threshold_sq);
            if off <= wide_sq {
                fits += 1.0;
            }
            soft += (off / threshold_sq).min(1.0);
        }
        (fits, soft, which_fit)
    };
    let told = |(mut fits, mut soft, which_fit): (f64, f64, Vec<bool>)| {
        if fits < n && fits >= 8.0 {
            // Once more on the matches that fit, so that a few which do not
            // (they pull hardest) cannot hide a direction that suits the rest.
            let again = with_travel(&|i| which_fit[i]);
            if again.1 < soft {
                (fits, soft) = (again.0, again.1);
            }
        }
        let explained = fits_turn.max(fits) / n;
        (explained, soft_turn.min(soft + TRAVEL_HANDICAP * n) / n)
    };
    let to_all = with_travel(&|_| true);
    let mut by_pairs = None;
    if on_trial && to_all.0 < 0.95 * n && first.len() >= 8 {
        // A few matches that are wrong pull the direction away from all the
        // others, in quick motion above all: any two that are right give it
        // by themselves.
        let fits = |way: &Vec3, k: usize| {
            let from = rotation.mul_vec(&Vec3::new(first[k].x, first[k].y, 1.0));
            let off = Vec3::from_array(normals[k]).dot(way).abs() * from.norm();
            off <= threshold * from.cross(way).norm().max(0.02)
        };
        let mut best: Option<(usize, Vec3)> = None;
        for (i, j) in pairs(first.len(), 24) {
            let way = Vec3::from_array(normals[i]).cross(&Vec3::from_array(normals[j]));
            if way.norm() < 1e-6 {
                continue;
            }
            let way = way.normalize();
            let count = (0..first.len()).filter(|&k| fits(&way, k)).count();
            if count > best.map_or(0, |best| best.0) {
                best = Some((count, way));
            }
        }
        by_pairs = best
            .map(|(_, way)| with_travel(&|k| fits(&way, k)))
            .filter(|found| found.1 < to_all.1);
    }
    let to_all = told(to_all);
    [to_all, by_pairs.map_or(to_all, told)]
}

/// How the rear camera is held against the earth (Z up), from a
/// `deviceorientation` reading: turned by `alpha` about Z, then by `beta`
/// about X, then by `gamma` about Y, and the screen by its own angle.
fn camera_to_earth(alpha: f64, beta: f64, gamma: f64, screen_angle_deg: f64) -> Mat3 {
    [
        Vec3::new(0.0, 0.0, alpha),
        Vec3::new(beta, 0.0, 0.0),
        Vec3::new(0.0, gamma, 0.0),
        // The screen's axes in the device's, and the camera's in the screen's
        // (X right, Y down, looking away).
        Vec3::new(0.0, 0.0, -screen_angle_deg),
        Vec3::new(180.0, 0.0, 0.0),
    ]
    .iter()
    .fold(Mat3::identity(), |held, turn| {
        held * rotation_from_vector(&turn.scale(std::f64::consts::PI / 180.0))
    })
}

/// Rotation vector (axis times angle, radians) of a rotation matrix.
pub fn rotation_vector(r: &Mat3) -> Vec3 {
    let trace = r.data[0][0] + r.data[1][1] + r.data[2][2];
    let angle = ((trace - 1.0) / 2.0).clamp(-1.0, 1.0).acos();
    let axis = Vec3::new(
        r.data[2][1] - r.data[1][2],
        r.data[0][2] - r.data[2][0],
        r.data[1][0] - r.data[0][1],
    );
    if angle < 1e-9 {
        // For tiny rotations the antisymmetric part is the vector itself.
        return axis.scale(0.5);
    }
    let sine = angle.sin();
    if sine.abs() < 1e-9 {
        // Half a turn: the axis is not in the antisymmetric part. This does
        // not arise between neighbouring frames; report no rotation rather
        // than a wild one.
        return Vec3::zero();
    }
    axis.scale(angle / (2.0 * sine))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn angle_deg(r: &Mat3) -> f64 {
        rotation_vector(r).norm().to_degrees()
    }

    /// A camera that pans (about its Y axis) at `pan` and tilts (about X) at
    /// `tilt`, both in radians per second and possibly changing with time,
    /// reporting through a gyroscope with the given axis order. Returns the
    /// readings as (t_ms, alpha, beta, gamma) in degrees per second.
    fn readings_for(
        order: AxisOrder,
        duration_ms: f64,
        rate: impl Fn(f64) -> (f64, f64, f64),
    ) -> Vec<(f64, f64, f64, f64)> {
        let mut out = Vec::new();
        let mut t = 0.0;
        while t <= duration_ms {
            // Camera rates (X, Y, Z) to device rates: X, -Y, -Z.
            let (cx, cy, cz) = rate(t);
            let (dx, dy, dz) = (cx.to_degrees(), -cy.to_degrees(), -cz.to_degrees());
            let (alpha, beta, gamma) = match order {
                AxisOrder::Standard => (dz, dx, dy),
                AxisOrder::WebKit => (dx, dy, dz),
            };
            out.push((t, alpha, beta, gamma));
            t += 10.0;
        }
        out
    }

    #[test]
    fn a_steady_pan_integrates_to_the_right_angle() {
        let mut gyro = Gyro::new();
        // 30 degrees per second about the camera's Y axis, for a second.
        for (t, a, b, g) in readings_for(AxisOrder::WebKit, 1200.0, |_| {
            (0.0, 30f64.to_radians(), 0.0)
        }) {
            gyro.push(t, a, b, g, 0.0);
        }
        let turn = Gyro::turn_as(&gyro.readings, 100.0, 1100.0, AxisOrder::WebKit).unwrap();
        assert!((angle_deg(&turn) - 30.0).abs() < 1e-6);
        // About +Y.
        let v = rotation_vector(&turn);
        assert!(v.y > 0.0 && v.x.abs() < 1e-9 && v.z.abs() < 1e-9);
    }

    #[test]
    fn the_wrong_axis_order_gives_a_different_turn() {
        let mut gyro = Gyro::new();
        for (t, a, b, g) in readings_for(AxisOrder::WebKit, 600.0, |_| (0.0, 0.5, 0.0)) {
            gyro.push(t, a, b, g, 0.0);
        }
        let right =
            rotation_vector(&Gyro::turn_as(&gyro.readings, 0.0, 500.0, AxisOrder::WebKit).unwrap());
        let wrong = rotation_vector(
            &Gyro::turn_as(&gyro.readings, 0.0, 500.0, AxisOrder::Standard).unwrap(),
        );
        assert!((right.y - 0.25).abs() < 1e-9);
        assert!(right.sub(&wrong).norm() > 0.2);
    }

    #[test]
    fn a_screen_turned_sideways_swaps_pan_and_tilt() {
        // The device pans about its own long axis (device Y). With the screen
        // turned a quarter, that axis lies across the picture, so the camera
        // sees a tilt.
        let mut gyro = Gyro::new();
        for i in 0..=60 {
            // WebKit order: beta is the rate about device Y.
            gyro.push(i as f64 * 10.0, 0.0, 20.0, 0.0, 90.0);
        }
        let v =
            rotation_vector(&Gyro::turn_as(&gyro.readings, 0.0, 500.0, AxisOrder::WebKit).unwrap());
        assert!(v.x.abs() > 0.15 && v.y.abs() < 1e-9, "{v:?}");
    }

    #[test]
    fn readings_that_do_not_cover_the_interval_give_nothing() {
        let mut gyro = Gyro::new();
        for i in 0..=20 {
            gyro.push(1000.0 + i as f64 * 10.0, 1.0, 2.0, 3.0, 0.0);
        }
        assert!(Gyro::turn_as(&gyro.readings, 700.0, 1100.0, AxisOrder::WebKit).is_none()); // starts long before the readings
                                                                                            // A little before the oldest reading is covered: it is taken to
                                                                                            // have held, and at its rate the turn is that much the greater.
        let reaching = Gyro::turn_as(&gyro.readings, 900.0, 1100.0, AxisOrder::WebKit).unwrap();
        let within = Gyro::turn_as(&gyro.readings, 1000.0, 1100.0, AxisOrder::WebKit).unwrap();
        assert!((angle_deg(&reaching) - 2.0 * angle_deg(&within)).abs() < 1e-9);
        assert!(Gyro::turn_as(&gyro.readings, 1100.0, 1400.0, AxisOrder::WebKit).is_none()); // ends after them
        assert!(Gyro::turn_as(&gyro.readings, 1050.0, 1150.0, AxisOrder::WebKit).is_some());
        // A hole in the middle.
        gyro.push(1500.0, 1.0, 2.0, 3.0, 0.0);
        assert!(Gyro::turn_as(&gyro.readings, 1150.0, 1450.0, AxisOrder::WebKit).is_none());
    }

    #[test]
    fn nonsense_and_late_readings_are_dropped() {
        let mut gyro = Gyro::new();
        gyro.push(100.0, f64::NAN, 0.0, 0.0, 0.0);
        assert_eq!(gyro.status(), GyroStatus::None);
        gyro.push(100.0, 1.0, 0.0, 0.0, 0.0);
        gyro.push(90.0, 1.0, 0.0, 0.0, 0.0);
        assert_eq!(gyro.readings.len(), 1);
        assert_eq!(gyro.status(), GyroStatus::Checking);
    }

    /// The camera's true orientation at `t_ms` for a pan-and-tilt motion,
    /// and the body rates that produce it.
    fn motion(t_ms: f64) -> (Mat3, (f64, f64, f64)) {
        let t = t_ms / 1000.0;
        // Pan back and forth, tilt at another rhythm.
        let pan = 0.4 * (1.3 * t).sin();
        let tilt = 0.2 * (0.9 * t).sin();
        let pan_rate = 0.4 * 1.3 * (1.3 * t).cos();
        let tilt_rate = 0.2 * 0.9 * (0.9 * t).cos();
        // R = Ry(pan) * Rx(tilt): the pan is about the world's vertical, so
        // in the camera's own axes its rate is turned by the tilt.
        let ry = rotation_from_vector(&Vec3::new(0.0, pan, 0.0));
        let rx = rotation_from_vector(&Vec3::new(tilt, 0.0, 0.0));
        let body = (tilt_rate, pan_rate * tilt.cos(), -pan_rate * tilt.sin());
        (ry.mul(&rx), body)
    }

    /// The same motion a tenth as large: a phone held as still as a hand
    /// holds it.
    fn slight_motion(t_ms: f64) -> (Mat3, (f64, f64, f64)) {
        let t = t_ms / 1000.0;
        let pan = 0.04 * (1.3 * t).sin();
        let tilt = 0.02 * (0.9 * t).sin();
        let pan_rate = 0.04 * 1.3 * (1.3 * t).cos();
        let tilt_rate = 0.02 * 0.9 * (0.9 * t).cos();
        let ry = rotation_from_vector(&Vec3::new(0.0, pan, 0.0));
        let rx = rotation_from_vector(&Vec3::new(tilt, 0.0, 0.0));
        let body = (tilt_rate, pan_rate * tilt.cos(), -pan_rate * tilt.sin());
        (ry.mul(&rx), body)
    }

    struct Lcg(u64);
    impl Lcg {
        /// Evenly between -1 and 1.
        fn next(&mut self) -> f64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((self.0 >> 11) as f64 / (1u64 << 53) as f64) * 2.0 - 1.0
        }
    }

    /// What a session is made of.
    struct Take {
        /// How the browser names the axes, and how late it stamps a frame.
        order: AxisOrder,
        delay_ms: f64,
        /// The camera's orientation and body rates at a time.
        motion: fn(f64) -> (Mat3, (f64, f64, f64)),
        /// The camera's position at a time.
        travel: fn(f64) -> Vec3,
        /// The scene is a wall facing the camera rather than points at all
        /// distances.
        flat: bool,
        /// One axis of the gyroscope reads backwards.
        flip_an_axis: bool,
        /// The accelerometer feels gravity.
        felt: bool,
        /// Of so many matches one is wrong, by up to a tenth of the picture.
        one_wrong_in: usize,
        frames: usize,
    }

    impl Take {
        fn turning(order: AxisOrder, delay_ms: f64) -> Self {
            Take {
                order,
                delay_ms,
                motion,
                travel: |_| Vec3::zero(),
                flat: false,
                flip_an_axis: false,
                felt: false,
                one_wrong_in: usize::MAX,
                frames: 240,
            }
        }
    }

    /// Half a pixel of a phone's picture, and its tolerances, in normalized
    /// image units (a focal length of 450 pixels).
    const PIXEL: f64 = 1.0 / 450.0;

    /// Run a session into `gyro`: a gyroscope reporting the motion's rates,
    /// and a picture of scattered points seen from the moving camera, a
    /// keyframe every 20 frames, matches good to half a pixel.
    fn run_into(gyro: &mut Gyro, take: &Take) {
        let mut random = Lcg(12345);
        let points: Vec<Vec3> = (0..90)
            .map(|_| {
                let depth = if take.flat {
                    2.0
                } else {
                    2.5 + 1.5 * random.next()
                };
                Vec3::new(
                    1.6 * depth * random.next(),
                    1.2 * depth * random.next(),
                    depth,
                )
            })
            .collect();
        let readings = readings_for(take.order, 9000.0, |t| (take.motion)(t).1);
        let mut next_reading = 0;
        let seen_from = |t_ms: f64, random: &mut Lcg| -> Vec<Option<Vec2>> {
            let (orientation, _) = (take.motion)(t_ms);
            let centre = (take.travel)(t_ms);
            points
                .iter()
                .map(|point| {
                    let p = orientation.transpose().mul_vec(&point.sub(&centre));
                    (p.z > 0.3 && (p.x / p.z).abs() < 0.8 && (p.y / p.z).abs() < 0.8).then(|| {
                        Vec2::new(
                            p.x / p.z + 0.5 * PIXEL * random.next(),
                            p.y / p.z + 0.5 * PIXEL * random.next(),
                        )
                    })
                })
                .collect()
        };
        let mut keyframe: Vec<Option<Vec2>> = Vec::new();
        for frame in 0..take.frames {
            let shown_ms = 500.0 + frame as f64 * 1000.0 / 30.0; // the moment the frame shows
            let stamped_ms = shown_ms + take.delay_ms;
            while next_reading < readings.len() && readings[next_reading].0 <= stamped_ms {
                let (t, a, b, g) = readings[next_reading];
                let b = if take.flip_an_axis { -b } else { b };
                gyro.push(t, a, b, g, 0.0);
                if take.felt {
                    let down = Vec3::new(0.0, 9.81, 0.0);
                    let g = (take.motion)(t).0.transpose().mul_vec(&down);
                    gyro.feel(t, [g.x, -g.y, -g.z]);
                }
                next_reading += 1;
            }
            let now = seen_from(shown_ms, &mut random);
            if frame % 20 == 0 {
                keyframe = now;
                gyro.mark_keyframe(Some(stamped_ms));
                continue;
            }
            let (mut first, mut second) = (Vec::new(), Vec::new());
            for (k, (before, now)) in keyframe.iter().zip(now.iter()).enumerate() {
                if let (Some(before), Some(now)) = (before, now) {
                    let wrong = if (k + 1).is_multiple_of(take.one_wrong_in) {
                        Vec2::new(0.1 * random.next(), 0.1 * random.next())
                    } else {
                        Vec2::new(0.0, 0.0)
                    };
                    first.push(*before);
                    second.push(Vec2::new(now.x + wrong.x, now.y + wrong.y));
                }
            }
            gyro.weigh_matches(stamped_ms, &first, &second, 1.5 * PIXEL, PIXEL);
        }
    }

    fn session(take: &Take) -> Gyro {
        let mut gyro = Gyro::new();
        run_into(&mut gyro, take);
        gyro
    }

    #[test]
    fn the_right_reading_is_found_and_believed() {
        for order in [AxisOrder::WebKit, AxisOrder::Standard] {
            for delay in [30.0, 65.0] {
                let gyro = session(&Take::turning(order, delay));
                assert_eq!(gyro.status(), GyroStatus::Used, "{order:?}");
                let (found_order, found_delay) = gyro.chosen().unwrap();
                assert_eq!(found_order, order);
                assert!(
                    (found_delay - delay).abs() <= 4.0,
                    "delay found as {found_delay}, is {delay}"
                );
                assert!(gyro.agreement() > 0.95, "explains {}", gyro.agreement());
            }
        }
    }

    #[test]
    fn a_gyroscope_that_contradicts_the_picture_is_left_out() {
        // One axis reversed: no axis order makes it agree.
        let gyro = session(&Take {
            flip_an_axis: true,
            ..Take::turning(AxisOrder::WebKit, 30.0)
        });
        assert_eq!(gyro.status(), GyroStatus::Rejected);
        assert!(gyro.chosen().is_none());
        assert!(gyro.turn_between(1000.0, 1100.0).is_none());
    }

    #[test]
    fn where_many_matches_are_wrong_gravity_has_the_right_reading_believed() {
        // One match in four is wrong: too many for the picture alone.
        for order in [AxisOrder::WebKit, AxisOrder::Standard] {
            let take = |felt| Take {
                felt,
                one_wrong_in: 4,
                ..Take::turning(order, 40.0)
            };
            assert!(session(&take(false)).chosen().is_none(), "{order:?}");
            let gyro = session(&take(true));
            assert_eq!(gyro.status(), GyroStatus::Used, "{order:?}");
            assert_eq!(gyro.chosen().unwrap().0, order);
        }
    }

    #[test]
    fn gravity_does_not_have_a_reversed_axis_believed() {
        for order in [AxisOrder::WebKit, AxisOrder::Standard] {
            let gyro = session(&Take {
                flip_an_axis: true,
                felt: true,
                ..Take::turning(order, 30.0)
            });
            assert!(gyro.chosen().is_none(), "{order:?}");
        }
    }

    #[test]
    fn once_believed_it_reports_the_true_turn() {
        let gyro = session(&Take::turning(AxisOrder::WebKit, 40.0));
        assert_eq!(gyro.status(), GyroStatus::Used);
        // Between two moments near the end of the session (only the last few
        // seconds of readings are kept), for frames stamped 40 ms after what
        // they show:
        let (from, to) = (7600.0, 8100.0);
        let turn = gyro.turn_between(from + 40.0, to + 40.0).unwrap();
        let truth = motion(from).0.transpose().mul(&motion(to).0);
        let off = angle_deg(&turn.transpose().mul(&truth));
        assert!(off < 0.3, "off by {off:.3} degrees");
    }

    #[test]
    fn a_still_phone_gives_no_verdict() {
        // Readings arrive, but the phone turns too little for any of them to
        // be told apart: nothing is believed and nothing is rejected.
        let mut gyro = Gyro::new();
        for i in 0..400 {
            gyro.push(i as f64 * 10.0, 0.01, -0.02, 0.0, 0.0);
        }
        let points: Vec<Vec2> = (0..40)
            .map(|i| Vec2::new(0.02 * i as f64 - 0.4, 0.3 - 0.015 * i as f64))
            .collect();
        gyro.mark_keyframe(Some(200.0));
        for frame in 1..100 {
            let told = gyro.weigh_matches(
                200.0 + frame as f64 * 33.3,
                &points,
                &points,
                1.5 * PIXEL,
                PIXEL,
            );
            assert_ne!(told, Weighing::Done);
        }
        assert_eq!(gyro.status(), GyroStatus::Checking);
    }

    #[test]
    fn sliding_past_a_wall_does_not_turn_the_gyroscope_away() {
        // The phone slides sideways past a flat scene and hardly turns. To a
        // camera that looks like turning, and a gyroscope held to the
        // camera's account of its turning would be thrown out for rightly
        // reporting none. Held to the matches it is believed: with the turn
        // it reports and a sideways move, they are fully explained.
        let gyro = session(&Take {
            motion: slight_motion,
            travel: |t_ms| Vec3::new(0.25 * (t_ms / 900.0).sin(), 0.0, 0.0),
            flat: true,
            ..Take::turning(AxisOrder::WebKit, 40.0)
        });
        assert_eq!(gyro.status(), GyroStatus::Used);
        let (order, delay) = gyro.chosen().unwrap();
        assert_eq!(order, AxisOrder::WebKit);
        assert!((delay - 40.0).abs() <= 25.0, "delay found as {delay}");
        assert!(gyro.agreement() > 0.95, "explains {}", gyro.agreement());
    }

    #[test]
    fn a_remembered_reading_is_used_from_the_first_reading() {
        let mut gyro = Gyro::new();
        assert!(gyro.believe(AxisOrder::WebKit, 42.0));
        assert_eq!(gyro.status(), GyroStatus::None);
        gyro.push(0.0, 1.0, 2.0, 3.0, 0.0);
        assert_eq!(gyro.status(), GyroStatus::Used);
        assert_eq!(gyro.chosen(), Some((AxisOrder::WebKit, 42.0)));
        // And once the phone has turned, the delay settles on the evidence.
        let mut gyro = Gyro::new();
        gyro.believe(AxisOrder::WebKit, 60.0);
        run_into(&mut gyro, &Take::turning(AxisOrder::WebKit, 30.0));
        assert_eq!(gyro.status(), GyroStatus::Used);
        let (_, delay) = gyro.chosen().unwrap();
        assert!((delay - 30.0).abs() <= 4.0, "delay settled at {delay}");
    }

    #[test]
    fn a_remembered_reading_that_is_wrong_is_dropped() {
        // Remembered as WebKit's order, but this browser keeps the standard.
        let mut gyro = Gyro::new();
        gyro.believe(AxisOrder::WebKit, 40.0);
        let take = Take::turning(AxisOrder::Standard, 40.0);
        run_into(
            &mut gyro,
            &Take {
                frames: 30,
                ..Take::turning(AxisOrder::Standard, 40.0)
            },
        );
        assert_ne!(
            gyro.chosen().map(|(order, _)| order),
            Some(AxisOrder::WebKit),
            "still believed after a second of turning"
        );
        let mut gyro = Gyro::new();
        gyro.believe(AxisOrder::WebKit, 40.0);
        run_into(&mut gyro, &take);
        assert_eq!(gyro.status(), GyroStatus::Used);
        assert_eq!(gyro.chosen().unwrap().0, AxisOrder::Standard);
    }

    #[test]
    fn a_remembered_reading_must_make_sense() {
        let mut gyro = Gyro::new();
        assert!(!gyro.believe(AxisOrder::WebKit, f64::NAN));
        assert!(!gyro.believe(AxisOrder::WebKit, 900.0));
        gyro.push(0.0, 1.0, 2.0, 3.0, 0.0);
        assert_eq!(gyro.status(), GyroStatus::Checking);
    }

    #[test]
    fn a_frame_without_a_time_breaks_the_record_of_the_turn() {
        let mut gyro = Gyro::new();
        for i in 0..200 {
            gyro.push(i as f64 * 10.0, 20.0, 10.0, 5.0, 0.0);
        }
        let points: Vec<Vec2> = (0..40)
            .map(|i| Vec2::new(0.02 * i as f64 - 0.4, 0.3 - 0.015 * i as f64))
            .collect();
        gyro.mark_keyframe(Some(500.0));
        let weigh =
            |gyro: &mut Gyro, at: f64| gyro.weigh_matches(at, &points, &points, 1.5 * PIXEL, PIXEL);
        assert_eq!(weigh(&mut gyro, 900.0), Weighing::Done);
        // A keyframe at a frame that came without a time: nothing can be
        // said until the next keyframe that has one.
        gyro.mark_keyframe(None);
        assert_eq!(weigh(&mut gyro, 1300.0), Weighing::NoRecord);
        gyro.mark_keyframe(Some(1300.0));
        assert_eq!(weigh(&mut gyro, 1700.0), Weighing::Done);
    }

    #[test]
    fn the_check_says_what_it_is_waiting_for() {
        // Points spread over the picture (not in a row, which a turn and a
        // step chosen to suit could account for between them).
        let points: Vec<Vec2> = (0..42)
            .map(|i| Vec2::new(0.12 * (i % 7) as f64 - 0.36, 0.1 * (i / 7) as f64 - 0.25))
            .collect();
        let weigh = |gyro: &mut Gyro, at: f64, matches: &[Vec2]| {
            gyro.weigh_matches(at, matches, matches, 1.5 * PIXEL, PIXEL)
        };

        // No gyroscope at all: nothing is waited for.
        let mut gyro = Gyro::new();
        assert_eq!(weigh(&mut gyro, 100.0, &points), Weighing::NoTime);
        assert_eq!(gyro.waiting_for(), "");

        // Readings every 10 ms from a phone that turns: frames are weighed.
        let mut turning = Gyro::new();
        for i in 0..300 {
            turning.push(i as f64 * 10.0, 20.0, 10.0, 5.0, 0.0);
        }
        turning.mark_keyframe(Some(500.0));
        for frame in 0..12 {
            let at = 600.0 + 33.0 * frame as f64;
            assert_eq!(weigh(&mut turning, at, &points), Weighing::Done);
        }
        assert_eq!(turning.waiting_for(), "");
        // Too few points in view to weigh anything against.
        for frame in 12..24 {
            let at = 600.0 + 33.0 * frame as f64;
            assert_eq!(weigh(&mut turning, at, &points[..10]), Weighing::FewMatches);
        }
        assert_eq!(turning.waiting_for(), "matches");
        // Frames that come without a time.
        for _ in 0..12 {
            assert_eq!(weigh(&mut turning, f64::NAN, &points), Weighing::NoTime);
        }
        assert_eq!(turning.waiting_for(), "times");

        // A phone lying still: every reading says the same, nothing to tell
        // them apart by.
        let mut still = Gyro::new();
        for i in 0..300 {
            still.push(i as f64 * 10.0, 0.0, 0.0, 0.0, 0.0);
        }
        still.mark_keyframe(Some(500.0));
        for frame in 0..12 {
            let at = 600.0 + 33.0 * frame as f64;
            assert_eq!(weigh(&mut still, at, &points), Weighing::HardlyTurned);
        }
        assert_eq!(still.waiting_for(), "turning");

        // Readings six times a second, as a page too busy to be handed them
        // gets: the turn between two of them is anyone's guess, so no record
        // of it reaches a frame.
        let mut sparse = Gyro::new();
        for i in 0..20 {
            sparse.push(i as f64 * 160.0, 20.0, 10.0, 5.0, 0.0);
        }
        sparse.mark_keyframe(Some(500.0));
        for frame in 0..12 {
            let at = 600.0 + 110.0 * frame as f64;
            assert_eq!(weigh(&mut sparse, at, &points), Weighing::NoRecord);
        }
        assert_eq!(sparse.status(), GyroStatus::Checking);
        assert_eq!(sparse.waiting_for(), "readings");
    }

    /// Turned about all three axes at once, held on its side: a reading every
    /// so many hundredths of a second but where `lost` says (in hundredths),
    /// for `long` of them. How far off, in degrees, is the turn told over the
    /// 0.78 s that end 0.45 s before the last?
    fn turn_told(every: usize, long: usize, lost: impl Fn(usize) -> bool) -> f64 {
        let held = |t: f64| (70.0 + 60.0 * t, 60.0 + 15.0 * t.sin(), 9.0 * t);
        let camera = |t: f64| {
            let (alpha, beta, gamma) = held(t);
            camera_to_earth(alpha, beta, gamma, 90.0)
        };
        let mut gyro = Gyro::new();
        assert!(gyro.believe(AxisOrder::WebKit, 40.0));
        for k in (0..long).step_by(every).filter(|k| !lost(*k)) {
            let t = k as f64 / 100.0;
            let turn = camera(t - 0.001).transpose() * camera(t + 0.001);
            let rate = rotation_vector(&turn).scale(500f64.to_degrees());
            // (From the camera's axes to those of the phone, whose screen is
            // turned by a quarter.)
            gyro.push(1000.0 * t, -rate.y, -rate.x, -rate.z, 90.0);
            let (alpha, beta, gamma) = held(t);
            gyro.held(1000.0 * t + 1.0, alpha, beta, gamma, 90.0);
        }
        // (Frames are stamped 40 ms after the readings of their moment.)
        let to = long as f64 / 100.0 - 0.45;
        let (from_ms, to_ms) = (1000.0 * to - 740.0, 1000.0 * to + 40.0);
        assert!(gyro.turn_between(from_ms, to_ms).is_none());
        let turn = gyro.turn_over(from_ms, to_ms).expect("a turn");
        let truth = camera(to - 0.78).transpose() * camera(to);
        assert!(rotation_vector(&truth).norm() > 0.6, "it hardly turned");
        let off = rotation_vector(&(truth.transpose() * turn)).norm();
        off.to_degrees()
    }

    #[test]
    fn a_turn_whose_readings_are_lost_is_told_by_how_the_phone_is_held() {
        // 100 readings a second, and none from 2 s to 2.7 s.
        let off = turn_told(1, 320, |k| k > 200 && k < 270);
        assert!(off < 0.3, "{off:.2} degrees off");
        // On a busy page there is a hole in every third of a second, so none
        // of the longest stretches they are compared over is without one.
        let off = turn_told(4, 320, |k| k % 32 >= 20 || (k > 200 && k < 270));
        assert!(off < 0.6, "{off:.2} degrees off");
    }

    #[test]
    fn a_heading_that_goes_its_own_way_is_not_believed() {
        // A browser that gives no heading of its own says 0 all the while.
        let mut gyro = Gyro::new();
        assert!(gyro.believe(AxisOrder::WebKit, 40.0));
        for k in 0..320 {
            let t = k as f64 * 10.0;
            if t > 2000.0 && t < 2700.0 {
                continue;
            }
            // Held upright, turned about its own long side at 40 degrees a
            // second.
            gyro.push(t, 0.0, 40.0, 0.0, 0.0);
            gyro.held(t, 0.0, 90.0, 0.0, 0.0);
        }
        assert!(gyro.turn_over(2010.0, 2790.0).is_none());
    }

    #[test]
    fn rotation_vector_round_trips() {
        for v in [
            Vec3::new(0.1, -0.2, 0.05),
            Vec3::new(0.0, 0.0, 1.5),
            Vec3::new(1e-7, 0.0, -2e-7),
        ] {
            let back = rotation_vector(&rotation_from_vector(&v));
            assert!(back.sub(&v).norm() < 1e-9, "{v:?} -> {back:?}");
        }
    }
}
