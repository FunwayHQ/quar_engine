//! Motion since the keyframe from matched points, as part of the 6DoF
//! tracker: the two explanations of the picture (the camera turned, or it
//! turned and travelled), which of them is taken up and how far, and what
//! the gyroscope adds.

use super::*;

/// Fewest inlier matches for a relative-pose estimate to be trusted.
pub(super) const MIN_POSE_INLIERS: usize = 8;

/// Fewer matches with the keyframe than this say nothing of how the camera
/// moved since it.
const MIN_KEYFRAME_MATCHES: usize = 8;

/// A keyframe is replaced once its points have moved by this fraction of the
/// image width (median), whether through rotation or translation.
pub(super) const KEYFRAME_SHIFT_FRACTION: f32 = 0.12;

/// A keyframe is replaced after this many frames regardless of motion.
pub(super) const KEYFRAME_MAX_AGE: u32 = 45;

/// How far from where a pure rotation puts it a match may be and still count
/// as explained by the rotation, as a multiple of the RANSAC threshold. A
/// little wider than the threshold itself, because this is a distance in the
/// image (two directions) where the threshold applies across an epipolar
/// line (one direction).
pub(super) const TURN_TOLERANCE_FACTOR: f64 = 1.5;

/// Pairs of matches tried when fitting a pure rotation.
pub(super) const TURN_ITERATIONS: usize = 30;

/// A pure rotation is taken as the whole story when it explains at least
/// this share of the matches that the full (turn plus travel) solution
/// explains: TURN_SHARE_NUM / TURN_SHARE_DEN.
pub(super) const TURN_SHARE_NUM: usize = 9;
pub(super) const TURN_SHARE_DEN: usize = 10;

/// How far apart, in seconds, the gyroscope's clock and the camera's may
/// still be once the delay between them has been found. A difference in turn
/// rate between the keyframe and now, times this, is turning that the
/// gyroscope may have put in the wrong frame.
pub(super) const GYRO_TIMING_SLACK_S: f64 = 0.003;

/// With the gyroscope in use: the parallax below which travel is not taken
/// up at all, and from which it is taken at face value, as shares of
/// `min_parallax` (which is what the second is without a gyroscope, the
/// first being half of it).
pub(super) const GYRO_PARALLAX_NONE: f64 = 1.0 / 6.0;
pub(super) const GYRO_PARALLAX_FULL: f64 = 0.5;

/// Pairs of matches tried when solving for the direction of travel with the
/// rotation known.
pub(super) const TRAVEL_ITERATIONS: usize = 40;

/// How far an estimate may put the camera from where it was a frame ago: as
/// far as it has been moving per frame of late, and this share of the scene
/// distance more (a hand can speed a phone up by about that much within one
/// frame, when the scene is near). Further than that is not a camera moving
/// but a pair of views read the wrong way.
pub(super) const LEAP_ALLOWANCE: f64 = 0.03;

/// An estimate that lands in the same far place this many frames running is
/// taken at its word after all.
pub(super) const LEAP_REPEATS: u8 = 3;

/// The two explanations of the matches when the gyroscope predicts the turn.
pub(super) struct GyroAided {
    /// The camera turned and travelled: the motion, and the matches it explains.
    pub(super) full: Option<(RelativeMotion, Vec<usize>)>,
    /// The camera only turned.
    pub(super) turn: Option<RotationFit>,
    /// How far the picture's own turn is from the gyroscope's, in radians.
    pub(super) picture_correction: f64,
}

/// What `estimate_pose_with_keyframe` reports back to the frame loop.
pub(super) struct KeyframeUpdate {
    /// The view has changed enough that this frame should become the keyframe.
    pub(super) new_keyframe: bool,
    /// For each current track: `Some(true)` if the motion found explains it,
    /// `Some(false)` if it does not, `None` if it could not be judged.
    pub(super) agrees: Vec<Option<bool>>,
}

/// Motion between two views estimated from matched points: `x2 = R x1 + t`.
pub(super) struct RelativeMotion {
    /// Rotation taking first-view coordinates to second-view coordinates.
    pub(super) rotation: Mat3,
    /// Translation of the same transform, as a unit vector (its length is
    /// not observable from two views).
    pub(super) translation: Vec3,
    /// Inlier matches in normalized image coordinates.
    pub(super) points1: Vec<Vec2>,
    pub(super) points2: Vec<Vec2>,
    /// How the inliers support the chosen pose.
    pub(super) support: PoseSupport,
}

/// The rotation a share of the way from `a` to `b` (0 gives `a`, 1 gives `b`).
fn blend_rotations(a: &Mat3, b: &Mat3, share: f64) -> Mat3 {
    if share <= 0.0 {
        return *a;
    }
    if share >= 1.0 {
        return *b;
    }
    let step = rotation_vector(&b.mul(&a.transpose())).scale(share);
    rotation_from_vector(&step).mul(a)
}

/// Median angle (degrees) between corresponding rays once the rotation is
/// removed: how far apart the two viewpoints are, relative to scene depth.
fn median_parallax_deg(motion: &RelativeMotion) -> f64 {
    let mut angles: Vec<f64> = motion
        .points1
        .iter()
        .zip(motion.points2.iter())
        .map(|(p1, p2)| compute_parallax(p1, p2, &motion.rotation))
        .filter(|a| a.is_finite())
        .collect();
    if angles.is_empty() {
        return 0.0;
    }
    angles.sort_unstable_by(f64::total_cmp);
    angles[angles.len() / 2]
}

/// Median distance (pixels) between matched positions.
pub(super) fn median_displacement(from: &[Point2], to: &[Point2]) -> f32 {
    let mut distances: Vec<f32> = from
        .iter()
        .zip(to.iter())
        .map(|(a, b)| a.distance(b))
        .collect();
    if distances.is_empty() {
        return 0.0;
    }
    distances.sort_unstable_by(f32::total_cmp);
    distances[distances.len() / 2]
}

impl Tracker6DoF {
    /// Estimate the motion between two sets of matched pixel positions.
    ///
    /// Runs the configured Essential-matrix RANSAC, decomposes the result and
    /// selects the physically valid pose. Returns `None` when the matches do
    /// not support a reliable estimate (too few inliers, or a configuration
    /// the solver cannot handle such as an exactly static camera).
    pub(super) fn estimate_relative_motion(
        &self,
        points1: &[Point2],
        points2: &[Point2],
    ) -> Option<RelativeMotion> {
        let norm1 = self.normalize_points(points1);
        let norm2 = self.normalize_points(points2);
        self.estimate_relative_motion_normalized(&norm1, &norm2)
            .map(|(motion, _)| motion)
    }

    /// Pixel positions as normalized image coordinates.
    pub(super) fn normalize_points(&self, points: &[Point2]) -> Vec<Vec2> {
        points
            .iter()
            .map(|p| self.camera.normalize_point(p.x as f64, p.y as f64))
            .collect()
    }

    /// `estimate_relative_motion` for matches already in normalized
    /// coordinates. Also returns which of the matches the motion explains.
    pub(super) fn estimate_relative_motion_normalized(
        &self,
        norm1: &[Vec2],
        norm2: &[Vec2],
    ) -> Option<(RelativeMotion, Vec<usize>)> {
        let threshold = self.ransac_threshold_normalized();
        // Five points: also valid for planar scenes.
        let (e, inlier_indices) =
            compute_essential_5pt_ransac(norm1, norm2, self.config.ransac_iterations, threshold)?;

        // The camera's own motion moves every static point in view. A model
        // explained by only a handful of matches, or by fewer than half of
        // them, is more likely something moving through the scene.
        if inlier_indices.len() < MIN_POSE_INLIERS || inlier_indices.len() * 2 < norm1.len() {
            return None;
        }

        let inliers1: Vec<Vec2> = inlier_indices.iter().map(|&i| norm1[i]).collect();
        let inliers2: Vec<Vec2> = inlier_indices.iter().map(|&i| norm2[i]).collect();

        let (solution, support) =
            choose_valid_pose_with_support(&decompose_essential(&e), &inliers1, &inliers2)?;

        Some((
            RelativeMotion {
                rotation: solution.rotation,
                translation: solution.translation,
                points1: inliers1,
                points2: inliers2,
                support,
            },
            inlier_indices,
        ))
    }

    /// How far away the typical point of `motion` is from the first view,
    /// as an inverse distance in units of the baseline (so that the distance
    /// in baselines is one over this), or `None` if the translation is not
    /// observable in this pair of views.
    ///
    /// This is what fixes the length of the baseline when the map cannot:
    /// the typical point is taken to lie at a known distance (the scene
    /// distance when the map begins, afterwards as far as the mapped points
    /// in view were of late), and the baseline is that distance times this.
    /// `min_parallax_deg` is the smallest median parallax for which the
    /// translation direction is considered meaningful.
    pub(super) fn typical_inverse_depth(
        &self,
        motion: &RelativeMotion,
        parallax_deg: f64,
        min_parallax_deg: f64,
    ) -> Option<f64> {
        if parallax_deg <= min_parallax_deg {
            return None;
        }
        // Most of the consistent points must actually triangulate. During a
        // pure rotation they do not: their rays stay parallel.
        if motion.support.in_front * 2 < motion.support.total() {
            return None;
        }

        let mut rho: Vec<f64> = inverse_depths(
            &motion.points1,
            &motion.points2,
            &motion.rotation,
            &motion.translation,
        )
        .into_iter()
        .map(|(_, r)| r)
        .collect();
        if rho.len() < MIN_POSE_INLIERS {
            return None;
        }
        rho.sort_unstable_by(f64::total_cmp);
        let median_inverse_depth = rho[rho.len() / 2];
        if median_inverse_depth <= 0.0 {
            return None;
        }

        Some(median_inverse_depth)
    }

    /// How far away the typical point in view is taken to be when the map
    /// does not say, in world units.
    pub(super) fn assumed_scene_depth(&self) -> f64 {
        if self.map.len() == 0 {
            self.scale as f64
        } else {
            self.scene_depth_lately
        }
    }

    /// Estimate pose relative to the current keyframe.
    ///
    /// The pose is computed from the motion between the keyframe and the
    /// current frame and *set* relative to the keyframe's stored pose, rather
    /// than accumulated frame by frame:
    ///
    /// ```text
    /// x_curr = R x_kf + t                    (estimated)
    /// R_wc_curr = R_wc_kf * R^T
    /// C_curr    = C_kf + R_wc_kf * (-R^T t) * baseline
    /// ```
    ///
    /// so noise does not build up while the keyframe stays the same, and a
    /// frame for which the estimate fails costs nothing once the next one
    /// succeeds. Frame-to-frame motion is only used as a fallback to keep the
    /// orientation going when the keyframe cannot be matched.
    ///
    /// `keyframe_points[i]` is where `curr_points[i]` was in the keyframe
    /// (`None` for points that did not exist yet), and `mapped[i]` its place
    /// in the world if it has one.
    ///
    /// Returns what was made of the frame, and whether it should become the
    /// new keyframe.
    pub(super) fn estimate_pose_with_keyframe(
        &mut self,
        prev_points: &[Point2],
        curr_points: &[Point2],
        keyframe_points: &[Option<Point2>],
        mapped: &[Option<Vec3>],
        gyro_prior: Option<Mat3>,
    ) -> KeyframeUpdate {
        // 1. Correspondences between the keyframe and the current frame,
        //    remembering which track each belongs to.
        let mut track_of = Vec::with_capacity(curr_points.len());
        let mut kf_matched = Vec::with_capacity(curr_points.len());
        let mut curr_kf_points = Vec::with_capacity(curr_points.len());
        for (track, (kf, curr)) in keyframe_points.iter().zip(curr_points.iter()).enumerate() {
            if let Some(kf) = kf {
                track_of.push(track);
                kf_matched.push(*kf);
                curr_kf_points.push(*curr);
            }
        }
        let mut agrees: Vec<Option<bool>> = vec![None; curr_points.len()];
        let mut judge = |explained: &[usize]| {
            let mut explained_match = vec![false; track_of.len()];
            for &k in explained {
                explained_match[k] = true;
            }
            for (k, &track) in track_of.iter().enumerate() {
                agrees[track] = Some(explained_match[k]);
            }
        };

        let enough = kf_matched.len() >= MIN_KEYFRAME_MATCHES;
        let norm_kf = self.normalize_points(&kf_matched);
        let norm_curr = self.normalize_points(&curr_kf_points);

        // 2. Two explanations of how the matches moved since the keyframe:
        //    the camera turned and travelled (five unknowns), or it only
        //    turned (three).
        let threshold = self.ransac_threshold_normalized();
        let turn_tolerance = TURN_TOLERANCE_FACTOR * threshold;
        // With the gyroscope: how far the picture's own turn is from the one
        // the gyroscope predicts, in radians.
        let mut picture_correction = 0.0;
        let (full, turn) = match gyro_prior {
            Some(r_gyro) if enough => {
                // The gyroscope has already said how the camera turned. What
                // the picture adds is the direction of travel, and a small
                // correction to the gyroscope's rotation.
                let aided = self.motion_with_known_turn(
                    &norm_kf,
                    &norm_curr,
                    &r_gyro,
                    threshold,
                    turn_tolerance,
                );
                picture_correction = aided.picture_correction;
                (aided.full, aided.turn)
            }
            _ if enough => (
                self.estimate_relative_motion_normalized(&norm_kf, &norm_curr),
                fit_rotation_ransac(&norm_kf, &norm_curr, turn_tolerance, TURN_ITERATIONS),
            ),
            _ => (None, None),
        };

        // The turn alone is the whole story when it explains nearly all the
        // matches the full solution does. Then the full solution's travel is
        // noise, and so is the part of its rotation that trades against that
        // travel: with no real travel, a turn error can pass as a sideways
        // step at no cost, which is what makes the pose of a camera that
        // only turns wobble.
        let turn_explains = match (&turn, &full) {
            (Some(turn), Some((_, full_inliers))) => {
                turn.inliers.len() * TURN_SHARE_DEN >= full_inliers.len() * TURN_SHARE_NUM
            }
            // No full solution (an exactly still camera defeats it): the
            // turn stands if it explains most of the matches.
            (Some(turn), None) => {
                turn.inliers.len() >= MIN_POSE_INLIERS && turn.inliers.len() * 2 >= kf_matched.len()
            }
            (None, _) => false,
        };

        // Parallax (keyframe to current view) at which the position is taken
        // at face value, and below which it is not trusted at all. In
        // between, the offset from the keyframe is faded in, so the position
        // neither jumps when the threshold is crossed nor picks up noise.
        //
        // The levels are there because the picture alone cannot tell a
        // little travel from a turn. With the gyroscope vouching for the
        // turn it can, down to the gyroscope's own error, so both levels are
        // a third as high: left where they are, the first part of every
        // step would still be taken for a turn, and the orientation with it.
        let (parallax_none, parallax_full) = if gyro_prior.is_some() {
            (
                GYRO_PARALLAX_NONE * self.config.min_parallax,
                GYRO_PARALLAX_FULL * self.config.min_parallax,
            )
        } else {
            (0.5 * self.config.min_parallax, self.config.min_parallax)
        };

        // How much of the travel the full solution measures is taken up:
        // 0 for a turn only, 1 for the travel in full. In between, the pose
        // is a mixture of the two explanations, so that it passes from
        // "turned" to "turned and travelled" without a step and the picture
        // stays explained all the way.
        //
        // Without the gyroscope, a turn that explains the matches is the
        // whole story; otherwise travel is taken up as its parallax grows.
        //
        // With the gyroscope there is a second question. A camera moving
        // past a scene that is flat or far away looks just like a camera
        // turning, and the picture cannot tell the two apart; the gyroscope
        // can. Where the picture's turn is more than the gyroscope measured,
        // the difference is travel. It is taken up between its two levels
        // of parallax, raised by what the gyroscope's timing may be off
        // where the turn rate has changed since the keyframe. And where the picture itself
        // shows travel (no turn explains it), the gyroscope makes even a
        // little of it measurable, so it is taken in full.
        let gyro_slack = (GYRO_TIMING_SLACK_S
            * self.gyro_rate.sub(&self.gyro_rate_at_keyframe).norm())
        .to_degrees();
        let mut gyro_contradicted = false;
        let travel_share = match (&turn, &full) {
            (_, None) => 0.0,
            (None, Some(_)) => 1.0,
            // A turn that accounts for less than half of what the full
            // solution does is no explanation to mix in.
            (Some(turn), Some((_, full_inliers)))
                if turn.inliers.len() * 2 < full_inliers.len() =>
            {
                1.0
            }
            (Some(turn), Some((motion, full_inliers))) => {
                let parallax = median_parallax_deg(motion);
                let taken_up = |slack: f64| {
                    ((parallax - parallax_none - slack) / (parallax_full - parallax_none))
                        .clamp(0.0, 1.0)
                };
                match (gyro_prior.is_some(), turn_explains) {
                    (true, true) => {
                        if full_inliers.len() * 10 < turn.inliers.len() * 8 {
                            // Travel with the gyroscope's turn explains
                            // clearly fewer matches than a turn of the
                            // picture's own choosing: the gyroscope is
                            // contradicted. The picture is followed, and
                            // this frame is held against the gyroscope.
                            gyro_contradicted = picture_correction.to_degrees()
                                > self.config.min_parallax + gyro_slack;
                            0.0
                        } else {
                            taken_up(gyro_slack)
                        }
                    }
                    (true, false) => 1.0,
                    (false, true) => 0.0,
                    (false, false) => taken_up(0.0),
                }
            }
        };
        let turned_only = match (&turn, &full) {
            (Some(_), Some(_)) => travel_share <= 0.0,
            (Some(_), None) => turn_explains,
            (None, _) => false,
        };

        self.frame_report = FrameReport {
            mode: "unmatched",
            new_keyframe: false,
            matches: kf_matched.len() as u32,
            turn_inliers: turn.as_ref().map_or(0, |t| t.inliers.len() as u32),
            travel_inliers: full.as_ref().map_or(0, |(_, inliers)| inliers.len() as u32),
            parallax_deg: 0.0,
            travel_share: 0.0,
            gyro_gap_deg: picture_correction.to_degrees() as f32,
            gyro_used: gyro_prior.is_some() && !gyro_contradicted,
            gyro_evidence: "",
            map_points: 0,
            map_refound: 0,
            map_size: 0,
            map_reseated: 0,
            map_parted: 0,
            relocalized: false,
            ..FrameReport::default()
        };

        let r_wc_kf = quaternion_to_mat3(&self.keyframe_pose.rotation);
        let centre_kf = pose_position(&self.keyframe_pose);

        match (turned_only, turn, full) {
            (true, Some(turn), full) => {
                // 3a. The camera has only turned since the keyframe: it is
                //     where the keyframe was taken, looking another way.
                let r_wc = r_wc_kf.mul(&turn.rotation.transpose());
                self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
                self.current_pose.translation = self.keyframe_pose.translation;
                self.last_max_parallax = 0.0;
                self.frame_report.mode = "turned";
                if self.reckoning {
                    self.metres.saw_no_way();
                }
                if gyro_contradicted {
                    // Its record since the keyframe is of no use any more.
                    self.gyro_since_keyframe = None;
                }
                // A match that the turn does not explain may still be a good
                // one: a near point shows parallax long before the scene as
                // a whole does, and it is exactly the match that will reveal
                // travel. Only matches that fit neither explanation count
                // against their track.
                let mut explained = turn.inliers.clone();
                if let Some((_, full_inliers)) = &full {
                    explained.extend_from_slice(full_inliers);
                }
                judge(&explained);
            }
            (_, turn, Some((motion, inliers))) => {
                // 3b. The camera has travelled as well.
                let parallax = median_parallax_deg(&motion);
                self.last_max_parallax = parallax;
                let mut explained = inliers.clone();

                // How far it travelled: by the map where enough of these
                // points are in it, since their distances are then known;
                // otherwise by the assumption about how far away the scene
                // is. If neither tells (too few points with depth), the
                // travel is left out altogether.
                let by_map = self
                    .baseline_from_map(&motion, &inliers, &track_of, mapped, &r_wc_kf, &centre_kf);
                let inverse_depth = self.typical_inverse_depth(&motion, parallax, 0.0);
                if let (Some(by_map), Some(inverse_depth)) = (by_map, inverse_depth) {
                    // What the map makes of the distance to the typical
                    // point in view is kept for when no mapped points are:
                    // the scene is then taken to be as far away as it was,
                    // not at the distance assumed when the map began, so
                    // that losing the map for a moment does not change the
                    // measure of travel.
                    let depth = by_map / inverse_depth;
                    if depth.is_finite() && depth > 0.0 {
                        self.scene_depth_lately = 0.8 * self.scene_depth_lately + 0.2 * depth;
                    }
                }
                if let Some(share) = inverse_depth.filter(|_| self.reckoning) {
                    let back = motion.rotation.transpose();
                    let course = r_wc_kf
                        .mul_vec(&back.mul_vec(&motion.translation).neg())
                        .normalize();
                    let assumed = self.assumed_scene_depth();
                    // While nobody knows how long a unit is, it is what the
                    // assumed distance makes it.
                    if let Some(units) = by_map
                        .map(|by_map| by_map / share)
                        .or_else(|| self.metres.depth().is_none().then_some(assumed))
                    {
                        self.metres.told_depth(units);
                    }
                    self.metres.saw_the_course(&course, share);
                }
                let depth = self
                    .metres
                    .depth()
                    .unwrap_or_else(|| self.assumed_scene_depth());
                let baseline = by_map.or_else(|| inverse_depth.map(|rho| depth * rho));
                let share = if baseline.is_some() {
                    travel_share
                } else {
                    0.0
                };

                // Orientation, relative to the keyframe: the full solution's
                // for as much of the travel as is taken up, the turn's for
                // the rest.
                let rotation = match &turn {
                    Some(turn) if share < 1.0 => {
                        explained.extend_from_slice(&turn.inliers);
                        blend_rotations(&turn.rotation, &motion.rotation, share)
                    }
                    _ => motion.rotation,
                };
                judge(&explained);
                let r_wc = r_wc_kf.mul(&rotation.transpose());
                self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
                self.frame_report.mode = "travelled";
                self.frame_report.parallax_deg = parallax as f32;
                self.frame_report.travel_share = share as f32;

                // Position.
                match baseline {
                    Some(baseline) if share > 0.0 => {
                        let offset = r_wc_kf
                            .mul_vec(
                                &motion
                                    .rotation
                                    .transpose()
                                    .mul_vec(&motion.translation)
                                    .neg(),
                            )
                            .scale(baseline * share);
                        self.current_pose.translation = [
                            (centre_kf.x + offset.x) as f32,
                            (centre_kf.y + offset.y) as f32,
                            (centre_kf.z + offset.z) as f32,
                        ];
                    }
                    // Indistinguishable from the keyframe's viewpoint.
                    _ => self.current_pose.translation = self.keyframe_pose.translation,
                }
                // Where the accelerometer has found its feet, the two are
                // one reckoning, and steadier than the picture alone.
                if let Some(way) = self.metres.way().filter(|_| self.reckoning) {
                    let at = centre_kf.add(&way);
                    self.current_pose.translation = [at.x as f32, at.y as f32, at.z as f32];
                }
            }
            _ => {
                // 3c. The keyframe could not be matched; the position stays.
                if let Some(r_gyro) = gyro_prior {
                    // The gyroscope still knows how the camera has turned.
                    let r_wc = r_wc_kf.mul(&r_gyro.transpose());
                    self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
                } else if let Some(motion) = self.estimate_relative_motion(prev_points, curr_points)
                {
                    // Keep the orientation going from the previous frame.
                    let r_wc_prev = quaternion_to_mat3(&self.current_pose.rotation);
                    let r_wc = r_wc_prev.mul(&motion.rotation.transpose());
                    self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
                }
            }
        }

        // 4. Replace the keyframe when the view has changed enough that few
        //    of its points remain, or it is old.
        let image_shift = median_displacement(&kf_matched, &curr_kf_points);
        let shift_limit =
            KEYFRAME_SHIFT_FRACTION * self.camera.width.max(self.camera.height) as f32;
        let lost_many = kf_matched.len() < MIN_KEYFRAME_MATCHES * 2
            || kf_matched.len() * 2 < self.keyframe_point_count;
        let too_old = self.frame_count.saturating_sub(self.keyframe_frame) > KEYFRAME_MAX_AGE;
        // And when it could not be matched at all. A keyframe taken while
        // the picture was smeared (a quick swing of the arm) notes its
        // points where the smear happened to put them, and nothing seen
        // afterwards fits that, however sharp. Its matches are still there
        // and its picture has not shifted, so without this it would stand
        // until it was old, with the position kept all the while and the
        // hand moving on.
        let unmatched = self.frame_report.mode == "unmatched";

        KeyframeUpdate {
            new_keyframe: image_shift > shift_limit || lost_many || too_old || unmatched,
            agrees,
        }
    }

    /// The farthest the camera can be taken to have moved since the frame
    /// before, in world units.
    pub(super) fn farthest_step(&self) -> f64 {
        self.recent_step + LEAP_ALLOWANCE * self.scale as f64
    }

    /// Hold back an estimate that puts the camera implausibly far from
    /// `last`, the pose of the frame before: the position is kept, and the
    /// orientation carried on by the turn between the two frames (from the
    /// gyroscope where it is in use, which the estimate's orientation then
    /// already is; otherwise from `prev_points` and `curr_points`, the same
    /// points in the two frames). Returns whether it was held back.
    ///
    /// Such a leap is what a wrong reading of two views looks like: a flat
    /// scene, or one far away, fits two different motions about equally, and
    /// which of them comes out ahead can change from one frame to the next.
    /// A camera that really is somewhere else stays there, so an estimate
    /// that keeps landing in the same place is believed.
    pub(super) fn hold_back_a_leap(
        &mut self,
        last: &Pose3D,
        prev_points: &[Point2],
        curr_points: &[Point2],
    ) -> bool {
        if !matches!(self.frame_report.mode, "turned" | "travelled") {
            self.leap_seen = None;
            return false;
        }
        let estimate = pose_position(&self.current_pose);
        let allowed = self.farthest_step();
        if estimate.sub(&pose_position(last)).norm() <= allowed {
            self.leap_seen = None;
            return false;
        }
        let repeats = match self.leap_seen {
            Some((at, count)) if estimate.sub(&at).norm() <= allowed => count + 1,
            _ => 1,
        };
        if repeats >= LEAP_REPEATS {
            self.leap_seen = None;
            return false;
        }
        self.leap_seen = Some((estimate, repeats));

        self.current_pose.translation = last.translation;
        if self.gyro_since_keyframe.is_none() {
            let before = self.normalize_points(prev_points);
            let now = self.normalize_points(curr_points);
            let tolerance = TURN_TOLERANCE_FACTOR * self.ransac_threshold_normalized();
            let mut r_wc = quaternion_to_mat3(&last.rotation);
            if let Some(turn) = fit_rotation_ransac(&before, &now, tolerance, TURN_ITERATIONS) {
                r_wc = r_wc.mul(&turn.rotation.transpose());
            }
            self.current_pose.rotation = rotation_matrix_to_quaternion(&r_wc);
        }
        self.frame_report.mode = "held";
        self.frame_report.travel_share = 0.0;
        true
    }

    /// Weigh every way of reading the gyroscope against this frame's matches
    /// with the keyframe (see `Gyro::weigh_matches`). `agrees` says which
    /// tracks the motion found for this frame explains: those are the
    /// matches the readings are held to. Returns whether the frame told
    /// anything.
    pub(super) fn weigh_the_gyroscope(
        &mut self,
        time_ms: f64,
        keyframe_points: &[Option<Point2>],
        points: &[Point2],
        agrees: &[Option<bool>],
    ) -> Weighing {
        if self.gyro.status() == GyroStatus::None {
            return Weighing::NoTime;
        }
        let threshold = self.ransac_threshold_normalized();
        let turn_tolerance = TURN_TOLERANCE_FACTOR * threshold;
        let (mut first, mut second) = (Vec::new(), Vec::new());
        let (mut all_first, mut all_second) = (Vec::new(), Vec::new());
        for ((keyframe_point, point), agrees) in
            keyframe_points.iter().zip(points.iter()).zip(agrees.iter())
        {
            let Some(keyframe_point) = keyframe_point else {
                continue;
            };
            let before = self
                .camera
                .normalize_point(keyframe_point.x as f64, keyframe_point.y as f64);
            let now = self.camera.normalize_point(point.x as f64, point.y as f64);
            all_first.push(before);
            all_second.push(now);
            if *agrees == Some(true) {
                first.push(before);
                second.push(now);
            }
        }
        // While the gyroscope is in use, the matches explained were found
        // with its help. Where they are few, that help may be the reason, and
        // a gyroscope gone wrong would be judged only by the matches that
        // happen to suit it: the picture is asked again without it.
        if self.gyro.status() == GyroStatus::Used && first.len() * 10 < all_first.len() * 6 {
            let mut explained = vec![false; all_first.len()];
            if let Some((_, inliers)) =
                self.estimate_relative_motion_normalized(&all_first, &all_second)
            {
                for i in inliers {
                    explained[i] = true;
                }
            }
            if let Some(turn) =
                fit_rotation_ransac(&all_first, &all_second, turn_tolerance, TURN_ITERATIONS)
            {
                for i in turn.inliers {
                    explained[i] = true;
                }
            }
            first.clear();
            second.clear();
            for (i, _) in explained.iter().enumerate().filter(|(_, &e)| e) {
                first.push(all_first[i]);
                second.push(all_second[i]);
            }
        }
        self.gyro
            .weigh_matches(time_ms, &first, &second, turn_tolerance, threshold)
    }

    /// The two explanations of the matches (travel as well, or a turn only)
    /// when the gyroscope predicts the turn as `r_gyro` (first-view to
    /// second-view coordinates), and how far the picture's own turn is from
    /// that prediction.
    pub(super) fn motion_with_known_turn(
        &self,
        norm1: &[Vec2],
        norm2: &[Vec2],
        r_gyro: &Mat3,
        threshold: f64,
        turn_tolerance: f64,
    ) -> GyroAided {
        // A turn only: take the predicted turn out of the first view's
        // points; what remains is the picture's correction to it.
        let turned: Vec<Vec2> = norm1
            .iter()
            .map(|p| {
                let ray = r_gyro.mul_vec(&Vec3::new(p.x, p.y, 1.0));
                if ray.z > 0.05 {
                    Vec2::new(ray.x / ray.z, ray.y / ray.z)
                } else {
                    // Turned out of view: far off to the side, where it can
                    // match nothing.
                    Vec2::new(1e6, 1e6)
                }
            })
            .collect();
        let fit = fit_rotation_ransac(&turned, norm2, turn_tolerance, TURN_ITERATIONS);
        let correction = fit
            .as_ref()
            .map_or(0.0, |fit| rotation_vector(&fit.rotation).norm());
        let turn = fit.map(|fit| RotationFit {
            rotation: fit.rotation.mul(r_gyro),
            inliers: fit.inliers,
        });

        // Travel as well: with the rotation known, two matches fix the
        // direction; then both are refined together, the rotation held close
        // to the gyroscope's.
        let full = travel_given_rotation(norm1, norm2, r_gyro, threshold, TRAVEL_ITERATIONS)
            .and_then(|(direction, inliers, _)| {
                if inliers.len() < MIN_POSE_INLIERS || inliers.len() * 2 < norm1.len() {
                    return None;
                }
                let points1: Vec<Vec2> = inliers.iter().map(|&i| norm1[i]).collect();
                let points2: Vec<Vec2> = inliers.iter().map(|&i| norm2[i]).collect();
                let (rotation, translation) = refine_with_rotation_prior(
                    r_gyro,
                    &direction,
                    &points1,
                    &points2,
                    GYRO_ROTATION_SIGMA,
                    MATCH_NOISE_PX / self.camera.fx,
                );
                let support = pose_support(&points1, &points2, &rotation, &translation);
                Some((
                    RelativeMotion {
                        rotation,
                        translation,
                        points1,
                        points2,
                        support,
                    },
                    inliers,
                ))
            });
        GyroAided {
            full,
            turn,
            picture_correction: correction,
        }
    }

    /// RANSAC inlier threshold in normalized image units (the units of the
    /// points passed to the Essential-matrix solvers).
    #[inline]
    pub(super) fn ransac_threshold_normalized(&self) -> f64 {
        let focal = 0.5 * (self.camera.fx + self.camera.fy);
        (self.config.ransac_threshold_px + self.blur_px) / focal
    }
}
