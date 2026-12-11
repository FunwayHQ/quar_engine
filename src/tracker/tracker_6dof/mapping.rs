//! The map's upkeep, as part of the 6DoF tracker: taking the pose from the
//! mapped points, finding lost points again, and placing new ones.

use super::keyframe::RelativeMotion;
use super::*;

/// Map points are kept if their depth lies within these multiples of the
/// assumed scene depth.
pub(super) const MAP_POINT_MIN_DEPTH: f64 = 0.05;
pub(super) const MAP_POINT_MAX_DEPTH: f64 = 15.0;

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

/// At most this many lost points are looked for at a time, the most
/// recently seen first.
pub(super) const REFIND_MOST: usize = 400;

/// Mapped points needed, fitting and spread over this share of the frame
/// each way, for their own account of the camera's orientation to be shown
/// to the gyroscope as evidence. Fewer can place the camera while the
/// orientation is held, but say too little about the orientation themselves.
pub(super) const MAP_POINTS_FOR_EVIDENCE: usize = 30;
pub(super) const MAP_SPREAD_FOR_EVIDENCE: f64 = 0.5;

/// The mapped points must cover this share of the frame each way for a pose
/// to be taken from them at all.
pub(super) const MAP_SPREAD_FOR_POSE: f64 = 0.25;

/// What taking the pose from the map gave besides the pose.
pub(super) struct MapPose {
    /// The camera's orientation as the mapped points alone have it, held to
    /// nothing else: evidence about the camera's turning that owes nothing
    /// to the gyroscope. `None` if it was not asked for or the points are
    /// too few, or too close together, to say.
    pub(super) own_orientation: Option<Mat3>,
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
    /// take it if enough of them agree. Returns `None` if it was not taken.
    /// With `wants_evidence`, the mapped points are also asked for their own
    /// account of the orientation, to show to the gyroscope.
    pub(super) fn take_pose_from_map(
        &mut self,
        tracks: &mut [Track],
        wants_evidence: bool,
    ) -> Option<MapPose> {
        let mut which = Vec::new();
        let mut world = Vec::new();
        let mut seen = Vec::new();
        for (index, track) in tracks.iter().enumerate() {
            if let Some(point) = track.map_point.and_then(|id| self.map.get(id)) {
                which.push(index);
                world.push(point.position);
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
            return None;
        }

        let start_rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let start_centre = pose_position(&self.current_pose);
        // The orientation is held close to what is already known of it: the
        // gyroscope's word where there is one, otherwise the estimate from
        // the keyframe, which rests on every track and not only the mapped
        // ones. A handful of mapped points, perhaps all on one side of the
        // frame or all at one distance, can say where the camera is but
        // would trade a turn for a sideways move if left to.
        let prior = RotationPrior {
            rotation: match self.gyro_since_keyframe {
                Some(turn) => quaternion_to_mat3(&self.keyframe_pose.rotation).mul(&turn),
                None => start_rotation,
            },
            // After a loss the orientation is itself in doubt.
            sigma: if self.finding_the_map {
                20.0 * GYRO_ROTATION_SIGMA
            } else {
                GYRO_ROTATION_SIGMA
            },
        };
        let noise = MATCH_NOISE_PX / self.camera.fx;
        let fits_within = MAP_FIT_PX / self.camera.fx;
        let fit = pose_from_map(
            &world,
            &seen,
            &start_rotation,
            &start_centre,
            Some(&prior),
            noise,
            fits_within,
        )?;
        // Most of the mapped points must agree, and the answer must be near
        // where the search started: a pose far from the keyframe's estimate
        // is more likely a map gone wrong than a camera that jumped.
        let moved = fit.centre.sub(&start_centre).norm();
        let turned = rotation_vector(&start_rotation.transpose().mul(&fit.rotation)).norm();
        if fit.fitting < needed
            || fit.fitting * 2 < which.len()
            || moved > 0.5 * self.scale as f64
            || turned > 0.14
        {
            return None;
        }

        // The same points once more with the orientation held to nothing:
        // what they say of it by themselves. Not for the pose (a few points
        // would trade a turn for a step), but as a witness of the camera's
        // turning that the gyroscope has had no hand in.
        let own_orientation =
            if wants_evidence && !self.finding_the_map && fit.fitting >= MAP_POINTS_FOR_EVIDENCE {
                pose_from_map(
                    &world,
                    &seen,
                    &fit.rotation,
                    &fit.centre,
                    None,
                    noise,
                    fits_within,
                )
                .filter(|own| {
                    let fitting: Vec<Vec2> = seen
                        .iter()
                        .zip(own.fits.iter())
                        .filter(|(_, &fits)| fits)
                        .map(|(at, _)| *at)
                        .collect();
                    fitting.len() >= MAP_POINTS_FOR_EVIDENCE
                        && self.spread_over_the_frame(&fitting, MAP_SPREAD_FOR_EVIDENCE)
                })
                .map(|own| own.rotation)
            } else {
                None
            };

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
        Some(MapPose { own_orientation })
    }

    /// Let tracks that are not in the map take over mapped points that are
    /// no longer followed, where a track sits about where such a point
    /// should appear from the current pose and looks like it.
    pub(super) fn find_lost_map_points(&mut self, gray: &GrayImage, tracks: &mut [Track]) {
        let to_camera = quaternion_to_mat3(&self.current_pose.rotation).transpose();
        let centre = pose_position(&self.current_pose);
        let (width, height) = (gray.width as f64, gray.height as f64);
        let reach = width.max(height)
            * if self.finding_the_map {
                REFIND_REACH_AFTER_LOSS
            } else {
                REFIND_REACH
            };
        let nearest = MAP_POINT_MIN_DEPTH * self.scale as f64;

        // Where each lost point should appear, if it is in view at all.
        let mut lost: Vec<(u32, f64, f64, u32)> = Vec::new();
        for (id, point) in self.map.iter() {
            if point.tracked || point.looks.is_none() {
                continue;
            }
            let p = to_camera.mul_vec(&point.position.sub(&centre));
            if p.z < nearest {
                continue;
            }
            let x = self.camera.fx * p.x / p.z + self.camera.cx;
            let y = self.camera.fy * p.y / p.z + self.camera.cy;
            if x >= 0.0 && y >= 0.0 && x < width && y < height {
                lost.push((id, x, y, point.last_seen));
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
        for track in tracks.iter_mut().filter(|track| track.map_point.is_none()) {
            let (x, y) = (track.point.x as f64, track.point.y as f64);
            let (px, py) = (x.round() as i64, y.round() as i64);
            let mut best = (f64::MIN, usize::MAX);
            let mut next_best = f64::MIN;
            for k in 0..lost.len() {
                if taken[k] || (lost[k].1 - x).hypot(lost[k].2 - y) > reach {
                    continue;
                }
                let Some(looks) = self
                    .map
                    .get(lost[k].0)
                    .and_then(|point| point.looks.as_ref())
                else {
                    continue;
                };
                // The followed point may sit a pixel or two off the corner
                // the map point was cut around. (Searching widely there are
                // many candidates to try, so each is tried less finely.)
                let slack = if self.finding_the_map { 1 } else { 2 };
                let mut alike = f64::MIN;
                for dy in -slack..=slack {
                    for dx in -slack..=slack {
                        if let Some(value) = looks.likeness(&gray.data, w, h, px + dx, py + dy) {
                            alike = alike.max(value);
                        }
                    }
                }
                if alike > best.0 {
                    next_best = best.0;
                    best = (alike, k);
                } else if alike > next_best {
                    next_best = alike;
                }
            }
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
                    if believable {
                        point.position = place;
                        track.placed_at = opened;
                    }
                }
                None if believable => {
                    let looks = Patch::cut(
                        &gray.data,
                        gray.width as usize,
                        gray.height as usize,
                        track.point.x.round() as i64,
                        track.point.y.round() as i64,
                    );
                    track.map_point = Some(self.map.add(MapPoint {
                        position: place,
                        looks,
                        tracked: true,
                        last_seen: self.frame_count,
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
