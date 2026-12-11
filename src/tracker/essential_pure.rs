//! Pure-Rust Essential Matrix estimation for WASM compatibility.
//!
//! This module provides Essential matrix computation using only pure-Rust types
//! (Vec2, Vec3, Mat3 from linalg) to avoid nalgebra's WASM type mismatch issues.

use super::linalg::{self, EssentialSolution, Mat3, Vec2, Vec3};

/// Compute Hartley normalization transform for a set of 2D points.
///
/// Translates points so centroid is at origin, scales so mean distance from origin is sqrt(2).
/// Returns the normalized points and the 3x3 normalization matrix T.
fn hartley_normalize(points: &[Vec2]) -> (Vec<Vec2>, Mat3) {
    let n = points.len() as f64;
    if n < 1.0 {
        return (points.to_vec(), Mat3::identity());
    }

    // Compute centroid
    let mut cx = 0.0;
    let mut cy = 0.0;
    for p in points {
        cx += p.x;
        cy += p.y;
    }
    cx /= n;
    cy /= n;

    // Compute mean distance from centroid
    let mut mean_dist = 0.0;
    for p in points {
        let dx = p.x - cx;
        let dy = p.y - cy;
        mean_dist += (dx * dx + dy * dy).sqrt();
    }
    mean_dist /= n;

    // Scale so mean distance = sqrt(2)
    let scale = if mean_dist > 1e-12 {
        std::f64::consts::SQRT_2 / mean_dist
    } else {
        1.0
    };

    // Build normalization matrix: T = [[s, 0, -s*cx], [0, s, -s*cy], [0, 0, 1]]
    let t = Mat3::new(
        scale,
        0.0,
        -scale * cx,
        0.0,
        scale,
        -scale * cy,
        0.0,
        0.0,
        1.0,
    );

    // Apply normalization
    let normalized: Vec<Vec2> = points
        .iter()
        .map(|p| Vec2::new(scale * (p.x - cx), scale * (p.y - cy)))
        .collect();

    (normalized, t)
}

/// Compute the Essential matrix from point correspondences using the 8-point algorithm.
///
/// # Arguments
/// * `points1` - Points in first image (normalized camera coordinates)
/// * `points2` - Corresponding points in second image (normalized camera coordinates)
///
/// # Returns
/// The Essential matrix E such that x2ᵀ E x1 = 0 (unit Frobenius norm), or
/// `None` if the points do not determine it uniquely (fewer than 8 points, or
/// a degenerate configuration such as coplanar points or zero camera motion).
pub fn compute_essential_matrix(points1: &[Vec2], points2: &[Vec2]) -> Option<Mat3> {
    if points1.len() < 8 || points1.len() != points2.len() {
        return None;
    }

    let n = points1.len();

    // Hartley normalization: translate points to centroid, scale so mean distance = sqrt(2)
    let (norm_p1, t1) = hartley_normalize(points1);
    let (norm_p2, t2) = hartley_normalize(points2);

    // Build the constraint matrix A where each row is:
    // [x2*x1, x2*y1, x2, y2*x1, y2*y1, y2, x1, y1, 1]
    // We compute A^T A = Σ (row_i^T * row_i) directly
    let mut ata_data = [[0.0f64; 9]; 9];

    for i in 0..n {
        let x1 = norm_p1[i].x;
        let y1 = norm_p1[i].y;
        let x2 = norm_p2[i].x;
        let y2 = norm_p2[i].y;

        let row = [x2 * x1, x2 * y1, x2, y2 * x1, y2 * y1, y2, x1, y1, 1.0];

        // Accumulate outer product: A^T A += row^T * row
        for j in 0..9 {
            for k in 0..9 {
                ata_data[j][k] += row[j] * row[k];
            }
        }
    }

    // The solution is the null vector of A: the eigenvector of A^T A with the
    // smallest eigenvalue.
    let (eigenvalues, eigenvectors) = linalg::jacobi_eigen_symmetric(&ata_data);
    let largest = eigenvalues[8];
    if !largest.is_finite() || largest <= 0.0 {
        return None;
    }
    // If a second eigenvalue also vanishes, A has a null space of dimension
    // two or more and the linear solution is not unique: the configuration is
    // degenerate for the 8-point algorithm (all points on a plane, a critical
    // surface, or no camera motion at all). Any vector of that null space
    // would "fit", so report failure instead of returning an arbitrary one.
    if eigenvalues[1] <= 1e-10 * largest {
        return None;
    }
    let f = eigenvectors[0];

    // Reshape to 3x3 matrix (row-major order)
    let e_raw = Mat3::new(f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7], f[8]);

    // Undo the Hartley normalisation first: E = T2^T * E_hat * T1.
    //
    // The Essential-matrix constraints (two equal singular values, one zero)
    // only hold in calibrated coordinates. In Hartley-normalised coordinates
    // the matrix is a general fundamental matrix whose two non-zero singular
    // values differ, so equalising them there (as an earlier version did)
    // moves the estimate away from the true solution even on perfect data.
    let e_denorm = t2.transpose().mul(&e_raw).mul(&t1);

    project_to_essential(&e_denorm)
}

/// Project a 3x3 matrix onto the set of Essential matrices.
///
/// Returns the closest matrix (in Frobenius norm) whose singular values are
/// `(s, s, 0)`, scaled to unit Frobenius norm. Returns `None` if the input has
/// rank below 2, for which the projection is not defined.
pub fn project_to_essential(m: &Mat3) -> Option<Mat3> {
    let svd = linalg::svd_3x3(&m.to_matrix3x3());
    let (s0, s1) = (svd.s[0], svd.s[1]);
    if !s0.is_finite() || s0 <= 0.0 || s1 <= 1e-12 * s0 {
        return None;
    }

    // U * diag(s, s, 0) * V^T with s chosen so that ||E||_F = 1.
    let s = std::f64::consts::FRAC_1_SQRT_2;
    let (u, v_t) = (&svd.u.data, &svd.v_t.data);
    let mut e = [[0.0f64; 3]; 3];
    for (i, row) in e.iter_mut().enumerate() {
        for (j, value) in row.iter_mut().enumerate() {
            *value = s * (u[i][0] * v_t[0][j] + u[i][1] * v_t[1][j]);
        }
    }
    Some(Mat3 { data: e })
}

/// Decompose Essential matrix into 4 possible (R, t) solutions.
pub fn decompose_essential(e: &Mat3) -> [EssentialSolution; 4] {
    let svd_result = linalg::svd_3x3(&e.to_matrix3x3());
    let mut u = Mat3::from_matrix3x3(&svd_result.u);
    let mut v_t = Mat3::from_matrix3x3(&svd_result.v_t);

    // Ensure U and V are proper rotations (det = +1).
    // If det < 0, negate last column of U / last row of V^T.
    // This avoids producing rotoreflections (det(R) = -1) from R = U*W*V^T.
    if u.determinant() < 0.0 {
        for i in 0..3 {
            u.data[i][2] = -u.data[i][2];
        }
    }
    if v_t.determinant() < 0.0 {
        for j in 0..3 {
            v_t.data[2][j] = -v_t.data[2][j];
        }
    }

    // W matrix (90 degree rotation)
    let w = Mat3::new(0.0, -1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0);
    let w_t = w.transpose();

    // Two possible rotations: R1 = U * W * V^T, R2 = U * W^T * V^T
    let uw = u.mul(&w);
    let r1 = uw.mul(&v_t);

    let uwt = u.mul(&w_t);
    let r2 = uwt.mul(&v_t);

    // Translation is ±u3 (third column of U)
    let t = Vec3::new(u.data[0][2], u.data[1][2], u.data[2][2]).normalize();

    [
        EssentialSolution {
            rotation: r1,
            translation: t,
        },
        EssentialSolution {
            rotation: r1,
            translation: t.neg(),
        },
        EssentialSolution {
            rotation: r2,
            translation: t,
        },
        EssentialSolution {
            rotation: r2,
            translation: t.neg(),
        },
    ]
}

/// Rays closer to parallel than this (sine of the angle between them) carry
/// no usable depth information: with image noise, the sign of the
/// triangulated depth is random. Roughly half a pixel at a 60° field of view.
const MIN_TRIANGULATION_SIN: f64 = 1e-3;

/// How a set of correspondences supports one `(R, t)` candidate.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PoseSupport {
    /// Points that triangulate in front of both cameras.
    pub in_front: usize,
    /// Points whose two rays are (nearly) parallel and point the same way.
    ///
    /// They are consistent with the candidate's rotation but say nothing
    /// about its translation. A pose supported only by such points has an
    /// unobservable translation (pure rotation, or no motion at all).
    pub at_infinity: usize,
}

impl PoseSupport {
    /// Number of points consistent with the candidate.
    pub fn total(&self) -> usize {
        self.in_front + self.at_infinity
    }
}

/// Choose the correct (R, t) solution by checking which one puts the points
/// in front of both cameras.
///
/// Returns `None` when no solution is supported by a minimum number of
/// points (inconsistent input).
///
/// Note that when the camera has not translated, `(R, t)` and `(R, -t)` are
/// equally supported; the rotation of the returned solution is still correct
/// but its translation direction is meaningless. Use
/// [`choose_valid_pose_with_support`] to tell these cases apart.
pub fn choose_valid_pose(
    solutions: &[EssentialSolution; 4],
    points1: &[Vec2],
    points2: &[Vec2],
) -> Option<EssentialSolution> {
    choose_valid_pose_with_support(solutions, points1, points2).map(|(solution, _)| solution)
}

/// Like [`choose_valid_pose`], additionally reporting how the points support
/// the chosen solution.
///
/// `support.in_front` counts the points that actually constrain the
/// translation direction. If it is (close to) zero, only the rotation of the
/// result should be trusted.
pub fn choose_valid_pose_with_support(
    solutions: &[EssentialSolution; 4],
    points1: &[Vec2],
    points2: &[Vec2],
) -> Option<(EssentialSolution, PoseSupport)> {
    let mut best: Option<(usize, PoseSupport)> = None;

    for (idx, sol) in solutions.iter().enumerate() {
        let support = pose_support(points1, points2, &sol.rotation, &sol.translation);
        let better = match &best {
            None => true,
            Some((_, current)) => {
                support.total() > current.total()
                    || (support.total() == current.total() && support.in_front > current.in_front)
            }
        };
        if better {
            best = Some((idx, support));
        }
    }

    let (idx, support) = best?;

    // Require a minimum number of consistent points
    let min_positive = 8.min(points1.len() / 4).max(1);
    if support.total() < min_positive {
        return None;
    }

    Some((solutions[idx].clone(), support))
}

/// Count the points consistent with a pose candidate (`x2 ~ R * x1 + t`).
///
/// Depths along both rays come from the closed-form two-ray (midpoint)
/// solution: minimise `|d1 * R*f1 + t - d2 * f2|` over the depths `d1, d2`.
pub(crate) fn pose_support(points1: &[Vec2], points2: &[Vec2], r: &Mat3, t: &Vec3) -> PoseSupport {
    let mut support = PoseSupport::default();

    for (p1, p2) in points1.iter().zip(points2.iter()) {
        // Ray of the first camera, rotated into the second camera's frame.
        let a = r.mul_vec(&Vec3::new(p1.x, p1.y, 1.0));
        let b = Vec3::new(p2.x, p2.y, 1.0);

        let aa = a.dot(&a);
        let bb = b.dot(&b);
        let ab = a.dot(&b);

        // det / (aa * bb) is sin^2 of the angle between the rays.
        let det = aa * bb - ab * ab;
        if det <= MIN_TRIANGULATION_SIN * MIN_TRIANGULATION_SIN * aa * bb {
            if ab > 0.0 {
                support.at_infinity += 1;
            }
            continue;
        }

        let at = a.dot(t);
        let bt = b.dot(t);
        let depth1 = (ab * bt - bb * at) / det;
        let depth2 = (aa * bt - ab * at) / det;

        if depth1 > 0.0 && depth2 > 0.0 {
            support.in_front += 1;
        }
    }

    support
}

/// Inverse depth of each correspondence in the first camera, in units of
/// `1 / |t|`, for the relative pose `x2 = R * x1 + t`.
///
/// Returns `(index, inverse_depth)` for every point whose depth is observable
/// (points in the direction of the translation itself are skipped).
///
/// Inverse depth is used rather than depth because it stays well-behaved for
/// distant points: a point at infinity has inverse depth 0, and image noise
/// perturbs it symmetrically around the true value, so statistics such as the
/// median are not biased towards the near points that happen to show
/// parallax. Small negative values are therefore expected for far points and
/// are deliberately not filtered out.
pub fn inverse_depths(points1: &[Vec2], points2: &[Vec2], r: &Mat3, t: &Vec3) -> Vec<(usize, f64)> {
    let mut out = Vec::with_capacity(points1.len());
    let t_norm_sq = t.dot(t);

    for (i, (p1, p2)) in points1.iter().zip(points2.iter()).enumerate() {
        let a = r.mul_vec(&Vec3::new(p1.x, p1.y, 1.0));
        let b = Vec3::new(p2.x, p2.y, 1.0);

        // From d2 * b = d1 * a + t:  b x a + rho * (b x t) = 0, rho = 1 / d1.
        let b_cross_t = b.cross(t);
        let denom = b_cross_t.dot(&b_cross_t);
        if denom <= 1e-8 * b.dot(&b) * t_norm_sq {
            continue; // ray points along the translation: depth unobservable
        }
        let rho = -b.cross(&a).dot(&b_cross_t) / denom;
        if rho.is_finite() {
            out.push((i, rho));
        }
    }

    out
}

/// **Squared** Sampson distance of a correspondence to the epipolar geometry
/// described by `e` (first-order approximation of the squared geometric
/// error, in squared units of the point coordinates).
///
/// Compare against the square of a distance threshold.
pub fn sampson_distance(p1: &Vec2, p2: &Vec2, e: &Mat3) -> f64 {
    let x1 = [p1.x, p1.y, 1.0];
    let x2 = [p2.x, p2.y, 1.0];

    // ex1 = E * x1
    let ex1 = [
        e.data[0][0] * x1[0] + e.data[0][1] * x1[1] + e.data[0][2] * x1[2],
        e.data[1][0] * x1[0] + e.data[1][1] * x1[1] + e.data[1][2] * x1[2],
        e.data[2][0] * x1[0] + e.data[2][1] * x1[1] + e.data[2][2] * x1[2],
    ];

    // etx2 = E^T * x2
    let etx2 = [
        e.data[0][0] * x2[0] + e.data[1][0] * x2[1] + e.data[2][0] * x2[2],
        e.data[0][1] * x2[0] + e.data[1][1] * x2[1] + e.data[2][1] * x2[2],
        e.data[0][2] * x2[0] + e.data[1][2] * x2[1] + e.data[2][2] * x2[2],
    ];

    let x2_e_x1 = linalg::vec3::dot(&x2, &ex1);
    let denom = ex1[0] * ex1[0] + ex1[1] * ex1[1] + etx2[0] * etx2[0] + etx2[1] * etx2[1];

    if denom < 1e-10 {
        return f64::MAX;
    }

    let result = (x2_e_x1 * x2_e_x1) / denom;
    if !result.is_finite() {
        return f64::MAX;
    }
    result
}

/// Simple deterministic RNG for WASM compatibility.
#[inline]
fn next_random(seed: &mut u64, n: usize) -> usize {
    *seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
    ((*seed >> 33) as usize) % n
}

/// RANSAC never stops before this many hypotheses, however good the first
/// ones look: a minimal sample of noisy points gives a noisy model, and a
/// handful of extra tries makes the starting point for refinement reliable.
pub(crate) const MIN_RANSAC_ITERATIONS: usize = 8;

/// MSAC cost of a model: squared Sampson distances summed over all
/// correspondences, each truncated at `threshold_sq`.
///
/// Unlike a bare inlier count, this ranks models that have the same inliers
/// by how well they fit them. Returns `(cost, inlier_count)`, or `None` as
/// soon as the running cost reaches `abort_above` (the model cannot beat the
/// current best, so the rest of the evaluation is skipped).
pub(crate) fn msac_cost(
    e: &Mat3,
    points1: &[Vec2],
    points2: &[Vec2],
    threshold_sq: f64,
    abort_above: f64,
) -> Option<(f64, usize)> {
    let mut cost = 0.0;
    let mut inliers = 0;

    for (p1, p2) in points1.iter().zip(points2.iter()) {
        let d2 = sampson_distance(p1, p2, e);
        if d2 < threshold_sq {
            cost += d2;
            inliers += 1;
        } else {
            cost += threshold_sq;
        }
        if cost >= abort_above {
            return None;
        }
    }

    Some((cost, inliers))
}

/// Number of random samples needed to draw at least one all-inlier sample
/// with the given confidence.
pub(crate) fn required_iterations(inlier_ratio: f64, sample_size: i32, confidence: f64) -> usize {
    let all_inliers = inlier_ratio.clamp(0.0, 1.0).powi(sample_size);
    if all_inliers >= 1.0 - 1e-12 {
        return 1;
    }
    if all_inliers <= 1e-12 {
        return usize::MAX;
    }
    let confidence = confidence.clamp(0.5, 0.999_999);
    let n = (1.0 - confidence).ln() / (1.0 - all_inliers).ln();
    // `as` saturates for huge values.
    n.ceil().max(1.0) as usize
}

/// Improve a RANSAC result using all of its inliers.
///
/// Each candidate replaces the current model only if it lowers the MSAC cost
/// over *all* correspondences, so the result is never worse than the input.
///
/// `linear_refit` additionally tries the 8-point least-squares solution on
/// the inliers. That is appropriate after 8-point RANSAC, but must stay off
/// for the 5-point path: the linear solution is degenerate for planar scenes
/// (floors, walls), which the 5-point solver handles correctly.
pub(crate) fn polish_on_inliers(
    e: Mat3,
    points1: &[Vec2],
    points2: &[Vec2],
    threshold_sq: f64,
    linear_refit: bool,
) -> Mat3 {
    let mut best = e;
    let mut best_cost = match msac_cost(&best, points1, points2, threshold_sq, f64::INFINITY) {
        Some((cost, _)) => cost,
        None => return e,
    };

    // A second round lets points that became inliers after the first
    // refinement take part.
    for _round in 0..2 {
        let mut in1 = Vec::with_capacity(points1.len());
        let mut in2 = Vec::with_capacity(points1.len());
        for (p1, p2) in points1.iter().zip(points2.iter()) {
            if sampson_distance(p1, p2, &best) < threshold_sq {
                in1.push(*p1);
                in2.push(*p2);
            }
        }
        if in1.len() < 6 {
            break;
        }

        let mut candidates = [None, None];
        candidates[0] = Some(refine_essential(&best, &in1, &in2));
        if linear_refit && in1.len() >= 8 {
            candidates[1] = compute_essential_matrix(&in1, &in2)
                .map(|linear| refine_essential(&linear, &in1, &in2));
        }

        let mut improved = false;
        for candidate in candidates.iter().flatten() {
            if let Some((cost, _)) = msac_cost(candidate, points1, points2, threshold_sq, best_cost)
            {
                if cost < best_cost {
                    best = *candidate;
                    best_cost = cost;
                    improved = true;
                }
            }
        }
        if !improved {
            break;
        }
    }

    best
}

/// RANSAC for robust Essential matrix estimation with the 8-point algorithm.
///
/// # Arguments
/// * `points1`, `points2` - Corresponding points in normalized camera coordinates
/// * `threshold` - Inlier threshold: maximum Sampson distance, in the same
///   (normalized) units as the points. For a threshold in pixels divide by the
///   focal length, e.g. `1.0 / fx`.
/// * `max_iterations` - Upper bound on the number of hypotheses
/// * `confidence` - Sampling stops early once an all-inlier sample has been
///   drawn with this probability (e.g. 0.99)
///
/// # Returns
/// The Essential matrix, refined on its inliers, and the inlier mask.
///
/// The 8-point algorithm is degenerate when all points lie on a plane; prefer
/// [`super::five_point::compute_essential_5pt_ransac`] for general scenes.
pub fn compute_essential_ransac(
    points1: &[Vec2],
    points2: &[Vec2],
    threshold: f64,
    max_iterations: usize,
    confidence: f64,
) -> Option<(Mat3, Vec<bool>)> {
    if points1.len() < 8 || points1.len() != points2.len() {
        return None;
    }

    let n = points1.len();
    let threshold_sq = threshold * threshold;

    let mut best_e: Option<Mat3> = None;
    let mut best_cost = f64::INFINITY;

    // Pre-allocate reusable buffers
    let mut sample_indices = Vec::with_capacity(8);
    let mut sample1 = Vec::with_capacity(8);
    let mut sample2 = Vec::with_capacity(8);

    // Derive seed from input data for varied RANSAC sampling across different inputs
    let mut seed: u64 = (n as u64).wrapping_mul(2654435761) ^ points1[0].x.to_bits();

    let mut iteration_limit = max_iterations;
    let mut iteration = 0;
    while iteration < iteration_limit {
        iteration += 1;

        // Sample 8 distinct random points
        sample_indices.clear();
        while sample_indices.len() < 8 {
            let idx = next_random(&mut seed, n);
            if !sample_indices.contains(&idx) {
                sample_indices.push(idx);
            }
        }

        sample1.clear();
        sample2.clear();
        for &i in &sample_indices {
            sample1.push(points1[i]);
            sample2.push(points2[i]);
        }

        if let Some(e) = compute_essential_matrix(&sample1, &sample2) {
            if let Some((cost, inliers)) = msac_cost(&e, points1, points2, threshold_sq, best_cost)
            {
                if cost < best_cost {
                    best_cost = cost;
                    best_e = Some(e);

                    let needed = required_iterations(inliers as f64 / n as f64, 8, confidence);
                    iteration_limit = max_iterations.min(needed.max(MIN_RANSAC_ITERATIONS));
                }
            }
        }
    }

    let e = polish_on_inliers(best_e?, points1, points2, threshold_sq, true);

    let inliers = points1
        .iter()
        .zip(points2.iter())
        .map(|(p1, p2)| sampson_distance(p1, p2, &e) < threshold_sq)
        .collect();

    Some((e, inliers))
}

// ==================== Nonlinear refinement ====================

/// Cross-product matrix `[v]x`.
fn skew_matrix(v: &Vec3) -> Mat3 {
    Mat3::new(0.0, -v.z, v.y, v.z, 0.0, -v.x, -v.y, v.x, 0.0)
}

/// Rotation matrix for a rotation vector (axis * angle), by Rodrigues' formula.
pub fn rotation_from_vector(w: &Vec3) -> Mat3 {
    let theta = w.norm();
    let k = skew_matrix(w);
    let k2 = k.mul(&k);

    // sin(θ)/θ and (1 - cos θ)/θ², with series near zero.
    let (a, b) = if theta < 1e-6 {
        (1.0 - theta * theta / 6.0, 0.5 - theta * theta / 24.0)
    } else {
        (theta.sin() / theta, (1.0 - theta.cos()) / (theta * theta))
    };

    let mut r = Mat3::identity();
    for i in 0..3 {
        for j in 0..3 {
            r.data[i][j] += a * k.data[i][j] + b * k2.data[i][j];
        }
    }
    r
}

/// Two unit vectors spanning the plane orthogonal to the unit vector `t`.
fn tangent_basis(t: &Vec3) -> (Vec3, Vec3) {
    // Start from the coordinate axis least aligned with t.
    let axis = if t.x.abs() <= t.y.abs() && t.x.abs() <= t.z.abs() {
        Vec3::new(1.0, 0.0, 0.0)
    } else if t.y.abs() <= t.z.abs() {
        Vec3::new(0.0, 1.0, 0.0)
    } else {
        Vec3::new(0.0, 0.0, 1.0)
    };
    let b1 = axis.sub(&t.scale(axis.dot(t))).normalize();
    let b2 = t.cross(&b1);
    (b1, b2)
}

/// Apply a 5-parameter update to a relative pose: a rotation vector for `R`
/// and a step in the tangent plane of the unit sphere for `t`.
fn apply_pose_update(r: &Mat3, t: &Vec3, basis: &(Vec3, Vec3), delta: &[f64; 5]) -> (Mat3, Vec3) {
    let r_new = rotation_from_vector(&Vec3::new(delta[0], delta[1], delta[2])).mul(r);
    let t_new = t
        .add(&basis.0.scale(delta[3]))
        .add(&basis.1.scale(delta[4]))
        .normalize();
    (r_new, t_new)
}

/// Signed Sampson distances of all correspondences for the pose `(R, t)`;
/// returns their sum of squares.
fn sampson_residuals(
    r: &Mat3,
    t: &Vec3,
    points1: &[Vec2],
    points2: &[Vec2],
    out: &mut [f64],
) -> f64 {
    let e = skew_matrix(t).mul(r);
    let mut cost = 0.0;

    for (i, (p1, p2)) in points1.iter().zip(points2.iter()).enumerate() {
        let ex1 = e.mul_vec(&Vec3::new(p1.x, p1.y, 1.0));
        let x2 = Vec3::new(p2.x, p2.y, 1.0);
        // E^T * x2
        let etx2_x = e.data[0][0] * x2.x + e.data[1][0] * x2.y + e.data[2][0] * x2.z;
        let etx2_y = e.data[0][1] * x2.x + e.data[1][1] * x2.y + e.data[2][1] * x2.z;

        let denom = ex1.x * ex1.x + ex1.y * ex1.y + etx2_x * etx2_x + etx2_y * etx2_y;
        let residual = if denom > 1e-300 {
            x2.dot(&ex1) / denom.sqrt()
        } else {
            0.0
        };

        out[i] = residual;
        cost += residual * residual;
    }

    cost
}

/// Solve a 5x5 linear system by Gaussian elimination with partial pivoting.
#[allow(clippy::needless_range_loop)]
fn solve_5x5(a: &[[f64; 5]; 5], b: &[f64; 5]) -> Option<[f64; 5]> {
    let mut m = *a;
    let mut rhs = *b;

    for col in 0..5 {
        let mut pivot_row = col;
        for row in (col + 1)..5 {
            if m[row][col].abs() > m[pivot_row][col].abs() {
                pivot_row = row;
            }
        }
        let pivot = m[pivot_row][col].abs();
        if pivot.is_nan() || pivot <= 1e-300 {
            return None;
        }
        m.swap(col, pivot_row);
        rhs.swap(col, pivot_row);

        for row in (col + 1)..5 {
            let factor = m[row][col] / m[col][col];
            for k in col..5 {
                m[row][k] -= factor * m[col][k];
            }
            rhs[row] -= factor * rhs[col];
        }
    }

    let mut x = [0.0f64; 5];
    for i in (0..5).rev() {
        let mut sum = rhs[i];
        for k in (i + 1)..5 {
            sum -= m[i][k] * x[k];
        }
        x[i] = sum / m[i][i];
    }
    if x.iter().all(|v| v.is_finite()) {
        Some(x)
    } else {
        None
    }
}

/// Refine an Essential matrix by minimising the Sampson error over the given
/// correspondences (pass the inliers only).
///
/// The optimisation runs directly on the relative pose `(R, t)` — three
/// rotation parameters plus two for the direction of `t` — so the result is
/// always a valid Essential matrix. It uses Levenberg-Marquardt, and never
/// returns a matrix with a higher error than the input.
///
/// Unlike a linear 8-point refit, this stays well-behaved for planar scenes.
/// With fewer than six points the input is returned unchanged.
#[allow(clippy::needless_range_loop)]
pub fn refine_essential(e: &Mat3, points1: &[Vec2], points2: &[Vec2]) -> Mat3 {
    let n = points1.len().min(points2.len());
    if n < 6 {
        return *e;
    }
    let (points1, points2) = (&points1[..n], &points2[..n]);

    // All four (R, t) decompositions describe the same E; any of them is a
    // valid starting point for refining E itself.
    let start = &decompose_essential(e)[0];
    let mut r = start.rotation;
    let mut t = start.translation;
    let t_norm = t.norm();
    if t_norm.is_nan() || t_norm <= 0.5 {
        return *e;
    }

    const STEP: f64 = 1e-6; // forward-difference step for the Jacobian

    let mut residuals = vec![0.0f64; n];
    let mut trial = vec![0.0f64; n];
    let mut jacobian = vec![[0.0f64; 5]; n];

    let mut cost = sampson_residuals(&r, &t, points1, points2, &mut residuals);
    let initial_cost = cost;
    let mut lambda = 1e-3;

    for _iteration in 0..10 {
        if cost <= 0.0 {
            break;
        }
        let basis = tangent_basis(&t);

        // Numerical Jacobian of the residuals w.r.t. the 5 pose parameters.
        for k in 0..5 {
            let mut delta = [0.0f64; 5];
            delta[k] = STEP;
            let (rk, tk) = apply_pose_update(&r, &t, &basis, &delta);
            sampson_residuals(&rk, &tk, points1, points2, &mut trial);
            for i in 0..n {
                jacobian[i][k] = (trial[i] - residuals[i]) / STEP;
            }
        }

        let mut jtj = [[0.0f64; 5]; 5];
        let mut jtr = [0.0f64; 5];
        for i in 0..n {
            for a in 0..5 {
                jtr[a] += jacobian[i][a] * residuals[i];
                for b in a..5 {
                    jtj[a][b] += jacobian[i][a] * jacobian[i][b];
                }
            }
        }
        for a in 0..5 {
            for b in 0..a {
                jtj[a][b] = jtj[b][a];
            }
        }

        // Levenberg-Marquardt: raise the damping until a step lowers the cost.
        let mut accepted = false;
        let mut converged = false;
        for _attempt in 0..6 {
            let mut damped = jtj;
            for k in 0..5 {
                // The absolute term keeps the system solvable when the
                // translation is unobservable (pure rotation).
                damped[k][k] += lambda * (jtj[k][k] + 1e-9);
            }
            let rhs = [-jtr[0], -jtr[1], -jtr[2], -jtr[3], -jtr[4]];

            if let Some(delta) = solve_5x5(&damped, &rhs) {
                let (r_new, t_new) = apply_pose_update(&r, &t, &basis, &delta);
                let new_cost = sampson_residuals(&r_new, &t_new, points1, points2, &mut trial);
                if new_cost < cost {
                    converged = (cost - new_cost) <= 1e-12 * cost;
                    r = r_new;
                    t = t_new;
                    cost = new_cost;
                    std::mem::swap(&mut residuals, &mut trial);
                    lambda = (lambda * 0.1).max(1e-9);
                    accepted = true;
                    break;
                }
            }
            lambda *= 10.0;
        }

        if !accepted || converged {
            break;
        }
    }

    if cost < initial_cost {
        // [t]x R with unit t has Frobenius norm sqrt(2); keep the unit-norm convention.
        skew_matrix(&t)
            .mul(&r)
            .scale(std::f64::consts::FRAC_1_SQRT_2)
    } else {
        *e
    }
}

// Re-export triangulation functions from the canonical module
pub use super::triangulation::{triangulate_point, triangulate_valid_points};

/// Compute parallax angle between two rays.
pub fn compute_parallax(p1: &Vec2, p2: &Vec2, r: &Mat3) -> f64 {
    // Ray in camera 1
    let ray1 = Vec3::new(p1.x, p1.y, 1.0).normalize();

    // Ray in camera 2, transformed to camera 1 frame
    let ray2_cam2 = Vec3::new(p2.x, p2.y, 1.0).normalize();

    // r^T * ray2_cam2
    let ray2 = Vec3::new(
        r.data[0][0] * ray2_cam2.x + r.data[1][0] * ray2_cam2.y + r.data[2][0] * ray2_cam2.z,
        r.data[0][1] * ray2_cam2.x + r.data[1][1] * ray2_cam2.y + r.data[2][1] * ray2_cam2.z,
        r.data[0][2] * ray2_cam2.x + r.data[1][2] * ray2_cam2.y + r.data[2][2] * ray2_cam2.z,
    );

    let cos_angle = ray1.dot(&ray2).clamp(-1.0, 1.0);
    cos_angle.acos() * 180.0 / std::f64::consts::PI
}

// ---------------------------------------------------------------------------
// Travel when the rotation is already known (from a gyroscope)
// ---------------------------------------------------------------------------

/// Fewest matches from which a direction of travel is estimated.
const MIN_TRAVEL_MATCHES: usize = 8;

/// The direction a camera travelled between two views whose relative
/// rotation is known, from matches that may include wrong ones.
///
/// With the rotation `r` (first-view coordinates to second-view coordinates)
/// given, each match constrains the direction of travel `t` to a plane:
/// `t . (b x a) = 0`, where `a` is the first view's ray turned into the
/// second view and `b` the second view's ray. Two matches fix `t`. Pairs of
/// matches are tried, the direction that agrees with the most matches
/// (Sampson distance within `threshold`, in normalized image units) is
/// refitted to all of them.
///
/// Returns the unit direction, oriented so that points lie in front of both
/// cameras, the matches that agree with it, and how those matches support
/// it. Its length cannot be known from two views. When the camera has not
/// travelled, every direction fits equally well and the one returned means
/// nothing: compare with a rotation-only fit before trusting it.
pub fn travel_given_rotation(
    points1: &[Vec2],
    points2: &[Vec2],
    r: &Mat3,
    threshold: f64,
    iterations: usize,
) -> Option<(Vec3, Vec<usize>, PoseSupport)> {
    let n = points1.len().min(points2.len());
    if n < MIN_TRAVEL_MATCHES {
        return None;
    }
    let (points1, points2) = (&points1[..n], &points2[..n]);
    let threshold_sq = threshold * threshold;

    // For each match, the normal of the plane its two rays span.
    let normals: Vec<Vec3> = points1
        .iter()
        .zip(points2.iter())
        .map(|(p1, p2)| {
            let a = r.mul_vec(&Vec3::new(p1.x, p1.y, 1.0)).normalize();
            let b = Vec3::new(p2.x, p2.y, 1.0).normalize();
            b.cross(&a)
        })
        .collect();

    let inliers_of = |t: &Vec3| -> (f64, Vec<usize>) {
        let e = skew_matrix(t).mul(r);
        let mut cost = 0.0;
        let mut inliers = Vec::with_capacity(n);
        for i in 0..n {
            let d = sampson_distance(&points1[i], &points2[i], &e);
            if d <= threshold_sq {
                inliers.push(i);
                cost += d;
            } else {
                cost += threshold_sq;
            }
        }
        (cost, inliers)
    };

    // The direction perpendicular, as nearly as possible, to all the normals
    // of a set of matches.
    let fit = |indices: &[usize]| -> Option<Vec3> {
        let mut m = [[0.0f64; 3]; 3];
        for &i in indices {
            let v = normals[i].to_array();
            for row in 0..3 {
                for col in 0..3 {
                    m[row][col] += v[row] * v[col];
                }
            }
        }
        let (_, vectors) = linalg::jacobi_eigen_symmetric::<3>(&m);
        let t = Vec3::new(vectors[0][0], vectors[0][1], vectors[0][2]);
        let norm = t.norm();
        (norm > 0.5).then(|| t.scale(1.0 / norm))
    };

    let mut seed: u64 = (n as u64).wrapping_mul(2654435761) ^ points2[0].y.to_bits();
    let mut best: Option<(f64, Vec3, Vec<usize>)> = None;
    let consider = |t: Vec3, best: &mut Option<(f64, Vec3, Vec<usize>)>| {
        let (cost, inliers) = inliers_of(&t);
        if best.as_ref().is_none_or(|(c, _, _)| cost < *c) {
            *best = Some((cost, t, inliers));
        }
    };
    let everything: Vec<usize> = (0..n).collect();
    if let Some(t) = fit(&everything) {
        consider(t, &mut best);
    }
    for _ in 0..iterations {
        let i = next_random(&mut seed, n);
        let mut j = next_random(&mut seed, n);
        if j == i {
            j = (j + 1) % n;
        }
        let t = normals[i].cross(&normals[j]);
        let norm = t.norm();
        // Two matches with (nearly) the same plane, or with no parallax at
        // all, do not fix a direction.
        if norm < 1e-12 {
            continue;
        }
        consider(t.scale(1.0 / norm), &mut best);
    }

    let (_, mut t, mut inliers) = best?;
    for _ in 0..2 {
        if inliers.len() < MIN_TRAVEL_MATCHES {
            return None;
        }
        let Some(refitted) = fit(&inliers) else {
            break;
        };
        let (_, refitted_inliers) = inliers_of(&refitted);
        if refitted_inliers.len() < inliers.len() {
            break;
        }
        t = refitted;
        inliers = refitted_inliers;
    }
    if inliers.len() < MIN_TRAVEL_MATCHES {
        return None;
    }

    // The matches fit t and -t alike; points must lie in front of the cameras.
    let in1: Vec<Vec2> = inliers.iter().map(|&i| points1[i]).collect();
    let in2: Vec<Vec2> = inliers.iter().map(|&i| points2[i]).collect();
    let forward = pose_support(&in1, &in2, r, &t);
    let backward = pose_support(&in1, &in2, r, &t.neg());
    let (t, support) = if backward.in_front > forward.in_front {
        (t.neg(), backward)
    } else {
        (t, forward)
    };
    Some((t, inliers, support))
}

/// Refine a rotation and direction of travel together, holding the rotation
/// close to a prior (the gyroscope's reading of it).
///
/// Minimises the Sampson distances of the matches plus the distance of the
/// rotation from `rotation_prior`, the latter weighted as an uncertainty of
/// `prior_sigma` radians against a match noise of `noise_sigma` (normalized
/// image units). Where the matches say little about the rotation, which is
/// exactly where a turn can pass for travel, the prior decides; where they
/// say a lot, they do. Returns the input unchanged if nothing better is found.
#[allow(clippy::needless_range_loop)]
pub fn refine_with_rotation_prior(
    rotation_prior: &Mat3,
    translation: &Vec3,
    points1: &[Vec2],
    points2: &[Vec2],
    prior_sigma: f64,
    noise_sigma: f64,
) -> (Mat3, Vec3) {
    let n = points1.len().min(points2.len());
    let norm = translation.norm();
    if n < 6 || norm.is_nan() || norm <= 0.5 || prior_sigma <= 0.0 {
        return (*rotation_prior, *translation);
    }
    let (points1, points2) = (&points1[..n], &points2[..n]);
    let prior_weight = noise_sigma / prior_sigma;

    const STEP: f64 = 1e-6;
    let residuals_of = |r: &Mat3, t: &Vec3, out: &mut [f64]| -> f64 {
        let mut cost = sampson_residuals(r, t, points1, points2, &mut out[..n]);
        let away = super::gyro::rotation_vector(&r.mul(&rotation_prior.transpose()));
        for (k, component) in away.to_array().iter().enumerate() {
            out[n + k] = prior_weight * component;
            cost += out[n + k] * out[n + k];
        }
        cost
    };

    let mut r = *rotation_prior;
    let mut t = translation.scale(1.0 / norm);
    let mut residuals = vec![0.0f64; n + 3];
    let mut trial = vec![0.0f64; n + 3];
    let mut jacobian = vec![[0.0f64; 5]; n + 3];
    let mut cost = residuals_of(&r, &t, &mut residuals);
    let initial_cost = cost;
    let mut lambda = 1e-3;

    for _iteration in 0..10 {
        if cost <= 0.0 {
            break;
        }
        let basis = tangent_basis(&t);
        for k in 0..5 {
            let mut delta = [0.0f64; 5];
            delta[k] = STEP;
            let (rk, tk) = apply_pose_update(&r, &t, &basis, &delta);
            residuals_of(&rk, &tk, &mut trial);
            for i in 0..n + 3 {
                jacobian[i][k] = (trial[i] - residuals[i]) / STEP;
            }
        }

        let mut jtj = [[0.0f64; 5]; 5];
        let mut jtr = [0.0f64; 5];
        for i in 0..n + 3 {
            for a in 0..5 {
                jtr[a] += jacobian[i][a] * residuals[i];
                for b in a..5 {
                    jtj[a][b] += jacobian[i][a] * jacobian[i][b];
                }
            }
        }
        for a in 0..5 {
            for b in 0..a {
                jtj[a][b] = jtj[b][a];
            }
        }

        let mut accepted = false;
        let mut converged = false;
        for _attempt in 0..6 {
            let mut damped = jtj;
            for k in 0..5 {
                damped[k][k] += lambda * (jtj[k][k] + 1e-9);
            }
            let rhs = [-jtr[0], -jtr[1], -jtr[2], -jtr[3], -jtr[4]];
            if let Some(delta) = solve_5x5(&damped, &rhs) {
                let (r_new, t_new) = apply_pose_update(&r, &t, &basis, &delta);
                let new_cost = residuals_of(&r_new, &t_new, &mut trial);
                if new_cost < cost {
                    converged = (cost - new_cost) <= 1e-12 * cost;
                    r = r_new;
                    t = t_new;
                    cost = new_cost;
                    std::mem::swap(&mut residuals, &mut trial);
                    lambda = (lambda * 0.1).max(1e-9);
                    accepted = true;
                    break;
                }
            }
            lambda *= 10.0;
        }
        if !accepted || converged {
            break;
        }
    }

    if cost < initial_cost {
        (r, t)
    } else {
        (*rotation_prior, translation.scale(1.0 / norm))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_essential_synthetic() {
        // Create synthetic correspondences from known E
        let r = Mat3::identity();
        let t = Vec3::new(1.0, 0.0, 0.0).normalize();

        // Points at various depths
        let points_3d = [
            Vec3::new(0.0, 0.0, 5.0),
            Vec3::new(1.0, 0.0, 4.0),
            Vec3::new(-1.0, 0.0, 6.0),
            Vec3::new(0.0, 1.0, 5.0),
            Vec3::new(0.0, -1.0, 5.0),
            Vec3::new(1.0, 1.0, 4.5),
            Vec3::new(-1.0, -1.0, 5.5),
            Vec3::new(0.5, 0.5, 4.0),
        ];

        // Project to camera 1 and camera 2
        let points1: Vec<Vec2> = points_3d
            .iter()
            .map(|p| Vec2::new(p.x / p.z, p.y / p.z))
            .collect();

        let points2: Vec<Vec2> = points_3d
            .iter()
            .map(|p| {
                let p2 = r.mul_vec(p).add(&t);
                Vec2::new(p2.x / p2.z, p2.y / p2.z)
            })
            .collect();

        // Estimate Essential matrix
        let e = compute_essential_matrix(&points1, &points2);
        assert!(e.is_some(), "Essential matrix computation should succeed");

        let e = e.unwrap();

        // Verify epipolar constraint for all points
        for i in 0..points1.len() {
            let x1 = Vec3::new(points1[i].x, points1[i].y, 1.0);
            let x2 = Vec3::new(points2[i].x, points2[i].y, 1.0);
            let ex1 = e.mul_vec(&x1);
            let error = x2.dot(&ex1);
            assert!(
                error.abs() < 0.01,
                "Epipolar constraint violated: {}",
                error
            );
        }
    }

    #[test]
    fn test_decompose_and_choose_pose() {
        let r = Mat3::identity();
        let t = Vec3::new(1.0, 0.0, 0.0).normalize();

        let points_3d = [
            Vec3::new(0.0, 0.0, 5.0),
            Vec3::new(1.0, 0.0, 4.0),
            Vec3::new(-1.0, 0.0, 6.0),
            Vec3::new(0.0, 1.0, 5.0),
            Vec3::new(0.5, 0.5, 4.5),
            Vec3::new(-0.5, -0.5, 5.5),
            Vec3::new(0.3, -0.3, 4.2),
            Vec3::new(-0.3, 0.3, 5.8),
        ];

        let points1: Vec<Vec2> = points_3d
            .iter()
            .map(|p| Vec2::new(p.x / p.z, p.y / p.z))
            .collect();

        let points2: Vec<Vec2> = points_3d
            .iter()
            .map(|p| {
                let p2 = r.mul_vec(p).add(&t);
                Vec2::new(p2.x / p2.z, p2.y / p2.z)
            })
            .collect();

        let e = compute_essential_matrix(&points1, &points2).unwrap();
        let solutions = decompose_essential(&e);
        let best = choose_valid_pose(&solutions, &points1, &points2)
            .expect("choose_valid_pose should return Some for valid data");

        // Check that we get a valid rotation (det = 1)
        assert!((best.rotation.determinant() - 1.0).abs() < 0.1);

        // Check that translation is unit vector
        assert!((best.translation.norm() - 1.0).abs() < 0.01);
    }

    #[test]
    fn test_ransac_with_outliers() {
        let r = Mat3::identity();
        let t = Vec3::new(1.0, 0.0, 0.0).normalize();

        let points_3d = [
            Vec3::new(0.0, 0.0, 5.0),
            Vec3::new(1.0, 0.0, 4.0),
            Vec3::new(-1.0, 0.0, 6.0),
            Vec3::new(0.0, 1.0, 5.0),
            Vec3::new(0.5, 0.5, 4.5),
            Vec3::new(-0.5, -0.5, 5.5),
            Vec3::new(0.3, -0.3, 4.2),
            Vec3::new(-0.3, 0.3, 5.8),
            Vec3::new(0.8, 0.2, 4.8),
            Vec3::new(-0.8, -0.2, 5.2),
        ];

        let mut points1: Vec<Vec2> = points_3d
            .iter()
            .map(|p| Vec2::new(p.x / p.z, p.y / p.z))
            .collect();

        let mut points2: Vec<Vec2> = points_3d
            .iter()
            .map(|p| {
                let p2 = r.mul_vec(p).add(&t);
                Vec2::new(p2.x / p2.z, p2.y / p2.z)
            })
            .collect();

        // Add some outliers
        points1.push(Vec2::new(0.5, 0.5));
        points2.push(Vec2::new(-10.0, 15.0)); // Wrong correspondence

        let result = compute_essential_ransac(&points1, &points2, 0.001, 200, 0.99);
        assert!(result.is_some(), "RANSAC should find a solution");

        let (e, inliers) = result.unwrap();

        // Most inliers should be found (at least 8 of the 10 good points)
        let inlier_count: usize = inliers.iter().filter(|&&x| x).count();
        assert!(
            inlier_count >= 8,
            "Should find at least 8 inliers, got {}",
            inlier_count
        );

        // The Essential matrix should satisfy epipolar constraint for good points
        // (verify the computed E is valid by checking constraint for first 10 points)
        let mut constraint_violations = 0;
        for i in 0..10 {
            let x1 = Vec3::new(points1[i].x, points1[i].y, 1.0);
            let x2 = Vec3::new(points2[i].x, points2[i].y, 1.0);
            let ex1 = e.mul_vec(&x1);
            let error = x2.dot(&ex1).abs();
            if error > 0.01 {
                constraint_violations += 1;
            }
        }
        assert!(
            constraint_violations <= 2,
            "Too many epipolar constraint violations: {}",
            constraint_violations
        );
    }

    #[test]
    fn test_choose_valid_pose_degenerate_returns_none() {
        // Construct solutions where all 4 produce 0 positive-depth points.
        // A rotation that flips Z (180° about X) will put all points behind the camera.
        let r = Mat3::new(1.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, -1.0);
        let t = Vec3::new(1.0, 0.0, 0.0).normalize();

        let solutions = [
            EssentialSolution {
                rotation: r,
                translation: t,
            },
            EssentialSolution {
                rotation: r,
                translation: t.neg(),
            },
            EssentialSolution {
                rotation: r,
                translation: t,
            },
            EssentialSolution {
                rotation: r,
                translation: t.neg(),
            },
        ];

        // Points in front of camera 1 but behind camera 2 (due to 180° flip)
        let points1 = vec![
            Vec2::new(0.1, 0.1),
            Vec2::new(-0.1, 0.1),
            Vec2::new(0.1, -0.1),
            Vec2::new(-0.1, -0.1),
            Vec2::new(0.2, 0.0),
            Vec2::new(0.0, 0.2),
            Vec2::new(-0.2, 0.0),
            Vec2::new(0.0, -0.2),
        ];
        // Identical correspondences (no actual motion)
        let points2 = points1.clone();

        let result = choose_valid_pose(&solutions, &points1, &points2);
        assert!(
            result.is_none(),
            "Should return None when no solution has enough positive-depth points"
        );
    }

    #[test]
    fn test_hartley_normalization() {
        // Verify the normalization function works correctly
        let points = vec![
            Vec2::new(100.0, 200.0),
            Vec2::new(300.0, 400.0),
            Vec2::new(500.0, 100.0),
            Vec2::new(200.0, 300.0),
        ];

        let (normalized, t) = hartley_normalize(&points);

        // Centroid should be at origin
        let mut cx = 0.0;
        let mut cy = 0.0;
        for p in &normalized {
            cx += p.x;
            cy += p.y;
        }
        cx /= normalized.len() as f64;
        cy /= normalized.len() as f64;
        assert!(cx.abs() < 1e-10, "centroid x should be 0, got {}", cx);
        assert!(cy.abs() < 1e-10, "centroid y should be 0, got {}", cy);

        // Mean distance should be sqrt(2)
        let mean_dist: f64 = normalized
            .iter()
            .map(|p| (p.x * p.x + p.y * p.y).sqrt())
            .sum::<f64>()
            / normalized.len() as f64;
        assert!(
            (mean_dist - std::f64::consts::SQRT_2).abs() < 1e-10,
            "mean distance should be sqrt(2), got {}",
            mean_dist
        );

        // Verify T transforms correctly: T * [x, y, 1]^T = [x', y', 1]^T
        for (orig, norm) in points.iter().zip(normalized.iter()) {
            let transformed = t.mul_vec(&Vec3::new(orig.x, orig.y, 1.0));
            assert!((transformed.x - norm.x).abs() < 1e-10);
            assert!((transformed.y - norm.y).abs() < 1e-10);
        }
    }

    #[test]
    fn test_essential_widely_spaced_points() {
        // Test with spread-out points to verify conditioning improvement from Hartley normalization
        let r = Mat3::identity();
        let t = Vec3::new(1.0, 0.0, 0.0).normalize();

        // Points at moderate depths, spread across field of view, in general
        // position. (An earlier version of this test used eight points whose
        // constraint matrix had a two-dimensional null space, i.e. a
        // configuration that does not determine E; see
        // test_essential_degenerate_configuration_returns_none.)
        let points_3d = [
            Vec3::new(-2.0, -2.0, 8.0),
            Vec3::new(2.0, -1.5, 7.0),
            Vec3::new(-1.5, 2.0, 9.0),
            Vec3::new(2.0, 2.0, 8.0),
            Vec3::new(0.3, -0.2, 6.0),
            Vec3::new(-1.0, 1.4, 7.5),
            Vec3::new(1.2, -1.0, 6.5),
            Vec3::new(-0.5, 0.9, 8.5),
        ];

        let points1: Vec<Vec2> = points_3d
            .iter()
            .map(|p| Vec2::new(p.x / p.z, p.y / p.z))
            .collect();

        let points2: Vec<Vec2> = points_3d
            .iter()
            .map(|p| {
                let p2 = r.mul_vec(p).add(&t);
                Vec2::new(p2.x / p2.z, p2.y / p2.z)
            })
            .collect();

        let e = compute_essential_matrix(&points1, &points2);
        assert!(
            e.is_some(),
            "Essential matrix computation should succeed with spread-out points"
        );

        let e = e.unwrap();
        let mut max_error = 0.0f64;
        for i in 0..points1.len() {
            let x1 = Vec3::new(points1[i].x, points1[i].y, 1.0);
            let x2 = Vec3::new(points2[i].x, points2[i].y, 1.0);
            let ex1 = e.mul_vec(&x1);
            let error = x2.dot(&ex1).abs();
            if error > max_error {
                max_error = error;
            }
        }
        // The data is exact, so the constraint must hold to rounding error.
        assert!(
            max_error < 1e-9,
            "Max epipolar error too large: {}",
            max_error
        );
    }

    #[test]
    fn test_essential_degenerate_configuration_returns_none() {
        // Eight points whose 8x9 constraint matrix has rank 7: E is not
        // determined, and the linear solver must say so rather than return an
        // arbitrary member of the null space.
        let t = Vec3::new(1.0, 0.0, 0.0);
        let points_3d = [
            Vec3::new(-2.0, -2.0, 8.0),
            Vec3::new(2.0, -2.0, 7.0),
            Vec3::new(-2.0, 2.0, 9.0),
            Vec3::new(2.0, 2.0, 8.0),
            Vec3::new(0.0, 0.0, 6.0),
            Vec3::new(-1.0, 1.0, 7.5),
            Vec3::new(1.0, -1.0, 6.5),
            Vec3::new(-0.5, 0.5, 8.5),
        ];
        let points1: Vec<Vec2> = points_3d
            .iter()
            .map(|p| Vec2::new(p.x / p.z, p.y / p.z))
            .collect();
        let points2: Vec<Vec2> = points_3d
            .iter()
            .map(|p| {
                let q = p.add(&t);
                Vec2::new(q.x / q.z, q.y / q.z)
            })
            .collect();
        assert!(compute_essential_matrix(&points1, &points2).is_none());

        // No camera motion at all is degenerate as well.
        assert!(compute_essential_matrix(&points1, &points1).is_none());
    }

    #[test]
    fn test_triangulate_simple() {
        let r = Mat3::identity();
        let t = Vec3::new(1.0, 0.0, 0.0);

        let point_3d = Vec3::new(0.0, 0.0, 5.0);
        let p1 = Vec2::new(point_3d.x / point_3d.z, point_3d.y / point_3d.z);

        let p2_3d = r.mul_vec(&point_3d).add(&t);
        let p2 = Vec2::new(p2_3d.x / p2_3d.z, p2_3d.y / p2_3d.z);

        let result = triangulate_point(&p1, &p2, &r, &t);
        assert!(result.is_some());

        let est = result.unwrap();
        assert!((est.x - point_3d.x).abs() < 0.1);
        assert!((est.y - point_3d.y).abs() < 0.1);
        assert!((est.z - point_3d.z).abs() < 0.1);
    }

    // ----- travel with a known rotation ------------------------------------

    /// Matches for a camera that turns by `rotation_vec` and travels along
    /// `travel` (camera 1 coordinates), looking at points 1 to 5 units away.
    fn moved_camera_matches(
        rotation_vec: [f64; 3],
        travel: [f64; 3],
        count: usize,
        noise: f64,
    ) -> (Vec<Vec2>, Vec<Vec2>, Mat3, Vec3) {
        let r = rotation_from_vector(&Vec3::new(
            rotation_vec[0],
            rotation_vec[1],
            rotation_vec[2],
        ));
        // X2 = R (X1 - C): the second camera sits at C in the first one's frame.
        let c = Vec3::new(travel[0], travel[1], travel[2]);
        let t = r.mul_vec(&c).neg();
        let mut seed = 99u64;
        let mut uniform = || {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((seed >> 11) as f64 / (1u64 << 53) as f64) * 2.0 - 1.0
        };
        let mut points1 = Vec::new();
        let mut points2 = Vec::new();
        while points1.len() < count {
            let depth = 3.0 + 2.0 * uniform();
            let p = Vec3::new(1.5 * uniform(), 1.0 * uniform(), depth);
            let q = r.mul_vec(&p).add(&t);
            if q.z < 0.3 {
                continue;
            }
            points1.push(Vec2::new(p.x / p.z, p.y / p.z));
            points2.push(Vec2::new(
                q.x / q.z + noise * uniform(),
                q.y / q.z + noise * uniform(),
            ));
        }
        (points1, points2, r, t.normalize())
    }

    fn angle_between_deg(a: &Vec3, b: &Vec3) -> f64 {
        (a.dot(b) / (a.norm() * b.norm()))
            .clamp(-1.0, 1.0)
            .acos()
            .to_degrees()
    }

    #[test]
    fn test_travel_given_rotation_recovers_the_direction() {
        for travel in [
            [0.3, 0.0, 0.0],
            [0.0, -0.2, 0.0],
            [0.1, 0.05, 0.3],
            [-0.2, 0.1, -0.1],
        ] {
            let (p1, p2, r, t_true) = moved_camera_matches([0.03, -0.08, 0.02], travel, 80, 0.0);
            let (t, inliers, support) =
                travel_given_rotation(&p1, &p2, &r, 0.002, 40).expect("a direction");
            assert!(angle_between_deg(&t, &t_true) < 0.01, "travel {travel:?}");
            assert_eq!(inliers.len(), 80);
            assert!(support.in_front >= 78);
        }
    }

    #[test]
    fn test_travel_given_rotation_withstands_noise_and_wrong_matches() {
        let (p1, mut p2, r, t_true) =
            moved_camera_matches([0.0, 0.1, 0.0], [0.3, 0.02, 0.05], 120, 0.5 / 554.0);
        // A quarter of the matches went astray.
        for i in (0..120).step_by(4) {
            p2[i].x += 0.04;
            p2[i].y -= 0.03;
        }
        let (t, inliers, _) =
            travel_given_rotation(&p1, &p2, &r, 1.5 / 554.0, 60).expect("a direction");
        assert!(
            angle_between_deg(&t, &t_true) < 3.0,
            "{:.2} degrees off",
            angle_between_deg(&t, &t_true)
        );
        assert!(
            inliers.len() >= 80 && inliers.len() <= 100,
            "{} inliers",
            inliers.len()
        );
    }

    #[test]
    fn test_travel_given_rotation_needs_enough_matches() {
        let (p1, p2, r, _) = moved_camera_matches([0.0, 0.05, 0.0], [0.2, 0.0, 0.0], 5, 0.0);
        assert!(travel_given_rotation(&p1, &p2, &r, 0.002, 20).is_none());
    }

    #[test]
    fn test_rotation_prior_settles_what_the_matches_leave_open() {
        // Points far away and a short sideways step: from the matches alone, a
        // small extra pan is nearly indistinguishable from a bit more travel.
        let (p1, p2, r_true, t_true) =
            moved_camera_matches([0.0, 0.05, 0.0], [0.05, 0.0, 0.0], 100, 0.4 / 554.0);
        // The gyroscope's rotation is close to the truth (0.02 degrees off).
        let prior = rotation_from_vector(&Vec3::new(0.0, 0.00035, 0.0)).mul(&r_true);
        let (t0, inliers, _) =
            travel_given_rotation(&p1, &p2, &prior, 1.5 / 554.0, 40).expect("a direction");
        let in1: Vec<Vec2> = inliers.iter().map(|&i| p1[i]).collect();
        let in2: Vec<Vec2> = inliers.iter().map(|&i| p2[i]).collect();
        let (r, t) =
            refine_with_rotation_prior(&prior, &t0, &in1, &in2, 0.3f64.to_radians(), 1.0 / 554.0);

        let rotation_error = super::super::gyro::rotation_vector(&r.mul(&r_true.transpose()))
            .norm()
            .to_degrees();
        assert!(
            rotation_error < 0.15,
            "rotation {rotation_error:.3} degrees off"
        );
        assert!(angle_between_deg(&t, &t_true) < 20.0);
        assert!((t.norm() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn test_rotation_prior_gives_way_to_clear_evidence() {
        // The prior is 2 degrees off about the viewing axis, which the
        // matches pin down well: the refinement must move most of the way.
        let (p1, p2, r_true, t_true) =
            moved_camera_matches([0.0, 0.0, 0.1], [0.3, 0.0, 0.0], 100, 0.2 / 554.0);
        let prior = rotation_from_vector(&Vec3::new(0.0, 0.0, 2f64.to_radians())).mul(&r_true);
        let (r, _) =
            refine_with_rotation_prior(&prior, &t_true, &p1, &p2, 0.5f64.to_radians(), 1.0 / 554.0);
        let before = 2.0;
        let after = super::super::gyro::rotation_vector(&r.mul(&r_true.transpose()))
            .norm()
            .to_degrees();
        assert!(after < 0.5 * before, "still {after:.2} degrees off");
    }
}
