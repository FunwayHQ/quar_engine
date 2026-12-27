//! Image Target Template Storage
//!
//! Stores reference images with pre-computed features for efficient detection.

use super::curved::Curved;
use crate::features::{
    compute_descriptors_filtered, non_maximum_suppression, rgba_to_grayscale, FastDetector,
    KeyPoint, OrbDescriptor,
};
use crate::tracker::linalg::Vec2;

/// Each pyramid level of a template is this much smaller than the previous one.
const LEVEL_STEP: f64 = 1.2;

/// Most pyramid levels a template is given.
const MAX_LEVELS: usize = 10;

/// Levels smaller than this on their shorter side are not worth describing:
/// too few corners keep the full descriptor patch inside the image.
const MIN_LEVEL_SIDE: usize = 72;

/// Features kept at the template's own size; smaller levels keep
/// proportionally fewer.
const BASE_LEVEL_FEATURES: usize = 400;

/// Smooths a greyscale image with a 5x5 box filter.
///
/// Descriptors compare the brightness of pairs of points. On the raw image
/// each comparison rests on two single pixels, which sensor noise, slight
/// blur or a few percent of size change will flip. Comparing small averages
/// instead is what makes the descriptor repeatable (BRIEF and ORB do the
/// same). Corners are still detected on the unsmoothed image.
pub(crate) fn smooth_for_descriptors(gray: &[u8], width: usize, height: usize) -> Vec<u8> {
    if width < 5 || height < 5 || gray.len() < width * height {
        return gray.to_vec();
    }

    // Horizontal pass, edges clamped.
    let mut rows = vec![0u16; width * height];
    for y in 0..height {
        let line = &gray[y * width..(y + 1) * width];
        let out = &mut rows[y * width..(y + 1) * width];
        for (x, value) in out.iter_mut().enumerate() {
            let mut sum = 0u16;
            for dx in 0..5 {
                let sx = (x + dx).saturating_sub(2).min(width - 1);
                sum += line[sx] as u16;
            }
            *value = sum;
        }
    }

    // Vertical pass.
    let mut smoothed = vec![0u8; width * height];
    for y in 0..height {
        for x in 0..width {
            let mut sum = 0u32;
            for dy in 0..5 {
                let sy = (y + dy).saturating_sub(2).min(height - 1);
                sum += rows[sy * width + x] as u32;
            }
            smoothed[y * width + x] = ((sum + 12) / 25) as u8;
        }
    }
    smoothed
}

/// Shrinks a greyscale image to `new_width` x `new_height` by bilinear
/// interpolation. Meant for small steps (a factor of about 1.2), where one
/// output pixel covers little more than one input pixel.
fn shrink(
    gray: &[u8],
    width: usize,
    height: usize,
    new_width: usize,
    new_height: usize,
) -> Vec<u8> {
    let mut out = vec![0u8; new_width * new_height];
    let step_x = width as f64 / new_width as f64;
    let step_y = height as f64 / new_height as f64;
    for y in 0..new_height {
        let fy = ((y as f64 + 0.5) * step_y - 0.5)
            .max(0.0)
            .min((height - 1) as f64);
        let y0 = (fy as usize).min(height.saturating_sub(2));
        let ay = fy - y0 as f64;
        for x in 0..new_width {
            let fx = ((x as f64 + 0.5) * step_x - 0.5)
                .max(0.0)
                .min((width - 1) as f64);
            let x0 = (fx as usize).min(width.saturating_sub(2));
            let ax = fx - x0 as f64;
            let p = |xx: usize, yy: usize| gray[yy * width + xx] as f64;
            let value = (1.0 - ay) * ((1.0 - ax) * p(x0, y0) + ax * p(x0 + 1, y0))
                + ay * ((1.0 - ax) * p(x0, y0 + 1) + ax * p(x0 + 1, y0 + 1));
            out[y * new_width + x] = value.round() as u8;
        }
    }
    out
}

/// The template's picture at one size: grey, `width` by `height`, this
/// `scale` of the template's own size (1, 1/2, 1/4, ...).
#[derive(Debug, Clone)]
pub struct Mip {
    pub grey: Vec<u8>,
    pub width: usize,
    pub height: usize,
    pub scale: f64,
}

impl Mip {
    /// The grey at a point of the template (pixels of the template's own
    /// size), bilinear; `None` off the picture.
    pub fn at(&self, u: f64, v: f64) -> Option<f64> {
        let x = (u + 0.5) * self.scale - 0.5;
        let y = (v + 0.5) * self.scale - 0.5;
        if x < 0.0 || y < 0.0 || x > (self.width - 1) as f64 || y > (self.height - 1) as f64 {
            return None;
        }
        let (x0, y0) = (x as usize, y as usize);
        let (x1, y1) = ((x0 + 1).min(self.width - 1), (y0 + 1).min(self.height - 1));
        let (fx, fy) = (x - x0 as f64, y - y0 as f64);
        let at = |x: usize, y: usize| self.grey[y * self.width + x] as f64;
        Some(
            (1.0 - fy) * ((1.0 - fx) * at(x0, y0) + fx * at(x1, y0))
                + fy * ((1.0 - fx) * at(x0, y1) + fx * at(x1, y1)),
        )
    }
}

/// Smallest side a halved picture is kept at.
const MIN_MIP_SIDE: usize = 8;

/// The picture at its own size and halved again and again (each pixel the
/// mean of four), down to `MIN_MIP_SIDE`: a picture seen small is drawn from
/// the size nearest it, not from fine detail the camera cannot show.
fn mips_of(grey: Vec<u8>, width: usize, height: usize) -> Vec<Mip> {
    let mut mips = vec![Mip {
        grey,
        width,
        height,
        scale: 1.0,
    }];
    loop {
        let last = mips.last().expect("one at least");
        let (w, h) = (last.width / 2, last.height / 2);
        if w.min(h) < MIN_MIP_SIDE {
            break;
        }
        let mut grey = vec![0u8; w * h];
        for y in 0..h {
            for x in 0..w {
                let at =
                    |dx: usize, dy: usize| last.grey[(2 * y + dy) * last.width + 2 * x + dx] as u32;
                grey[y * w + x] = ((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1) + 2) / 4) as u8;
            }
        }
        // Each pixel covers two of the last one's each way (an odd last row
        // or column is left out), so the scale halves exactly.
        let scale = last.scale / 2.0;
        mips.push(Mip {
            grey,
            width: w,
            height: h,
            scale,
        });
    }
    mips
}

/// A reference image template for detection.
#[derive(Debug, Clone)]
pub struct ImageTemplate {
    /// Unique identifier for this template
    pub id: String,
    /// Physical width in meters (for scale estimation)
    pub width_meters: f32,
    /// Physical height in meters
    pub height_meters: f32,
    /// Template image dimensions
    pub image_width: u32,
    pub image_height: u32,
    /// Detected keypoints, from every pyramid level, in pixels of the
    /// template image (rounded; see `positions` for the exact values)
    pub keypoints: Vec<KeyPoint>,
    /// ORB descriptors for each keypoint
    pub descriptors: Vec<OrbDescriptor>,
    /// Position of each keypoint in pixels of the template image
    pub positions: Vec<Vec2>,
    /// The size of the pyramid level each keypoint was found at, against
    /// the template's own (1 for its own size, 1/1.2 for the next, ...): the
    /// size at which a camera sees the template when it sees this corner
    pub scales: Vec<f64>,
    /// Number of features found at the template's own size (pyramid level 0)
    pub base_feature_count: usize,
    /// Number of pyramid levels that contributed features
    pub levels: usize,
    /// Template corners in pixels of the template image
    /// Order: top-left, top-right, bottom-right, bottom-left
    pub corners: [Vec2; 4],
    /// The picture itself, at its own size and halved again and again: what
    /// a followed point is compared with (`follow.rs`).
    pub mips: Vec<Mip>,
    /// For a label round a cylinder or a cone, its shape; None for a flat
    /// picture.
    pub shape: Option<Curved>,
}

impl ImageTemplate {
    /// Create a new template from an RGBA image.
    ///
    /// The image is described at its own size and at a series of smaller
    /// sizes (each 1.2 times smaller than the last), so that the target is
    /// recognised whether it fills the camera frame or only a part of it.
    /// Give the image at least as large as the target will appear on screen;
    /// it is not enlarged.
    ///
    /// # Arguments
    /// * `id` - Unique identifier
    /// * `rgba` - RGBA pixel data
    /// * `width` - Image width in pixels
    /// * `height` - Image height in pixels
    /// * `physical_width` - Real-world width in meters
    pub fn from_image(id: &str, rgba: &[u8], width: u32, height: u32, physical_width: f32) -> Self {
        // Lower threshold than for camera frames: templates are clean images.
        Self::from_image_with_threshold(id, rgba, width, height, physical_width, 10)
    }

    /// Create a template with custom FAST threshold.
    pub fn from_image_with_threshold(
        id: &str,
        rgba: &[u8],
        width: u32,
        height: u32,
        physical_width: f32,
        fast_threshold: u8,
    ) -> Self {
        let base = rgba_to_grayscale(rgba);
        let mips = if base.len() >= width as usize * height as usize && width > 0 && height > 0 {
            mips_of(base.clone(), width as usize, height as usize)
        } else {
            Vec::new()
        };
        let detector = FastDetector::new(fast_threshold);

        let mut keypoints = Vec::new();
        let mut descriptors = Vec::new();
        let mut positions = Vec::new();
        let mut scales = Vec::new();
        let mut base_feature_count = 0;
        let mut levels = 0;

        let base_width = width as usize;
        let base_height = height as usize;
        let mut level_gray = base;
        let mut level_width = base_width;
        let mut level_height = base_height;

        for level in 0..MAX_LEVELS {
            if level_gray.len() < level_width * level_height
                || level_width.min(level_height) < MIN_LEVEL_SIDE
            {
                break;
            }

            // Scale of this level relative to the template image.
            let scale = level_width as f64 / base_width as f64;

            let found = detector.detect(&level_gray, level_width as u32, level_height as u32);
            let spread = non_maximum_suppression(&found, 8);
            let budget = ((BASE_LEVEL_FEATURES as f64 * scale * scale) as usize).max(24);
            let strongest: Vec<KeyPoint> = spread.into_iter().take(budget).collect();

            let smoothed = smooth_for_descriptors(&level_gray, level_width, level_height);
            let (level_descriptors, level_keypoints) =
                compute_descriptors_filtered(&smoothed, level_width, level_height, &strongest);

            if !level_descriptors.is_empty() {
                levels += 1;
            }
            if level == 0 {
                base_feature_count = level_descriptors.len();
            }
            for (descriptor, keypoint) in level_descriptors.into_iter().zip(level_keypoints) {
                // Pixel centres map between levels; level 0 maps to itself.
                let x = (keypoint.x as f64 + 0.5) / scale - 0.5;
                let y = (keypoint.y as f64 + 0.5) / scale - 0.5;
                keypoints.push(KeyPoint::new(
                    x.round().max(0.0) as u32,
                    y.round().max(0.0) as u32,
                    keypoint.score,
                ));
                positions.push(Vec2::new(x, y));
                scales.push(scale);
                descriptors.push(descriptor);
            }

            // Next, smaller level.
            let next_width = (level_width as f64 / LEVEL_STEP).round() as usize;
            let next_height = (level_height as f64 / LEVEL_STEP).round() as usize;
            if next_width.min(next_height) < MIN_LEVEL_SIDE {
                break;
            }
            level_gray = shrink(
                &level_gray,
                level_width,
                level_height,
                next_width,
                next_height,
            );
            level_width = next_width;
            level_height = next_height;
        }

        // Compute physical height from aspect ratio
        let aspect = height as f32 / width.max(1) as f32;
        let physical_height = physical_width * aspect;

        // Template corners in pixel coordinates
        let corners = [
            Vec2::new(0.0, 0.0),                    // Top-left
            Vec2::new(width as f64, 0.0),           // Top-right
            Vec2::new(width as f64, height as f64), // Bottom-right
            Vec2::new(0.0, height as f64),          // Bottom-left
        ];

        Self {
            id: id.to_string(),
            width_meters: physical_width,
            height_meters: physical_height,
            image_width: width,
            image_height: height,
            keypoints,
            descriptors,
            positions,
            scales,
            base_feature_count,
            levels,
            corners,
            mips,
            shape: None,
        }
    }

    /// A template of a label round a cylinder or a cone: `rgba` is the label
    /// unrolled (see `Curved`), `radius_top` and `radius_bottom` the radii at
    /// its top and bottom edges and `side` its length down the side, in
    /// metres. None where those do not make a label.
    pub fn curved(
        id: &str,
        rgba: &[u8],
        width: u32,
        height: u32,
        radius_top: f64,
        radius_bottom: f64,
        side: f64,
    ) -> Option<Self> {
        let shape = Curved::new(radius_top, radius_bottom, side, width, height)?;
        let mut template = Self::from_image(id, rgba, width, height, shape.width() as f32);
        template.height_meters = side as f32;
        template.shape = Some(shape);
        Some(template)
    }

    /// The picture at the size nearest to, and not smaller than, `scale` of
    /// its own (the smallest there is, for a scale smaller than that).
    pub fn mip_for(&self, scale: f64) -> Option<&Mip> {
        self.mips
            .iter()
            .take_while(|mip| mip.scale >= scale * 0.999)
            .last()
            .or_else(|| self.mips.first())
    }

    /// Get keypoint positions as Vec2 for homography computation.
    pub fn keypoint_positions(&self) -> Vec<Vec2> {
        self.positions.clone()
    }

    /// Get the number of features in this template, over all pyramid levels.
    pub fn feature_count(&self) -> usize {
        self.descriptors.len()
    }

    /// Check if the template has enough features for detection.
    pub fn is_valid(&self) -> bool {
        self.descriptors.len() >= 10
    }

    /// Get template center in pixel coordinates.
    pub fn center(&self) -> Vec2 {
        Vec2::new(
            self.image_width as f64 / 2.0,
            self.image_height as f64 / 2.0,
        )
    }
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

                // Grid of bright dots on dark background
                let dot_x = (x % 16) as i32 - 8;
                let dot_y = (y % 16) as i32 - 8;
                let dist_sq = dot_x * dot_x + dot_y * dot_y;

                let val = if dist_sq < 9 {
                    255 // Bright dot center
                } else if dist_sq < 16 {
                    200 // Dot edge
                } else {
                    30 // Dark background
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
    fn test_create_template() {
        let image = create_test_image(200, 200);
        let template = ImageTemplate::from_image("test", &image, 200, 200, 0.1);

        assert_eq!(template.id, "test");
        assert_eq!(template.image_width, 200);
        assert_eq!(template.image_height, 200);
        assert_eq!(template.width_meters, 0.1);
        // Height should be same as width for square image
        assert!((template.height_meters - 0.1).abs() < 0.01);
    }

    #[test]
    fn test_template_has_features() {
        let image = create_test_image(200, 200);
        let template = ImageTemplate::from_image("test", &image, 200, 200, 0.1);

        // Checkerboard should produce features at corners
        assert!(
            template.feature_count() > 0,
            "Template should have features"
        );
    }

    #[test]
    fn test_template_corners() {
        let image = create_test_image(200, 100);
        let template = ImageTemplate::from_image("test", &image, 200, 100, 0.2);

        assert!((template.corners[0].x - 0.0).abs() < 0.01);
        assert!((template.corners[0].y - 0.0).abs() < 0.01);
        assert!((template.corners[1].x - 200.0).abs() < 0.01);
        assert!((template.corners[2].y - 100.0).abs() < 0.01);
    }

    #[test]
    fn test_template_has_pyramid_levels() {
        let image = create_test_image(320, 240);
        let template = ImageTemplate::from_image("test", &image, 320, 240, 0.1);

        assert!(
            template.levels >= 3,
            "expected several levels, got {}",
            template.levels
        );
        assert!(template.feature_count() > template.base_feature_count);
        assert_eq!(template.positions.len(), template.descriptors.len());
        assert_eq!(template.keypoints.len(), template.descriptors.len());

        // Every position, from whatever level, lies inside the template image.
        for p in &template.positions {
            assert!(
                p.x >= 0.0 && p.x <= 320.0 && p.y >= 0.0 && p.y <= 240.0,
                "{:?}",
                p
            );
        }
    }

    #[test]
    fn test_small_template_has_single_level() {
        let image = create_test_image(80, 80);
        let template = ImageTemplate::from_image("test", &image, 80, 80, 0.1);
        assert!(template.levels <= 1);
    }

    #[test]
    fn test_smoothing_preserves_flat_image_and_averages() {
        let flat = vec![77u8; 20 * 10];
        assert_eq!(smooth_for_descriptors(&flat, 20, 10), flat);

        // A single bright pixel is spread over a 5x5 block.
        let mut spike = vec![0u8; 15 * 15];
        spike[7 * 15 + 7] = 250;
        let smoothed = smooth_for_descriptors(&spike, 15, 15);
        assert_eq!(smoothed[7 * 15 + 7], 10);
        assert_eq!(smoothed[5 * 15 + 5], 10);
        assert_eq!(smoothed[4 * 15 + 7], 0);
    }

    #[test]
    fn test_shrink_keeps_mean_brightness() {
        let image = create_test_image(120, 120);
        let gray = rgba_to_grayscale(&image);
        let small = shrink(&gray, 120, 120, 100, 100);
        let mean = |v: &[u8]| v.iter().map(|&p| p as f64).sum::<f64>() / v.len() as f64;
        assert!((mean(&gray) - mean(&small)).abs() < 6.0);
    }

    #[test]
    fn test_template_keypoint_positions() {
        let image = create_test_image(200, 200);
        let template = ImageTemplate::from_image("test", &image, 200, 200, 0.1);

        let positions = template.keypoint_positions();
        assert_eq!(positions.len(), template.keypoints.len());

        // Check first position matches first keypoint
        if !template.keypoints.is_empty() {
            assert!((positions[0].x - template.keypoints[0].x as f64).abs() < 0.01);
            assert!((positions[0].y - template.keypoints[0].y as f64).abs() < 0.01);
        }
    }
}
