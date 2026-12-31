//! The map's upkeep, as part of the 6DoF tracker: taking the pose from the
//! mapped points, finding lost points again, and placing new ones.

use super::keyframe::RelativeMotion;
use super::*;
use crate::features::{strongest_first, KeyPoint};
use crate::tracker::describe::{upright_turn, Describer};
use crate::tracker::pose_graph::{spread, Move};

/// Map points are kept if their depth lies within these multiples of the
/// assumed scene depth.
pub(super) const MAP_POINT_MIN_DEPTH: f64 = 0.05;
pub(super) const MAP_POINT_MAX_DEPTH: f64 = 15.0;

/// A mapped point's place counts as well known once its sight lines stood
/// this far apart when it was placed, in radians (3 degrees, twice what it
/// takes to place one at all).
pub(super) const SETTLED_PARALLAX: f64 = 0.05236;

/// A mapped point pulls on the pose in full once its sight lines stood this
/// far apart when it was placed, in radians (5 degrees), in proportion below
/// that, and never by less than `LEAST_TRUST` of the full pull. On
/// recordings, points placed at under 3 degrees lay two to four times
/// further from the surface they belong to than points placed at over 5.
pub(super) const WELL_PLACED_PARALLAX: f64 = 0.0873;
pub(super) const LEAST_TRUST: f64 = 0.2;

/// A track is placed in the map once its two sight lines (from where it was
/// first seen, and from here) are at least this far apart in direction, in
/// radians (1.5 degrees). Less than that and the place where they cross is
/// too uncertain in depth to steer by.
pub(super) const PLACING_PARALLAX: f64 = 0.02618;

/// The two sight lines of a track being placed may miss each other by at
/// most this, in pixels as seen from either view.
pub(super) const PLACING_GAP_PX: f64 = 2.0;

/// A mapped point is placed afresh once its sight lines have opened this
/// many times wider than when it was last placed: its distance can then be
/// told that much better.
pub(super) const REPLACING_GAIN: f64 = 1.6;

/// The pose is taken from the map once at least this many mapped points are
/// being followed and fit; once it is, it goes on being taken from the map
/// down to the second figure. (Two figures, so that the tracker does not
/// flit between its two ways of working.)
pub(super) const MAP_POINTS_TO_START: usize = 12;
pub(super) const MAP_POINTS_TO_KEEP: usize = 8;

/// With the gyroscope in use, this many mapped points fitting one pose are
/// taken at their word even when more of the mapped points in view do not
/// fit it.
pub(super) const MAP_POINTS_THAT_SUFFICE: usize = 20;

/// A mapped point counts as fitting the pose if it falls within this many
/// pixels of where it is seen.
pub(super) const MAP_FIT_PX: f64 = 3.0;

/// A track that fails to fit its map point this many frames running is cut
/// loose from it, and the point removed: one of them is wrong.
pub(super) const MAX_MAP_MISSES: u8 = 3;

/// Most points kept in the map. Points being followed are never dropped;
/// beyond this, the ones not seen for longest are. Followed through a turn
/// round with the gyroscope's lead (`GYRO_LEAD_PX`), the picture is mapped
/// as it sweeps past: in simulated halls walked through and turned round in
/// twice in 24 s (`door_ground_truth.rs`), the map came to 1400 to 1610
/// points, and with room for 1500 the points of the first view went before
/// its holder came back to them, and the drift of the way back stayed: with
/// footfalls at thirty frames a second, the door stood at the start was
/// 4.3 to 25.9 px off at the end, and 0.1 to 1.0 with room for 3000.
pub(super) const MAX_MAP_POINTS: usize = 3000;

/// Mapped points that are no longer followed are looked for again this
/// often (frames).
pub(super) const REFIND_INTERVAL: u32 = 3;

/// A lost map point is looked for within this fraction of the frame's longer
/// side of where the current pose says it should appear.
pub(super) const REFIND_REACH: f64 = 0.03;

/// After the picture was lost and tracking began again, the pose is only as
/// good as a guess, so the map is searched this much further afield, on
/// every frame, until the pose rests on it again.
pub(super) const REFIND_REACH_AFTER_LOSS: f64 = 0.12;

/// Parts of the map with how many points each has, most first (and of as
/// many, the older part).
pub(super) fn most_first(parts: &mut [(u32, usize)]) {
    order::sort_by(parts, |&(island, _)| f64::from(island));
    order::sort_by(parts, |&(_, count)| -(count as f64));
}

/// After this many frames running in which the pose could not be taken from
/// the map (a third of a second), it may have come away from it: see
/// `Tracker6DoF::adrift`.
pub(super) const ADRIFT_AFTER: u32 = 10;

/// The map is looked for anywhere in the picture this often (frames), when
/// it may be far from where the pose has it: after a swing of the arm that
/// smeared the picture nothing says how far the camera travelled, and what
/// it had mapped can be a third of the picture away from where it is
/// expected; and after a long walk the pose may have drifted from what was
/// mapped before it (a walk round a room, back to where it began). A look
/// that finds nothing costs as much as one that does (the
/// picture is searched for its corners: three or four milliseconds), so
/// after each such look the next is put off twice as long, up to
/// `ELSEWHERE_LONGEST`; when a part of the map begins (a swing, a pose
/// come adrift) or a look succeeds, it is back to this.
pub(super) const ELSEWHERE_INTERVAL: u32 = 6;
pub(super) const ELSEWHERE_LONGEST: u32 = 24;

/// Looking elsewhere, at most `ELSEWHERE_MOST` lost points are looked for,
/// those expected nearest the middle of the picture first; they may be
/// expected up to `ELSEWHERE_MARGIN` of the frame outside it. Of them,
/// `ELSEWHERE_VOTERS` (taken evenly from all) are compared with the
/// `ELSEWHERE_CORNERS` strongest corners of the picture, one to a square of
/// `ELSEWHERE_CORNER_CELL` pixels. Each find says what step of the camera
/// to the side would account for it; if at least `ELSEWHERE_VOTES` say the
/// same step (to within `ELSEWHERE_TOGETHER` of the scene distance), a step
/// that may also go forward or back is fitted to them, every find it
/// explains as well is taken in, and it is fitted again, up to
/// `ELSEWHERE_STEP_ROUNDS` times (`ELSEWHERE_STEP_STEADY` keeps the step
/// forward near none while the finds are close together in the picture).
/// The camera's place is then fitted to the finds and tried out: every one
/// of the lost points is looked for among the corners within
/// `ELSEWHERE_WINDOW_PX` of where it would be seen from there, and the place
/// stands if at least as many are found as a pose can be taken from, and at
/// least one in `ELSEWHERE_SHARE` of those that should be in view. Of the
/// points found, at most `ELSEWHERE_NEW` that no followed point sits on are
/// given one.
pub(super) const ELSEWHERE_MOST: usize = 200;
pub(super) const ELSEWHERE_MARGIN: f64 = 0.6;
pub(super) const ELSEWHERE_VOTERS: usize = 60;
pub(super) const ELSEWHERE_CORNERS: usize = 600;
pub(super) const ELSEWHERE_CORNER_CELL: u32 = 4;
pub(super) const ELSEWHERE_VOTES: usize = 4;
pub(super) const ELSEWHERE_TOGETHER: f64 = 0.05;
pub(super) const ELSEWHERE_WINDOW_PX: i64 = 6;
pub(super) const ELSEWHERE_SHARE: usize = 4;
pub(super) const ELSEWHERE_NEW: usize = 60;
pub(super) const ELSEWHERE_STEP_ROUNDS: usize = 4;
pub(super) const ELSEWHERE_STEP_STEADY: f64 = 0.002;

/// When a part of the map is carried over into another, how many times
/// larger the one has the scene than the other is told by pairs of followed
/// points, one of each part, within `SIZE_PAIR_PX` of each other in the
/// picture (`Tracker6DoF::size_of_another_part`). It takes `SIZE_PAIRS`
/// pairs; the middle of their ratios is taken if it stands clear of 1 by
/// `SIZE_SURE` times how far the middle of so many could be out, and lies
/// between `SIZE_LEAST` and its inverse. Otherwise the part is carried over
/// at its own scale. (In the walks round a simulated room the middle half of
/// the ratios lay within 1.5% of their middle, on 18 to 48 pairs; on a rough
/// walk with jolts of 3 degrees, a middle of 1.055 on 15 pairs was 1.6 times
/// that from 1, and was not taken.)
pub(super) const SIZE_PAIR_PX: f32 = 48.0;
pub(super) const SIZE_PAIRS: usize = 12;
pub(super) const SIZE_SURE: f64 = 3.0;
pub(super) const SIZE_LEAST: f64 = 0.5;

/// A map point that had not been seen for this many frames when a followed
/// point took it up again has come back from out of view. For as long
/// again (`PATIENCE_WITH_ANOTHER_PART`) it is not let go for failing to
/// fit the pose: it may be the pose that is out (`heed_what_came_back`).
pub(super) const LONG_UNSEEN: u32 = 45;

/// A followed point with a place in the map is held to that point's looks.
/// It is looked at whenever the picture is sharp, which it is taken to be
/// when it has moved no more than `SHARP_WITHIN_PX` since the frame before.
/// If it looks less like its map point by `LOOKS_DROP` than at the last
/// such look, no more than `LOOKS_HOLD` frames ago, it has slipped: the
/// point is looked for within `RESEAT_PX` of it, and counts as found where
/// the picture looks nearly as much like it as before (within
/// `LOOKS_GIVE`).
pub(super) const SHARP_WITHIN_PX: f64 = 2.0;
pub(super) const LOOKS_DROP: f64 = 0.25;
pub(super) const LOOKS_HOLD: u32 = 10;
pub(super) const RESEAT_PX: i64 = 8;
pub(super) const LOOKS_GIVE: f64 = 0.1;

/// If at least `LOOKS_MANY` followed points, and more than a quarter of
/// those looked at, seem to have slipped in one frame, the picture itself
/// is doubted first: if it shows less than `DULLED` of the fine detail
/// (`fine_detail`) that it had at the last look, across or down, it is
/// taken to be blurred, and nothing is done about any of them. Otherwise
/// that many have slipped (a jolt), and those whose map points are not to
/// be found near them are parted from them. Fewer than that are not parted.
pub(super) const LOOKS_MANY: usize = 5;
pub(super) const DULLED: f64 = 0.75;

/// How much fine detail a picture shows: the mean difference between
/// neighbouring pixels, across and down, sampled every fourth pixel each
/// way. A picture that is out of focus, or smeared along one of the two,
/// shows less of it.
pub(super) fn fine_detail(gray: &GrayImage) -> (f64, f64) {
    let (w, h) = (gray.width as usize, gray.height as usize);
    let (mut across, mut down, mut n) = (0u64, 0u64, 0u64);
    for y in (0..h.saturating_sub(1)).step_by(4) {
        for x in (0..w.saturating_sub(1)).step_by(4) {
            let here = gray.data[y * w + x] as i32;
            across += (gray.data[y * w + x + 1] as i32 - here).unsigned_abs() as u64;
            down += (gray.data[(y + 1) * w + x] as i32 - here).unsigned_abs() as u64;
            n += 1;
        }
    }
    let n = n.max(1) as f64;
    (across as f64 / n, down as f64 / n)
}

/// A followed point that sits on a point of another part of the map waits
/// this many frames (a second and a half) for enough of its fellows to be
/// found for the two parts to be put together, and is then let go again.
pub(super) const PATIENCE_WITH_ANOTHER_PART: u8 = 45;

/// A pose taken from the map that is further than this from the estimate it
/// started from (a fraction of the scene distance, or radians) is a pose
/// found again, not a pose refined: what was noted on the way there is
/// thrown out.
pub(super) const FOUND_AGAIN_MOVE: f64 = 0.03;
pub(super) const FOUND_AGAIN_TURN: f64 = 0.01;

/// It is taken to be found where a followed point looks like it: the patch
/// of picture kept with the map point correlates this well with the picture
/// at the followed point (or within two pixels of it), and no other
/// candidate comes close.
pub(super) const REFIND_LIKENESS: f64 = 0.85;
pub(super) const REFIND_MARGIN: f64 = 0.08;

/// Two lost points that should appear within this many pixels of one
/// another are one place for this purpose (a corner that was lost and
/// picked up again is mapped again, a little beside itself): a followed
/// point that looks like both is not in doubt about where it is.
pub(super) const SAME_SPOT_PX: f64 = 2.5;

/// At most this many lost points are looked for at a time, the most
/// recently seen first.
pub(super) const REFIND_MOST: usize = 400;

/// The mapped points must cover this share of the frame each way for a pose
/// to be taken from them at all.
pub(super) const MAP_SPREAD_FOR_POSE: f64 = 0.25;

/// With this many mapped points in view, covering this share of the frame
/// each way, the points know the camera's orientation better than two views
/// of unplaced points do: without a gyroscope the orientation is then held
/// to the keyframe's estimate only loosely (`PICTURE_ROTATION_SIGMA`, in
/// radians: a degree and a half). Fewer points, or points in a clump, would
/// trade a turn for a step if left to, and are held to it firmly.
pub(super) const MAP_POINTS_THAT_KNOW: usize = 30;
pub(super) const MAP_SPREAD_THAT_KNOWS: f64 = 0.5;
pub(super) const PICTURE_ROTATION_SIGMA: f64 = 0.026;

/// The corners of a picture sorted into squares, for finding those near a
/// spot without going through all of them.
pub(super) struct CornerSquares {
    side: usize,
    across: usize,
    down: usize,
    squares: Vec<Vec<(i64, i64)>>,
}

impl CornerSquares {
    pub(super) fn new(corners: &[KeyPoint], width: usize, height: usize) -> Self {
        let side = 2 * ELSEWHERE_WINDOW_PX as usize;
        let (across, down) = (width.div_ceil(side).max(1), height.div_ceil(side).max(1));
        let mut squares: Vec<Vec<(i64, i64)>> = vec![Vec::new(); across * down];
        for corner in corners {
            let cell = (corner.y as usize / side).min(down - 1) * across
                + (corner.x as usize / side).min(across - 1);
            squares[cell].push((corner.x as i64, corner.y as i64));
        }
        Self {
            side,
            across,
            down,
            squares,
        }
    }

    /// The corners within `reach` pixels each way of (`x`, `y`).
    pub(super) fn near(&self, x: i64, y: i64, reach: i64) -> impl Iterator<Item = (i64, i64)> + '_ {
        let cells = |from: i64, most: usize| {
            let first = ((from - reach).max(0) as usize / self.side).min(most - 1);
            let last = ((from + reach).max(0) as usize / self.side).min(most - 1);
            first..=last
        };
        let (rows, cols) = (cells(y, self.down), cells(x, self.across));
        rows.flat_map(move |row| cols.clone().map(move |col| row * self.across + col))
            .flat_map(move |cell| self.squares[cell].iter().copied())
            .filter(move |&(cx, cy)| (cx - x).abs() <= reach && (cy - y).abs() <= reach)
    }
}

impl Tracker6DoF {
    /// A track is being given up: its place in the map, if it has one,
    /// stays, marked as no longer followed.
    pub(super) fn let_go(map: &mut Map, track: &Track, frame: u32) {
        if let Some(point) = track.map_point.and_then(|id| map.get_mut(id)) {
            point.tracked = false;
            point.last_seen = frame;
        }
    }

    /// Work out the pose from where the mapped points among `tracks` are
    /// seen, starting from the pose already estimated for this frame, and
    /// take it if enough of them agree. Returns whether it was taken.
    ///
    /// `last` is the pose of the frame before, and `was_on_the_map` whether
    /// that was taken from the map. If it was, and there is no gyroscope,
    /// the search is made from there as well: two views of a flat or distant
    /// scene can be read in more than one way, and the estimate from the
    /// keyframe is sometimes the wrong reading, a long way from where the
    /// camera is. And a pose that would have the camera leap from where it
    /// was a frame ago is not taken (unless the picture had been lost, when
    /// finding the map again is exactly such a leap).
    pub(super) fn take_pose_from_map(
        &mut self,
        tracks: &mut [Track],
        last: &Pose3D,
        was_on_the_map: bool,
    ) -> bool {
        // Points that were out of view for a while may be back, and say
        // that the pose has drifted since they were last seen.
        self.heed_what_came_back(tracks);
        // Another part of the map may have come into view. If it is an
        // older one and enough of it is seen, the pose is taken from it.
        if self.meet_another_part(tracks) {
            return true;
        }
        let mut which = Vec::new();
        let mut world = Vec::new();
        let mut seen = Vec::new();
        let mut trust = Vec::new();
        for (index, track) in tracks.iter().enumerate() {
            if let Some(point) = track
                .map_point
                .and_then(|id| self.map.get(id))
                .filter(|point| point.island == self.island)
            {
                which.push(index);
                world.push(point.position);
                // A point placed from two views close together is only
                // roughly placed, and pulls on the pose that much less.
                trust.push((point.opened / WELL_PLACED_PARALLAX).clamp(LEAST_TRUST, 1.0));
                seen.push(
                    self.camera
                        .normalize_point(track.point.x as f64, track.point.y as f64),
                );
            }
        }
        let needed = if self.map_tracking {
            MAP_POINTS_TO_KEEP
        } else {
            MAP_POINTS_TO_START
        };
        if which.len() < needed || !self.spread_over_the_frame(&seen, MAP_SPREAD_FOR_POSE) {
            return false;
        }

        let start_rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let start_centre = pose_position(&self.current_pose);
        // The orientation is held close to what is already known of it: the
        // gyroscope's word where there is one, otherwise the estimate from
        // the keyframe, which rests on every track and not only the mapped
        // ones. A handful of mapped points, perhaps all on one side of the
        // frame or all at one distance, can say where the camera is but
        // would trade a turn for a sideways move if left to.
        let by_gyro = self.gyro_since_keyframe.is_some();
        let points_know = which.len() >= MAP_POINTS_THAT_KNOW
            && self.spread_over_the_frame(&seen, MAP_SPREAD_THAT_KNOWS);
        let prior = RotationPrior {
            rotation: match self.gyro_since_keyframe {
                Some(turn) => quaternion_to_mat3(&self.keyframe_pose.rotation).mul(&turn),
                None => start_rotation,
            },
            sigma: if by_gyro {
                // (The gyroscope keeps the orientation through a loss too.)
                GYRO_ROTATION_SIGMA
            } else if self.finding_the_map {
                // After a loss the orientation is itself in doubt.
                ROTATION_SIGMA_AFTER_LOSS
            } else if points_know {
                PICTURE_ROTATION_SIGMA
            } else {
                KEYFRAME_ROTATION_SIGMA
            },
        };
        let noise = MATCH_NOISE_PX / self.camera.fx;
        let fits_within = MAP_FIT_PX / self.camera.fx;
        let mut fit = pose_from_map(
            &world,
            &seen,
            Some(&trust),
            &start_rotation,
            &start_centre,
            Some(&prior),
            noise,
            fits_within,
        );
        // Where the search began, for judging how far the answer is from it.
        let mut began = (start_rotation, start_centre);
        if let (false, true) = (by_gyro, was_on_the_map) {
            let previous = last;
            let from = (
                quaternion_to_mat3(&previous.rotation),
                pose_position(previous),
            );
            let other = pose_from_map(
                &world,
                &seen,
                Some(&trust),
                &from.0,
                &from.1,
                Some(&prior),
                noise,
                fits_within,
            );
            // The same points under the same prior: the search that ends
            // lower has found the better pose.
            let better = match (&fit, &other) {
                (Some(fit), Some(other)) => other.misfit < fit.misfit,
                (None, Some(_)) => true,
                _ => false,
            };
            if better {
                fit = other;
                began = from;
            }
        }
        let Some(fit) = fit else {
            return false;
        };
        // Most of the mapped points must agree, and the answer must be near
        // where the search started: a pose far from the estimate it began
        // with is more likely a map gone wrong than a camera that jumped.
        let moved = fit.centre.sub(&began.1).norm();
        let turned = rotation_vector(&began.0.transpose().mul(&fit.rotation)).norm();
        let leapt =
            !self.adrift() && fit.centre.sub(&pose_position(last)).norm() > self.farthest_step();
        // (Half of them, or with the gyroscope holding the orientation a
        // good number of them: in a picture smeared by fast travel many
        // followed points slip along the smear, each by its own amount, and
        // the ones that stay true are then a minority that still agree on
        // one place for the camera, which no other set of them does.)
        let enough_agree =
            fit.fitting * 2 >= which.len() || (by_gyro && fit.fitting >= MAP_POINTS_THAT_SUFFICE);
        if fit.fitting < needed
            || !enough_agree
            || moved > 0.5 * self.scale as f64
            || turned > 0.14
            || leapt
        {
            return false;
        }

        self.current_pose.rotation = rotation_matrix_to_quaternion(&fit.rotation);
        self.current_pose.translation = [
            fit.centre.x as f32,
            fit.centre.y as f32,
            fit.centre.z as f32,
        ];
        self.frame_report.map_points = fit.fitting as u32;

        // A track that keeps missing its map point is cut loose from it.
        for (&index, &fits) in which.iter().zip(fit.fits.iter()) {
            let track = &mut tracks[index];
            if fits {
                track.map_misses = 0;
            } else {
                track.map_misses = track.map_misses.saturating_add(1);
                // A point that has just come back from out of view is given
                // time: if it does not fit, the pose may be what is out.
                let came_back = track
                    .returned
                    .filter(|(of, ..)| track.map_point == Some(*of));
                let patience = if came_back.is_some() {
                    PATIENCE_WITH_ANOTHER_PART
                } else {
                    MAX_MAP_MISSES
                };
                if track.map_misses >= patience {
                    if let Some(id) = track.map_point.take() {
                        if track.placed_at > 0.0 {
                            // This track placed the point, and it is wrong.
                            self.map.remove(id);
                        } else if let Some(point) = self.map.get_mut(id) {
                            // The track had taken over a point mapped
                            // earlier and was not that point after all.
                            point.tracked = false;
                            if let Some((_, unseen_since, _)) = came_back {
                                // (It is as long unseen as it was.)
                                point.last_seen = unseen_since;
                            }
                        }
                    }
                    track.map_misses = 0;
                    track.forget_sightings();
                    track.placed_at = 0.0;
                    track.returned = None;
                }
            }
        }
        true
    }

    /// Heed the points that have come back from out of view.
    ///
    /// While the camera looks elsewhere the pose rests on what is mapped as
    /// it goes, each point placed from a pose that rests on the points
    /// before it, and whatever goes wrong on the way (a footfall that
    /// smears the picture) is built into everything mapped after it. The
    /// tracker has no reason to think itself adrift: it is on its map all
    /// the time. When the camera turns back, the points it left behind are
    /// found again where the drifted pose expects them, give or take, and
    /// do not fit: they say the camera is somewhere a little different. And
    /// they are right, but the points mapped on the way are more, and the
    /// pose fitted to all of them together goes with the many. What had
    /// been hung on the wall then stays beside its place for good.
    ///
    /// So when enough points that were long out of view are back, the pose
    /// is fitted to them alone. If they agree on one, and the points mapped
    /// since they were last seen do not fit it, those are made a part of
    /// the map of their own, with what was anchored since, and the tracker
    /// stands on that part. The points that came back are then points of an
    /// older part in view, and the two are put together in the usual way
    /// (`meet_another_part`): the pose is taken from the older, and the
    /// younger is carried over by the difference. What was placed on the
    /// way moves with the points around it.
    fn heed_what_came_back(&mut self, tracks: &mut [Track]) {
        let frame = self.frame_count;
        let (mut world, mut seen, mut trust) = (Vec::new(), Vec::new(), Vec::new());
        // The frame in which the last of them was lost from view.
        let mut since = 0;
        for track in tracks.iter() {
            let Some((of, unseen_since, taken_up)) = track.returned else {
                continue;
            };
            if track.map_point != Some(of) || frame - taken_up > PATIENCE_WITH_ANOTHER_PART as u32 {
                continue;
            }
            let Some(point) = self.map.get(of).filter(|point| point.island == self.island) else {
                continue;
            };
            world.push(point.position);
            trust.push((point.opened / WELL_PLACED_PARALLAX).clamp(LEAST_TRUST, 1.0));
            seen.push(
                self.camera
                    .normalize_point(track.point.x as f64, track.point.y as f64),
            );
            since = since.max(unseen_since);
        }
        if world.len() < MAP_POINTS_TO_START {
            return;
        }
        let Some(fit) = self.pose_by_another_part(&world, &seen, &trust) else {
            return;
        };

        // The followed points that were mapped since: do they fit the pose
        // the old ones give?
        let to_camera = fit.rotation.transpose();
        let within = MAP_FIT_PX / self.camera.fx;
        let (mut mapped_since, mut fitting) = (0, 0);
        for track in tracks.iter() {
            let Some(point) = track
                .map_point
                .and_then(|id| self.map.get(id))
                .filter(|point| point.island == self.island && point.born > since)
            else {
                continue;
            };
            mapped_since += 1;
            let p = to_camera.mul_vec(&point.position.sub(&fit.centre));
            let at = self
                .camera
                .normalize_point(track.point.x as f64, track.point.y as f64);
            if p.z > 0.0 && (p.x / p.z - at.x).hypot(p.y / p.z - at.y) <= within {
                fitting += 1;
            }
        }
        if mapped_since == 0 || fitting * 2 >= mapped_since {
            return;
        }

        self.part_from(since);
    }

    /// Make a part of the map of its own of what was mapped, and anchored,
    /// since the frame `since`, and stand on it. Returns the part that was
    /// stood on until now, or `None` if nothing was mapped since.
    pub(super) fn part_from(&mut self, since: u32) -> Option<u32> {
        let (older, younger) = (self.island, self.next_island);
        if self.map.part_off(older, since, younger) == 0 {
            return None;
        }
        self.part_anchors_off(older, since, younger);
        self.next_island += 1;
        self.island = younger;
        Some(older)
    }

    /// See whether the followed points that sit on another part of the map
    /// are enough to say where the camera is by that part's reckoning, and
    /// if so put the two parts together. The older part is taken at its
    /// word: what was placed while standing on it must stay where it is.
    ///
    /// If the other part is the older, the pose is taken from it, and what
    /// has been mapped on the tracker's own part is carried over into it by
    /// the move from the old pose to the new one; returns `true`. If the
    /// other part is the younger, it is carried over into the tracker's own
    /// and the pose stays; returns `false`, as it does when nothing comes
    /// of it.
    fn meet_another_part(&mut self, tracks: &mut [Track]) -> bool {
        // The other parts with followed points on them, the one with the
        // most first (an older one first among equals).
        let mut parts: Vec<(u32, usize)> = Vec::new();
        for track in tracks.iter() {
            let Some(point) = track.map_point.and_then(|id| self.map.get(id)) else {
                continue;
            };
            if point.island == self.island || Some(point.island) == self.left_in_the_turn {
                continue;
            }
            match parts.iter_mut().find(|(island, _)| *island == point.island) {
                Some(entry) => entry.1 += 1,
                None => parts.push((point.island, 1)),
            }
        }
        if parts.is_empty() {
            return false;
        }
        most_first(&mut parts);

        // The first of them that says where the camera is.
        let mut joined = None;
        for &(other, _) in &parts {
            let mut which = Vec::new();
            let mut world = Vec::new();
            let mut seen = Vec::new();
            let mut trust = Vec::new();
            for (index, track) in tracks.iter().enumerate() {
                if let Some(point) = track
                    .map_point
                    .and_then(|id| self.map.get(id))
                    .filter(|point| point.island == other)
                {
                    which.push(index);
                    world.push(point.position);
                    trust.push((point.opened / WELL_PLACED_PARALLAX).clamp(LEAST_TRUST, 1.0));
                    seen.push(
                        self.camera
                            .normalize_point(track.point.x as f64, track.point.y as f64),
                    );
                }
            }
            if let Some(fit) = self.pose_by_another_part(&world, &seen, &trust) {
                joined = Some((other, which, fit));
                break;
            }
        }
        let Some((other, which, fit)) = joined else {
            // Not enough of any yet, or not where its points say. They wait
            // a while for more of their fellows, and are then let go.
            for track in tracks.iter_mut() {
                let apart = track
                    .map_point
                    .and_then(|id| self.map.get(id))
                    .is_some_and(|point| point.island != self.island);
                if !apart {
                    continue;
                }
                track.map_misses = track.map_misses.saturating_add(1);
                if track.map_misses >= PATIENCE_WITH_ANOTHER_PART {
                    if let Some(point) = track.map_point.take().and_then(|id| self.map.get_mut(id))
                    {
                        point.tracked = false;
                    }
                    track.map_misses = 0;
                    track.forget_sightings();
                    track.placed_at = 0.0;
                }
            }
            return false;
        };
        // How many times larger the other part has the scene.
        let here = (
            quaternion_to_mat3(&self.current_pose.rotation),
            pose_position(&self.current_pose),
        );
        let size = self.size_of_another_part(
            tracks,
            which
                .iter()
                .zip(fit.fits.iter())
                .filter(|(_, fits)| **fits)
                .map(|(index, _)| *index),
            &here,
            &(fit.rotation, fit.centre),
        );
        self.join_parts(tracks, other, &which, fit, size)
    }

    /// Put the part `other` of the map and the tracker's own together, the
    /// followed points `which` sitting on the other and the camera standing
    /// at `fit` by its reckoning (`MapFit::fits`: which of them agree), which
    /// seems to have the scene `size` times larger. See `meet_another_part`.
    pub(super) fn join_parts(
        &mut self,
        tracks: &mut [Track],
        other: u32,
        which: &[usize],
        fit: MapFit,
        size: f64,
    ) -> bool {
        let here = (
            quaternion_to_mat3(&self.current_pose.rotation),
            pose_position(&self.current_pose),
        );
        for (&index, &fits) in which.iter().zip(fit.fits.iter()) {
            tracks[index].map_misses = if fits { 0 } else { 1 };
        }
        // In metres no size between two parts is believed, as in `stand_on`.
        // Both are meant to be in metres, and where they are not alike it is
        // rather the older one that is out: it keeps the size known when it was
        // last in view. At 57 such joins in two recorded rooms (TUM-VI 1 and 3)
        // the camera's own way was 5% too long or short, by the older part it
        // was 11%, and believed, that made everything up to 1.4 times larger.
        // Left alone, the older part is put right as it is seen
        // (`grow_what_is_in_view`).
        let size = if self.metres.units() == Units::Metres {
            1.0
        } else {
            size
        };
        if other < self.island {
            // The camera is where the older part says. A point that the
            // pose so far had at `p` was seen from `here`; seen the same
            // from the pose just found, and at the older part's scale, it
            // lies at `fit.centre + size fit.rotation here.rotation^T
            // (p - here.centre)`.
            let turn = fit.rotation.mul(&here.0.transpose());
            let shift = fit.centre.sub(&turn.mul_vec(&here.1).scale(size));
            // What was mapped early on the walk since the older part was
            // left had drifted by less than the camera has by now: the
            // correction is spread along the walk where it can be.
            let end = Move { turn, size, shift };
            match self.spread_along_the_walk(other, &here.1, &end) {
                Some(spread) => {
                    self.map
                        .carry_over_along(self.island, other, &spread, |point| point.placed);
                    self.carry_anchors_along(self.island, other, &spread);
                    self.frame_report.spread_over = spread.keyframes() as u32;
                    // Where the points followed were first sighted from has
                    // moved too, each sighting by the share of its own
                    // frame, which it does not say: they are let go of. (Left
                    // as they were, a point was placed again from where no
                    // camera had been: in simulated walks round a room one
                    // in five such placings put it over a tenth of its
                    // distance off.)
                    for track in tracks.iter_mut() {
                        track.forget_sightings();
                    }
                }
                None => {
                    self.map.carry_over(self.island, other, &turn, size, &shift);
                    self.carry_anchors(Some(self.island), other, &turn, size, &shift);
                    for seen in tracks.iter_mut().flat_map(|t| t.sightings_mut()) {
                        seen.rotation = turn.mul(&seen.rotation);
                        seen.centre = turn.mul_vec(&seen.centre).scale(size).add(&shift);
                    }
                }
            }
            self.scene_depth_lately *= size;
            self.recent_step *= size;
            // The tracker's units are now the older part's.
            self.metres.elsewhere(&turn, size, REJOINED);
            self.island = other;
            self.current_pose.rotation = rotation_matrix_to_quaternion(&fit.rotation);
            self.current_pose.translation = [
                fit.centre.x as f32,
                fit.centre.y as f32,
                fit.centre.z as f32,
            ];
            self.frame_report.map_points = fit.fitting as u32;
            self.rejoined = true;
            // What came back has been heeded.
            for track in tracks.iter_mut() {
                track.returned = None;
            }
            true
        } else {
            // The other part is the younger: it comes over, by the move
            // from the pose it gives to the pose that stands.
            let turn = here.0.mul(&fit.rotation.transpose());
            let shift = here.1.sub(&turn.mul_vec(&fit.centre).scale(1.0 / size));
            self.map
                .carry_over(other, self.island, &turn, 1.0 / size, &shift);
            self.carry_anchors(Some(other), self.island, &turn, 1.0 / size, &shift);
            false
        }
    }

    /// The correction `end` (the move that puts the camera of the moment,
    /// at `now`, where the part `older` says it is) spread along the walk
    /// since the tracker left that part (`pose_graph`): over the keyframes
    /// begun on its own part since its last keyframe on `older`, every step
    /// between them one it followed in the picture. `None` where there is no
    /// such walk, and the tracker's part is carried over in one piece: the
    /// picture was lost or could not be matched on the way, the walk began
    /// on yet another part, or something of the tracker's part was placed
    /// before it.
    #[inline(never)]
    fn spread_along_the_walk(&self, older: u32, now: &Vec3, end: &Move) -> Option<Spread> {
        if self.walk_broken || self.relocalized || self.frame_report.mode == "unmatched" {
            return None;
        }
        let keyframes = self.map.keyframes();
        let walked = keyframes
            .iter()
            .rev()
            .take_while(|keyframe| keyframe.island == self.island)
            .count();
        if walked == 0 || walked == keyframes.len() {
            return None;
        }
        let start = keyframes.len() - walked - 1;
        let left = &keyframes[start];
        if left.island != older
            || keyframes[start + 1..]
                .iter()
                .any(|keyframe| !keyframe.joined)
            || keyframes[..start]
                .iter()
                .any(|keyframe| keyframe.island == self.island)
        {
            return None;
        }
        let since = left.frame;
        let placed_before = self
            .map
            .iter()
            .any(|(_, point)| point.island == self.island && point.placed < since)
            || self
                .anchors
                .iter()
                .flatten()
                .any(|anchor| anchor.island == self.island && anchor.placed < since);
        if placed_before {
            return None;
        }
        let chain: Vec<(u32, Vec3)> = keyframes[start..]
            .iter()
            .map(|keyframe| (keyframe.frame, keyframe.centre))
            .collect();
        spread(&chain, self.frame_count, now, end)
    }

    /// How many times larger the part of the map that the followed points
    /// `theirs` sit on has the scene than the tracker's own part has it.
    /// One camera cannot measure distance, and what it maps on a long walk
    /// can come to be at a scale of its own: on a walk round a simulated
    /// room with footfalls, 12% smaller by the time it came back to where
    /// it began. Carried over at its own scale, such a part puts what is
    /// near the camera in its place, and the pose then makes every step
    /// that much too short. A followed point of either part lies on
    /// whatever the picture shows there, so two that sit close together in
    /// the picture are about as far off: each is measured from the pose of
    /// the camera its own part gives (`own`, `found`), and the ratio of the
    /// pairs' distances is taken. 1 where too few pairs say.
    fn size_of_another_part(
        &self,
        tracks: &[Track],
        theirs: impl Iterator<Item = usize>,
        own: &(Mat3, Vec3),
        found: &(Mat3, Vec3),
    ) -> f64 {
        let ahead = |pose: &(Mat3, Vec3), position: &Vec3| {
            pose.0.transpose().mul_vec(&position.sub(&pose.1)).z
        };
        let theirs: Vec<(f32, f32, f64)> = theirs
            .filter_map(|index| {
                let track = &tracks[index];
                let point = self.map.get(track.map_point?)?;
                let far = ahead(found, &point.position);
                (far > 0.0).then_some((track.point.x, track.point.y, far))
            })
            .collect();
        let mut ratios: Vec<f64> = Vec::new();
        for track in tracks {
            let Some(point) = track
                .map_point
                .and_then(|id| self.map.get(id))
                .filter(|point| point.island == self.island)
            else {
                continue;
            };
            let far = ahead(own, &point.position);
            if far <= 0.0 {
                continue;
            }
            let nearest = theirs
                .iter()
                .map(|(x, y, theirs)| ((x - track.point.x).hypot(y - track.point.y), *theirs))
                .min_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
            if let Some((_, theirs)) = nearest.filter(|(apart, _)| *apart <= SIZE_PAIR_PX) {
                ratios.push(theirs / far);
            }
        }
        if ratios.len() < SIZE_PAIRS {
            return 1.0;
        }
        order::sort(&mut ratios);
        let size = ratios[ratios.len() / 2];
        // The pairs' ratios scatter (two points side by side are only about
        // as far off, and a point just placed is roughly placed): the middle
        // one is taken only where it stands clear of 1 by several times how
        // far the middle of so many could be out (the spread of the middle
        // half of them, over the root of how many there are).
        let spread = ratios[3 * ratios.len() / 4] - ratios[ratios.len() / 4];
        let uncertain = SIZE_SURE * 0.93 * spread / (ratios.len() as f64).sqrt();
        if (size - 1.0).abs() > uncertain && (SIZE_LEAST..=1.0 / SIZE_LEAST).contains(&size) {
            size
        } else {
            1.0
        }
    }

    /// How the camera is turned, by the gyroscope, against the parts of the
    /// map left behind; `None` without it, or where it slept through some of
    /// the turn (`turn_lost`).
    pub(super) fn turned_since_that_part(&self) -> Option<Mat3> {
        self.gyro_since_keyframe
            .filter(|_| !self.turn_lost)
            .map(|turn| quaternion_to_mat3(&self.keyframe_pose.rotation).mul(&turn))
    }

    /// The pose that makes the points of another part of the map fall where
    /// they are seen, if there are enough of them, spread widely enough,
    /// and most of them agree on one. It may be some way from the pose so
    /// far: how the two parts lie to one another is what is being found
    /// out. The orientation is held to the gyroscope's where that is in
    /// use, and loosely to the pose so far otherwise.
    fn pose_by_another_part(&self, world: &[Vec3], seen: &[Vec2], trust: &[f64]) -> Option<MapFit> {
        if world.len() < MAP_POINTS_TO_START
            || !self.spread_over_the_frame(seen, MAP_SPREAD_FOR_POSE)
        {
            return None;
        }
        let start_rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let start_centre = pose_position(&self.current_pose);
        let by_gyro = self.turned_since_that_part();
        let prior = RotationPrior {
            rotation: by_gyro.unwrap_or(start_rotation),
            sigma: if by_gyro.is_some() {
                GYRO_ROTATION_SIGMA
            } else {
                ROTATION_SIGMA_AFTER_LOSS
            },
        };
        // The search begins from the pose so far, and also from the pose
        // that a step to the side makes of it, if the points are all seen
        // some way from where the pose so far expects them, the same way
        // (which is how a part that was left behind a swing of the arm
        // comes back: too far off for a search that begins where the pose
        // is). Whichever ends with more of the points agreeing is taken.
        let stepped = self.stepped_to_meet(world, seen, &start_rotation, &start_centre);
        let from = |centre: &Vec3| {
            pose_from_map(
                world,
                seen,
                Some(trust),
                &start_rotation,
                centre,
                Some(&prior),
                MATCH_NOISE_PX / self.camera.fx,
                MAP_FIT_PX / self.camera.fx,
            )
        };
        let fit = match (from(&start_centre), from(&stepped)) {
            (Some(here), Some(there)) => {
                if (there.fitting, -there.misfit) > (here.fitting, -here.misfit) {
                    there
                } else {
                    here
                }
            }
            (here, there) => here.or(there)?,
        };
        let moved = fit.centre.sub(&start_centre).norm();
        let turned = rotation_vector(&start_rotation.transpose().mul(&fit.rotation)).norm();
        // Most of them must agree, or with the gyroscope holding the
        // orientation a good number of them, as for the tracker's own part
        // (`take_pose_from_map`): after a picture smeared by a jolt many
        // followed points have slipped, each by its own amount.
        let enough_agree = fit.fitting * 2 >= world.len()
            || (by_gyro.is_some() && fit.fitting >= MAP_POINTS_THAT_SUFFICE);
        (fit.fitting >= MAP_POINTS_TO_START
            && enough_agree
            && moved <= 0.5 * self.scale as f64
            && turned <= 0.14)
            .then_some(fit)
    }

    /// Where the camera would stand, turned as `rotation` has it, for the
    /// points of `world` to be seen about where `seen` has them: `centre`
    /// moved sideways and up or down by what takes out the typical shift
    /// between where the points are expected and where they are seen, at
    /// their typical distance.
    fn stepped_to_meet(
        &self,
        world: &[Vec3],
        seen: &[Vec2],
        rotation: &Mat3,
        centre: &Vec3,
    ) -> Vec3 {
        let to_camera = rotation.transpose();
        let (mut across, mut down, mut far) = (Vec::new(), Vec::new(), Vec::new());
        for (point, at) in world.iter().zip(seen.iter()) {
            let p = to_camera.mul_vec(&point.sub(centre));
            if p.z > MAP_POINT_MIN_DEPTH * self.scale as f64 {
                across.push(at.x - p.x / p.z);
                down.push(at.y - p.y / p.z);
                far.push(p.z);
            }
        }
        if far.len() < 3 {
            return *centre;
        }
        let middle = |values: &mut Vec<f64>| {
            order::sort(values);
            values[values.len() / 2]
        };
        let (dx, dy, z) = (middle(&mut across), middle(&mut down), middle(&mut far));
        // A camera that steps by `s` sees a point at distance `z` shift by
        // `-s / z` in the picture.
        centre.sub(&rotation.mul_vec(&Vec3::new(dx * z, dy * z, 0.0)))
    }

    /// Hold the followed points that have a place in the map to what their
    /// map points look like.
    ///
    /// Optical flow follows whatever is under a point from one frame to the
    /// next, and nothing in it says that this is still the thing the point
    /// started on. In a picture smeared by a jolt (a footfall, a knock) the
    /// followed points slip along the smear, each by its own amount, and
    /// then go on being followed faithfully from where they slipped to. The
    /// pose taken from them is out by the slip, and stays out.
    ///
    /// A map point knows what it looks like. So in every sharp picture each
    /// followed point is compared with its map point, drawn as it should
    /// look from here. A point that has changed gradually (seen from
    /// further off, from further round) is left alone: the comparison is
    /// with how it looked a moment ago, not with a fixed mark. One that
    /// suddenly looks much less like its map point may have slipped. Its
    /// map point is then looked for in the picture round about, and the
    /// followed point is put back on it where it is found. Where it is not
    /// found, it depends how many are in the same case: after a jolt it is
    /// most of them, and those are parted from their map points, which are
    /// then free to be found again by others (`find_lost_map_points`); one
    /// or two in a frame are left as they are, since what surrounds a
    /// point changes of itself where something nearer slides across what
    /// lies behind.
    pub(super) fn hold_to_their_looks(&mut self, gray: &GrayImage, tracks: &mut [Track]) {
        if self.blur_px > BLUR_SHARE * SHARP_WITHIN_PX {
            return;
        }
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let right = rotation.mul_vec(&Vec3::new(1.0, 0.0, 0.0));
        let centre = pose_position(&self.current_pose);
        let (w, h) = (gray.width as usize, gray.height as usize);
        let frame = self.frame_count;

        // Every followed point with a place in the map, against its map
        // point as that should look from here. Those that look as they did
        // are done with; the others are kept for a second look: which
        // followed point, its map point drawn, how like it it looked
        // before, and where it is.
        let mut looked_at = 0;
        let mut suspects: Vec<(usize, u32, Patch, f64, i64, i64)> = Vec::new();
        for (index, track) in tracks.iter_mut().enumerate() {
            let Some(id) = track.map_point else {
                continue;
            };
            let drawn = self.map.get_mut(id).and_then(|point| {
                let looks = point.looks.as_ref()?;
                let towards = point.position.sub(&centre);
                let away = towards.norm();
                let size = looks.from / away;
                let turn = turned_about(&towards.scale(1.0 / away), &looks.right, &right);
                point.as_seen(size, turn)
            });
            let Some(drawn) = drawn else {
                track.looked = None;
                continue;
            };
            let (px, py) = (track.point.x.round() as i64, track.point.y.round() as i64);
            let before = track
                .looked
                .filter(|(of, _, at)| *of == id && frame - *at <= LOOKS_HOLD)
                .map(|(_, alike, _)| alike as f64);
            // Where it is; and, before it is taken to have slipped, give or
            // take the pixel that rounding costs.
            let mut now = drawn.likeness(&gray.data, w, h, px, py).unwrap_or(f64::MIN);
            if before.is_some_and(|before| before - now > LOOKS_DROP) {
                for dy in -1..=1 {
                    for dx in -1..=1 {
                        if let Some(alike) = drawn.likeness(&gray.data, w, h, px + dx, py + dy) {
                            now = now.max(alike);
                        }
                    }
                }
            }
            if now == f64::MIN {
                // Too near the edge to say, or nothing to go by there.
                track.looked = None;
                continue;
            }
            looked_at += 1;
            match before.filter(|before| before - now > LOOKS_DROP) {
                Some(before) => suspects.push((index, id, drawn, before, px, py)),
                None => track.looked = Some((id, now as f32, frame)),
            }
        }

        // If many of them look wrong at once, it may be the picture that
        // is at fault and not the followed points: out of focus for a
        // moment, or shaken within the time of one frame, which the travel
        // from frame to frame does not show. Such a picture has lost its
        // fine detail, as against the last one in which the points were
        // looked at. Then nothing is done, and they are looked at again in
        // the next sharp picture.
        let sharpness = fine_detail(gray);
        let many = suspects.len() >= LOOKS_MANY && suspects.len() * 4 > looked_at;
        let dulled = self.looked_sharp.is_some_and(|(at, across, down)| {
            frame - at <= LOOKS_HOLD
                && (sharpness.0 < DULLED * across || sharpness.1 < DULLED * down)
        });
        if many && dulled {
            return;
        }
        if !many {
            self.looked_sharp = Some((frame, sharpness.0, sharpness.1));
        }

        for (index, id, drawn, before, px, py) in suspects {
            let track = &mut tracks[index];
            // The best place round about, and the best of the places that
            // are not the same spot as that.
            let mut best = (f64::MIN, 0i64, 0i64);
            let mut found: Vec<(f64, i64, i64)> = Vec::new();
            for dy in -RESEAT_PX..=RESEAT_PX {
                for dx in -RESEAT_PX..=RESEAT_PX {
                    if let Some(alike) = drawn.likeness(&gray.data, w, h, px + dx, py + dy) {
                        found.push((alike, dx, dy));
                        if alike > best.0 {
                            best = (alike, dx, dy);
                        }
                    }
                }
            }
            let next_best = found
                .iter()
                .filter(|(_, dx, dy)| {
                    ((dx - best.1) as f64).hypot((dy - best.2) as f64) > SAME_SPOT_PX
                })
                .map(|(alike, ..)| *alike)
                .fold(f64::MIN, f64::max);
            if best.0 >= before - LOOKS_GIVE && best.0 - next_best >= REFIND_MARGIN {
                // Back onto it. Where the keyframe had the followed point
                // may be a slipped place too (a keyframe taken in the
                // smear): it is not matched against the keyframe until the
                // next one, and what it noted of itself is forgotten.
                track.point = Point2::new((px + best.1) as f32, (py + best.2) as f32);
                track.keyframe_point = None;
                track.forget_sightings();
                track.misses = 0;
                track.map_misses = 0;
                track.looked = Some((id, best.0 as f32, frame));
                self.frame_report.map_reseated += 1;
            } else if many {
                // Not to be found near where its followed point is, in a
                // frame in which many have slipped: the two are parted.
                if let Some(point) = self.map.get_mut(id) {
                    point.tracked = false;
                    point.last_seen = frame;
                }
                track.map_point = None;
                track.map_misses = 0;
                track.forget_sightings();
                track.placed_at = 0.0;
                track.looked = None;
                self.frame_report.map_parted += 1;
            } else {
                // One of a few, and its map point is not to be seen
                // anywhere near as it was: more likely than a slip, what is
                // around the point has changed. (Something nearer has slid
                // across what lies behind it: a patch that straddles the
                // edge of a table changes with every step. In a simulated
                // room this was two or three points in every frame, and
                // parting them took a wall's worth of points out of the
                // map.) It is taken as it looks now. If it has slipped
                // after all, it will not fit the pose, and is let go for
                // that.
                let now = drawn.likeness(&gray.data, w, h, px, py).unwrap_or(f64::MIN);
                track.looked = (now > f64::MIN).then_some((id, now as f32, frame));
            }
        }
    }

    /// Look for lost points anywhere in the picture, for when the map may
    /// be far from where the pose has it: after a swing of the arm that
    /// smeared the picture nothing says how far the camera travelled, and a
    /// part of the map that was left behind such a swing can be a third of
    /// the picture from where it is expected, well outside the reach of
    /// `find_lost_map_points`. And the tracker's own part: drift that builds
    /// up on a long walk is built into everything mapped on the way, and
    /// when the walk comes back to what was mapped before it (round a room,
    /// to the wall it began at), the pose that drifted expects that wall
    /// where it is not (in a simulated room with footfalls, up to 17% of
    /// the distance astray, almost all of it along the line of sight). Of
    /// the tracker's own part, the points out of view for a while
    /// (`LONG_UNSEEN`) are looked for, and are taken up here only if they
    /// are found beyond the reach of `find_lost_map_points`; what came back
    /// is then heeded (`heed_what_came_back`).
    ///
    /// Each lost point that may be in view is drawn as it should look now
    /// and compared with the corners of the picture. (Not with the followed
    /// points: after a swing those sit wherever the smear left them, and on
    /// the corners the map was made of no more than by chance. In one
    /// simulated room sixty of seventy-five old points were plainly there
    /// to see, and a followed point sat on three of them.) A lost point
    /// taken singly would often be found in the wrong place. But the true
    /// finds have one thing in common: the camera turned as the pose has it
    /// (the gyroscope sees to that) and stands a step from where the pose
    /// has it, and a step to the side shifts every point in the picture by
    /// that step over the point's distance. So each find says what step to
    /// the side would account for it, and the false ones say every which
    /// step. Where a few agree, a step that may go forward or back as well
    /// is fitted to them (a step forward spreads the points out from the
    /// middle of the picture), and to every find it explains. That step is
    /// tried out: every lost point is
    /// looked for among the corners about where it would then be, and if
    /// enough are found, they are taken up. The pose then follows from them
    /// (`meet_another_part`, or the fit to the tracker's own part).
    ///
    /// Returns `None` if there was nothing to look for, and otherwise
    /// whether anything was taken up.
    pub(super) fn look_for_the_map_elsewhere(
        &mut self,
        gray: &GrayImage,
        corners: &mut Option<Vec<KeyPoint>>,
        tracks: &mut Vec<Track>,
    ) -> Option<bool> {
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let to_camera = rotation.transpose();
        let right = rotation.mul_vec(&Vec3::new(1.0, 0.0, 0.0));
        let centre = pose_position(&self.current_pose);
        let (width, height) = (gray.width as f64, gray.height as f64);
        let adrift = self.adrift();
        let nearest = MAP_POINT_MIN_DEPTH * self.scale as f64;
        let (fx, fy, cx, cy) = (
            self.camera.fx,
            self.camera.fy,
            self.camera.cx,
            self.camera.cy,
        );

        // The lost points that may be in view: those of other parts of the
        // map, and of the tracker's own while it is adrift or that have been
        // out of view for a while. Of each: its
        // number, where it is expected, how far off, and how it should
        // look (how many times larger than when it was mapped, and turned
        // by how much).
        struct Lost {
            id: u32,
            island: u32,
            x: f64,
            y: f64,
            far: f64,
            size: f64,
            turn: f64,
        }
        let mut lost: Vec<Lost> = Vec::new();
        for (id, point) in self.map.iter() {
            let Some(looks) = point.looks.as_ref().filter(|_| !point.tracked) else {
                continue;
            };
            if point.island == self.island
                && !adrift
                && self.frame_count.saturating_sub(point.last_seen) < LONG_UNSEEN
            {
                continue;
            }
            let towards = point.position.sub(&centre);
            let p = to_camera.mul_vec(&towards);
            if p.z < nearest {
                continue;
            }
            let x = fx * p.x / p.z + cx;
            let y = fy * p.y / p.z + cy;
            if x >= -ELSEWHERE_MARGIN * width
                && y >= -ELSEWHERE_MARGIN * height
                && x < (1.0 + ELSEWHERE_MARGIN) * width
                && y < (1.0 + ELSEWHERE_MARGIN) * height
            {
                let away = towards.norm();
                lost.push(Lost {
                    id,
                    island: point.island,
                    x,
                    y,
                    far: p.z,
                    size: looks.from / away,
                    turn: turned_about(&towards.scale(1.0 / away), &looks.right, &right),
                });
            }
        }
        // Fewer of one part than a pose can be taken from are not worth
        // looking for.
        let most_of_a_part = {
            let mut parts: Vec<(u32, usize)> = Vec::new();
            for entry in &lost {
                match parts.iter_mut().find(|(island, _)| *island == entry.island) {
                    Some(part) => part.1 += 1,
                    None => parts.push((entry.island, 1)),
                }
            }
            parts.iter().map(|(_, count)| *count).max().unwrap_or(0)
        };
        if most_of_a_part < MAP_POINTS_TO_START {
            return None;
        }
        // Those expected nearest the middle of the picture first: the pose
        // is out, but not by so much that it has no idea which way the
        // camera is looking.
        let from_the_middle = |entry: &Lost| (entry.x - width / 2.0).hypot(entry.y - height / 2.0);
        order::sort_by(&mut lost, from_the_middle);
        lost.truncate(ELSEWHERE_MOST);

        // The corners of the picture as it is now.
        let corners = self.corners_of(gray, corners);
        if corners.len() < ELSEWHERE_VOTES {
            return Some(false);
        }
        let mut strongest =
            non_maximum_suppression_grid(corners, gray.width, gray.height, ELSEWHERE_CORNER_CELL);
        strongest_first(&mut strongest);
        strongest.truncate(ELSEWHERE_CORNERS);

        // For some of the lost points, every strong corner that looks like
        // it, and the step of the camera (sideways and up or down, in world
        // units) that would have the point appear there. (Every one, not
        // only the likest: across a whole picture there is often another
        // corner that looks as much like the point as its own does. A wrong
        // find is one voice among many, and they do not agree.)
        let (w, h) = (gray.width as usize, gray.height as usize);
        let every = lost.len().div_ceil(ELSEWHERE_VOTERS).max(1);
        // Each strong corner at a glance, taken once for all of them.
        let glances: Vec<Option<Glance>> = strongest
            .iter()
            .map(|corner| Glance::of_picture(&gray.data, w, h, corner.x as i64, corner.y as i64))
            .collect();
        // Each find: which lost point, the corner it was found at, and the
        // step it speaks for.
        let mut finds: Vec<(usize, f64, f64, (f64, f64))> = Vec::new();
        for (which, entry) in lost.iter().enumerate().step_by(every) {
            // The point as it should look from here.
            let Some(looks) = self
                .map
                .get(entry.id)
                .and_then(|point| point.looks.as_ref())
                .and_then(|looks| looks.as_seen(entry.size, entry.turn))
            else {
                continue;
            };
            let Some(at_a_glance) = Glance::of_patch(&looks) else {
                continue;
            };
            for (corner, glance) in strongest.iter().zip(glances.iter()) {
                let (px, py) = (corner.x as i64, corner.y as i64);
                // At a glance first; then where the corner is; and only if
                // that is promising, a pixel around it as well.
                if glance
                    .as_ref()
                    .is_none_or(|glance| at_a_glance.likeness(glance) < 0.4)
                {
                    continue;
                }
                let Some(mut alike) = looks.likeness(&gray.data, w, h, px, py) else {
                    continue;
                };
                if alike < 0.5 {
                    continue;
                }
                for (dx, dy) in [
                    (-1, -1),
                    (0, -1),
                    (1, -1),
                    (-1, 0),
                    (1, 0),
                    (-1, 1),
                    (0, 1),
                    (1, 1),
                ] {
                    if let Some(value) = looks.likeness(&gray.data, w, h, px + dx, py + dy) {
                        alike = alike.max(value);
                    }
                }
                if alike >= REFIND_LIKENESS {
                    // A camera that steps by `s` sees a point at distance
                    // `z` shift by `-s / z`.
                    finds.push((
                        which,
                        px as f64,
                        py as f64,
                        (
                            -(px as f64 - entry.x) / fx * entry.far,
                            -(py as f64 - entry.y) / fy * entry.far,
                        ),
                    ));
                }
            }
        }
        if finds.len() < ELSEWHERE_VOTES {
            return Some(false);
        }

        // The step that most finds agree on, among the finds of one part of
        // the map (how two parts lie to one another is not known, so their
        // finds have nothing to say to each other): the one with the most
        // others close to it, and of those the middle one each way (a stray
        // find among them does not pull on that as it would on their mean).
        let together = ELSEWHERE_TOGETHER * self.scale as f64;
        let with = |a: &(usize, f64, f64, (f64, f64)), b: &(usize, f64, f64, (f64, f64))| {
            lost[a.0].island == lost[b.0].island
                && (a.3 .0 - b.3 .0).hypot(a.3 .1 - b.3 .1) <= together
        };
        let Some(middle) = finds
            .iter()
            .max_by_key(|find| finds.iter().filter(|other| with(find, other)).count())
        else {
            return Some(false);
        };
        let mut agreed: Vec<&(usize, f64, f64, (f64, f64))> =
            finds.iter().filter(|find| with(middle, find)).collect();
        if agreed.len() < ELSEWHERE_VOTES {
            return Some(false);
        }
        let part = lost[middle.0].island;
        let middle_of = |mut values: Vec<f64>| {
            order::sort(&mut values);
            values[values.len() / 2]
        };
        let mut step = Vec3::new(
            middle_of(agreed.iter().map(|find| find.3 .0).collect()),
            middle_of(agreed.iter().map(|find| find.3 .1).collect()),
            0.0,
        );
        // The camera may stand ahead of or behind where the pose has it as
        // well (a pose that drifted on a long walk is out mostly along the
        // line of sight). A step forward by `sz` moves a point found at
        // `(u, v)` (normalised) as a step to the side of `(-u sz, -v sz)`
        // would, so a find that speaks for the sideways step `(bx, by)`
        // speaks for every step with `sx - u sz = bx` and `sy - v sz = by`.
        // The step is fitted to the finds that agree, every find of the part
        // that the step explains is taken in, and it is fitted again.
        let of_part: Vec<&(usize, f64, f64, (f64, f64))> = finds
            .iter()
            .filter(|find| lost[find.0].island == part)
            .collect();
        let normalised =
            |find: &(usize, f64, f64, (f64, f64))| ((find.1 - cx) / fx, (find.2 - cy) / fy);
        for _ in 0..ELSEWHERE_STEP_ROUNDS {
            let n = agreed.len() as f64;
            let (mut su, mut sv, mut sbx, mut sby) = (0.0, 0.0, 0.0, 0.0);
            let (mut suu, mut sub) = (0.0, 0.0);
            for find in &agreed {
                let (u, v) = normalised(find);
                let (bx, by) = find.3;
                su += u;
                sv += v;
                sbx += bx;
                sby += by;
                suu += u * u + v * v;
                sub += u * bx + v * by;
            }
            // How far the finds are spread over the picture says how well
            // they tell a step forward from one to the side; a few close
            // together say nothing of it, and it stays near none.
            let spread = suu - (su * su + sv * sv) / n + ELSEWHERE_STEP_STEADY * n;
            let sz = -(sub - (su * sbx + sv * sby) / n) / spread;
            let fitted = Vec3::new((sbx + su * sz) / n, (sby + sv * sz) / n, sz);
            let explained: Vec<&(usize, f64, f64, (f64, f64))> = of_part
                .iter()
                .copied()
                .filter(|find| {
                    let (u, v) = normalised(find);
                    (fitted.x - u * fitted.z - find.3 .0).hypot(fitted.y - v * fitted.z - find.3 .1)
                        <= together
                })
                .collect();
            if explained.len() < agreed.len() {
                break;
            }
            let grew = explained.len() > agreed.len();
            step = fitted;
            agreed = explained;
            if !grew {
                break;
            }
        }

        // The tracker's own part is looked for here only for what the usual
        // search cannot find: points the pose has drifted from by more than
        // that search reaches. Found about where they are expected, they are
        // left to it (it takes a point up on stricter terms).
        if part == self.island && !adrift {
            let mut shifts: Vec<f64> = agreed
                .iter()
                .map(|find| (find.1 - lost[find.0].x).hypot(find.2 - lost[find.0].y))
                .collect();
            order::sort(&mut shifts);
            if shifts[shifts.len() / 2] < width.max(height) * REFIND_REACH {
                return Some(false);
            }
        }

        // The step was near enough for the finds to agree by: where the
        // camera stands is fitted to the finds that agree.
        let stepped = centre.add(&rotation.mul_vec(&step));
        let world: Vec<Vec3> = agreed
            .iter()
            .filter_map(|find| self.map.get(lost[find.0].id))
            .map(|point| point.position)
            .collect();
        let seen: Vec<Vec2> = agreed
            .iter()
            .map(|find| self.camera.normalize_point(find.1, find.2))
            .collect();
        if world.len() != seen.len() {
            return Some(false);
        }
        let by_gyro = self.turned_since_that_part();
        let prior = RotationPrior {
            rotation: by_gyro.unwrap_or(rotation),
            sigma: if by_gyro.is_some() {
                GYRO_ROTATION_SIGMA
            } else {
                ROTATION_SIGMA_AFTER_LOSS
            },
        };
        let Some(fit) = pose_from_map(
            &world,
            &seen,
            None,
            &rotation,
            &stepped,
            Some(&prior),
            MATCH_NOISE_PX / fx,
            MAP_FIT_PX / fx,
        )
        .filter(|fit| fit.fitting >= ELSEWHERE_VOTES) else {
            return Some(false);
        };
        // Try it out: each lost point is looked for among the corners
        // (every one of them now) about where it would be seen from there,
        // drawn as it would look from there.
        let squares = CornerSquares::new(corners, w, h);
        let (found, in_view) = self.try_out(
            gray,
            &squares,
            lost.iter()
                .filter(|entry| entry.island == part)
                .map(|entry| entry.id),
            &fit.rotation,
            &fit.centre,
        );
        // Enough of them for a pose, and a fair share of those that should
        // be in view.
        if found.len() < MAP_POINTS_TO_START || found.len() * ELSEWHERE_SHARE < in_view {
            return Some(false);
        }
        // The step stands.
        self.take_up(found, tracks);
        Some(true)
    }

    /// The corners of the picture, found the first time a search of this
    /// frame wants them (`cache`).
    pub(super) fn corners_of<'a>(
        &self,
        gray: &GrayImage,
        cache: &'a mut Option<Vec<KeyPoint>>,
    ) -> &'a [KeyPoint] {
        cache.get_or_insert_with(|| {
            self.fast_detector
                .detect(&gray.data, gray.width, gray.height)
        })
    }

    /// Try a pose out on a part of the map: each of the lost points `ids`
    /// that would be in view from there is drawn as it would look from
    /// there and looked for among the corners of the picture about where
    /// it would be seen (within `ELSEWHERE_WINDOW_PX`). Returns the points
    /// found, each with the corner it was found at, and how many were in
    /// view and could be drawn as they should look from there.
    pub(super) fn try_out(
        &self,
        gray: &GrayImage,
        squares: &CornerSquares,
        ids: impl Iterator<Item = u32>,
        rotation: &Mat3,
        centre: &Vec3,
    ) -> (Vec<(u32, i64, i64)>, usize) {
        let to_camera = rotation.transpose();
        let right = rotation.mul_vec(&Vec3::new(1.0, 0.0, 0.0));
        let nearest = MAP_POINT_MIN_DEPTH * self.scale as f64;
        let (w, h) = (gray.width as usize, gray.height as usize);
        let (fx, fy, cx, cy) = (
            self.camera.fx,
            self.camera.fy,
            self.camera.cx,
            self.camera.cy,
        );
        let mut found: Vec<(u32, i64, i64)> = Vec::new();
        let mut in_view = 0;
        for id in ids {
            let Some(point) = self.map.get(id).filter(|point| !point.tracked) else {
                continue;
            };
            let towards = point.position.sub(centre);
            let p = to_camera.mul_vec(&towards);
            if p.z < nearest {
                continue;
            }
            let (ex, ey) = (
                (fx * p.x / p.z + cx).round() as i64,
                (fy * p.y / p.z + cy).round() as i64,
            );
            if ex < 0 || ey < 0 || ex >= w as i64 || ey >= h as i64 {
                continue;
            }
            let away = towards.norm();
            // Only a point that can be drawn as it should look from there
            // can be found there, and only such count as in view. One seen
            // from much further off than it was mapped from (a floor walked
            // over, seen again from where the walk began) cannot be, and
            // counted, such points kept a try-out that had found the place
            // from passing: in a simulated room walked backwards with
            // footfalls of 3 degrees, what was hung ended 7.3 px from its
            // place (0.6 with them left out), and in a simulated hall walked
            // through and back at twenty frames a second, a door stood on
            // the floor ended 56.5 px from its place (0.6).
            let Some(looks) = point.looks.as_ref().and_then(|looks| {
                looks.as_seen(
                    looks.from / away,
                    turned_about(&towards.scale(1.0 / away), &looks.right, &right),
                )
            }) else {
                continue;
            };
            in_view += 1;
            let mut best = (f64::MIN, 0, 0);
            for (x, y) in squares.near(ex, ey, ELSEWHERE_WINDOW_PX) {
                if let Some(alike) = looks.likeness(&gray.data, w, h, x, y) {
                    if alike > best.0 {
                        best = (alike, x, y);
                    }
                }
            }
            if best.0 >= REFIND_LIKENESS {
                found.push((id, best.1, best.2));
            }
        }
        (found, in_view)
    }

    /// Follow each lost point found from where it was found: by the
    /// followed point that sits there, if one does, and otherwise by a new
    /// one, as far as new ones go (`ELSEWHERE_NEW`).
    pub(super) fn take_up(&mut self, found: Vec<(u32, i64, i64)>, tracks: &mut Vec<Track>) {
        let mut new = 0;
        for (id, x, y) in found {
            let Some(point) = self.map.get_mut(id).filter(|point| !point.tracked) else {
                continue;
            };
            let sits_there = tracks.iter().position(|track| {
                track.map_point.is_none()
                    && ((track.point.x as f64 - x as f64).hypot(track.point.y as f64 - y as f64))
                        <= SAME_SPOT_PX
            });
            let index = match sits_there {
                Some(index) => index,
                None if new < ELSEWHERE_NEW => {
                    new += 1;
                    tracks.push(Track::new(Point2::new(x as f32, y as f32)));
                    tracks.len() - 1
                }
                None => continue,
            };
            let unseen_since = point.last_seen;
            point.tracked = true;
            point.last_seen = self.frame_count;
            self.frame_report.map_refound += 1;
            let track = &mut tracks[index];
            track.map_point = Some(id);
            track.map_misses = 0;
            track.forget_sightings();
            track.placed_at = 0.0;
            track.returned = (self.frame_count.saturating_sub(unseen_since) >= LONG_UNSEEN)
                .then_some((id, unseen_since, self.frame_count));
        }
    }

    /// Let tracks that are not in the map take over mapped points that are
    /// no longer followed, where a track sits about where such a point
    /// should appear from the current pose and looks like it: like the
    /// point drawn again for where the camera is now, since from further
    /// off its surroundings are smaller in the picture than when it was
    /// mapped, and with the phone held another way they are turned.
    pub(super) fn find_lost_map_points(&mut self, gray: &GrayImage, tracks: &mut [Track]) {
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let to_camera = rotation.transpose();
        let right = rotation.mul_vec(&Vec3::new(1.0, 0.0, 0.0));
        let centre = pose_position(&self.current_pose);
        let (width, height) = (gray.width as f64, gray.height as f64);
        // Further afield when the pose may have come away from the map, and
        // always for the points of another part of the map: where that lies
        // against this one is not known.
        let adrift = self.adrift();
        let near = width.max(height) * REFIND_REACH;
        let reach_of = |island: u32| {
            if adrift || island != self.island {
                width.max(height) * REFIND_REACH_AFTER_LOSS
            } else {
                near
            }
        };
        let nearest = MAP_POINT_MIN_DEPTH * self.scale as f64;

        // Where each lost point should appear, if it is in view at all; and
        // how it should look there: how many times larger than when it was
        // mapped, and turned by how much.
        let mut lost: Vec<(u32, f64, f64, u32, f64, f64, f64)> = Vec::new();
        for (id, point) in self.map.iter() {
            let Some(looks) = point.looks.as_ref().filter(|_| !point.tracked) else {
                continue;
            };
            let towards = point.position.sub(&centre);
            let p = to_camera.mul_vec(&towards);
            if p.z < nearest {
                continue;
            }
            let x = self.camera.fx * p.x / p.z + self.camera.cx;
            let y = self.camera.fy * p.y / p.z + self.camera.cy;
            if x >= 0.0 && y >= 0.0 && x < width && y < height {
                let far = towards.norm();
                let turn = turned_about(&towards.scale(1.0 / far), &looks.right, &right);
                lost.push((
                    id,
                    x,
                    y,
                    point.last_seen,
                    looks.from / far,
                    turn,
                    reach_of(point.island),
                ));
            }
        }
        if lost.is_empty() {
            return;
        }
        if lost.len() > REFIND_MOST {
            order::sort_by(&mut lost, |entry| -f64::from(entry.3));
            lost.truncate(REFIND_MOST);
        }

        let (w, h) = (gray.width as usize, gray.height as usize);
        let mut taken = vec![false; lost.len()];
        // Each lost point as it should look now, drawn the first time a
        // track comes near it (`Some(None)`: it cannot be drawn from here).
        let mut drawn: Vec<Option<Option<Patch>>> = vec![None; lost.len()];
        for track in tracks.iter_mut().filter(|track| track.map_point.is_none()) {
            let (x, y) = (track.point.x as f64, track.point.y as f64);
            let (px, py) = (x.round() as i64, y.round() as i64);
            let mut alike_to: Vec<(f64, usize)> = Vec::new();
            for k in 0..lost.len() {
                if taken[k] || (lost[k].1 - x).hypot(lost[k].2 - y) > lost[k].6 {
                    continue;
                }
                let map = &self.map;
                let Some(looks) = drawn[k]
                    .get_or_insert_with(|| {
                        map.get(lost[k].0)
                            .and_then(|point| point.looks.as_ref())
                            .and_then(|looks| looks.as_seen(lost[k].4, lost[k].5))
                    })
                    .as_ref()
                else {
                    continue;
                };
                // The followed point may sit a pixel or two off the corner
                // the map point was cut around. (Searching widely there are
                // many candidates to try, so each is tried less finely.)
                let slack = if lost[k].6 > near { 1 } else { 2 };
                let mut alike = f64::MIN;
                for dy in -slack..=slack {
                    for dx in -slack..=slack {
                        if let Some(value) = looks.likeness(&gray.data, w, h, px + dx, py + dy) {
                            alike = alike.max(value);
                        }
                    }
                }
                alike_to.push((alike, k));
            }
            let Some(&best) = alike_to
                .iter()
                .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal))
            else {
                continue;
            };
            // The runner-up that counts is one that would have the point
            // somewhere else.
            let next_best = alike_to
                .iter()
                .filter(|(_, k)| {
                    (lost[*k].1 - lost[best.1].1).hypot(lost[*k].2 - lost[best.1].2) > SAME_SPOT_PX
                })
                .map(|(alike, _)| *alike)
                .fold(f64::MIN, f64::max);
            if best.0 >= REFIND_LIKENESS && best.0 - next_best >= REFIND_MARGIN {
                let id = lost[best.1].0;
                if let Some(point) = self.map.get_mut(id) {
                    let unseen_since = point.last_seen;
                    point.tracked = true;
                    point.last_seen = self.frame_count;
                    taken[best.1] = true;
                    self.frame_report.map_refound += 1;
                    track.map_point = Some(id);
                    track.map_misses = 0;
                    track.forget_sightings();
                    track.placed_at = 0.0;
                    track.returned = (self.frame_count.saturating_sub(unseen_since) >= LONG_UNSEEN)
                        .then_some((id, unseen_since, self.frame_count));
                }
            }
        }
    }

    /// Whether points seen at these places (normalized coordinates) cover
    /// enough of the frame to fix a pose: a clump in one corner does not.
    /// `share` is how much of the frame they must span each way.
    pub(super) fn spread_over_the_frame(&self, seen: &[Vec2], share: f64) -> bool {
        let (mut left, mut right) = (f64::MAX, f64::MIN);
        let (mut top, mut bottom) = (f64::MAX, f64::MIN);
        for point in seen {
            left = left.min(point.x);
            right = right.max(point.x);
            top = top.min(point.y);
            bottom = bottom.max(point.y);
        }
        let width = self.camera.width as f64 / self.camera.fx;
        let height = self.camera.height as f64 / self.camera.fy;
        right - left >= share * width && bottom - top >= share * height
    }

    /// Place in the map the tracks that can now be placed: those seen from
    /// two positions far enough apart for their sight lines to cross at a
    /// definite spot. `position_known` says whether this frame's position
    /// can be relied on for that (it cannot while the camera has, as far as
    /// can be told, only turned).
    pub(super) fn grow_map(
        &mut self,
        gray: &GrayImage,
        tracks: &mut [Track],
        position_known: bool,
    ) {
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let centre = pose_position(&self.current_pose);
        let scale = self.scale as f64;
        let pixel = 1.0 / self.camera.fx;
        // For describing the points placed in this picture (made when the
        // first one is), and which way is up in it.
        let mut describer: Option<Describer> = None;
        let up = self.up_in_the_camera();
        // Off the map a point is placed by the way as it was reckoned, which
        // may be this far off.
        let off = (!self.map_tracking)
            .then(|| self.metres.way_off())
            .flatten();
        let waits = self.frames_off_the_map < slip::WAITS_AT_MOST;
        for track in tracks.iter_mut() {
            let at = self
                .camera
                .normalize_point(track.point.x as f64, track.point.y as f64);
            let here = Sighting {
                frame: self.frame_count,
                rotation,
                centre,
                at,
            };
            if let Some(point) = track.map_point.and_then(|id| self.map.get_mut(id)) {
                point.last_seen = self.frame_count;
            }
            let Some(first) = track.first_seen else {
                if track.map_point.is_none() {
                    track.first_seen = Some(here);
                }
                continue;
            };
            if !position_known {
                continue;
            }
            let now = rotation.mul_vec(&Vec3::new(at.x, at.y, 1.0)).normalize();
            let line = |from: Sighting| {
                let then = from
                    .rotation
                    .mul_vec(&Vec3::new(from.at.x, from.at.y, 1.0))
                    .normalize();
                (from, then, then.dot(&now).clamp(-1.0, 1.0).acos())
            };
            // From where it was first seen, or, while its place is not well
            // known, from where it was last placed if that is further off by
            // now: the other end of a swing. (Placed so for good, points well
            // placed already strayed a little on the walks with known paths.)
            let (mut first, mut then, mut opened) = line(first);
            if let Some(other) = track
                .placed_from
                .filter(|_| track.placed_at < SETTLED_PARALLAX)
                .map(line)
                .filter(|other| other.2 > opened)
            {
                (first, then, opened) = other;
            }
            // Not yet wide enough to place it, or, if it is placed already,
            // not enough wider than last time to place it better.
            let wanted = if track.map_point.is_some() {
                REPLACING_GAIN * track.placed_at
            } else {
                PLACING_PARALLAX
            };
            if opened < wanted {
                continue;
            }
            let way = centre.sub(&first.centre).norm();
            if waits && off.is_some_and(|off| off > slip::LONG_ENOUGH * way) {
                continue;
            }
            let Some((place, far_then, far_now, gap)) =
                meeting_point(&first.centre, &then, &centre, &now)
            else {
                continue;
            };
            // In front of both views, at a believable distance, and the two
            // sight lines really do meet there.
            let nearest = MAP_POINT_MIN_DEPTH * scale;
            let farthest = MAP_POINT_MAX_DEPTH * scale;
            let believable = far_then >= nearest
                && far_now >= nearest
                && far_then <= farthest
                && far_now <= farthest
                && gap <= PLACING_GAP_PX * pixel * far_then.min(far_now);
            match track.map_point.and_then(|id| self.map.get_mut(id)) {
                Some(point) => {
                    // (A point of another part of the map is placed by
                    // that part's reckoning, not by this one's.)
                    if believable && point.island == self.island {
                        // How far off the camera was when the point's
                        // picture was cut was reckoned by where the point
                        // was taken to be. Placed nearer or further, it
                        // was that much nearer or further then too; left
                        // as it was, the point would be drawn the wrong
                        // size from here on, by as much as its distance
                        // has been put right.
                        let (was, is) = (
                            point.position.sub(&centre).norm(),
                            place.sub(&centre).norm(),
                        );
                        if let Some(looks) = point.looks.as_mut().filter(|_| was > 0.0) {
                            looks.from *= is / was;
                        }
                        point.position = place;
                        point.opened = opened;
                        point.placed = self.frame_count;
                        track.placed_at = opened;
                        track.first_seen = Some(first);
                        track.placed_from = Some(here);
                    }
                }
                None if believable => {
                    // What it looks like from here, this far off and with
                    // the camera held this way up.
                    let looks = Looks::cut(
                        &gray.data,
                        gray.width as usize,
                        gray.height as usize,
                        track.point.x.round() as i64,
                        track.point.y.round() as i64,
                        far_now,
                        rotation.mul_vec(&Vec3::new(1.0, 0.0, 0.0)),
                        place.sub(&centre).scale(1.0 / far_now),
                    );
                    // And written down at a few sizes, for when the tracker
                    // has lost its place.
                    let described = describer
                        .get_or_insert_with(|| {
                            Describer::new(&gray.data, gray.width as usize, gray.height as usize)
                        })
                        .describe(
                            track.point.x as f64,
                            track.point.y as f64,
                            upright_turn(&up, &at),
                        )
                        .map(Box::new);
                    track.map_point = Some(self.map.add(MapPoint {
                        position: place,
                        looks,
                        tracked: true,
                        last_seen: self.frame_count,
                        opened,
                        island: self.island,
                        born: self.frame_count,
                        placed: self.frame_count,
                        drawn: None,
                        described,
                    }));
                    track.map_misses = 0;
                    track.placed_at = opened;
                    track.placed_from = Some(here);
                    if let (Some(id), Some(off)) = (track.map_point, off) {
                        self.placed_by_reckoning.push((id, off / way));
                    }
                }
                None => {
                    // The sight lines miss each other: a wrong match, or
                    // something that moved. Start again from here.
                    track.first_seen = Some(here);
                }
            }
        }
    }

    /// Length of the baseline of `motion` in world units, from the points of
    /// the pair that are in the map: two views give each point's distance in
    /// baselines, the map gives it in world units, and the ratio is the
    /// baseline. `inliers[i]` is the match that `motion`'s point `i` came
    /// from, `track_of` the track of each match, `mapped` each track's place
    /// in the world. `None` with fewer than five such points.
    pub(super) fn baseline_from_map(
        &self,
        motion: &RelativeMotion,
        inliers: &[usize],
        track_of: &[usize],
        mapped: &[Option<Vec3>],
        r_wc_first: &Mat3,
        centre_first: &Vec3,
    ) -> Option<f64> {
        let to_first = r_wc_first.transpose();
        let mut baselines: Vec<f64> = inverse_depths(
            &motion.points1,
            &motion.points2,
            &motion.rotation,
            &motion.translation,
        )
        .into_iter()
        .filter(|(_, rho)| *rho > 0.0)
        .filter_map(|(i, rho)| {
            let world = mapped[track_of[inliers[i]]]?;
            let depth = to_first.mul_vec(&world.sub(centre_first)).z;
            (depth > 0.0).then_some(depth * rho)
        })
        .collect();
        if baselines.len() < 5 {
            return None;
        }
        order::middle_of(&mut baselines)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A grey picture in which no two places look alike: blocks of three
    /// pixels, each of a brightness of its own.
    fn picture(width: usize, height: usize) -> Vec<u8> {
        let mut image = vec![0u8; width * height];
        for y in 0..height {
            for x in 0..width {
                let cell = ((x / 3) as u32).wrapping_mul(73_856_093)
                    ^ ((y / 3) as u32).wrapping_mul(19_349_663);
                image[y * width + x] = 40 + (cell.wrapping_mul(2_654_435_761) >> 24) as u8 / 2;
            }
        }
        image
    }

    /// A tracker looking at `picture`, with one followed point at (80, 60)
    /// that has a place in the map, cut out of the picture there.
    fn following_one_point() -> (Tracker6DoF, GrayImage, Vec<Track>, u32) {
        let (w, h) = (160usize, 120usize);
        let image = picture(w, h);
        let mut tracker = Tracker6DoF::new(w as u32, h as u32);
        // Seen from as far off as it is now, the same way up: it should
        // look as it was cut.
        let id = tracker.map.add(MapPoint {
            position: Vec3::new(0.0, 0.0, 2.0),
            looks: Looks::cut(
                &image,
                w,
                h,
                80,
                60,
                2.0,
                Vec3::new(1.0, 0.0, 0.0),
                Vec3::new(0.0, 0.0, 1.0),
            ),
            tracked: true,
            last_seen: 0,
            opened: 0.1,
            island: 0,
            born: 0,
            placed: 0,
            drawn: None,
            described: None,
        });
        let mut track = Track::new(Point2::new(80.0, 60.0));
        track.map_point = Some(id);
        track.keyframe_point = Some(Point2::new(78.0, 60.0));
        tracker.frame_count = 10;
        (
            tracker,
            GrayImage::new(image, w as u32, h as u32),
            vec![track],
            id,
        )
    }

    #[test]
    fn a_part_met_again_gives_its_size_only_while_there_are_no_metres() {
        // The camera stands on a part of its own and meets an older one, by
        // which everything seems to be a quarter larger.
        let met = |in_metres: bool| {
            let mut tracker = Tracker6DoF::new(640, 480);
            if in_metres {
                tracker.metres.settled();
            }
            let older = tracker.place_anchor(Vec3::new(0.0, 0.0, 3.0)).unwrap();
            tracker.island = 4;
            let own = tracker.place_anchor(Vec3::new(0.0, 0.0, 2.0)).unwrap();
            let fit = MapFit {
                rotation: Mat3::identity(),
                centre: Vec3::new(0.1, 0.0, 0.0),
                fits: Vec::new(),
                fitting: 0,
                misfit: 0.0,
            };
            assert!(tracker.join_parts(&mut [], 0, &[], fit, 1.25));
            assert_eq!(tracker.island, 0);
            let (stayed, _, unscaled) = tracker.anchor(older).unwrap();
            assert!(stayed.sub(&Vec3::new(0.0, 0.0, 3.0)).norm() < 1e-12);
            assert_eq!(unscaled, 1.0);
            let (at, _, scaled) = tracker.anchor(own).unwrap();
            (at, scaled)
        };
        let (at, scaled) = met(false);
        assert!(at.sub(&Vec3::new(0.1, 0.0, 2.5)).norm() < 1e-12, "{at:?}");
        assert!((scaled - 1.25).abs() < 1e-12);
        let (at, scaled) = met(true);
        assert!(at.sub(&Vec3::new(0.1, 0.0, 2.0)).norm() < 1e-12, "{at:?}");
        assert!((scaled - 1.0).abs() < 1e-12);
    }

    #[test]
    fn a_followed_point_that_slipped_a_little_is_put_back_on_its_map_point() {
        let (mut tracker, gray, mut tracks, id) = following_one_point();
        tracker.hold_to_their_looks(&gray, &mut tracks);
        // It looks like its map point, and that is noted.
        let (of, alike, at) = tracks[0].looked.expect("looked at");
        assert_eq!((of, at), (id, 10));
        assert!(alike > 0.99);
        assert_eq!(tracker.frame_report.map_reseated, 0);

        // A jolt: the picture was smeared for two frames, and the point
        // came out of it five pixels along and one down.
        tracks[0].point = Point2::new(85.0, 61.0);
        tracker.frame_count = 13;
        tracker.hold_to_their_looks(&gray, &mut tracks);
        assert_eq!((tracks[0].point.x, tracks[0].point.y), (80.0, 60.0));
        assert_eq!(tracks[0].map_point, Some(id));
        assert_eq!(tracker.frame_report.map_reseated, 1);
        assert_eq!(tracker.frame_report.map_parted, 0);
        // Where the keyframe had it may be a slipped place as well.
        assert!(tracks[0].keyframe_point.is_none());
        assert!(tracker.map.get(id).unwrap().tracked);
    }

    #[test]
    fn one_followed_point_that_looks_unlike_its_map_point_is_not_parted_from_it() {
        // Its map point is not to be seen anywhere near: what is around it
        // may simply have changed (something nearer slid across what lies
        // behind). It stays, taken as it looks now.
        let (mut tracker, gray, mut tracks, id) = following_one_point();
        tracker.hold_to_their_looks(&gray, &mut tracks);
        tracks[0].point = Point2::new(110.0, 75.0);
        tracker.frame_count = 13;
        tracker.hold_to_their_looks(&gray, &mut tracks);
        assert_eq!((tracks[0].point.x, tracks[0].point.y), (110.0, 75.0));
        assert_eq!(tracks[0].map_point, Some(id));
        assert!(tracker.map.get(id).unwrap().tracked);
        let (_, alike, at) = tracks[0].looked.expect("looked at");
        assert_eq!(at, 13);
        assert!(alike < 0.7);
        assert_eq!(
            tracker.frame_report.map_parted + tracker.frame_report.map_reseated,
            0
        );
    }

    #[test]
    fn followed_points_that_all_slipped_out_of_reach_are_parted_from_their_map_points() {
        // A jolt: every one of them is somewhere else, further than its
        // map point is looked for.
        let (mut tracker, gray, mut tracks) = following_several_points();
        tracker.hold_to_their_looks(&gray, &mut tracks);
        let ids: Vec<u32> = tracks.iter().filter_map(|track| track.map_point).collect();
        for track in tracks.iter_mut() {
            track.point = Point2::new(track.point.x + 14.0, track.point.y + 17.0);
        }
        tracker.frame_count = 13;
        tracker.hold_to_their_looks(&gray, &mut tracks);
        // The followed points go on, as points that are not in the map;
        // the map points are free to be found again.
        assert!(tracks.iter().all(|track| track.map_point.is_none()));
        assert!(tracks.iter().all(|track| track.looked.is_none()));
        for id in ids {
            let point = tracker.map.get(id).expect("the map point stays");
            assert!(!point.tracked);
            assert_eq!(point.last_seen, 13);
        }
        assert_eq!(tracker.frame_report.map_parted, 8);
        assert_eq!(tracker.frame_report.map_reseated, 0);
    }

    /// Several followed points with places in the map, cut out of
    /// `picture` where they are.
    fn following_several_points() -> (Tracker6DoF, GrayImage, Vec<Track>) {
        let (w, h) = (160usize, 120usize);
        let image = picture(w, h);
        let mut tracker = Tracker6DoF::new(w as u32, h as u32);
        let mut tracks = Vec::new();
        for k in 0..8 {
            let (x, y) = (20 + 16 * k as i64, 30 + 8 * (k as i64 % 5));
            let id = tracker.map.add(MapPoint {
                position: Vec3::new(0.0, 0.0, 2.0),
                looks: Looks::cut(
                    &image,
                    w,
                    h,
                    x,
                    y,
                    2.0,
                    Vec3::new(1.0, 0.0, 0.0),
                    Vec3::new(0.0, 0.0, 1.0),
                ),
                tracked: true,
                last_seen: 0,
                opened: 0.1,
                island: 0,
                born: 0,
                placed: 0,
                drawn: None,
                described: None,
            });
            let mut track = Track::new(Point2::new(x as f32, y as f32));
            track.map_point = Some(id);
            tracks.push(track);
        }
        tracker.frame_count = 10;
        (tracker, GrayImage::new(image, w as u32, h as u32), tracks)
    }

    #[test]
    fn a_picture_gone_dull_is_doubted_before_the_points_in_it() {
        let (mut tracker, gray, mut tracks) = following_several_points();
        tracker.hold_to_their_looks(&gray, &mut tracks);
        assert!(tracks.iter().all(|track| track.looked.is_some()));

        // The next picture is out of focus: each pixel the mean of the
        // seven by seven about it. Nothing has moved, but nothing looks
        // like itself either.
        let (w, h) = (gray.width as usize, gray.height as usize);
        let mut dull = gray.data.clone();
        for y in 3..h - 3 {
            for x in 3..w - 3 {
                let mut sum = 0u32;
                for dy in 0..7 {
                    for dx in 0..7 {
                        sum += gray.data[(y + dy - 3) * w + x + dx - 3] as u32;
                    }
                }
                dull[y * w + x] = (sum / 49) as u8;
            }
        }
        let dull = GrayImage::new(dull, w as u32, h as u32);
        let (sharp, soft) = (fine_detail(&gray), fine_detail(&dull));
        assert!(soft.0 < DULLED * sharp.0 && soft.1 < DULLED * sharp.1);
        tracker.frame_count = 12;
        tracker.hold_to_their_looks(&dull, &mut tracks);
        // Every one of them stays as it was.
        assert!(tracks.iter().all(|track| track.map_point.is_some()));
        assert_eq!(
            tracker.frame_report.map_reseated + tracker.frame_report.map_parted,
            0
        );
        assert!(tracks
            .iter()
            .all(|track| track.looked.is_some_and(|(_, _, at)| at == 10)));

        // Sharp again: all is as it was, and is noted as such.
        tracker.frame_count = 14;
        tracker.hold_to_their_looks(&gray, &mut tracks);
        assert!(tracks.iter().all(|track| track
            .looked
            .is_some_and(|(_, alike, at)| at == 14 && alike > 0.99)));

        // But in a sharp picture, points that have all slipped are dealt
        // with, however many they are.
        for track in tracks.iter_mut() {
            track.point = Point2::new(track.point.x + 4.0, track.point.y - 3.0);
        }
        tracker.frame_count = 16;
        tracker.hold_to_their_looks(&gray, &mut tracks);
        assert_eq!(tracker.frame_report.map_reseated, 8);
        assert!(tracks.iter().all(|track| track.map_point.is_some()));
    }

    #[test]
    fn nothing_is_judged_in_a_smeared_picture_or_against_an_old_look() {
        let (mut tracker, gray, mut tracks, id) = following_one_point();
        tracker.hold_to_their_looks(&gray, &mut tracks);

        // The picture is moving five pixels a frame: whatever the point
        // looks like now says nothing.
        tracks[0].point = Point2::new(85.0, 61.0);
        tracker.frame_count = 12;
        tracker.blur_px = BLUR_SHARE * 5.0;
        tracker.hold_to_their_looks(&gray, &mut tracks);
        assert_eq!((tracks[0].point.x, tracks[0].point.y), (85.0, 61.0));
        assert_eq!(tracks[0].map_point, Some(id));
        assert_eq!(tracks[0].looked.map(|(_, _, at)| at), Some(10));

        // Sharp again, but long after the last look: the point may simply
        // be seen from somewhere else by now. How it looks is noted, and
        // it is judged against that from here on.
        tracker.blur_px = 0.0;
        tracker.frame_count = 10 + LOOKS_HOLD + 1;
        tracker.hold_to_their_looks(&gray, &mut tracks);
        assert_eq!(tracks[0].map_point, Some(id));
        assert_eq!((tracks[0].point.x, tracks[0].point.y), (85.0, 61.0));
        let (_, alike, at) = tracks[0].looked.expect("looked at");
        assert_eq!(at, 10 + LOOKS_HOLD + 1);
        assert!(alike < 0.7);
        assert_eq!(
            tracker.frame_report.map_reseated + tracker.frame_report.map_parted,
            0
        );
    }
}
