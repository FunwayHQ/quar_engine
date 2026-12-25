//! What is mapped after the map has dropped out of view is not as large as
//! what was mapped before, and is put right along the walk.
//!
//! A quick swing of the phone smears a few pictures, and the points of the
//! map are gone from the view for a moment. The way goes on by the
//! accelerometer's reckoning meanwhile (`metres.rs`), and new points are
//! placed by it. That reckoning is good to some millimetres, and close to a
//! thing a point can be placed from a way of not much more than that: on a
//! recording from a phone carried round a small figure the new map came out
//! at half the size, from 5 to 15 mm. The tracker then stands on those
//! points, and every step is half as long as it was.
//!
//! So for the first moments (`WAITS_AT_MOST`) a point is placed by a
//! reckoned way only where that is `LONG_ENOUGH` against how far off it may
//! be. Once the pose rests on such
//! points, the size of a unit is in doubt by just that share
//! (`stand_on_what_was_reckoned`), and the accelerometer has it again
//! within a second or two. And what it finds then goes for what was mapped
//! since, not for what was mapped before: each keyframe remembers how much
//! of a change found now goes for its time (`Keyframe::share`), and the
//! walk is made larger step by step by that (`spread_the_slip`). What was
//! put down before the slip comes back to where it was; put right about the
//! camera of the moment instead, as it used to be, it was carried along
//! with the camera at every correction.

use super::super::pose_graph::grown;
use super::*;

/// A point is placed by the way as it was reckoned once that is off by no
/// more than this share of its length. (Asked for 0.4, a turn on the spot,
/// which goes no way at all, was left without a map for too long, and a door
/// in `tests/door_ground_truth.rs` was 31 px off instead of 4.)
pub(super) const LONG_ENOUGH: f64 = 0.7;

/// And after so many frames without a map by any way at all. (Without an
/// end to it a phone slid past a desk 13 cm away, on a recording, went for
/// 50 frames by two pictures alone, and leapt by 60 px once it knew the desk
/// again.)
pub(super) const WAITS_AT_MOST: u32 = 10;

/// A unit is doubted by no more than this share.
const MOST_DOUBT: f64 = 0.3;

impl Tracker6DoF {
    /// The map has just dropped out of view, or is back in it. Where it is
    /// back by points that were placed by the way as it was reckoned
    /// meanwhile, a unit is as long as that way was right.
    pub(super) fn stand_on_what_was_reckoned(
        &mut self,
        tracks: &[Track],
        last: &Pose3D,
        was_on_the_map: bool,
    ) {
        if !self.map_tracking {
            if was_on_the_map {
                // What is mapped from here on is of another size than what
                // was mapped until the frame before.
                self.off_the_map_since = self.frame_count;
                for (frame, pose) in [
                    (self.frame_count.saturating_sub(1), *last),
                    (self.frame_count, self.current_pose),
                ] {
                    self.map
                        .mark_the_walk(frame, pose_position(&pose), self.island);
                }
            }
            return;
        }
        let reckoned = std::mem::take(&mut self.placed_by_reckoning);
        if reckoned.is_empty() || self.relocalized || self.rejoined {
            return;
        }
        let (mut doubt, mut points) = (0.0, 0);
        for id in tracks
            .iter()
            .filter(|track| track.map_misses == 0)
            .filter_map(|track| track.map_point)
        {
            let off = reckoned.iter().find(|(point, _)| *point == id);
            doubt += off.map_or(0.0, |(_, off)| off.min(MOST_DOUBT).powi(2));
            points += 1;
        }
        if points > 0 {
            let before = self.metres.slips((doubt / points as f64).sqrt());
            self.map.share_less(before, self.off_the_map_since);
        }
    }

    /// The world has come away from metres since it was put in them: make
    /// it `factor` times larger where that was mapped, along the walk. Each
    /// keyframe takes the share of it that goes for its time, and every step
    /// from one to the next is made as much longer; the points go with the
    /// keyframe they were last seen by (what is in view now with the camera,
    /// so that nothing moves in the picture), and what is anchored with the
    /// one it was put down by: it glides to its place (`easing.rs`), and
    /// keeps its size, which is in metres.
    pub(super) fn spread_the_slip(&mut self, factor: f64) {
        let keyframes = self.map.keyframes();
        // (Before a break in the walk nobody knows how far it is to there.)
        let first = keyframes.iter().rposition(|k| !k.joined).unwrap_or(0);
        let walk = &keyframes[first..];
        let chain: Vec<(u32, Vec3, f64)> = walk
            .iter()
            .map(|k| (k.frame, k.centre, factor.powf(k.share)))
            .collect();
        let mut parts: Vec<u32> = walk.iter().map(|k| k.island).collect();
        parts.sort_unstable();
        parts.dedup();
        let Some(spread) = grown(&chain) else {
            return;
        };
        self.metres.rescaled(factor);
        for &part in &parts {
            self.map
                .carry_over_along(part, part, &spread, |point| point.last_seen);
            for anchor in self.anchors.iter_mut().flatten() {
                if anchor.island == part {
                    anchor.position = spread.at(anchor.placed).apply(&anchor.position);
                }
            }
        }
        for first in self.tracks.iter_mut().filter_map(|t| t.first_seen.as_mut()) {
            first.centre = spread.at(first.frame).apply(&first.centre);
        }
        let now = spread.at(self.frame_count);
        for pose in [
            &mut self.current_pose,
            &mut self.keyframe_pose,
            &mut self.shown_pose,
        ] {
            let centre = now.apply(&pose_position(pose));
            pose.translation = [centre.x as f32, centre.y as f32, centre.z as f32];
        }
        self.scene_depth_lately *= factor;
        self.recent_step *= factor;
        // The smoother would take the change for a leap and glide after it.
        self.smoother.reset();
        if let Some(followed) = &mut self.followed {
            followed.resized = true;
        }
    }
}
