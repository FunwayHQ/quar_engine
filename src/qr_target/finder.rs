//! QR Code Finder Pattern Detection
//!
//! Detects the three finder patterns (position detection patterns) in QR codes.
//! These are the distinctive square patterns in three corners of a QR code.
//!
//! ## Algorithm
//! 1. Scan horizontal lines for 1:1:3:1:1 ratio patterns
//! 2. Verify vertical ratio at pattern centers
//! 3. Cluster nearby detections
//! 4. Validate triplets form valid QR geometry

use crate::tracker::linalg::Vec2;

/// A detected QR finder pattern (one of the three corner squares).
#[derive(Debug, Clone)]
pub struct FinderPattern {
    /// Center position in pixels
    pub center: Vec2,
    /// Estimated module size (size of one "pixel" in the QR code)
    pub module_size: f32,
    /// Outer corners of the finder pattern [TL, TR, BR, BL]
    pub corners: [Vec2; 4],
    /// Pattern size in pixels
    pub size: f32,
    /// Number of scan lines that found this pattern. A real finder pattern is
    /// crossed by about three modules' worth of rows; chance alignments in
    /// the data area or the background by one or two.
    pub hits: u32,
}

impl FinderPattern {
    /// Create a new finder pattern from center and module size.
    pub fn new(center: Vec2, module_size: f32) -> Self {
        // Finder pattern is 7 modules wide
        let half_size = module_size * 3.5;
        let corners = [
            Vec2::new(center.x - half_size as f64, center.y - half_size as f64),
            Vec2::new(center.x + half_size as f64, center.y - half_size as f64),
            Vec2::new(center.x + half_size as f64, center.y + half_size as f64),
            Vec2::new(center.x - half_size as f64, center.y + half_size as f64),
        ];

        Self {
            center,
            module_size,
            corners,
            size: module_size * 7.0,
            hits: 1,
        }
    }
}

/// A candidate QR code detected from three finder patterns.
#[derive(Debug, Clone)]
pub struct QrCandidate {
    /// The three finder patterns (top-left, top-right, bottom-left)
    pub finder_patterns: [FinderPattern; 3],
    /// Outer corners of the QR symbol [TL, TR, BR, BL]
    pub corners: [Vec2; 4],
    /// Estimated QR code version (1-40, based on size)
    pub estimated_version: u8,
    /// Center of the QR code
    pub center: Vec2,
    /// Side length of the symbol in pixels
    pub size_pixels: f32,
    /// How well the three finder patterns agree with a square symbol
    /// (0..1). Candidates are returned best first.
    pub quality: f32,
    /// Whether the three patterns sit as those of a symbol facing the
    /// camera would, near enough. A symbol seen at a steep angle does not
    /// pass this; it is then only believed if it can be read.
    pub facing: bool,
}

/// Configuration for QR detection.
#[derive(Debug, Clone)]
pub struct QrFinderConfig {
    /// Ratio tolerance (0.5 = 50% deviation allowed)
    pub ratio_tolerance: f32,
    /// Minimum module size in pixels
    pub min_module_size: f32,
    /// Maximum module size in pixels
    pub max_module_size: f32,
    /// Scan step (1 = every line, 2 = every other line)
    pub scan_step: usize,
}

impl Default for QrFinderConfig {
    fn default() -> Self {
        Self {
            ratio_tolerance: 0.6,   // Permissive enough for blur and tilt
            min_module_size: 1.0,   // Allow small QR codes
            max_module_size: 200.0, // Allow large QR codes
            scan_step: 1,           // Scan every line for better detection
        }
    }
}

/// At most this many finder patterns (the strongest) are combined into codes:
/// those of ten codes.
const MAX_FINDER_PATTERNS: usize = 30;

/// At most this many crossings of a finder pattern are put together into
/// patterns, those of the largest patterns (each row through a pattern's
/// middle is one: three modules' worth of rows). A fine texture that passes
/// for thousands of patterns a pixel to a module held a frame for a second.
const MAX_CROSSINGS: usize = 2000;

/// QR finder pattern detector.
pub struct QrFinderDetector {
    config: QrFinderConfig,
}

impl QrFinderDetector {
    /// Create a new detector with default configuration.
    pub fn new() -> Self {
        Self::with_config(QrFinderConfig::default())
    }

    /// Create a detector with custom configuration.
    pub fn with_config(config: QrFinderConfig) -> Self {
        Self { config }
    }

    /// Detect finder patterns in a grayscale image.
    ///
    /// # Arguments
    /// * `grayscale` - Grayscale pixel data
    /// * `width` - Image width
    /// * `height` - Image height
    ///
    /// # Returns
    /// Vector of detected finder patterns
    pub fn detect_finder_patterns(
        &self,
        grayscale: &[u8],
        width: u32,
        height: u32,
    ) -> Vec<FinderPattern> {
        let mut candidates: Vec<(f64, f64, f32)> = Vec::new();

        // Compute adaptive threshold
        let threshold = self.compute_threshold(grayscale, width, height);

        // Scan horizontal lines for 1:1:3:1:1 ratio
        for y in (0..height).step_by(self.config.scan_step) {
            self.scan_line_horizontal(grayscale, width, height, y, threshold, &mut candidates);
        }

        // Verify patterns vertically and cluster
        let mut patterns =
            self.verify_and_cluster(grayscale, width, height, threshold, &candidates);

        // Keep patterns confirmed by enough scan lines, strongest first, and
        // cap their number so that forming triplets stays cheap.
        patterns.retain(|p| p.hits as f32 >= (p.module_size * 1.2).max(2.0));
        patterns.sort_by_key(|p| std::cmp::Reverse(p.hits));
        patterns.truncate(MAX_FINDER_PATTERNS);
        patterns
    }

    /// Every way of putting three of the patterns together into a symbol
    /// that passes for one, best first, each with the patterns it uses (by
    /// their index in `patterns`). A pattern may appear in several.
    pub fn all_qr_candidates(&self, patterns: &[FinderPattern]) -> Vec<([usize; 3], QrCandidate)> {
        let mut scored: Vec<([usize; 3], QrCandidate)> = Vec::new();
        for i in 0..patterns.len() {
            for j in (i + 1)..patterns.len() {
                for k in (j + 1)..patterns.len() {
                    if let Some(candidate) =
                        self.try_form_qr(&patterns[i], &patterns[j], &patterns[k])
                    {
                        scored.push(([i, j, k], candidate));
                    }
                }
            }
        }
        scored.sort_by(|a, b| {
            b.1.quality
                .partial_cmp(&a.1.quality)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        scored
    }

    /// Find valid QR code candidates from detected finder patterns.
    ///
    /// A valid QR code has three finder patterns forming a right angle:
    /// - Top-left (origin)
    /// - Top-right
    /// - Bottom-left
    ///
    /// A finder pattern belongs to one code only, so a weaker candidate
    /// that reuses a pattern of a better one is dropped. (Judged by shape
    /// alone; `QrDetector::detect` lets reading the symbols decide.)
    pub fn find_qr_candidates(&self, patterns: &[FinderPattern]) -> Vec<QrCandidate> {
        let mut used = vec![false; patterns.len()];
        let mut candidates = Vec::new();
        for (indices, candidate) in self.all_qr_candidates(patterns) {
            if indices.iter().any(|&i| used[i]) {
                continue;
            }
            for &i in &indices {
                used[i] = true;
            }
            candidates.push(candidate);
        }
        candidates
    }

    /// Scan a horizontal line for 1:1:3:1:1 ratio patterns.
    ///
    /// Keeps the lengths of the five most recent runs of equal colour and
    /// tests them every time a *dark* run ends, since a finder pattern is
    /// dark-light-dark-light-dark. The window advances one run at a time.
    /// (Advancing two runs at a time, as an earlier version did, only ever
    /// tests windows that start with the colour of the row's first pixel, so
    /// a code on a light background was never seen.)
    fn scan_line_horizontal(
        &self,
        grayscale: &[u8],
        width: u32,
        height: u32,
        y: u32,
        threshold: u8,
        candidates: &mut Vec<(f64, f64, f32)>,
    ) {
        // Validate buffer length to prevent out-of-bounds access from malformed input
        let expected_len = (height as usize) * (width as usize);
        if grayscale.len() < expected_len || y >= height || width == 0 {
            return;
        }

        let row = &grayscale[(y * width) as usize..((y + 1) * width) as usize];

        // Run lengths, oldest first; `filled` of them are in use and the last
        // one is still growing.
        let mut counts = [0u32; 5];
        let mut filled = 1usize;
        let mut run_is_light = row[0] >= threshold;
        counts[0] = 1;

        for (x, &pixel) in row.iter().enumerate().skip(1) {
            let is_light = pixel >= threshold;
            if is_light == run_is_light {
                counts[filled - 1] += 1;
                continue;
            }

            // The run in counts[filled - 1] has just ended at x - 1.
            if filled == 5 {
                // Runs alternate, so the first of five has the colour of the last.
                if !run_is_light && self.check_ratio(&counts) {
                    let total_width: u32 = counts.iter().sum();
                    let module_size = total_width as f32 / 7.0;

                    // Only accept patterns within size limits
                    if module_size >= self.config.min_module_size
                        && module_size <= self.config.max_module_size
                    {
                        // The five runs cover pixels x - total_width .. x - 1.
                        let center_x = x as f64 - total_width as f64 / 2.0 - 0.5;
                        candidates.push((center_x, y as f64, module_size));
                    }
                }

                // Slide the window by one run.
                counts = [counts[1], counts[2], counts[3], counts[4], 1];
            } else {
                counts[filled] = 1;
                filled += 1;
            }

            run_is_light = is_light;
        }
    }

    /// Check if counts match the 1:1:3:1:1 ratio.
    fn check_ratio(&self, counts: &[u32; 5]) -> bool {
        let total: u32 = counts.iter().sum();
        if total < 7 {
            return false;
        }

        let module = total as f32 / 7.0;
        let tolerance = module * self.config.ratio_tolerance;

        // Check each segment
        let expected = [1.0, 1.0, 3.0, 1.0, 1.0];
        for (i, &count) in counts.iter().enumerate() {
            let expected_size = expected[i] * module;
            if (count as f32 - expected_size).abs() > tolerance {
                return false;
            }
        }

        true
    }

    /// Verify candidates vertically and cluster nearby detections.
    fn verify_and_cluster(
        &self,
        grayscale: &[u8],
        width: u32,
        height: u32,
        threshold: u8,
        candidates: &[(f64, f64, f32)],
    ) -> Vec<FinderPattern> {
        let mut verified = Vec::new();

        for &(cx, cy, module_size) in candidates {
            // Verify vertical pattern at this location
            if self.verify_vertical(
                grayscale,
                width,
                height,
                cx as u32,
                cy as u32,
                threshold,
                module_size,
            ) {
                verified.push((cx, cy, module_size));
            }
        }

        // The largest, where there are more than any codes would give, in
        // the order they were found in.
        if verified.len() > MAX_CROSSINGS {
            let mut sizes: Vec<f32> = verified.iter().map(|crossing| crossing.2).collect();
            sizes.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
            let least = sizes[MAX_CROSSINGS];
            verified.retain(|crossing| crossing.2 > least);
        }

        // Cluster nearby patterns
        self.cluster_patterns(&verified)
    }

    /// Verify that a pattern exists vertically at the given location.
    ///
    /// Walks up and down from the candidate centre through the dark core,
    /// the light ring and the dark border, and checks the same 1:1:3:1:1
    /// ratio. Starting from the centre makes the check independent of where
    /// exactly the pattern begins, and of how its height compares with its
    /// width when the code is viewed at an angle.
    #[allow(clippy::too_many_arguments)]
    fn verify_vertical(
        &self,
        grayscale: &[u8],
        width: u32,
        height: u32,
        x: u32,
        y: u32,
        threshold: u8,
        expected_module: f32,
    ) -> bool {
        if x >= width || y >= height {
            return false;
        }

        // Validate buffer length
        let expected_len = (height as usize) * (width as usize);
        if grayscale.len() < expected_len {
            return false;
        }

        let is_dark = |yy: i32| grayscale[(yy as u32 * width + x) as usize] < threshold;
        if !is_dark(y as i32) {
            return false;
        }

        // No run may be longer than this; stops the walk on large dark areas.
        let max_run = (expected_module * 3.0 * 3.0).max(12.0) as u32;
        let h = height as i32;
        let mut counts = [0u32; 5];

        // Upwards: core, light ring, dark border.
        let mut yy = y as i32;
        while yy >= 0 && is_dark(yy) && counts[2] <= max_run {
            counts[2] += 1;
            yy -= 1;
        }
        while yy >= 0 && !is_dark(yy) && counts[1] <= max_run {
            counts[1] += 1;
            yy -= 1;
        }
        while yy >= 0 && is_dark(yy) && counts[0] <= max_run {
            counts[0] += 1;
            yy -= 1;
        }

        // Downwards from the pixel below the centre.
        let mut yy = y as i32 + 1;
        while yy < h && is_dark(yy) && counts[2] <= 2 * max_run {
            counts[2] += 1;
            yy += 1;
        }
        while yy < h && !is_dark(yy) && counts[3] <= max_run {
            counts[3] += 1;
            yy += 1;
        }
        while yy < h && is_dark(yy) && counts[4] <= max_run {
            counts[4] += 1;
            yy += 1;
        }

        if counts.iter().any(|&c| c == 0 || c > 2 * max_run) {
            return false;
        }
        if !self.check_ratio(&counts) {
            return false;
        }

        // The pattern's height must be comparable to its width. A tilted
        // code is foreshortened in one direction, so the band is generous.
        let vertical_module = counts.iter().sum::<u32>() as f32 / 7.0;
        let ratio = vertical_module / expected_module;
        (0.4..=2.5).contains(&ratio)
    }

    /// Cluster nearby pattern detections into single patterns.
    ///
    /// Every scan line through a finder pattern's dark core reports it, so
    /// one pattern gives a column of detections about three modules tall
    /// (and slanted, if the symbol is turned or tilted). A detection joins
    /// the cluster whose centre so far is within three modules of it; two
    /// finder patterns are never closer than fourteen.
    fn cluster_patterns(&self, patterns: &[(f64, f64, f32)]) -> Vec<FinderPattern> {
        // (sum of x, sum of y, sum of module sizes, count)
        let mut clusters: Vec<(f64, f64, f32, u32)> = Vec::new();
        for &(x, y, module) in patterns {
            let near = clusters.iter_mut().find(|cluster| {
                let count = cluster.3 as f64;
                let reach = 3.0 * (cluster.2 / cluster.3 as f32).max(module) as f64;
                (cluster.0 / count - x).hypot(cluster.1 / count - y) <= reach
            });
            match near {
                Some(cluster) => {
                    cluster.0 += x;
                    cluster.1 += y;
                    cluster.2 += module;
                    cluster.3 += 1;
                }
                None => clusters.push((x, y, module, 1)),
            }
        }
        clusters
            .into_iter()
            .map(|(sum_x, sum_y, sum_module, count)| {
                let center = Vec2::new(sum_x / count as f64, sum_y / count as f64);
                let mut pattern = FinderPattern::new(center, sum_module / count as f32);
                pattern.hits = count;
                pattern
            })
            .collect()
    }

    /// Try to form a valid QR code from three finder patterns.
    ///
    /// The pattern at the symbol's top-left corner is the one at which the
    /// other two are seen most nearly at a right angle. The limits are wide
    /// enough for a symbol tilted by up to about 50 degrees (its right angle
    /// then shows as anything from 63 to 117 degrees and one side as little
    /// as 0.6 of the other); `facing` records whether the much narrower
    /// limits of a symbol seen square on are met as well.
    fn try_form_qr(
        &self,
        p1: &FinderPattern,
        p2: &FinderPattern,
        p3: &FinderPattern,
    ) -> Option<QrCandidate> {
        const WIDEST_COS: f64 = 0.45;
        const FACING_COS: f64 = 0.25;
        const WIDEST_RATIO: f64 = 1.67;
        const FACING_RATIO: (f64, f64) = (0.75, 1.35);
        const WIDEST_DEVIATION: f32 = 0.5;
        const FACING_DEVIATION: f32 = 0.35;

        let patterns = [p1, p2, p3];

        // Module sizes must agree across all three patterns.
        let avg_m = (p1.module_size + p2.module_size + p3.module_size) / 3.0;
        let max_deviation = patterns
            .iter()
            .map(|p| (p.module_size - avg_m).abs())
            .fold(0.0, f32::max)
            / avg_m;
        if max_deviation > WIDEST_DEVIATION {
            return None;
        }

        // The corner with the squarest angle.
        let mut best: Option<(usize, f64, f64, f64)> = None;
        for i in 0..3 {
            let origin = patterns[i];
            let other1 = patterns[(i + 1) % 3];
            let other2 = patterns[(i + 2) % 3];
            let v1 = Vec2::new(
                other1.center.x - origin.center.x,
                other1.center.y - origin.center.y,
            );
            let v2 = Vec2::new(
                other2.center.x - origin.center.x,
                other2.center.y - origin.center.y,
            );
            let mag1 = v1.x.hypot(v1.y);
            let mag2 = v2.x.hypot(v2.y);
            if mag1 < 1.0 || mag2 < 1.0 {
                continue;
            }
            let cos_angle = (v1.x * v2.x + v1.y * v2.y) / (mag1 * mag2);
            if best.is_none_or(|(_, least, _, _)| cos_angle.abs() < least) {
                best = Some((i, cos_angle.abs(), mag1, mag2));
            }
        }
        let (i, cos_angle, mag1, mag2) = best?;
        let ratio = mag1 / mag2;
        if cos_angle >= WIDEST_COS || !(1.0 / WIDEST_RATIO..=WIDEST_RATIO).contains(&ratio) {
            return None;
        }
        let facing = cos_angle < FACING_COS
            && ratio > FACING_RATIO.0
            && ratio < FACING_RATIO.1
            && max_deviation <= FACING_DEVIATION;

        let origin = patterns[i];
        let other1 = patterns[(i + 1) % 3];
        let other2 = patterns[(i + 2) % 3];
        let v1 = Vec2::new(
            other1.center.x - origin.center.x,
            other1.center.y - origin.center.y,
        );
        let v2 = Vec2::new(
            other2.center.x - origin.center.x,
            other2.center.y - origin.center.y,
        );

        // Tell top-right from bottom-left by orientation. In image
        // coordinates (Y down) the turn from the top edge to the left edge
        // of an unmirrored code has a positive cross product:
        // (1, 0) x (0, 1) = +1.
        let cross = v1.x * v2.y - v1.y * v2.x;
        let (top_right, bottom_left) = if cross > 0.0 {
            (other1, other2)
        } else {
            (other2, other1)
        };
        let top = Vec2::new(
            top_right.center.x - origin.center.x,
            top_right.center.y - origin.center.y,
        );

        // Finder centres sit 3.5 modules inside the symbol. Count the
        // modules between them to get the symbol size, snapped to a valid
        // QR size (21, 25, 29, ...). The module size was measured along
        // scan lines, which cross a turned symbol's modules at a slant and
        // so find them longer than they are, by the turn's secant.
        let avg_side = (mag1 + mag2) / 2.0;
        let top_len = top.x.hypot(top.y);
        let slant = (top.x.abs().max(top.y.abs()) / top_len).max(0.7);
        let between = avg_side / (avg_m as f64 * slant);
        let version = (((between + 7.0) - 17.0) / 4.0).round().clamp(1.0, 40.0);
        let modules = 17.0 + 4.0 * version;

        // One module along the top edge and along the left edge.
        let along_top = Vec2::new(top.x / (modules - 7.0), top.y / (modules - 7.0));
        let along_left = Vec2::new(
            (bottom_left.center.x - origin.center.x) / (modules - 7.0),
            (bottom_left.center.y - origin.center.y) / (modules - 7.0),
        );

        // Outer corners of the symbol: 3.5 modules out from each finder
        // centre. The fourth corner has no finder pattern and is completed
        // as a parallelogram here; reading the symbol measures it.
        let tl = Vec2::new(
            origin.center.x - 3.5 * (along_top.x + along_left.x),
            origin.center.y - 3.5 * (along_top.y + along_left.y),
        );
        let tr = Vec2::new(
            top_right.center.x + 3.5 * (along_top.x - along_left.x),
            top_right.center.y + 3.5 * (along_top.y - along_left.y),
        );
        let bl = Vec2::new(
            bottom_left.center.x - 3.5 * (along_top.x - along_left.x),
            bottom_left.center.y - 3.5 * (along_top.y - along_left.y),
        );
        let br = Vec2::new(tr.x + bl.x - tl.x, tr.y + bl.y - tl.y);
        let corners = [tl, tr, br, bl];

        let center = Vec2::new(
            (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4.0,
            (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4.0,
        );

        // Side length of the symbol in pixels (mean of top and left edge)
        let top_edge = (tr.x - tl.x).hypot(tr.y - tl.y);
        let left_edge = (bl.x - tl.x).hypot(bl.y - tl.y);
        let size_pixels = ((top_edge + left_edge) / 2.0) as f32;

        // 1 for a perfect square with identical module sizes, falling to 0
        // at the widest limits.
        let off_square = if ratio > 1.0 { ratio } else { 1.0 / ratio } - 1.0;
        let quality = ((1.0 - cos_angle / WIDEST_COS)
            * (1.0 - off_square / (WIDEST_RATIO - 1.0))
            * (1.0 - (max_deviation / WIDEST_DEVIATION) as f64))
            .clamp(0.0, 1.0) as f32;

        Some(QrCandidate {
            finder_patterns: [
                (*origin).clone(),
                (*top_right).clone(),
                (*bottom_left).clone(),
            ],
            corners,
            estimated_version: version as u8,
            center,
            size_pixels,
            quality,
            facing,
        })
    }

    /// Compute an adaptive threshold for the image (public for debugging).
    pub fn compute_threshold(&self, grayscale: &[u8], width: u32, height: u32) -> u8 {
        // Simple Otsu's method
        let mut histogram = [0u32; 256];
        for &pixel in grayscale.iter() {
            histogram[pixel as usize] += 1;
        }

        let total = (width * height) as f64;
        let mut sum = 0.0;
        for (i, &count) in histogram.iter().enumerate() {
            sum += i as f64 * count as f64;
        }

        let mut sum_b = 0.0;
        let mut w_b = 0.0;
        let mut max_variance = 0.0;
        let mut threshold = 128u8;

        for (t, &count) in histogram.iter().enumerate() {
            w_b += count as f64;
            if w_b == 0.0 {
                continue;
            }

            let w_f = total - w_b;
            if w_f == 0.0 {
                break;
            }

            sum_b += t as f64 * count as f64;
            let mean_b = sum_b / w_b;
            let mean_f = (sum - sum_b) / w_f;

            let variance = w_b * w_f * (mean_b - mean_f) * (mean_b - mean_f);
            if variance > max_variance {
                max_variance = variance;
                threshold = t as u8;
            }
        }

        // Ensure threshold is reasonable (never 0 or 255)
        threshold.clamp(10, 245)
    }
}

impl Default for QrFinderDetector {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_finder_pattern_creation() {
        let center = Vec2::new(100.0, 100.0);
        let pattern = FinderPattern::new(center, 10.0);

        assert!((pattern.size - 70.0).abs() < 0.01);
        assert!((pattern.corners[0].x - 65.0).abs() < 0.01);
    }

    #[test]
    fn test_check_ratio() {
        let detector = QrFinderDetector::new();

        // Valid 1:1:3:1:1 ratio
        let valid = [10, 10, 30, 10, 10];
        assert!(detector.check_ratio(&valid));

        // Invalid ratio
        let invalid = [10, 10, 10, 10, 10];
        assert!(!detector.check_ratio(&invalid));

        // Valid with some tolerance
        let close = [9, 11, 28, 10, 12];
        assert!(detector.check_ratio(&close));
    }

    #[test]
    fn test_compute_threshold() {
        let detector = QrFinderDetector::new();

        // Create a simple bimodal image
        let mut image = vec![0u8; 100 * 100];
        for y in 0..50 {
            for x in 0..100 {
                image[y * 100 + x] = 50; // Dark
            }
        }
        for y in 50..100 {
            for x in 0..100 {
                image[y * 100 + x] = 200; // Light
            }
        }

        let threshold = detector.compute_threshold(&image, 100, 100);
        // Should be at the boundary between dark (50) and light (200)
        // Otsu finds the optimal threshold at the class boundary
        assert!(threshold >= 50 && threshold <= 200);
    }

    #[test]
    fn test_detector_creation() {
        let detector = QrFinderDetector::new();
        assert!(detector.config.min_module_size > 0.0);
    }

    #[test]
    fn test_qr_candidate_from_patterns() {
        let detector = QrFinderDetector::new();

        // Create three patterns forming a right angle
        let p1 = FinderPattern::new(Vec2::new(100.0, 100.0), 10.0);
        let p2 = FinderPattern::new(Vec2::new(200.0, 100.0), 10.0);
        let p3 = FinderPattern::new(Vec2::new(100.0, 200.0), 10.0);

        let candidates = detector.find_qr_candidates(&[p1, p2, p3]);
        assert_eq!(candidates.len(), 1);

        let candidate = &candidates[0];
        // Center should be around (150, 150)
        assert!((candidate.center.x - 150.0).abs() < 1.0);
        assert!((candidate.center.y - 150.0).abs() < 1.0);
    }
}
