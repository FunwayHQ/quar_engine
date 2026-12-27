//! Rotation-only motion between two views.
//!
//! When a camera turns without travelling, every point moves in the picture
//! exactly as the rotation dictates, whatever its distance. Three numbers
//! describe the motion, and every match constrains them in two directions.
//!
//! The general two-view solution (the essential matrix) has five unknowns
//! and uses each match in one direction only, across its epipolar line. That
//! leaves it a freedom it does not need here: a small error in the turn can
//! be passed off as a sideways step at no cost, so the rotation it reports
//! for a camera that only turns wobbles from frame to frame. Fitting the
//! rotation alone, when the matches allow it, removes that wobble.

use super::linalg::{svd_3x3, Mat3, Vec2, Vec3};
use crate::order;

/// Fewest matches a rotation is fitted to. Two fix a rotation; the rest
/// guard against a chance agreement.
pub const MIN_ROTATION_MATCHES: usize = 6;

/// A rotation fitted to matches, and the matches that agree with it.
#[derive(Debug, Clone)]
pub struct RotationFit {
    /// Rotation taking first-view coordinates to second-view coordinates.
    pub rotation: Mat3,
    /// Indices of the matches within the tolerance of this rotation.
    pub inliers: Vec<usize>,
}

/// Unit viewing direction of a point given in normalized image coordinates.
#[inline]
fn direction(p: &Vec2) -> Vec3 {
    Vec3::new(p.x, p.y, 1.0).normalize()
}

/// Distance, in the normalized image plane of the second view, between where
/// `rotation` sends `p1` and where the match `p2` actually is. Infinite if
/// the rotated direction points behind the camera.
pub fn rotation_residual(p1: &Vec2, p2: &Vec2, rotation: &Mat3) -> f64 {
    let turned = rotation.mul_vec(&Vec3::new(p1.x, p1.y, 1.0));
    if turned.z <= 1e-9 {
        return f64::INFINITY;
    }
    let dx = turned.x / turned.z - p2.x;
    let dy = turned.y / turned.z - p2.y;
    (dx * dx + dy * dy).sqrt()
}

/// The rotation that best takes the viewing directions of `points1` to those
/// of `points2`, in the least-squares sense (Kabsch). `None` for fewer than
/// two matches or directions that do not determine a rotation.
pub fn fit_rotation(points1: &[Vec2], points2: &[Vec2]) -> Option<Mat3> {
    fit_rotation_weighted(points1, points2, None)
}

/// `fit_rotation` with a weight for each match (all equal if `None`).
fn fit_rotation_weighted(
    points1: &[Vec2],
    points2: &[Vec2],
    weights: Option<&[f64]>,
) -> Option<Mat3> {
    let n = points1.len().min(points2.len());
    if n < 2 {
        return None;
    }

    // Correlation of the two sets of directions: H = sum of b1 b2^T.
    let mut h = Mat3::zeros();
    for i in 0..n {
        let weight = weights.map_or(1.0, |w| w[i]);
        if weight <= 0.0 {
            continue;
        }
        let a = direction(&points1[i]).to_array();
        let b = direction(&points2[i]).to_array();
        for row in 0..3 {
            for col in 0..3 {
                h.data[row][col] += weight * a[row] * b[col];
            }
        }
    }

    // With H = U S V^T, the rotation is V U^T, with the weakest direction
    // flipped if that product is a reflection.
    let svd = svd_3x3(&h.to_matrix3x3());
    // Two matches leave one direction of H empty; fewer independent
    // directions than that do not fix a rotation.
    if svd.s[1] <= 1e-12 * svd.s[0].max(1e-300) {
        return None;
    }
    let u = Mat3::from_matrix3x3(&svd.u);
    let v = Mat3::from_matrix3x3(&svd.v_t).transpose();
    let mut rotation = v.mul(&u.transpose());
    if rotation.determinant() < 0.0 {
        let mut v_flipped = v;
        for row in 0..3 {
            v_flipped.data[row][2] = -v_flipped.data[row][2];
        }
        rotation = v_flipped.mul(&u.transpose());
    }
    Some(rotation)
}

/// Deterministic pseudo-random index below `n`.
#[inline]
fn next_index(seed: &mut u64, n: usize) -> usize {
    *seed = seed
        .wrapping_mul(6364136223846793005)
        .wrapping_add(1442695040888963407);
    ((*seed >> 33) as usize) % n
}

fn inliers_of(points1: &[Vec2], points2: &[Vec2], rotation: &Mat3, tolerance: f64) -> Vec<usize> {
    (0..points1.len())
        .filter(|&i| rotation_residual(&points1[i], &points2[i], rotation) <= tolerance)
        .collect()
}

/// Robustly fit a rotation to matches that may include wrong ones.
///
/// Hypotheses come from pairs of matches; the one that agrees with the most
/// matches, within `tolerance` (normalized image units), is refitted to all
/// the matches that agree with it. Returns `None` when fewer than
/// `MIN_ROTATION_MATCHES` matches agree with any rotation.
pub fn fit_rotation_ransac(
    points1: &[Vec2],
    points2: &[Vec2],
    tolerance: f64,
    iterations: usize,
) -> Option<RotationFit> {
    let n = points1.len().min(points2.len());
    if n < MIN_ROTATION_MATCHES {
        return None;
    }
    let points1 = &points1[..n];
    let points2 = &points2[..n];

    // The fit to everything is the first hypothesis: with few wrong matches
    // it is already close, and it costs one small SVD.
    //
    // Each hypothesis is judged after one refit to the matches that agree
    // with it. A rotation from two matches is rough, and judged as it stands
    // it can lose to the fit to everything even when that fit is pulled off
    // by a group of matches moving together (something sliding through the
    // scene); refitted, the hypothesis that started on the still part of the
    // scene gathers all of it and wins.
    let mut best: Option<(Mat3, Vec<usize>)> = None;
    let consider = |rotation: Mat3, best: &mut Option<(Mat3, Vec<usize>)>| {
        let mut rotation = rotation;
        let mut inliers = inliers_of(points1, points2, &rotation, tolerance);
        if inliers.len() >= MIN_ROTATION_MATCHES {
            let in1: Vec<Vec2> = inliers.iter().map(|&i| points1[i]).collect();
            let in2: Vec<Vec2> = inliers.iter().map(|&i| points2[i]).collect();
            if let Some(refitted) = fit_rotation(&in1, &in2) {
                let refitted_inliers = inliers_of(points1, points2, &refitted, tolerance);
                if refitted_inliers.len() >= inliers.len() {
                    rotation = refitted;
                    inliers = refitted_inliers;
                }
            }
        }
        if best.as_ref().is_none_or(|(_, b)| inliers.len() > b.len()) {
            *best = Some((rotation, inliers));
        }
    };
    if let Some(rotation) = fit_rotation(points1, points2) {
        consider(rotation, &mut best);
    }

    // Seeded from the data, so that the same matches give the same answer.
    let mut seed: u64 = (n as u64).wrapping_mul(2654435761) ^ points2[0].x.to_bits();
    for _ in 0..iterations {
        if best.as_ref().is_some_and(|(_, b)| b.len() == n) {
            break;
        }
        let i = next_index(&mut seed, n);
        let mut j = next_index(&mut seed, n);
        if j == i {
            j = (j + 1) % n;
        }
        let pair1 = [points1[i], points1[j]];
        let pair2 = [points2[i], points2[j]];
        if let Some(rotation) = fit_rotation(&pair1, &pair2) {
            consider(rotation, &mut best);
        }
    }

    // Refit to the matches that agree, and let the set settle.
    let (mut rotation, mut inliers) = best?;
    for _ in 0..3 {
        if inliers.len() < MIN_ROTATION_MATCHES {
            return None;
        }
        let in1: Vec<Vec2> = inliers.iter().map(|&i| points1[i]).collect();
        let in2: Vec<Vec2> = inliers.iter().map(|&i| points2[i]).collect();
        let Some(refitted) = fit_rotation(&in1, &in2) else {
            break;
        };
        let refitted_inliers = inliers_of(points1, points2, &refitted, tolerance);
        if refitted_inliers.len() < inliers.len() {
            break;
        }
        let settled = refitted_inliers.len() == inliers.len();
        rotation = refitted;
        inliers = refitted_inliers;
        if settled {
            break;
        }
    }
    if inliers.len() < MIN_ROTATION_MATCHES {
        return None;
    }

    // Among the matches that agree, some agree better than others. A match
    // whose point sits beside something that moves is dragged a little by
    // it, not far enough to be thrown out but far enough, when there are
    // many of them, to tilt the answer. So the fit is finished with each
    // match weighed by how well it agrees, against the spread of the bulk:
    // those out towards the tolerance count for little.
    let in1: Vec<Vec2> = inliers.iter().map(|&i| points1[i]).collect();
    let in2: Vec<Vec2> = inliers.iter().map(|&i| points2[i]).collect();
    for _ in 0..4 {
        let residuals: Vec<f64> = in1
            .iter()
            .zip(in2.iter())
            .map(|(a, b)| rotation_residual(a, b, &rotation))
            .collect();
        let mut sorted = residuals.clone();
        order::sort(&mut sorted);
        // The typical miss; not allowed to be so small that honest matches
        // are thrown away over rounding.
        let typical = sorted[sorted.len() / 2].max(0.05 * tolerance);
        let cut = 3.0 * typical;
        let weights: Vec<f64> = residuals
            .iter()
            .map(|r| {
                let u = r / cut;
                if u < 1.0 {
                    (1.0 - u * u) * (1.0 - u * u)
                } else {
                    0.0
                }
            })
            .collect();
        if weights.iter().filter(|w| **w > 0.0).count() < MIN_ROTATION_MATCHES {
            break;
        }
        match fit_rotation_weighted(&in1, &in2, Some(&weights)) {
            Some(weighted) => rotation = weighted,
            None => break,
        }
    }
    Some(RotationFit { rotation, inliers })
}

/// Pairs of different things out of `count`, spread over all of them.
pub(crate) fn pairs(count: usize, tries: usize) -> impl Iterator<Item = (usize, usize)> {
    (0..tries)
        .map(move |k| ((k * 7 + 3) % count, (k * 13 + 5 + k / count) % count))
        .filter(|(i, j)| i != j)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Deterministic values in -1..1.
    struct Noise(u64);

    impl Noise {
        fn next(&mut self) -> f64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((self.0 >> 11) as f64 / (1u64 << 53) as f64) * 2.0 - 1.0
        }
    }

    fn rotation_about(axis: [f64; 3], angle: f64) -> Mat3 {
        let norm = (axis[0] * axis[0] + axis[1] * axis[1] + axis[2] * axis[2]).sqrt();
        let (x, y, z) = (axis[0] / norm, axis[1] / norm, axis[2] / norm);
        let (s, c) = angle.sin_cos();
        let t = 1.0 - c;
        Mat3 {
            data: [
                [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
                [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
                [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
            ],
        }
    }

    fn angle_between_deg(a: &Mat3, b: &Mat3) -> f64 {
        let r = a.transpose().mul(b);
        let trace = r.data[0][0] + r.data[1][1] + r.data[2][2];
        ((trace - 1.0) / 2.0).clamp(-1.0, 1.0).acos().to_degrees()
    }

    /// Points spread over a 60 degree view, and where a rotation sends them.
    fn turned_points(
        rotation: &Mat3,
        count: usize,
        noise_px: f64,
        seed: u64,
    ) -> (Vec<Vec2>, Vec<Vec2>) {
        let mut noise = Noise(seed);
        let focal = 554.0;
        let mut first = Vec::new();
        let mut second = Vec::new();
        while first.len() < count {
            let p = Vec2::new(0.55 * noise.next(), 0.4 * noise.next());
            let turned = rotation.mul_vec(&Vec3::new(p.x, p.y, 1.0));
            if turned.z <= 0.1 {
                continue;
            }
            first.push(p);
            second.push(Vec2::new(
                turned.x / turned.z + noise_px * noise.next() / focal,
                turned.y / turned.z + noise_px * noise.next() / focal,
            ));
        }
        (first, second)
    }

    #[test]
    fn exact_matches_give_the_exact_rotation() {
        for (axis, degrees) in [
            ([0.0, 1.0, 0.0], 5.0),
            ([1.0, 0.0, 0.0], -3.0),
            ([0.0, 0.0, 1.0], 20.0),
            ([0.3, -0.8, 0.5], 12.0),
            ([0.3, -0.8, 0.5], 0.01),
        ] {
            let truth = rotation_about(axis, f64::to_radians(degrees));
            let (first, second) = turned_points(&truth, 40, 0.0, 3);
            let fitted = fit_rotation(&first, &second).expect("a rotation");
            let error = angle_between_deg(&truth, &fitted);
            // The angle is read back through an arc cosine near 1, which
            // limits what can be told apart to about a millionth of a degree.
            assert!(
                error < 1e-5,
                "{degrees} degrees about {axis:?}: off by {error:e} degrees"
            );
            assert!((fitted.determinant() - 1.0).abs() < 1e-9);
        }
    }

    #[test]
    fn no_motion_gives_the_identity() {
        let (first, second) = turned_points(&Mat3::identity(), 30, 0.0, 9);
        let fitted = fit_rotation(&first, &second).unwrap();
        assert!(angle_between_deg(&Mat3::identity(), &fitted) < 1e-9);
    }

    #[test]
    fn half_pixel_noise_costs_a_few_hundredths_of_a_degree() {
        let truth = rotation_about([0.1, 1.0, 0.05], f64::to_radians(4.0));
        let mut worst: f64 = 0.0;
        for seed in 0..50 {
            let (first, second) = turned_points(&truth, 100, 0.5, seed);
            let fit = fit_rotation_ransac(&first, &second, 2.0 / 554.0, 30).unwrap();
            worst = worst.max(angle_between_deg(&truth, &fit.rotation));
            assert!(fit.inliers.len() >= 98);
        }
        assert!(worst < 0.05, "worst error {worst:.4} degrees");
    }

    #[test]
    fn wrong_matches_are_set_aside() {
        let truth = rotation_about([0.0, 1.0, 0.2], f64::to_radians(6.0));
        let (first, mut second) = turned_points(&truth, 100, 0.3, 21);
        // Thirty matches that went astray by 10 to 40 pixels.
        let mut noise = Noise(77);
        for match_index in 0..30 {
            let i = match_index * 3;
            second[i].x += (10.0 + 15.0 * (noise.next() + 1.0)) / 554.0 * noise.next().signum();
            second[i].y += (10.0 + 15.0 * (noise.next() + 1.0)) / 554.0 * noise.next().signum();
        }
        let fit = fit_rotation_ransac(&first, &second, 2.0 / 554.0, 40).unwrap();
        assert!(angle_between_deg(&truth, &fit.rotation) < 0.05);
        assert_eq!(fit.inliers.len(), 70);
        assert!(fit.inliers.iter().all(|i| i % 3 != 0 || *i >= 90));
    }

    #[test]
    fn too_few_matches_give_nothing() {
        let truth = rotation_about([0.0, 1.0, 0.0], 0.05);
        let (first, second) = turned_points(&truth, 5, 0.0, 1);
        assert!(fit_rotation_ransac(&first, &second, 0.01, 20).is_none());
        assert!(fit_rotation(&first[..1], &second[..1]).is_none());
    }

    #[test]
    fn travel_is_not_explained_by_a_rotation() {
        // The camera steps 10 cm sideways in front of points 1 to 4 m away:
        // near points shift far more than distant ones, which no rotation does.
        let mut noise = Noise(5);
        let mut first = Vec::new();
        let mut second = Vec::new();
        for _ in 0..100 {
            let depth = 1.0 + 1.5 * (noise.next() + 1.0);
            let p = Vec3::new(1.2 * noise.next(), 0.8 * noise.next(), depth);
            first.push(Vec2::new(p.x / p.z, p.y / p.z));
            second.push(Vec2::new((p.x - 0.10) / p.z, p.y / p.z));
        }
        let agreeing = fit_rotation_ransac(&first, &second, 1.5 / 554.0, 40)
            .map(|fit| fit.inliers.len())
            .unwrap_or(0);
        assert!(
            agreeing < 60,
            "{agreeing} of 100 matches fit a pure rotation"
        );
    }

    #[test]
    fn the_residual_measures_distance_in_the_image() {
        let p = Vec2::new(0.1, -0.2);
        assert!(rotation_residual(&p, &p, &Mat3::identity()) < 1e-12);
        let moved = Vec2::new(0.1 + 0.003, -0.2 + 0.004);
        assert!((rotation_residual(&p, &moved, &Mat3::identity()) - 0.005).abs() < 1e-12);
        // Turned to face backwards: no meaningful image position.
        let about_face = rotation_about([0.0, 1.0, 0.0], std::f64::consts::PI);
        assert!(rotation_residual(&p, &p, &about_face).is_infinite());
    }

    #[test]
    fn a_group_moving_together_does_not_pull_the_fit() {
        // A fifth of the matches slide sideways together by a pixel or two
        // more than the tolerance: close enough to drag a fit to everything
        // along, too far to belong.
        let truth =
            crate::tracker::essential_pure::rotation_from_vector(&Vec3::new(0.01, -0.03, 0.005));
        let mut rng = 11u64;
        let mut uniform = || {
            rng = rng
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((rng >> 11) as f64 / (1u64 << 53) as f64) * 2.0 - 1.0
        };
        let pixel = 1.0 / 300.0;
        let mut points1 = Vec::new();
        let mut points2 = Vec::new();
        for i in 0..150 {
            let p = Vec2::new(0.6 * uniform(), 0.45 * uniform());
            let ray = truth.mul_vec(&Vec3::new(p.x, p.y, 1.0));
            let mut q = Vec2::new(ray.x / ray.z, ray.y / ray.z);
            q.x += 0.3 * pixel * uniform();
            q.y += 0.3 * pixel * uniform();
            if i % 5 == 0 {
                q.x += 3.0 * pixel;
            }
            points1.push(p);
            points2.push(q);
        }
        let fit = fit_rotation_ransac(&points1, &points2, 1.5 * pixel, 30).expect("a fit");
        let off =
            crate::tracker::gyro::rotation_vector(&fit.rotation.mul(&truth.transpose())).norm();
        assert!(
            off < 0.2 * pixel,
            "pulled {:.2} px off by the moving group",
            off / pixel
        );
        assert_eq!(fit.inliers.len(), 120);
        assert!(fit.inliers.iter().all(|i| i % 5 != 0));
    }

    #[test]
    fn matches_dragged_a_little_count_for_little() {
        // A third of the matches are pulled sideways by a pixel: inside the
        // tolerance, so they stay, but they must not tilt the answer much.
        let truth = rotation_about([0.2, 1.0, 0.1], 0.02);
        let (points1, mut points2) = turned_points(&truth, 150, 0.2, 5);
        let pixel = 1.0 / 554.0;
        for i in (0..150).step_by(3) {
            points2[i].x += 1.0 * pixel;
        }
        let fit = fit_rotation_ransac(&points1, &points2, 1.5 * pixel, 30).expect("a fit");
        let off_px = angle_between_deg(&fit.rotation, &truth).to_radians() / pixel;
        // Unweighted, the pull would be a third of a pixel.
        assert!(off_px < 0.17, "pulled {off_px:.2} px off");
    }
}
