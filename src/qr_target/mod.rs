//! QR codes: finding them, reading them, and working out where they are.
//!
//! - `finder.rs` finds the three finder patterns (the 1:1:3:1:1 squares)
//!   and puts them together into candidate symbols.
//! - `grid.rs` lays the symbol's grid of modules over the picture, through
//!   the alignment pattern where there is one, so that a tilted symbol is
//!   read in true perspective and its fourth corner is measured.
//! - `decode.rs` turns the modules into text (versions 1 to 6; digits,
//!   capitals and bytes), with `reed_solomon.rs` repairing what is damaged.
//! - This file ties them together and works out the symbol's pose from its
//!   corners when its printed size and the camera are known.
//!
//! A symbol that cannot be read (too large a version, too damaged, too
//! small in the picture) is still found and outlined, with its fourth
//! corner completed as a parallelogram, which hides any tilt.
//!
//! ## Usage (JavaScript)
//! ```javascript
//! const detector = new QrDetectorHandle();
//! detector.set_qr_size(0.05);  // 5cm QR code
//! detector.set_intrinsics(500, 500, 320, 240);
//!
//! const qrs = detector.detect(frameRgba, 640, 480);
//! for (const qr of qrs) {
//!   if (qr.decoded) console.log(qr.text);
//!   console.log(qr.corner_tl_x, qr.has_pose, qr.tilt_measured);
//! }
//! ```

pub mod decode;
pub mod finder;
pub mod grid;
pub mod reed_solomon;

pub use finder::{FinderPattern, QrCandidate, QrFinderConfig, QrFinderDetector};

use crate::camera::CameraIntrinsics;
use crate::features::rgba_to_grayscale;
use crate::image_target::TargetPose;
use crate::tracker::homography::{compute_homography, pose_from_planar_homography};
use crate::tracker::linalg::{rotation_matrix_to_quaternion, Mat3, Vec2};

use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

/// Result of QR code detection.
#[derive(Debug, Clone)]
pub struct DetectedQr {
    /// Center of the QR code in pixels
    pub center: Vec2,
    /// Corners of the QR code [TL, TR, BR, BL]
    pub corners: [Vec2; 4],
    /// Size in pixels (approximate diagonal)
    pub size_pixels: f32,
    /// The symbol's version (1-40): the one it was read as, or an estimate
    /// from its size where it could not be read
    pub estimated_version: u8,
    /// 6DoF pose (if intrinsics and physical size set)
    pub pose: Option<TargetPose>,
    /// Detection confidence (0-1)
    pub confidence: f32,
    /// What the symbol says, with its level and mask, if it could be read
    pub decoded: Option<decode::Decoded>,
    /// Whether the fourth corner was measured, so that the pose shows the
    /// symbol's tilt. Otherwise it was completed as a parallelogram and the
    /// pose is that of a symbol facing the camera.
    pub tilt_measured: bool,
}

/// At most this many candidate symbols are read in a frame, and at most
/// this many are looked at for whether they are worth reading (far cheaper:
/// their finder patterns measured, and the timing patterns between them
/// looked for).
const MAX_CANDIDATES_READ: usize = 12;
const MAX_CANDIDATES_LOOKED_AT: usize = 240;

/// QR code detector.
pub struct QrDetector {
    /// Finder pattern detector
    finder_detector: QrFinderDetector,
    /// Camera intrinsics (optional)
    intrinsics: Option<CameraIntrinsics>,
    /// Physical QR code size in meters
    qr_size_meters: f32,
}

impl QrDetector {
    /// Create a new QR detector with default configuration.
    pub fn new() -> Self {
        Self {
            finder_detector: QrFinderDetector::new(),
            intrinsics: None,
            qr_size_meters: 0.05, // 5cm default
        }
    }

    /// Set camera intrinsics for pose estimation.
    pub fn set_intrinsics(&mut self, intrinsics: CameraIntrinsics) {
        self.intrinsics = Some(intrinsics);
    }

    /// Set the physical size of QR codes to detect (in meters).
    pub fn set_qr_size(&mut self, size_meters: f32) {
        self.qr_size_meters = size_meters;
    }

    /// Detect QR codes in a camera frame.
    ///
    /// # Arguments
    /// * `rgba` - RGBA pixel data
    /// * `width` - Frame width
    /// * `height` - Frame height
    ///
    /// # Returns
    /// Vector of detected QR codes
    pub fn detect(&self, rgba: &[u8], width: u32, height: u32) -> Vec<DetectedQr> {
        // Convert to grayscale
        let gray = rgba_to_grayscale(rgba);

        // Detect finder patterns
        let patterns = self
            .finder_detector
            .detect_finder_patterns(&gray, width, height);

        if patterns.len() < 3 {
            return Vec::new();
        }

        // Three patterns may pass for a symbol in more than one way when
        // others are about: a false one, or those of the symbols beside it,
        // which sit just as squarely. Reading decides: one that reads is a
        // symbol, whose patterns no other candidate may then use. The
        // smallest are tried first, since three patterns of one symbol lie
        // closer together than those of three; and only those with the
        // timing patterns between them that every symbol has.
        let mut scored = self.finder_detector.all_qr_candidates(&patterns);
        scored.sort_by(|a, b| {
            let (a, b) = (a.1.size_pixels, b.1.size_pixels);
            a.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal)
        });
        let mut used = vec![false; patterns.len()];
        let mut found = Vec::new();
        let mut unread = Vec::new();
        let (mut looked_at, mut read) = (0, 0);
        for (indices, candidate) in scored {
            if indices.iter().any(|&i| used[i]) {
                continue;
            }
            if looked_at >= MAX_CANDIDATES_LOOKED_AT || read >= MAX_CANDIDATES_READ {
                break;
            }
            looked_at += 1;
            let Some(symbol) = grid::look_at(&gray, width, height, &candidate) else {
                continue;
            };
            if symbol.worth_reading() {
                read += 1;
            }
            let reading = symbol.read(candidate.corners);
            let certain = symbol.certain();
            let qr = self.candidate_to_detected(&candidate, reading);
            if qr.decoded.is_some() {
                for &i in &indices {
                    used[i] = true;
                }
                found.push(qr);
            } else if certain && candidate.facing && qr.confidence >= 0.5 {
                unread.push((indices, candidate.quality, qr));
            }
        }
        // Of the rest, those whose patterns sit as a symbol facing the
        // camera would have them, with its timing patterns plainly between
        // them, are reported unread (a symbol too large or too damaged to
        // be read), the best-looking first. Three patterns that only look
        // like a symbol at a steep angle are not believed, nor are any that
        // the noise on a bare wall makes.
        unread.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        for (indices, _, qr) in unread {
            if indices.iter().any(|&i| used[i]) {
                continue;
            }
            for &i in &indices {
                used[i] = true;
            }
            found.push(qr);
        }
        found
    }

    /// What is handed out for a candidate as it was read: its pose is
    /// worked out from the corners that gave.
    fn candidate_to_detected(&self, candidate: &QrCandidate, reading: grid::Reading) -> DetectedQr {
        let corners = reading.corners;
        let pose = self.estimate_pose(&corners);

        // Confidence based on module size consistency
        let module_sizes: Vec<f32> = candidate
            .finder_patterns
            .iter()
            .map(|p| p.module_size)
            .collect();
        let avg_module = module_sizes.iter().sum::<f32>() / 3.0;
        let variance: f32 = module_sizes
            .iter()
            .map(|&m| (m - avg_module).powi(2))
            .sum::<f32>()
            / 3.0;
        let std_dev = variance.sqrt();
        // A symbol that reads is a symbol, whatever its finder patterns'
        // sizes say (they differ a good deal when it is tilted).
        let confidence = if reading.decoded.is_some() {
            1.0
        } else {
            (1.0 - std_dev / avg_module).clamp(0.0, 1.0)
        };

        let center = Vec2::new(
            corners.iter().map(|c| c.x).sum::<f64>() / 4.0,
            corners.iter().map(|c| c.y).sum::<f64>() / 4.0,
        );
        let side =
            |a: usize, b: usize| (corners[a].x - corners[b].x).hypot(corners[a].y - corners[b].y);
        DetectedQr {
            center,
            corners,
            size_pixels: (0.5 * (side(0, 1) + side(0, 3))) as f32,
            estimated_version: reading
                .decoded
                .as_ref()
                .map_or(candidate.estimated_version, |decoded| decoded.version),
            pose,
            confidence,
            decoded: reading.decoded,
            tilt_measured: reading.tilt_measured,
        }
    }

    /// Estimate pose from QR corners.
    fn estimate_pose(&self, corners: &[Vec2; 4]) -> Option<TargetPose> {
        let intrinsics = self.intrinsics.as_ref()?;

        // Template corners for unit square (will be scaled by physical size)
        let half_size = self.qr_size_meters / 2.0;
        let template_corners = [
            Vec2::new(-half_size as f64, -half_size as f64),
            Vec2::new(half_size as f64, -half_size as f64),
            Vec2::new(half_size as f64, half_size as f64),
            Vec2::new(-half_size as f64, half_size as f64),
        ];

        // Compute homography
        let h = compute_homography(template_corners.as_ref(), corners.as_ref())?;

        // Build camera matrix K
        let k = Mat3::new(
            intrinsics.fx,
            0.0,
            intrinsics.cx,
            0.0,
            intrinsics.fy,
            intrinsics.cy,
            0.0,
            0.0,
            1.0,
        );

        // The symbol's geometry is known, so its pose follows directly from
        // the plane-to-image homography. Translation is in metres, to the
        // centre of the symbol.
        let (r, t) = pose_from_planar_homography(&h, &k)?;

        Some(TargetPose {
            rotation: rotation_matrix_to_quaternion(&r),
            translation: [t.x as f32, t.y as f32, t.z as f32],
        })
    }
}

impl Default for QrDetector {
    fn default() -> Self {
        Self::new()
    }
}

// ============================================================================
// WASM Bindings
// ============================================================================

/// Detected QR for JavaScript.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsDetectedQr {
    pub center_x: f32,
    pub center_y: f32,
    pub corner_tl_x: f32,
    pub corner_tl_y: f32,
    pub corner_tr_x: f32,
    pub corner_tr_y: f32,
    pub corner_br_x: f32,
    pub corner_br_y: f32,
    pub corner_bl_x: f32,
    pub corner_bl_y: f32,
    pub size_pixels: f32,
    pub estimated_version: u8,
    pub has_pose: bool,
    pub pose_qx: f32,
    pub pose_qy: f32,
    pub pose_qz: f32,
    pub pose_qw: f32,
    pub pose_tx: f32,
    pub pose_ty: f32,
    pub pose_tz: f32,
    pub confidence: f32,
    /// Whether the symbol was read.
    pub decoded: bool,
    /// What it says (empty if it was not read).
    pub text: String,
    /// Its error correction level, "L", "M", "Q" or "H" (empty if not read).
    pub level: String,
    /// Whether the pose shows the symbol's tilt (its fourth corner was
    /// measured) or is that of a symbol facing the camera.
    pub tilt_measured: bool,
}

impl From<&DetectedQr> for JsDetectedQr {
    fn from(qr: &DetectedQr) -> Self {
        let (has_pose, qx, qy, qz, qw, tx, ty, tz) = if let Some(pose) = &qr.pose {
            (
                true,
                pose.rotation[0],
                pose.rotation[1],
                pose.rotation[2],
                pose.rotation[3],
                pose.translation[0],
                pose.translation[1],
                pose.translation[2],
            )
        } else {
            (false, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0)
        };

        Self {
            center_x: qr.center.x as f32,
            center_y: qr.center.y as f32,
            corner_tl_x: qr.corners[0].x as f32,
            corner_tl_y: qr.corners[0].y as f32,
            corner_tr_x: qr.corners[1].x as f32,
            corner_tr_y: qr.corners[1].y as f32,
            corner_br_x: qr.corners[2].x as f32,
            corner_br_y: qr.corners[2].y as f32,
            corner_bl_x: qr.corners[3].x as f32,
            corner_bl_y: qr.corners[3].y as f32,
            size_pixels: qr.size_pixels,
            estimated_version: qr.estimated_version,
            has_pose,
            pose_qx: qx,
            pose_qy: qy,
            pose_qz: qz,
            pose_qw: qw,
            pose_tx: tx,
            pose_ty: ty,
            pose_tz: tz,
            confidence: qr.confidence,
            decoded: qr.decoded.is_some(),
            text: qr
                .decoded
                .as_ref()
                .map_or_else(String::new, |decoded| decoded.text.clone()),
            level: qr
                .decoded
                .as_ref()
                .map_or_else(String::new, |decoded| decoded.level.name().to_string()),
            tilt_measured: qr.tilt_measured,
        }
    }
}

/// WASM handle for QR code detector.
#[wasm_bindgen]
pub struct QrDetectorHandle {
    detector: QrDetector,
}

#[wasm_bindgen]
impl QrDetectorHandle {
    /// Create a new QR code detector.
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            detector: QrDetector::new(),
        }
    }

    /// Set the physical size of QR codes in meters.
    ///
    /// This is used for pose estimation. Default is 0.05 (5cm).
    #[wasm_bindgen]
    pub fn set_qr_size(&mut self, size_meters: f32) {
        self.detector.set_qr_size(size_meters);
    }

    /// Set camera intrinsics for pose estimation.
    ///
    /// # Arguments
    /// * `fx` - Focal length X (pixels)
    /// * `fy` - Focal length Y (pixels)
    /// * `cx` - Principal point X
    /// * `cy` - Principal point Y
    ///
    /// Returns false, changing nothing, unless both focal lengths are
    /// positive and all four values are finite.
    #[wasm_bindgen]
    pub fn set_intrinsics(&mut self, fx: f64, fy: f64, cx: f64, cy: f64) -> bool {
        let Some(intrinsics) = CameraIntrinsics::checked(fx, fy, cx, cy) else {
            return false;
        };
        self.detector.set_intrinsics(intrinsics);
        true
    }

    /// Detect QR codes in a camera frame.
    ///
    /// # Arguments
    /// * `rgba` - RGBA pixel data
    /// * `width` - Frame width
    /// * `height` - Frame height
    ///
    /// # Returns
    /// Array of detected QR codes as JSON
    #[wasm_bindgen]
    pub fn detect(&self, rgba: &[u8], width: u32, height: u32) -> JsValue {
        let detections = self.detector.detect(rgba, width, height);
        let js_detections: Vec<JsDetectedQr> = detections.iter().map(JsDetectedQr::from).collect();
        serde_wasm_bindgen::to_value(&js_detections).unwrap_or(JsValue::NULL)
    }

    /// Get the current QR size setting in meters.
    #[wasm_bindgen]
    pub fn get_qr_size(&self) -> f32 {
        self.detector.qr_size_meters
    }

    /// Debug: Get number of finder patterns detected (before QR validation).
    /// Returns the count of individual finder patterns found in the frame.
    #[wasm_bindgen]
    pub fn debug_detect_patterns(&self, rgba: &[u8], width: u32, height: u32) -> usize {
        let gray = crate::features::rgba_to_grayscale(rgba);
        let patterns = self
            .detector
            .finder_detector
            .detect_finder_patterns(&gray, width, height);
        patterns.len()
    }

    /// Debug: Get detailed pattern info as JSON.
    #[wasm_bindgen]
    pub fn debug_get_patterns(&self, rgba: &[u8], width: u32, height: u32) -> JsValue {
        let gray = crate::features::rgba_to_grayscale(rgba);
        let patterns = self
            .detector
            .finder_detector
            .detect_finder_patterns(&gray, width, height);

        let pattern_info: Vec<_> = patterns
            .iter()
            .map(|p| {
                serde_json::json!({
                    "center_x": p.center.x,
                    "center_y": p.center.y,
                    "module_size": p.module_size,
                    "size": p.size
                })
            })
            .collect();

        serde_wasm_bindgen::to_value(&pattern_info).unwrap_or(JsValue::NULL)
    }

    /// Debug: Get the computed threshold value.
    #[wasm_bindgen]
    pub fn debug_get_threshold(&self, rgba: &[u8], width: u32, height: u32) -> u8 {
        let gray = crate::features::rgba_to_grayscale(rgba);
        self.detector
            .finder_detector
            .compute_threshold(&gray, width, height)
    }

    /// Debug: Get image stats (min, max, mean) to verify grayscale conversion.
    #[wasm_bindgen]
    pub fn debug_get_image_stats(&self, rgba: &[u8], _width: u32, _height: u32) -> JsValue {
        let gray = crate::features::rgba_to_grayscale(rgba);
        if gray.is_empty() {
            return serde_wasm_bindgen::to_value(&serde_json::json!({
                "error": "empty grayscale"
            }))
            .unwrap_or(JsValue::NULL);
        }

        let min = *gray.iter().min().unwrap_or(&0);
        let max = *gray.iter().max().unwrap_or(&0);
        let sum: u64 = gray.iter().map(|&x| x as u64).sum();
        let mean = sum as f64 / gray.len() as f64;

        serde_wasm_bindgen::to_value(&serde_json::json!({
            "min": min,
            "max": max,
            "mean": mean,
            "len": gray.len()
        }))
        .unwrap_or(JsValue::NULL)
    }
}

impl Default for QrDetectorHandle {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_qr_detector_creation() {
        let detector = QrDetector::new();
        assert!((detector.qr_size_meters - 0.05).abs() < 0.001);
    }

    #[test]
    fn test_set_qr_size() {
        let mut detector = QrDetector::new();
        detector.set_qr_size(0.1);
        assert!((detector.qr_size_meters - 0.1).abs() < 0.001);
    }

    #[test]
    fn test_wasm_handle() {
        let handle = QrDetectorHandle::new();
        assert!((handle.get_qr_size() - 0.05).abs() < 0.001);
    }

    #[test]
    fn test_js_detected_qr_conversion() {
        let qr = DetectedQr {
            center: Vec2::new(100.0, 100.0),
            corners: [
                Vec2::new(50.0, 50.0),
                Vec2::new(150.0, 50.0),
                Vec2::new(150.0, 150.0),
                Vec2::new(50.0, 150.0),
            ],
            size_pixels: 141.0,
            estimated_version: 1,
            pose: Some(TargetPose {
                rotation: [0.0, 0.0, 0.0, 1.0],
                translation: [0.0, 0.0, 0.5],
            }),
            confidence: 0.9,
            decoded: Some(decode::Decoded {
                version: 1,
                level: decode::Level::Q,
                mask: 2,
                text: "hello".to_string(),
                corrected: 0,
            }),
            tilt_measured: false,
        };

        let js_qr = JsDetectedQr::from(&qr);
        assert!(js_qr.has_pose);
        assert!((js_qr.center_x - 100.0).abs() < 0.01);
        assert!((js_qr.confidence - 0.9).abs() < 0.01);
        assert!(js_qr.decoded);
        assert_eq!(js_qr.text, "hello");
        assert_eq!(js_qr.level, "Q");
        assert!(!js_qr.tilt_measured);

        let unread = DetectedQr {
            decoded: None,
            ..qr
        };
        let js_qr = JsDetectedQr::from(&unread);
        assert!(!js_qr.decoded);
        assert_eq!(js_qr.text, "");
        assert_eq!(js_qr.level, "");
    }
}
