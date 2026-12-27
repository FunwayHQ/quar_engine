//! Camera intrinsics and calibration.
//!
//! This module handles camera parameters needed for 3D reconstruction:
//! - Focal length (fx, fy)
//! - Principal point (cx, cy)
//! - Point normalization and projection
//!
//! Uses pure-Rust types for full WASM compatibility.

use crate::tracker::linalg::{Vec2, Vec3};

/// Field of view, along the longer side of the frame, assumed for a camera
/// nobody has described: a phone's main camera in video mode.
///
/// Measured on an iPhone (720x1280 video from `getUserMedia`, 2026-12): the
/// camera's turning matches the gyroscope's at about 70 degrees, and the pose
/// is at its steadiest between 67.5 and 72.5. Erring on the wide side is also
/// the cheaper mistake: a lens assumed 10 degrees too narrow makes the pose
/// several times shakier, one assumed 10 degrees too wide costs little.
pub const DEFAULT_FIELD_OF_VIEW_DEG: f64 = 70.0;

/// Narrowest and widest field of view accepted, in degrees.
pub const MIN_FIELD_OF_VIEW_DEG: f64 = 10.0;
pub const MAX_FIELD_OF_VIEW_DEG: f64 = 170.0;

/// Camera intrinsic parameters.
///
/// The intrinsic matrix K is:
/// ```text
/// | fx  0  cx |
/// |  0 fy  cy |
/// |  0  0   1 |
/// ```
#[derive(Debug, Clone)]
pub struct CameraIntrinsics {
    /// Focal length in pixels (x direction)
    pub fx: f64,
    /// Focal length in pixels (y direction)
    pub fy: f64,
    /// Principal point x (usually image center)
    pub cx: f64,
    /// Principal point y (usually image center)
    pub cy: f64,
    /// Image width in pixels
    pub width: u32,
    /// Image height in u32
    pub height: u32,
}

impl CameraIntrinsics {
    /// Create camera intrinsics with explicit parameters.
    ///
    /// # Panics
    /// Panics if fx or fy are not positive.
    pub fn new(fx: f64, fy: f64, cx: f64, cy: f64, width: u32, height: u32) -> Self {
        // (Without the number: to write one takes 7 KB of the WebAssembly.)
        assert!(fx > 0.0, "Focal length fx must be positive");
        assert!(fy > 0.0, "Focal length fy must be positive");
        Self {
            fx,
            fy,
            cx,
            cy,
            width,
            height,
        }
    }

    /// Intrinsics from what a page gives, the frame taken to be twice as far
    /// across and down as its middle: `None` unless both focal lengths are
    /// positive and all four values are finite.
    pub fn checked(fx: f64, fy: f64, cx: f64, cy: f64) -> Option<Self> {
        let finite = [fx, fy, cx, cy].iter().all(|value| value.is_finite());
        (finite && fx > 0.0 && fy > 0.0)
            .then(|| Self::new(fx, fy, cx, cy, (cx * 2.0) as u32, (cy * 2.0) as u32))
    }

    /// Default intrinsics for an uncalibrated phone camera or webcam: the
    /// default field of view (`DEFAULT_FIELD_OF_VIEW_DEG`) along the *longer*
    /// side of the image.
    ///
    /// Tying the field of view to the longer side gives a portrait frame the
    /// same focal length as the landscape frame of the same camera, which is
    /// what physically happens when a phone is turned. (Applying it to the
    /// width of a portrait frame would make the assumed focal length about
    /// 1.3-1.8 times too short.)
    pub fn default_webcam(width: u32, height: u32) -> Self {
        Self::with_field_of_view(width, height, DEFAULT_FIELD_OF_VIEW_DEG)
            .expect("the default field of view is valid")
    }

    /// Intrinsics for a camera whose field of view along the LONGER side of
    /// the frame is `degrees`, with square pixels and the principal point at
    /// the centre. Returns `None` for a field of view outside 10..170
    /// degrees or an empty frame.
    pub fn with_field_of_view(width: u32, height: u32, degrees: f64) -> Option<Self> {
        if !(MIN_FIELD_OF_VIEW_DEG..=MAX_FIELD_OF_VIEW_DEG).contains(&degrees)
            || width == 0
            || height == 0
        {
            return None;
        }
        let long_side = width.max(height) as f64;
        let focal = (long_side / 2.0) / (degrees / 2.0).to_radians().tan();

        Some(Self {
            fx: focal,
            fy: focal,
            cx: width as f64 / 2.0,
            cy: height as f64 / 2.0,
            width,
            height,
        })
    }

    /// Field of view along the longer side of the frame, in degrees.
    pub fn field_of_view(&self) -> f64 {
        let long_side = self.width.max(self.height) as f64;
        let focal = if self.width >= self.height {
            self.fx
        } else {
            self.fy
        };
        (2.0 * (long_side / 2.0 / focal).atan()).to_degrees()
    }

    /// Normalize a point given as (x, y) tuple.
    #[inline]
    pub fn normalize_point(&self, x: f64, y: f64) -> Vec2 {
        Vec2::new((x - self.cx) / self.fx, (y - self.cy) / self.fy)
    }

    /// Project a 3D point (in camera frame) to pixel coordinates.
    ///
    /// Returns None if the point is behind the camera (z <= 0).
    #[inline]
    pub fn project(&self, point: &Vec3) -> Option<Vec2> {
        if point.z <= 0.0 {
            return None;
        }
        Some(Vec2::new(
            self.fx * point.x / point.z + self.cx,
            self.fy * point.y / point.z + self.cy,
        ))
    }
}

impl Default for CameraIntrinsics {
    fn default() -> Self {
        Self::default_webcam(640, 480)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_center() {
        let cam = CameraIntrinsics::with_field_of_view(640, 480, 60.0).unwrap();

        // Center pixel should normalize to (0, 0)
        let normalized = cam.normalize_point(320.0, 240.0);
        assert!(normalized.x.abs() < 1e-10);
        assert!(normalized.y.abs() < 1e-10);
    }

    #[test]
    fn test_project_roundtrip() {
        let cam = CameraIntrinsics::with_field_of_view(640, 480, 60.0).unwrap();

        // A 3D point in front of camera
        let point_3d = Vec3::new(0.5, -0.3, 2.0);

        // Project to pixels
        let pixel = cam.project(&point_3d).unwrap();

        // Should be in image
        assert!((0.0..640.0).contains(&pixel.x) && (0.0..480.0).contains(&pixel.y));

        // Normalize back
        let normalized = cam.normalize_point(pixel.x, pixel.y);

        // Should match the original normalized coordinates
        let expected_norm = Vec2::new(point_3d.x / point_3d.z, point_3d.y / point_3d.z);
        assert!((normalized.x - expected_norm.x).abs() < 1e-10);
        assert!((normalized.y - expected_norm.y).abs() < 1e-10);
    }

    #[test]
    fn test_project_behind_camera() {
        let cam = CameraIntrinsics::default();

        // Point behind camera (negative z)
        let behind = Vec3::new(0.0, 0.0, -1.0);
        assert!(cam.project(&behind).is_none());

        // Point at camera (z = 0)
        let at_cam = Vec3::new(0.0, 0.0, 0.0);
        assert!(cam.project(&at_cam).is_none());
    }

    #[test]
    fn test_field_of_view_round_trip() {
        for &(width, height) in &[(640u32, 480u32), (360, 640), (500, 500)] {
            for &degrees in &[45.0, 60.0, 72.5, 90.0] {
                let cam = CameraIntrinsics::with_field_of_view(width, height, degrees).unwrap();
                assert!((cam.field_of_view() - degrees).abs() < 1e-9);
                assert_eq!(cam.fx, cam.fy);
                assert_eq!(cam.cx, width as f64 / 2.0);
            }
        }
    }

    #[test]
    fn test_field_of_view_is_along_the_longer_side() {
        // The same lens, turned: the focal length in pixels does not change.
        let landscape = CameraIntrinsics::with_field_of_view(640, 360, 65.0).unwrap();
        let portrait = CameraIntrinsics::with_field_of_view(360, 640, 65.0).unwrap();
        assert!((landscape.fx - portrait.fx).abs() < 1e-9);
    }

    #[test]
    fn test_field_of_view_rejects_nonsense() {
        assert!(CameraIntrinsics::with_field_of_view(640, 480, 0.0).is_none());
        assert!(CameraIntrinsics::with_field_of_view(640, 480, 9.9).is_none());
        assert!(CameraIntrinsics::with_field_of_view(640, 480, 171.0).is_none());
        assert!(CameraIntrinsics::with_field_of_view(640, 480, f64::NAN).is_none());
        assert!(CameraIntrinsics::with_field_of_view(0, 480, 60.0).is_none());
    }

    #[test]
    fn test_default_webcam_uses_the_default_field_of_view() {
        let cam = CameraIntrinsics::default_webcam(640, 480);
        assert!((cam.field_of_view() - DEFAULT_FIELD_OF_VIEW_DEG).abs() < 1e-9);
    }
}
