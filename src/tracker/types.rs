//! Type definitions for the tracker module.

use serde::{Deserialize, Serialize};

/// A 2D point with floating-point coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point2 {
    pub x: f32,
    pub y: f32,
}

impl Point2 {
    /// Create a new point.
    #[inline]
    pub fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }

    /// Calculate squared distance to another point.
    #[inline]
    pub fn distance_squared(&self, other: &Point2) -> f32 {
        let dx = self.x - other.x;
        let dy = self.y - other.y;
        dx * dx + dy * dy
    }

    /// Calculate distance to another point.
    #[inline]
    pub fn distance(&self, other: &Point2) -> f32 {
        self.distance_squared(other).sqrt()
    }
}

/// Result of tracking a single point.
#[derive(Debug, Clone, Copy)]
pub struct TrackResult {
    /// New position of the point
    pub point: Point2,
    /// Whether tracking was successful
    pub status: bool,
    /// Tracking error (lower is better)
    pub error: f32,
}

impl TrackResult {
    /// Create a successful track result.
    pub fn success(point: Point2, error: f32) -> Self {
        Self {
            point,
            status: true,
            error,
        }
    }

    /// Create a failed track result.
    pub fn failure() -> Self {
        Self {
            point: Point2::new(0.0, 0.0),
            status: false,
            error: f32::MAX,
        }
    }
}

/// 3D pose with rotation (quaternion) and translation.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Pose3D {
    /// Rotation as quaternion [x, y, z, w]
    pub rotation: [f32; 4],
    /// Translation [x, y, z]
    pub translation: [f32; 3],
}

impl Pose3D {
    /// Create an identity pose (no rotation, no translation).
    pub fn identity() -> Self {
        Self {
            rotation: [0.0, 0.0, 0.0, 1.0], // Identity quaternion
            translation: [0.0, 0.0, 0.0],
        }
    }

    /// Create a pose from rotation and translation.
    pub fn new(rotation: [f32; 4], translation: [f32; 3]) -> Self {
        Self {
            rotation,
            translation,
        }
    }
}

/// Configuration for the tracker.
#[derive(Debug, Clone)]
pub struct TrackerConfig {
    /// Window size for Lucas-Kanade (default: 21)
    pub window_size: u32,
    /// Number of pyramid levels (default: 3)
    pub pyramid_levels: u32,
    /// FAST threshold for feature detection (default: 25)
    pub fast_threshold: u8,
    /// Maximum number of features to track (default: 200)
    pub max_features: usize,
    /// Minimum number of features before re-detection (default: 50)
    pub min_features: usize,
    /// Minimum tracked points for pose estimation (default: 8)
    pub min_tracked_points: usize,
    /// Maximum tracking error threshold (default: 10.0)
    pub max_error: f32,
    /// Frames between feature re-detection (default: 30)
    pub redetect_interval: u32,
}

impl Default for TrackerConfig {
    fn default() -> Self {
        Self {
            window_size: 21,
            pyramid_levels: 3,
            fast_threshold: 25,
            max_features: 200,
            min_features: 50,
            min_tracked_points: 8,
            max_error: 10.0,
            redetect_interval: 30,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_point2_distance() {
        let p1 = Point2::new(0.0, 0.0);
        let p2 = Point2::new(3.0, 4.0);
        assert!((p1.distance(&p2) - 5.0).abs() < 1e-6);
    }

    #[test]
    fn test_pose_identity() {
        let pose = Pose3D::identity();
        assert_eq!(pose.rotation[3], 1.0); // w = 1 for identity
        assert_eq!(pose.translation, [0.0, 0.0, 0.0]);
    }

    #[test]
    fn test_track_result() {
        let success = TrackResult::success(Point2::new(10.0, 20.0), 0.5);
        assert!(success.status);
        assert!((success.error - 0.5).abs() < 1e-6);

        let failure = TrackResult::failure();
        assert!(!failure.status);
    }
}
