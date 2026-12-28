//! FAST-9 Corner Detector
//!
//! Implementation of the FAST (Features from Accelerated Segment Test) corner detector.
//! Uses the 16-pixel Bresenham circle pattern and requires 9 contiguous pixels
//! to be either all brighter or all darker than the center pixel.
//!
//! Reference: Rosten & Drummond, "Machine Learning for High-Speed Corner Detection" (2006)

use super::keypoint::KeyPoint;

/// FAST corner detector configuration.
pub struct FastDetector {
    /// Intensity threshold for corner detection
    threshold: u8,
}

/// The 16-pixel Bresenham circle offsets (x, y) around the center pixel.
/// Indexed 0-15 going clockwise from top.
///
/// Pattern:
/// ```text
///        0  1  2
///     15        3
///     14   *    4
///     13        5
///        12 11 10 9 8 7 6
/// ```
const CIRCLE_OFFSETS: [(i32, i32); 16] = [
    (0, -3),  // 0: top
    (1, -3),  // 1
    (2, -2),  // 2
    (3, -1),  // 3
    (3, 0),   // 4: right
    (3, 1),   // 5
    (2, 2),   // 6
    (1, 3),   // 7
    (0, 3),   // 8: bottom
    (-1, 3),  // 9
    (-2, 2),  // 10
    (-3, 1),  // 11
    (-3, 0),  // 12: left
    (-3, -1), // 13
    (-2, -2), // 14
    (-1, -3), // 15
];

impl FastDetector {
    /// Create a new FAST detector with the given intensity threshold.
    ///
    /// # Arguments
    /// * `threshold` - Minimum intensity difference to consider a pixel as brighter/darker
    ///   Typical values: 20-50
    pub fn new(threshold: u8) -> Self {
        Self { threshold }
    }

    /// Detect FAST corners in a grayscale image.
    ///
    /// # Arguments
    /// * `grayscale` - Grayscale pixel data (1 byte per pixel)
    /// * `width` - Image width in pixels
    /// * `height` - Image height in pixels
    ///
    /// # Returns
    /// Vector of detected keypoints with positions and scores.
    pub fn detect(&self, grayscale: &[u8], width: u32, height: u32) -> Vec<KeyPoint> {
        let mut keypoints = Vec::new();
        // No corners in a picture that is not all there. (Read past its end,
        // it stopped the engine's object for good.)
        if grayscale.len() < width as usize * height as usize {
            return keypoints;
        }
        let (w, h) = (width as usize, height as usize);
        if w < 7 || h < 7 {
            return keypoints;
        }
        let ring = CIRCLE_OFFSETS.map(|(dx, dy)| dy as isize * w as isize + dx as isize);
        let threshold = self.threshold;

        // (The border is left out: the ring would not fit there.)
        for y in 3..h - 3 {
            // Whatever way nine of the sixteen lie side by side on the ring,
            // one of every two opposite each other is among them. Above and
            // below are looked at first, along whole rows: most of a picture
            // is even, and needs no more than that.
            let at = y * w + 3;
            let rows = &grayscale[at - 3 - 3 * w..];
            let middle = &grayscale[at..at + w - 6];
            let above = &grayscale[at - 3 * w..][..w - 6];
            let below = &grayscale[at + 3 * w..][..w - 6];
            for (x, ((&centre, &up), &down)) in middle.iter().zip(above).zip(below).enumerate() {
                if centre.abs_diff(up) <= threshold && centre.abs_diff(down) <= threshold {
                    continue;
                }
                if let Some(score) = self.fast9(rows, 3 * w + 3 + x, &ring) {
                    keypoints.push(KeyPoint::new((x + 3) as u32, y as u32, score));
                }
            }
        }

        keypoints
    }

    /// Whether nine of the ring's sixteen pixels lie side by side that are
    /// all brighter, or all darker, than the pixel at `centre` by more than
    /// the threshold; and if so how far all sixteen are from it on average.
    #[inline]
    fn fast9(&self, from: &[u8], centre: usize, ring: &[isize; 16]) -> Option<f32> {
        let here = i16::from(from[centre]);
        let off = |i: usize| i16::from(from[(centre as isize + ring[i]) as usize]) - here;
        let threshold = i16::from(self.threshold);
        // The way (brighter, darker) that all pairs of opposites leave open.
        let mut open = 3;
        for i in [0, 4, 2, 6] {
            for (way, far) in [(1, 1), (2, -1)] {
                if off(i) * far <= threshold && off(i + 8) * far <= threshold {
                    open &= !way;
                }
            }
            if open == 0 {
                return None;
            }
        }
        let (mut brighter, mut darker, mut sum) = (0u32, 0u32, 0i32);
        for i in 0..16 {
            let diff = off(i);
            brighter |= u32::from(diff > threshold) << i;
            darker |= u32::from(diff < -threshold) << i;
            sum += i32::from(diff.abs());
        }
        (nine_in_a_row(brighter) || nine_in_a_row(darker)).then_some(sum as f32 / 16.0)
    }
}

/// Whether nine of the lowest sixteen bits are set side by side, the last
/// one counting as next to the first.
#[inline]
fn nine_in_a_row(bits: u32) -> bool {
    let twice = bits | bits << 16;
    let two = twice & twice >> 1;
    let four = two & two >> 2;
    let eight = four & four >> 4;
    eight & twice >> 8 != 0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_test_image(width: u32, height: u32, value: u8) -> Vec<u8> {
        vec![value; (width * height) as usize]
    }

    #[test]
    fn test_uniform_image_no_corners() {
        let detector = FastDetector::new(20);
        let img = create_test_image(100, 100, 128);
        let keypoints = detector.detect(&img, 100, 100);
        assert!(keypoints.is_empty(), "Uniform image should have no corners");
    }

    #[test]
    fn test_corner_detection() {
        let detector = FastDetector::new(20);
        let mut img = create_test_image(50, 50, 100);

        // Create a corner-like pattern at (25, 25)
        // Make a bright spot with surrounding darker pixels
        let center_idx = 25 * 50 + 25;
        img[center_idx] = 128;

        // Set circle pixels to be much brighter (corner)
        for &(dx, dy) in CIRCLE_OFFSETS.iter().take(9) {
            let idx = ((25 + dy) * 50 + (25 + dx)) as usize;
            img[idx] = 200; // Much brighter than center
        }

        let keypoints = detector.detect(&img, 50, 50);
        // Should detect at least one corner
        assert!(!keypoints.is_empty(), "Should detect corner pattern");
    }

    #[test]
    fn test_threshold_sensitivity() {
        let mut img = create_test_image(50, 50, 100);

        // Create a weak corner pattern
        let center_idx = 25 * 50 + 25;
        img[center_idx] = 100;

        for &(dx, dy) in CIRCLE_OFFSETS.iter().take(9) {
            let idx = ((25 + dy) * 50 + (25 + dx)) as usize;
            img[idx] = 130; // 30 above center
        }

        // Low threshold should detect it
        let detector_low = FastDetector::new(20);
        let kp_low = detector_low.detect(&img, 50, 50);

        // High threshold should not detect it
        let detector_high = FastDetector::new(50);
        let kp_high = detector_high.detect(&img, 50, 50);

        assert!(
            kp_low.len() >= kp_high.len(),
            "Lower threshold should find more corners"
        );
    }

    /// Nine side by side on the ring, looked for one beginning at a time.
    fn nine_by_hand(bits: u32) -> bool {
        (0..16).any(|from| (0..9).all(|k| bits >> ((from + k) % 16) & 1 == 1))
    }

    #[test]
    fn nine_in_a_row_is_told_of_every_ring() {
        for bits in 0..1 << 16 {
            assert_eq!(nine_in_a_row(bits), nine_by_hand(bits), "{bits:016b}");
        }
    }

    /// What is passed over early is no corner: in a picture of blotches the
    /// corners are those of the plain definition, tried on every pixel.
    #[test]
    fn the_corners_are_those_of_the_plain_definition() {
        let (w, h) = (90usize, 70usize);
        let mut random = 7u32;
        let blotches: Vec<u8> = (0..12 * 10)
            .map(|_| {
                random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (random >> 24) as u8
            })
            .collect();
        let image: Vec<u8> = (0..w * h)
            .map(|i| {
                random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let blotch = blotches[(i % w) / 8 + (i / w) / 8 * 12];
                blotch.saturating_add((random >> 27) as u8)
            })
            .collect();
        for threshold in [0, 12, 20, 60] {
            let mut plain = Vec::new();
            for y in 3..h - 3 {
                for x in 3..w - 3 {
                    let here = i32::from(image[y * w + x]);
                    let off = CIRCLE_OFFSETS.map(|(dx, dy)| {
                        let at = (y as i32 + dy) as usize * w + (x as i32 + dx) as usize;
                        i32::from(image[at]) - here
                    });
                    let ring = |is: &dyn Fn(i32) -> bool| {
                        (0..16).fold(0, |bits, i| bits | u32::from(is(off[i])) << i)
                    };
                    let least = i32::from(threshold);
                    if nine_by_hand(ring(&|d| d > least)) || nine_by_hand(ring(&|d| d < -least)) {
                        let sum: i32 = off.iter().map(|d| d.abs()).sum();
                        plain.push((x as u32, y as u32, sum as f32 / 16.0));
                    }
                }
            }
            let found: Vec<(u32, u32, f32)> = FastDetector::new(threshold)
                .detect(&image, w as u32, h as u32)
                .iter()
                .map(|corner| (corner.x, corner.y, corner.score))
                .collect();
            assert!(plain.len() > 20, "{} corners to compare", plain.len());
            assert_eq!(found, plain);
        }
    }

    #[test]
    fn test_image_border_handling() {
        let detector = FastDetector::new(20);
        let img = create_test_image(10, 10, 128);

        // Should not crash on small image
        let keypoints = detector.detect(&img, 10, 10);

        // Border pixels should be skipped (3 pixel margin)
        for kp in &keypoints {
            assert!(kp.x >= 3 && kp.x < 7, "X should be within safe bounds");
            assert!(kp.y >= 3 && kp.y < 7, "Y should be within safe bounds");
        }
    }
}
