//! Feature detection module for QUAR WebAR Engine.
//!
//! This module provides:
//! - FAST corner detection with non-maximum suppression
//! - ORB descriptors (256-bit binary), and matching them, for the image targets

mod descriptor;
mod fast;
mod grayscale;
mod keypoint;
mod matcher;
mod nms;
mod orientation;

pub(crate) use descriptor::ORB_PATTERN;
pub use descriptor::{compute_descriptors_filtered, OrbDescriptor};
pub use fast::FastDetector;
pub use grayscale::rgba_to_grayscale;
pub(crate) use keypoint::strongest_first;
pub use keypoint::KeyPoint;
pub use matcher::{match_with_ratio_test, Match, DEFAULT_RATIO};
pub use nms::{non_maximum_suppression, non_maximum_suppression_grid};

use wasm_bindgen::prelude::*;

/// Detect FAST corners with custom NMS radius.
///
/// # Arguments
/// * `rgba_data` - RGBA pixel data
/// * `width` - Image width
/// * `height` - Image height
/// * `threshold` - Intensity difference threshold
/// * `nms_radius` - Non-maximum suppression radius in pixels
///
/// # Returns
/// A JsValue containing a JSON array of keypoints.
#[wasm_bindgen]
pub fn detect_features_advanced(
    rgba_data: &[u8],
    width: u32,
    height: u32,
    threshold: u8,
    nms_radius: u32,
) -> JsValue {
    let grayscale = rgba_to_grayscale(rgba_data);
    let detector = FastDetector::new(threshold);
    let keypoints = detector.detect(&grayscale, width, height);
    let filtered = non_maximum_suppression(&keypoints, nms_radius);
    serde_wasm_bindgen::to_value(&filtered).unwrap_or(JsValue::NULL)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_detect_features_empty_image() {
        let rgba = vec![0u8; 640 * 480 * 4]; // Black image
        let grayscale = rgba_to_grayscale(&rgba);
        let detector = FastDetector::new(20);
        let keypoints = detector.detect(&grayscale, 640, 480);
        let filtered = non_maximum_suppression(&keypoints, 3);
        // Should not crash on empty/uniform image
        assert!(filtered.is_empty());
    }

    #[test]
    fn test_grayscale_conversion() {
        let grayscale = rgba_to_grayscale(&[255, 128, 64, 255]); // One pixel
        assert_eq!(grayscale.len(), 1);
        // Expected: (77*255 + 150*128 + 29*64) >> 8 ≈ 170
        assert!(grayscale[0] > 150 && grayscale[0] < 180);
    }

    #[test]
    fn test_detect_features_with_corners() {
        // Create a small image with a corner pattern
        let mut rgba = vec![100u8; 50 * 50 * 4];

        // Set alpha channel
        for i in 0..(50 * 50) {
            rgba[i * 4 + 3] = 255;
        }

        // Create a bright corner-like pattern at center
        let center_x = 25;
        let center_y = 25;

        // Make center pixel darker
        let center_idx = (center_y * 50 + center_x) * 4;
        rgba[center_idx] = 50;
        rgba[center_idx + 1] = 50;
        rgba[center_idx + 2] = 50;

        // Make a bright arc around it (9 contiguous pixels)
        let offsets: [(i32, i32); 9] = [
            (0, -3),
            (1, -3),
            (2, -2),
            (3, -1),
            (3, 0),
            (3, 1),
            (2, 2),
            (1, 3),
            (0, 3),
        ];

        for &(dx, dy) in &offsets {
            let px = (center_x as i32 + dx) as usize;
            let py = (center_y as i32 + dy) as usize;
            let idx = (py * 50 + px) * 4;
            rgba[idx] = 200;
            rgba[idx + 1] = 200;
            rgba[idx + 2] = 200;
        }

        let grayscale = rgba_to_grayscale(&rgba);
        let detector = FastDetector::new(30);
        let keypoints = detector.detect(&grayscale, 50, 50);

        // Should detect at least one corner
        assert!(!keypoints.is_empty(), "Should detect the corner pattern");
    }
}
