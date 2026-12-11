//! Pose smoothing.
//!
//! Each frame's pose is estimated on its own, so consecutive poses carry
//! independent noise and a virtual object drawn with them shakes. Averaging
//! over time removes the shake, but makes the object trail behind the camera
//! picture whenever the camera really moves.
//!
//! The filter here is the "1 euro" filter (Casiez, Roussel and Vogel, CHI
//! 2012): a low-pass filter whose cutoff rises with the speed of the signal.
//! While the camera is nearly still, where shake is most visible, it smooths
//! heavily; while the camera moves fast, where lag is most visible, it lets
//! the measurements through almost unchanged.
//!
//! A Kalman filter with a constant-velocity model would be the textbook
//! alternative. With the camera as the only measurement it settles to a
//! fixed-gain filter, which cannot make that trade per moment. It becomes the
//! right tool once the gyroscope is fused in and there is a second
//! measurement to weigh against the first.

use super::types::Pose3D;

/// Frames per second the filter's time constants assume. Camera frames arrive
/// at about this rate in browsers; `process_frame` is not given timestamps.
const FRAME_RATE: f64 = 30.0;

/// Default smoothing strength (0 = off, 1 = heaviest).
pub const DEFAULT_SMOOTHING: f32 = 0.5;

/// Cutoff of the low-pass filter on the speed estimates, in hertz.
const SPEED_CUTOFF_HZ: f64 = 1.0;

/// How much the cutoff rises per radian per second of turning, in hertz.
const ROTATION_BETA: f64 = 8.0;

/// How much the cutoff rises per scene distance per second of travel, in hertz.
const POSITION_BETA: f64 = 20.0;

/// Weight of a new sample in a first-order low-pass filter with the given
/// cutoff, sampled at `FRAME_RATE`.
fn weight_for_cutoff(cutoff_hz: f64) -> f64 {
    let time_constant = 1.0 / (2.0 * std::f64::consts::PI * cutoff_hz);
    let period = 1.0 / FRAME_RATE;
    1.0 / (1.0 + time_constant / period)
}

fn normalized(q: [f64; 4]) -> [f64; 4] {
    let norm = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
    if norm < 1e-12 {
        return [0.0, 0.0, 0.0, 1.0];
    }
    [q[0] / norm, q[1] / norm, q[2] / norm, q[3] / norm]
}

fn dot(a: &[f64; 4], b: &[f64; 4]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
}

/// Smooths the poses a tracker reports.
#[derive(Debug, Clone)]
pub struct PoseSmoother {
    strength: f32,
    /// Last measured orientation and the filter's current orientation.
    orientation: Option<([f64; 4], [f64; 4])>,
    /// Smoothed turning speed in radians per second.
    turning_speed: f64,
    /// Last measured position and the filter's current position.
    position: Option<([f64; 3], [f64; 3])>,
    /// Smoothed travel speed in scene distances per second.
    travel_speed: f64,
}

impl Default for PoseSmoother {
    fn default() -> Self {
        Self::new(DEFAULT_SMOOTHING)
    }
}

impl PoseSmoother {
    /// Create a smoother. `strength` runs from 0 (off) to 1 (heaviest).
    pub fn new(strength: f32) -> Self {
        Self {
            strength: strength.clamp(0.0, 1.0),
            orientation: None,
            turning_speed: 0.0,
            position: None,
            travel_speed: 0.0,
        }
    }

    /// Smoothing strength, 0 (off) to 1 (heaviest).
    pub fn strength(&self) -> f32 {
        self.strength
    }

    /// Change the smoothing strength. Values outside 0..1 are clamped.
    pub fn set_strength(&mut self, strength: f32) {
        self.strength = if strength.is_finite() {
            strength.clamp(0.0, 1.0)
        } else {
            DEFAULT_SMOOTHING
        };
    }

    /// Forget the motion seen so far. The next pose passes through unchanged.
    pub fn reset(&mut self) {
        self.orientation = None;
        self.turning_speed = 0.0;
        self.position = None;
        self.travel_speed = 0.0;
    }

    /// Cutoff, in hertz, of the filter while the camera is still. Falls from
    /// 5 Hz (barely any smoothing) to 0.3 Hz (very heavy) as strength rises.
    fn resting_cutoff(&self) -> f64 {
        5.0 * 0.06f64.powf(self.strength as f64)
    }

    /// Feed the pose measured for a new frame; returns the pose to show.
    ///
    /// `scene_distance` is the tracker's scale (the assumed distance to the
    /// scene), used to judge how fast the camera travels relative to it.
    pub fn update(&mut self, measured: &Pose3D, scene_distance: f32) -> Pose3D {
        let rotation = normalized([
            measured.rotation[0] as f64,
            measured.rotation[1] as f64,
            measured.rotation[2] as f64,
            measured.rotation[3] as f64,
        ]);
        let place = [
            measured.translation[0] as f64,
            measured.translation[1] as f64,
            measured.translation[2] as f64,
        ];

        let finite = rotation.iter().chain(place.iter()).all(|v| v.is_finite());
        if self.strength <= 0.0 || !finite {
            // Off, or nothing sensible to smooth: pass through, and start
            // afresh from here if smoothing is switched on later.
            self.orientation = Some((rotation, rotation));
            self.position = Some((place, place));
            self.turning_speed = 0.0;
            self.travel_speed = 0.0;
            return *measured;
        }

        let resting = self.resting_cutoff();
        let speed_weight = weight_for_cutoff(SPEED_CUTOFF_HZ);

        // ---- orientation
        let shown_rotation = match self.orientation {
            None => rotation,
            Some((last_measured, shown)) => {
                // A quaternion and its negative are the same rotation.
                let agreement = dot(&last_measured, &rotation).abs().min(1.0);
                let turned = 2.0 * agreement.acos();
                self.turning_speed += speed_weight * (turned * FRAME_RATE - self.turning_speed);

                let weight = weight_for_cutoff(resting + ROTATION_BETA * self.turning_speed);
                let sign = if dot(&shown, &rotation) < 0.0 {
                    -1.0
                } else {
                    1.0
                };
                let mut blended = [0.0; 4];
                for (i, value) in blended.iter_mut().enumerate() {
                    *value = shown[i] + weight * (sign * rotation[i] - shown[i]);
                }
                normalized(blended)
            }
        };
        self.orientation = Some((rotation, shown_rotation));

        // ---- position
        let shown_place = match self.position {
            None => place,
            Some((last_measured, shown)) => {
                let step = ((place[0] - last_measured[0]).powi(2)
                    + (place[1] - last_measured[1]).powi(2)
                    + (place[2] - last_measured[2]).powi(2))
                .sqrt();
                let relative_speed = step * FRAME_RATE / (scene_distance as f64).max(1e-3);
                self.travel_speed += speed_weight * (relative_speed - self.travel_speed);

                let weight = weight_for_cutoff(resting + POSITION_BETA * self.travel_speed);
                [
                    shown[0] + weight * (place[0] - shown[0]),
                    shown[1] + weight * (place[1] - shown[1]),
                    shown[2] + weight * (place[2] - shown[2]),
                ]
            }
        };
        self.position = Some((place, shown_place));

        Pose3D {
            rotation: [
                shown_rotation[0] as f32,
                shown_rotation[1] as f32,
                shown_rotation[2] as f32,
                shown_rotation[3] as f32,
            ],
            translation: [
                shown_place[0] as f32,
                shown_place[1] as f32,
                shown_place[2] as f32,
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Deterministic noise in -1..1.
    struct Noise(u64);

    impl Noise {
        fn next(&mut self) -> f64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((self.0 >> 11) as f64 / (1u64 << 53) as f64) * 2.0 - 1.0
        }
    }

    /// Pose turned by `yaw` radians about the vertical axis, at position `x`.
    fn pose(yaw: f64, x: f64) -> Pose3D {
        Pose3D {
            rotation: [0.0, (yaw / 2.0).sin() as f32, 0.0, (yaw / 2.0).cos() as f32],
            translation: [x as f32, 0.0, 0.0],
        }
    }

    fn yaw_of(p: &Pose3D) -> f64 {
        2.0 * (p.rotation[1] as f64).atan2(p.rotation[3] as f64)
    }

    fn spread(values: &[f64]) -> f64 {
        let mean = values.iter().sum::<f64>() / values.len() as f64;
        (values.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / values.len() as f64).sqrt()
    }

    #[test]
    fn first_pose_passes_through() {
        let mut smoother = PoseSmoother::default();
        let out = smoother.update(&pose(0.3, 1.5), 1.5);
        assert!((yaw_of(&out) - 0.3).abs() < 1e-6);
        assert!((out.translation[0] - 1.5).abs() < 1e-6);
    }

    #[test]
    fn strength_zero_is_a_pass_through() {
        let mut smoother = PoseSmoother::new(0.0);
        let mut noise = Noise(7);
        for _ in 0..50 {
            let input = pose(0.02 * noise.next(), 0.05 * noise.next());
            let out = smoother.update(&input, 1.5);
            assert_eq!(out.rotation, input.rotation);
            assert_eq!(out.translation, input.translation);
        }
    }

    #[test]
    fn a_still_camera_shakes_much_less() {
        // 0.3 degrees and 5 mm of independent noise per frame around a fixed pose.
        let mut smoother = PoseSmoother::default();
        let mut noise = Noise(42);
        let (mut yaw_in, mut yaw_out, mut x_in, mut x_out) = (vec![], vec![], vec![], vec![]);
        for frame in 0..300 {
            let input = pose(0.2 + 0.005 * noise.next(), 0.4 + 0.005 * noise.next());
            let out = smoother.update(&input, 1.5);
            if frame >= 30 {
                yaw_in.push(yaw_of(&input));
                yaw_out.push(yaw_of(&out));
                x_in.push(input.translation[0] as f64);
                x_out.push(out.translation[0] as f64);
            }
        }
        assert!(
            spread(&yaw_out) < 0.45 * spread(&yaw_in),
            "rotation shake not reduced enough"
        );
        assert!(
            spread(&x_out) < 0.45 * spread(&x_in),
            "position shake not reduced enough"
        );
        // And it settles on the right pose, not beside it.
        let mean_yaw = yaw_out.iter().sum::<f64>() / yaw_out.len() as f64;
        assert!((mean_yaw - 0.2).abs() < 0.001);
    }

    #[test]
    fn a_steady_pan_is_followed_closely() {
        // 30 degrees per second for two seconds, no noise.
        let mut smoother = PoseSmoother::default();
        let per_frame = 30.0f64.to_radians() / FRAME_RATE;
        let mut lag = 0.0;
        for frame in 0..60 {
            let truth = per_frame * frame as f64;
            let out = smoother.update(&pose(truth, 0.0), 1.5);
            lag = truth - yaw_of(&out);
        }
        assert!(lag >= 0.0, "the filter must not run ahead");
        assert!(
            lag.to_degrees() < 1.2,
            "trails a steady pan by {:.2} degrees",
            lag.to_degrees()
        );
    }

    #[test]
    fn stronger_smoothing_trails_more_but_shakes_less() {
        let run = |strength: f32| {
            let mut smoother = PoseSmoother::new(strength);
            let mut noise = Noise(5);
            let mut out = vec![];
            for _ in 0..200 {
                out.push(yaw_of(
                    &smoother.update(&pose(0.005 * noise.next(), 0.0), 1.5),
                ));
            }
            spread(&out[30..])
        };
        let (light, medium, heavy) = (run(0.1), run(0.5), run(1.0));
        assert!(light > medium && medium > heavy, "{light} {medium} {heavy}");
    }

    #[test]
    fn a_jump_is_caught_up_with_quickly() {
        // The tracker relocates: the pose jumps by 20 degrees and stays there.
        let mut smoother = PoseSmoother::default();
        for _ in 0..30 {
            smoother.update(&pose(0.0, 0.0), 1.5);
        }
        let target = 20.0f64.to_radians();
        let mut out = pose(0.0, 0.0);
        for _ in 0..15 {
            out = smoother.update(&pose(target, 0.0), 1.5);
        }
        // Half a second later it is within a degree.
        assert!((target - yaw_of(&out)).to_degrees().abs() < 1.0);
    }

    #[test]
    fn opposite_quaternion_signs_mean_the_same_rotation() {
        let mut smoother = PoseSmoother::default();
        let mut last = pose(0.1, 0.0);
        for frame in 0..40 {
            let mut input = pose(0.1, 0.0);
            if frame % 2 == 1 {
                input.rotation[1] = -input.rotation[1];
                input.rotation[3] = -input.rotation[3];
            }
            last = smoother.update(&input, 1.5);
        }
        assert!((yaw_of(&last).abs() - 0.1).abs() < 1e-4 || (yaw_of(&last) - 0.1).abs() < 1e-4);
        let norm = last.rotation.iter().map(|v| v * v).sum::<f32>().sqrt();
        assert!((norm - 1.0).abs() < 1e-5);
    }

    #[test]
    fn reset_forgets_the_past() {
        let mut smoother = PoseSmoother::default();
        for _ in 0..20 {
            smoother.update(&pose(0.5, 2.0), 1.5);
        }
        smoother.reset();
        let out = smoother.update(&pose(-0.2, -1.0), 1.5);
        assert!((yaw_of(&out) + 0.2).abs() < 1e-6);
        assert!((out.translation[0] + 1.0).abs() < 1e-6);
    }

    #[test]
    fn strength_is_clamped() {
        let mut smoother = PoseSmoother::new(7.0);
        assert_eq!(smoother.strength(), 1.0);
        smoother.set_strength(-3.0);
        assert_eq!(smoother.strength(), 0.0);
        smoother.set_strength(f32::NAN);
        assert_eq!(smoother.strength(), DEFAULT_SMOOTHING);
    }
}
