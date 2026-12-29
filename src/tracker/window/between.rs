//! What the motion sensors say of the way from one place to the next,
//! whatever the place: how the phone turned, how much faster it went, and
//! how far it came, each as it was held at the first; how that hangs on what
//! the sensors read too much; and how sure it is. (After "On-Manifold
//! Preintegration for Real-Time Visual-Inertial Odometry", C. Forster,
//! L. Carlone, F. Dellaert and D. Scaramuzza, 2017.)

use super::{cholesky, solve_with, Excess, Readings, Stand, GRAVITY};
use crate::tracker::essential_pure::{rotation_from_vector, skew_matrix};
use crate::tracker::linalg::{Mat3, Vec3};

/// How far the gyroscope's readings scatter (radians per second, over one
/// second), and the accelerometer's (metres per second squared).
const GYRO_SCATTER: f64 = 0.002;
const FELT_SCATTER: f64 = 0.01;
/// Nothing is summed in longer steps (s).
const LONGEST_STEP: f64 = 0.02;
/// Readings further apart than this (s) say nothing of what lies between.
const WIDEST_GAP: f64 = 0.06;
/// Nor does the last one of what comes this long after it.
const STALE: f64 = 0.03;
/// How much less than usual the push is believed where nothing was read.
const UNREAD: f64 = 1e4;

/// Turn, speed, way: three numbers each.
pub(super) type Nine = [[f64; 9]; 9];

/// A short stretch: how long (s), how fast the phone turned, how hard it was
/// pushed, and how much less than usual that push is to be believed.
#[derive(Clone, Copy)]
struct Told {
    seconds: f64,
    rate: Vec3,
    push: Vec3,
    loose: f64,
}

#[derive(Clone)]
pub(super) struct Between {
    pub seconds: f64,
    pub turn: Mat3,
    pub speed: Vec3,
    pub way: Vec3,
    /// How the three change with what the gyroscope reads too much, and (the
    /// turn does not) with what the accelerometer does.
    pub turn_by_gyro: Mat3,
    pub speed_by_gyro: Mat3,
    pub speed_by_felt: Mat3,
    pub way_by_gyro: Mat3,
    pub way_by_felt: Mat3,
    doubt: Nine,
    /// The doubt turned over: how firmly it holds.
    pub firm: Nine,
    /// What the sensors were taken to read too much.
    pub excess: Excess,
    told: Vec<Told>,
}

impl Between {
    fn new(excess: Excess) -> Self {
        Self {
            seconds: 0.0,
            turn: Mat3::identity(),
            speed: Vec3::zero(),
            way: Vec3::zero(),
            turn_by_gyro: Mat3::zeros(),
            speed_by_gyro: Mat3::zeros(),
            speed_by_felt: Mat3::zeros(),
            way_by_gyro: Mat3::zeros(),
            way_by_felt: Mat3::zeros(),
            doubt: [[0.0; 9]; 9],
            firm: [[0.0; 9]; 9],
            excess,
            told: Vec::new(),
        }
    }

    /// The readings from the moment `from` to `to` (s, by their own clock),
    /// after those of `so_far`; and how fast the phone turned at the end.
    pub fn over(
        so_far: Option<Self>,
        excess: Excess,
        (from, to): (f64, f64),
        mut rate: Vec3,
        readings: &Readings,
    ) -> (Self, Vec3) {
        let mut between = so_far.unwrap_or_else(|| Self::new(excess));
        let (gyro, felt) = (&readings.gyro, &readings.felt);
        let mut push = Vec3::zero();
        let mut at = from;
        while at < to - 1e-6 {
            let next = gyro.partition_point(|reading| reading.0 <= at + 1e-6);
            let until = gyro.get(next).map_or(to, |reading| reading.0.min(to));
            let until = until.min(at + LONGEST_STEP);
            let middle = 0.5 * (at + until);
            rate = reading_at(gyro, middle).0;
            let (felt_now, read) = reading_at(felt, middle);
            let read = read && felt_now.x.is_finite();
            if read {
                push = felt_now;
            }
            // Where the push changes quickly the readings tell it roughly.
            let jump = (reading_at(felt, until).0 - reading_at(felt, at).0).norm_squared();
            let loose = if read && jump.is_finite() {
                1.0 + jump
            } else {
                UNREAD
            };
            between.take(Told {
                seconds: until - at,
                rate,
                push,
                loose,
            });
            at = until;
        }
        between.firm = turned_over(&between.doubt);
        (between, rate)
    }

    /// The same readings summed anew, with other faults of the sensors.
    pub fn anew(&self, excess: Excess) -> Self {
        let mut between = Self::new(excess);
        for &told in &self.told {
            between.take(told);
        }
        between.firm = turned_over(&between.doubt);
        between
    }

    fn take(&mut self, told: Told) {
        self.told.push(told);
        let dt = told.seconds;
        let (rate, push) = (told.rate - self.excess.gyro, told.push - self.excess.felt);
        let turned = rotation_from_vector(&(rate * dt));
        let back = turned.transpose();
        // The push as the phone was held half-way.
        let pushed = self.turn * (rotation_from_vector(&(rate * (0.5 * dt))) * push);
        let leaning = self.turn * skew_matrix(&push);

        // How errors grow: a wrong turn puts the push into a wrong speed, and
        // a wrong speed into a wrong way.
        let mut grown = [[0.0; 9]; 9];
        for i in 0..3 {
            for j in 0..3 {
                grown[i][j] = back.data[i][j];
                grown[3 + i][j] = -leaning.data[i][j] * dt;
                grown[6 + i][j] = -0.5 * leaning.data[i][j] * dt * dt;
            }
            grown[3 + i][3 + i] = 1.0;
            grown[6 + i][6 + i] = 1.0;
            grown[6 + i][3 + i] = dt;
        }
        self.doubt = times_turned(&grown, &times_turned(&grown, &self.doubt));
        let of_turn = GYRO_SCATTER * GYRO_SCATTER * dt;
        let of_push = FELT_SCATTER * FELT_SCATTER * dt * told.loose;
        for i in 0..3 {
            let (speed, way) = (3 + i, 6 + i);
            self.doubt[i][i] += of_turn;
            self.doubt[speed][speed] += of_push;
            self.doubt[way][way] += 0.25 * of_push * dt * dt;
            self.doubt[speed][way] += 0.5 * of_push * dt;
            self.doubt[way][speed] += 0.5 * of_push * dt;
        }

        let half = -0.5 * dt * dt;
        let by_gyro = leaning * self.turn_by_gyro;
        self.way_by_felt = self.way_by_felt + self.speed_by_felt * dt + self.turn * half;
        self.way_by_gyro = self.way_by_gyro + self.speed_by_gyro * dt + by_gyro * half;
        self.speed_by_felt = self.speed_by_felt + self.turn * -dt;
        self.speed_by_gyro = self.speed_by_gyro + by_gyro * -dt;
        self.turn_by_gyro = back * self.turn_by_gyro + bend(&(rate * dt), -0.5, 1.0 / 6.0) * -dt;
        self.way = self.way + self.speed * dt + pushed * -half;
        self.speed = self.speed + pushed * dt;
        self.turn = self.turn * turned;
        self.seconds += dt;
    }

    /// The turn, speed and way with what the sensors are now taken to read
    /// too much.
    pub fn corrected(&self, excess: &Excess) -> (Mat3, Vec3, Vec3) {
        let gyro = excess.gyro - self.excess.gyro;
        let felt = excess.felt - self.excess.felt;
        (
            self.turn * rotation_from_vector(&(self.turn_by_gyro * gyro)),
            self.speed + self.speed_by_gyro * gyro + self.speed_by_felt * felt,
            self.way + self.way_by_gyro * gyro + self.way_by_felt * felt,
        )
    }

    /// Where the phone is at the end, by the sensors alone.
    pub fn from(&self, first: &Stand, excess: &Excess) -> Stand {
        let (turn, speed, way) = self.corrected(excess);
        let dt = self.seconds;
        Stand {
            turn: first.turn * turn,
            place: first.place + first.speed * dt + GRAVITY * (0.5 * dt * dt) + first.turn * way,
            speed: first.speed + GRAVITY * dt + first.turn * speed,
        }
    }

    /// Where it began, if it came to `last`.
    pub fn back_from(&self, last: &Stand) -> Stand {
        let dt = self.seconds;
        let turn = last.turn * self.turn.transpose();
        let speed = last.speed - GRAVITY * dt - turn * self.speed;
        let way = speed * dt + GRAVITY * (0.5 * dt * dt) + turn * self.way;
        Stand {
            turn,
            place: last.place - way,
            speed,
        }
    }
}

/// `1 + a [w]x + b [w]x²`: how a small turn on top of the turn `w` shows.
pub(super) fn bend(w: &Vec3, a: f64, b: f64) -> Mat3 {
    let across = skew_matrix(w);
    Mat3::identity() + across * a + across * across * b
}

/// The reading at the moment `t`, between those on either side; and whether
/// they are near enough to say.
pub(super) fn reading_at(list: &[(f64, Vec3)], t: f64) -> (Vec3, bool) {
    let next = list.partition_point(|reading| reading.0 <= t);
    if next == 0 {
        return (list[0].1, false);
    }
    let before = list[next - 1];
    let Some(after) = list.get(next) else {
        return (before.1, t - before.0 < STALE);
    };
    let gap = after.0 - before.0;
    let share = (t - before.0) / gap;
    let between = before.1 * (1.0 - share) + after.1 * share;
    (between, gap < WIDEST_GAP)
}

/// `(a b)'`, where `a` is mostly nothing. (Twice over, `a c a'`.)
#[inline(never)]
fn times_turned(a: &Nine, b: &Nine) -> Nine {
    let mut product = [[0.0; 9]; 9];
    for (i, row) in a.iter().enumerate() {
        for (k, &share) in row.iter().enumerate() {
            if share != 0.0 {
                for j in 0..9 {
                    product[j][i] += share * b[k][j];
                }
            }
        }
    }
    product
}

#[inline(never)]
fn turned_over(doubt: &Nine) -> Nine {
    let mut lower: Vec<f64> = doubt.iter().flatten().copied().collect();
    for i in 0..9 {
        lower[i * 9 + i] += [1e-9, 1e-9, 1e-10][i / 3];
    }
    let mut firm = [[0.0; 9]; 9];
    if cholesky(&mut lower, 9) {
        for (k, row) in firm.iter_mut().enumerate() {
            row[k] = 1.0;
            solve_with(&lower, 9, row);
        }
    }
    firm
}
