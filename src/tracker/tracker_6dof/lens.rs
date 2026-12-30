//! The lens, found by the solver (`window.rs`) and taken over by the tracker.
//!
//! A browser does not say how wide a phone's camera sees, so a page guesses.
//! Told a lens 3% wrong, the tracker let a thing put down slip twice as far
//! within two seconds, and every step came out 3% wrong. The picture and the
//! gyroscope agree on a turn with the right lens only.
//!
//! It is found within two or three seconds of moving about, and taken over
//! only until the world is in metres. What was mapped by then was placed
//! through the wrong lens: as far to the side as it is, and too near or too
//! far. Each point goes to where the right lens has it, seen from where it
//! was last seen; in that picture it stays where it was.
//!
//! The page has to draw through the same lens, so this is done only where it
//! says that it will (`Tracker6DoF::set_finding_the_lens`).

use super::*;
use crate::tracker::window::LENS_LEAST;

/// How far the lens may be from what was told, as a share of it, where a page
/// only guesses it.
const LENS_WITHIN: f64 = 0.05;
/// The solver's word is taken once that may be wrong by no more than
/// this, where the lens is out by more than that, and by a hundredth at the
/// least. (Waiting to be surer, the lens was taken over after things had been
/// put down, and they slipped.)
const LENS_KNOWN: f64 = 0.04;
const LENS_OUT: f64 = 0.01;

/// How far from what was told the lens is looked for, where a page says how
/// far it may be; none if it is not to be looked for.
pub(super) fn looked_for(within: f64) -> Option<f64> {
    (within > 0.0).then(|| within.clamp(LENS_LEAST, LENS_WITHIN))
}

impl Tracker6DoF {
    /// How many times as long as it is taken to be the lens is, once that is
    /// known, and how far that may be wrong (a share).
    fn lens_is_longer(&self) -> Option<(f64, f64)> {
        let (lens, doubt) = self.together.solver.lens();
        let known = doubt < self.lens_within? && doubt <= LENS_KNOWN;
        known.then_some((lens / self.together.lens, doubt))
    }

    /// While the world is not in metres yet: the lens is taken over where it
    /// is out.
    pub(super) fn take_the_lens(&mut self) {
        if !self.metres.wanted() || self.together.lens_settled {
            return;
        }
        if let Some((longer, doubt)) = self.lens_is_longer() {
            if longer.ln().abs() > doubt.max(LENS_OUT) {
                self.see_through(longer);
            }
        }
    }

    /// The world is being put in metres: the lens is what it is found to be
    /// by now, for the tracker and for the solver, and stays that. (Free to
    /// go on looking, the solver made it another 2% longer than the map was
    /// made through. The two pulled at one another from then on, and what
    /// was put down jumped by up to 27 px whenever a place was known again.)
    /// How many times as long it has become.
    pub(super) fn settle_the_lens(&mut self) -> f64 {
        if self.lens_within.is_none() || self.together.lens_settled {
            return 1.0;
        }
        self.together.lens_settled = true;
        let mut by = 1.0;
        if let Some((longer, doubt)) = self.lens_is_longer() {
            self.together.lens_found = Some(doubt);
            self.see_through(longer);
            by = longer;
        }
        self.together.solver.hold_the_lens(self.together.lens);
        by
    }

    /// The lens is so many times as long as it was taken to be.
    fn see_through(&mut self, longer: f64) {
        let now = (
            quaternion_to_mat3(&self.current_pose.rotation),
            pose_position(&self.current_pose),
        );
        let frame_now = self.frame_count;
        let so_far = &self.together.so_far;
        let seen_in = |frame: u32, place: &Vec3| {
            let before = (frame < frame_now).then(|| so_far.had(frame)).flatten();
            let (held, centre) = before.unwrap_or(now);
            let mut there = held.transpose() * (*place - centre);
            if there.z > 0.0 {
                there.z *= longer;
            }
            centre + held * there
        };
        self.map.seen_through(longer, |point| {
            let last = if point.tracked {
                frame_now
            } else {
                point.last_seen
            };
            seen_in(last, &point.position)
        });
        for anchor in self.anchors.iter_mut().flatten() {
            let placed = anchor.placed;
            anchor.moved(|place| seen_in(placed, place));
            anchor.seen.seen_through(longer);
        }
        for point in &mut self.surface_points {
            point.position = seen_in(frame_now, &point.position);
        }
        let ahead = now.0 * Vec3::new(0.0, 0.0, (longer - 1.0) * self.scene_depth_lately);
        self.surfaces.carried(1.0, &ahead, frame_now);
        for seen in self.tracks.iter_mut().flat_map(|t| t.sightings_mut()) {
            seen.at = Vec2::new(seen.at.x / longer, seen.at.y / longer);
        }
        self.scene_depth_lately *= longer;
        self.followed = None;
        self.camera.fx *= longer;
        self.camera.fy *= longer;
        self.together.lens *= longer;
        // The map's distances are others now than the solver knew.
        self.together.solver.forget_ratios();
    }
}
