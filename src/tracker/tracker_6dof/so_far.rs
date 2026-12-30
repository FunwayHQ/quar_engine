//! The walk so far, until the world is in metres.
//!
//! For the first seconds the gyroscope is on trial (`gyro.rs`), and without
//! it the solver cannot tell a turn from a step. A phone that is held still
//! at first is soon through with that; one that was walked with from the
//! first picture on took three to nine seconds, along corridors. What is
//! followed meanwhile is kept, and the solver is told of it in arrears, a
//! few pictures at a time: metres come some four seconds sooner by that.
//!
//! The tracker's own account of those seconds is poor. Its units are any
//! length, and other ones each time it begins again; and what it mapped is
//! dropped when the gyroscope comes into use. So when metres came, the start
//! of a walk was typically 3 m from where it should be, a quarter of the way
//! walked. The solver knows better, and knows it from the first picture on:
//! the walk is laid as it has it. The start stays the origin; the camera,
//! and with it all that is mapped, goes to where it is from there.

use super::super::pose_graph::{Move, Spread};
use super::*;
use crate::tracker::window::{Seen, Solver};
use std::collections::VecDeque;

/// Pictures are kept for the solver this long (ms), this far apart; and it
/// is told of so many at each new one.
const WAITS: f64 = 12_000.0;
const APART: f64 = 45.0;
const AT_ONCE: usize = 3;

/// The tracker's own way is noted every so many pictures, so many times. (A
/// walk of minutes without metres is not laid anew.)
const EVERY: u32 = 5;
const NOTED: usize = 1000;
/// The unit of the moment is told by so many of those.
const LATELY: usize = 7;
/// The speed before and after a gap in the solver's way is told by so many
/// pictures, and goes for so many on. (Taken to have gone on for three
/// seconds, the swaying of a hand put a door 27 px from its place.)
const SPEED_OVER: usize = 9;
const SPEED_FOR: u32 = 30;

/// The walk is out, by the solver, where that has the camera elsewhere by
/// more than this share of what was walked and of a metre. By less it is
/// left as it is. (On two recordings round a thing in a room, laying it all
/// the same put rings that were placed in the first seconds a seventh further
/// off.) And the map, which hangs together by its pictures better than any
/// reckoning, is moved in one piece, but for where it was begun again and
/// again on a walk, and its parts are of different sizes: where the way
/// through it is out by as much.
const OUT: f64 = 0.12;
const OUT_AT_ALL: f64 = 0.03;
/// Where the solver cannot say how the camera went, it is taken to have gone
/// no further than so many metres from one picture to the next (30 a second).
const WALKED: f64 = 0.05;

/// A picture the solver has still to be told of.
pub(super) struct Picture {
    pub frame: u32,
    pub at_ms: f64,
    pub seen: Vec<Seen>,
}

/// The pictures the solver has still to be told of.
#[derive(Default)]
pub(super) struct Arrears(VecDeque<Picture>);

impl Arrears {
    pub fn any(&self) -> bool {
        !self.0.is_empty()
    }

    /// Kept until the solver can make something of it.
    pub fn wait(&mut self, picture: Picture) {
        let now = picture.at_ms;
        if self.0.back().is_none_or(|last| now - last.at_ms >= APART) {
            self.0.push_back(picture);
        }
        while self.0.front().is_some_and(|p| now - p.at_ms > WAITS) {
            self.0.pop_front();
        }
    }

    /// With this one, the next to be told.
    pub fn next(&mut self, picture: Picture) -> Vec<Picture> {
        self.0.push_back(picture);
        self.0.drain(..AT_ONCE.min(self.0.len())).collect()
    }
}

/// Where the solver had the camera at a picture, how long it took the
/// tracker's units to be, and how often it had lost its way by then.
struct Step {
    frame: u32,
    place: Vec3,
    unit: Option<f64>,
    lost: u32,
}

#[derive(Default)]
pub(super) struct SoFar {
    /// The way as the solver has it, in its own world...
    way: Vec<Step>,
    /// When the first of these was taken (ms).
    first_ms: f64,
    lost: u32,
    /// The pictures it was told of since it lost its way, by when they were
    /// taken (ms).
    unsolved: Vec<(u32, f64)>,
    /// ...and as the tracker has it.
    trail: Vec<(u32, Vec3)>,
    /// How it has it held at each of these, and when that was (ms).
    held: Vec<Mat3>,
    times: Vec<f64>,
    /// The last picture at which it did not know where the camera was.
    astray: u32,
}

impl SoFar {
    /// The tracker has the camera here.
    pub fn stood(&mut self, frame: u32, at_ms: f64, held: Mat3, place: Vec3) {
        if self.trail.len() < NOTED && (self.trail.is_empty() || frame.is_multiple_of(EVERY)) {
            self.trail.push((frame, place));
            self.held.push(held);
            self.times.push(at_ms);
        }
    }

    /// The tracker does not know where the camera is at this picture: what
    /// it says of the way before and after hangs together no longer.
    pub fn astray(&mut self, frame: u32) {
        self.astray = frame;
    }

    /// The solver was told of this picture, taken at `at_ms`.
    pub fn solved(&mut self, frame: u32, at_ms: f64, solver: &Solver) {
        if self.trail.len() == NOTED {
            return;
        }
        let Some((_, place)) = solver.pose() else {
            if self.unsolved.is_empty() {
                self.lost += 1;
            }
            if !solver.goes_on() {
                // Its next world is another one.
                self.way.clear();
            }
            self.unsolved.push((frame, at_ms));
            return;
        };
        let first = std::mem::take(&mut self.unsolved).into_iter();
        let first =
            first.filter_map(|(frame, at_ms)| Some((frame, at_ms, solver.began_at(at_ms)?)));
        let begins = self.way.is_empty();
        for (frame, at_ms, place) in first.chain([(frame, at_ms, place)]) {
            if begins && self.way.is_empty() {
                self.first_ms = at_ms;
            }
            self.way.push(Step {
                frame,
                place,
                unit: None,
                lost: self.lost,
            });
        }
    }

    /// How many metres it took a unit to be at this picture.
    pub fn told_the_unit(&mut self, frame: u32, unit: f64) {
        if let Some(last) = self.way.last_mut().filter(|last| last.frame == frame) {
            last.unit = Some(unit);
        }
    }

    /// The tracker's world is moved: `x` becomes `turn x + shift`.
    pub fn carried(&mut self, turn: &Mat3, shift: &Vec3) {
        for (_, place) in &mut self.trail {
            *place = *turn * *place + *shift;
        }
        for held in &mut self.held {
            *held = *turn * *held;
        }
    }

    /// How the tracker has the camera held at a picture, and where.
    pub fn had(&self, frame: u32) -> Option<(Mat3, Vec3)> {
        let until = self.trail.partition_point(|step| step.0 <= frame).max(1);
        Some((*self.held.get(until - 1)?, self.trail[until - 1].1))
    }

    pub fn rescaled(&mut self, factor: f64) {
        for (_, place) in &mut self.trail {
            *place = *place * factor;
        }
    }

    /// Before the solver had begun, the sensors say how the camera went,
    /// counted back from where it is now: which way is down, how fast it goes
    /// and what the sensors read too much is known by now.
    fn count_back(&mut self, solver: &Solver) {
        let Some(first) = self.way.first() else {
            return;
        };
        let (since, lost) = (first.frame, first.lost);
        let at = self.trail.iter().zip(&self.times);
        // (The way begins at a picture between two that were noted.)
        let mut early: Vec<(u32, Vec3)> = Vec::new();
        for (&(frame, _), &at_ms) in at.take_while(|step| step.0 .0 < since) {
            match solver.counted_back(at_ms) {
                Some(place) => early.push((frame, place)),
                // (Back to there only: before, it is as wrong at least.)
                None => early.clear(),
            }
        }
        let Some(there) = solver.counted_back(self.first_ms) else {
            return;
        };
        let shift = first.place - there;
        let steps = early.into_iter().map(|(frame, place)| Step {
            frame,
            place: place + shift,
            unit: None,
            lost,
        });
        self.way.splice(0..0, steps);
    }

    /// How the camera went from one picture to a later one, in the solver's
    /// world; nothing where that does not hang together.
    fn went(&self, from: u32, to: u32) -> Option<Vec3> {
        let last = |frame: u32| {
            let until = self.way.partition_point(|step| step.frame <= frame);
            let last = self.way.get(until.checked_sub(1)?)?;
            (frame - last.frame < EVERY).then_some(last)
        };
        let (a, b) = (last(from)?, last(to)?);
        (a.lost == b.lost).then(|| b.place - a.place)
    }

    /// The same, and while the solver had lost its way as fast as just
    /// before and just after.
    fn went_about(&self, from: u32, to: u32) -> Option<Vec3> {
        let speed = |steps: &[Step]| {
            let (first, last) = (steps.first()?, steps.last()?);
            let near = first.frame < to + SPEED_FOR && last.frame + SPEED_FOR > from;
            let took = f64::from(last.frame - first.frame);
            (near && first.lost == last.lost && took > 0.0)
                .then(|| (last.place - first.place) * (1.0 / took))
        };
        self.went(from, to).or_else(|| {
            let until = self.way.partition_point(|step| step.frame <= from);
            let (before, after) = self.way.split_at(until);
            let before = speed(&before[until.saturating_sub(SPEED_OVER)..]);
            let after = speed(&after[..after.len().min(SPEED_OVER)]);
            let mean = match (before, after) {
                (Some(before), Some(after)) => (before + after) * 0.5,
                (before, after) => before.or(after)?,
            };
            Some(mean * f64::from(to - from))
        })
    }

    /// How many metres a unit of the tracker's has been of late, by the way
    /// as either has it, since the tracker last went astray. (It stands still
    /// meanwhile, and the solver goes on: a room begun in quick motion came
    /// out 6 times as large by that, and 22 times.)
    pub fn unit(&self) -> Option<f64> {
        let since = self.trail.partition_point(|step| step.0 <= self.astray);
        let lately = self.trail.len().saturating_sub(LATELY).max(since);
        let lately = &self.trail[lately..];
        let (own, told) = self.lengths(lately);
        (told > 0.1 && own > 1e-3 * told).then_some(told / own)
    }

    /// How long this stretch is as the tracker has it, and as the solver
    /// does, where that can say.
    fn lengths(&self, walk: &[(u32, Vec3)]) -> (f64, f64) {
        let steps = walk.windows(2).filter_map(|two| {
            let told = self.went(two[0].0, two[1].0)?;
            Some(((two[1].1 - two[0].1).norm(), told.norm()))
        });
        steps.fold((0.0, 0.0), |sum, step| (sum.0 + step.0, sum.1 + step.1))
    }

    /// How long the units were at this picture, against `unit`, which they
    /// are now.
    fn size(&self, frame: u32, unit: f64) -> f64 {
        let until = self.way.partition_point(|step| step.frame <= frame);
        let before = self.way[..until].iter().rev().find_map(|step| step.unit);
        let first = || self.way.iter().find_map(|step| step.unit);
        within(before.or_else(first).unwrap_or(unit) / unit)
    }

    /// How the walk is to be laid: `trail`, as the tracker had it before
    /// anything of the map was there, then `mapped`, the map's keyframes and
    /// the camera of the moment. `turn` takes the solver's axes to the
    /// tracker's, and the units are `unit` metres now.
    fn laid(&self, mapped: &[(u32, Vec3)], turn: &Mat3, unit: f64) -> Option<Spread> {
        let since = mapped.first()?.0;
        let unmapped = self.trail.iter().take_while(|step| step.0 < since).count();
        let walk = [&self.trail[..unmapped], mapped].concat();
        let (own, told) = self.lengths(&walk[..unmapped]);
        let early = if own > 1e-6 && told > 0.0 {
            within(told / own)
        } else {
            self.size(since, unit)
        };

        let (mut off, mut most, mut long) = (Vec3::zero(), 0.0_f64, 0.0);
        for two in mapped.windows(2) {
            if let Some(told) = self.went(two[0].0, two[1].0) {
                off = off + two[1].1 - two[0].1 - *turn * told;
                most = most.max(off.norm());
                long += told.norm();
            }
        }
        let slipped = most > OUT * (long + 1.0);

        // The start is the origin, and stays there.
        let mut place = Vec3::zero();
        let mut moves = Vec::new();
        for (k, &(frame, centre)) in walk.iter().enumerate() {
            let size = if k < unmapped {
                early
            } else if slipped {
                self.size(frame, unit)
            } else {
                1.0
            };
            if k > 0 {
                let (was, there) = walk[k - 1];
                let told = if k <= unmapped {
                    self.went_about(was, frame)
                } else if slipped {
                    self.went(was, frame)
                } else {
                    None
                };
                let mut own = (centre - there) * size;
                if k <= unmapped || slipped {
                    // (Its units then were any length.)
                    let far = WALKED * f64::from(frame - was);
                    own = own * (far / own.norm().max(far));
                }
                place = place + told.map_or(own, |told| *turn * told);
            }
            let turn = Mat3::identity();
            let shift = place - centre * size;
            moves.push((frame, Move { turn, size, shift }));
        }
        let off = moves.last()?.1.apply(&mapped.last()?.1) - mapped.last()?.1;
        (off.norm() > OUT_AT_ALL * (told + long + 1.0)).then(|| Spread::of(moves))
    }
}

/// No part of the walk was so much larger or smaller than another.
fn within(size: f64) -> f64 {
    size.clamp(0.05, 20.0)
}

impl Tracker6DoF {
    /// The world has just been put in metres, all of it by the length its
    /// units have now, `unit`. They were not that long all the time: the
    /// walk so far is laid as the solver has it.
    pub(super) fn lay_the_walk_so_far(&mut self, unit: f64) {
        let mut so_far = std::mem::take(&mut self.together.so_far);
        let Some((held, _)) = self.together.solver.pose() else {
            return;
        };
        if so_far.trail.is_empty() || so_far.trail.len() == NOTED {
            return;
        }
        so_far.count_back(&self.together.solver);
        let turn = quaternion_to_mat3(&self.current_pose.rotation) * held.transpose();
        let now = (self.frame_count, pose_position(&self.current_pose));
        let keyframes = self.map.keyframes().iter();
        let mut parts: Vec<u32> = keyframes.clone().map(|k| k.island).collect();
        parts.push(self.island);
        let mut mapped: Vec<(u32, Vec3)> = keyframes
            .map(|k| (k.frame, k.centre))
            .filter(|k| k.0 < now.0)
            .collect();
        mapped.push(now);
        if let Some(spread) = so_far.laid(&mapped, &turn, unit) {
            let early = self.put_down_before(mapped[0].0, &so_far, &spread);
            self.lay_along(&spread, parts);
            for (anchor, place) in early {
                if let Some(anchor) = &mut self.anchors[anchor] {
                    anchor.position = place;
                    anchor.company = Company::none(place);
                }
            }
            let now = spread.at(now.0);
            self.surfaces
                .carried(now.size, &now.shift, self.frame_count);
            for point in &mut self.surface_points {
                point.position = now.apply(&point.position);
            }
        }
    }

    /// What was put down before the picture `since`, in which the map
    /// begins, and where that is when the walk is laid along `spread`: as
    /// the camera saw it then, from where the solver has the camera, and as
    /// far off as the map has it, which was begun in view of it. (The
    /// tracker's own way until then is in units of any length. Laid with that,
    /// a thing put down in the first second was up to 36 times too far
    /// away: it sank through the floor.)
    fn put_down_before(&self, since: u32, so_far: &SoFar, spread: &Spread) -> Vec<(usize, Vec3)> {
        let size = spread.at(since).size;
        let anchors = self.anchors.iter().enumerate();
        let early = anchors.filter_map(|(k, anchor)| {
            let anchor = anchor.as_ref().filter(|anchor| anchor.placed < since)?;
            let (_, camera) = so_far.had(anchor.placed)?;
            let there = spread.at(anchor.placed).apply(&camera);
            Some((k, there + (anchor.position - camera) * size))
        });
        early.collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Put down before there was a map, a thing is as far off as the map has
    /// it, whatever the tracker made of its own way by then.
    #[test]
    fn what_was_put_down_before_the_map_is_as_far_off_as_the_map_has_it() {
        let mut tracker = Tracker6DoF::new(640, 480);
        let mut so_far = SoFar::default();
        for k in 0..=30u32 {
            // It has gone 1 cm by the 10th picture, and it was 10.
            let place = Vec3::new(0.001 * f64::from(k.min(10)), 0.0, 0.0);
            so_far.stood(k, 0.0, Mat3::identity(), place);
        }
        tracker.frame_count = 10;
        let early = Vec3::new(0.01, 0.5, 1.0);
        tracker.place_anchor(early).unwrap();
        tracker.frame_count = 25;
        tracker.place_anchor(early).unwrap();
        let turn = Mat3::identity();
        let shift = Vec3::zero();
        let moved = |size: f64| Move { turn, size, shift };
        let spread = Spread::of(vec![(0, moved(10.0)), (10, moved(10.0)), (20, moved(2.0))]);
        let laid = tracker.put_down_before(20, &so_far, &spread);
        assert_eq!(laid.len(), 1, "what stands on the map goes with it");
        let (which, place) = laid[0];
        assert_eq!(which, 0);
        let expected = Vec3::new(0.1, 1.0, 2.0);
        assert!((place - expected).norm() < 1e-9, "{place:?}");
    }

    /// A tracker that stood still while it was astray says nothing of how
    /// long its units are; walked on from there it does.
    #[test]
    fn a_unit_is_not_read_from_a_way_on_which_the_tracker_went_astray() {
        let mut so_far = SoFar::default();
        for k in 0..80u32 {
            let walked = Vec3::new(0.02 * f64::from(k), 0.0, 0.0);
            so_far.way.push(Step {
                frame: k,
                place: walked,
                unit: None,
                lost: 0,
            });
            // Units of two metres; and lost from the 20th picture to the 39th.
            let place = if k < 40 { 10.0 } else { f64::from(k) * 0.5 };
            if (20..40).contains(&k) {
                so_far.astray(k);
            }
            so_far.stood(k, 0.0, Mat3::identity(), Vec3::new(0.02 * place, 0.0, 0.0));
            match so_far.unit() {
                Some(unit) if k >= 45 => assert!((unit - 2.0).abs() < 1e-6, "{unit} at {k}"),
                Some(unit) => panic!("{unit} at {k}"),
                None => assert!(k < 55, "none at {k}"),
            }
        }
    }
}
