//! What is anchored glides to its place when the tracker corrects itself.
//!
//! The tracker puts itself right in one frame: a pose comes back onto the
//! map, drift is taken out, a part of the map is carried over into another.
//! Whatever stands on an anchor then stands in its right place, and gets
//! there in one step: 12 to 38 px between two frames on recordings from a
//! phone. The eye forgives a thing that is a little off far sooner than one
//! that jumps.
//!
//! So each frame is asked how the camera moved since the frame before by the
//! picture alone (the followed points, as far off as they were taken to be,
//! seen now: `note_the_points`, `Followed::motion`), which no correction has
//! a part in. As a rule the tracker's own account says the same, which is
//! soon told; where it does not, the motion is fitted to the points. From it
//! an anchor has a place where it would be seen had nothing been corrected.
//! Where the tracker's new account puts it further from there than
//! `STEP_PX`, the difference is kept and let go of over half a second
//! (`Glide`). The anchor's true place (`Tracker6DoF::anchor`) and the pose
//! are not touched, and nothing the tracker works out rests on this.
//!
//! What is not in view goes to its place at once: nobody sees it, and it is
//! where it belongs when it is looked at again.

use super::super::essential_pure::rotation_from_vector;
use super::*;

/// How long what is anchored takes to come (within a twentieth of the way)
/// to where a correction puts it, in seconds.
pub(super) const EASE_S: f64 = 0.5;

/// The ways that are left after `EASE_S`: (1 + x) exp(-x) is a twentieth.
const SETTLED: f64 = 4.744;

/// Below this many pixels, in a picture 640 along its longer side, a step is
/// left as it is: the pose's own unsteadiness from frame to frame, which a
/// glide would trail behind, is of that size.
const STEP_PX: f64 = 3.0;

/// A step along the line of sight shows as a change of size, a good deal
/// less than one across it does: it counts by this share.
const ALONG: f64 = 0.3;

/// The same for how what stands there is turned, in radians (a degree).
const STEP_TURN: f64 = 0.01745;

/// What is further than this from the middle of the view, by the cosine of
/// the angle (60 degrees), is out of it, however large.
pub(super) const IN_VIEW: f64 = 0.5;

/// This many followed points have to say the same of the camera's motion...
const LEAST_POINTS: usize = 8;
/// ...and this share of those there are.
const LEAST_SHARE: f64 = 0.4;
/// With fewer points than this placed in the map, the others are taken to be
/// as far off as the scene has been lately.
const PLACED_ENOUGH: usize = 16;

/// No way at all.
const NOWHERE: Vec3 = Vec3 {
    x: 0.0,
    y: 0.0,
    z: 0.0,
};

/// The tracker's own account of the camera's motion agrees with the picture
/// where the typical followed point is seen within this many pixels (of a
/// picture 640 along its longer side) of where that account has it, and
/// twice the picture's blur.
const AGREES_PX: f64 = 1.0;

/// How the camera moved between two frames, in the axes of the first.
#[derive(Debug, Clone, Copy)]
pub(super) struct Motion {
    /// The second camera's orientation.
    rotation: Mat3,
    /// Where it was.
    centre: Vec3,
}

/// The points followed from the last frame into this one: what says how the
/// camera moved, whatever the tracker makes of it.
#[derive(Debug, Clone)]
pub(super) struct Followed {
    /// Each point in the last camera's axes, as far off as the last pose
    /// had its place in the map, and where it is seen now.
    points: Vec<Vec3>,
    seen: Vec<Vec2>,
    /// The turn by the gyroscope, and the picture's blur in pixels.
    turn: Option<Mat3>,
    blur: f64,
    /// The last pose.
    before: (Mat3, Vec3),
    /// The part of the map the camera stands on was made larger since, and
    /// the camera's step with it: the two poses are not in one measure.
    pub(super) resized: bool,
}

impl Followed {
    /// The world is in other units.
    pub(super) fn rescaled(&mut self, factor: f64) {
        for point in &mut self.points {
            *point = point.scale(factor);
        }
        self.before.1 = self.before.1.scale(factor);
    }

    /// How the camera moved by the picture: as the tracker has it (`now`),
    /// where the points are seen where that puts them, and otherwise as fits
    /// them best. `None` where too few agree on anything.
    fn motion(&self, now: (&Mat3, &Vec3), camera: &CameraIntrinsics) -> Option<Motion> {
        let to_before = self.before.0.transpose();
        let told = Motion {
            rotation: to_before.mul(now.0),
            centre: to_before.mul_vec(&now.1.sub(&self.before.1)),
        };
        let long = camera.width.max(camera.height) as f64 / 640.0;
        let within = (AGREES_PX * long + 2.0 * self.blur) / camera.fx;
        let to_now = told.rotation.transpose();
        let mut off: Vec<f64> = self
            .points
            .iter()
            .zip(&self.seen)
            .map(|(point, seen)| {
                let p = to_now.mul_vec(&point.sub(&told.centre));
                if p.z > 0.0 {
                    (p.x / p.z - seen.x).hypot(p.y / p.z - seen.y)
                } else {
                    f64::MAX
                }
            })
            .collect();
        if off.len() < LEAST_POINTS {
            return None;
        }
        let typical = order::middle_of(&mut off)?;
        if !self.resized && typical <= within {
            return Some(told);
        }
        let prior = self.turn.map(|rotation| RotationPrior {
            rotation,
            sigma: GYRO_ROTATION_SIGMA,
        });
        pose_from_map(
            &self.points,
            &self.seen,
            None,
            &self.turn.unwrap_or_else(Mat3::identity),
            &Vec3::zero(),
            prior.as_ref(),
            (MATCH_NOISE_PX + self.blur) / camera.fx,
            (mapping::MAP_FIT_PX + 2.0 * self.blur) / camera.fx,
        )
        .filter(|fit| {
            fit.fitting >= LEAST_POINTS
                && fit.fitting as f64 >= LEAST_SHARE * self.points.len() as f64
        })
        .map(|fit| Motion {
            rotation: fit.rotation,
            centre: fit.centre,
        })
    }
}

/// An anchor as it was shown in the last frame, in that camera's axes.
#[derive(Debug, Clone, Copy)]
pub(super) struct Seen {
    place: Vec3,
    turned: Mat3,
    /// `Anchor::scaled` then: what stands there is as many times larger.
    scaled: f64,
}

/// What is left of the way to where an anchor belongs, and how fast it is
/// being let go of: a spring that does not swing past. It starts from rest,
/// or from however it was moving, and so never jerks, also where one
/// correction follows upon another.
#[derive(Debug, Clone, Copy)]
pub(super) struct Glide {
    /// From where the anchor belongs to where it is shown, in the world.
    way: Vec3,
    speed: Vec3,
    /// The same for how it is turned, as rotation vectors.
    turn: Vec3,
    turning: Vec3,
}

impl Glide {
    pub(super) const DONE: Glide = Glide {
        way: NOWHERE,
        speed: NOWHERE,
        turn: NOWHERE,
        turning: NOWHERE,
    };

    fn is_done(&self) -> bool {
        self.way.norm() == 0.0 && self.turn.norm() == 0.0
    }

    /// `seconds` go by. `takes` is how long the whole of it takes.
    fn pass(&mut self, seconds: f64, takes: f64) {
        let rate = SETTLED / takes;
        let left = (-rate * seconds).exp();
        for (way, speed) in [
            (&mut self.way, &mut self.speed),
            (&mut self.turn, &mut self.turning),
        ] {
            let pull = speed.add(&way.scale(rate)).scale(seconds);
            let now = way.add(&pull).scale(left);
            *speed = speed.sub(&pull.scale(rate)).scale(left);
            *way = now;
        }
    }

    /// The world is turned and made larger under it.
    pub(super) fn carried(&mut self, turn: &Mat3, size: f64) {
        self.way = turn.mul_vec(&self.way).scale(size);
        self.speed = turn.mul_vec(&self.speed).scale(size);
        self.turn = turn.mul_vec(&self.turn);
        self.turning = turn.mul_vec(&self.turning);
    }
}

impl Seen {
    /// The lens is `longer` times as long as it was taken to be.
    pub(super) fn seen_through(&mut self, longer: f64) {
        self.place.z *= longer;
    }

    /// What stands at `position`, turned by `turned`, from a camera.
    pub(super) fn from(pose: &Pose3D, position: &Vec3, turned: &Mat3, scaled: f64) -> Self {
        let to_camera = quaternion_to_mat3(&pose.rotation).transpose();
        Self {
            place: to_camera.mul_vec(&position.sub(&pose_position(pose))),
            turned: to_camera.mul(turned),
            scaled,
        }
    }

    /// The world is in other units.
    pub(super) fn rescaled(&mut self, factor: f64) {
        self.place = self.place.scale(factor);
        self.scaled *= factor;
    }
}

impl Tracker6DoF {
    /// Note the points followed into this frame, for telling how the camera
    /// moved by the picture alone. How right the map and the last pose are
    /// matters little for that: over one frame's motion a distance that is
    /// 10% out moves a point by a tenth of its shift.
    pub(super) fn note_the_points(
        &mut self,
        before: &[Point2],
        now: &[Point2],
        mapped: &[Option<Vec3>],
        gyro_turn: Option<&Mat3>,
    ) {
        self.followed = None;
        if self.ease_s <= 0.0 || self.anchors.iter().all(|anchor| anchor.is_none()) {
            return;
        }
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let to_camera = rotation.transpose();
        let centre = pose_position(&self.current_pose);
        let depths: Vec<Option<f64>> = mapped
            .iter()
            .map(|point| {
                point
                    .map(|point| to_camera.mul_vec(&point.sub(&centre)).z)
                    .filter(|&depth| depth > 0.0)
            })
            .collect();
        let enough = depths.iter().flatten().count() >= PLACED_ENOUGH;
        let usual = self.assumed_scene_depth();
        let (mut points, mut seen) = (Vec::new(), Vec::new());
        for ((from, to), depth) in before.iter().zip(now).zip(&depths) {
            let depth = match depth {
                Some(depth) => *depth,
                None if !enough => usual,
                None => continue,
            };
            let ray = self.camera.normalize_point(from.x as f64, from.y as f64);
            points.push(Vec3::new(ray.x * depth, ray.y * depth, depth));
            seen.push(self.camera.normalize_point(to.x as f64, to.y as f64));
        }
        self.followed = Some(Followed {
            points,
            seen,
            turn: gyro_turn.copied(),
            blur: self.blur_px,
            before: (rotation, centre),
            resized: false,
        });
    }

    /// Where each anchor is shown in this frame: on its place, or on the way
    /// there. Once a frame, after everything else about it is settled.
    pub(super) fn ease_the_anchors(&mut self, seconds: f64) {
        let pose = self.current_pose;
        let rotation = quaternion_to_mat3(&pose.rotation);
        let centre = pose_position(&pose);
        let motion = self
            .followed
            .take()
            .and_then(|followed| followed.motion((&rotation, &centre), &self.camera));
        // Pixels of a picture 640 along its longer side, per radian or so.
        let focal = self.camera.fx * 640.0 / self.camera.width.max(self.camera.height) as f64;
        let mut largest = 0.0_f64;
        for anchor in self.anchors.iter_mut().flatten() {
            if self.ease_s <= 0.0 {
                anchor.glide = Glide::DONE;
                continue;
            }
            if let Some(motion) = &motion {
                // Where it would be seen now had nothing been corrected; as
                // much further off as it was made larger.
                let back = motion.rotation.transpose();
                let larger = anchor.scaled / anchor.seen.scaled;
                let expected = back
                    .mul_vec(&anchor.seen.place.sub(&motion.centre))
                    .scale(larger);
                let to_camera = rotation.transpose();
                let belongs = to_camera.mul_vec(&anchor.position.sub(&centre));
                let away = expected.norm().max(1e-9);
                let in_view = |place: &Vec3| place.z > IN_VIEW * place.norm();
                if in_view(&expected) || in_view(&belongs) {
                    let as_shown = belongs.add(&to_camera.mul_vec(&anchor.glide.way));
                    let step = expected.sub(&as_shown);
                    let sight = expected.scale(1.0 / away);
                    let along = step.dot(&sight);
                    let across = step.sub(&sight.scale(along)).norm();
                    let px = focal * across.hypot(ALONG * along) / away;
                    // How what stands there is turned, the same way.
                    let expected_turned = rotation.mul(&back.mul(&anchor.seen.turned));
                    let shown = rotation_from_vector(&anchor.glide.turn).mul(&anchor.turned);
                    let turn = rotation_vector(&expected_turned.mul(&shown.transpose())).norm();
                    if px > STEP_PX || turn > STEP_TURN {
                        anchor.glide.way = rotation.mul_vec(&expected.sub(&belongs));
                        anchor.glide.turn =
                            rotation_vector(&expected_turned.mul(&anchor.turned.transpose()));
                        largest = largest.max(px);
                    }
                } else {
                    anchor.glide = Glide::DONE;
                }
            }
            if !anchor.glide.is_done() {
                anchor.glide.pass(seconds, self.ease_s);
                let far = anchor.position.sub(&centre).norm().max(1e-9);
                if focal * anchor.glide.way.norm() < 0.05 * far && anchor.glide.turn.norm() < 1e-4 {
                    anchor.glide = Glide::DONE;
                }
            }
            let (position, turned) = anchor.shown();
            anchor.seen = Seen::from(&pose, &position, &turned, anchor.scaled);
        }
        self.frame_report.eased_px = largest as f32;
    }

    /// Where an anchor is to be shown now, as `anchor` gives where it
    /// belongs: the same, but for the half second after a correction, in
    /// which it glides there from where it was seen.
    pub fn anchor_shown(&self, id: u32) -> Option<(Vec3, Mat3, f64)> {
        self.anchors
            .get(id as usize)
            .and_then(|anchor| anchor.as_ref())
            .map(|anchor| {
                let (position, turned) = anchor.shown();
                (position, turned, anchor.scaled)
            })
    }

    /// How long what is anchored takes to glide to where a correction puts
    /// it, in seconds (half a second unless set); 0 has it step there.
    pub fn set_anchor_easing(&mut self, seconds: f64) {
        if seconds.is_finite() {
            self.ease_s = seconds.clamp(0.0, 5.0);
        }
    }

    /// See `set_anchor_easing`.
    pub fn anchor_easing(&self) -> f64 {
        self.ease_s
    }
}

impl Anchor {
    /// Its place and turn with what is left of its glide.
    fn shown(&self) -> (Vec3, Mat3) {
        if self.glide.is_done() {
            return (self.position, self.turned);
        }
        (
            self.position.add(&self.glide.way),
            rotation_from_vector(&self.glide.turn).mul(&self.turned),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A tracker with something anchored two units ahead.
    fn with_an_anchor() -> (Tracker6DoF, u32) {
        let mut tracker = Tracker6DoF::new(640, 480);
        let id = tracker.place_anchor(Vec3::new(0.1, 0.0, 2.0)).unwrap();
        (tracker, id)
    }

    /// The picture says that the camera moved by `step` since the last
    /// frame, in which it stood at the tracker's present pose: points two
    /// units ahead, seen from there.
    fn followed(tracker: &Tracker6DoF, step: Vec3) -> Option<Followed> {
        let points: Vec<Vec3> = (0..25)
            .map(|i| {
                let (x, y) = ((i % 5) as f64 - 2.0, (i / 5) as f64 - 2.0);
                Vec3::new(0.3 * x, 0.2 * y, 2.0 + 0.1 * x)
            })
            .collect();
        let seen = points
            .iter()
            .map(|point| point.sub(&step))
            .map(|p| Vec2::new(p.x / p.z, p.y / p.z))
            .collect();
        Some(Followed {
            points,
            seen,
            turn: None,
            blur: 0.0,
            before: (
                quaternion_to_mat3(&tracker.current_pose.rotation),
                pose_position(&tracker.current_pose),
            ),
            resized: false,
        })
    }

    /// The camera did not move, by the picture.
    fn still(tracker: &Tracker6DoF) -> Option<Followed> {
        followed(tracker, Vec3::zero())
    }

    /// Where the anchor is shown from the camera.
    fn seen(tracker: &Tracker6DoF, id: u32) -> Vec3 {
        let (position, _, _) = tracker.anchor_shown(id).unwrap();
        position.sub(&pose_position(&tracker.current_pose))
    }

    #[test]
    fn a_glide_starts_from_rest_and_is_over_in_half_a_second() {
        let mut glide = Glide {
            way: Vec3::new(1.0, 0.0, 0.0),
            ..Glide::DONE
        };
        let mut last = (1.0, 0.0);
        let mut fastest: f64 = 0.0;
        for frame in 1..=15 {
            glide.pass(1.0 / 30.0, EASE_S);
            let step = last.0 - glide.way.x;
            assert!(step > 0.0, "frame {frame}: it never turns back");
            fastest = fastest.max(step);
            // No jerk: from one frame to the next its step changes by no
            // more than a fifteenth of the way.
            assert!((step - last.1).abs() < 1.0 / 15.0, "frame {frame}");
            last = (glide.way.x, step);
        }
        assert!((glide.way.x - 0.05).abs() < 0.002, "{}", glide.way.x);
        assert!(fastest < 0.12, "{fastest}");
        // The same way however the time is cut up.
        let mut once = Glide {
            way: Vec3::new(1.0, 0.0, 0.0),
            ..Glide::DONE
        };
        once.pass(0.5, EASE_S);
        assert!((once.way.x - glide.way.x).abs() < 1e-9);
    }

    #[test]
    fn a_correction_of_the_pose_is_glided_and_the_cameras_own_motion_is_not() {
        let (mut tracker, id) = with_an_anchor();
        // The camera travels 5 cm to the right, and the picture says so:
        // the anchor is seen 5 cm further to the left at once.
        tracker.followed = followed(&tracker, Vec3::new(0.05, 0.0, 0.0));
        tracker.current_pose.translation = [0.05, 0.0, 0.0];
        tracker.ease_the_anchors(1.0 / 30.0);
        assert!(seen(&tracker, id).sub(&Vec3::new(0.05, 0.0, 2.0)).norm() < 1e-7);
        assert_eq!(tracker.frame_report.eased_px, 0.0);

        // Now the tracker puts its pose 10 cm aside while the picture stands
        // still: the anchor is still seen about where it was...
        tracker.followed = still(&tracker);
        tracker.current_pose.translation = [0.15, 0.0, 0.0];
        tracker.ease_the_anchors(1.0 / 30.0);
        let first = seen(&tracker, id);
        assert!((first.x - 0.05).abs() < 0.006, "{}", first.x);
        assert!(tracker.frame_report.eased_px > 20.0);
        // ...its true place is given as it is...
        let (belongs, _, _) = tracker.anchor(id).unwrap();
        assert!(belongs.sub(&Vec3::new(0.1, 0.0, 2.0)).norm() < 1e-12);
        // ...and it comes there, a little each frame, within a second.
        let mut last = first.x;
        for frame in 0..30 {
            tracker.followed = still(&tracker);
            tracker.ease_the_anchors(1.0 / 30.0);
            let now = seen(&tracker, id).x;
            assert!(now <= last + 1e-9 && last - now < 0.012, "frame {frame}");
            last = now;
        }
        assert!((last + 0.05).abs() < 1e-3, "{last}");
        for _ in 0..30 {
            tracker.ease_the_anchors(1.0 / 30.0);
        }
        assert_eq!(tracker.anchor_shown(id).unwrap().0, belongs);
    }

    #[test]
    fn what_is_carried_with_the_camera_or_out_of_view_does_not_glide() {
        // The part of the map the tracker stands on is carried over with
        // its anchor, turned and at another size: the anchor lies to the
        // camera as it did, at that size, and nothing moves in the picture.
        let (mut tracker, id) = with_an_anchor();
        let turn = rotation_from_vector(&Vec3::new(0.0, 0.2, 0.0));
        let shift = Vec3::new(0.3, 0.0, -0.1);
        tracker.followed = still(&tracker);
        tracker.carry_anchors(None, 0, &turn, 0.8, &shift);
        tracker.current_pose.rotation = rotation_matrix_to_quaternion(&turn);
        tracker.current_pose.translation = [0.3, 0.0, -0.1];
        tracker.ease_the_anchors(1.0 / 30.0);
        assert_eq!(tracker.frame_report.eased_px, 0.0);
        assert_eq!(
            tracker.anchor_shown(id).unwrap().0,
            tracker.anchor(id).unwrap().0
        );

        // Behind the camera before and after: it goes to its place at once.
        let (mut tracker, _) = with_an_anchor();
        let behind = tracker.place_anchor(Vec3::new(0.0, 0.0, -2.0)).unwrap();
        tracker.followed = still(&tracker);
        tracker.current_pose.translation = [0.4, 0.0, 0.0];
        tracker.ease_the_anchors(1.0 / 30.0);
        assert!(tracker.frame_report.eased_px > 20.0);
        assert_eq!(
            tracker.anchor_shown(behind).unwrap().0,
            tracker.anchor(behind).unwrap().0
        );
    }

    #[test]
    fn a_glide_keeps_its_place_in_the_picture_when_the_world_changes_its_units() {
        let (mut tracker, id) = with_an_anchor();
        tracker.followed = still(&tracker);
        tracker.current_pose.translation = [0.1, 0.0, 0.0];
        tracker.ease_the_anchors(1.0 / 30.0);
        let before = seen(&tracker, id);
        tracker.set_scale(3.0);
        let after = seen(&tracker, id);
        assert!(after.sub(&before.scale(2.0)).norm() < 1e-6);
        // And no step is seen in the frame after.
        tracker.followed = still(&tracker);
        tracker.ease_the_anchors(1.0 / 30.0);
        assert_eq!(tracker.frame_report.eased_px, 0.0);
    }

    #[test]
    fn switched_off_an_anchor_steps_to_its_place() {
        let (mut tracker, id) = with_an_anchor();
        assert_eq!(tracker.anchor_easing(), EASE_S);
        tracker.set_anchor_easing(f64::NAN);
        assert_eq!(tracker.anchor_easing(), EASE_S);
        tracker.set_anchor_easing(0.0);
        tracker.followed = still(&tracker);
        tracker.current_pose.translation = [0.1, 0.0, 0.0];
        tracker.ease_the_anchors(1.0 / 30.0);
        assert_eq!(
            tracker.anchor_shown(id).unwrap().0,
            tracker.anchor(id).unwrap().0
        );
    }
}
