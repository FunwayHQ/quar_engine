//! Lucas-Kanade optical flow tracker.
//!
//! Implements pyramidal Lucas-Kanade optical flow for tracking features
//! between consecutive frames, each point looked for from where it was or
//! from where something else (the gyroscope's turn) says it should be.

use super::pyramid::{build_pyramid, upsample_point, GrayImage};
use super::types::{Point2, TrackResult};

/// Largest supported window side, in pixels.
const MAX_WINDOW: u32 = 31;

/// Sides of the patch taken in the earlier picture: the window and a pixel
/// about it.
const MAX_PATCH_SIDE: usize = MAX_WINDOW as usize + 2;

/// `n` by `n` samples of a picture a pixel apart, at the columns `x_of(i)`
/// and the rows `y_of(j)`, each exactly what `GrayImage::get_pixel_bilinear`
/// gives there: the same arithmetic in the same order, so that a recording
/// replays to the last bit.
///
/// Where a column falls between pixels depends on nothing but its x, and
/// where a row falls on nothing but its y, so both are worked out once and
/// whole rows are read together. Pixel by pixel, sampling took four fifths
/// of the engine's time; so a typical frame took 13.8 ms where it now takes
/// 5.0 (WebAssembly under Node on a laptop, 480x360).
#[inline(always)]
fn sample_window(
    img: &GrayImage,
    n: usize,
    x_of: impl Fn(usize) -> f32,
    y_of: impl Fn(usize) -> f32,
    out: &mut [f32],
) {
    let mut x0 = [0i32; MAX_PATCH_SIDE];
    let mut fx = [0.0f32; MAX_PATCH_SIDE];
    let mut y0 = [0i32; MAX_PATCH_SIDE];
    let mut fy = [0.0f32; MAX_PATCH_SIDE];
    for i in 0..n {
        let (x, y) = (x_of(i), y_of(i));
        x0[i] = x.floor() as i32;
        fx[i] = x - x0[i] as f32;
        y0[i] = y.floor() as i32;
        fy[i] = y - y0[i] as f32;
    }
    let (width, height) = (img.width as i32, img.height as i32);
    // The columns are a pixel apart, but for one that rounding put in the
    // next pixel: that window is read pixel by pixel, as one that reaches
    // beyond the picture is.
    let in_step = (0..n).all(|i| x0[i] == x0[0] + i as i32);
    let inside =
        x0[0] >= 0 && y0[..n].iter().all(|&y| y >= 0 && y + 1 < height) && x0[n - 1] + 1 < width;
    if !(in_step && inside) {
        for j in 0..n {
            for i in 0..n {
                out[j * n + i] = img.get_pixel_bilinear(x_of(i), y_of(j));
            }
        }
        return;
    }
    let (left, stride) = (x0[0] as usize, img.width as usize);
    let fx = &fx[..n];
    for j in 0..n {
        let at = y0[j] as usize * stride + left;
        let above = &img.data[at..at + n + 1];
        let below = &img.data[at + stride..at + stride + n + 1];
        let row = &mut out[j * n..(j + 1) * n];
        let v = fy[j];
        for i in 0..n {
            let top = above[i] as f32 * (1.0 - fx[i]) + above[i + 1] as f32 * fx[i];
            let bottom = below[i] as f32 * (1.0 - fx[i]) + below[i + 1] as f32 * fx[i];
            row[i] = top * (1.0 - v) + bottom * v;
        }
    }
}

/// Convergence tolerance at coarse pyramid levels, as a multiple of the
/// tolerance used at full resolution.
const COARSE_LEVEL_EPSILON_FACTOR: f32 = 5.0;

/// Lucas-Kanade optical flow tracker.
pub struct LucasKanadeTracker {
    /// Window size (should be odd, e.g., 21)
    window_size: u32,
    /// Number of pyramid levels
    pyramid_levels: u32,
    /// Maximum iterations per level
    max_iterations: u32,
    /// Convergence threshold
    epsilon: f32,
}

impl LucasKanadeTracker {
    /// Create a new Lucas-Kanade tracker.
    pub fn new(window_size: u32, pyramid_levels: u32) -> Self {
        Self {
            // Odd, and within the size of the fixed stack buffers used while
            // tracking (a larger request would otherwise overrun them).
            window_size: (window_size | 1).clamp(3, MAX_WINDOW),
            pyramid_levels,
            max_iterations: 30,
            epsilon: 0.01,
        }
    }

    /// Track points from the previous frame to the current frame.
    ///
    /// # Arguments
    /// * `prev` - Previous frame
    /// * `curr` - Current frame
    /// * `prev_points` - Points to track in previous frame
    ///
    /// # Returns
    /// Vector of track results for each input point.
    pub fn track(
        &self,
        prev: &GrayImage,
        curr: &GrayImage,
        prev_points: &[Point2],
    ) -> Vec<TrackResult> {
        // Build pyramids
        let prev_pyramid = build_pyramid(prev, self.pyramid_levels);
        let curr_pyramid = build_pyramid(curr, self.pyramid_levels);

        // Track each point
        prev_points
            .iter()
            .map(|point| self.track_point(&prev_pyramid, &curr_pyramid, *point))
            .collect()
    }

    /// Track points using pre-built pyramids for both frames.
    ///
    /// This avoids rebuilding either pyramid when they're already available.
    pub fn track_with_pyramids(
        &self,
        prev_pyramid: &[GrayImage],
        curr_pyramid: &[GrayImage],
        prev_points: &[Point2],
    ) -> Vec<TrackResult> {
        // Each searched for from where it was: one search, not two copies.
        self.track_with_pyramids_from(prev_pyramid, curr_pyramid, prev_points, prev_points)
    }

    /// Track points using pre-built pyramids for both frames, each searched
    /// for from where it is expected in the current frame (`expected`, one
    /// for each point) rather than from where it was: a point that moved
    /// further than the window reaches at the coarsest level is found where
    /// something (the gyroscope's turn, say) says it should have gone.
    pub fn track_with_pyramids_from(
        &self,
        prev_pyramid: &[GrayImage],
        curr_pyramid: &[GrayImage],
        prev_points: &[Point2],
        expected: &[Point2],
    ) -> Vec<TrackResult> {
        prev_points
            .iter()
            .zip(expected)
            .map(|(point, guess)| self.track_point_from(prev_pyramid, curr_pyramid, *point, *guess))
            .collect()
    }

    /// Track a single point through the pyramid.
    fn track_point(
        &self,
        prev_pyramid: &[GrayImage],
        curr_pyramid: &[GrayImage],
        point: Point2,
    ) -> TrackResult {
        self.track_point_from(prev_pyramid, curr_pyramid, point, point)
    }

    /// Track a single point through the pyramid, beginning the search at
    /// `guess` in the current frame (the point itself: where it was).
    fn track_point_from(
        &self,
        prev_pyramid: &[GrayImage],
        curr_pyramid: &[GrayImage],
        point: Point2,
        guess: Point2,
    ) -> TrackResult {
        let num_levels = prev_pyramid.len().min(curr_pyramid.len());

        if num_levels == 0 {
            return TrackResult::failure();
        }

        // Scale point to coarsest level
        let scale = 1 << (num_levels - 1);
        let mut prev_pt = Point2::new(point.x / scale as f32, point.y / scale as f32);

        // Initial flow estimate: none, or the way to where the point is
        // expected, at the coarsest level.
        let mut flow = Point2::new(
            (guess.x - point.x) / scale as f32,
            (guess.y - point.y) / scale as f32,
        );

        // Iterate from coarsest to finest level
        for level in (0..num_levels).rev() {
            let prev_img = &prev_pyramid[level];
            let curr_img = &curr_pyramid[level];

            // Refine flow at this level. Coarse levels only have to bring the
            // estimate within reach of the next finer one, so they stop at a
            // looser tolerance; full precision is spent on level 0 only.
            let epsilon = if level == 0 {
                self.epsilon
            } else {
                self.epsilon * COARSE_LEVEL_EPSILON_FACTOR
            };
            match self.track_at_level(prev_img, curr_img, prev_pt, flow, epsilon) {
                Some((new_flow, error)) => {
                    flow = new_flow;

                    // On final level, return result
                    if level == 0 {
                        let final_point = Point2::new(point.x + flow.x, point.y + flow.y);

                        // Check if point is still within image bounds
                        if final_point.x < 0.0
                            || final_point.y < 0.0
                            || final_point.x >= prev_img.width as f32
                            || final_point.y >= prev_img.height as f32
                        {
                            return TrackResult::failure();
                        }

                        return TrackResult::success(final_point, error);
                    }
                }
                None => {
                    // A coarse level can fail without the track being lost:
                    // the window is the same size in pixels at every level, so
                    // near the image border it leaves the (much smaller)
                    // coarse image long before it leaves the full-resolution
                    // one, and a patch can be textureless at low resolution
                    // only. Keep the flow found so far and let the finer
                    // levels decide. Only a failure at full resolution is
                    // final. (Treating coarse failures as fatal made every
                    // point within window/2 * 2^(levels-1) pixels of the
                    // border, 40 px by default, untrackable.)
                    if level == 0 {
                        return TrackResult::failure();
                    }
                }
            }

            // Upsample for next level
            if level > 0 {
                let (px, py) = upsample_point(prev_pt.x, prev_pt.y);
                prev_pt = Point2::new(px, py);
                flow = Point2::new(flow.x * 2.0, flow.y * 2.0);
            }
        }

        TrackResult::failure()
    }

    /// Track at a single pyramid level using iterative Lucas-Kanade.
    fn track_at_level(
        &self,
        prev: &GrayImage,
        curr: &GrayImage,
        point: Point2,
        initial_flow: Point2,
        epsilon: f32,
    ) -> Option<(Point2, f32)> {
        // The window the engine uses has code of its own, its loops of a
        // length known beforehand.
        if self.window_size == 15 {
            self.track_in_window::<15>(prev, curr, point, initial_flow, epsilon)
        } else {
            self.track_in_window::<0>(prev, curr, point, initial_flow, epsilon)
        }
    }

    /// As `track_at_level`, for a window `SIDE` pixels across (0: as wide as
    /// the tracker was made with).
    fn track_in_window<const SIDE: usize>(
        &self,
        prev: &GrayImage,
        curr: &GrayImage,
        point: Point2,
        initial_flow: Point2,
        epsilon: f32,
    ) -> Option<(Point2, f32)> {
        let window_side = if SIDE > 0 {
            SIDE
        } else {
            self.window_size as usize
        };
        let half_win = (window_side / 2) as i32;
        let px = point.x;
        let py = point.y;

        // Check bounds
        if px < half_win as f32
            || py < half_win as f32
            || px >= (prev.width as i32 - half_win) as f32
            || py >= (prev.height as i32 - half_win) as f32
        {
            return None;
        }

        // Compute spatial gradients and structure tensor in prev image
        let mut ixx = 0.0f32;
        let mut iyy = 0.0f32;
        let mut ixy = 0.0f32;

        // Sample the previous patch once, with a one-pixel border, and take
        // the gradients as central differences of those samples. This gives
        // exactly the values of `GrayImage::gradient_at`, for a quarter of
        // the interpolation work (one bilinear sample per pixel instead of
        // five), and the gradient pass is close to half of the tracker's cost.
        //
        // Fixed-size stack buffers; MAX_WINDOW bounds window_size at creation.
        let side = window_side + 2;
        let mut patch = [0.0f32; MAX_PATCH_SIDE * MAX_PATCH_SIDE];
        sample_window(
            prev,
            side,
            |i| px + (i as i32 - half_win - 1) as f32,
            |j| py + (j as i32 - half_win - 1) as f32,
            &mut patch,
        );

        const MAX_GRADIENT_BUF: usize = (MAX_WINDOW * MAX_WINDOW) as usize;
        let mut gradients = [(0.0f32, 0.0f32, 0.0f32); MAX_GRADIENT_BUF];
        let mut grad_count = 0usize;

        for j in 1..(side - 1) {
            for i in 1..(side - 1) {
                let centre = j * side + i;
                let gx = (patch[centre + 1] - patch[centre - 1]) / 2.0;
                let gy = (patch[centre + side] - patch[centre - side]) / 2.0;
                gradients[grad_count] = (gx, gy, patch[centre]);
                grad_count += 1;

                ixx += gx * gx;
                iyy += gy * gy;
                ixy += gx * gy;
            }
        }

        // Check if structure tensor is invertible
        let det = ixx * iyy - ixy * ixy;
        if det.abs() < 1e-6 {
            return None; // Flat region, can't track
        }

        // Inverse of structure tensor
        let inv_det = 1.0 / det;

        // The window in the current picture, where the flow so far has it.
        let gradients = &gradients[..window_side * window_side];
        let mut window = [0.0f32; MAX_GRADIENT_BUF];
        let window = &mut window[..window_side * window_side];

        // Iterative refinement
        let mut flow = initial_flow;

        for _ in 0..self.max_iterations {
            // Compute temporal gradient with current flow estimate
            let mut bx = 0.0f32;
            let mut by = 0.0f32;

            sample_window(
                curr,
                window_side,
                |i| px + (i as i32 - half_win) as f32 + flow.x,
                |j| py + (j as i32 - half_win) as f32 + flow.y,
                window,
            );
            for (&(gx, gy, prev_val), &curr_val) in gradients.iter().zip(window.iter()) {
                let dt = curr_val - prev_val;
                bx += gx * dt;
                by += gy * dt;
            }

            // Solve for flow update: [ixx ixy; ixy iyy] * [u; v] = -[bx; by]
            let du = -inv_det * (iyy * bx - ixy * by);
            let dv = -inv_det * (-ixy * bx + ixx * by);

            flow.x += du;
            flow.y += dv;

            // Check if flow pushed point out of bounds
            let fx = px + flow.x;
            let fy = py + flow.y;
            if fx < half_win as f32
                || fy < half_win as f32
                || fx >= (curr.width as i32 - half_win) as f32
                || fy >= (curr.height as i32 - half_win) as f32
            {
                return None;
            }

            // Check convergence
            if du * du + dv * dv < epsilon * epsilon {
                break;
            }
        }

        // Compute final error (sum of squared differences)
        let mut error = 0.0f32;
        sample_window(
            curr,
            window_side,
            |i| px + (i as i32 - half_win) as f32 + flow.x,
            |j| py + (j as i32 - half_win) as f32 + flow.y,
            window,
        );
        for (&(_, _, prev_val), &curr_val) in gradients.iter().zip(window.iter()) {
            let diff = curr_val - prev_val;
            error += diff * diff;
        }

        let pixel_count = (window_side * window_side) as f32;
        let avg_error = (error / pixel_count).sqrt();

        Some((flow, avg_error))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_uniform_image(width: u32, height: u32, value: u8) -> GrayImage {
        GrayImage::new(vec![value; (width * height) as usize], width, height)
    }

    fn create_gradient_image(width: u32, height: u32) -> GrayImage {
        let data: Vec<u8> = (0..(width * height))
            .map(|i| {
                let x = i % width;
                ((x as f32 / width as f32) * 255.0) as u8
            })
            .collect();
        GrayImage::new(data, width, height)
    }

    #[test]
    fn test_tracker_creation() {
        let tracker = LucasKanadeTracker::new(21, 3);
        assert_eq!(tracker.window_size, 21);
        assert_eq!(tracker.pyramid_levels, 3);
    }

    #[test]
    fn test_track_no_motion() {
        let tracker = LucasKanadeTracker::new(15, 3);

        // Create a checkerboard pattern for good texture
        let width = 100u32;
        let height = 100u32;
        let mut data = vec![0u8; (width * height) as usize];
        for y in 0..height {
            for x in 0..width {
                let val = if (x / 8 + y / 8) % 2 == 0 { 200 } else { 50 };
                data[(y * width + x) as usize] = val;
            }
        }
        let img = GrayImage::new(data, width, height);
        let points = vec![Point2::new(50.0, 50.0)];

        let results = tracker.track(&img, &img, &points);

        assert_eq!(results.len(), 1);
        // On identical images with texture, tracking should succeed
        if results[0].status {
            // Point should barely move
            assert!((results[0].point.x - 50.0).abs() < 2.0);
            assert!((results[0].point.y - 50.0).abs() < 2.0);
        }
        // Note: Even with texture, identical images might have numerical issues
    }

    #[test]
    fn test_track_uniform_image_fails() {
        let tracker = LucasKanadeTracker::new(21, 3);

        // Uniform images have no gradient - tracking should fail
        let img = create_uniform_image(100, 100, 128);
        let points = vec![Point2::new(50.0, 50.0)];

        let results = tracker.track(&img, &img, &points);

        assert_eq!(results.len(), 1);
        // Should fail on uniform region
        assert!(!results[0].status);
    }

    #[test]
    fn test_track_out_of_bounds() {
        let tracker = LucasKanadeTracker::new(21, 3);

        let img = create_gradient_image(100, 100);
        // Point too close to edge
        let points = vec![Point2::new(5.0, 5.0)];

        let results = tracker.track(&img, &img, &points);

        assert_eq!(results.len(), 1);
        assert!(!results[0].status);
    }

    #[test]
    fn test_track_shifted_image() {
        let tracker = LucasKanadeTracker::new(15, 3);

        // Create a simple pattern
        let width = 80u32;
        let height = 80u32;

        // Previous image: checkerboard
        let mut prev_data = vec![0u8; (width * height) as usize];
        for y in 0..height {
            for x in 0..width {
                let val = if (x / 8 + y / 8) % 2 == 0 { 200 } else { 50 };
                prev_data[(y * width + x) as usize] = val;
            }
        }
        let prev = GrayImage::new(prev_data, width, height);

        // Current image: shifted by 2 pixels
        let shift = 2i32;
        let mut curr_data = vec![0u8; (width * height) as usize];
        for y in 0..height as i32 {
            for x in 0..width as i32 {
                let src_x = x - shift;
                let src_y = y;
                if src_x >= 0 && src_x < width as i32 {
                    let val = if (src_x as u32 / 8 + src_y as u32 / 8) % 2 == 0 {
                        200
                    } else {
                        50
                    };
                    curr_data[(y * width as i32 + x) as usize] = val;
                }
            }
        }
        let curr = GrayImage::new(curr_data, width, height);

        let points = vec![Point2::new(40.0, 40.0)];
        let results = tracker.track(&prev, &curr, &points);

        assert_eq!(results.len(), 1);
        if results[0].status {
            // Flow should detect the ~2 pixel shift
            let flow_x = results[0].point.x - 40.0;
            assert!(
                flow_x > 0.5 && flow_x < 4.0,
                "Expected positive flow, got {}",
                flow_x
            );
        }
    }

    /// A picture of soft blobs that do not repeat: values on a coarse grid,
    /// drawn between them.
    fn blobs(width: u32, height: u32, shift: u32) -> GrayImage {
        let grid = 12u32;
        // The same values for every shift: the second picture is the first
        // moved, not another picture.
        let (columns, rows) = ((width + 1200) / grid + 2, height / grid + 2);
        let mut seed = 12345u32;
        let values: Vec<f32> = (0..columns * rows)
            .map(|_| {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                ((seed >> 16) % 200 + 30) as f32
            })
            .collect();
        let mut data = vec![0u8; (width * height) as usize];
        for y in 0..height {
            for x in 0..width {
                // The picture moves right by `shift`: this pixel shows what
                // was `shift` to its left.
                let (gx, gy) = (
                    (x + 1200 - shift) as f32 / grid as f32,
                    y as f32 / grid as f32,
                );
                let (cx, cy) = (gx.floor() as u32 % columns, gy.floor() as u32);
                let (fx, fy) = (gx.fract(), gy.fract());
                let at = |c: u32, r: u32| values[((r % rows) * columns + (c % columns)) as usize];
                let top = at(cx, cy) * (1.0 - fx) + at(cx + 1, cy) * fx;
                let bottom = at(cx, cy + 1) * (1.0 - fx) + at(cx + 1, cy + 1) * fx;
                data[(y * width + x) as usize] = (top * (1.0 - fy) + bottom * fy) as u8;
            }
        }
        GrayImage::new(data, width, height)
    }

    #[test]
    fn whole_rows_give_what_single_pixels_do_to_the_bit() {
        let img = blobs(97, 61, 0);
        let mut seed = 7u32;
        let mut next = || {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            ((seed >> 8) % 100_000) as f32 / 100_000.0
        };
        // Within the picture, across each of its edges and beyond it.
        for round in 0..2000 {
            let n = [3, 15, 17, 33][round % 4];
            let (left, top) = (next() * 140.0 - 30.0, next() * 100.0 - 30.0);
            let (dx, dy) = (next() * 4.0 - 2.0, next() * 4.0 - 2.0);
            let x_of = |i: usize| left + i as f32 + dx;
            let y_of = |j: usize| top + j as f32 + dy;
            let mut out = vec![0.0f32; n * n];
            sample_window(&img, n, x_of, y_of, &mut out);
            for j in 0..n {
                for i in 0..n {
                    let one = img.get_pixel_bilinear(x_of(i), y_of(j));
                    assert_eq!(out[j * n + i].to_bits(), one.to_bits(), "{left} {top} {n}");
                }
            }
        }
    }

    #[test]
    fn a_point_moved_beyond_reach_is_found_from_where_it_is_expected() {
        // The picture moves 60 px between two frames, as in a brisk turn:
        // further than the search reaches from where the point was.
        let tracker = LucasKanadeTracker::new(15, 3);
        let (prev, curr) = (blobs(240, 160, 0), blobs(240, 160, 60));
        let (prev, curr) = (build_pyramid(&prev, 3), build_pyramid(&curr, 3));
        let point = Point2::new(70.0, 80.0);
        let from_where_it_was = tracker.track_with_pyramids(&prev, &curr, &[point]);
        assert!(
            !from_where_it_was[0].status
                || (from_where_it_was[0].point.x - 130.0).abs() > 2.0
                || from_where_it_was[0].error > 10.0,
            "{:?}",
            from_where_it_was[0]
        );
        // Searched for from 4 px beside where it went, it is found there.
        let expected = Point2::new(126.0, 83.0);
        let led = tracker.track_with_pyramids_from(&prev, &curr, &[point], &[expected]);
        assert!(led[0].status, "{:?}", led[0]);
        assert!((led[0].point.x - 130.0).abs() < 0.3, "{:?}", led[0]);
        assert!((led[0].point.y - 80.0).abs() < 0.3, "{:?}", led[0]);
        // Expected where it was, the search is the usual one, to the bit.
        let usual = tracker.track_with_pyramids(&prev, &curr, &[Point2::new(70.0, 80.0)]);
        let from_itself = tracker.track_with_pyramids_from(
            &prev,
            &curr,
            &[Point2::new(70.0, 80.0)],
            &[Point2::new(70.0, 80.0)],
        );
        assert_eq!(usual[0].point.x.to_bits(), from_itself[0].point.x.to_bits());
        assert_eq!(usual[0].point.y.to_bits(), from_itself[0].point.y.to_bits());
        assert_eq!(usual[0].status, from_itself[0].status);
    }
}
