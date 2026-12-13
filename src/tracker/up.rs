//! Which way is up.
//!
//! The tracker's world is the camera's own frame at the first frame, so
//! "down" in it is wherever the bottom of the picture pointed at that
//! moment. To tell a floor from a wall, or to stand anything level, the
//! tracker needs the real direction of gravity, which the phone's
//! orientation sensor knows.
//!
//! The sensor's readings are given raw (`deviceorientation` as the browser
//! reports it), like the gyroscope's: nothing is converted in JavaScript.
//! Each reading says which way is up as the camera sees it at that moment.
//! The tracker's own orientation carries that into the world, and the
//! readings of the last several seconds are put together, so that "up" does
//! not hang on one reading taken while the phone was being moved.

use super::linalg::{Mat3, Vec3};

/// How fast the phone may be turning, in radians per second, for a reading
/// to count in full. A reading reaches the page a little after the moment
/// it was true, and the faster the phone turns the further off it is by
/// then; one taken at twice this rate counts for a fifth.
const STEADY_RATE: f64 = 0.5;

/// The readings of about this many frames are kept in the balance (ten
/// seconds at thirty a second). Older ones fade, so that "up" follows the
/// tracker's world should that drift.
const HORIZON: f64 = 300.0;

/// A reading counts as the latest word on which way up the camera is held
/// for this many frames after it came.
const LATEST_FOR: u32 = 10;

/// Where the direction comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpSource {
    /// Nothing has said: up is taken to be the top of the first picture.
    Assumed,
    /// The orientation sensor's readings.
    Sensor,
    /// The caller said (`set_up`).
    Told,
}

impl UpSource {
    pub fn name(&self) -> &'static str {
        match self {
            UpSource::Assumed => "assumed",
            UpSource::Sensor => "sensor",
            UpSource::Told => "told",
        }
    }
}

/// The direction opposite to gravity, in the tracker's world.
#[derive(Debug, Clone)]
pub(crate) struct Up {
    /// The latest reading not yet taken in: up as the camera saw it.
    pending: Option<Vec3>,
    /// The latest reading of all, and how many frames have been taken in
    /// since it came.
    latest: Option<(Vec3, u32)>,
    /// The readings taken in so far, each carried into the world and
    /// weighted, added up; and the sum of the weights.
    sum: Vec3,
    weight: f64,
    /// What the caller said, if anything.
    told: Option<Vec3>,
}

impl Default for Up {
    fn default() -> Self {
        Self {
            pending: None,
            latest: None,
            sum: Vec3::zero(),
            weight: 0.0,
            told: None,
        }
    }
}

impl Up {
    /// A reading of the orientation sensor as a browser reports it: the tilt
    /// front to back (`beta`) and side to side (`gamma`) in degrees, and the
    /// angle the screen is turned by. Readings that are not numbers are
    /// passed over.
    pub fn push(&mut self, beta_deg: f64, gamma_deg: f64, screen_angle_deg: f64) {
        if !beta_deg.is_finite() || !gamma_deg.is_finite() {
            return;
        }
        let screen = if screen_angle_deg.is_finite() {
            screen_angle_deg
        } else {
            0.0
        };
        let seen = up_as_the_camera_sees_it(beta_deg, gamma_deg, screen);
        self.pending = Some(seen);
        self.latest = Some((seen, 0));
    }

    /// Up as the camera saw it at the latest reading, if one came within
    /// the last few frames.
    pub fn latest(&self) -> Option<Vec3> {
        self.latest
            .filter(|(_, frames)| *frames <= LATEST_FOR)
            .map(|(seen, _)| seen)
    }

    /// Take the latest reading in, now that a frame has been processed:
    /// `orientation` is the camera's in the world for that frame, and
    /// `turn_rate` how fast it is turning, in radians per second.
    pub fn take_in(&mut self, orientation: &Mat3, turn_rate: f64) {
        if let Some((_, frames)) = self.latest.as_mut() {
            *frames = frames.saturating_add(1);
        }
        let Some(seen) = self.pending.take() else {
            return;
        };
        let rate = if turn_rate.is_finite() {
            turn_rate / STEADY_RATE
        } else {
            0.0
        };
        let weight = 1.0 / (1.0 + rate * rate);
        self.sum = self.sum.add(&orientation.mul_vec(&seen).scale(weight));
        self.weight += weight;
        if self.weight > HORIZON {
            let keep = HORIZON / self.weight;
            self.sum = self.sum.scale(keep);
            self.weight = HORIZON;
        }
    }

    /// Say which way is up in the tracker's world, for a page that knows
    /// and has no sensor to ask. Returns false, changing nothing, for a
    /// direction that is not one.
    pub fn tell(&mut self, direction: Vec3) -> bool {
        let length = direction.norm();
        if !length.is_finite() || length < 1e-9 {
            return false;
        }
        self.told = Some(direction.scale(1.0 / length));
        true
    }

    /// The readings so far were carried into a world that has since been
    /// put right: begin again from the next one.
    pub fn begin_again(&mut self) {
        self.sum = Vec3::zero();
        self.weight = 0.0;
    }

    /// The world itself begins again (a new first frame).
    pub fn reset(&mut self) {
        *self = Self::default();
    }

    /// Which way is up, and on whose word.
    pub fn get(&self) -> (Vec3, UpSource) {
        if let Some(told) = self.told {
            return (told, UpSource::Told);
        }
        let length = self.sum.norm();
        if self.weight > 0.0 && length > 1e-9 {
            return (self.sum.scale(1.0 / length), UpSource::Sensor);
        }
        // The top of the first picture: the camera's Y axis points down.
        (Vec3::new(0.0, -1.0, 0.0), UpSource::Assumed)
    }
}

/// Which way is up in the camera's own axes (X right, Y down, Z forward)
/// from a `deviceorientation` reading.
pub(crate) fn up_as_the_camera_sees_it(
    beta_deg: f64,
    gamma_deg: f64,
    screen_angle_deg: f64,
) -> Vec3 {
    // Up in the device's own axes: X to the right edge, Y to the top edge,
    // Z out of the screen.
    let (beta, gamma) = (beta_deg.to_radians(), gamma_deg.to_radians());
    let x = -beta.cos() * gamma.sin();
    let y = beta.sin();
    let z = beta.cos() * gamma.cos();
    // The picture is upright for however the device is turned.
    let (sin, cos) = screen_angle_deg.to_radians().sin_cos();
    let screen_x = x * cos - y * sin;
    let screen_y = x * sin + y * cos;
    // Screen axes are X right, Y up, Z towards the viewer; the camera on the
    // back looks the other way.
    Vec3::new(screen_x, -screen_y, -z)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: &Vec3, b: &Vec3) -> bool {
        a.sub(b).norm() < 1e-9
    }

    #[test]
    fn a_phone_held_upright_has_up_at_the_top_of_its_picture() {
        // Upright in the hand: tilted 90 degrees front to back.
        let up = up_as_the_camera_sees_it(90.0, 0.0, 0.0);
        assert!(close(&up, &Vec3::new(0.0, -1.0, 0.0)), "{up:?}");
    }

    #[test]
    fn a_phone_lying_on_a_table_looks_straight_down() {
        // Flat, screen up: the camera on the back looks down, so up is
        // behind it.
        let up = up_as_the_camera_sees_it(0.0, 0.0, 0.0);
        assert!(close(&up, &Vec3::new(0.0, 0.0, -1.0)), "{up:?}");
    }

    #[test]
    fn a_phone_tilted_down_at_the_floor_sees_up_between_the_two() {
        // Half way between upright and flat.
        let up = up_as_the_camera_sees_it(45.0, 0.0, 0.0);
        let half = std::f64::consts::FRAC_1_SQRT_2;
        assert!(close(&up, &Vec3::new(0.0, -half, -half)), "{up:?}");
    }

    #[test]
    fn a_phone_turned_on_its_side_still_has_up_at_the_top_of_the_picture() {
        // Landscape, turned to the left so that the device's right edge is
        // up: gravity runs along the device's X axis, and the screen is
        // turned a quarter.
        let up = up_as_the_camera_sees_it(0.0, -90.0, 90.0);
        assert!(close(&up, &Vec3::new(0.0, -1.0, 0.0)), "{up:?}");
        // Turned to the right: the left edge is up.
        let up = up_as_the_camera_sees_it(0.0, 90.0, 270.0);
        assert!(close(&up, &Vec3::new(0.0, -1.0, 0.0)), "{up:?}");
    }

    #[test]
    fn a_roll_to_the_side_tips_up_the_other_way() {
        // Upright and rolled a little clockwise as the holder sees it: the
        // top of the picture leans right, so up leans left in the picture.
        let up = up_as_the_camera_sees_it(90.0, 0.0, 0.0);
        assert!(up.x.abs() < 1e-9);
        let flat_rolled = up_as_the_camera_sees_it(0.0, 20.0, 0.0);
        assert!(flat_rolled.x < -0.3, "{flat_rolled:?}");
    }

    #[test]
    fn with_nothing_said_up_is_the_top_of_the_first_picture() {
        let up = Up::default();
        let (direction, source) = up.get();
        assert_eq!(source, UpSource::Assumed);
        assert!(close(&direction, &Vec3::new(0.0, -1.0, 0.0)));
    }

    #[test]
    fn readings_are_carried_into_the_world_by_the_cameras_orientation() {
        let mut up = Up::default();
        // The camera has turned a quarter about its viewing axis since the
        // world began; a reading that has up at the top of the picture
        // then means up along the world's X axis (or against it).
        let quarter = Mat3::new(0.0, -1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0);
        up.push(90.0, 0.0, 0.0);
        up.take_in(&quarter, 0.0);
        let (direction, source) = up.get();
        assert_eq!(source, UpSource::Sensor);
        assert!(
            close(&direction, &Vec3::new(1.0, 0.0, 0.0)),
            "{direction:?}"
        );
    }

    #[test]
    fn a_reading_is_taken_in_once() {
        let mut up = Up::default();
        up.push(90.0, 0.0, 0.0);
        up.take_in(&Mat3::identity(), 0.0);
        let weight = up.weight;
        up.take_in(&Mat3::identity(), 0.0);
        assert_eq!(up.weight, weight);
    }

    #[test]
    fn readings_taken_while_turning_fast_count_for_less() {
        let mut up = Up::default();
        // Many steady readings say one thing, one hurried reading another.
        for _ in 0..20 {
            up.push(90.0, 0.0, 0.0);
            up.take_in(&Mat3::identity(), 0.05);
        }
        up.push(60.0, 0.0, 0.0);
        up.take_in(&Mat3::identity(), 3.0);
        let (direction, _) = up.get();
        let off = direction
            .dot(&Vec3::new(0.0, -1.0, 0.0))
            .clamp(-1.0, 1.0)
            .acos()
            .to_degrees();
        assert!(off < 0.1, "up is {off:.3} degrees off");
    }

    #[test]
    fn old_readings_fade() {
        let mut up = Up::default();
        for _ in 0..2000 {
            up.push(90.0, 0.0, 0.0);
            up.take_in(&Mat3::identity(), 0.0);
        }
        assert!(up.weight <= HORIZON + 1e-9);
        // The world has turned under the readings (the tracker drifted):
        // after a while up follows.
        let tilted = Mat3::new(1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, -1.0, 0.0);
        for _ in 0..3000 {
            up.push(90.0, 0.0, 0.0);
            up.take_in(&tilted, 0.0);
        }
        let (direction, _) = up.get();
        let now = tilted.mul_vec(&Vec3::new(0.0, -1.0, 0.0));
        assert!(direction.dot(&now) > 0.999, "{direction:?} against {now:?}");
    }

    #[test]
    fn what_the_caller_says_goes() {
        let mut up = Up::default();
        up.push(90.0, 0.0, 0.0);
        up.take_in(&Mat3::identity(), 0.0);
        assert!(!up.tell(Vec3::zero()));
        assert!(!up.tell(Vec3::new(f64::NAN, 0.0, 0.0)));
        assert_eq!(up.get().1, UpSource::Sensor);
        assert!(up.tell(Vec3::new(0.0, 0.0, -2.0)));
        let (direction, source) = up.get();
        assert_eq!(source, UpSource::Told);
        assert!(close(&direction, &Vec3::new(0.0, 0.0, -1.0)));
    }

    #[test]
    fn readings_that_are_not_numbers_are_passed_over() {
        let mut up = Up::default();
        up.push(f64::NAN, 0.0, 0.0);
        up.take_in(&Mat3::identity(), 0.0);
        assert_eq!(up.get().1, UpSource::Assumed);
    }

    #[test]
    fn beginning_again_forgets_the_readings_but_not_what_was_told() {
        let mut up = Up::default();
        up.push(45.0, 0.0, 0.0);
        up.take_in(&Mat3::identity(), 0.0);
        up.begin_again();
        assert_eq!(up.get().1, UpSource::Assumed);
        assert!(up.tell(Vec3::new(1.0, 0.0, 0.0)));
        up.begin_again();
        assert_eq!(up.get().1, UpSource::Told);
        up.reset();
        assert_eq!(up.get().1, UpSource::Assumed);
    }
}
