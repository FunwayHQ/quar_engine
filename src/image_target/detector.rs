//! Image Target Detection
//!
//! Detects registered image targets in camera frames using feature matching
//! and RANSAC-based homography estimation.

use super::follow::{local_scale, measure_and_fit, predict, Frame};
use super::template::{smooth_for_descriptors, ImageTemplate};
use crate::camera::CameraIntrinsics;
use crate::features::{
    compute_descriptors_filtered, non_maximum_suppression_grid, rgba_to_grayscale, FastDetector,
    KeyPoint, OrbDescriptor, DEFAULT_RATIO,
};
use crate::tracker::homography::{
    compute_homography_ransac, pose_from_planar_homography, project_corners,
};
use crate::tracker::linalg::{rotation_matrix_to_quaternion, Mat3, Vec2};

/// Side of the grid cells, in pixels, that each keep one corner of the frame.
const FRAME_CELL_SIZE: u32 = 10;

/// Most features described per camera frame.
const MAX_FRAME_FEATURES: usize = 400;

/// How far the size a fit gives the template about an inlier may be from the
/// size of the pyramid level that inlier was found at, either way. Three
/// quarters of a find's inliers, and at least `min_inliers`, have to agree
/// within this. In true finds of a made-up picture every inlier did (0.54 to
/// 1.15 times); of the 8 inliers of the chance fit the site test once took for
/// the demo picture, 3 did. The demo picture drawn at 144 views was found in
/// 87 with this check and 88 without; the one find it took away was 82 px out.
const SCALE_AGREES: f64 = 2.0;

/// How far a point may be from where a fresh find puts it and still be
/// found by `follow::measure_and_fit`, in whole pixels: a find is a few
/// pixels out at its corners.
const SEARCH_AFTER_A_FIND: i32 = 5;

/// How far a followed point may be from where the flow puts it.
const SEARCH_WHILE_FOLLOWING: i32 = 3;

/// While some picture is followed, the others are looked for in one frame
/// of this many (describing the frame's corners costs more than following
/// several pictures). With none followed, or one just lost, in every frame.
const SEARCH_EVERY_WHILE_FOLLOWING: usize = 3;

/// How many descriptor comparisons one call to `track` spends looking for
/// pictures it is not following (the frame's descriptors times each
/// template's, summed over the templates looked for; at least one template
/// is always looked for). Each picture not followed is looked for in turn.
pub const DEFAULT_SEARCH_BUDGET: usize = 1_500_000;

/// Configuration for image target detection.
#[derive(Debug, Clone)]
pub struct DetectorConfig {
    /// Minimum number of matches required
    pub min_matches: usize,
    /// RANSAC inlier threshold in pixels
    pub ransac_threshold: f64,
    /// Maximum RANSAC iterations
    pub ransac_iterations: usize,
    /// Minimum inliers after RANSAC
    pub min_inliers: usize,
    /// FAST detector threshold for frame features
    pub fast_threshold: u8,
    /// Maximum Hamming distance for descriptor matching
    pub max_descriptor_distance: u32,
    /// Ratio test threshold (lower = stricter)
    pub ratio_threshold: f32,
}

impl Default for DetectorConfig {
    fn default() -> Self {
        Self {
            min_matches: 10,
            ransac_threshold: 3.0,
            ransac_iterations: 200,
            min_inliers: 8,
            fast_threshold: 12,
            max_descriptor_distance: 64,
            ratio_threshold: DEFAULT_RATIO,
        }
    }
}

/// 6DoF pose from homography decomposition.
#[derive(Debug, Clone, Copy)]
pub struct TargetPose {
    /// Rotation as quaternion [x, y, z, w]
    pub rotation: [f32; 4],
    /// Translation in meters [x, y, z]
    pub translation: [f32; 3],
}

impl TargetPose {
    /// Create an identity pose.
    pub fn identity() -> Self {
        Self {
            rotation: [0.0, 0.0, 0.0, 1.0],
            translation: [0.0, 0.0, 0.0],
        }
    }
}

/// Result of detecting a single target.
#[derive(Debug, Clone)]
pub struct DetectedTarget {
    /// ID of the detected template
    pub template_id: String,
    /// 3x3 homography matrix (row-major)
    pub homography: Mat3,
    /// Projected corners in camera frame [TL, TR, BR, BL]
    pub corners: [Vec2; 4],
    /// 6DoF pose (if camera intrinsics available)
    pub pose: Option<TargetPose>,
    /// Detection confidence (0-1)
    pub confidence: f32,
    /// Number of inlier matches
    pub num_inliers: usize,
    /// Center point in camera frame
    pub center: Vec2,
    /// Whether it was followed from the frame before (`track`), not found
    /// afresh.
    pub followed: bool,
}

/// A picture `track` is following, and where it was in the last frame.
#[derive(Debug, Clone)]
struct Following {
    id: String,
    homography: Mat3,
}

/// Image target detector.
pub struct ImageTargetDetector {
    /// Registered templates
    templates: Vec<ImageTemplate>,
    /// Configuration
    config: DetectorConfig,
    /// FAST detector for frame features
    fast_detector: FastDetector,
    /// Camera intrinsics (optional, for pose estimation)
    intrinsics: Option<CameraIntrinsics>,
    /// The pictures `track` follows.
    following: Vec<Following>,
    /// The last frame `track` was given.
    last_frame: Option<Frame>,
    /// Which template `track` looks for first next time.
    next_search: usize,
    /// See `DEFAULT_SEARCH_BUDGET`.
    search_budget: usize,
    /// Frames `track` has been given since it last looked for pictures.
    since_search: usize,
}

impl ImageTargetDetector {
    /// Create a new detector with default configuration.
    pub fn new() -> Self {
        Self::with_config(DetectorConfig::default())
    }

    /// Create a detector with custom configuration.
    pub fn with_config(config: DetectorConfig) -> Self {
        Self {
            templates: Vec::new(),
            fast_detector: FastDetector::new(config.fast_threshold),
            intrinsics: None,
            config,
            following: Vec::new(),
            last_frame: None,
            next_search: 0,
            search_budget: DEFAULT_SEARCH_BUDGET,
            since_search: 0,
        }
    }

    /// How many descriptor comparisons `track` may spend in a frame looking
    /// for pictures it is not following (see `DEFAULT_SEARCH_BUDGET`).
    pub fn set_search_budget(&mut self, comparisons: usize) {
        self.search_budget = comparisons;
    }

    /// Stop following every picture: the next frames given to `track` are
    /// not taken to follow on from the last.
    pub fn forget(&mut self) {
        self.following.clear();
        self.last_frame = None;
    }

    /// How many pictures `track` is following.
    pub fn following_count(&self) -> usize {
        self.following.len()
    }

    /// Set camera intrinsics for pose estimation.
    pub fn set_intrinsics(&mut self, intrinsics: CameraIntrinsics) {
        self.intrinsics = Some(intrinsics);
    }

    /// Set camera intrinsics from parameters.
    pub fn set_intrinsics_from_params(&mut self, fx: f64, fy: f64, cx: f64, cy: f64) {
        // Use principal point as approximate center, derive dimensions
        let width = (cx * 2.0) as u32;
        let height = (cy * 2.0) as u32;
        self.intrinsics = Some(CameraIntrinsics::new(fx, fy, cx, cy, width, height));
    }

    /// Add a template to the detector.
    ///
    /// A template with the same id as an existing one replaces it.
    pub fn add_template(&mut self, template: ImageTemplate) -> bool {
        if !template.is_valid() {
            return false;
        }
        self.following.retain(|f| f.id != template.id);
        self.templates.retain(|existing| existing.id != template.id);
        self.templates.push(template);
        true
    }

    /// Add a template from RGBA image data.
    pub fn add_template_from_image(
        &mut self,
        id: &str,
        rgba: &[u8],
        width: u32,
        height: u32,
        physical_width_meters: f32,
    ) -> bool {
        let template = ImageTemplate::from_image(id, rgba, width, height, physical_width_meters);
        self.add_template(template)
    }

    /// Get the number of registered templates.
    pub fn template_count(&self) -> usize {
        self.templates.len()
    }

    /// Get template by ID.
    pub fn get_template(&self, id: &str) -> Option<&ImageTemplate> {
        self.templates.iter().find(|t| t.id == id)
    }

    /// Remove a template by ID.
    pub fn remove_template(&mut self, id: &str) -> bool {
        if let Some(pos) = self.templates.iter().position(|t| t.id == id) {
            self.templates.remove(pos);
            self.following.retain(|f| f.id != id);
            true
        } else {
            false
        }
    }

    /// Detect all registered targets in a camera frame.
    ///
    /// # Arguments
    /// * `rgba` - RGBA pixel data
    /// * `width` - Frame width
    /// * `height` - Frame height
    ///
    /// # Returns
    /// Vector of detected targets (may be empty)
    pub fn detect(&self, rgba: &[u8], width: u32, height: u32) -> Vec<DetectedTarget> {
        if self.templates.is_empty() {
            return Vec::new();
        }

        // Convert frame to grayscale
        let gray = rgba_to_grayscale(rgba);
        let Some((frame_descriptors, frame_positions)) = self.describe_frame(&gray, width, height)
        else {
            return Vec::new();
        };

        // Try to detect each template
        let mut detections = Vec::new();

        for template in &self.templates {
            if let Some(detection) = self.detect_template(
                template,
                &frame_descriptors,
                &frame_positions,
                width,
                height,
            ) {
                detections.push(detection);
            }
        }

        detections
    }

    /// The frame's corners, described: the strongest corner of each small
    /// cell, then the strongest of those (the grid keeps the cost linear in
    /// the number of corners, which a detailed frame has thousands of),
    /// described on a smoothed copy, as the templates are. None where there
    /// are too few to match.
    fn describe_frame(
        &self,
        gray: &[u8],
        width: u32,
        height: u32,
    ) -> Option<(Vec<OrbDescriptor>, Vec<Vec2>)> {
        let keypoints = self.fast_detector.detect(gray, width, height);
        let mut filtered = non_maximum_suppression_grid(&keypoints, width, height, FRAME_CELL_SIZE);
        filtered.sort();
        let limited: Vec<KeyPoint> = filtered.into_iter().take(MAX_FRAME_FEATURES).collect();
        if limited.len() < self.config.min_matches {
            return None;
        }
        let smoothed = smooth_for_descriptors(gray, width as usize, height as usize);
        let (descriptors, keypoints) =
            compute_descriptors_filtered(&smoothed, width as usize, height as usize, &limited);
        if descriptors.len() < self.config.min_matches {
            return None;
        }
        let positions = keypoints
            .iter()
            .map(|kp| Vec2::new(kp.x as f64, kp.y as f64))
            .collect();
        Some((descriptors, positions))
    }

    /// Find the registered pictures in a frame of a camera that films on,
    /// following those found in the frames before.
    ///
    /// A picture found is followed from then on (`follow.rs`): carried on by
    /// optical flow and measured against the picture itself in each frame,
    /// which costs far less than looking for it afresh and places it more
    /// exactly. Pictures not followed are looked for in turn, as many each
    /// time as the search budget allows (`set_search_budget`), the frame's
    /// corners described once for all of them: in every frame while none is
    /// followed or one was just lost, otherwise in one frame of three. Give the frames in the order
    /// they were filmed, at one size; `forget` when the next frame does not
    /// follow on from the last.
    pub fn track(&mut self, rgba: &[u8], width: u32, height: u32) -> Vec<DetectedTarget> {
        let (w, h) = (width as usize, height as usize);
        if self.templates.is_empty() || w == 0 || h == 0 || rgba.len() < w * h * 4 {
            self.forget();
            return Vec::new();
        }
        let frame = Frame::new(rgba_to_grayscale(&rgba[..w * h * 4]), w, h);
        let last = self.last_frame.take();
        let mut found = Vec::new();
        let mut following = Vec::new();
        let mut lost = Vec::new();

        // Those followed into the last frame are followed into this one.
        for was in std::mem::take(&mut self.following) {
            let Some(template) = self.templates.iter().find(|t| t.id == was.id) else {
                continue;
            };
            let carried = last.as_ref().and_then(|last| {
                let predicted = predict(template, &was.homography, last, &frame)?;
                measure_and_fit(template, &predicted, &frame, SEARCH_WHILE_FOLLOWING)
            });
            let target = carried.and_then(|followed| {
                self.target_from(
                    template,
                    followed.homography,
                    followed.inliers,
                    followed.looked_for,
                    true,
                    width,
                    height,
                )
            });
            match target {
                Some(target) => {
                    following.push(Following {
                        id: template.id.clone(),
                        homography: target.homography,
                    });
                    found.push(target);
                }
                None => lost.push(template.id.clone()),
            }
        }

        // The rest are looked for: those just lost first, then in turn.
        let unfollowed: Vec<usize> = {
            let count = self.templates.len();
            let start = self.next_search % count;
            let (mut order, rest): (Vec<usize>, Vec<usize>) = (0..count)
                .map(|k| (start + k) % count)
                .filter(|&i| following.iter().all(|f| f.id != self.templates[i].id))
                .partition(|&i| lost.contains(&self.templates[i].id));
            order.extend(rest);
            order
        };
        let due = following.is_empty()
            || !lost.is_empty()
            || self.since_search + 1 >= SEARCH_EVERY_WHILE_FOLLOWING;
        self.since_search += 1;
        if !unfollowed.is_empty() && due {
            self.since_search = 0;
            if let Some((descriptors, positions)) = self.describe_frame(&frame.grey, width, height)
            {
                let mut spent = 0usize;
                for (k, &i) in unfollowed.iter().enumerate() {
                    let template = &self.templates[i];
                    let cost = template.feature_count() * descriptors.len();
                    if k > 0 && spent + cost > self.search_budget {
                        break;
                    }
                    spent += cost;
                    self.next_search = i + 1;
                    let Some(detection) =
                        self.detect_template(template, &descriptors, &positions, width, height)
                    else {
                        continue;
                    };
                    // The find is a few pixels out at its corners: its points
                    // are measured against the picture, and the homography
                    // fitted to them, where enough are found.
                    let refined = measure_and_fit(
                        template,
                        &detection.homography,
                        &frame,
                        SEARCH_AFTER_A_FIND,
                    )
                    .and_then(|fit| {
                        self.target_from(
                            template,
                            fit.homography,
                            fit.inliers,
                            fit.looked_for,
                            false,
                            width,
                            height,
                        )
                    });
                    let target = refined.unwrap_or(detection);
                    following.push(Following {
                        id: template.id.clone(),
                        homography: target.homography,
                    });
                    found.push(target);
                }
            }
        }

        self.following = following;
        self.last_frame = Some(frame);
        found
    }

    /// What is reported of a picture where `homography` shows it, or None
    /// where that would not be a picture seen from its front.
    #[allow(clippy::too_many_arguments)]
    fn target_from(
        &self,
        template: &ImageTemplate,
        homography: Mat3,
        inliers: usize,
        looked_for: usize,
        followed: bool,
        width: u32,
        height: u32,
    ) -> Option<DetectedTarget> {
        let corners = project_corners(&homography, &template.corners);
        if !is_valid_quadrilateral(&corners, width, height) {
            return None;
        }
        let center = Vec2::new(
            (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4.0,
            (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4.0,
        );
        Some(DetectedTarget {
            template_id: template.id.clone(),
            pose: self.compute_pose(&homography, template),
            homography,
            corners,
            confidence: (inliers as f32 / looked_for.max(1) as f32).min(1.0),
            num_inliers: inliers,
            center,
            followed,
        })
    }

    /// Detect a single template in the frame.
    fn detect_template(
        &self,
        template: &ImageTemplate,
        frame_descriptors: &[OrbDescriptor],
        frame_positions: &[Vec2],
        frame_width: u32,
        frame_height: u32,
    ) -> Option<DetectedTarget> {
        // Match descriptors with ratio test for better quality
        let matches = crate::features::match_with_ratio_test(
            &template.descriptors,
            frame_descriptors,
            self.config.max_descriptor_distance,
            self.config.ratio_threshold,
        );

        if matches.len() < self.config.min_matches {
            return None;
        }

        // Get template keypoint positions
        let template_positions = template.keypoint_positions();

        // Build point correspondences
        let src_points: Vec<Vec2> = matches
            .iter()
            .map(|m| template_positions[m.query_idx])
            .collect();
        let dst_points: Vec<Vec2> = matches
            .iter()
            .map(|m| frame_positions[m.train_idx])
            .collect();

        // Compute homography with RANSAC
        let (homography, inlier_mask) = compute_homography_ransac(
            &src_points,
            &dst_points,
            self.config.ransac_threshold,
            self.config.ransac_iterations,
        )?;

        // Count inliers
        let num_inliers: usize = inlier_mask.iter().filter(|&&x| x).count();

        if num_inliers < self.config.min_inliers {
            return None;
        }

        // Each corner of the frame was matched to the template's pyramid
        // level nearest in size to the template as the frame shows it. In a
        // true find the inliers' levels therefore agree with the size the fit
        // gives the template about them; a chance fit draws its inliers from
        // levels of every size.
        let agreeing = matches
            .iter()
            .zip(&inlier_mask)
            .filter(|(m, &inlier)| {
                inlier
                    && template.scales.get(m.query_idx).is_none_or(|&level| {
                        let ratio =
                            local_scale(&homography, &template_positions[m.query_idx]) / level;
                        ratio.is_finite() && ratio.ln().abs() <= SCALE_AGREES.ln()
                    })
            })
            .count();
        if agreeing < self.config.min_inliers || 4 * agreeing < 3 * num_inliers {
            return None;
        }

        // Project template corners to frame
        let corners = project_corners(&homography, &template.corners);

        // Validate projected corners (should form a reasonable quadrilateral)
        if !is_valid_quadrilateral(&corners, frame_width, frame_height) {
            return None;
        }

        // Compute center
        let center = Vec2::new(
            (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4.0,
            (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4.0,
        );

        // Compute confidence based on inlier ratio and match quality
        // Matches are counted against the features of one pyramid level: the
        // target is seen at one size, so only about one level can match.
        let inlier_ratio = num_inliers as f32 / matches.len() as f32;
        let match_ratio = matches.len() as f32 / template.base_feature_count.max(1) as f32;
        let confidence = (inlier_ratio * 0.6 + match_ratio.min(1.0) * 0.4).min(1.0);

        // Compute pose if intrinsics available
        let pose = self.compute_pose(&homography, template);

        Some(DetectedTarget {
            template_id: template.id.clone(),
            homography,
            corners,
            pose,
            confidence,
            num_inliers,
            center,
            followed: false,
        })
    }

    /// Compute 6DoF pose from homography.
    fn compute_pose(&self, homography: &Mat3, template: &ImageTemplate) -> Option<TargetPose> {
        let intrinsics = self.intrinsics.as_ref()?;

        // Build camera intrinsics matrix K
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

        // The homography maps template pixels to frame pixels. Prepend the
        // map from metric coordinates on the target (origin at its centre,
        // X right, Y down) to template pixels, so that the pose comes out in
        // metres and is anchored at the centre of the target.
        let pixels_per_metre = template.image_width as f64 / template.width_meters as f64;
        let metric_to_template = Mat3::new(
            pixels_per_metre,
            0.0,
            template.image_width as f64 / 2.0,
            0.0,
            pixels_per_metre,
            template.image_height as f64 / 2.0,
            0.0,
            0.0,
            1.0,
        );
        let metric_to_frame = homography.mul(&metric_to_template);

        let (r, t) = pose_from_planar_homography(&metric_to_frame, &k)?;

        Some(TargetPose {
            rotation: rotation_matrix_to_quaternion(&r),
            translation: [t.x as f32, t.y as f32, t.z as f32],
        })
    }
}

impl Default for ImageTargetDetector {
    fn default() -> Self {
        Self::new()
    }
}

// ============================================================================
// Helper Functions
// ============================================================================

/// Check if corners form a valid, visible quadrilateral.
fn is_valid_quadrilateral(corners: &[Vec2; 4], frame_width: u32, frame_height: u32) -> bool {
    // A target is often only partly in view, so its corners may lie well
    // outside the frame. Allow up to one frame size beyond each edge; a
    // homography that throws corners further than that is not a detection.
    let margin = frame_width.max(frame_height) as f64;
    let max_x = frame_width as f64 + margin;
    let max_y = frame_height as f64 + margin;

    for corner in corners {
        if corner.x < -margin || corner.x > max_x || corner.y < -margin || corner.y > max_y {
            return false;
        }
    }

    // Check area is reasonable (not too small or inverted)
    let area = quadrilateral_area(corners);
    if area < 100.0 {
        return false; // Too small
    }

    // Convex, and turning the way the template's own corners turn (top
    // left, top right, bottom right, bottom left: clockwise on the screen,
    // every cross product positive). The front of a flat picture is never
    // seen mirrored, and a chance fit to a few matches mirrors it as often as
    // not: in the site test's QR code, the demo picture was "found" by a
    // mirrored fit to 8 chance matches.
    (0..4).all(|i| {
        let p0 = &corners[i];
        let p1 = &corners[(i + 1) % 4];
        let p2 = &corners[(i + 2) % 4];
        (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x) > 0.0
    })
}

/// Compute area of quadrilateral using shoelace formula.
fn quadrilateral_area(corners: &[Vec2; 4]) -> f64 {
    let mut area = 0.0;
    for i in 0..4 {
        let j = (i + 1) % 4;
        area += corners[i].x * corners[j].y;
        area -= corners[j].x * corners[i].y;
    }
    area.abs() / 2.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_test_image(width: u32, height: u32) -> Vec<u8> {
        let mut rgba = vec![128u8; (width * height * 4) as usize];
        // Create a pattern with high contrast features - dots on a grid
        for y in 0..height {
            for x in 0..width {
                let idx = ((y * width + x) * 4) as usize;
                let dot_x = (x % 16) as i32 - 8;
                let dot_y = (y % 16) as i32 - 8;
                let dist_sq = dot_x * dot_x + dot_y * dot_y;
                let val = if dist_sq < 9 {
                    255
                } else if dist_sq < 16 {
                    200
                } else {
                    30
                };
                rgba[idx] = val;
                rgba[idx + 1] = val;
                rgba[idx + 2] = val;
                rgba[idx + 3] = 255;
            }
        }
        rgba
    }

    #[test]
    fn test_detector_creation() {
        let detector = ImageTargetDetector::new();
        assert_eq!(detector.template_count(), 0);
    }

    #[test]
    fn test_add_template() {
        let mut detector = ImageTargetDetector::new();
        let image = create_test_image(200, 200);

        let success = detector.add_template_from_image("test", &image, 200, 200, 0.1);
        assert!(success);
        assert_eq!(detector.template_count(), 1);
    }

    #[test]
    fn test_get_template() {
        let mut detector = ImageTargetDetector::new();
        let image = create_test_image(200, 200);
        detector.add_template_from_image("test", &image, 200, 200, 0.1);

        let template = detector.get_template("test");
        assert!(template.is_some());
        assert_eq!(template.unwrap().id, "test");
    }

    #[test]
    fn test_remove_template() {
        let mut detector = ImageTargetDetector::new();
        let image = create_test_image(200, 200);
        detector.add_template_from_image("test", &image, 200, 200, 0.1);

        assert!(detector.remove_template("test"));
        assert_eq!(detector.template_count(), 0);
        assert!(!detector.remove_template("test")); // Already removed
    }

    #[test]
    fn test_set_intrinsics() {
        let mut detector = ImageTargetDetector::new();
        detector.set_intrinsics_from_params(500.0, 500.0, 320.0, 240.0);

        assert!(detector.intrinsics.is_some());
        let intrinsics = detector.intrinsics.as_ref().unwrap();
        assert!((intrinsics.fx - 500.0).abs() < 0.01);
    }

    #[test]
    fn test_is_valid_quadrilateral() {
        // Valid square
        let valid = [
            Vec2::new(100.0, 100.0),
            Vec2::new(200.0, 100.0),
            Vec2::new(200.0, 200.0),
            Vec2::new(100.0, 200.0),
        ];
        assert!(is_valid_quadrilateral(&valid, 640, 480));

        // Self-intersecting (invalid)
        let invalid = [
            Vec2::new(100.0, 100.0),
            Vec2::new(200.0, 200.0), // Swapped with next
            Vec2::new(200.0, 100.0),
            Vec2::new(100.0, 200.0),
        ];
        assert!(!is_valid_quadrilateral(&invalid, 640, 480));

        // Mirrored: the same square, its corners going the other way round
        let mirrored = [
            Vec2::new(200.0, 100.0),
            Vec2::new(100.0, 100.0),
            Vec2::new(100.0, 200.0),
            Vec2::new(200.0, 200.0),
        ];
        assert!(!is_valid_quadrilateral(&mirrored, 640, 480));

        // Too small
        let small = [
            Vec2::new(100.0, 100.0),
            Vec2::new(101.0, 100.0),
            Vec2::new(101.0, 101.0),
            Vec2::new(100.0, 101.0),
        ];
        assert!(!is_valid_quadrilateral(&small, 640, 480));

        // Partly out of view: still a detection
        let partly_outside = [
            Vec2::new(-150.0, 60.0),
            Vec2::new(400.0, 60.0),
            Vec2::new(400.0, 520.0),
            Vec2::new(-150.0, 520.0),
        ];
        assert!(is_valid_quadrilateral(&partly_outside, 640, 480));

        // A corner thrown far away: a degenerate homography, not a detection
        let far_away = [
            Vec2::new(100.0, 100.0),
            Vec2::new(5000.0, 120.0),
            Vec2::new(200.0, 200.0),
            Vec2::new(100.0, 200.0),
        ];
        assert!(!is_valid_quadrilateral(&far_away, 640, 480));
    }

    #[test]
    fn local_scale_is_how_much_a_homography_enlarges() {
        // An enlargement by 2.5, moved: 2.5 everywhere.
        let enlarge = Mat3::new(2.5, 0.0, 30.0, 0.0, 2.5, -10.0, 0.0, 0.0, 1.0);
        assert!((local_scale(&enlarge, &Vec2::new(17.0, 40.0)) - 2.5).abs() < 1e-12);
        // With perspective: as the image of a small square about the point.
        let h = Mat3::new(1.1, 0.2, 5.0, -0.1, 0.9, 3.0, 0.0008, -0.0005, 1.0);
        let (p, e) = (Vec2::new(120.0, 80.0), 1e-3);
        let square = [
            p,
            Vec2::new(p.x + e, p.y),
            Vec2::new(p.x + e, p.y + e),
            Vec2::new(p.x, p.y + e),
        ];
        let image = project_corners(&h, &square);
        let measured = quadrilateral_area(&image).sqrt() / e;
        assert!((local_scale(&h, &p) - measured).abs() < 1e-5 * measured);
    }

    #[test]
    fn test_quadrilateral_area() {
        let square = [
            Vec2::new(0.0, 0.0),
            Vec2::new(100.0, 0.0),
            Vec2::new(100.0, 100.0),
            Vec2::new(0.0, 100.0),
        ];
        let area = quadrilateral_area(&square);
        assert!((area - 10000.0).abs() < 0.01);
    }

    #[test]
    fn test_rotation_matrix_to_quaternion_identity() {
        let identity = Mat3::identity();
        let quat = rotation_matrix_to_quaternion(&identity);

        // Identity rotation: quaternion should be [0, 0, 0, 1]
        assert!(quat[0].abs() < 0.01);
        assert!(quat[1].abs() < 0.01);
        assert!(quat[2].abs() < 0.01);
        assert!((quat[3] - 1.0).abs() < 0.01);
    }
}
