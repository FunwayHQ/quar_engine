//! The camera's bearings: how it is turned, after a stretch through which the
//! pictures could not be followed.
//!
//! Through a brisk turn at few pictures a second the gyroscope has to carry
//! the camera by itself, picture by picture, and two things go wrong there.
//!
//! A picture's time is not known to better than some hundredths of a second
//! on a busy page. At 200 degrees a second that is several degrees at each
//! end of the stretch, and they stay: a phone turned on its side came out of
//! it 1 to 11 degrees askew. But where the phone hardly turns the time does
//! not matter. So the turn is taken once more from the last calm picture
//! before to the first one after, both by the readings alone.
//!
//! And the readings may stop for a moment (a page too busy to hear them, a
//! hand on the screen). With none for 0.15 s of such a turn, at ten pictures
//! a second, the camera was left 43 degrees askew. How it turned meanwhile is
//! asked for once they are back: of the readings, if they only came late, or
//! of the phone's own word on how it is held (`Gyro::turn_over`). Where
//! nothing says, the map is looked for without (`turn_lost`).
//!
//! Where the camera is put right it did not step: what it mapped since it
//! went astray turns about it, and it looks for its place on the map, which
//! is looked for by how it is held and was not found again before.

use super::*;
use crate::tracker::pose_graph::{Move, Spread};

/// The phone hardly turns below this rate (radians a second, 15 degrees).
const CALM: f64 = 0.26;
/// After so long of it (ms) a picture shows a calm moment too, however late
/// its time was told.
const SETTLES: f64 = 100.0;
/// The orientation is left as it is within this (radians, half a degree), or this
/// share of the turn, of what the readings say.
const LEFT_WITHIN: f64 = 0.01;
const LEFT_WITHIN_SHARE: f64 = 0.01;
/// A calm moment longer ago than this (ms) is none to go by.
const TOO_LONG_AGO: f64 = 2000.0;

/// How the camera was held at a picture, whether that was known
/// (`turn_lost`), and which picture came next: what was mapped before that
/// one is where it was seen to be.
#[derive(Debug, Clone, Copy)]
struct Bearing {
    at_ms: f64,
    held: Mat3,
    known: bool,
    next: u32,
}

/// The last good bearing, and what has happened since.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct Bearings {
    last: Option<Bearing>,
    /// The pictures could not be followed since.
    pub(super) astray: bool,
    /// Readings are missing since, and are just now.
    hole: bool,
    silent: bool,
    /// Since when the phone has hardly turned.
    calm_from: Option<f64>,
}

impl Tracker6DoF {
    /// Told of every picture before it is looked at: when the one before it
    /// was taken, how long ago (ms), and how the camera turned since by the
    /// gyroscope, if it says.
    pub(super) fn keep_its_bearings(&mut self, before_ms: f64, gap: f64, turn: Option<&Mat3>) {
        let slowly = |turn: &Mat3| rotation_vector(turn).norm() < CALM * gap / 1000.0;
        let calm =
            turn.is_some_and(slowly) && self.gyro_gap_ms > 0.0 && self.gyro_rate.norm() < CALM;
        let calm_from = self.bearings.calm_from.filter(|_| calm);
        self.bearings.calm_from = calm_from.or(calm.then_some(before_ms));
        let settled = calm_from.is_some_and(|from| before_ms - from >= SETTLES);
        let back = self.bearings.silent && turn.is_some();
        self.bearings.silent = turn.is_none();
        let lost = matches!(self.frame_report.mode, "unmatched" | "restarted");

        if self.bearings.astray && (calm || back) {
            if !self.follows_what_it_knew() {
                self.put_right(before_ms);
            }
            // (Not at the first calm picture: it may still show the end of
            // the turn. Nor where it was found again in a brisk one: it may
            // be lost in the next picture.)
            if settled {
                (self.bearings.astray, self.bearings.hole) = (false, false);
            }
        }
        let goes_astray = turn.is_none() || lost;
        let old = (self.bearings.last).is_none_or(|last| before_ms - last.at_ms > TOO_LONG_AGO);
        if (settled && self.map_tracking) || (goes_astray && old && !self.bearings.astray) {
            self.bearings.last = Some(Bearing {
                at_ms: before_ms,
                held: quaternion_to_mat3(&self.current_pose.rotation),
                known: !self.turn_lost,
                next: self.frame_count,
            });
        }
        self.bearings.astray |= goes_astray;
        self.bearings.hole |= turn.is_none();
    }

    /// Whether the camera is held by points mapped before it went astray.
    /// (Those mapped since are as far askew as it is, and agree with it.)
    fn follows_what_it_knew(&self) -> bool {
        let knew = |track: &&Track| {
            let point = track.map_point.and_then(|id| self.map.get(id));
            point.is_some_and(|point| {
                point.island == self.island
                    && (self.bearings.last).is_some_and(|last| point.placed < last.next)
            })
        };
        self.map_tracking && self.tracks.iter().filter(knew).count() >= mapping::MAP_POINTS_TO_START
    }

    /// Holds the camera as the readings say it was turned since the last
    /// good bearing.
    fn put_right(&mut self, now_ms: f64) {
        let Some(last) = self.bearings.last else {
            return;
        };
        let turn = (self.gyro.turn_between(last.at_ms, now_ms))
            .or_else(|| self.gyro.turn_over(last.at_ms, now_ms));
        let Some(turn) = turn else {
            self.turn_lost |= self.bearings.hole;
            return;
        };
        self.turn_lost = !last.known;
        let truly = last.held.mul(&turn);
        let by = truly.mul(&quaternion_to_mat3(&self.current_pose.rotation).transpose());
        let off = rotation_vector(&by).norm();
        if off <= LEFT_WITHIN.max(LEFT_WITHIN_SHARE * rotation_vector(&turn).norm()) {
            return;
        }
        let at = pose_position(&self.current_pose);
        let shift = at.sub(&by.mul_vec(&at));
        let part = self.island;
        let since = Move {
            turn: by,
            size: 1.0,
            shift,
        };
        let since = Spread::of(vec![(last.next - 1, Move::none()), (last.next, since)]);
        self.map
            .carry_over_along(part, part, &since, |point| point.placed);
        self.carry_anchors_along(part, part, &since);
        self.current_pose.rotation = rotation_matrix_to_quaternion(&truly);
        if self.together.led.is_some() {
            self.lay_the_worlds_together();
        }
        for track in std::mem::take(&mut self.tracks) {
            Self::let_go(&mut self.map, &track, self.frame_count);
        }
    }
}
