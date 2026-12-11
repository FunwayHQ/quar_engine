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
//! and each combination of axis order and delay is treated as a hypothesis.
//! Every hypothesis is scored against the turning the picture alone shows,
//! over windows of ten frames. Only when one of them clearly explains that
//! turning is the gyroscope believed; from then on the tracker asks it how
//! the camera turned between any two frames. The scoring goes on while it is
//! in use (on frames whose orientation rests on the picture and not on the
//! gyroscope itself), with old evidence fading: the delay keeps settling,
//! and a gyroscope that stops agreeing is dropped again. If no hypothesis
//! ever agrees, the gyroscope is left out and the tracker carries on with
//! the camera alone.

use std::collections::VecDeque;

use super::essential_pure::rotation_from_vector;
use super::linalg::{Mat3, Vec3};

/// How the browser names the gyroscope's axes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AxisOrder {
    /// As the standard has it: alpha about Z, beta about X, gamma about Y.
    Standard,
    /// As WebKit has it: alpha about X, beta about Y, gamma about Z.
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
    /// Readings are arriving and being compared with the camera.
    Checking,
    /// One reading of the gyroscope agrees with the camera: it is in use.
    Used,
    /// The phone has turned plenty and no reading of the gyroscope agrees
    /// with the camera. It is left out, and stays on trial.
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

/// Readings older than this are dropped.
const KEEP_MS: f64 = 3000.0;

/// Frames over which the camera's turn is compared with the gyroscope's.
/// Long enough for a real turn to stand well clear of the camera's
/// frame-to-frame noise.
const COMPARE_FRAMES: usize = 10;

/// How much of the evidence is kept from one comparison to the next. With a
/// comparison every other frame, what happened ten seconds ago counts for
/// about a fifth of what happens now.
const FORGET: f64 = 0.99;

/// Turning, in radians and summed over the comparisons made, before a
/// verdict is given. The windows compared overlap five-fold, so this is
/// about 5 degrees of actual turning: a moment of ordinary hand movement.
const TURNING_FOR_VERDICT: f64 = 0.45;

/// Share of the camera's turning a hypothesis must account for to be believed.
const AGREEMENT_TO_USE: f64 = 0.8;

/// And by how much it must beat the best hypothesis with the other axis order.
const MARGIN_OVER_OTHER_ORDER: f64 = 0.2;

/// A gyroscope in use is dropped again when it accounts for less than this
/// share of the camera's recent turning.
const AGREEMENT_TO_KEEP: f64 = 0.5;

/// With this much turning seen (summed the same way: about 25 degrees of
/// actual turning) and no hypothesis accounting for even half of it, the
/// gyroscope is reported as rejected.
const TURNING_TO_REJECT: f64 = 2.1;

/// The newest reading is taken to hold for this long, in milliseconds, when
/// a frame needs the gyroscope a little past it.
const STRETCH_MS: f64 = 25.0;

/// Readings further apart than this, in milliseconds, leave a hole: how the
/// device turned in it is unknown.
const HOLE_MS: f64 = 100.0;

/// A hypothesis about how to read the gyroscope, and how well it has done.
#[derive(Debug, Clone, Copy)]
struct Hypothesis {
    order: AxisOrder,
    delay_ms: f64,
    /// Squared differences between its turn and the camera's, summed over
    /// the comparisons it took part in (older ones fading).
    error: f64,
    /// The camera's squared turns over the same comparisons.
    energy: f64,
}

impl Hypothesis {
    /// Share of the camera's turning it accounts for: 1 is all of it.
    fn agreement(&self) -> f64 {
        if self.energy > 0.0 {
            1.0 - self.error / self.energy
        } else {
            f64::NEG_INFINITY
        }
    }
}

/// A frame's time and the camera's orientation at it, for comparisons.
#[derive(Debug, Clone, Copy)]
struct FrameMark {
    t_ms: f64,
    /// Camera-to-world rotation as the picture alone gave it.
    orientation: Mat3,
}

/// The gyroscope's readings, and the verdict on how to read them.
#[derive(Debug, Clone)]
pub struct Gyro {
    readings: VecDeque<Reading>,
    hypotheses: Vec<Hypothesis>,
    /// Recent frames, for comparing turns over `COMPARE_FRAMES`.
    marks: VecDeque<FrameMark>,
    /// Frames seen since the comparison (re)started, to compare every other one.
    frames_marked: usize,
    /// The camera's turns compared so far, summed (older ones fading), radians.
    turning: f64,
    status: GyroStatus,
    /// The axis order and delay in use, while the status is `Used`.
    chosen: Option<(AxisOrder, f64)>,
    /// Share of the camera's turning the best hypothesis accounts for.
    agreement: f64,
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
                hypotheses.push(Hypothesis {
                    order,
                    delay_ms,
                    error: 0.0,
                    energy: 0.0,
                });
            }
        }
        Self {
            readings: VecDeque::new(),
            hypotheses,
            marks: VecDeque::new(),
            frames_marked: 0,
            turning: 0.0,
            status: GyroStatus::None,
            chosen: None,
            agreement: 0.0,
        }
    }

    /// Forget everything, including the verdict.
    pub fn reset(&mut self) {
        *self = Self::new();
    }

    /// Forget the frames being compared (the camera's world has restarted),
    /// keeping the readings and the verdict.
    pub fn restart_comparison(&mut self) {
        self.marks.clear();
        self.frames_marked = 0;
    }

    /// The frames being compared have so far been described by one account
    /// of the camera's orientation and will from now on be described by
    /// another, which has the newest of them at `newest_as`. Two accounts of
    /// the same camera differ by a turn of the world they are told in, which
    /// is fixed over the few frames a comparison spans. The frames held are
    /// moved by that turn, so that a comparison across the change is made up
    /// of each account's own measure of its part, and nothing of the
    /// difference between them.
    pub fn carry_comparison_to(&mut self, newest_as: &Mat3) {
        let Some(newest) = self.marks.back() else {
            return;
        };
        let shift = newest_as.mul(&newest.orientation.transpose());
        for mark in &mut self.marks {
            mark.orientation = shift.mul(&mark.orientation);
        }
    }

    pub fn status(&self) -> GyroStatus {
        self.status
    }

    /// The axis order and delay (milliseconds) in use, while the gyroscope
    /// is believed.
    pub fn chosen(&self) -> Option<(AxisOrder, f64)> {
        self.chosen
    }

    /// Share of the camera's recent turning that the best reading of the
    /// gyroscope accounts for (1 is all of it). Meaningful once some turning
    /// was seen.
    pub fn agreement(&self) -> f64 {
        self.agreement
    }

    /// Add a reading as the browser reported it: `rotationRate.alpha`,
    /// `.beta`, `.gamma` in degrees per second, the event's time in
    /// milliseconds, and the screen's angle in degrees.
    pub fn push(&mut self, t_ms: f64, alpha: f64, beta: f64, gamma: f64, screen_angle_deg: f64) {
        let values = [t_ms, alpha, beta, gamma, screen_angle_deg];
        if values.iter().any(|v| !v.is_finite()) {
            return;
        }
        // Readings must arrive in order; a stray earlier one is dropped.
        if let Some(last) = self.readings.back() {
            if t_ms <= last.t_ms {
                return;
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
            .is_some_and(|first| first.t_ms < t_ms - KEEP_MS)
        {
            self.readings.pop_front();
        }
        if self.status == GyroStatus::None {
            self.status = GyroStatus::Checking;
        }
    }

    /// A reading's turn rate in the rear camera's axes (X right, Y down, Z
    /// forward), in radians per second, for one axis order.
    fn camera_rate(reading: &Reading, order: AxisOrder) -> Vec3 {
        let [alpha, beta, gamma] = reading.reported;
        // The device's own axes: X to the right edge, Y to the top edge, Z
        // out of the screen.
        let (x, y, z) = match order {
            AxisOrder::Standard => (beta, gamma, alpha),
            AxisOrder::WebKit => (alpha, beta, gamma),
        };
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
        if first.t_ms > from_ms || last.t_ms + STRETCH_MS < to_ms {
            return None;
        }
        // The last reading at or before the start.
        let mut index = readings.partition_point(|r| r.t_ms <= from_ms) - 1;
        let mut turn = Mat3::identity();
        let mut t = from_ms;
        while t < to_ms {
            let reading = &readings[index];
            let (rate, until) = match readings.get(index + 1) {
                Some(next) => {
                    if next.t_ms - reading.t_ms > HOLE_MS {
                        return None;
                    }
                    // Between two readings the rate is taken to change
                    // evenly; over a piece of that stretch, the rate at the
                    // piece's middle stands for all of it.
                    let until = next.t_ms.min(to_ms);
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

    /// How the camera turned between two frame times according to the
    /// gyroscope, while it is believed: the rotation D with
    /// R(t1) = R(t0) * D for camera-to-world orientations. `None` when the
    /// gyroscope is not in use or its readings do not cover the interval.
    pub fn turn_between(&self, from_ms: f64, to_ms: f64) -> Option<Mat3> {
        let (order, delay_ms) = self.chosen?;
        Self::turn_as(&self.readings, from_ms - delay_ms, to_ms - delay_ms, order)
    }

    /// Show the gyroscope how the picture alone has the camera oriented at a
    /// frame, so that each way of reading it can be scored. `orientation` is
    /// the camera-to-world rotation. `from_picture` says whether it really
    /// rests on the picture: an orientation that was itself taken from the
    /// gyroscope, or guessed, is no evidence and must be passed as `false`.
    pub fn compare_with_camera(&mut self, t_ms: f64, orientation: &Mat3, from_picture: bool) {
        if self.status == GyroStatus::None {
            return;
        }
        if !from_picture {
            // A gap in the evidence: do not compare across it.
            self.restart_comparison();
            return;
        }
        self.marks.push_back(FrameMark {
            t_ms,
            orientation: *orientation,
        });
        self.frames_marked += 1;
        if self.marks.len() <= COMPARE_FRAMES {
            return;
        }
        let Some(then) = self.marks.pop_front() else {
            return;
        };
        // Compare every other frame: neighbouring windows overlap almost
        // entirely and say nearly the same thing.
        if self.frames_marked % 2 == 1 {
            return;
        }

        // How the picture says the camera turned over the window, in the
        // camera's own axes.
        let camera_turn = rotation_vector(&then.orientation.transpose().mul(orientation));
        let camera_energy = camera_turn.norm_squared();
        let mut scored = false;
        for hypothesis in &mut self.hypotheses {
            hypothesis.error *= FORGET;
            hypothesis.energy *= FORGET;
            let from = then.t_ms - hypothesis.delay_ms;
            let to = t_ms - hypothesis.delay_ms;
            let Some(turn) = Self::turn_as(&self.readings, from, to, hypothesis.order) else {
                continue;
            };
            hypothesis.error += rotation_vector(&turn).sub(&camera_turn).norm_squared();
            hypothesis.energy += camera_energy;
            scored = true;
        }
        self.turning *= FORGET;
        if !scored {
            return;
        }
        self.turning += camera_energy.sqrt();
        self.judge();
    }

    /// Whether a hypothesis took part in enough of the comparisons for its
    /// score to be set beside the others'.
    fn has_enough_evidence(&self, hypothesis: &Hypothesis) -> bool {
        let most = self.hypotheses.iter().map(|h| h.energy).fold(0.0, f64::max);
        hypothesis.energy > 0.0 && hypothesis.energy >= 0.8 * most
    }

    /// The delay that fits best for one axis order: the best of the values
    /// tried, moved towards whichever neighbour did nearly as well.
    fn best_delay(&self, order: AxisOrder) -> Option<f64> {
        let scored: Vec<(f64, f64)> = self
            .hypotheses
            .iter()
            .filter(|h| h.order == order && self.has_enough_evidence(h))
            .map(|h| (h.delay_ms, h.error / h.energy))
            .collect();
        let best = (0..scored.len()).min_by(|&a, &b| {
            scored[a]
                .1
                .partial_cmp(&scored[b].1)
                .unwrap_or(std::cmp::Ordering::Equal)
        })?;
        let (d1, e1) = scored[best];
        if best == 0 || best + 1 == scored.len() {
            return Some(d1);
        }
        // The lowest point of the parabola through the best value and its
        // two neighbours.
        let (d0, e0) = scored[best - 1];
        let (d2, e2) = scored[best + 1];
        let slope_before = (e1 - e0) / (d1 - d0);
        let slope_after = (e2 - e1) / (d2 - d1);
        let curvature = (slope_after - slope_before) / (d2 - d0);
        if curvature.is_nan() || curvature <= 0.0 {
            return Some(d1);
        }
        let lowest = 0.5 * (d0 + d1) - slope_before / (2.0 * curvature);
        Some(lowest.clamp(d0, d2))
    }

    /// How well the best hypothesis with this axis order does.
    fn best_agreement(&self, order: AxisOrder) -> f64 {
        self.hypotheses
            .iter()
            .filter(|h| h.order == order && self.has_enough_evidence(h))
            .map(|h| h.agreement())
            .fold(f64::NEG_INFINITY, f64::max)
    }

    /// Decide whether the evidence is enough to believe a way of reading the
    /// gyroscope, to go on believing it, or to report it as contradicting
    /// the camera.
    fn judge(&mut self) {
        let standard = self.best_agreement(AxisOrder::Standard);
        let webkit = self.best_agreement(AxisOrder::WebKit);
        if standard == f64::NEG_INFINITY && webkit == f64::NEG_INFINITY {
            return;
        }
        let enough_turning = self.turning >= TURNING_FOR_VERDICT;

        if let Some((order, _)) = self.chosen {
            // In use: keep to the axis order that was believed for as long
            // as it goes on explaining the camera's turning, and let the
            // delay settle as the evidence grows.
            self.agreement = match order {
                AxisOrder::Standard => standard,
                AxisOrder::WebKit => webkit,
            };
            if enough_turning && self.agreement < AGREEMENT_TO_KEEP {
                self.chosen = None;
                self.status = GyroStatus::Checking;
            } else if let Some(delay_ms) = self.best_delay(order) {
                self.chosen = Some((order, delay_ms));
            }
            return;
        }

        let (order, agreement, other) = if webkit >= standard {
            (AxisOrder::WebKit, webkit, standard)
        } else {
            (AxisOrder::Standard, standard, webkit)
        };
        self.agreement = agreement;
        if enough_turning
            && agreement >= AGREEMENT_TO_USE
            && agreement - other >= MARGIN_OVER_OTHER_ORDER
        {
            if let Some(delay_ms) = self.best_delay(order) {
                self.status = GyroStatus::Used;
                self.chosen = Some((order, delay_ms));
            }
        } else if self.turning >= TURNING_TO_REJECT && agreement < AGREEMENT_TO_KEEP {
            self.status = GyroStatus::Rejected;
        } else if self.status == GyroStatus::Rejected && agreement >= AGREEMENT_TO_KEEP {
            // It has started to agree again: back on trial.
            self.status = GyroStatus::Checking;
        }
    }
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
        assert!(Gyro::turn_as(&gyro.readings, 900.0, 1100.0, AxisOrder::WebKit).is_none()); // starts before the readings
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

    /// Run a pan-and-tilt session: a gyroscope with the given order, frames
    /// stamped `delay_ms` after the motion they show, and a camera whose own
    /// estimate is off by `camera_noise` radians per frame.
    fn session(order: AxisOrder, delay_ms: f64, camera_noise: f64, flip_an_axis: bool) -> Gyro {
        let mut gyro = Gyro::new();
        let readings = readings_for(order, 9000.0, |t| motion(t).1);
        let mut next_reading = 0;
        let mut seed = 12345u64;
        let mut noise = || {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((seed >> 11) as f64 / (1u64 << 53) as f64) * 2.0 - 1.0
        };
        for frame in 0..240 {
            let shown_ms = 500.0 + frame as f64 * 1000.0 / 30.0; // the moment the frame shows
            let stamped_ms = shown_ms + delay_ms;
            while next_reading < readings.len() && readings[next_reading].0 <= stamped_ms {
                let (t, a, b, g) = readings[next_reading];
                let b = if flip_an_axis { -b } else { b };
                gyro.push(t, a, b, g, 0.0);
                next_reading += 1;
            }
            let (truth, _) = motion(shown_ms);
            let wobble = rotation_from_vector(&Vec3::new(
                camera_noise * noise(),
                camera_noise * noise(),
                camera_noise * noise(),
            ));
            gyro.compare_with_camera(stamped_ms, &truth.mul(&wobble), true);
        }
        gyro
    }

    #[test]
    fn the_right_reading_is_found_and_believed() {
        for order in [AxisOrder::WebKit, AxisOrder::Standard] {
            let gyro = session(order, 30.0, 0.004, false);
            assert_eq!(gyro.status(), GyroStatus::Used, "{order:?}");
            let (found_order, found_delay) = gyro.chosen().unwrap();
            assert_eq!(found_order, order);
            assert!(
                (found_delay - 30.0).abs() <= 10.0,
                "delay found as {found_delay}"
            );
            assert!(gyro.agreement() > 0.9);
        }
    }

    #[test]
    fn a_gyroscope_that_contradicts_the_camera_is_left_out() {
        // One axis reversed: no axis order makes it agree.
        let gyro = session(AxisOrder::WebKit, 30.0, 0.004, true);
        assert_ne!(gyro.status(), GyroStatus::Used);
        assert!(gyro.chosen().is_none());
        assert!(gyro.turn_between(1000.0, 1100.0).is_none());
    }

    #[test]
    fn once_believed_it_reports_the_true_turn() {
        let gyro = session(AxisOrder::WebKit, 40.0, 0.004, false);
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
        let mut gyro = Gyro::new();
        for i in 0..400 {
            gyro.push(i as f64 * 10.0, 0.01, -0.02, 0.0, 0.0);
        }
        for frame in 0..100 {
            gyro.compare_with_camera(200.0 + frame as f64 * 33.3, &Mat3::identity(), true);
        }
        assert_eq!(gyro.status(), GyroStatus::Checking);
    }

    #[test]
    fn unreliable_frames_break_the_comparison() {
        let mut gyro = Gyro::new();
        gyro.push(0.0, 0.0, 0.0, 0.0, 0.0);
        for frame in 0..8 {
            gyro.compare_with_camera(frame as f64 * 33.0, &Mat3::identity(), true);
        }
        assert_eq!(gyro.marks.len(), 8);
        gyro.compare_with_camera(300.0, &Mat3::identity(), false);
        assert!(gyro.marks.is_empty());
    }

    #[test]
    fn a_change_of_witness_does_not_break_the_comparison() {
        // The camera's orientation is told by two witnesses in turn, each in
        // a world of its own (turned against the other's by a third of a
        // radian), changing every 7 frames. A comparison spans 10 frames, so
        // if every change began the comparison again there would never be
        // one. Carried over, the frames compare as if one witness had told
        // it all.
        let worlds = [
            Mat3::identity(),
            rotation_from_vector(&Vec3::new(0.2, -0.25, 0.1)),
        ];
        let mut gyro = Gyro::new();
        let readings = readings_for(AxisOrder::WebKit, 9000.0, |t| motion(t).1);
        let mut next_reading = 0;
        let mut witness = 0;
        for frame in 0..240 {
            let shown_ms = 500.0 + frame as f64 * 1000.0 / 30.0;
            let stamped_ms = shown_ms + 40.0;
            while next_reading < readings.len() && readings[next_reading].0 <= stamped_ms {
                let (t, a, b, g) = readings[next_reading];
                gyro.push(t, a, b, g, 0.0);
                next_reading += 1;
            }
            let (truth, _) = motion(shown_ms);
            gyro.compare_with_camera(stamped_ms, &worlds[witness].mul(&truth), true);
            if frame % 7 == 6 {
                // Both saw this frame; the other one goes on from here.
                witness = 1 - witness;
                gyro.carry_comparison_to(&worlds[witness].mul(&truth));
            }
        }
        assert_eq!(gyro.status(), GyroStatus::Used);
        let (order, delay) = gyro.chosen().unwrap();
        assert_eq!(order, AxisOrder::WebKit);
        assert!((delay - 40.0).abs() <= 3.0, "delay found as {delay}");
        assert!(gyro.agreement() > 0.99, "agreement {}", gyro.agreement());

        // Set side by side as they are, the two accounts make no sense.
        let mut naive = Gyro::new();
        let mut next_reading = 0;
        let mut witness = 0;
        for frame in 0..240 {
            let shown_ms = 500.0 + frame as f64 * 1000.0 / 30.0;
            let stamped_ms = shown_ms + 40.0;
            while next_reading < readings.len() && readings[next_reading].0 <= stamped_ms {
                let (t, a, b, g) = readings[next_reading];
                naive.push(t, a, b, g, 0.0);
                next_reading += 1;
            }
            let (truth, _) = motion(shown_ms);
            naive.compare_with_camera(stamped_ms, &worlds[witness].mul(&truth), true);
            if frame % 7 == 6 {
                witness = 1 - witness;
            }
        }
        assert_ne!(naive.status(), GyroStatus::Used);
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
