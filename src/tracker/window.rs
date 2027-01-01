//! The camera and the motion sensors solved together. The last moments of
//! the walk are kept: how the phone was held at each, where it was and how
//! fast it went, what is seen from there, and what the sensors said between
//! them. All of it is made to agree at every picture (`solve.rs`). What is
//! let go is not forgotten: it holds the rest where it was. The sensors know
//! which way is down and how long a metre is, so the solver's world is
//! upright and in metres from the beginning (`beginning.rs`).
//!
//! It knows nothing of the map: it is told which of the points are the map's
//! (`Seen::name`), so that one seen again is known again, and the tracker
//! asks it where the camera is (`tracker_6dof/together.rs`).
//!
//! The world has Y down, as pictures have. Slopes are places in the picture
//! as the lens sees them: how far across and down for one ahead.

mod beginning;
mod between;
mod solve;
mod steps;
#[cfg(test)]
mod tests;

use super::linalg::{Mat3, Vec3};
use crate::order;
use beginning::beginning;
use solve::Window;
pub use solve::LENS_HELD;

/// The window is so many times as far off about the lens as it says: over 130
/// starts of recorded walks through known lenses it was 2% off where it said
/// 1%.
const LENS_DOUBTS: f64 = 2.0;
/// However much was seen of the lens, it may be this far off when the solver
/// or a session begins (a share: it may be another camera of the phone, or the
/// same one looking at something near by).
pub const LENS_LEAST: f64 = 0.01;

/// How far a followed point scatters about where it is, as a slope: a pixel
/// of a picture 640 wide. (From one picture to the next it is a tenth of
/// that, but a point that is followed creeps.)
const PX: f64 = 1.0 / 457.0;
const GRAVITY: Vec3 = Vec3 {
    x: 0.0,
    y: 9.81,
    z: 0.0,
};

/// It begins on this much of the walk (s), and looks back at most so far.
const BEGIN_ON: f64 = 0.8;
const BEGIN_WITHIN: f64 = 2.0;
/// Where that fails, it tries again without the first of it (s).
const BEGIN_LATER: f64 = 0.2;
/// The share of the points that has to agree, and how many sightings have to
/// fit when all has been solved together.
const BEGIN_AGREE: f64 = 0.6;
const BEGIN_FITTING: usize = 40;
/// Nobody begins faster than this (m/s).
const BEGIN_FAST: f64 = 3.0;
/// The doubts at the beginning are taken so many times over, and are no less
/// than this (radians, m/s).
const BEGIN_DOUBT: f64 = 3.0;
const LEAST_LEAN: f64 = 0.03;
const LEAST_FAST: f64 = 0.3;
/// It has lost its way where it would go faster than this (m/s), or where
/// most sightings do not fit; for so many pictures running.
const TOO_FAST: f64 = 4.0;
const NOT_FITTING: usize = 12;
const LOST_FOR: u32 = 8;
/// Told that it began wrong, it begins again on the readings since so long
/// before (s).
const AGAIN_ON: f64 = 0.1;
/// Readings are kept this long (s). A hole in them longer than this:
/// nothing is known of how the phone went meanwhile. A pause of the pictures
/// alone is gone over by the readings, if it is no longer than this.
const KEPT: f64 = 8.0;
const HOLE: f64 = 0.1;
const PAUSE: f64 = 1.2;
/// Fewer readings than this are none.
const LEAST_READINGS: usize = 8;
/// The readings' clock found to be this much out (ms): all begins anew.
const CLOCK_MOVED: f64 = 15.0;
/// Its word on how long a metre is does not count sooner than this after it
/// has begun (s): it may have begun wrong, and find out as the phone moves
/// on. (At a made-up table it began a third too long, was sure of that to
/// one part in thirty, and put it right 1.7 seconds later.)
const SETTLES: f64 = 2.0;
/// The map's distances against the solver's: over so long (s), so many of
/// them, over so much of that; those the solver knows this well (a share),
/// at pictures where it knows its own size this well.
const RATIOS_OVER: f64 = 2.0;
const RATIOS: usize = 12;
const RATIOS_SPAN: f64 = 0.5;
const RATIO_KNOWN: f64 = 0.3;
const SIZE_KNOWN: f64 = 0.12;
/// The solver knows its own size this many times less well than its sums
/// say, which take every point to be a still one. It is asked every so many
/// pictures.
const SIZE_DOUBT: f64 = 2.1;
const SIZE_EVERY: u32 = 5;

/// A followed point in a picture: its track, its name in the map (0 for
/// none), and where it is.
#[derive(Clone, Copy)]
pub struct Seen {
    pub track: u32,
    pub name: u32,
    pub at: [f64; 2],
    /// It hardly stands out: its place is less exact than others'.
    pub faint: bool,
}

/// Where a track is among those of a picture (in the order of the tracks).
fn at_of(seen: &[Seen], track: u32) -> Option<usize> {
    seen.binary_search_by_key(&track, |seen| seen.track).ok()
}

struct Picture {
    at_s: f64,
    seen: Vec<Seen>,
}

/// How the phone was held, where it was and how fast it went.
#[derive(Clone, Copy)]
struct Stand {
    turn: Mat3,
    place: Vec3,
    speed: Vec3,
}

/// What the gyroscope and the accelerometer read too much.
#[derive(Clone, Copy)]
struct Excess {
    gyro: Vec3,
    felt: Vec3,
}

/// What the sensors read, in the camera's axes, by the pictures' clock (s).
#[derive(Default)]
struct Readings {
    gyro: Vec<(f64, Vec3)>,
    felt: Vec<(f64, Vec3)>,
}

impl Readings {
    fn any(&self) -> bool {
        !self.gyro.is_empty() && !self.felt.is_empty()
    }

    fn enough(&self) -> bool {
        self.gyro.len() >= LEAST_READINGS && self.felt.len() >= LEAST_READINGS
    }

    fn forget_before(&mut self, at_s: f64) {
        self.gyro.retain(|reading| reading.0 >= at_s);
        self.felt.retain(|reading| reading.0 >= at_s);
    }
}

/// How many metres a unit of the tracker's world is by one point: at which
/// picture, its logarithm, and how far off it may be, by itself and with all
/// the solver says.
struct Ratio {
    at_s: f64,
    log: f64,
    doubt: f64,
    size_doubt: f64,
}

pub struct Solver {
    window: Option<Window>,
    /// Until it has begun: the pictures so far.
    pictures: Vec<Picture>,
    readings: Readings,
    /// The last readings taken in (ms, by the sensors' own clocks), and how
    /// much later than theirs the pictures' clock is.
    pub gyro_to_ms: f64,
    pub felt_to_ms: f64,
    delay_ms: Option<f64>,
    /// What the gyroscope makes of that by now.
    delay_now_ms: f64,
    /// The picture before, and the one it began at (s).
    last_s: f64,
    begun_s: f64,
    /// Where it stood when it lost its way.
    stood: Option<Stand>,
    /// Where the camera was at the pictures it began with (s).
    first: Vec<(f64, Vec3)>,
    /// How slowly the camera's picture is read, and how many times as long as
    /// was told its lens is, as far as they are known.
    through: ([f64; 2], f64),
    /// What the lens was held to be as it began, and how far from that it may
    /// be, as a share of it: what was told, and what was seen of it before
    /// the solver last lost its way.
    lens_held: f64,
    lens_within: f64,
    /// The same as it was told at first.
    lens_told: (f64, f64),
    lost_for: u32,
    /// How the solver's axes lie in the tracker's; and the tracker's
    /// keyframe, in the solver's world.
    into: Mat3,
    keyframe: Option<Vec3>,
    ratios: Vec<Ratio>,
    size_doubt: f64,
    lens_doubt: f64,
    count: u32,
}

impl Solver {
    /// It takes the lens to be `lens` times as long as was told, or `within`
    /// a share of that longer or shorter.
    pub fn new(lens: f64, within: f64) -> Self {
        Self {
            window: None,
            pictures: Vec::new(),
            readings: Readings::default(),
            gyro_to_ms: f64::NEG_INFINITY,
            felt_to_ms: f64::NEG_INFINITY,
            delay_ms: None,
            delay_now_ms: 0.0,
            last_s: 0.0,
            begun_s: 0.0,
            stood: None,
            first: Vec::new(),
            through: ([0.0; 2], lens),
            lens_held: lens,
            lens_within: within,
            lens_told: (lens, within),
            lost_for: 0,
            into: Mat3::identity(),
            keyframe: None,
            ratios: Vec::new(),
            size_doubt: f64::INFINITY,
            lens_doubt: f64::INFINITY,
            count: 0,
        }
    }

    /// The readings that came since (ms, by their own clocks), in the
    /// camera's axes; the pictures' clock is `delay_ms` later. (`leads`: the
    /// camera stands where the solver has it.)
    pub fn told(&mut self, delay_ms: f64, gyro: &[(f64, Vec3)], felt: &[(f64, Vec3)], leads: bool) {
        let known = *self.delay_ms.get_or_insert(delay_ms);
        self.delay_now_ms = delay_ms;
        // (It finds for itself how far the clocks are apart, and knew it each
        // time that it began anew here while it led: in 9 of 50 walks. The way
        // of the two to six seconds until it led again was gone, 4 m once.
        // Before it leads it does better to begin anew: what it made of its
        // first moments by a wrong clock stays with it. And what it finds in a
        // quick turn may be out by as much, for a moment.)
        let found = self.window.as_ref().filter(|_| leads);
        let found = known - found.map_or(0.0, Window::clocks_apart);
        let moved = |from: f64| (delay_ms - from).abs() >= CLOCK_MOVED;
        if moved(known) && moved(found) {
            *self = self.anew();
            return;
        }
        let ours = |told: &(f64, Vec3)| ((told.0 + known) / 1000.0, told.1);
        self.readings.gyro.extend(gyro.iter().map(ours));
        self.readings.felt.extend(felt.iter().map(ours));
        self.gyro_to_ms = gyro.last().map_or(self.gyro_to_ms, |last| last.0);
        self.felt_to_ms = felt.last().map_or(self.felt_to_ms, |last| last.0);
    }

    /// A picture taken at `at_ms`, with the points followed into it.
    pub fn frame(&mut self, at_ms: f64, mut seen: Vec<Seen>) {
        let at_s = at_ms / 1000.0;
        if !self.readings.enough() || at_s < self.readings.gyro[0].0 + 0.02 {
            return;
        }
        let gyro = &self.readings.gyro;
        let hole = gyro.windows(2).rposition(|two| two[1].0 - two[0].0 > HOLE);
        // (An iPhone once handed over no reading for 1.8 s while its pictures
        // went on. Taken to go on as the last one said, it flew off
        // by a metre.)
        let ran_out = at_s - gyro[gyro.len() - 1].0 > HOLE;
        let paused = self.window.is_some() && at_s - self.last_s > PAUSE;
        if ran_out || hole.is_some() || paused {
            let from = match hole {
                _ if ran_out => f64::INFINITY,
                Some(before) => gyro[before + 1].0,
                None => f64::NEG_INFINITY,
            };
            self.begin_anew(at_s, from);
            return;
        }
        self.last_s = at_s;
        order::sort_by(&mut seen, |seen| f64::from(seen.track));

        let was = self.window.is_some();
        if let Some(window) = &mut self.window {
            window.frame(at_s, &self.readings, &seen, true);
            let (_, stand) = window.now();
            let astray = window.wrong >= NOT_FITTING && window.wrong * 2 > window.fitting
                || stand.speed.norm() > TOO_FAST;
            self.lost_for = if astray { self.lost_for + 1 } else { 0 };
            if self.lost_for > LOST_FOR {
                self.lost_for = 0;
                self.stood = Some(stand);
                self.window = None;
                self.pictures.push(Picture { at_s, seen });
            }
        } else {
            self.pictures.push(Picture { at_s, seen });
            self.pictures
                .retain(|picture| at_s - picture.at_s <= BEGIN_WITHIN);
            let from = self.pictures[0].at_s;
            if at_s - from >= BEGIN_ON {
                if let Some((window, first)) = self.begun() {
                    (self.window, self.first) = (Some(window), first);
                    self.begun_s = at_s;
                    self.pictures.clear();
                } else {
                    self.pictures
                        .retain(|picture| picture.at_s > from + BEGIN_LATER);
                }
            }
        }
        self.readings.forget_before(at_s - KEPT);

        let Some(window) = &self.window else {
            self.forget_the_tracker();
            return;
        };
        self.count += 1;
        if !was || self.count.is_multiple_of(SIZE_EVERY) {
            let (size, lens) = window.doubts();
            (self.size_doubt, self.lens_doubt) = (SIZE_DOUBT * size, lens);
            self.through = window.seen_through();
        }
        self.ratios.retain(|ratio| at_s - ratio.at_s < RATIOS_OVER);
    }

    fn forget_the_tracker(&mut self) {
        self.keyframe = None;
        self.ratios.clear();
        self.size_doubt = f64::INFINITY;
    }

    /// Nothing is known any more but the readings since `from_s`.
    fn begin_anew(&mut self, at_s: f64, from_s: f64) {
        let mut readings = std::mem::take(&mut self.readings);
        readings.forget_before(from_s);
        // What was seen of the lens goes on counting, for as much as it was
        // worth. (Held to what was told each time, it was not found where the
        // readings had holes; held to what was last made of it, and by no
        // more, it could go further from what was told at each beginning.)
        let (lens, doubt) = self.lens();
        *self = Self {
            readings,
            gyro_to_ms: self.gyro_to_ms,
            felt_to_ms: self.felt_to_ms,
            delay_ms: self.delay_ms,
            delay_now_ms: self.delay_now_ms,
            through: (self.through.0, lens),
            last_s: at_s,
            lens_told: self.lens_told,
            ..Self::new(lens, doubt.max(self.lens_within.min(LENS_LEAST)))
        };
    }

    /// A window over the pictures so far, if a beginning is found that holds
    /// good when all is solved together.
    fn begun(&self) -> Option<(Window, Vec<(f64, Vec3)>)> {
        let begun = beginning(&self.pictures, &self.readings, self.through.1)?;
        if begun.agree < BEGIN_AGREE || begun.speed.norm() > BEGIN_FAST {
            return None;
        }
        let mut window = Window::new(
            self.pictures[0].at_s,
            begun.turn,
            begun.speed,
            (BEGIN_DOUBT * begun.lean_doubt).max(LEAST_LEAN),
            (BEGIN_DOUBT * begun.speed_doubt).max(LEAST_FAST),
            self.lens_within,
        );
        if let Some(stood) = &self.stood {
            window.stand_as(stood);
        }
        window.sees_through(self.through, self.lens_held);
        let last = self.pictures.len() - 1;
        let mut first: Vec<(f64, Vec3)> = Vec::new();
        for (k, picture) in self.pictures.iter().enumerate() {
            let solve = k == last || k % 6 == 5;
            window.frame(picture.at_s, &self.readings, &picture.seen, solve);
            first.push((picture.at_s, window.camera()));
        }
        let holds = window.wrong * 3 < window.fitting
            && window.fitting >= BEGIN_FITTING
            && window.now().1.speed.norm() < BEGIN_FAST;
        holds.then_some((window, first))
    }

    /// Where the camera was at `at_ms`, counted back by the sensors alone from
    /// where it is, if the readings reach so far back, and it comes out no
    /// faster there than a hand moves. (Just begun it may have the gyroscope
    /// far wrong: a phone moved about in a hand came out 180 m away five
    /// seconds before.)
    pub fn counted_back(&self, at_ms: f64) -> Option<Vec3> {
        let window = self.window.as_ref()?;
        let (place, speed) = window.camera_before(at_ms / 1000.0, &self.readings)?;
        (speed < BEGIN_FAST).then_some(place)
    }

    /// Where the camera was at one of the pictures it began with, taken at
    /// `at_ms`.
    pub fn began_at(&self, at_ms: f64) -> Option<Vec3> {
        let first = self.first.iter().find(|first| first.0 == at_ms / 1000.0)?;
        Some(first.1)
    }

    /// Whether it follows the phone at the moment.
    pub fn runs(&self) -> bool {
        self.window.is_some()
    }

    /// How the camera is held and where it is, in the solver's own world.
    pub fn pose(&self) -> Option<(Mat3, Vec3)> {
        let window = self.window.as_ref()?;
        Some((window.now().1.turn, window.camera()))
    }

    /// Whether it has run for long enough to be asked how long a metre is.
    pub fn settled(&self) -> bool {
        self.runs() && self.last_s - self.begun_s >= SETTLES
    }

    /// Whether its next world, should it begin anew, is the one it has: it
    /// has lost its way, but not the count of time.
    pub fn goes_on(&self) -> bool {
        self.stood.is_some()
    }

    /// How odd a phone it takes this one to be (`Window::oddness`).
    pub fn oddness(&self) -> f64 {
        let first = self.delay_ms.unwrap_or(self.delay_now_ms);
        let apart = (first - self.delay_now_ms) / 1000.0;
        let window = self.window.as_ref();
        window.map_or(0.0, |window| window.oddness(apart))
    }

    /// How fast the phone goes by its reckoning (m/s).
    pub fn speed(&self) -> f64 {
        let now = self.window.as_ref().map(Window::now);
        now.map_or(0.0, |(_, stand)| stand.speed.norm())
    }

    /// One that knows nothing but what was told and seen of the lens.
    pub fn anew(&self) -> Self {
        let (lens, within) = self.lens();
        Self {
            lens_told: self.lens_told,
            ..Self::new(lens, within)
        }
    }

    /// It began wrong: again from here on, from where it stands.
    pub fn begin_again(&mut self) {
        let stood = self.window.as_ref().map(|window| window.now().1);
        self.begin_anew(self.last_s, self.last_s - AGAIN_ON);
        self.stood = stood;
    }

    /// What it has made of the lens goes with the beginning it came from.
    pub fn forget_the_lens(&mut self) {
        let lens = self.lens_told;
        self.through.1 = lens.0;
        (self.lens_held, self.lens_within) = lens;
    }

    /// What share of its own lengths may be wrong.
    pub fn size_doubt(&self) -> f64 {
        self.size_doubt
    }

    /// How many times as long as was told the lens is, and what share of that
    /// may be wrong: by what was told and by what was seen since, which counts
    /// for less than the window takes it to (`LENS_DOUBTS`).
    pub fn lens(&self) -> (f64, f64) {
        let told = self.lens_within.powi(-2);
        let seen = self.lens_doubt.powi(-2) - told;
        if seen <= 0.0 {
            return (self.lens_held, self.lens_within);
        }
        let less = LENS_DOUBTS.powi(-2);
        let all = told + seen * less;
        let out = (self.through.1 - self.lens_held) * (told + seen) * less / all;
        (self.lens_held + out, all.powf(-0.5))
    }

    /// The lens is so many times as long as was told, and no other from now
    /// on: the tracker keeps to it.
    pub fn hold_the_lens(&mut self, lens: f64) {
        self.through.1 = lens;
        self.lens_held = lens;
        self.lens_within = LENS_HELD;
        if let Some(window) = &mut self.window {
            window.hold_the_lens(lens);
        }
    }

    /// How the tracker has the camera held at this picture (none where that
    /// is not to be relied on), and whether it is a keyframe.
    pub fn tracker_has(&mut self, held: Option<&Mat3>, keyframe: bool) {
        let Some(window) = &self.window else { return };
        if let Some(held) = held {
            self.into = *held * window.now().1.turn.transpose();
        }
        if keyframe {
            self.keyframe = Some(window.camera());
        }
    }

    /// How far the phone came since the tracker's keyframe by the moment
    /// `at_ms`: in metres, along the tracker's axes.
    pub fn way(&self, at_ms: f64) -> Option<Vec3> {
        let window = self.window.as_ref()?;
        let camera = window.camera_by(at_ms / 1000.0, &self.readings);
        Some(self.into * (camera - self.keyframe?))
    }

    /// The points held against the tracker's map, which says how far each is
    /// from the camera, in its units.
    pub fn compare(&mut self, far: impl Fn(u32) -> Option<f64>) {
        let Some(window) = &self.window else { return };
        if self.size_doubt >= SIZE_KNOWN {
            return;
        }
        for (name, metres, doubt) in window.placed() {
            let Some(units) = far(name).filter(|units| *units > 1e-6) else {
                continue;
            };
            if doubt < RATIO_KNOWN {
                self.ratios.push(Ratio {
                    at_s: self.last_s,
                    log: (metres / units).ln(),
                    doubt,
                    size_doubt: self.size_doubt,
                });
            }
        }
    }

    /// The tracker's units are `factor` times as many now.
    pub fn rescaled(&mut self, factor: f64) {
        for ratio in &mut self.ratios {
            ratio.log -= factor.ln();
        }
    }

    pub fn forget_ratios(&mut self) {
        self.ratios.clear();
    }

    /// How many metres a unit of the tracker's is, and what share of that
    /// may be wrong; none where too little is known of it.
    pub fn unit(&self) -> Option<(f64, f64)> {
        let first = self.ratios.first()?;
        if self.last_s - self.begun_s < SETTLES
            || self.ratios.len() < RATIOS
            || self.last_s - first.at_s < RATIOS_SPAN
        {
            return None;
        }
        // The middle one by weight, and how far the others scatter.
        let mut told: Vec<(f64, f64)> = self
            .ratios
            .iter()
            .map(|r| {
                (
                    r.log,
                    1.0 / (r.doubt.powi(2) + r.size_doubt.powi(2) + 0.0025),
                )
            })
            .collect();
        order::sort_by(&mut told, |told| told.0);
        let all: f64 = told.iter().map(|told| told.1).sum();
        let mut so_far = 0.0;
        let middle = told.iter().find(|told| {
            so_far += told.1;
            so_far >= 0.5 * all
        })?;
        let mut off: Vec<f64> = told.iter().map(|told| (told.0 - middle.0).abs()).collect();
        let spread = 1.5 * order::middle_of(&mut off)?;
        let scatter = 2.0 * spread / (told.len() as f64).sqrt();
        let own = self
            .ratios
            .iter()
            .map(|ratio| ratio.size_doubt)
            .sum::<f64>()
            / told.len() as f64;
        Some((middle.0.exp(), scatter.hypot(own)))
    }
}

/// The sum of the products, as far as the shorter goes. (Four sums side by
/// side: a processor adds several at once, but not into one sum.)
#[inline(never)]
fn dot(a: &[f64], b: &[f64]) -> f64 {
    let both = a.len().min(b.len());
    let ((a, last_a), (b, last_b)) = (a[..both].as_chunks::<4>(), b[..both].as_chunks::<4>());
    let rest: f64 = last_a.iter().zip(last_b).map(|(a, b)| a * b).sum();
    let mut sums = [0.0; 4];
    for (a, b) in a.iter().zip(b) {
        for k in 0..4 {
            sums[k] += a[k] * b[k];
        }
    }
    (sums[0] + sums[1]) + (sums[2] + sums[3]) + rest
}

/// `more`, `times` over, on top of `row`, as far as the shorter goes.
#[inline]
fn add(row: &mut [f64], more: &[f64], times: f64) {
    for (value, more) in row.iter_mut().zip(more) {
        *value += times * more;
    }
}

/// The lower triangle of a symmetric matrix of `n` rows taken apart in place
/// (Cholesky); false where it is not one that can be.
#[inline(never)]
fn cholesky(matrix: &mut [f64], n: usize) -> bool {
    for row in 0..n {
        let (above, below) = matrix.split_at_mut(row * n);
        let this = &mut below[..=row];
        for (col, other) in above.chunks_exact(n).enumerate() {
            this[col] = (this[col] - dot(&this[..col], &other[..col])) / other[col];
        }
        let left = this[row] - dot(&this[..row], &this[..row]);
        if left <= 0.0 || !left.is_finite() {
            return false;
        }
        this[row] = left.sqrt();
    }
    true
}

/// Solve with a matrix so taken apart, in place.
#[inline(never)]
fn solve_with(lower: &[f64], n: usize, values: &mut [f64]) {
    for (row, held) in lower.chunks_exact(n).enumerate() {
        values[row] = (values[row] - dot(&held[..row], &values[..row])) / held[row];
    }
    for (row, held) in lower.chunks_exact(n).enumerate().rev() {
        values[row] /= held[row];
        let value = values[row];
        add(&mut values[..row], &held[..row], -value);
    }
}
