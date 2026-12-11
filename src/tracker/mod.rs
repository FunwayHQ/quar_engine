//! Optical flow tracking module for QUAR WebAR Engine.
//!
//! This module provides Lucas-Kanade optical flow tracking and pose estimation:
//! - 3DoF (rotation only) via homography decomposition
//! - 6DoF (rotation + translation) via Essential matrix decomposition

pub mod accelerometer;
pub mod essential;
pub mod essential_pure;
pub mod five_point;
pub mod flow_compensation;
pub mod gyro;
pub mod homography;
pub mod imu_preintegration;
pub mod kalman;
pub mod linalg;
mod optical_flow;
pub mod pose_filter;
mod pyramid;
pub mod robust;
mod rotation;
pub mod rotation_fit;
pub mod scale_estimator;
pub mod stabilization;
mod tracker_6dof;
pub mod triangulation;
mod types;

pub use accelerometer::{
    AccelIntegrator, AccelerometerProcessor, FusedTranslation, TranslationFusion, ZuptDetector,
};
pub use five_point::{compute_essential_5pt, compute_essential_5pt_ransac, FivePointResult};
pub use flow_compensation::{
    compensate_flow_batch, compensate_point, predict_rotation_flow, FlowCameraParams,
    FlowCompensator, GyroBuffer, GyroReading,
};
pub use homography::{
    apply_homography, compute_homography, compute_homography_ransac, decompose_homography,
    forward_transfer_error, pose_from_planar_homography, project_corners,
};
pub use imu_preintegration::{
    ImuBias, ImuBuffer, ImuMeasurement, PreintegratedImu, RotationMatrix, GRAVITY_MAGNITUDE,
    GRAVITY_WORLD,
};
pub use kalman::{MotionModel, MotionState};
pub use optical_flow::{FBTrackResult, LucasKanadeTracker};
pub use pyramid::{build_pyramid, downsample_bilinear, GrayImage};
pub use robust::{
    ransac_flow_filter, AffineModel, FeatureGrid, FeatureQuality, RobustTracker,
    TrackingConfidence, TrackingThresholds,
};
pub use rotation::estimate_rotation;
pub use scale_estimator::{GravityEstimator, ScaleEstimate, ScaleEstimator};
pub use stabilization::{
    AnchorManager, DriftDecay, PositionAnchor, PositionStabilizer, StationaryDetector, VisualAnchor,
};
pub use tracker_6dof::{ScaleMethod, Tracker6DoF, Tracker6DoFConfig};
pub use types::{Point2, Pose3D, TrackResult, TrackerConfig};

use wasm_bindgen::prelude::*;

use crate::features::{non_maximum_suppression, rgba_to_grayscale, FastDetector};

/// Main tracker that maintains state between frames.
pub struct Tracker {
    /// Previous frame grayscale data
    prev_gray: Option<GrayImage>,
    /// Previously tracked points
    prev_points: Vec<Point2>,
    /// Lucas-Kanade tracker
    lk_tracker: LucasKanadeTracker,
    /// FAST detector for finding new features
    fast_detector: FastDetector,
    /// Current pose estimate
    current_pose: Pose3D,
    /// Configuration
    config: TrackerConfig,
    /// Frame counter
    frame_count: u32,
    /// Accumulated translation from optical flow (legacy, kept for compatibility)
    accumulated_translation: [f32; 3],
    /// Robust tracker for RANSAC filtering
    robust_tracker: RobustTracker,
    /// Current tracking confidence
    tracking_confidence: TrackingConfidence,
    /// Last inlier count (for debugging/display)
    last_inlier_count: usize,
    /// Flow compensator for gyro-based rotation removal
    flow_compensator: FlowCompensator,
    /// Whether gyro compensation is enabled
    gyro_compensation_enabled: bool,
    /// Kalman filter for smooth state estimation
    motion_state: MotionState,
    /// Whether Kalman filtering is enabled
    kalman_enabled: bool,
    /// Last frame timestamp for dt calculation
    last_frame_time: f64,
}

impl Tracker {
    /// Create a new tracker with default configuration and VGA resolution.
    pub fn new() -> Self {
        Self::with_config(TrackerConfig::default())
    }

    /// Create a new tracker with custom configuration and default VGA resolution.
    pub fn with_config(config: TrackerConfig) -> Self {
        Self::with_config_and_dimensions(config, 640, 480)
    }

    /// Create a new tracker with custom configuration and resolution.
    pub fn with_config_and_dimensions(config: TrackerConfig, width: u32, height: u32) -> Self {
        Self {
            prev_gray: None,
            prev_points: Vec::new(),
            lk_tracker: LucasKanadeTracker::new(config.window_size, config.pyramid_levels),
            fast_detector: FastDetector::new(config.fast_threshold),
            current_pose: Pose3D::identity(),
            config,
            frame_count: 0,
            accumulated_translation: [0.0, 0.0, 0.0],
            robust_tracker: RobustTracker::new(width, height),
            tracking_confidence: TrackingConfidence::Lost,
            last_inlier_count: 0,
            flow_compensator: FlowCompensator::new(FlowCameraParams::from_fov(width, height, 60.0)),
            gyro_compensation_enabled: false,
            motion_state: MotionState::new(),
            kalman_enabled: true,
            last_frame_time: 0.0,
        }
    }

    /// Process a new frame and return the estimated pose.
    ///
    /// # Arguments
    /// * `rgba` - RGBA pixel data
    /// * `width` - Frame width
    /// * `height` - Frame height
    ///
    /// # Returns
    /// The estimated pose, or None if tracking failed.
    pub fn process_frame(&mut self, rgba: &[u8], width: u32, height: u32) -> Option<Pose3D> {
        self.process_frame_with_time(rgba, width, height, 0.0)
    }

    /// Process a new frame with timestamp for gyro compensation.
    ///
    /// # Arguments
    /// * `rgba` - RGBA pixel data
    /// * `width` - Frame width
    /// * `height` - Frame height
    /// * `timestamp_ms` - Frame timestamp in milliseconds (for gyro interpolation)
    ///
    /// # Returns
    /// The estimated pose, or None if tracking failed.
    pub fn process_frame_with_time(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
        timestamp_ms: f64,
    ) -> Option<Pose3D> {
        self.frame_count += 1;

        // Convert to grayscale
        let gray_data = rgba_to_grayscale(rgba);
        let curr_gray = GrayImage::new(gray_data, width, height);

        // First frame - just detect features
        if self.prev_gray.is_none() {
            self.detect_features(&curr_gray);
            self.prev_gray = Some(curr_gray);
            return Some(self.current_pose);
        }

        let prev_gray = self.prev_gray.as_ref().unwrap();

        // Track points if we have any
        if !self.prev_points.is_empty() {
            // Filter successfully tracked points
            let (curr_points, prev_matched) = if self.config.use_fb_check {
                // Use forward-backward consistency check for better quality
                let fb_results =
                    self.lk_tracker
                        .track_with_fb_check(prev_gray, &curr_gray, &self.prev_points);

                let mut curr = Vec::new();
                let mut prev = Vec::new();

                for (i, result) in fb_results.iter().enumerate() {
                    // Check both forward error and FB error
                    if result.status
                        && result.forward_error < self.config.max_error
                        && result.fb_error <= self.config.fb_threshold
                    {
                        prev.push(self.prev_points[i]);
                        curr.push(result.point);
                    }
                }
                (curr, prev)
            } else {
                // Standard tracking without FB check
                let track_results = self
                    .lk_tracker
                    .track(prev_gray, &curr_gray, &self.prev_points);

                let mut curr = Vec::new();
                let mut prev = Vec::new();

                for (i, result) in track_results.iter().enumerate() {
                    if result.status && result.error < self.config.max_error {
                        prev.push(self.prev_points[i]);
                        curr.push(result.point);
                    }
                }
                (curr, prev)
            };

            // Apply RANSAC filtering to reject outliers
            if curr_points.len() >= self.config.min_tracked_points {
                let (inlier_prev, inlier_curr, confidence, _affine) =
                    self.robust_tracker
                        .process(&prev_matched, &curr_points, width, height);

                self.tracking_confidence = confidence;
                self.last_inlier_count = inlier_prev.len();

                // Only update pose if confidence allows rotation
                if confidence.allow_rotation()
                    && inlier_prev.len() >= self.config.min_tracked_points
                {
                    if let Some(rotation) =
                        estimate_rotation(&inlier_prev, &inlier_curr, width, height)
                    {
                        self.current_pose.apply_rotation(&rotation);
                    }

                    // Only compute translation if confidence allows
                    if confidence.allow_translation() {
                        // Apply gyro compensation if enabled
                        let (comp_prev, comp_curr) =
                            if self.gyro_compensation_enabled && timestamp_ms > 0.0 {
                                let compensated = self.flow_compensator.compensate(
                                    &inlier_prev,
                                    &inlier_curr,
                                    timestamp_ms,
                                );
                                let prev: Vec<_> = compensated.iter().map(|(p, _)| *p).collect();
                                let curr: Vec<_> = compensated.iter().map(|(_, c)| *c).collect();
                                (prev, curr)
                            } else {
                                (inlier_prev.clone(), inlier_curr.clone())
                            };

                        // Calculate optical flow components for 6DoF translation
                        let (flow_x, flow_y, radial_z) =
                            self.calculate_flow_components(&comp_prev, &comp_curr, width, height);

                        // Scale translation by confidence
                        let confidence_scale = confidence.translation_scale();
                        let translation_scale = 0.003 * confidence_scale;

                        // Compute raw measurement
                        let measured_delta = [
                            flow_x * translation_scale,
                            flow_y * translation_scale,
                            radial_z * translation_scale,
                        ];

                        if self.kalman_enabled {
                            // Calculate dt from timestamp
                            let dt = if timestamp_ms > 0.0 && self.last_frame_time > 0.0 {
                                ((timestamp_ms - self.last_frame_time) / 1000.0).clamp(0.001, 0.1)
                            } else {
                                0.016 // Default ~60fps
                            };

                            // Kalman prediction step
                            self.motion_state.predict(dt);

                            // Adapt motion model based on flow magnitude
                            let flow_mag =
                                (flow_x * flow_x + flow_y * flow_y + radial_z * radial_z).sqrt();
                            let gyro_mag = self.flow_compensator.current_rotation_rate() as f64;
                            self.motion_state.adapt_to_motion(gyro_mag, flow_mag as f64);

                            // Compute new position (accumulated + delta)
                            let new_position = [
                                self.accumulated_translation[0] as f64 + measured_delta[0] as f64,
                                self.accumulated_translation[1] as f64 + measured_delta[1] as f64,
                                self.accumulated_translation[2] as f64 + measured_delta[2] as f64,
                            ];

                            // Kalman update with gating (confidence affects measurement noise)
                            let kalman_confidence = confidence_scale as f64;
                            let gate_threshold = 11.34; // Chi-squared 99% for 3 DoF

                            if self.motion_state.update_gated(
                                new_position,
                                kalman_confidence,
                                gate_threshold,
                            ) {
                                // Use Kalman-filtered position
                                let filtered = self.motion_state.position_f32();
                                self.accumulated_translation = filtered;
                            } else {
                                // Measurement rejected - use prediction only
                                let predicted = self.motion_state.position_f32();
                                self.accumulated_translation = predicted;
                            }
                        } else {
                            // Legacy: direct accumulation without Kalman filtering
                            self.accumulated_translation[0] += measured_delta[0];
                            self.accumulated_translation[1] += measured_delta[1];
                            self.accumulated_translation[2] += measured_delta[2];
                        }

                        // Update pose translation
                        self.current_pose.translation = self.accumulated_translation;

                        // Update timestamp for next frame
                        if timestamp_ms > 0.0 {
                            self.last_frame_time = timestamp_ms;
                        }
                    }

                    // Update tracked points with inliers only for better stability
                    self.prev_points = inlier_curr;
                } else {
                    // Low confidence - keep more points but don't update much
                    self.prev_points = curr_points;
                }
            } else {
                // Lost tracking - re-detect features
                self.tracking_confidence = TrackingConfidence::Lost;
                self.last_inlier_count = 0;
                self.detect_features(&curr_gray);
            }
        } else {
            // No points to track - detect new features
            self.tracking_confidence = TrackingConfidence::Lost;
            self.last_inlier_count = 0;
            self.detect_features(&curr_gray);
        }

        // Periodically refresh features to prevent drift
        if self
            .frame_count
            .is_multiple_of(self.config.redetect_interval)
        {
            self.refresh_features(&curr_gray);
        }

        self.prev_gray = Some(curr_gray);
        Some(self.current_pose)
    }

    /// Calculate optical flow components for 6DoF translation.
    ///
    /// Returns (lateral_x, lateral_y, radial_z):
    /// - lateral_x/y: Average flow direction (for X/Y translation)
    /// - radial_z: Expansion/contraction (for Z translation)
    ///
    /// Note: These values include rotation-induced flow. JavaScript should
    /// use gyro rotation rate to filter when to apply translation.
    fn calculate_flow_components(
        &self,
        prev_points: &[Point2],
        curr_points: &[Point2],
        width: u32,
        height: u32,
    ) -> (f32, f32, f32) {
        if prev_points.len() < 8 {
            return (0.0, 0.0, 0.0);
        }

        let cx = width as f32 / 2.0;
        let cy = height as f32 / 2.0;

        // First pass: compute average lateral flow
        let mut total_flow_x = 0.0f32;
        let mut total_flow_y = 0.0f32;
        let mut lateral_count = 0;

        for (prev, curr) in prev_points.iter().zip(curr_points.iter()) {
            let flow_x = curr.x - prev.x;
            let flow_y = curr.y - prev.y;
            let flow_mag = (flow_x * flow_x + flow_y * flow_y).sqrt();

            // Skip only very large flows (outliers)
            if flow_mag > 50.0 {
                continue;
            }

            total_flow_x += flow_x;
            total_flow_y += flow_y;
            lateral_count += 1;
        }

        if lateral_count < 2 {
            return (0.0, 0.0, 0.0);
        }

        // Compute average lateral flow
        let avg_flow_x = total_flow_x / lateral_count as f32;
        let avg_flow_y = total_flow_y / lateral_count as f32;

        // Second pass: compute radial flow with lateral component REMOVED
        // This prevents left/right panning from affecting Z
        let mut total_radial = 0.0f32;
        let mut radial_count = 0;

        for (prev, curr) in prev_points.iter().zip(curr_points.iter()) {
            let flow_x = curr.x - prev.x;
            let flow_y = curr.y - prev.y;
            let flow_mag = (flow_x * flow_x + flow_y * flow_y).sqrt();

            if flow_mag > 50.0 {
                continue;
            }

            // For radial flow, use distance from center
            let prev_rx = prev.x - cx;
            let prev_ry = prev.y - cy;
            let prev_dist = (prev_rx * prev_rx + prev_ry * prev_ry).sqrt();

            // Use points that are at least 10px from center for radial
            if prev_dist > 10.0 {
                // IMPORTANT: Subtract average lateral flow to isolate radial component
                // This prevents pure lateral movement from affecting Z
                let radial_flow_x = flow_x - avg_flow_x;
                let radial_flow_y = flow_y - avg_flow_y;

                let radial_x = prev_rx / prev_dist;
                let radial_y = prev_ry / prev_dist;
                let radial_component = radial_flow_x * radial_x + radial_flow_y * radial_y;

                // Weight by distance - points further from center give better signal
                let weight = (prev_dist / (width as f32 * 0.2)).min(2.0);
                total_radial += radial_component * weight;
                radial_count += 1;
            }
        }

        // Negate lateral for correct camera direction
        let lateral_x = -avg_flow_x;
        let lateral_y = -avg_flow_y;

        // Positive radial = expansion = moving forward
        let raw_radial_z = if radial_count >= 2 {
            total_radial / radial_count as f32
        } else {
            0.0
        };

        // Apply ratio-based lateral suppression
        // Only suppress Z when lateral motion CLEARLY dominates over radial
        // This allows forward/backward motion while filtering pure panning
        let lateral_magnitude = (lateral_x * lateral_x + lateral_y * lateral_y).sqrt();
        let radial_magnitude = raw_radial_z.abs();

        // Suppress when lateral is > 3x the radial magnitude
        let radial_z = if lateral_magnitude > 0.1 && radial_magnitude > 0.001 {
            let ratio = lateral_magnitude / radial_magnitude;
            if ratio > 5.0 {
                // Pure panning - complete suppression
                0.0
            } else if ratio > 2.0 {
                // Transition zone - gradual suppression
                let suppress = 1.0 - ((ratio - 2.0) / 3.0);
                raw_radial_z * suppress
            } else {
                // Forward/backward dominant - full Z
                raw_radial_z
            }
        } else {
            raw_radial_z
        };

        (lateral_x, lateral_y, radial_z)
    }

    /// Detect new features in the image.
    fn detect_features(&mut self, gray: &GrayImage) {
        let keypoints = self
            .fast_detector
            .detect(&gray.data, gray.width, gray.height);
        let filtered = non_maximum_suppression(&keypoints, 8);

        self.prev_points = filtered
            .iter()
            .take(self.config.max_features)
            .map(|kp| Point2::new(kp.x as f32, kp.y as f32))
            .collect();
    }

    /// Refresh features - add new ones in areas without coverage.
    fn refresh_features(&mut self, gray: &GrayImage) {
        if self.prev_points.len() < self.config.min_features {
            // Detect new features
            let keypoints = self
                .fast_detector
                .detect(&gray.data, gray.width, gray.height);
            let filtered = non_maximum_suppression(&keypoints, 8);

            // Build a spatial grid for O(1) proximity checks (20px cell size)
            let cell_size = 20.0f32;
            let grid_w = (gray.width as f32 / cell_size).ceil() as usize + 1;
            let grid_h = (gray.height as f32 / cell_size).ceil() as usize + 1;
            let mut grid = vec![false; grid_w * grid_h];

            // Mark cells occupied by existing points
            for p in &self.prev_points {
                let gx = (p.x / cell_size) as usize;
                let gy = (p.y / cell_size) as usize;
                if gx < grid_w && gy < grid_h {
                    grid[gy * grid_w + gx] = true;
                }
            }

            // Add new points only in unoccupied cells
            for kp in filtered.iter().take(self.config.max_features) {
                let new_point = Point2::new(kp.x as f32, kp.y as f32);
                let gx = (new_point.x / cell_size) as usize;
                let gy = (new_point.y / cell_size) as usize;

                if gx < grid_w && gy < grid_h && !grid[gy * grid_w + gx] {
                    self.prev_points.push(new_point);
                    grid[gy * grid_w + gx] = true;

                    if self.prev_points.len() >= self.config.max_features {
                        break;
                    }
                }
            }
        }
    }

    /// Reset the tracker state.
    pub fn reset(&mut self) {
        self.prev_gray = None;
        self.prev_points.clear();
        self.current_pose = Pose3D::identity();
        self.frame_count = 0;
        self.accumulated_translation = [0.0, 0.0, 0.0];
        self.robust_tracker.reset();
        self.tracking_confidence = TrackingConfidence::Lost;
        self.last_inlier_count = 0;
        self.flow_compensator.reset();
        self.motion_state.reset();
        self.last_frame_time = 0.0;
    }

    /// Enable or disable Kalman filtering for translation smoothing.
    pub fn set_kalman_enabled(&mut self, enabled: bool) {
        self.kalman_enabled = enabled;
    }

    /// Check if Kalman filtering is enabled.
    pub fn is_kalman_enabled(&self) -> bool {
        self.kalman_enabled
    }

    /// Get the current motion model used by the Kalman filter.
    pub fn get_motion_model(&self) -> MotionModel {
        self.motion_state.motion_model()
    }

    /// Get the current velocity estimate from the Kalman filter.
    pub fn get_velocity(&self) -> [f32; 3] {
        self.motion_state.velocity_f32()
    }

    /// Get position uncertainty from the Kalman filter.
    pub fn get_position_uncertainty(&self) -> [f64; 3] {
        self.motion_state.position_uncertainty()
    }

    /// Push a gyroscope reading for flow compensation.
    pub fn push_gyro(&mut self, omega_x: f32, omega_y: f32, omega_z: f32, timestamp_ms: f64) {
        self.flow_compensator
            .push_gyro(omega_x, omega_y, omega_z, timestamp_ms);
        // Auto-enable compensation when we start receiving gyro data
        if !self.gyro_compensation_enabled && self.flow_compensator.gyro_buffer_len() >= 2 {
            self.gyro_compensation_enabled = true;
        }
    }

    /// Enable or disable gyro compensation.
    pub fn set_gyro_compensation(&mut self, enabled: bool) {
        self.gyro_compensation_enabled = enabled;
    }

    /// Check if gyro compensation is active.
    pub fn is_gyro_compensation_enabled(&self) -> bool {
        self.gyro_compensation_enabled && self.flow_compensator.has_gyro_data()
    }

    /// Get current rotation rate from gyro (rad/s).
    pub fn current_rotation_rate(&self) -> f32 {
        self.flow_compensator.current_rotation_rate()
    }

    /// Get the current pose.
    pub fn get_pose(&self) -> Pose3D {
        self.current_pose
    }

    /// Get the number of currently tracked points.
    pub fn tracked_point_count(&self) -> usize {
        self.prev_points.len()
    }

    /// Get the number of inlier points after RANSAC filtering.
    pub fn inlier_count(&self) -> usize {
        self.last_inlier_count
    }

    /// Get the current tracking confidence level.
    pub fn get_confidence(&self) -> TrackingConfidence {
        self.tracking_confidence
    }

    /// Get confidence as a numeric level (0=Lost, 1=Low, 2=Medium, 3=High).
    pub fn get_confidence_level(&self) -> u8 {
        match self.tracking_confidence {
            TrackingConfidence::Lost => 0,
            TrackingConfidence::Low => 1,
            TrackingConfidence::Medium => 2,
            TrackingConfidence::High => 3,
        }
    }
}

impl Default for Tracker {
    fn default() -> Self {
        Self::new()
    }
}

// WASM bindings

/// Opaque handle to a tracker instance.
#[wasm_bindgen]
pub struct TrackerHandle {
    tracker: Tracker,
}

#[wasm_bindgen]
impl TrackerHandle {
    /// Create a new tracker.
    #[wasm_bindgen(constructor)]
    pub fn new() -> TrackerHandle {
        TrackerHandle {
            tracker: Tracker::new(),
        }
    }

    /// Create a tracker with custom configuration.
    #[wasm_bindgen]
    pub fn with_config(
        window_size: u32,
        pyramid_levels: u32,
        fast_threshold: u8,
        max_features: usize,
    ) -> TrackerHandle {
        let config = TrackerConfig {
            window_size,
            pyramid_levels,
            fast_threshold,
            max_features,
            ..Default::default()
        };
        TrackerHandle {
            tracker: Tracker::with_config(config),
        }
    }

    /// Process a frame and return the pose as JSON.
    #[wasm_bindgen]
    pub fn process_frame(&mut self, rgba: &[u8], width: u32, height: u32) -> JsValue {
        match self.tracker.process_frame(rgba, width, height) {
            Some(pose) => serde_wasm_bindgen::to_value(&pose).unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }

    /// Process a frame with timestamp for gyro compensation.
    /// timestamp_ms should be from performance.now() for best results.
    #[wasm_bindgen]
    pub fn process_frame_with_time(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
        timestamp_ms: f64,
    ) -> JsValue {
        match self
            .tracker
            .process_frame_with_time(rgba, width, height, timestamp_ms)
        {
            Some(pose) => serde_wasm_bindgen::to_value(&pose).unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }

    /// Reset the tracker.
    #[wasm_bindgen]
    pub fn reset(&mut self) {
        self.tracker.reset();
    }

    /// Get the number of tracked points.
    #[wasm_bindgen]
    pub fn tracked_points(&self) -> usize {
        self.tracker.tracked_point_count()
    }

    /// Get the number of inlier points after RANSAC filtering.
    #[wasm_bindgen]
    pub fn inlier_points(&self) -> usize {
        self.tracker.inlier_count()
    }

    /// Get the current tracking confidence level (0=Lost, 1=Low, 2=Medium, 3=High).
    #[wasm_bindgen]
    pub fn confidence_level(&self) -> u8 {
        self.tracker.get_confidence_level()
    }

    /// Get the current pose as JSON.
    #[wasm_bindgen]
    pub fn get_pose(&self) -> JsValue {
        serde_wasm_bindgen::to_value(&self.tracker.get_pose()).unwrap_or(JsValue::NULL)
    }

    /// Push a gyroscope reading for flow compensation.
    /// omega_x, omega_y, omega_z are rotation rates in rad/s.
    /// timestamp_ms is the reading timestamp in milliseconds.
    #[wasm_bindgen]
    pub fn push_gyro(&mut self, omega_x: f32, omega_y: f32, omega_z: f32, timestamp_ms: f64) {
        self.tracker
            .push_gyro(omega_x, omega_y, omega_z, timestamp_ms);
    }

    /// Enable or disable gyro-based flow compensation.
    #[wasm_bindgen]
    pub fn set_gyro_compensation(&mut self, enabled: bool) {
        self.tracker.set_gyro_compensation(enabled);
    }

    /// Check if gyro compensation is currently active.
    #[wasm_bindgen]
    pub fn is_gyro_compensation_enabled(&self) -> bool {
        self.tracker.is_gyro_compensation_enabled()
    }

    /// Get current rotation rate from gyro (rad/s).
    #[wasm_bindgen]
    pub fn current_rotation_rate(&self) -> f32 {
        self.tracker.current_rotation_rate()
    }

    /// Enable or disable Kalman filtering for translation smoothing.
    #[wasm_bindgen]
    pub fn set_kalman_enabled(&mut self, enabled: bool) {
        self.tracker.set_kalman_enabled(enabled);
    }

    /// Check if Kalman filtering is enabled.
    #[wasm_bindgen]
    pub fn is_kalman_enabled(&self) -> bool {
        self.tracker.is_kalman_enabled()
    }

    /// Get the current velocity estimate from Kalman filter as [vx, vy, vz].
    #[wasm_bindgen]
    pub fn get_velocity(&self) -> Vec<f32> {
        let v = self.tracker.get_velocity();
        vec![v[0], v[1], v[2]]
    }

    /// Get the current motion model (0=Stationary, 1=Walking, 2=Running).
    #[wasm_bindgen]
    pub fn get_motion_model(&self) -> u8 {
        match self.tracker.get_motion_model() {
            MotionModel::Stationary => 0,
            MotionModel::Walking => 1,
            MotionModel::Running => 2,
        }
    }
}

impl Default for TrackerHandle {
    fn default() -> Self {
        Self::new()
    }
}

// 6DoF Tracker WASM bindings
// Uses pure-Rust linear algebra implementations for WASM compatibility.

/// Opaque handle to a 6DoF tracker instance.
#[wasm_bindgen]
pub struct Tracker6DoFHandle {
    tracker: Tracker6DoF,
}

#[wasm_bindgen]
impl Tracker6DoFHandle {
    /// Create a new 6DoF tracker.
    #[wasm_bindgen(constructor)]
    pub fn new(width: u32, height: u32) -> Tracker6DoFHandle {
        Tracker6DoFHandle {
            tracker: Tracker6DoF::new(width, height),
        }
    }

    /// Process a frame and return the 6DoF pose `{ rotation: [x, y, z, w],
    /// translation: [x, y, z] }`: the camera's orientation and position in
    /// the world (camera-to-world), in the frame of the first camera with
    /// X right, Y down, Z forward.
    #[wasm_bindgen]
    pub fn process_frame(&mut self, rgba: &[u8], width: u32, height: u32) -> JsValue {
        match self.tracker.process_frame(rgba, width, height) {
            Some(pose) => serde_wasm_bindgen::to_value(&pose).unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }

    /// Test Essential matrix computation (for WASM debugging).
    #[wasm_bindgen]
    pub fn test_essential() -> bool {
        use crate::tracker::essential_pure;
        use crate::tracker::linalg::{Mat3, Vec2, Vec3};

        // Create synthetic test data
        let r = Mat3::identity();
        let t = Vec3::new(1.0, 0.0, 0.0);
        let t_norm = t.normalize();

        // Create a few 3D points
        let p1 = Vec3::new(0.0, 0.0, 5.0);
        let p2 = Vec3::new(1.0, 0.0, 4.0);
        let p3 = Vec3::new(-1.0, 0.0, 6.0);
        let p4 = Vec3::new(0.0, 1.0, 5.0);
        let p5 = Vec3::new(0.0, -1.0, 5.0);
        let p6 = Vec3::new(1.0, 1.0, 4.5);
        let p7 = Vec3::new(-1.0, -1.0, 5.5);
        let p8 = Vec3::new(0.5, 0.5, 4.0);

        let points_3d = [p1, p2, p3, p4, p5, p6, p7, p8];

        // Project to first camera (identity)
        let points1: Vec<Vec2> = points_3d
            .iter()
            .map(|p| Vec2::new(p.x / p.z, p.y / p.z))
            .collect();

        // Project to second camera (R, t)
        let points2: Vec<Vec2> = points_3d
            .iter()
            .map(|p| {
                let p2 = r.mul_vec(p).add(&t_norm);
                Vec2::new(p2.x / p2.z, p2.y / p2.z)
            })
            .collect();

        // Compute Essential matrix
        let e_opt = essential_pure::compute_essential_matrix(&points1, &points2);
        e_opt.is_some()
    }

    /// Reset the tracker.
    #[wasm_bindgen]
    pub fn reset(&mut self) {
        self.tracker.reset();
    }

    /// Get the number of tracked points.
    #[wasm_bindgen]
    pub fn tracked_points(&self) -> usize {
        self.tracker.tracked_point_count()
    }

    /// Get the current pose as JSON.
    #[wasm_bindgen]
    pub fn get_pose(&self) -> JsValue {
        serde_wasm_bindgen::to_value(&self.tracker.get_pose()).unwrap_or(JsValue::NULL)
    }

    /// Process a frame, saying when the camera captured it: milliseconds on
    /// the page's clock (`performance.now()`), which is what
    /// `requestVideoFrameCallback` reports as a frame's `captureTime`. Same
    /// result as `process_frame`, plus: the time lets gyroscope readings
    /// given to `push_rotation_rate` be lined up with the picture.
    #[wasm_bindgen]
    pub fn process_frame_at(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
        time_ms: f64,
    ) -> JsValue {
        match self.tracker.process_frame_at(rgba, width, height, time_ms) {
            Some(pose) => serde_wasm_bindgen::to_value(&pose).unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }

    /// Give the tracker a gyroscope reading exactly as the browser reports
    /// it in a `devicemotion` event: `event.timeStamp`, then
    /// `event.rotationRate.alpha`, `.beta`, `.gamma` (degrees per second),
    /// then `screen.orientation.angle`.
    ///
    /// Do not convert or reorder anything. Browsers disagree about which
    /// axis each rate belongs to (WebKit differs from the standard), and
    /// devices about how late a camera frame is stamped, so the tracker
    /// works both out itself by checking the readings against the camera's
    /// own turning, and uses the gyroscope only once they agree. Frames must
    /// be given with `process_frame_at` for this to work.
    #[wasm_bindgen]
    pub fn push_rotation_rate(
        &mut self,
        time_ms: f64,
        alpha: f64,
        beta: f64,
        gamma: f64,
        screen_angle: f64,
    ) {
        self.tracker
            .push_rotation_rate(time_ms, alpha, beta, gamma, screen_angle);
    }

    /// What the tracker made of the frame last processed, for looking inside
    /// it: `{ mode, new_keyframe, matches, turn_inliers, travel_inliers,
    /// parallax_deg, travel_share, gyro_gap_deg, gyro_used }`. `mode` is
    /// "first", "turned" (the camera only turned since the keyframe),
    /// "travelled", "unmatched" (orientation carried forward, position
    /// kept) or "restarted" (new points were detected).
    #[wasm_bindgen]
    pub fn frame_report(&self) -> JsValue {
        serde_wasm_bindgen::to_value(&self.tracker.frame_report()).unwrap_or(JsValue::NULL)
    }

    /// Whether the gyroscope is in use: "none" (no readings), "checking"
    /// (being compared with the camera; this takes a few degrees of
    /// turning), "used", or "rejected" (it contradicts the camera and is
    /// left out).
    #[wasm_bindgen]
    pub fn gyro_status(&self) -> String {
        self.tracker.gyro_status().name().to_string()
    }

    /// Share of the camera's turning that the gyroscope accounts for, under
    /// the best way found of reading it: 1 is all of it.
    #[wasm_bindgen]
    pub fn gyro_agreement(&self) -> f64 {
        self.tracker.gyro_agreement()
    }

    /// Once the gyroscope is in use: how many milliseconds after the motion
    /// it shows a camera frame is stamped. NaN before that.
    #[wasm_bindgen]
    pub fn gyro_delay_ms(&self) -> f64 {
        self.tracker
            .gyro_reading()
            .map(|(_, delay)| delay)
            .unwrap_or(f64::NAN)
    }

    /// Once the gyroscope is in use: the order in which this browser names
    /// its axes, "standard" or "webkit". Empty before that.
    #[wasm_bindgen]
    pub fn gyro_axis_order(&self) -> String {
        self.tracker
            .gyro_reading()
            .map(|(order, _)| order.name().to_string())
            .unwrap_or_default()
    }

    /// Field of view the tracker assumes along the longer side of the
    /// frame, in degrees. 70 unless set.
    #[wasm_bindgen]
    pub fn get_field_of_view(&self) -> f64 {
        self.tracker.get_field_of_view()
    }

    /// Tell the tracker the camera's field of view along the longer side of
    /// the frame, in degrees. Returns false, changing nothing, for a value
    /// outside 10..170. Worth getting right: a camera 10 degrees wider than
    /// assumed makes the pose several times shakier. Tracking restarts.
    #[wasm_bindgen]
    pub fn set_field_of_view(&mut self, degrees: f64) -> bool {
        self.tracker.set_field_of_view(degrees)
    }

    /// Set calibrated camera intrinsics, in pixels of the frames passed to
    /// `process_frame`: focal lengths and principal point. Returns false,
    /// changing nothing, for values that are not finite or focal lengths
    /// that are not positive. Tracking restarts.
    #[wasm_bindgen]
    pub fn set_intrinsics(&mut self, fx: f64, fy: f64, cx: f64, cy: f64) -> bool {
        self.tracker.set_intrinsics(fx, fy, cx, cy)
    }

    /// How strongly reported poses are smoothed: 0 (off) to 1 (heaviest).
    #[wasm_bindgen]
    pub fn get_smoothing(&self) -> f32 {
        self.tracker.get_smoothing()
    }

    /// Set how strongly reported poses are smoothed: 0 turns smoothing off,
    /// 1 is the heaviest. The filter smooths hard while the camera is nearly
    /// still and lightly while it moves, so that virtual objects stop
    /// shaking without trailing behind the picture. Default 0.5.
    #[wasm_bindgen]
    pub fn set_smoothing(&mut self, strength: f32) {
        self.tracker.set_smoothing(strength);
    }

    /// Get the translation scale: the assumed distance (world units,
    /// nominally metres) from the camera to the typical tracked scene point.
    #[wasm_bindgen]
    pub fn get_scale(&self) -> f32 {
        self.tracker.get_scale()
    }

    /// Set the translation scale: how far (world units, nominally metres)
    /// the scene is from the camera. A single camera cannot measure absolute
    /// distance; translation is reported relative to this. Default 1.5.
    #[wasm_bindgen]
    pub fn set_scale(&mut self, scale: f32) {
        self.tracker.set_scale(scale);
    }

    /// Median parallax in degrees between the keyframe and the current view
    /// (near zero while the camera only rotates).
    #[wasm_bindgen]
    pub fn get_last_parallax(&self) -> f64 {
        self.tracker.get_last_parallax()
    }

    // ==================== VIO Methods ====================

    /// Enable or disable VIO (Visual-Inertial Odometry) mode.
    #[wasm_bindgen]
    pub fn set_vio_enabled(&mut self, enabled: bool) {
        self.tracker.set_vio_enabled(enabled);
    }

    /// Check if VIO mode is enabled.
    #[wasm_bindgen]
    pub fn is_vio_enabled(&self) -> bool {
        self.tracker.is_vio_enabled()
    }

    /// Enable or disable keyframe-based translation.
    /// When enabled, translation uses larger temporal baseline for more reliable estimation.
    #[wasm_bindgen]
    pub fn set_keyframe_translation_enabled(&mut self, enabled: bool) {
        self.tracker.set_keyframe_translation_enabled(enabled);
    }

    /// Check if keyframe-based translation is enabled.
    #[wasm_bindgen]
    pub fn is_keyframe_translation_enabled(&self) -> bool {
        self.tracker.is_keyframe_translation_enabled()
    }

    /// Check if VIO is initialized (gravity estimated).
    #[wasm_bindgen]
    pub fn is_vio_initialized(&self) -> bool {
        self.tracker.is_vio_initialized()
    }

    /// Push an IMU measurement (accelerometer + gyroscope).
    ///
    /// # Arguments
    /// * `ax, ay, az` - Acceleration in m/s²
    /// * `gx, gy, gz` - Angular velocity in rad/s
    /// * `timestamp` - Timestamp in seconds
    #[wasm_bindgen]
    #[allow(clippy::too_many_arguments)]
    pub fn push_imu(
        &mut self,
        ax: f64,
        ay: f64,
        az: f64,
        gx: f64,
        gy: f64,
        gz: f64,
        timestamp: f64,
    ) {
        self.tracker
            .push_imu_components(ax, ay, az, gx, gy, gz, timestamp);
    }

    /// Process a frame with VIO fusion.
    /// Returns the pose as JSON.
    #[wasm_bindgen]
    pub fn process_frame_vio(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
        timestamp: f64,
    ) -> JsValue {
        match self
            .tracker
            .process_frame_vio(rgba, width, height, timestamp)
        {
            Some(pose) => serde_wasm_bindgen::to_value(&pose).unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }

    /// Get estimated gravity vector as [gx, gy, gz].
    #[wasm_bindgen]
    pub fn get_gravity(&self) -> Vec<f64> {
        let g = self.tracker.get_gravity();
        vec![g[0], g[1], g[2]]
    }

    /// Get current VIO scale estimate.
    #[wasm_bindgen]
    pub fn get_vio_scale(&self) -> f64 {
        self.tracker.get_vio_scale()
    }

    /// Get scale estimation confidence (0.0-1.0).
    #[wasm_bindgen]
    pub fn get_scale_confidence(&self) -> f64 {
        self.tracker.get_scale_confidence()
    }

    /// Get IMU buffer length (number of IMU samples stored).
    #[wasm_bindgen]
    pub fn imu_buffer_len(&self) -> usize {
        self.tracker.imu_buffer_len()
    }

    /// Clear the IMU buffer.
    #[wasm_bindgen]
    pub fn clear_imu_buffer(&mut self) {
        self.tracker.clear_imu_buffer();
    }

    // ==================== Accelerometer Methods ====================

    /// Check if device is stationary (from ZUPT detection).
    #[wasm_bindgen]
    pub fn is_stationary(&self) -> bool {
        self.tracker.is_stationary()
    }

    /// Get accelerometer-derived velocity as [vx, vy, vz] in m/s.
    #[wasm_bindgen]
    pub fn get_accel_velocity(&self) -> Vec<f64> {
        let v = self.tracker.get_accel_velocity();
        vec![v[0], v[1], v[2]]
    }

    /// Get accelerometer-derived speed (magnitude) in m/s.
    #[wasm_bindgen]
    pub fn get_accel_speed(&self) -> f64 {
        self.tracker.get_accel_speed()
    }

    /// Get accelerometer-derived position as [x, y, z] in meters.
    #[wasm_bindgen]
    pub fn get_accel_position(&self) -> Vec<f64> {
        let p = self.tracker.get_accel_position();
        vec![p[0], p[1], p[2]]
    }

    /// Reset accelerometer position to zero.
    #[wasm_bindgen]
    pub fn reset_accel_position(&mut self) {
        self.tracker.reset_accel_position();
    }

    // ==================== Stabilization Methods ====================

    /// Enable or disable position stabilization.
    #[wasm_bindgen]
    pub fn set_stabilization_enabled(&mut self, enabled: bool) {
        self.tracker.set_stabilization_enabled(enabled);
    }

    /// Check if stabilization is enabled.
    #[wasm_bindgen]
    pub fn is_stabilization_enabled(&self) -> bool {
        self.tracker.is_stabilization_enabled()
    }

    /// Get stabilized stationary state.
    #[wasm_bindgen]
    pub fn is_stabilized_stationary(&self) -> bool {
        self.tracker.is_stabilized_stationary()
    }

    /// Get stationary duration from stabilizer (seconds).
    #[wasm_bindgen]
    pub fn stabilizer_stationary_duration(&self) -> f64 {
        self.tracker.stabilizer_stationary_duration()
    }

    /// Update stabilizer with optical flow magnitude.
    /// Call this each frame after processing.
    #[wasm_bindgen]
    pub fn update_stabilizer(&mut self, flow_magnitude: f64, time: f64) {
        self.tracker.update_stabilizer(flow_magnitude, time);
    }

    /// Apply position stabilization.
    /// Call after computing translation each frame.
    #[wasm_bindgen]
    pub fn apply_stabilization(&mut self) {
        self.tracker.apply_stabilization();
    }

    /// Reset the stabilizer.
    #[wasm_bindgen]
    pub fn reset_stabilizer(&mut self) {
        self.tracker.reset_stabilizer();
    }

    // ==================== Map Points Methods ====================

    /// Get the number of triangulated 3D map points.
    #[wasm_bindgen]
    pub fn map_point_count(&self) -> usize {
        self.tracker.map_point_count()
    }

    /// Get map points as a flat array [x1, y1, z1, x2, y2, z2, ...].
    /// Points are in camera frame coordinates (scaled by current scale factor).
    #[wasm_bindgen]
    pub fn get_map_points(&self) -> Vec<f64> {
        self.tracker.get_map_points()
    }

    /// Get map points transformed to gravity-aligned world frame.
    /// Returns a flat array [x1, y1, z1, x2, y2, z2, ...].
    /// World frame has Y pointing up (opposite to gravity).
    #[wasm_bindgen]
    pub fn get_map_points_world(&self) -> Vec<f64> {
        self.tracker.get_map_points_world()
    }

    /// Get the gravity rotation matrix as a flat array (row-major, 9 elements).
    /// This transforms from camera frame to gravity-aligned world frame.
    #[wasm_bindgen]
    pub fn get_gravity_rotation(&self) -> Vec<f64> {
        self.tracker.get_gravity_rotation()
    }

    /// Clear all map points.
    #[wasm_bindgen]
    pub fn clear_map_points(&mut self) {
        self.tracker.clear_map_points();
    }
}

impl Default for Tracker6DoFHandle {
    fn default() -> Self {
        Self::new(640, 480)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tracker_creation() {
        let tracker = Tracker::new();
        assert_eq!(tracker.tracked_point_count(), 0);
    }

    #[test]
    fn test_tracker_first_frame() {
        let mut tracker = Tracker::new();

        // Create a simple test image with some texture
        let mut rgba = vec![128u8; 100 * 100 * 4];
        // Add some variation to create detectable features
        for y in 0..100 {
            for x in 0..100 {
                let idx = (y * 100 + x) * 4;
                let val = if (x / 10 + y / 10) % 2 == 0 { 200 } else { 50 };
                rgba[idx] = val;
                rgba[idx + 1] = val;
                rgba[idx + 2] = val;
                rgba[idx + 3] = 255;
            }
        }

        let pose = tracker.process_frame(&rgba, 100, 100);
        assert!(pose.is_some());
    }

    #[test]
    fn test_tracker_reset() {
        let mut tracker = Tracker::new();
        tracker.reset();
        assert_eq!(tracker.tracked_point_count(), 0);
    }
}
