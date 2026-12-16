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
//! correlation was 0.96 to 1.00 in every stretch that counted; held still,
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
//! right) is made larger or smaller about the world's origin, with the
//! camera (`Measured::Part`).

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
/// The most stretches kept.
const KEPT: usize = 12;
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
    /// larger about the world's origin, with the camera: it had come away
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
    /// The part of the map the tracker stood on (see the tracker's
    /// `island`): its positions are in that part's units.
    pub part: u32,
    /// Sums over the stretch: of the tracker's account squared, and of the
    /// two accounts multiplied.
    seen: f64,
    both: f64,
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
        }
    }

    /// Tracking starts afresh: the world is in units of its own again. The
    /// readings are kept, and so is the sign they were found to come with.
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
        // Readings must arrive in order; a stray earlier one is dropped.
        if self.readings.back().is_some_and(|last| t_ms <= last.t_ms) {
            return;
        }
        self.readings.push_back(Reading {
            t_ms,
            linear,
            with_gravity,
            screen_angle: screen_angle_deg.to_radians(),
        });
        while self
            .readings
            .front()
            .is_some_and(|first| first.t_ms < t_ms - KEEP_MS)
        {
            self.readings.pop_front();
        }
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
        let (seen, both) = self
            .stretches
            .iter()
            .filter(|s| s.part == self.part)
            .fold((0.0, 0.0), |(seen, both), s| (seen + s.seen, both + s.both));
        (seen > 0.0).then(|| (both / seen).abs())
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
    /// the stretches found is put in the new units. `None`: the world's
    /// scale changed by an amount not known (the map began again), and what
    /// was found is let go.
    pub fn rescaled(&mut self, factor: Option<f64>) {
        self.interrupt();
        match factor {
            Some(factor) if factor.is_finite() && factor > 0.0 => {
                for stretch in self.stretches.iter_mut() {
                    stretch.per_unit /= factor;
                    stretch.seen *= factor * factor;
                    stretch.both *= factor;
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
            stretch.per_unit /= size;
            stretch.seen *= size * size;
            stretch.both *= size;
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
        let stretch = match outcome {
            Ok(stretch) => stretch,
            Err(waiting) => {
                self.waiting = waiting;
                return None;
            }
        };
        self.last = Some(stretch);
        if stretch.agreement.abs() < AGREEMENT || stretch.motion_m < LEAST_MOTION_M {
            self.waiting = Waiting::Motion;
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

        // Each reading in the world, by the tracker's orientation then.
        let world: Vec<Vec3> = readings
            .iter()
            .map(|r| {
                let device =
                    (if linear { r.linear } else { r.with_gravity }).unwrap_or(Vec3::zero());
                orientation_at(&frames, r.t_ms).mul_vec(&camera_axes(&device, r.screen_angle))
            })
            .collect();
        // Integrated twice, from the first reading on.
        let mut places = Vec::with_capacity(world.len());
        places.push(Vec3::zero());
        let mut speed = Vec3::zero();
        for i in 1..world.len() {
            let dt = (readings[i].t_ms - readings[i - 1].t_ms) / 1000.0;
            let new_speed = speed.add(&world[i - 1].add(&world[i]).scale(0.5 * dt));
            places.push(places[i - 1].add(&speed.add(&new_speed).scale(0.5 * dt)));
            speed = new_speed;
        }
        // Where that puts the phone at each frame.
        let felt: Vec<Vec3> = frames
            .iter()
            .map(|frame| {
                let after = readings
                    .partition_point(|r| r.t_ms < frame.t_ms)
                    .clamp(1, readings.len() - 1);
                let (a, b) = (readings[after - 1].t_ms, readings[after].t_ms);
                let share = ((frame.t_ms - a) / (b - a)).clamp(0.0, 1.0);
                places[after - 1]
                    .scale(1.0 - share)
                    .add(&places[after].scale(share))
            })
            .collect();
        let times: Vec<f64> = frames.iter().map(|frame| frame.t_ms).collect();
        let seen: Vec<Vec3> = frames.iter().map(|frame| frame.centre).collect();
        let (Some(seen), Some(felt)) = (detrended(&times, &seen), detrended(&times, &felt)) else {
            return Err(Waiting::Tracking);
        };

        let (mut ss, mut sf, mut ff) = (0.0, 0.0, 0.0);
        for (s, f) in seen.iter().zip(&felt) {
            ss += s.dot(s);
            sf += s.dot(f);
            ff += f.dot(f);
        }
        if ss <= 0.0 || ff <= 0.0 {
            return Err(Waiting::Motion);
        }
        Ok(Stretch {
            per_unit: sf / ss,
            agreement: sf / (ss * ff).sqrt(),
            motion_m: (ff / frames.len() as f64).sqrt(),
            part: self.part,
            seen: ss,
            both: sf,
        })
    }
}

/// What stretches of one sign say together: their ratio (each weighing as
/// much as the tracker saw of its motion), how far their ratios spread (rms,
/// as a share of it), and how well the ratio is known (as a share of it;
/// stretches overlap by half, so two of them are taken to say as much as
/// one).
fn summed<'a>(stretches: impl Iterator<Item = &'a Stretch> + Clone) -> (f64, f64, f64) {
    let total: f64 = stretches.clone().map(|s| s.seen).sum();
    let ratio = stretches.clone().map(|s| s.both).sum::<f64>() / total;
    let spread = (stretches
        .clone()
        .map(|s| s.seen * (s.per_unit - ratio).powi(2))
        .sum::<f64>()
        / total)
        .sqrt()
        / ratio.abs();
    let squares: f64 = stretches.map(|s| s.seen * s.seen).sum();
    let count = total * total / squares;
    let sure = spread / (0.5 * count).max(1.0).sqrt();
    (ratio, spread, sure)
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

/// The tracker's orientation at a time, turned evenly between the frames
/// either side (the first's or the last's beyond them).
fn orientation_at(frames: &[&Frame], t_ms: f64) -> Mat3 {
    let after = frames.partition_point(|frame| frame.t_ms < t_ms);
    if after == 0 {
        return frames[0].rotation;
    }
    if after >= frames.len() {
        return frames[frames.len() - 1].rotation;
    }
    let (a, b) = (frames[after - 1], frames[after]);
    let share = (t_ms - a.t_ms) / (b.t_ms - a.t_ms);
    let turn = rotation_vector(&a.rotation.transpose().mul(&b.rotation));
    a.rotation.mul(&rotation_from_vector(&turn.scale(share)))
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
            }
        }
    }

    /// Run `seconds` of a phone at 30 frames a second; return the factor
    /// the measure asked for (and at which second), and the measure.
    fn run(phone: &Phone, seconds: f64) -> (Option<(f64, f64)>, Metres) {
        let (asked, metres) = run_drifting(phone, seconds, &|_| 1.0);
        let taken = asked.iter().find_map(|(asked, at)| match asked {
            Measured::World(factor) => Some((*factor, *at)),
            Measured::Part(_) => None,
        });
        (taken, metres)
    }

    /// As `run`, with the tracker's map coming away from the scale it was
    /// given as the session goes on: at `t` seconds its positions are
    /// `drift(t)` times what they would be. Every factor asked for is
    /// applied to the positions from then on; all that was asked is
    /// returned, with when.
    fn run_drifting(
        phone: &Phone,
        seconds: f64,
        drift: &dyn Fn(f64) -> f64,
    ) -> (Vec<(Measured, f64)>, Metres) {
        let mut metres = Metres::new();
        let up = Vec3::new(0.0, -1.0, 0.0);
        let mut next_reading = -0.2;
        let mut asked = Vec::new();
        let mut applied = 1.0;
        let mut noise = 0x2545F4914F6CDD1Du64;
        let mut wobble = || {
            noise ^= noise << 13;
            noise ^= noise >> 7;
            noise ^= noise << 17;
            (noise % 2001) as f64 / 1000.0 - 1.0
        };
        let place = |t: f64| {
            if phone.still {
                (Vec3::zero(), Vec3::zero())
            } else {
                sway(t)
            }
        };
        let frames = (seconds * 30.0) as usize;
        for i in 0..frames {
            let shown = i as f64 / 30.0;
            let stamped_ms = shown * 1000.0 + phone.delay_ms;
            while next_reading * 1000.0 <= stamped_ms {
                let t = next_reading;
                let world = place(t).1;
                let felt = if phone.gravity_only {
                    // What an accelerometer feels: its acceleration and the
                    // floor's push against gravity.
                    world.add(&up.scale(9.81))
                } else {
                    world
                };
                let mut device = device_axes(&turned(t).transpose().mul_vec(&felt));
                device = device.add(&Vec3::new(wobble(), wobble(), wobble()).scale(0.02));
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
            let centre = place(shown)
                .0
                .scale(drift(shown) * applied / phone.per_unit);
            if let Some(measured) = metres.note_frame(
                Some(stamped_ms),
                phone.delay_ms,
                &turned(shown),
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
        }
        (asked, metres)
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
                part: 0,
                seen: 4.0,
                both: -2.0,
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
        let (asked, metres) = run_drifting(&Phone::iphone(0.7), 30.0, &|_| 1.0);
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
        let (asked, metres) = run_drifting(&Phone::iphone(0.7), 24.0, &drift);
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
    fn a_part_carried_over_takes_its_stretches_with_it() {
        let mut metres = Metres::new();
        let stretch = |part: u32, per_unit: f64| Stretch {
            per_unit,
            agreement: 0.99,
            motion_m: 0.02,
            part,
            seen: 4.0,
            both: 4.0 * per_unit,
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
