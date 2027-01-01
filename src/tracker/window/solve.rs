//! The places kept, the points seen from them and what the sensors read too
//! much, solved together until the picture and the sensors agree: by Gauss
//! and Newton, the points eliminated, what lies furthest out counted least.
//! A place let go leaves behind what it said of all the others.

use super::between::{bend, Between};
use super::steps::not_of_a_still_thing;
use super::{add, cholesky, dot, solve_with, Excess, Readings, Seen, Stand, GRAVITY, PX};
use crate::order;
use crate::tracker::essential_pure::{rotation_from_vector, skew_matrix};
use crate::tracker::gyro::rotation_vector;
use crate::tracker::linalg::{Mat3, Vec3};

/// This many places are kept.
const PLACES: usize = 12;
/// A place is kept once the picture has moved on by so much since the one
/// before it (as a slope), or this much time has passed (s); until then the
/// newest gives way to the next.
const APART: f64 = 0.03;
const LONGEST: f64 = 0.4;
/// Rounds of the solve at each picture, and tries within one.
const ROUNDS: usize = 4;
const TRIES: usize = 3;
/// A point seen once is about this far away (one over metres), or anywhere.
const ANYWHERE: f64 = 0.7;
const ANYWHERE_DOUBT: f64 = 30.0;
/// And between these.
const FARTHEST: f64 = 0.003;
const NEAREST: f64 = 20.0;
/// The number of no place.
const NOWHERE: u32 = 0;
/// What is seen counts by halves this many times its scatter off (squared).
const OUTLYING: f64 = 4.0;
/// A sighting this many times its scatter off is a wrong one, and a point
/// with mostly wrong ones for so many pictures is let go.
const WRONG: f64 = 3.0;
const WRONG_FOR: u32 = 3;
/// A point placed before and seen again, by another track, is held to where
/// it was: not sooner than this after it was placed (s), nor more often, nor
/// further from there than this (a slope); as well as it was known then, give
/// or take so many pixels and so large a share of how far it was.
const SEEN_AGAIN_AFTER: f64 = 1.0;
const SEEN_AGAIN_EVERY: f64 = 2.0;
const SEEN_AGAIN_WITHIN: f64 = 0.05;
const SEEN_AGAIN_PX: f64 = 4.0;

/// How much what is seen of a faint point counts against what is seen of one
/// that stands out: its place is less exact. (How far off a sighting may be
/// before it is taken for wrong is the same for both. Let be three times
/// further off, faint points that had slipped were believed, and in one room
/// the camera went a fifth further astray in its worse seconds.)
const FAINT_COUNTS: f64 = 1.0 / 9.0;
const SEEN_AGAIN_DEPTH: f64 = 0.2;
/// So many of the points placed before are remembered.
const MOST_KNOWN: usize = 3000;
/// How fast what the sensors read too much may change (per root second).
const GYRO_WANDERS: f64 = 2e-4;
const FELT_WANDERS: f64 = 3e-3;
/// At the beginning: how much they may read too much, where the camera may
/// sit beside the accelerometer (m, in the camera's axes), and how far the
/// two clocks may still be apart (s).
const GYRO_EXCESS: f64 = 0.01;
const FELT_EXCESS: f64 = 0.1;
const BESIDE: [f64; 3] = [0.05, 0.08, 0.02];
const CLOCKS_APART: f64 = 0.003;
/// How long a picture may take to be read (s for each unit of slope; a
/// picture is some 1.4 of them along its longer side). A phone's shutter
/// goes over it line by line: a corridor read in 25 ms so, walked with the
/// nod of every step, came out up to a twentieth short, and half as evenly.
/// An iPhone was found to read its upright picture sideways, in 7 ms.
const READ_WITHIN: f64 = 0.008;
/// What is made out of the lens is held less firmly with time, by this share
/// of how far it may be from what was told, in a second. (Held for good, what
/// the first unsure moments said of it stood: up to a twentieth off after
/// 20 s of a walk, where it now is a sixtieth.)
const LENS_LOOSENS: f64 = 0.02;
/// A lens that is held may be this share longer or shorter.
pub const LENS_HELD: f64 = 1e-5;

/// The numbers told of each place: turn, way, speed.
const EACH: usize = 9;
/// And of all together: where the camera sits (3), the clocks' delay (1), how
/// slowly the picture is read across and down (2), how long the lens is (1),
/// what the gyroscope (3) and the accelerometer (3) read too much. The points
/// are told by the first seven.
const ALL: usize = 13;
/// Of those, the last that may be another by and by: the lens and the
/// sensors' excess.
const WANDER: usize = 7;
const OF_SIGHTS: usize = 7;

/// What holds for all places.
#[derive(Clone, Copy)]
struct Shared {
    /// The camera beside the accelerometer (m, in the camera's axes).
    beside: Vec3,
    /// The sensors' clock is this much later than thought (s).
    delay: f64,
    /// The picture is read line by line: so much later than its middle for
    /// each unit of slope to the right, and down (s).
    read: [f64; 2],
    /// The lens is this many times as long as was told.
    lens: f64,
    excess: Excess,
}

struct Place {
    id: u32,
    at_s: f64,
    stand: Stand,
    /// The delay when its readings were summed; how fast the phone turned
    /// then, in its own axes, and went when the solve began.
    delay: f64,
    rate: Vec3,
    speed: Vec3,
    /// How the sensors have it come from the place before.
    from: Option<Between>,
}

/// A followed point: seen first from `centre`, held as `turn`, at the slopes
/// `across` and `down`, one over `near` away. (Told so, a point far away is
/// no harder to solve for than one close by.)
struct Point {
    track: u32,
    name: u32,
    centre: Vec3,
    turn: Mat3,
    across: f64,
    down: f64,
    near: f64,
    /// From which places, and where in the picture.
    seen: Vec<(u32, [f64; 2])>,
    /// Where it was before, if it is one placed before; how firmly it is
    /// held there; and since when.
    before: Option<(Vec3, Mat3)>,
    held_since: f64,
    wrong_for: u32,
    /// Its first sighting is from the place that is being let go.
    goes: bool,
    /// How much what is seen of it counts (1; less for a faint one).
    counts: f64,
}

impl Point {
    fn place(&self) -> Vec3 {
        let sight = Vec3::new(self.across, self.down, 1.0);
        self.centre + self.turn * (sight * (1.0 / self.near))
    }

    /// How its place changes with `across`, `down` and `near`.
    fn place_changes(&self) -> Mat3 {
        let far = 1.0 / self.near;
        let sight = Vec3::new(self.across, self.down, 1.0);
        self.turn
            * Mat3::from_columns(
                Vec3::new(far, 0.0, 0.0),
                Vec3::new(0.0, far, 0.0),
                sight * (-far * far),
            )
    }
}

/// A point of the map placed before: where, how firmly, seen from where at
/// the last, by which track, and when.
struct Known {
    name: u32,
    place: Vec3,
    firm: Mat3,
    from: Vec3,
    track: u32,
    at_s: f64,
}

/// What the places let go said of those kept, and of what holds for all: how
/// firmly, which way it pulls, and where all were when it was reckoned.
struct Memory {
    firm: Vec<f64>,
    pull: Vec<f64>,
    stands: Vec<Stand>,
    shared: Shared,
}

/// The sums of one round: how firmly everything holds together (the lower
/// half), and which way it pulls.
struct Sums {
    n: usize,
    firm: Vec<f64>,
    pull: Vec<f64>,
}

impl Sums {
    fn new(n: usize) -> Self {
        Self {
            n,
            firm: vec![0.0; n * n],
            pull: vec![0.0; n],
        }
    }

    /// The first `count` numbers of a row, from a column on.
    fn row(&mut self, row: usize, from: usize, count: usize) -> &mut [f64] {
        let start = row * self.n + from;
        &mut self.firm[start..start + count]
    }
}

/// A point as it stood in a round: with this it is told where it goes once
/// the places have moved.
struct Eliminated {
    which: usize,
    inverse: Mat3,
    pull: Vec3,
    by_place: Vec<(usize, [[f64; 6]; 3])>,
    by_all: [[f64; OF_SIGHTS]; 3],
}

pub(super) struct Window {
    places: Vec<Place>,
    points: Vec<Point>,
    shared: Shared,
    memory: Memory,
    known: Vec<Known>,
    /// The points of the picture before, and how the phone was held at it.
    before: Vec<Seen>,
    held: Mat3,
    next: u32,
    /// Sightings that fit in the last solve, and those that do not.
    pub fitting: usize,
    pub wrong: usize,
    /// How far the lens may be from what was told, as a share of it.
    lens_within: f64,
}

impl Window {
    /// How odd a phone it takes this one to be: how far the numbers it shares
    /// are from what they may be at the beginning, each against how far off
    /// it may be (the sum of their squares). The clocks are known to be
    /// `apart` (s) by now.
    pub fn oddness(&self, apart: f64) -> f64 {
        let shared = &self.shared;
        let beside = shared.beside.to_array().into_iter().zip(BESIDE);
        let felt = shared
            .excess
            .felt
            .to_array()
            .map(|felt| (felt, FELT_EXCESS));
        let read = shared.read.map(|read| (read, READ_WITHIN));
        let each = beside.chain(felt).chain(read);
        each.chain([(shared.delay - apart, CLOCKS_APART)])
            .map(|(is, within)| (is / within).powi(2))
            .sum()
    }

    /// By how much less than was told the pictures come later than the
    /// readings (ms).
    pub fn clocks_apart(&self) -> f64 {
        1000.0 * self.shared.delay
    }

    /// Begun at the moment `at_s`, held as `turn` (which may lean `lean`
    /// radians) and going at `speed` (give or take `doubt` m/s).
    pub fn new(
        at_s: f64,
        turn: Mat3,
        speed: Vec3,
        lean: f64,
        doubt: f64,
        lens_within: f64,
    ) -> Self {
        let shared = Shared {
            beside: Vec3::zero(),
            delay: 0.0,
            read: [0.0; 2],
            lens: 1.0,
            excess: Excess {
                gyro: Vec3::zero(),
                felt: Vec3::zero(),
            },
        };
        let stand = Stand {
            turn,
            place: Vec3::zero(),
            speed,
        };
        // Where it is and which way it looks is as it is said to be; how it
        // leans is as far as may be.
        let n = EACH + ALL;
        let mut firm = vec![0.0; n * n];
        let up = turn.transpose() * Vec3::new(0.0, 1.0, 0.0);
        let upright = Mat3::outer(&up, &up);
        let leaning =
            Mat3::identity() * (1.0 / (lean * lean)) + upright * (1e8 - 1.0 / (lean * lean));
        let mut hold = |k: usize, within: f64| firm[k * n + k] = 1.0 / (within * within);
        for k in 0..3 {
            hold(3 + k, 1e-4);
            hold(6 + k, doubt);
            hold(EACH + k, BESIDE[k]);
            hold(EACH + OF_SIGHTS + k, GYRO_EXCESS);
            hold(EACH + OF_SIGHTS + 3 + k, FELT_EXCESS);
        }
        hold(EACH + 3, CLOCKS_APART);
        hold(EACH + 4, READ_WITHIN);
        hold(EACH + 5, READ_WITHIN);
        hold(EACH + 6, lens_within);
        for row in 0..3 {
            firm[row * n..row * n + 3].copy_from_slice(&leaning.data[row]);
        }
        Self {
            places: vec![Place {
                id: 1,
                at_s,
                stand,
                delay: 0.0,
                rate: Vec3::zero(),
                speed,
                from: None,
            }],
            points: Vec::new(),
            shared,
            memory: Memory {
                firm,
                pull: vec![0.0; n],
                stands: vec![stand],
                shared,
            },
            known: Vec::new(),
            before: Vec::new(),
            held: turn,
            next: 2,
            fitting: 0,
            wrong: 0,
            lens_within,
        }
    }

    /// Begun anew: it stands where it stood, and looks the way it looked.
    pub fn stand_as(&mut self, was: &Stand) {
        let heading = |turn: &Mat3| {
            // Along the line of sight, or, looking down, along the picture.
            let along = |k: usize| (turn.data[0][k], turn.data[2][k]);
            let (x, z) = along(2);
            let (x, z) = if x.hypot(z) > 0.3 { (x, z) } else { along(1) };
            x.atan2(z)
        };
        let first = &mut self.places[0];
        let about = heading(&was.turn) - heading(&first.stand.turn);
        let turn = rotation_from_vector(&Vec3::new(0.0, about, 0.0));
        first.stand = Stand {
            turn: turn * first.stand.turn,
            place: was.place,
            speed: turn * first.stand.speed,
        };
        first.speed = first.stand.speed;
        self.held = first.stand.turn;
        self.memory.stands = vec![first.stand];
    }

    /// How slowly the picture is read, and how many times as long as was told
    /// the lens is; and that they are much as they were found before, the
    /// lens held to what it was held to then.
    pub fn seen_through(&self) -> ([f64; 2], f64) {
        (self.shared.read, self.shared.lens)
    }

    /// The lens is so many times as long as was told, and no other from now on.
    pub fn hold_the_lens(&mut self, lens: f64) {
        self.lens_within = LENS_HELD;
        let firmly = 1.0 / (LENS_HELD * LENS_HELD);
        let memory = &mut self.memory;
        let at = EACH * memory.stands.len() + OF_SIGHTS - 1;
        memory.firm[at * memory.pull.len() + at] += firmly;
        memory.pull[at] += firmly * (lens - memory.shared.lens);
    }

    pub fn sees_through(&mut self, (read, lens): ([f64; 2], f64), held: f64) {
        (self.shared.read, self.shared.lens) = (read, lens);
        let memory = &mut self.memory;
        memory.shared = self.shared;
        let at = EACH * memory.stands.len() + OF_SIGHTS - 1;
        memory.pull[at] = memory.firm[at * memory.pull.len() + at] * (held - lens);
    }

    fn newest(&self) -> &Place {
        &self.places[self.places.len() - 1]
    }

    /// When and how the phone stood at the last picture (metres; Y down).
    pub fn now(&self) -> (f64, Stand) {
        (self.newest().at_s, self.newest().stand)
    }

    /// The camera at a place.
    fn camera_at(&self, stand: &Stand) -> Vec3 {
        stand.place + stand.turn * self.shared.beside
    }

    /// The camera at the last picture.
    pub fn camera(&self) -> Vec3 {
        self.camera_at(&self.newest().stand)
    }

    /// The camera at a later moment, carried there by the sensors alone.
    pub fn camera_by(&self, at_s: f64, readings: &Readings) -> Vec3 {
        let last = self.newest();
        if at_s <= last.at_s + 1e-6 || !readings.any() {
            return self.camera();
        }
        let (between, _) = self.way_to(last, at_s, None, readings);
        self.camera_at(&between.from(&last.stand, &self.shared.excess))
    }

    /// The camera at an earlier moment, counted back from the last picture by
    /// the sensors alone, and how fast it went (m/s).
    pub fn camera_before(&self, at_s: f64, readings: &Readings) -> Option<(Vec3, f64)> {
        let last = self.newest();
        let span = (at_s + self.shared.delay, last.at_s + last.delay);
        let since = readings.gyro.first()?.0.max(readings.felt.first()?.0);
        if span.0 < since || span.0 >= span.1 {
            return None;
        }
        let excess = self.shared.excess;
        let (way, _) = Between::over(None, excess, span, Vec3::zero(), readings);
        let then = way.back_from(&last.stand);
        Some((self.camera_at(&then), then.speed.norm()))
    }

    /// The points in the last picture that are the map's: each one's name
    /// there, how far it is from the camera, and what share of that may be
    /// wrong.
    pub fn placed(&self) -> Vec<(u32, f64, f64)> {
        let camera = self.camera();
        let newest = self.newest().id;
        let mut out = Vec::new();
        for point in &self.points {
            let in_view = point
                .seen
                .last()
                .is_some_and(|sighting| sighting.0 == newest);
            if point.name == 0 || point.seen.len() < 3 || !in_view {
                continue;
            }
            let place = point.place();
            let far = (place - camera).norm();
            let sight = (place - camera).normalize();
            let mut told = 0.0;
            for (id, _) in &point.seen {
                let Some(which) = self.which(*id) else {
                    continue;
                };
                let from = place - self.places[which].stand.place;
                let away = from.norm();
                let across = sight.cross(&from).norm() / away;
                told += (across / (PX * away)).powi(2);
            }
            let doubt = 1.0 / (told.sqrt() * far);
            if doubt < 0.5 {
                out.push((point.name, far, doubt));
            }
        }
        out
    }

    /// How the sensors carry the phone from a place to a later moment.
    fn way_to(
        &self,
        from: &Place,
        at_s: f64,
        so_far: Option<Between>,
        readings: &Readings,
    ) -> (Between, Vec3) {
        let begin = from.at_s + from.delay;
        let end = (at_s + self.shared.delay).max(begin + 1e-4);
        Between::over(
            so_far,
            self.shared.excess,
            (begin, end),
            from.rate,
            readings,
        )
    }

    /// Whether hardly anything has changed between the last two places.
    fn newest_may_go(&self) -> bool {
        let count = self.places.len();
        if count < 2 {
            return false;
        }
        let (before, last) = (&self.places[count - 2], &self.places[count - 1]);
        if last.at_s - before.at_s >= LONGEST {
            return false;
        }
        let from = |point: &Point, place: &Place| {
            let sighting = point.seen.iter().rev().find(|s| s.0 == place.id)?;
            Some(sighting.1)
        };
        let mut moved: Vec<f64> = self
            .points
            .iter()
            .filter_map(|point| {
                let (a, b) = (from(point, before)?, from(point, last)?);
                Some((a[0] - b[0]).hypot(a[1] - b[1]))
            })
            .collect();
        moved.len() >= 8 && order::middle_of(&mut moved).is_some_and(|typical| typical < APART)
    }

    /// A picture: the phone carried on by the sensors, told what is seen
    /// (`seen` in the order of the tracks), and solved with the places kept.
    pub fn frame(&mut self, at_s: f64, readings: &Readings, seen: &[Seen], solve: bool) {
        if at_s > self.newest().at_s + 1e-6 {
            let slide = self.newest_may_go();
            let so_far = if slide {
                let last = self.places.len() - 1;
                self.places[last].from.take()
            } else {
                None
            };
            let (between, rate) = self.way_to(self.newest(), at_s, so_far, readings);
            if slide {
                let gone = self.newest().id;
                self.places.pop();
                for point in &mut self.points {
                    point.seen.retain(|sighting| sighting.0 != gone);
                }
            }
            let stand = between.from(&self.newest().stand, &self.shared.excess);
            self.places.push(Place {
                id: self.next,
                at_s,
                stand,
                delay: self.shared.delay,
                rate,
                speed: stand.speed,
                from: Some(between),
            });
            self.next += 1;
        }

        let here = self.newest();
        let turn = self.held.transpose() * here.stand.turn;
        let wrong = not_of_a_still_thing(&self.before, seen, turn, here.rate.norm());
        for (seen, wrong) in seen.iter().zip(wrong) {
            self.see(seen, wrong);
        }
        self.before = seen.to_vec();
        if solve {
            self.solve();
        }
        self.held = self.newest().stand.turn;
        while self.places.len() > PLACES {
            self.let_go();
        }
        self.points.retain(|point| !point.seen.is_empty());
    }

    /// A point seen in the newest picture; `wrong` where it is no longer the
    /// one that was followed.
    fn see(&mut self, seen: &Seen, wrong: bool) {
        let here = self.newest();
        let (id, at_s, turn) = (here.id, here.at_s, here.stand.turn);
        let (centre, lens) = (self.camera(), self.shared.lens);
        let found = self
            .points
            .binary_search_by_key(&seen.track, |point| point.track);
        if wrong {
            if let Ok(which) = found {
                self.points.remove(which);
            }
            return;
        }
        let which = found.unwrap_or_else(|which| {
            self.points.insert(
                which,
                Point {
                    track: seen.track,
                    name: 0,
                    centre,
                    turn,
                    across: seen.at[0] / lens,
                    down: seen.at[1] / lens,
                    near: ANYWHERE,
                    seen: Vec::new(),
                    before: None,
                    held_since: f64::NEG_INFINITY,
                    wrong_for: 0,
                    goes: false,
                    counts: if seen.faint { FAINT_COUNTS } else { 1.0 },
                },
            );
            which
        });
        let point = &mut self.points[which];
        if seen.name != 0 {
            point.name = seen.name;
        }

        // The map's name for it may be one that was placed before, followed
        // by another track then: it is about there.
        let known = self
            .known
            .binary_search_by_key(&point.name, |known| known.name)
            .ok()
            .map(|which| &self.known[which])
            .filter(|known| {
                known.track != seen.track
                    && at_s - known.at_s > SEEN_AGAIN_AFTER
                    && point.before.is_none()
                    && at_s - point.held_since > SEEN_AGAIN_EVERY
            });
        if let Some(known) = known {
            point.held_since = at_s;
            let sight = turn.transpose() * (known.place - centre);
            let (across, down) = (sight.x / sight.z, sight.y / sight.z);
            let off = (lens * across - seen.at[0]).hypot(lens * down - seen.at[1]);
            let from = known.place - known.from;
            let doubt = known.firm.inverse().and_then(|doubt| {
                let aside = (SEEN_AGAIN_PX * PX * sight.z).powi(2);
                let along = Mat3::outer(&from, &from) * SEEN_AGAIN_DEPTH.powi(2);
                (doubt + Mat3::identity() * aside + along).inverse()
            });
            if sight.z > 0.05 && off < SEEN_AGAIN_WITHIN {
                if let Some(firm) = doubt {
                    if point.seen.is_empty() {
                        (point.centre, point.turn) = (centre, turn);
                        (point.across, point.down, point.near) = (across, down, 1.0 / sight.z);
                    }
                    point.before = Some((known.place, firm));
                }
            }
        }
        if point.seen.last().is_none_or(|sighting| sighting.0 != id) {
            point.seen.push((id, seen.at));
        }
    }

    /// Which of the places kept has this number.
    fn which(&self, id: u32) -> Option<usize> {
        self.places.binary_search_by_key(&id, |place| place.id).ok()
    }

    /// How many numbers are solved for.
    fn count(&self) -> usize {
        EACH * self.places.len() + ALL
    }

    /// How a point stands before the accelerometer at a place, and how that
    /// changes with the clocks' delay. It was seen at the slopes `at`, and so
    /// a little before the middle of the picture or after it.
    fn before_it(&self, place: &Place, point: Vec3, at: &[f64; 2]) -> (Vec3, Vec3) {
        let back = place.stand.turn.transpose();
        let there = back * (point - place.stand.place);
        let drift = there.cross(&place.rate) - back * place.speed;
        let later = self.shared.read[0] * at[0] + self.shared.read[1] * at[1];
        let delay = self.shared.delay - place.delay + later;
        (there + drift * delay, drift)
    }

    /// Everything held together: how far what is seen and felt is from what
    /// it should be; and in `sums` which way it would be nearer, with the
    /// points taken out of it into `out`. Of a place that goes only: what it
    /// says of the next, and the points that go with it.
    fn hold_together(
        &self,
        mut sums: Option<&mut Sums>,
        mut out: Option<&mut Vec<Eliminated>>,
        going: bool,
    ) -> f64 {
        let mut cost = self.hold_to_memory(sums.as_deref_mut());
        let last = if going { 2 } else { self.places.len() };
        for k in 1..last {
            cost += self.hold_to_the_next(k, sums.as_deref_mut());
        }
        let newest = self.newest().id;
        for (which, point) in self.points.iter().enumerate() {
            let enough = point.seen.len() >= 2 || point.before.is_some();
            if enough && (point.goes || !going) {
                let but = if going { newest } else { 0 };
                cost += self.hold_point(which, but, sums.as_deref_mut(), out.as_deref_mut());
            }
        }
        cost
    }

    fn hold_to_memory(&self, sums: Option<&mut Sums>) -> f64 {
        let memory = &self.memory;
        let remembered = EACH * memory.stands.len();
        let n = remembered + ALL;
        let mut off = Vec::with_capacity(n);
        for (place, was) in self.places.iter().zip(&memory.stands) {
            let now = &place.stand;
            let turned = rotation_vector(&(was.turn.transpose() * now.turn));
            for off_by in [turned, now.place - was.place, now.speed - was.speed] {
                off.extend(off_by.to_array());
            }
        }
        let (now, was) = (&self.shared, &memory.shared);
        off.extend((now.beside - was.beside).to_array());
        off.push(now.delay - was.delay);
        off.extend([now.read[0] - was.read[0], now.read[1] - was.read[1]]);
        off.push(now.lens - was.lens);
        off.extend((now.excess.gyro - was.excess.gyro).to_array());
        off.extend((now.excess.felt - was.excess.felt).to_array());

        let held: Vec<f64> = memory.firm.chunks(n).map(|row| dot(row, &off)).collect();
        if let Some(sums) = sums {
            let shift = sums.n - n;
            for row in 0..n {
                let to = if row < remembered { row } else { row + shift };
                sums.pull[to] -= held[row] - memory.pull[row];
                for col in 0..=row {
                    let into = if col < remembered { col } else { col + shift };
                    sums.firm[to * sums.n + into] += memory.firm[row * n + col];
                }
            }
        }
        dot(&off, &held) - 2.0 * dot(&off, &memory.pull)
    }

    /// A place held to the one before it, by the sensors.
    fn hold_to_the_next(&self, k: usize, sums: Option<&mut Sums>) -> f64 {
        let (a, b) = (&self.places[k - 1].stand, &self.places[k].stand);
        let Some(between) = &self.places[k].from else {
            return 0.0;
        };
        let (turn, speed, way) = between.corrected(&self.shared.excess);
        let dt = between.seconds;
        let back = a.turn.transpose();
        let turn_off = rotation_vector(&(turn.transpose() * (back * b.turn)));
        let faster = back * (b.speed - a.speed - GRAVITY * dt);
        let came = back * (b.place - a.place - a.speed * dt - GRAVITY * (0.5 * dt * dt));
        let mut off = [0.0; 9];
        off[..3].copy_from_slice(&turn_off.to_array());
        off[3..6].copy_from_slice(&(faster - speed).to_array());
        off[6..].copy_from_slice(&(came - way).to_array());
        let held = between.firm.map(|row| dot(&row, &off));
        let Some(sums) = sums else {
            return dot(&off, &held);
        };

        // How it changes with the turn, way and speed of the one place, of
        // the other, and with what the sensors read too much.
        let mut change = [[0.0; 24]; 9];
        let mut put = |row: usize, col: usize, block: Mat3| {
            for i in 0..3 {
                change[row + i][col..col + 3].copy_from_slice(&block.data[i]);
            }
        };
        let less = |block: Mat3| block * -1.0;
        let bent = bend(&turn_off, 0.5, 1.0 / 12.0);
        let unturned = rotation_from_vector(&turn_off).transpose();
        put(0, 0, less(bent * (b.turn.transpose() * a.turn)));
        put(0, 9, bent);
        put(0, 18, less(bent * (unturned * between.turn_by_gyro)));
        put(3, 0, skew_matrix(&faster));
        put(3, 6, less(back));
        put(3, 15, back);
        put(3, 18, less(between.speed_by_gyro));
        put(3, 21, less(between.speed_by_felt));
        put(6, 0, skew_matrix(&came));
        put(6, 3, less(back));
        put(6, 6, back * -dt);
        put(6, 12, back);
        put(6, 18, less(between.way_by_gyro));
        put(6, 21, less(between.way_by_felt));

        let mut firm = [[0.0; 24]; 9];
        for (row, told) in firm.iter_mut().zip(&between.firm) {
            for (share, change) in told.iter().zip(&change) {
                add(row, change, *share);
            }
        }
        let all = self.count() - 6;
        let into = |c: usize| {
            if c < 18 {
                EACH * (k - 1) + c
            } else {
                all + c - 18
            }
        };
        for row in 0..24 {
            for i in 0..9 {
                sums.pull[into(row)] -= change[i][row] * held[i];
                for col in 0..=row {
                    let at = into(row) * sums.n + into(col);
                    sums.firm[at] += change[i][row] * firm[i][col];
                }
            }
        }
        dot(&off, &held)
    }

    /// A point held to where it was seen, but from the place `but`.
    fn hold_point(
        &self,
        which: usize,
        but: u32,
        mut sums: Option<&mut Sums>,
        out: Option<&mut Vec<Eliminated>>,
    ) -> f64 {
        let point = &self.points[which];
        let place = point.place();
        let changes = point.place_changes();
        let mut cost = 0.0;
        let mut firm = Mat3::zeros();
        let mut pull = Vec3::zero();
        if let Some((was, held)) = &point.before {
            let off = place - *was;
            let far = off.dot(&(*held * off)) / OUTLYING;
            cost += OUTLYING * (1.0 + far).ln();
            let held = *held * (1.0 / (1.0 + far));
            firm = changes.transpose() * (held * changes);
            pull = changes.transpose() * (held * off) * -1.0;
        } else {
            let weight = 1.0 / (ANYWHERE_DOUBT * ANYWHERE_DOUBT);
            let off = point.near - ANYWHERE;
            cost += weight * off * off;
            firm.data[2][2] = weight;
            pull.z = -weight * off;
        }

        let all = self.count() - ALL;
        let (scatter, counts) = (1.0 / (PX * PX), point.counts);
        let mut by_place: Vec<(usize, [[f64; 6]; 3])> = Vec::with_capacity(point.seen.len());
        let mut by_all = [[0.0; OF_SIGHTS]; 3];
        for (id, at) in &point.seen {
            let Some(k) = self.which(*id).filter(|_| *id != but) else {
                continue;
            };
            let from = &self.places[k];
            let (there, drift) = self.before_it(from, place, at);
            let sight = there - self.shared.beside;
            if sight.z < 0.03 {
                cost += 50.0;
                continue;
            }
            let near = 1.0 / sight.z;
            let shown = [sight.x * near, sight.y * near];
            let lens = self.shared.lens;
            let off = [at[0] - lens * shown[0], at[1] - lens * shown[1]];
            let far = scatter * (off[0] * off[0] + off[1] * off[1]) / OUTLYING;
            cost += counts * OUTLYING * (1.0 + far).ln();
            let Some(sums) = sums.as_deref_mut() else {
                continue;
            };
            let weight = counts * scatter / (1.0 + far);

            // How each of the two slopes changes with the place's turn and
            // way, with what holds for all, and with the point.
            let back = from.stand.turn.transpose();
            let (by_turn, by_point) = (skew_matrix(&there), back * changes);
            let mut of_place = [[0.0; 6]; 2];
            let mut of_all = [[0.0; OF_SIGHTS]; 2];
            let mut of_point = [[0.0; 3]; 2];
            let drift = drift.to_array();
            for r in 0..2 {
                let look = |m: &Mat3, col: usize| {
                    lens * near * (m.data[r][col] - shown[r] * m.data[2][col])
                };
                for col in 0..3 {
                    of_place[r][col] = look(&by_turn, col);
                    of_place[r][3 + col] = -look(&back, col);
                    of_point[r][col] = look(&by_point, col);
                }
                of_all[r][r] = -lens * near;
                of_all[r][2] = lens * near * shown[r];
                of_all[r][3] = lens * near * (drift[r] - shown[r] * drift[2]);
                of_all[r][4] = of_all[r][3] * at[0];
                of_all[r][5] = of_all[r][3] * at[1];
                of_all[r][6] = shown[r];
            }
            let mut places = [[0.0; 6]; 3];
            for r in 0..2 {
                let start = EACH * k;
                for i in 0..6 {
                    let share = weight * of_place[r][i];
                    sums.pull[start + i] += share * off[r];
                    add(sums.row(start + i, start, i + 1), &of_place[r], share);
                }
                for i in 0..OF_SIGHTS {
                    let share = weight * of_all[r][i];
                    sums.pull[all + i] += share * off[r];
                    add(sums.row(all + i, start, 6), &of_place[r], share);
                    add(sums.row(all + i, all, i + 1), &of_all[r], share);
                }
                let mut pulled = pull.to_array();
                for i in 0..3 {
                    let share = weight * of_point[r][i];
                    pulled[i] += share * off[r];
                    add(&mut firm.data[i], &of_point[r], share);
                    add(&mut places[i], &of_place[r], share);
                    add(&mut by_all[i], &of_all[r], share);
                }
                pull = Vec3::from_array(pulled);
            }
            by_place.push((k, places));
        }

        let Some(sums) = sums else { return cost };
        for k in 0..3 {
            firm.data[k][k] *= 1.0 + 1e-6;
        }
        let Some(inverse) = firm.inverse() else {
            return cost;
        };
        // Without the point: what is left says how the places hang together.
        let goes = (inverse * pull).to_array();
        for (x, (k, places)) in by_place.iter().enumerate() {
            let mut shares = [[0.0; 6]; 3];
            for (row, inverse) in shares.iter_mut().zip(&inverse.data) {
                for (places, share) in places.iter().zip(inverse) {
                    add(row, places, *share);
                }
            }
            let start = EACH * k;
            for i in 0..3 {
                add(&mut sums.pull[start..start + 6], &places[i], -goes[i]);
                for (later, others) in &by_place[x..] {
                    for (row, share) in others[i].iter().enumerate() {
                        add(sums.row(EACH * later + row, start, 6), &shares[i], -share);
                    }
                }
                for (row, share) in by_all[i].iter().enumerate() {
                    add(sums.row(all + row, start, 6), &shares[i], -share);
                }
            }
        }
        for i in 0..3 {
            add(&mut sums.pull[all..all + OF_SIGHTS], &by_all[i], -goes[i]);
            for j in 0..3 {
                for row in 0..OF_SIGHTS {
                    let share = -by_all[i][row] * inverse.data[i][j];
                    add(sums.row(all + row, all, row + 1), &by_all[j], share);
                }
            }
        }
        if let Some(out) = out {
            out.push(Eliminated {
                which,
                inverse,
                pull,
                by_place,
                by_all,
            });
        }
        cost
    }

    /// How near a point is by its sightings alone, seen from the places as
    /// they stand (and about `usual` where they do not say).
    fn near_by_sight(&self, which: usize, usual: f64) -> Option<f64> {
        let point = &self.points[which];
        if point.before.is_some() || point.seen.len() < 2 {
            return None;
        }
        let ray = point.turn * Vec3::new(point.across, point.down, 1.0);
        let held = (PX / usual).powi(2);
        let (mut held, mut pull) = (held, held * usual);
        for (id, at) in &point.seen {
            let Some(k) = self.which(*id) else { continue };
            let stand = &self.places[k].stand;
            let back = stand.turn.transpose();
            // Where it shows if it is far off, and how that moves the nearer
            // it is.
            let far = back * ray;
            let by = back * (point.centre - self.camera_at(stand));
            if far.z < 0.1 {
                continue;
            }
            for (at, far_off, by_near) in [(at[0], far.x, by.x), (at[1], far.y, by.y)] {
                let at = at / self.shared.lens;
                let moves = (by_near - at * by.z) / far.z;
                held += moves * moves;
                pull += moves * (at - far_off / far.z);
            }
        }
        Some((pull / held).clamp(FARTHEST, NEAREST))
    }

    /// The points put where their sightings have them, if that explains them
    /// better than where they are taken to be. From too far off the solve
    /// takes what is seen of a point for wrong: close to a small thing, where
    /// all of them began five times too far away, it lost half of them, and
    /// needed up to nine seconds to begin.
    fn put_where_seen(&mut self) {
        let settled = self.points.iter().filter(|point| point.seen.len() >= 4);
        let mut near: Vec<f64> = settled.map(|point| point.near).collect();
        let usual = order::middle_of(&mut near).unwrap_or(ANYWHERE);
        for which in 0..self.points.len() {
            let Some(near) = self.near_by_sight(which, usual) else {
                continue;
            };
            let was = self.hold_point(which, NOWHERE, None, None);
            let old = std::mem::replace(&mut self.points[which].near, near);
            if self.hold_point(which, NOWHERE, None, None) >= was {
                self.points[which].near = old;
            }
        }
    }

    fn solve(&mut self) {
        for place in &mut self.places {
            place.speed = place.stand.speed;
        }
        self.put_where_seen();
        let n = self.count();
        let mut damping = 1e-5;
        let mut now = f64::INFINITY;
        for round in 0..ROUNDS {
            let mut sums = Sums::new(n);
            let mut points = Vec::with_capacity(self.points.len());
            let cost = self.hold_together(Some(&mut sums), Some(&mut points), false);
            if round == 0 {
                now = cost;
            }
            let mut better = false;
            for _ in 0..TRIES {
                let mut firm = sums.firm.clone();
                for k in 0..n {
                    firm[k * n + k] = firm[k * n + k] * (1.0 + damping) + 1e-9;
                }
                if !cholesky(&mut firm, n) {
                    damping = (damping * 100.0f64).max(1e-4);
                    continue;
                }
                let mut step = sums.pull.clone();
                solve_with(&firm, n, &mut step);
                let stands: Vec<Stand> = self.places.iter().map(|place| place.stand).collect();
                let shared = self.shared;
                let sights: Vec<[f64; 3]> = self
                    .points
                    .iter()
                    .map(|point| [point.across, point.down, point.near])
                    .collect();
                self.step(&step, &points);
                let mut cost = self.hold_together(None, None, false);
                if cost >= now {
                    // A step of the places and of how near the points are is
                    // two at once, where each was reckoned as if the other
                    // stood still. With the phone hardly moved that was too
                    // much for the step to be of use, and the places went
                    // by the sensors alone for a second and more: a lens of 69
                    // degrees was made 61 then.
                    self.put_where_seen();
                    cost = self.hold_together(None, None, false);
                }
                if cost < now {
                    better = now - cost > 1e-3 * now;
                    now = cost;
                    damping = (damping * 0.1).max(1e-9);
                    break;
                }
                for (place, was) in self.places.iter_mut().zip(stands) {
                    place.stand = was;
                }
                for (point, was) in self.points.iter_mut().zip(sights) {
                    [point.across, point.down, point.near] = was;
                }
                self.shared = shared;
                damping = (damping * 30.0).max(1e-4);
            }
            // What the sensors said is summed anew where it was summed with
            // other faults of theirs.
            let excess = self.shared.excess;
            for place in &mut self.places {
                let Some(from) = &mut place.from else {
                    continue;
                };
                if (excess.gyro - from.excess.gyro).norm() > 0.003
                    || (excess.felt - from.excess.felt).norm() > 0.05
                {
                    *from = from.anew(excess);
                }
            }
            if !better {
                break;
            }
        }
        self.leave_out_the_wrong();
    }

    /// Everything a step further.
    fn step(&mut self, step: &[f64], points: &[Eliminated]) {
        let three = |at: usize| Vec3::new(step[at], step[at + 1], step[at + 2]);
        for (k, place) in self.places.iter_mut().enumerate() {
            let (at, stand) = (EACH * k, &mut place.stand);
            stand.turn = stand.turn * rotation_from_vector(&three(at));
            stand.place = stand.place + three(at + 3);
            stand.speed = stand.speed + three(at + 6);
        }
        let all = self.count() - ALL;
        let shared = &mut self.shared;
        shared.beside = shared.beside + three(all);
        shared.delay += step[all + 3];
        shared.read[0] += step[all + 4];
        shared.read[1] += step[all + 5];
        shared.lens = (shared.lens + step[all + 6]).clamp(0.5, 2.0);
        shared.excess.gyro = shared.excess.gyro + three(all + OF_SIGHTS);
        shared.excess.felt = shared.excess.felt + three(all + OF_SIGHTS + 3);
        for told in points {
            let mut pull = told.pull.to_array();
            for (i, pull) in pull.iter_mut().enumerate() {
                for (k, places) in &told.by_place {
                    *pull -= dot(&places[i], &step[EACH * k..]);
                }
                *pull -= dot(&told.by_all[i], &step[all..]);
            }
            let by = told.inverse * Vec3::from_array(pull);
            let point = &mut self.points[told.which];
            // Never behind the camera, nor on it; the way it is seen makes up
            // for what it does not go.
            let near = (point.near + by.z).clamp(FARTHEST, NEAREST);
            let kept = (near - point.near - by.z) / told.inverse.data[2][2];
            point.across += by.x + told.inverse.data[0][2] * kept;
            point.down += by.y + told.inverse.data[1][2] * kept;
            point.near = near;
        }
    }

    /// Sightings elsewhere than their point is are left out, and points that
    /// go on being seen elsewhere.
    fn leave_out_the_wrong(&mut self) {
        let newest = self.newest().id;
        let mut points = std::mem::take(&mut self.points);
        (self.fitting, self.wrong) = (0, 0);
        points.retain_mut(|point| {
            let count = point.seen.len();
            if count < 2 && point.before.is_none() {
                return true;
            }
            let place = point.place();
            let mut wrong = 0;
            point.seen.retain(|(id, at)| {
                let Some(k) = self.which(*id) else {
                    return false;
                };
                let sight = self.before_it(&self.places[k], place, at).0 - self.shared.beside;
                let lens = self.shared.lens;
                let off = if sight.z > 0.03 {
                    (lens * sight.x / sight.z - at[0]).hypot(lens * sight.y / sight.z - at[1])
                } else {
                    f64::INFINITY
                };
                wrong += usize::from(off > WRONG * PX);
                off <= 2.0 * WRONG * PX || *id == newest
            });
            // Faint points slip often, and that says nothing of the camera.
            // (Lost over them, as it thought, the solver stopped, and what
            // led in its place went by the same points, six metres off.)
            if point.counts == 1.0 {
                self.fitting += count - wrong;
                self.wrong += wrong;
            }
            if wrong * 2 > count && count >= 3 {
                point.wrong_for += 1;
            } else {
                point.wrong_for = 0;
            }
            point.wrong_for < WRONG_FOR
        });
        self.points = points;
    }

    /// The oldest place goes. What it said of the next one and of the
    /// sensors is remembered, and all that was seen of the points it saw, by
    /// every place but the newest: they are begun anew from there.
    fn let_go(&mut self) {
        let (gone, newest) = (self.places[0].id, self.newest().id);
        for point in &mut self.points {
            point.goes = point.seen.first().is_some_and(|first| first.0 == gone);
        }
        let n = self.count();
        let mut sums = Sums::new(n);
        let mut used = Vec::new();
        self.hold_together(Some(&mut sums), Some(&mut used), true);

        // The first place is taken out of the sums, and the newest was never
        // in them.
        let kept: Vec<usize> = (EACH..n - EACH - ALL).chain(n - ALL..n).collect();
        let gone: Vec<usize> = (0..EACH).collect();
        if let Some((mut firm, mut pull)) = without(&sums, &gone, &kept) {
            // What the sensors read too much may have wandered meanwhile (and
            // the lens is not held to what was made out of it at first): the
            // old value goes, and a new one is held to it loosely.
            let m = kept.len();
            let seconds = (self.places[1].at_s - self.places[0].at_s).max(1e-3);
            let mut wider = Sums::new(m + WANDER);
            for row in 0..m {
                for col in 0..=row {
                    wider.firm[row * (m + WANDER) + col] = firm[row * m + col];
                }
            }
            wider.pull[..m].copy_from_slice(&pull);
            for k in 0..WANDER {
                let wanders = match k {
                    0 => LENS_LOOSENS * self.lens_within,
                    1..4 => GYRO_WANDERS,
                    _ => FELT_WANDERS,
                };
                let hold = 1.0 / (wanders * wanders * seconds);
                let (old, new) = (m - WANDER + k, m + k);
                wider.firm[old * (m + WANDER) + old] += hold;
                wider.firm[new * (m + WANDER) + new] = hold;
                wider.firm[new * (m + WANDER) + old] = -hold;
            }
            let kept: Vec<usize> = (0..m - WANDER).chain(m..m + WANDER).collect();
            let gone: Vec<usize> = (m - WANDER..m).collect();
            if let Some(wandered) = without(&wider, &gone, &kept) {
                (firm, pull) = wandered;
            }
            let last = self.places.len() - 1;
            self.memory = Memory {
                firm,
                pull,
                stands: self.places[1..last].iter().map(|p| p.stand).collect(),
                shared: self.shared,
            };
        }

        for told in &used {
            self.remember(told.which);
        }
        for point in self.points.iter_mut().filter(|point| point.goes) {
            point.seen.retain(|sighting| sighting.0 == newest);
            point.before = None;
        }
        self.places.remove(0);
        self.places[0].from = None;
    }

    /// Where a point of the map is, for when another track finds it again.
    fn remember(&mut self, which: usize) {
        let point = &self.points[which];
        if point.name == 0 || point.seen.len() < 4 {
            return;
        }
        let place = point.place();
        let mut firm = Mat3::identity() * 1e-3;
        if let Some((_, held)) = &point.before {
            firm = firm + *held;
        }
        let mut from = self.places[0].stand.place;
        for (id, _) in &point.seen {
            let Some(k) = self.which(*id) else { continue };
            from = self.places[k].stand.place;
            let away = place - from;
            let sight = away.normalize();
            let aside = Mat3::identity() + Mat3::outer(&sight, &sight) * -1.0;
            firm = firm + aside * (1.0 / (PX * PX * away.norm_squared()));
        }
        match self
            .known
            .binary_search_by_key(&point.name, |known| known.name)
        {
            Ok(old) => {
                if point.before.is_some() {
                    (self.known[old].place, self.known[old].firm) = (place, firm);
                }
            }
            Err(new) => {
                let known = Known {
                    name: point.name,
                    place,
                    firm,
                    from,
                    track: point.track,
                    at_s: self.newest().at_s,
                };
                self.known.insert(new, known);
                if self.known.len() > MOST_KNOWN {
                    let oldest = (0..self.known.len())
                        .min_by(|&a, &b| self.known[a].at_s.total_cmp(&self.known[b].at_s));
                    self.known.remove(oldest.unwrap_or(0));
                }
            }
        }
    }

    /// What share of the way between the places kept may be wrong, and what
    /// share of the lens.
    pub fn doubts(&self) -> (f64, f64) {
        let n = self.count();
        let mut sums = Sums::new(n);
        self.hold_together(Some(&mut sums), None, false);
        for k in 0..n {
            sums.firm[k * n + k] += 1e-9;
        }
        if !cholesky(&mut sums.firm, n) {
            return (f64::INFINITY, f64::INFINITY);
        }
        let doubt = |asked: &[f64]| {
            let mut told = asked.to_vec();
            solve_with(&sums.firm, n, &mut told);
            dot(asked, &told).sqrt()
        };
        let last = self.places.len() - 1;
        let mut least = f64::INFINITY;
        for k in 0..last {
            let way = self.places[last].stand.place - self.places[k].stand.place;
            let far = way.norm();
            if far < 0.01 {
                continue;
            }
            let along = (way * (1.0 / far)).to_array();
            let mut asked = vec![0.0; n];
            for i in 0..3 {
                asked[EACH * last + 3 + i] = along[i];
                asked[EACH * k + 3 + i] = -along[i];
            }
            least = least.min(doubt(&asked) / far);
        }
        let mut asked = vec![0.0; n];
        asked[n - ALL + OF_SIGHTS - 1] = 1.0;
        (least, doubt(&asked) / self.shared.lens)
    }
}

/// What `sums` say of the numbers `kept` once those `gone` are taken out:
/// how firmly (whole), and which way they pull.
#[inline(never)]
fn without(sums: &Sums, gone: &[usize], kept: &[usize]) -> Option<(Vec<f64>, Vec<f64>)> {
    let firm = |a: usize, b: usize| sums.firm[a.max(b) * sums.n + a.min(b)];
    let (few, m) = (gone.len(), kept.len());
    let mut lower = vec![0.0; few * few];
    for (i, &a) in gone.iter().enumerate() {
        for (j, &b) in gone.iter().enumerate() {
            lower[i * few + j] = firm(a, b);
        }
        lower[i * few + i] = lower[i * few + i] * (1.0 + 1e-9) + 1e-9;
    }
    if !cholesky(&mut lower, few) {
        return None;
    }
    let held: Vec<f64> = kept
        .iter()
        .flat_map(|&k| gone.iter().map(move |&g| (k, g)))
        .map(|(k, g)| firm(k, g))
        .collect();
    let mut shares = held.clone();
    for row in shares.chunks_mut(few) {
        solve_with(&lower, few, row);
    }
    let pulled: Vec<f64> = gone.iter().map(|&g| sums.pull[g]).collect();
    let mut left = vec![0.0; m * m];
    let mut pull = vec![0.0; m];
    for (row, held) in held.chunks(few).enumerate() {
        for (col, shares) in shares.chunks(few).enumerate().take(row + 1) {
            let value = firm(kept[row], kept[col]) - dot(held, shares);
            left[row * m + col] = value;
            left[col * m + row] = value;
        }
        pull[row] = sums.pull[kept[row]] - dot(&shares[row * few..], &pulled);
    }
    Some((left, pull))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Which way everything pulls is what the solve goes by: held against
    /// how the cost changes when each number is moved a little.
    #[test]
    fn the_pull_is_the_slope_of_the_cost() {
        let turned = |x: f64, y: f64, z: f64| rotation_from_vector(&Vec3::new(x, y, z));
        let mut window = Window::new(
            0.0,
            turned(0.2, 0.1, 0.0),
            Vec3::new(0.3, 0.1, 0.0),
            0.1,
            0.3,
            0.05,
        );
        let mut readings = Readings::default();
        for k in 0..200 {
            let t = 0.01 * f64::from(k) - 0.1;
            let sway = (3.0 * t).sin();
            readings.gyro.push((t, Vec3::new(0.3 * sway, 0.2, -0.1)));
            let push = Vec3::new(sway, 0.4 - GRAVITY.y, 0.2 - 2.0 * sway);
            readings.felt.push((t, push));
        }
        let seen = |step: f64| -> Vec<Seen> {
            (1..30)
                .map(|track| {
                    let (a, b) = (f64::from(track % 6), f64::from(track / 6));
                    let near = 0.3 + 0.1 * f64::from(track % 5);
                    Seen {
                        track,
                        name: track,
                        at: [0.2 * a - 0.5 - step * near, 0.2 * b - 0.4 + 0.01 * step],
                        faint: false,
                    }
                })
                .collect()
        };
        for k in 0..5 {
            let step = f64::from(k);
            window.frame(0.1 * step + 0.1, &readings, &seen(0.05 * step), false);
        }
        window.points[3].before = Some((
            window.points[3].place() + Vec3::new(0.02, 0.01, 0.1),
            Mat3::identity() * 300.0,
        ));
        window.shared.beside = Vec3::new(0.02, -0.03, 0.01);
        window.shared.delay = 0.002;
        window.shared.read = [0.012, -0.007];
        window.shared.excess.gyro = Vec3::new(0.002, 0.001, 0.0);

        // (With the points where they are: their own share of the pull is
        // taken out along with them, so it is told with nothing taken out.)
        let n = window.count();
        let mut sums = Sums::new(n);
        let mut points = Vec::new();
        window.hold_together(Some(&mut sums), Some(&mut points), false);
        let mut pull = sums.pull.clone();
        for told in &points {
            let goes = (told.inverse * told.pull).to_array();
            for i in 0..3 {
                for (k, places) in &told.by_place {
                    add(&mut pull[EACH * k..EACH * k + 6], &places[i], goes[i]);
                }
                add(
                    &mut pull[n - ALL..n - ALL + OF_SIGHTS],
                    &told.by_all[i],
                    goes[i],
                );
            }
        }
        for which in 0..n {
            let stands: Vec<Stand> = window.places.iter().map(|p| p.stand).collect();
            let shared = window.shared;
            let mut costs = [0.0; 2];
            for (cost, by) in costs.iter_mut().zip([1e-6, -1e-6]) {
                let mut step = vec![0.0; n];
                step[which] = by;
                window.step(&step, &[]);
                *cost = window.hold_together(None, None, false);
                for (place, was) in window.places.iter_mut().zip(&stands) {
                    place.stand = *was;
                }
                window.shared = shared;
            }
            // (Half the slope: the cost is a sum of squares.)
            let slope = -(costs[0] - costs[1]) / 4e-6;
            let off = (slope - pull[which]).abs();
            assert!(
                off < 0.02 * slope.abs().max(pull[which].abs()) + 2.0,
                "number {which}: {slope:.3}, told {:.3}",
                pull[which]
            );
        }
    }

    /// A phone hardly moved, whose places are taken to be centimetres from
    /// where they are: what is seen of forty points says so, and one solve
    /// has to make use of it. (Each step was refused, for moving places and
    /// points at once, and the solve gave up where it had begun.)
    #[test]
    fn with_the_phone_hardly_moved_a_solve_still_finds_the_way_back() {
        let mut readings = Readings::default();
        for k in 0..300 {
            let t = 0.01 * f64::from(k) - 0.1;
            readings.gyro.push((t, Vec3::zero()));
            readings.felt.push((t, GRAVITY * -1.0));
        }
        let round = |u: f64| Vec3::new((7.0 * u).sin(), (5.0 * u).cos() - 1.0, u);
        let ahead = |u: f64| Vec3::new(0.0, 0.0, u);
        type Astray<'a> = &'a dyn Fn(f64) -> Vec3;
        let cases: [(u32, f64, f64, f64, Astray); 3] = [
            (4, 0.002, 3.0, 0.03, &round),
            (4, 0.002, 1.0, 0.01, &round),
            (11, 0.0005, 3.0, 0.03, &ahead),
        ];
        for (pictures, moved, near, off, astray) in cases {
            let still = Vec3::zero();
            let mut window = Window::new(0.0, Mat3::identity(), still, 0.02, 0.1, 0.05);
            for k in 0..pictures {
                let seen: Vec<Seen> = (1..41u32)
                    .map(|track| {
                        let step = moved * f64::from(k);
                        let near = near * (0.5 + 0.2 * f64::from(track % 5));
                        let shaken = |n: u32| {
                            let which = f64::from((track * 31 + k * 17 + n * 7) % 9);
                            0.4 * PX * which.sin()
                        };
                        let across = 0.2 * f64::from(track % 7) - 0.6 - step * near;
                        let down = 0.2 * f64::from(track / 7) - 0.5;
                        Seen {
                            track,
                            name: track,
                            at: [across + shaken(0), down + shaken(1)],
                            faint: false,
                        }
                    })
                    .collect();
                window.frame(0.1 * f64::from(k) + 0.1, &readings, &seen, true);
            }
            let settled = window.hold_together(None, None, false);
            let count = window.places.len() as f64;
            for (k, place) in window.places.iter_mut().enumerate().skip(1) {
                place.stand.place = place.stand.place + astray(k as f64 / count) * off;
            }
            let astray = window.hold_together(None, None, false);
            window.solve();
            let after = window.hold_together(None, None, false);
            assert!(astray > 20.0 * settled, "{astray:.1} for {settled:.1}");
            assert!(
                after < 3.0 * settled && window.wrong == 0,
                "{after:.1} for {settled:.1}, {} wrong",
                window.wrong
            );
        }
    }
}
