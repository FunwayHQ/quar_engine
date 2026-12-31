//! A phone turned on its side, and back.
//!
//! The camera sits in the phone as before, but the browser gives its pictures
//! upright however the phone is held: from one picture to the next they come
//! turned by a quarter, in another shape, and the motion sensors are told
//! another angle of the screen. Taken as they are, nothing known in the old
//! pictures' pixels holds in the new ones, and the tracker used to begin again:
//! another world, in units of its own once more, and everything a page had
//! put down gone with the old one.
//!
//! So the tracker keeps to the way the phone was held when it began. A picture
//! that comes turned is turned back before it is looked at, the sensors'
//! readings are taken for the screen's angle of then, and only what is handed
//! out (the pose) or asked for (a point of the picture) is told for the
//! pictures as they are given.
//!
//! By how many quarters they are turned is asked of gravity, by which the
//! phone turns its screen, of the screen's angle, which may be told some
//! pictures earlier or later than they turn, and of the picture, which is much
//! like the one before it one way round and not the other.

use super::*;

/// The picture is compared in so many parts across and down.
const PARTS: usize = 8;

/// Gravity has a word on which way round a picture is where so much of it
/// lies in the picture's plane: not for a phone that looks straight down.
const LIES_IN_IT: f64 = 0.3;

/// The pictures may come upside down against the one before, the shape as it
/// was (the phone went from one side to the other). It is taken for so only
/// where gravity or the screen's angle says it: where the picture is more
/// like the one before that way: times `WORD` where the angle says so, and by
/// `WORD` for each of the two that says no.
const WORD: f32 = 1.5;

/// It is taken to have turned, whatever it is like, where one of them has
/// said so for so many pictures and the other has not said no.
const WAITS_FOR: u32 = 6;

/// How the pictures given are turned against the ones the tracker holds.
#[derive(Debug, Clone)]
pub(super) struct Turned {
    /// By so many quarters clockwise.
    quarters: u8,
    /// For so many pictures the other way has been said, and not denied.
    waited: u32,
    /// The screen's angle as the first picture came, and as it was told last
    /// (degrees).
    first: f64,
    told: f64,
}

impl Default for Turned {
    fn default() -> Self {
        Self {
            quarters: 0,
            waited: 0,
            first: f64::NAN,
            told: f64::NAN,
        }
    }
}

impl Turned {
    /// The angle a sensor's reading is to be taken with, where the page told
    /// it with `told` degrees, and the tracker has (`begun`) a picture.
    fn angle(&mut self, told: f64, begun: bool) -> f64 {
        if !told.is_finite() {
            return told;
        }
        self.told = told;
        if !begun || !self.first.is_finite() {
            self.first = told + 90.0 * self.quarters as f64;
        }
        self.first
    }

    /// Which of two ways round goes with the screen's angle.
    fn by_the_angle(&self, ways: [u8; 2]) -> Option<usize> {
        let quarters = ((self.first - self.told) / 90.0).round().rem_euclid(4.0);
        ways.into_iter().position(|way| way as f64 == quarters)
    }
}

/// Which of two ways round, opposite to each other, has the top of the
/// picture upwards, where `up` is that as the tracker holds the camera.
fn by_gravity(up: Option<Vec3>, ways: [u8; 2]) -> Option<usize> {
    let up = up?;
    let rises = if ways[0] == 0 { -up.y } else { -up.x };
    (rises.abs() > LIES_IN_IT).then_some((rises < 0.0) as usize)
}

/// The mean brightness of each part of a picture, by rows, about their mean,
/// from every `step`th pixel of every `step`th row.
fn parts(picture: &GrayImage, step: usize) -> [f32; PARTS * PARTS] {
    let mut sums = [0.0f32; PARTS * PARTS];
    let (across, down) = (
        picture.width as usize / PARTS,
        picture.height as usize / PARTS,
    );
    for (k, sum) in sums.iter_mut().enumerate() {
        let (left, top) = (k % PARTS * across, k / PARTS * down);
        let mut count = 0.0f32;
        for y in (top..top + down).step_by(step) {
            for x in (left..left + across).step_by(step) {
                *sum += picture.data[y * picture.width as usize + x] as f32;
                count += 1.0;
            }
        }
        *sum /= count.max(1.0);
    }
    let mean = sums.iter().sum::<f32>() / sums.len() as f32;
    sums.map(|sum| sum - mean)
}

/// Where a place of a square of `last + 1` across, as the tracker holds it,
/// lies once the square is turned by so many quarters clockwise.
fn place_turned(
    quarters: u8,
    (u, v): (usize, usize),
    [across, down]: [usize; 2],
) -> (usize, usize) {
    match quarters {
        1 => (down - v, u),
        2 => (across - u, down - v),
        3 => (v, across - u),
        _ => (u, v),
    }
}

impl Tracker6DoF {
    /// The angle of the screen a sensor's reading is to be taken with.
    pub(super) fn screen_angle(&mut self, told: f64) -> f64 {
        let begun = self.prev_pyramid.is_some();
        self.turned.angle(told, begun)
    }

    /// A frame given to the tracker as a grey picture, turned back to the way
    /// the phone was held as it began. `None` for one with no size or with
    /// fewer bytes than its size asks for. For one of quite another shape
    /// tracking begins again, with the lens fitted to it.
    pub(super) fn picture_of(&mut self, rgba: &[u8], width: u32, height: u32) -> Option<GrayImage> {
        let bytes = width as usize * height as usize * 4;
        if bytes == 0 || rgba.len() < bytes {
            return None;
        }
        let given = GrayImage::new(rgba_to_grayscale(&rgba[..bytes]), width, height);
        let camera = &self.camera;
        let upright = (width, height) == (camera.width, camera.height);
        let on_its_side = (height, width) == (camera.width, camera.height);
        let begun = self.prev_pyramid.is_some();
        if !(upright || on_its_side && begun) {
            // The same lens: its focal length goes with the longer side,
            // which a camera's sensor keeps however the phone is held.
            let camera = self.lens_given();
            let larger = width.max(height) as f64 / camera.width.max(camera.height).max(1) as f64;
            let fitted = CameraIntrinsics::new(
                camera.fx * larger,
                camera.fy * larger,
                camera.cx * width as f64 / camera.width.max(1) as f64,
                camera.cy * height as f64 / camera.height.max(1) as f64,
                width,
                height,
            );
            self.set_camera(fitted);
            return Some(given);
        }
        if begun {
            self.which_way_round(&given, if upright { [0, 2] } else { [1, 3] });
        }
        if self.turned.quarters == 0 {
            return Some(given);
        }
        let (width, height) = (self.camera.width as usize, self.camera.height as usize);
        let mut back = Vec::with_capacity(width * height);
        for v in 0..height {
            for u in 0..width {
                let (x, y) = place_turned(self.turned.quarters, (u, v), [width - 1, height - 1]);
                back.push(given.data[y * given.width as usize + x]);
            }
        }
        Some(GrayImage::new(back, width as u32, height as u32))
    }

    /// Which of two ways round, opposite to each other, the pictures come.
    fn which_way_round(&mut self, given: &GrayImage, ways: [u8; 2]) {
        let gravity = by_gravity(self.up.latest(), ways);
        let angle = self.turned.by_the_angle(ways);
        // How much more like the picture before it is the second way.
        let last = self.prev_pyramid.as_ref().and_then(|all| all.last());
        let more = last.map_or(1.0, |last| {
            let (last, now) = (parts(last, 1), parts(given, 4));
            let off = ways.map(|way| {
                let mut off = 1.0;
                for (k, was) in last.iter().enumerate() {
                    let (x, y) = place_turned(way, (k % PARTS, k / PARTS), [PARTS - 1; 2]);
                    off += (now[y * PARTS + x] - was).abs();
                }
                off
            });
            off[0] / off[1]
        });
        let turned = &mut self.turned;
        let is = match ways.iter().position(|way| *way == turned.quarters) {
            // Another shape: the screen has just been turned, by gravity.
            None => gravity.or(angle).unwrap_or((more > 1.0) as usize),
            Some(was) => {
                let other = 1 - was;
                let words = [gravity, angle];
                let said = words.contains(&Some(other));
                let agreed = said && !words.contains(&Some(was));
                turned.waited = if agreed { turned.waited + 1 } else { 0 };
                let mut more = if was == 0 { more } else { 1.0 / more };
                if angle == Some(other) {
                    more *= WORD;
                }
                for _ in words.iter().filter(|word| **word == Some(was)) {
                    more /= WORD;
                }
                if said && more > 1.0 || turned.waited > WAITS_FOR {
                    other
                } else {
                    was
                }
            }
        };
        if turned.quarters != ways[is] {
            turned.quarters = ways[is];
            turned.waited = 0;
        }
    }

    /// A pose of the camera as the tracker holds it, told for the pictures as
    /// they are given.
    pub(super) fn as_given(&self, pose: Pose3D) -> Pose3D {
        if self.turned.quarters == 0 {
            return pose;
        }
        let turn = Vec3::new(0.0, 0.0, -std::f64::consts::FRAC_PI_2);
        let turn = rotation_from_vector(&turn.scale(self.turned.quarters as f64));
        Pose3D {
            rotation: rotation_matrix_to_quaternion(&(quaternion_to_mat3(&pose.rotation) * turn)),
            translation: pose.translation,
        }
    }

    /// By how many degrees clockwise the pictures come turned against the
    /// first one.
    pub fn frames_turned(&self) -> u32 {
        90 * self.turned.quarters as u32
    }

    /// The lens for the pictures as they are given.
    pub(super) fn lens_given(&self) -> CameraIntrinsics {
        let held = &self.camera;
        let (across, down) = (held.width as f64, held.height as f64);
        let (cx, cy) = match self.turned.quarters {
            1 => (down - held.cy, held.cx),
            2 => (across - held.cx, down - held.cy),
            3 => (held.cy, across - held.cx),
            _ => (held.cx, held.cy),
        };
        if self.turned.quarters.is_multiple_of(2) {
            CameraIntrinsics::new(held.fx, held.fy, cx, cy, held.width, held.height)
        } else {
            CameraIntrinsics::new(held.fy, held.fx, cx, cy, held.height, held.width)
        }
    }

    /// Where a point of the picture as it is given lies in the picture as the
    /// tracker holds it.
    pub(super) fn as_held(&self, x: f64, y: f64) -> (f64, f64) {
        let (across, down) = (self.camera.width as f64, self.camera.height as f64);
        match self.turned.quarters {
            1 => (y, down - x),
            2 => (across - x, down - y),
            3 => (across - y, x),
            _ => (x, y),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WIDE: u32 = 64;
    const HIGH: u32 = 48;

    /// A picture light at its left edge and dark at its right one, with a
    /// bright place near one corner, as the tracker holds it.
    fn held() -> Vec<u8> {
        let mut picture = Vec::new();
        for v in 0..HIGH {
            for u in 0..WIDE {
                let corner = u < 16 && v < 12;
                picture.push(if corner { 250 } else { 200 - 2 * u as u8 });
            }
        }
        picture
    }

    /// The same as it is given where the pictures come turned by `quarters`
    /// clockwise, in RGBA, with its size.
    fn given(quarters: u8) -> (Vec<u8>, u32, u32) {
        let (width, height) = if quarters % 2 == 0 {
            (WIDE, HIGH)
        } else {
            (HIGH, WIDE)
        };
        let mut rgba = vec![255; (width * height * 4) as usize];
        for (k, value) in held().into_iter().enumerate() {
            let place = (k % WIDE as usize, k / WIDE as usize);
            let last = [WIDE as usize - 1, HIGH as usize - 1];
            let (x, y) = place_turned(quarters, place, last);
            rgba[(y * width as usize + x) * 4..][..3].fill(value);
        }
        (rgba, width, height)
    }

    fn began() -> Tracker6DoF {
        let mut tracker = Tracker6DoF::new(WIDE, HIGH);
        let (rgba, width, height) = given(0);
        assert!(tracker.process_frame(&rgba, width, height).is_some());
        tracker
    }

    #[test]
    fn a_picture_that_comes_turned_is_turned_back() {
        for quarters in 0..4 {
            // On its side by its likeness to the one before it, with no word
            // of a sensor's.
            let mut tracker = began();
            let upside_down = by_gravity(Some(Vec3::new(0.0, 1.0, 0.0)), [0, 2]);
            assert_eq!(upside_down, Some(1));
            if quarters == 2 {
                tracker.turned.first = 0.0;
                tracker.turned.told = 180.0;
            }
            let (rgba, width, height) = given(quarters);
            let back = tracker.picture_of(&rgba, width, height).expect("a picture");
            assert_eq!(tracker.turned.quarters, quarters);
            assert_eq!((back.width, back.height), (WIDE, HIGH));
            assert_eq!(back.data, held(), "{quarters} quarters");
        }
    }

    #[test]
    fn no_picture_alone_turns_the_world_upside_down() {
        let mut tracker = began();
        let (rgba, width, height) = given(2);
        for _ in 0..20 {
            tracker.process_frame(&rgba, width, height);
            assert_eq!(tracker.turned.quarters, 0);
        }
    }

    #[test]
    fn the_pose_and_the_points_are_told_for_the_picture_as_it_is_given() {
        // A line of sight through a point of the picture given is the same
        // line, whichever way round the tracker holds it.
        let mut tracker = began();
        tracker.camera.cx += 3.0;
        tracker.camera.cy -= 2.0;
        for quarters in 0..4 {
            tracker.turned.quarters = quarters;
            let lens = tracker.lens_given();
            let turn = quaternion_to_mat3(&tracker.as_given(Pose3D::identity()).rotation);
            for (x, y) in [(3.0, 5.0), (30.0, 11.0), (41.0, 40.0)] {
                let (u, v) = tracker.as_held(x, y);
                let seen = lens.normalize_point(x, y);
                let seen = turn.mul_vec(&Vec3::new(seen.x, seen.y, 1.0));
                let meant = tracker.camera.normalize_point(u, v);
                let off = seen.sub(&Vec3::new(meant.x, meant.y, 1.0)).norm();
                assert!(off < 1e-6, "{quarters} quarters at {x}, {y}: {off}");
            }
        }
    }

    #[test]
    fn gravity_and_the_angle_say_which_way_round_the_pictures_come() {
        // Turned to the left the phone has the screen's angle at 90, and up
        // at the right edge of the picture as it was held upright.
        let mut turned = Turned::default();
        assert_eq!(turned.angle(0.0, false), 0.0);
        assert_eq!(turned.angle(90.0, true), 0.0);
        let left = Some(Vec3::new(1.0, 0.0, 0.0));
        assert_eq!(turned.by_the_angle([1, 3]), Some(1));
        assert_eq!(by_gravity(left, [1, 3]), Some(1));
        assert_eq!(turned.angle(270.0, true), 0.0);
        let right = Some(Vec3::new(-1.0, 0.0, 0.0));
        assert_eq!(turned.by_the_angle([1, 3]), Some(0));
        assert_eq!(by_gravity(right, [1, 3]), Some(0));
        // Looking straight down there is no telling by gravity.
        assert_eq!(by_gravity(Some(Vec3::new(0.0, 0.1, -1.0)), [0, 2]), None);
    }

    #[test]
    fn begun_again_on_its_side_it_holds_the_pictures_as_they_come() {
        let mut tracker = began();
        let (rgba, width, height) = given(3);
        tracker.process_frame(&rgba, width, height);
        let lens = tracker.get_field_of_view();
        tracker.reset();
        assert_eq!((tracker.camera.width, tracker.camera.height), (HIGH, WIDE));
        let pose = tracker.process_frame(&rgba, width, height).expect("a pose");
        assert_eq!(tracker.turned.quarters, 0);
        assert_eq!(pose.rotation, Pose3D::identity().rotation);
        assert!((tracker.get_field_of_view() - lens).abs() < 1e-9);
    }
}
