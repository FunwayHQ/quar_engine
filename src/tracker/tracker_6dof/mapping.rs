//! The map's upkeep, as part of the 6DoF tracker: taking the pose from the
//! mapped points, finding lost points again, and placing new ones.

use super::keyframe::RelativeMotion;
use super::*;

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
/// beyond this, the ones not seen for longest are.
pub(super) const MAX_MAP_POINTS: usize = 1500;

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

/// After this many frames running in which the pose could not be taken from
/// the map (a third of a second), it may have come away from it: see
/// `Tracker6DoF::adrift`.
pub(super) const ADRIFT_AFTER: u32 = 10;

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
                if track.map_misses >= MAX_MAP_MISSES {
                    if let Some(id) = track.map_point.take() {
                        if track.placed_at > 0.0 {
                            // This track placed the point, and it is wrong.
                            self.map.remove(id);
                        } else if let Some(point) = self.map.get_mut(id) {
                            // The track had taken over a point mapped
                            // earlier and was not that point after all.
                            point.tracked = false;
                        }
                    }
                    track.map_misses = 0;
                    track.first_seen = None;
                    track.placed_at = 0.0;
                }
            }
        }
        true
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
        // The other part with the most followed points on it.
        let mut parts: Vec<(u32, usize)> = Vec::new();
        for track in tracks.iter() {
            let Some(point) = track.map_point.and_then(|id| self.map.get(id)) else {
                continue;
            };
            if point.island == self.island {
                continue;
            }
            match parts.iter_mut().find(|(island, _)| *island == point.island) {
                Some(entry) => entry.1 += 1,
                None => parts.push((point.island, 1)),
            }
        }
        let Some(&(other, _)) = parts
            .iter()
            .max_by_key(|(island, count)| (*count, u32::MAX - *island))
        else {
            return false;
        };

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
        let joined = self.pose_by_another_part(&world, &seen, &trust);
        let Some(fit) = joined else {
            // Not enough of it yet, or not where these points say. They
            // wait a while for more of their fellows, and are then let go.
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
                    track.first_seen = None;
                    track.placed_at = 0.0;
                }
            }
            return false;
        };

        let here = (
            quaternion_to_mat3(&self.current_pose.rotation),
            pose_position(&self.current_pose),
        );
        for (&index, &fits) in which.iter().zip(fit.fits.iter()) {
            tracks[index].map_misses = if fits { 0 } else { 1 };
        }
        if other < self.island {
            // The camera is where the older part says. A point that the
            // pose so far had at `p` was seen from `here`; seen the same
            // from the pose just found, it lies at
            // `fit.centre + fit.rotation here.rotation^T (p - here.centre)`.
            let turn = fit.rotation.mul(&here.0.transpose());
            let shift = fit.centre.sub(&turn.mul_vec(&here.1));
            self.map.carry_over(self.island, other, &turn, &shift);
            self.island = other;
            self.current_pose.rotation = rotation_matrix_to_quaternion(&fit.rotation);
            self.current_pose.translation = [
                fit.centre.x as f32,
                fit.centre.y as f32,
                fit.centre.z as f32,
            ];
            self.frame_report.map_points = fit.fitting as u32;
            self.rejoined = true;
            true
        } else {
            // The other part is the younger: it comes over, by the move
            // from the pose it gives to the pose that stands.
            let turn = here.0.mul(&fit.rotation.transpose());
            let shift = here.1.sub(&turn.mul_vec(&fit.centre));
            self.map.carry_over(other, self.island, &turn, &shift);
            false
        }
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
        let prior = RotationPrior {
            rotation: match self.gyro_since_keyframe {
                Some(turn) => quaternion_to_mat3(&self.keyframe_pose.rotation).mul(&turn),
                None => start_rotation,
            },
            sigma: if self.gyro_since_keyframe.is_some() {
                GYRO_ROTATION_SIGMA
            } else {
                ROTATION_SIGMA_AFTER_LOSS
            },
        };
        let fit = pose_from_map(
            world,
            seen,
            Some(trust),
            &start_rotation,
            &start_centre,
            Some(&prior),
            MATCH_NOISE_PX / self.camera.fx,
            MAP_FIT_PX / self.camera.fx,
        )?;
        let moved = fit.centre.sub(&start_centre).norm();
        let turned = rotation_vector(&start_rotation.transpose().mul(&fit.rotation)).norm();
        (fit.fitting >= MAP_POINTS_TO_START
            && fit.fitting * 2 >= world.len()
            && moved <= 0.5 * self.scale as f64
            && turned <= 0.14)
            .then_some(fit)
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
            lost.sort_unstable_by_key(|entry| std::cmp::Reverse(entry.3));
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
                    point.tracked = true;
                    point.last_seen = self.frame_count;
                    taken[best.1] = true;
                    self.frame_report.map_refound += 1;
                    track.map_point = Some(id);
                    track.map_misses = 0;
                    track.first_seen = None;
                    track.placed_at = 0.0;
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
        for track in tracks.iter_mut() {
            let at = self
                .camera
                .normalize_point(track.point.x as f64, track.point.y as f64);
            let here = Sighting {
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
            let then = first
                .rotation
                .mul_vec(&Vec3::new(first.at.x, first.at.y, 1.0))
                .normalize();
            let now = rotation.mul_vec(&Vec3::new(at.x, at.y, 1.0)).normalize();
            let opened = then.dot(&now).clamp(-1.0, 1.0).acos();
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
                        point.position = place;
                        point.opened = opened;
                        track.placed_at = opened;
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
                    );
                    track.map_point = Some(self.map.add(MapPoint {
                        position: place,
                        looks,
                        tracked: true,
                        last_seen: self.frame_count,
                        opened,
                        island: self.island,
                    }));
                    track.map_misses = 0;
                    track.placed_at = opened;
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
        baselines.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        Some(baselines[baselines.len() / 2])
    }
}
