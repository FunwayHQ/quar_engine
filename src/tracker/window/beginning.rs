//! How a walk begins: how fast the phone went, and which way is down. The
//! gyroscope says how it turned, so two views of a point and the way between
//! them lie in one plane, however far the point is; and the way is what the
//! readings make of it, with the speed and gravity in it by known shares.
//! Every pair of views is then one equation in six unknowns. The points'
//! places come after, solved for together with the six. (After "Closed-Form
//! Solution of Visual-Inertial Structure from Motion", A. Martinelli, 2014,
//! and "Visual-Inertial Monocular SLAM with Map Reuse", R. Mur-Artal and
//! J. D. Tardós, 2017.)

use super::between::reading_at;
use super::steps::not_of_a_still_thing;
use super::{at_of, Picture, Readings, Seen, GRAVITY};
use crate::tracker::essential_pure::rotation_from_vector;
use crate::tracker::gyro::rotation_vector;
use crate::tracker::linalg::{solve_linear, Mat3, Vec3};

/// About one pixel of a picture 640 wide, as a slope.
const PIXEL: f64 = 1.0 / 457.0;
/// A point counts where it was seen in so many pictures, over so long (s).
const SEEN: usize = 4;
const SEEN_FOR: f64 = 0.12;
const LEAST_POINTS: usize = 8;
/// Pairs of views at least so far apart (s), and at least so many of them.
const VIEWS_APART: f64 = 0.12;
const LEAST_PAIRS: usize = 12;
/// Where nothing says how far away a point is, it begins here (m).
const USUALLY: f64 = 1.0 / 0.6;
/// From one round to the next a point moves by about so much of how far away
/// it is at the most, where its sightings say little of it. (Held to be some
/// metres away instead, a hundred points at the end of a hall made the whole
/// world small.)
const LOOSELY: f64 = 1.5;
const NEAREST: f64 = 0.3;
/// A hand moves the phone about this fast at most (m/s).
const HAND: f64 = 1.5;
/// Gravity's strength is known this well (m/s²).
const GRAVITY_KNOWN: f64 = 0.01;

type Six = [f64; 6];

pub(super) struct Beginning {
    /// How the phone was held at the first picture (the world's Y down), how
    /// fast it went, and how far off each may be (radians, m/s).
    pub turn: Mat3,
    pub speed: Vec3,
    pub lean_doubt: f64,
    pub speed_doubt: f64,
    /// The share of the points that agree.
    pub agree: f64,
}

/// How the phone was held at a picture, and how far the readings alone
/// carried it since the first.
struct Carried {
    seconds: f64,
    turn: Mat3,
    way: Vec3,
}

/// Equations in the speed and gravity at the first picture.
struct Equations {
    firm: [Six; 6],
    pull: Six,
}

impl Equations {
    fn new() -> Self {
        Self {
            firm: [[0.0; 6]; 6],
            pull: [0.0; 6],
        }
    }

    /// `slopes · x = value`, as firmly as `weight`.
    fn add(&mut self, slopes: &Six, value: f64, weight: f64) {
        for (row, slope) in slopes.iter().enumerate() {
            self.pull[row] += weight * slope * value;
            for (held, other) in self.firm[row].iter_mut().zip(slopes) {
                *held += weight * slope * other;
            }
        }
    }

    /// The speed is a hand's; gravity is about where the readings have it,
    /// and as strong as it is.
    fn add_what_is_known(&mut self, gravity: &Vec3, about: &Vec3, doubt: f64) {
        let about = about.to_array();
        for k in 0..3 {
            let mut one = [0.0; 6];
            one[k] = 1.0;
            self.add(&one, 0.0, 1.0 / (HAND * HAND));
            one = [0.0; 6];
            one[3 + k] = 1.0;
            self.add(&one, about[k], 1.0 / (doubt * doubt));
        }
        let [x, y, z] = gravity.normalize().to_array();
        let strength = GRAVITY.y;
        let weight = 1.0 / (GRAVITY_KNOWN * GRAVITY_KNOWN);
        self.add(&[0.0, 0.0, 0.0, x, y, z], strength, weight);
    }

    fn solve(&self) -> Option<Six> {
        solve_linear(&self.firm, &self.pull)
    }
}

pub(super) fn beginning(pictures: &[Picture], readings: &Readings, lens: f64) -> Option<Beginning> {
    let (carried, fast) = carried(pictures, readings)?;
    let points = points_of(pictures, &carried, lens);
    if points.len() < LEAST_POINTS {
        return None;
    }
    let last = &carried[carried.len() - 1];
    let long = last.seconds;
    // Over a while the pushes and pulls of a hand come to nothing: what the
    // readings add up to is what holds the phone up.
    let about = fast.normalize() * -GRAVITY.y;
    let (mut speed, mut gravity) = (Vec3::zero(), about);
    let way = |k: usize, speed: Vec3, gravity: Vec3| {
        let seconds = carried[k].seconds;
        speed * seconds + gravity * (0.5 * seconds * seconds) + carried[k].way
    };

    // First by the planes, without the points' places.
    let mut planes = Vec::new();
    for seen in &points {
        for (k, a) in seen.iter().enumerate() {
            for b in &seen[k + 1..] {
                let (from, to) = (&carried[a.0], &carried[b.0]);
                let apart = to.seconds - from.seconds;
                if apart > VIEWS_APART.min(0.35 * long) {
                    let halves = 0.5 * (to.seconds.powi(2) - from.seconds.powi(2));
                    planes.push((a.1, b.1, apart, halves, to.way - from.way));
                }
            }
        }
    }
    let mut far: Vec<Option<Vec3>> = vec![None; points.len()];
    if planes.len() >= LEAST_PAIRS {
        let mut loose = 30.0f64;
        for round in 0..12 {
            let mut equations = Equations::new();
            for &(a, b, apart, halves, by_readings) in &planes {
                let normal = a.cross(&b);
                let between = speed * apart + gravity * halves + by_readings;
                // How far a pixel moves the plane, by how far the way is
                // from both sights.
                let wide = if round == 0 {
                    0.15 * long
                } else {
                    let (a, b) = (between.cross(&a), between.cross(&b));
                    a.norm().hypot(b.norm()).max(0.02 * long)
                };
                let one = 1.0 / (wide * PIXEL);
                let off = normal.dot(&between) * one;
                let weight = one * one / (1.0 + (off / loose).powi(2));
                let ([x, y, z], [p, q, r]) =
                    ((normal * apart).to_array(), (normal * halves).to_array());
                equations.add(&[x, y, z, p, q, r], -normal.dot(&by_readings), weight);
            }
            equations.add_what_is_known(&gravity, &about, (1.0 / long).min(2.0));
            (speed, gravity) = halves_of(equations.solve()?);
            loose = (loose * 0.7).max(3.0);
        }
        for (seen, far) in points.iter().zip(&mut far) {
            *far = meeting_of(seen, |k| way(k, speed, gravity));
        }
    }

    // Then with the points' places among the unknowns, and every error as
    // the angle that it is in the picture. (Measured across the line of
    // sight and weighed by how far the point was thought to be, all errors
    // are smaller in a smaller world: begun at a walk, it went at a third of
    // the true speed.)
    let mut places: Vec<Vec3> = points
        .iter()
        .zip(&far)
        .map(|(seen, far)| far.unwrap_or(seen[0].1 * USUALLY))
        .collect();
    let mut told = Equations::new();
    let mut agreeing = 0;
    for round in 0..8 {
        let mut equations = Equations::new();
        let mut eliminated = Vec::with_capacity(points.len());
        agreeing = 0;
        for (seen, place) in points.iter().zip(&places) {
            // The point's own sums; what ties them to the six; the six's.
            let mut firm = Mat3::zeros();
            let mut pull = Vec3::zero();
            let mut ties = [Mat3::zeros(); 2];
            let mut fits = 0;
            for (k, sight) in seen {
                let to = *place - way(*k, speed, gravity);
                let far = to.norm().max(0.1);
                let off = to.cross(sight).norm() / far;
                fits += usize::from(off < 3.0 * PIXEL);
                let loose = if round < 2 { 0.05 } else { 3.0 * PIXEL };
                let mut weight = 1.0 / (far * PIXEL).powi(2) / (1.0 + (off / loose).powi(2));
                let ahead = to.dot(sight) > 0.0;
                if !ahead {
                    weight *= 0.2; // behind the camera
                }
                let line = if ahead { to * (1.0 / far) } else { *sight };
                let aside = (Mat3::identity() + Mat3::outer(&line, &line) * -1.0) * weight;
                let seconds = carried[*k].seconds;
                let shares = [seconds, 0.5 * seconds * seconds];
                let seen_at = *sight * if ahead { far } else { 0.0 };
                let pulled = aside * (carried[*k].way + seen_at);
                firm = firm + aside;
                pull = pull + pulled;
                for i in 0..2 {
                    ties[i] = ties[i] + aside * -shares[i];
                    let of_six = (pulled * -shares[i]).to_array();
                    for row in 0..3 {
                        equations.pull[3 * i + row] += of_six[row];
                    }
                    for j in 0..2 {
                        let block = aside * (shares[i] * shares[j]);
                        put(&mut equations.firm, i, j, &block);
                    }
                }
            }
            agreeing += usize::from(fits * 2 > seen.len());
            let sight = seen[0].1;
            let away = place.dot(&sight).max(NEAREST);
            let weight = 1.0 / (LOOSELY * away).powi(2);
            firm = firm + Mat3::outer(&sight, &sight) * weight;
            pull = pull + sight * (weight * away);

            let inverse = firm.inverse()?;
            for i in 0..2 {
                let back = ties[i].transpose() * inverse;
                let of_six = (back * pull).to_array();
                for row in 0..3 {
                    equations.pull[3 * i + row] -= of_six[row];
                }
                for (j, tie) in ties.iter().enumerate() {
                    put(&mut equations.firm, i, j, &(back * *tie * -1.0));
                }
            }
            eliminated.push((inverse, pull, ties));
        }
        equations.add_what_is_known(&gravity, &about, (1.0 / long).min(3.0));
        (speed, gravity) = halves_of(equations.solve()?);
        for (place, (inverse, pull, ties)) in places.iter_mut().zip(eliminated) {
            *place = inverse * (pull - ties[0] * speed - ties[1] * gravity);
        }
        told = equations;
    }

    // How far off each of the six may be, the worst of three.
    let mut doubts = [0.0f64; 2];
    for k in 0..6 {
        let mut one = [0.0; 6];
        one[k] = 1.0;
        let doubt = solve_linear(&told.firm, &one)?[k].sqrt();
        doubts[k / 3] = doubts[k / 3].max(doubt);
    }
    let down = gravity.normalize();
    let to = Vec3::new(0.0, 1.0, 0.0);
    let axis = down.cross(&to);
    let turn = rotation_from_vector(&(axis.normalize() * axis.norm().atan2(down.dot(&to))));
    Some(Beginning {
        turn,
        speed: turn * speed,
        lean_doubt: doubts[1] / GRAVITY.y,
        speed_doubt: doubts[0],
        agree: agreeing as f64 / points.len() as f64,
    })
}

fn halves_of([a, b, c, d, e, f]: Six) -> (Vec3, Vec3) {
    (Vec3::new(a, b, c), Vec3::new(d, e, f))
}

/// `block` added to the `i`th three rows and the `j`th three columns.
fn put(firm: &mut [Six; 6], i: usize, j: usize, block: &Mat3) {
    for row in 0..3 {
        for col in 0..3 {
            firm[3 * i + row][3 * j + col] += block.data[row][col];
        }
    }
}

/// How the readings carry the phone from the first picture to each, and how
/// fast they alone would have it at the last.
fn carried(pictures: &[Picture], readings: &Readings) -> Option<(Vec<Carried>, Vec3)> {
    let begun = pictures[0].at_s;
    let mut now = Carried {
        seconds: 0.0,
        turn: Mat3::identity(),
        way: Vec3::zero(),
    };
    let mut speed = Vec3::zero();
    let mut all = Vec::with_capacity(pictures.len());
    all.push(Carried { ..now });
    for picture in &pictures[1..] {
        let end = picture.at_s - begun;
        while now.seconds < end - 1e-6 {
            let at = begun + now.seconds;
            let next = readings.gyro.partition_point(|r| r.0 <= at + 1e-6);
            let until = readings.gyro.get(next).map_or(end, |r| r.0 - begun);
            let dt = until.min(end).min(now.seconds + 0.02) - now.seconds;
            let rate = reading_at(&readings.gyro, at + 0.5 * dt).0;
            let felt = reading_at(&readings.felt, at + 0.5 * dt).0;
            let push = now.turn * (rotation_from_vector(&(rate * (0.5 * dt))) * felt);
            if !push.x.is_finite() {
                return None;
            }
            now.way = now.way + speed * dt + push * (0.5 * dt * dt);
            speed = speed + push * dt;
            now.turn = now.turn * rotation_from_vector(&(rate * dt));
            now.seconds += dt;
        }
        all.push(Carried { ..now });
    }
    Some((all, speed))
}

/// The points, each by the pictures it was seen in and the sights of it, as
/// the phone was held at the first. A point that took a step no still thing
/// makes is another one from there on: in a quick turn those followed longest
/// are often such, a corner that travels along with the picture.
fn points_of(pictures: &[Picture], carried: &[Carried], lens: f64) -> Vec<Vec<(usize, Vec3)>> {
    let mut points: Vec<Vec<(usize, Vec3)>> = Vec::new();
    // Which of them each track of the picture before is.
    let mut before: &[Seen] = &[];
    let mut whose: Vec<usize> = Vec::new();
    for (k, picture) in pictures.iter().enumerate() {
        let (was, now) = (&carried[k.saturating_sub(1)], &carried[k]);
        let turn = was.turn.transpose() * now.turn;
        let rate = rotation_vector(&turn).norm() / (now.seconds - was.seconds).max(1e-3);
        let wrong = not_of_a_still_thing(before, &picture.seen, turn, rate);
        let mut ours = Vec::with_capacity(picture.seen.len());
        for (seen, wrong) in picture.seen.iter().zip(wrong) {
            let same = at_of(before, seen.track).filter(|_| !wrong);
            let which = same.map_or(points.len(), |same| whose[same]);
            if which == points.len() {
                points.push(Vec::new());
            }
            let sight = now.turn * Vec3::new(seen.at[0], seen.at[1], lens);
            points[which].push((k, sight.normalize()));
            ours.push(which);
        }
        (before, whose) = (&picture.seen, ours);
    }
    points.retain(|seen| {
        let (first, last) = (seen[0].0, seen[seen.len() - 1].0);
        seen.len() >= SEEN && carried[last].seconds - carried[first].seconds > SEEN_FOR
    });
    points
}

/// Where the sights of a point meet, if that is before the first of them and
/// neither right there nor out of sight.
fn meeting_of(seen: &[(usize, Vec3)], way: impl Fn(usize) -> Vec3) -> Option<Vec3> {
    let mut firm = Mat3::identity() * 1e-6;
    let mut pull = Vec3::zero();
    for (k, sight) in seen {
        let aside = Mat3::identity() + Mat3::outer(sight, sight) * -1.0;
        firm = firm + aside;
        pull = pull + aside * way(*k);
    }
    let place = firm.inverse()? * pull;
    let far = (place - way(seen[0].0)).dot(&seen[0].1);
    (far > 0.1 && far < 30.0).then_some(place)
}
