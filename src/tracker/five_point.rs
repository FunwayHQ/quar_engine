//! 5-Point Essential Matrix Algorithm
//!
//! Implements the Nistér 5-point algorithm for Essential matrix estimation.
//! This is more robust than the 8-point algorithm for calibrated cameras,
//! especially with fewer correspondences.
//!
//! Reference: Nistér, "An Efficient Solution to the Five-Point Relative Pose Problem"
//! IEEE TPAMI 2004.

use super::essential_pure::{
    msac_cost, polish_on_inliers, required_iterations, sampson_distance, MIN_RANSAC_ITERATIONS,
};
use super::linalg::{Mat3, Vec2};

/// Result from 5-point algorithm - can return multiple solutions
#[derive(Debug, Clone)]
pub struct FivePointResult {
    /// Valid Essential matrix candidates (up to 10)
    pub solutions: Vec<Mat3>,
}

/// Compute Essential matrix from exactly 5 point correspondences.
///
/// # Arguments
/// * `points1` - 5 points in first image (normalized camera coordinates)
/// * `points2` - 5 corresponding points in second image
///
/// # Returns
/// Up to 10 possible Essential matrices, or None if computation fails.
pub fn compute_essential_5pt(points1: &[Vec2], points2: &[Vec2]) -> Option<FivePointResult> {
    if points1.len() < 5 || points1.len() != points2.len() {
        return None;
    }

    // Take first 5 points
    let n = 5.min(points1.len());

    // Build the 5x9 constraint matrix A
    // Each row: [x2*x1, x2*y1, x2, y2*x1, y2*y1, y2, x1, y1, 1]
    let mut a = [[0.0f64; 9]; 5];
    for i in 0..n {
        let x1 = points1[i].x;
        let y1 = points1[i].y;
        let x2 = points2[i].x;
        let y2 = points2[i].y;

        a[i] = [x2 * x1, x2 * y1, x2, y2 * x1, y2 * y1, y2, x1, y1, 1.0];
    }

    // Find nullspace of A (4-dimensional)
    // The Essential matrix E is a linear combination: E = x*E1 + y*E2 + z*E3 + w*E4
    let nullspace = compute_nullspace_5x9(&a)?;

    // Extract 4 basis matrices for the nullspace
    let e1 = reshape_to_mat3(&nullspace[0]);
    let e2 = reshape_to_mat3(&nullspace[1]);
    let e3 = reshape_to_mat3(&nullspace[2]);
    let e4 = reshape_to_mat3(&nullspace[3]);

    // Solve for the coefficients using Essential matrix constraints:
    // 1. E * E^T * E - 0.5 * trace(E * E^T) * E = 0  (9 equations)
    // 2. det(E) = 0 (1 equation)
    //
    // This results in a 10th-degree polynomial system.
    // We solve using the Gröbner basis / action matrix method.
    let solutions = solve_cubic_constraints(&e1, &e2, &e3, &e4)?;

    if solutions.is_empty() {
        return None;
    }

    // Convert solutions to Essential matrices
    let mut result = Vec::new();
    for (x, y, z) in solutions {
        // w = 1 (we normalize by setting w=1)
        let e = combine_essential(&e1, &e2, &e3, &e4, x, y, z, 1.0);

        // Enforce rank-2 constraint via SVD
        if let Some(e_clean) = enforce_rank2(&e) {
            result.push(e_clean);
        }
    }

    if result.is_empty() {
        None
    } else {
        Some(FivePointResult { solutions: result })
    }
}

/// Orthonormal basis of the 4-dimensional null space of the 5x9 constraint
/// matrix `A`.
///
/// Computed from a Householder QR factorisation of `A^T` (9x5): with
/// `A^T = Q [R; 0]`, the last four columns of the orthogonal matrix `Q` span
/// the null space of `A` and are orthonormal by construction.
///
/// The null space is a 4-dimensional subspace, so it must be extracted as a
/// whole. Finding "the smallest eigenvector" four times in a row does not work
/// unless each result is explicitly removed from the search space: the four
/// eigenvalues are all zero, and every search converges to the same vector.
///
/// Returns `None` for degenerate samples (rank of `A` below 5).
#[allow(clippy::needless_range_loop)]
fn compute_nullspace_5x9(a: &[[f64; 9]; 5]) -> Option<[[f64; 9]; 4]> {
    // b = A^T, stored as 9 rows x 5 columns.
    let mut b = [[0.0f64; 5]; 9];
    let mut frob = 0.0;
    for k in 0..5 {
        for i in 0..9 {
            b[i][k] = a[k][i];
            frob += a[k][i] * a[k][i];
        }
    }
    let frob = frob.sqrt();
    if !frob.is_finite() || frob <= 0.0 {
        return None;
    }

    // Householder vectors; reflection k acts on rows k..9.
    let mut reflectors = [[0.0f64; 9]; 5];

    for k in 0..5 {
        let mut norm = 0.0;
        for i in k..9 {
            norm += b[i][k] * b[i][k];
        }
        let norm = norm.sqrt();
        // Column k adds (almost) nothing new: the sample is rank deficient.
        if norm <= 1e-9 * frob {
            return None;
        }

        // v = x - alpha * e_k, with the sign of alpha chosen to avoid cancellation.
        let alpha = if b[k][k] >= 0.0 { -norm } else { norm };
        let mut v = [0.0f64; 9];
        for i in k..9 {
            v[i] = b[i][k];
        }
        v[k] -= alpha;

        let mut v_norm = 0.0;
        for i in k..9 {
            v_norm += v[i] * v[i];
        }
        let v_norm = v_norm.sqrt();
        for i in k..9 {
            v[i] /= v_norm;
        }

        // Apply H = I - 2 v v^T to the remaining columns.
        for j in k..5 {
            let mut d = 0.0;
            for i in k..9 {
                d += v[i] * b[i][j];
            }
            for i in k..9 {
                b[i][j] -= 2.0 * d * v[i];
            }
        }

        reflectors[k] = v;
    }

    // Null-space vectors: columns 5..9 of Q = H_0 H_1 ... H_4.
    let mut basis = [[0.0f64; 9]; 4];
    for (n, out) in basis.iter_mut().enumerate() {
        let mut q = [0.0f64; 9];
        q[5 + n] = 1.0;
        for k in (0..5).rev() {
            let v = &reflectors[k];
            let mut d = 0.0;
            for i in k..9 {
                d += v[i] * q[i];
            }
            for i in k..9 {
                q[i] -= 2.0 * d * v[i];
            }
        }
        *out = q;
    }

    Some(basis)
}

/// Reshape a 9-element vector to a 3x3 matrix (row-major)
fn reshape_to_mat3(v: &[f64; 9]) -> [[f64; 3]; 3] {
    [[v[0], v[1], v[2]], [v[3], v[4], v[5]], [v[6], v[7], v[8]]]
}

/// Combine 4 basis matrices with coefficients: E = x*E1 + y*E2 + z*E3 + w*E4
#[allow(clippy::too_many_arguments)]
fn combine_essential(
    e1: &[[f64; 3]; 3],
    e2: &[[f64; 3]; 3],
    e3: &[[f64; 3]; 3],
    e4: &[[f64; 3]; 3],
    x: f64,
    y: f64,
    z: f64,
    w: f64,
) -> [[f64; 3]; 3] {
    let mut e = [[0.0f64; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            e[i][j] = x * e1[i][j] + y * e2[i][j] + z * e3[i][j] + w * e4[i][j];
        }
    }
    e
}

/// Solve the cubic polynomial constraints from Essential matrix properties
/// using the action-matrix method (Nistér 2004; Stewénius et al. 2006).
///
/// Essential matrix constraints:
/// 1. 2*E*E^T*E - trace(E*E^T)*E = 0 (trace constraint, 9 equations)
/// 2. det(E) = 0 (determinant constraint, 1 equation)
///
/// With E = x*E1 + y*E2 + z*E3 + E4 (setting w=1), this gives 10 cubic
/// polynomial equations in x,y,z which we solve via the action matrix method.
///
/// Monomial ordering for degree-3 polynomials (20 monomials):
/// [x³, x²y, x²z, xy², xyz, xz², y³, y²z, yz², z³,
///  x², xy, xz, y², yz, z², x, y, z, 1]
fn solve_cubic_constraints(
    e1: &[[f64; 3]; 3],
    e2: &[[f64; 3]; 3],
    e3: &[[f64; 3]; 3],
    e4: &[[f64; 3]; 3],
) -> Option<Vec<(f64, f64, f64)>> {
    // Build 10x20 constraint matrix
    let constraint_matrix = build_constraint_matrix(e1, e2, e3, e4);

    // Gauss-Jordan elimination on first 10 columns
    let eliminated = gauss_jordan_10x20(&constraint_matrix)?;

    // Extract 10x10 action matrix for multiplication by z
    let action = extract_action_matrix(&eliminated);

    // Real eigenvalues of the action matrix are the z values of the solutions;
    // the eigenvectors hold the monomial basis evaluated at each solution.
    let eigen_results = real_eigenvalues_10x10(&action);

    let mut solutions: Vec<(f64, f64, f64)> = Vec::new();
    for (z_val, eigvec) in &eigen_results {
        // Eigenvector basis: [x², xy, xz, y², yz, z², x, y, z, 1]
        let w = eigvec[9];
        // Unit-norm eigenvector with a vanishing constant term means the
        // solution lies at infinity for this choice of basis: skip it.
        if w.abs() < 1e-10 {
            continue;
        }
        let x_val = eigvec[6] / w;
        let y_val = eigvec[7] / w;
        let z_from_vec = eigvec[8] / w;

        if !(x_val.is_finite() && y_val.is_finite() && z_val.is_finite()) {
            continue;
        }
        // The eigenvector must roughly agree with its eigenvalue; if it does
        // not, the inverse iteration landed on a neighbouring eigenvector.
        // The tolerance is loose on purpose: the action matrix can be far
        // from normal, which limits eigenvector accuracy to ~1e-5 for some
        // samples. The polishing step below removes that error.
        if (z_from_vec - z_val).abs() > 1e-3 * (1.0 + z_val.abs()) {
            continue;
        }

        // Refine the root on the original (unreduced) constraint equations.
        let (x_val, y_val, z_val) = polish_solution(&constraint_matrix, x_val, y_val, *z_val);

        let scale = 1.0 + x_val.abs() + y_val.abs() + z_val.abs();
        let is_unique = solutions.iter().all(|&(sx, sy, sz)| {
            (x_val - sx).abs() + (y_val - sy).abs() + (z_val - sz).abs() > 1e-7 * scale
        });
        if is_unique {
            solutions.push((x_val, y_val, z_val));
        }
    }

    if solutions.is_empty() {
        None
    } else {
        Some(solutions)
    }
}

/// The 20 cubic monomials at (x, y, z) and their partial derivatives.
///
/// Order: [x³, x²y, x²z, xy², xyz, xz², y³, y²z, yz², z³,
///         x², xy, xz, y², yz, z², x, y, z, 1]
fn monomials_with_gradient(x: f64, y: f64, z: f64) -> ([f64; 20], [[f64; 20]; 3]) {
    let m = [
        x * x * x,
        x * x * y,
        x * x * z,
        x * y * y,
        x * y * z,
        x * z * z,
        y * y * y,
        y * y * z,
        y * z * z,
        z * z * z,
        x * x,
        x * y,
        x * z,
        y * y,
        y * z,
        z * z,
        x,
        y,
        z,
        1.0,
    ];
    let dx = [
        3.0 * x * x,
        2.0 * x * y,
        2.0 * x * z,
        y * y,
        y * z,
        z * z,
        0.0,
        0.0,
        0.0,
        0.0,
        2.0 * x,
        y,
        z,
        0.0,
        0.0,
        0.0,
        1.0,
        0.0,
        0.0,
        0.0,
    ];
    let dy = [
        0.0,
        x * x,
        0.0,
        2.0 * x * y,
        x * z,
        0.0,
        3.0 * y * y,
        2.0 * y * z,
        z * z,
        0.0,
        0.0,
        x,
        0.0,
        2.0 * y,
        z,
        0.0,
        0.0,
        1.0,
        0.0,
        0.0,
    ];
    let dz = [
        0.0,
        0.0,
        x * x,
        0.0,
        x * y,
        2.0 * x * z,
        0.0,
        y * y,
        2.0 * y * z,
        3.0 * z * z,
        0.0,
        0.0,
        x,
        0.0,
        y,
        2.0 * z,
        0.0,
        0.0,
        1.0,
        0.0,
    ];
    (m, [dx, dy, dz])
}

/// Refine a root (x, y, z) of the ten cubic constraints with Gauss-Newton.
///
/// The eigen-decomposition gives roots to between ~1e-12 and ~1e-5 depending
/// on how well conditioned the action matrix is; a few steps on the unreduced
/// equations bring them to machine precision. A step is only accepted if it
/// lowers the residual, so a good root can never get worse.
#[allow(clippy::needless_range_loop)]
fn polish_solution(c: &[[f64; 20]; 10], x: f64, y: f64, z: f64) -> (f64, f64, f64) {
    let residual_and_normal_eq = |x: f64, y: f64, z: f64| {
        let (m, grad) = monomials_with_gradient(x, y, z);
        let mut cost = 0.0;
        let mut jtj = [[0.0f64; 3]; 3];
        let mut jtr = [0.0f64; 3];
        for row in c.iter() {
            let mut r = 0.0;
            let mut j = [0.0f64; 3];
            for k in 0..20 {
                r += row[k] * m[k];
                j[0] += row[k] * grad[0][k];
                j[1] += row[k] * grad[1][k];
                j[2] += row[k] * grad[2][k];
            }
            cost += r * r;
            for a in 0..3 {
                jtr[a] += j[a] * r;
                for b in 0..3 {
                    jtj[a][b] += j[a] * j[b];
                }
            }
        }
        (cost, jtj, jtr)
    };

    let mut best = (x, y, z);
    let (mut best_cost, mut jtj, mut jtr) = residual_and_normal_eq(x, y, z);

    for _ in 0..5 {
        // Solve the 3x3 normal equations J^T J d = -J^T r by Cramer's rule.
        let m = &jtj;
        let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
            - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
            + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
        if !det.is_finite() || det.abs() < 1e-300 {
            break;
        }
        let b = [-jtr[0], -jtr[1], -jtr[2]];
        let dx = (b[0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
            - m[0][1] * (b[1] * m[2][2] - m[1][2] * b[2])
            + m[0][2] * (b[1] * m[2][1] - m[1][1] * b[2]))
            / det;
        let dy = (m[0][0] * (b[1] * m[2][2] - m[1][2] * b[2])
            - b[0] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
            + m[0][2] * (m[1][0] * b[2] - b[1] * m[2][0]))
            / det;
        let dz = (m[0][0] * (m[1][1] * b[2] - b[1] * m[2][1])
            - m[0][1] * (m[1][0] * b[2] - b[1] * m[2][0])
            + b[0] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]))
            / det;

        let candidate = (best.0 + dx, best.1 + dy, best.2 + dz);
        if !(candidate.0.is_finite() && candidate.1.is_finite() && candidate.2.is_finite()) {
            break;
        }
        let (cost, new_jtj, new_jtr) =
            residual_and_normal_eq(candidate.0, candidate.1, candidate.2);
        if cost < best_cost {
            best = candidate;
            best_cost = cost;
            jtj = new_jtj;
            jtr = new_jtr;
        } else {
            break;
        }
    }

    best
}

// ==================== Polynomial Arithmetic ====================

/// Multiply two linear polynomials [x,y,z,1] → quadratic [x²,xy,xz,y²,yz,z²,x,y,z,1]
fn poly_mul_ll(a: &[f64; 4], b: &[f64; 4]) -> [f64; 10] {
    [
        a[0] * b[0],               // x²
        a[0] * b[1] + a[1] * b[0], // xy
        a[0] * b[2] + a[2] * b[0], // xz
        a[1] * b[1],               // y²
        a[1] * b[2] + a[2] * b[1], // yz
        a[2] * b[2],               // z²
        a[0] * b[3] + a[3] * b[0], // x
        a[1] * b[3] + a[3] * b[1], // y
        a[2] * b[3] + a[3] * b[2], // z
        a[3] * b[3],               // 1
    ]
}

/// Multiply quadratic [x²,xy,xz,y²,yz,z²,x,y,z,1] by linear [x,y,z,1] → cubic (20 terms)
#[allow(clippy::needless_range_loop)]
fn poly_mul_ql(q: &[f64; 10], l: &[f64; 4]) -> [f64; 20] {
    let mut r = [0.0; 20];
    // Multiply each quadratic monomial by each linear monomial
    // q[0]=x² * l: x²*x=x³(0), x²*y=x²y(1), x²*z=x²z(2), x²*1=x²(10)
    r[0] += q[0] * l[0];
    r[1] += q[0] * l[1];
    r[2] += q[0] * l[2];
    r[10] += q[0] * l[3];
    // q[1]=xy * l: xy*x=x²y(1), xy*y=xy²(3), xy*z=xyz(4), xy*1=xy(11)
    r[1] += q[1] * l[0];
    r[3] += q[1] * l[1];
    r[4] += q[1] * l[2];
    r[11] += q[1] * l[3];
    // q[2]=xz * l: xz*x=x²z(2), xz*y=xyz(4), xz*z=xz²(5), xz*1=xz(12)
    r[2] += q[2] * l[0];
    r[4] += q[2] * l[1];
    r[5] += q[2] * l[2];
    r[12] += q[2] * l[3];
    // q[3]=y² * l: y²*x=xy²(3), y²*y=y³(6), y²*z=y²z(7), y²*1=y²(13)
    r[3] += q[3] * l[0];
    r[6] += q[3] * l[1];
    r[7] += q[3] * l[2];
    r[13] += q[3] * l[3];
    // q[4]=yz * l: yz*x=xyz(4), yz*y=y²z(7), yz*z=yz²(8), yz*1=yz(14)
    r[4] += q[4] * l[0];
    r[7] += q[4] * l[1];
    r[8] += q[4] * l[2];
    r[14] += q[4] * l[3];
    // q[5]=z² * l: z²*x=xz²(5), z²*y=yz²(8), z²*z=z³(9), z²*1=z²(15)
    r[5] += q[5] * l[0];
    r[8] += q[5] * l[1];
    r[9] += q[5] * l[2];
    r[15] += q[5] * l[3];
    // q[6]=x * l: x*x=x²(10), x*y=xy(11), x*z=xz(12), x*1=x(16)
    r[10] += q[6] * l[0];
    r[11] += q[6] * l[1];
    r[12] += q[6] * l[2];
    r[16] += q[6] * l[3];
    // q[7]=y * l: y*x=xy(11), y*y=y²(13), y*z=yz(14), y*1=y(17)
    r[11] += q[7] * l[0];
    r[13] += q[7] * l[1];
    r[14] += q[7] * l[2];
    r[17] += q[7] * l[3];
    // q[8]=z * l: z*x=xz(12), z*y=yz(14), z*z=z²(15), z*1=z(18)
    r[12] += q[8] * l[0];
    r[14] += q[8] * l[1];
    r[15] += q[8] * l[2];
    r[18] += q[8] * l[3];
    // q[9]=1 * l: 1*x=x(16), 1*y=y(17), 1*z=z(18), 1*1=1(19)
    r[16] += q[9] * l[0];
    r[17] += q[9] * l[1];
    r[18] += q[9] * l[2];
    r[19] += q[9] * l[3];
    r
}

/// Add two quadratic polynomials
fn poly_add_qq(a: &[f64; 10], b: &[f64; 10]) -> [f64; 10] {
    let mut r = [0.0; 10];
    for i in 0..10 {
        r[i] = a[i] + b[i];
    }
    r
}

/// Subtract two cubic polynomials
fn poly_sub_cc(a: &[f64; 20], b: &[f64; 20]) -> [f64; 20] {
    let mut r = [0.0; 20];
    for i in 0..20 {
        r[i] = a[i] - b[i];
    }
    r
}

/// Scale a cubic polynomial
fn poly_scale_c(a: &[f64; 20], s: f64) -> [f64; 20] {
    let mut r = [0.0; 20];
    for i in 0..20 {
        r[i] = a[i] * s;
    }
    r
}

// ==================== Constraint Building ====================

/// Build the 10x20 constraint matrix from 4 null-space Essential matrices.
///
/// E = x*E1 + y*E2 + z*E3 + E4 → each E[i][j] is linear in (x,y,z).
/// Constraints: 2*E*E^T*E - trace(E*E^T)*E = 0 (9 eq) and det(E)=0 (1 eq).
#[allow(clippy::needless_range_loop)]
fn build_constraint_matrix(
    e1: &[[f64; 3]; 3],
    e2: &[[f64; 3]; 3],
    e3: &[[f64; 3]; 3],
    e4: &[[f64; 3]; 3],
) -> [[f64; 20]; 10] {
    // E[i][j] as linear polynomial [coeff_x, coeff_y, coeff_z, coeff_1]
    let mut ep = [[[0.0f64; 4]; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            ep[i][j] = [e1[i][j], e2[i][j], e3[i][j], e4[i][j]];
        }
    }

    // Compute (E*E^T)[i][j] = sum_k E[i][k] * E[j][k] (quadratic polynomials)
    let mut eet = [[[0.0f64; 10]; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            for k in 0..3 {
                let prod = poly_mul_ll(&ep[i][k], &ep[j][k]);
                eet[i][j] = poly_add_qq(&eet[i][j], &prod);
            }
        }
    }

    // trace(E*E^T) = sum_i (E*E^T)[i][i] (quadratic polynomial)
    let mut trace_poly = [0.0f64; 10];
    for i in 0..3 {
        trace_poly = poly_add_qq(&trace_poly, &eet[i][i]);
    }

    // Build 9 trace constraint equations: 2*(E*E^T*E)[i][j] - trace(E*E^T)*E[i][j] = 0
    let mut rows = [[0.0f64; 20]; 10];
    let mut eq_idx = 0;

    for i in 0..3 {
        for j in 0..3 {
            // (E*E^T*E)[i][j] = sum_k (E*E^T)[i][k] * E[k][j]
            let mut eete_ij = [0.0f64; 20];
            for k in 0..3 {
                let prod = poly_mul_ql(&eet[i][k], &ep[k][j]);
                for m in 0..20 {
                    eete_ij[m] += prod[m];
                }
            }

            // trace(E*E^T) * E[i][j]
            let trace_e = poly_mul_ql(&trace_poly, &ep[i][j]);

            // 2*E*E^T*E - trace*E = 0
            rows[eq_idx] = poly_sub_cc(&poly_scale_c(&eete_ij, 2.0), &trace_e);
            eq_idx += 1;
        }
    }

    // 10th equation: det(E) = 0
    // det = E00*(E11*E22 - E12*E21) - E01*(E10*E22 - E12*E20) + E02*(E10*E21 - E11*E20)
    let sub11_22 = poly_mul_ll(&ep[1][1], &ep[2][2]);
    let sub12_21 = poly_mul_ll(&ep[1][2], &ep[2][1]);
    let sub10_22 = poly_mul_ll(&ep[1][0], &ep[2][2]);
    let sub12_20 = poly_mul_ll(&ep[1][2], &ep[2][0]);
    let sub10_21 = poly_mul_ll(&ep[1][0], &ep[2][1]);
    let sub11_20 = poly_mul_ll(&ep[1][1], &ep[2][0]);

    let mut minor0 = [0.0f64; 10];
    let mut minor1 = [0.0f64; 10];
    let mut minor2 = [0.0f64; 10];
    for m in 0..10 {
        minor0[m] = sub11_22[m] - sub12_21[m];
        minor1[m] = sub10_22[m] - sub12_20[m];
        minor2[m] = sub10_21[m] - sub11_20[m];
    }

    let term0 = poly_mul_ql(&minor0, &ep[0][0]);
    let term1 = poly_mul_ql(&minor1, &ep[0][1]);
    let term2 = poly_mul_ql(&minor2, &ep[0][2]);

    for m in 0..20 {
        rows[9][m] = term0[m] - term1[m] + term2[m];
    }

    rows
}

// ==================== Gauss-Jordan Elimination ====================

/// Gauss-Jordan elimination on 10x20 matrix with partial pivoting.
/// Returns the eliminated matrix in RREF form [I | B], or None if singular.
#[allow(clippy::needless_range_loop)]
fn gauss_jordan_10x20(m: &[[f64; 20]; 10]) -> Option<[[f64; 20]; 10]> {
    let mut a = *m;

    for col in 0..10 {
        // Find pivot row
        let mut max_row = col;
        let mut max_val = a[col][col].abs();
        for row in (col + 1)..10 {
            if a[row][col].abs() > max_val {
                max_val = a[row][col].abs();
                max_row = row;
            }
        }

        if max_val < 1e-12 {
            return None; // Singular
        }

        // Swap rows
        if max_row != col {
            a.swap(col, max_row);
        }

        // Scale pivot row
        let pivot = a[col][col];
        for j in 0..20 {
            a[col][j] /= pivot;
        }

        // Eliminate all other rows
        for row in 0..10 {
            if row == col {
                continue;
            }
            let factor = a[row][col];
            for j in 0..20 {
                a[row][j] -= factor * a[col][j];
            }
        }
    }

    Some(a)
}

// ==================== Action Matrix ====================

/// Extract the 10x10 action matrix for multiplication by z.
///
/// After GJ elimination, rows of the 10x20 matrix express degree-3 monomials
/// in terms of degree ≤ 2 monomials (columns 10-19).
///
/// The action matrix encodes z * (degree-≤-2 monomial) expressed in the
/// degree-≤-2 basis {x², xy, xz, y², yz, z², x, y, z, 1}.
///
/// - z*x² = x²z → row for column 2 (x²z) in the eliminated matrix
/// - z*xy = xyz → row for column 4 (xyz)
/// - z*xz = xz² → row for column 5 (xz²)
/// - z*y² = y²z → row for column 7 (y²z)
/// - z*yz = yz² → row for column 8 (yz²)
/// - z*z² = z³ → row for column 9 (z³)
/// - z*x = xz → already in basis at index 2
/// - z*y = yz → already in basis at index 4
/// - z*z = z² → already in basis at index 5
/// - z*1 = z → already in basis at index 8
#[allow(clippy::needless_range_loop)]
fn extract_action_matrix(eliminated: &[[f64; 20]; 10]) -> [[f64; 10]; 10] {
    let mut action = [[0.0f64; 10]; 10];

    // Rows 0-5: degree-3 monomials that need reduction
    // z*x² = x²z = column 2 in degree-3 → row 2 in eliminated matrix
    // The eliminated matrix has [I | B], so columns 10-19 give the expression
    // in the degree-≤-2 basis. But with sign negation (since I*mono = -B*lower_terms)
    // Actually: row[col] says mono[col] = -sum(row[10..20] * lower_monos) + row identity
    // After RREF: mono[col] = -eliminated[col][10]*x² - ... - eliminated[col][19]*1
    // Wait, RREF gives [I | B] so mono_i = sum_j B[i][j] * basis_j where basis is columns 10-19
    // No: RREF is A*x = 0, so mono_i = -sum_j eliminated[i][10+j] * basis_j

    // Map: which row (degree-3 column index) maps to which z-multiplication
    // z*x² = x²z: degree-3 index 2
    // z*xy = xyz: degree-3 index 4
    // z*xz = xz²: degree-3 index 5
    // z*y² = y²z: degree-3 index 7
    // z*yz = yz²: degree-3 index 8
    // z*z² = z³:  degree-3 index 9
    let degree3_rows = [2, 4, 5, 7, 8, 9];

    for (action_row, &d3_col) in degree3_rows.iter().enumerate() {
        // After RREF, degree-3 monomial d3_col is expressed as:
        // mono[d3_col] = -sum_j eliminated[d3_col][10+j] * basis[j]
        for j in 0..10 {
            action[action_row][j] = -eliminated[d3_col][10 + j];
        }
    }

    // Rows 6-9: z times degree-≤-1 monomials that are already in basis
    // z*x = xz → basis index 2: row 6, column 2 = 1
    action[6][2] = 1.0;
    // z*y = yz → basis index 4: row 7, column 4 = 1
    action[7][4] = 1.0;
    // z*z = z² → basis index 5: row 8, column 5 = 1
    action[8][5] = 1.0;
    // z*1 = z → basis index 8: row 9, column 8 = 1
    action[9][8] = 1.0;

    action
}

// ==================== 10x10 Eigenvalue Solver ====================

/// Real eigenvalues of a 10x10 non-symmetric matrix with their eigenvectors.
///
/// Eigenvalues come from a Hessenberg reduction followed by the Francis
/// double-shift QR algorithm, which converges for complex-conjugate pairs as
/// well as real eigenvalues (a single real shift does not, and the action
/// matrix of the five-point problem usually has several complex pairs).
/// Eigenvectors of the real eigenvalues are then obtained by inverse
/// iteration on the original matrix.
fn real_eigenvalues_10x10(a: &[[f64; 10]; 10]) -> Vec<(f64, [f64; 10])> {
    let mut h = hessenberg_reduce_10(a);

    let (re, im) = match hessenberg_eigenvalues_10(&mut h) {
        Some(eigenvalues) => eigenvalues,
        None => return Vec::new(),
    };

    let mut results = Vec::with_capacity(10);
    for k in 0..10 {
        if im[k] != 0.0 || !re[k].is_finite() {
            continue; // complex pair or failure: not a real solution
        }
        if let Some(eigvec) = eigenvector_by_inverse_iteration_10(a, re[k]) {
            results.push((re[k], eigvec));
        }
    }
    results
}

/// Reduce a 10x10 matrix to upper Hessenberg form with Householder
/// reflections (a similarity transform, so eigenvalues are preserved).
#[allow(clippy::needless_range_loop)]
fn hessenberg_reduce_10(a: &[[f64; 10]; 10]) -> [[f64; 10]; 10] {
    let n = 10;
    let mut h = *a;

    for k in 0..(n - 2) {
        // Householder vector for column k, rows k+1..n
        let mut x = [0.0f64; 10];
        let mut norm_sq = 0.0;
        for i in (k + 1)..n {
            x[i] = h[i][k];
            norm_sq += x[i] * x[i];
        }

        if norm_sq < 1e-300 {
            continue;
        }

        let norm = norm_sq.sqrt();
        let sign = if x[k + 1] >= 0.0 { 1.0 } else { -1.0 };
        x[k + 1] += sign * norm;

        let mut v_norm_sq = 0.0;
        for i in (k + 1)..n {
            v_norm_sq += x[i] * x[i];
        }
        if v_norm_sq < 1e-300 {
            continue;
        }
        let v_norm = v_norm_sq.sqrt();
        for i in (k + 1)..n {
            x[i] /= v_norm;
        }

        // Left multiplication: H = H - 2*v*(v^T*H)
        let mut vth = [0.0f64; 10];
        for j in 0..n {
            for i in (k + 1)..n {
                vth[j] += x[i] * h[i][j];
            }
        }
        for i in (k + 1)..n {
            for j in 0..n {
                h[i][j] -= 2.0 * x[i] * vth[j];
            }
        }

        // Right multiplication: H = H - 2*(H*v)*v^T
        let mut hv = [0.0f64; 10];
        for i in 0..n {
            for j in (k + 1)..n {
                hv[i] += h[i][j] * x[j];
            }
        }
        for i in 0..n {
            for j in (k + 1)..n {
                h[i][j] -= 2.0 * hv[i] * x[j];
            }
        }
    }

    // Entries below the first sub-diagonal are zero up to rounding; make that exact.
    for i in 2..n {
        for j in 0..(i - 1) {
            h[i][j] = 0.0;
        }
    }

    h
}

/// `|a|` with the sign of `b` (Fortran `SIGN`).
#[inline]
fn sign_of(a: f64, b: f64) -> f64 {
    if b >= 0.0 {
        a.abs()
    } else {
        -a.abs()
    }
}

/// All eigenvalues of a 10x10 upper Hessenberg matrix by the Francis
/// double-shift QR algorithm (the classic EISPACK `hqr` scheme).
///
/// Returns `(real parts, imaginary parts)`, or `None` if an eigenvalue fails
/// to converge. The matrix is destroyed.
///
/// Indices in this routine are 1-based (through the `a!` accessor) to keep it
/// line-for-line comparable with the published algorithm.
fn hessenberg_eigenvalues_10(h: &mut [[f64; 10]; 10]) -> Option<([f64; 10], [f64; 10])> {
    const N: usize = 10;
    const MAX_ITERATIONS: usize = 60;

    macro_rules! a {
        ($i:expr, $j:expr) => {
            h[($i) - 1][($j) - 1]
        };
    }

    let mut wr = [0.0f64; N];
    let mut wi = [0.0f64; N];

    // Norm used to recognise negligible sub-diagonal elements.
    let mut anorm = 0.0;
    for i in 1..=N {
        let first = if i > 1 { i - 1 } else { 1 };
        for j in first..=N {
            anorm += a!(i, j).abs();
        }
    }

    let mut nn = N; // order of the active (not yet deflated) leading block
    let mut t = 0.0; // accumulated exceptional shifts

    while nn >= 1 {
        let mut its = 0;

        loop {
            // Look for a single negligible sub-diagonal element.
            let mut l = nn;
            while l >= 2 {
                let mut s = a!(l - 1, l - 1).abs() + a!(l, l).abs();
                if s == 0.0 {
                    s = anorm;
                }
                if a!(l, l - 1).abs() + s == s {
                    a!(l, l - 1) = 0.0;
                    break;
                }
                l -= 1;
            }

            let mut x = a!(nn, nn);

            if l == nn {
                // One real root found.
                wr[nn - 1] = x + t;
                wi[nn - 1] = 0.0;
                nn -= 1;
                break;
            }

            let mut y = a!(nn - 1, nn - 1);
            let mut w = a!(nn, nn - 1) * a!(nn - 1, nn);

            if l == nn - 1 {
                // Two roots found: a real pair or a complex-conjugate pair.
                let p = 0.5 * (y - x);
                let q = p * p + w;
                let z = q.abs().sqrt();
                x += t;
                if q >= 0.0 {
                    let z = p + sign_of(z, p);
                    wr[nn - 2] = x + z;
                    wr[nn - 1] = if z != 0.0 { x - w / z } else { x + z };
                    wi[nn - 2] = 0.0;
                    wi[nn - 1] = 0.0;
                } else {
                    wr[nn - 2] = x + p;
                    wr[nn - 1] = x + p;
                    wi[nn - 2] = -z;
                    wi[nn - 1] = z;
                }
                nn -= 2;
                break;
            }

            // No root yet: perform another double-shift QR step.
            if its >= MAX_ITERATIONS {
                return None;
            }
            if its > 0 && its % 10 == 0 {
                // Exceptional shift to break (rare) convergence stalls.
                t += x;
                for i in 1..=nn {
                    a!(i, i) -= x;
                }
                let s = a!(nn, nn - 1).abs() + a!(nn - 1, nn - 2).abs();
                x = 0.75 * s;
                y = x;
                w = -0.4375 * s * s;
            }
            its += 1;

            // Form the shift and look for two consecutive small
            // sub-diagonal elements.
            let mut m = nn - 2;
            let (mut p, mut q, mut r);
            loop {
                let z = a!(m, m);
                let r0 = x - z;
                let s0 = y - z;
                p = (r0 * s0 - w) / a!(m + 1, m) + a!(m, m + 1);
                q = a!(m + 1, m + 1) - z - r0 - s0;
                r = a!(m + 2, m + 1);
                let s = p.abs() + q.abs() + r.abs();
                p /= s;
                q /= s;
                r /= s;
                if m == l {
                    break;
                }
                let u = a!(m, m - 1).abs() * (q.abs() + r.abs());
                let v = p.abs() * (a!(m - 1, m - 1).abs() + z.abs() + a!(m + 1, m + 1).abs());
                if u + v == v {
                    break;
                }
                m -= 1;
            }

            for i in (m + 2)..=nn {
                a!(i, i - 2) = 0.0;
                if i != m + 2 {
                    a!(i, i - 3) = 0.0;
                }
            }

            // Double QR step on rows l..nn and columns m..nn.
            for k in m..nn {
                if k != m {
                    p = a!(k, k - 1);
                    q = a!(k + 1, k - 1);
                    r = if k != nn - 1 { a!(k + 2, k - 1) } else { 0.0 };
                    x = p.abs() + q.abs() + r.abs();
                    if x != 0.0 {
                        p /= x;
                        q /= x;
                        r /= x;
                    }
                }

                let s = sign_of((p * p + q * q + r * r).sqrt(), p);
                if s != 0.0 {
                    if k == m {
                        if l != m {
                            a!(k, k - 1) = -a!(k, k - 1);
                        }
                    } else {
                        a!(k, k - 1) = -s * x;
                    }
                    p += s;
                    x = p / s;
                    y = q / s;
                    let z = r / s;
                    q /= p;
                    r /= p;

                    // Row modification
                    for j in k..=nn {
                        let mut pp = a!(k, j) + q * a!(k + 1, j);
                        if k != nn - 1 {
                            pp += r * a!(k + 2, j);
                            a!(k + 2, j) -= pp * z;
                        }
                        a!(k + 1, j) -= pp * y;
                        a!(k, j) -= pp * x;
                    }

                    // Column modification
                    let mmin = if nn < k + 3 { nn } else { k + 3 };
                    for i in l..=mmin {
                        let mut pp = x * a!(i, k) + y * a!(i, k + 1);
                        if k != nn - 1 {
                            pp += z * a!(i, k + 2);
                            a!(i, k + 2) -= pp * r;
                        }
                        a!(i, k + 1) -= pp * q;
                        a!(i, k) -= pp;
                    }
                }
            }
        }
    }

    Some((wr, wi))
}

/// Unit eigenvector of a 10x10 matrix for a known (real) eigenvalue.
///
/// Inverse iteration: `(A - lambda I)` is factorised once (LU with partial
/// pivoting) and a few solves amplify the eigenvector component. The matrix
/// is singular by construction, so vanishing pivots are replaced by a tiny
/// value rather than treated as an error.
#[allow(clippy::needless_range_loop)]
fn eigenvector_by_inverse_iteration_10(a: &[[f64; 10]; 10], eigenvalue: f64) -> Option<[f64; 10]> {
    const N: usize = 10;

    let mut lu = *a;
    let mut scale = eigenvalue.abs();
    for i in 0..N {
        for j in 0..N {
            scale = scale.max(a[i][j].abs());
        }
        lu[i][i] -= eigenvalue;
    }
    let tiny = (scale * 1e-14).max(1e-300);

    // LU factorisation with partial pivoting; `perm[i]` is the original row
    // now stored in row i.
    let mut perm = [0usize; N];
    for (i, p) in perm.iter_mut().enumerate() {
        *p = i;
    }
    for col in 0..N {
        let mut pivot_row = col;
        let mut pivot_val = lu[col][col].abs();
        for row in (col + 1)..N {
            if lu[row][col].abs() > pivot_val {
                pivot_val = lu[row][col].abs();
                pivot_row = row;
            }
        }
        if pivot_row != col {
            lu.swap(col, pivot_row);
            perm.swap(col, pivot_row);
        }
        if lu[col][col].abs() < tiny {
            lu[col][col] = tiny;
        }
        for row in (col + 1)..N {
            let factor = lu[row][col] / lu[col][col];
            lu[row][col] = factor;
            for j in (col + 1)..N {
                lu[row][j] -= factor * lu[col][j];
            }
        }
    }

    // Any start vector with a component along the eigenvector works; fixed
    // values keep the solver deterministic.
    let mut v = [1.0, 0.5, 0.3, 0.7, 0.1, 0.9, 0.4, 0.6, 0.2, 0.8];

    for _ in 0..3 {
        // Solve L U w = P v
        let mut w = [0.0f64; N];
        for i in 0..N {
            w[i] = v[perm[i]];
        }
        for i in 0..N {
            for j in 0..i {
                w[i] -= lu[i][j] * w[j];
            }
        }
        for i in (0..N).rev() {
            for j in (i + 1)..N {
                w[i] -= lu[i][j] * w[j];
            }
            w[i] /= lu[i][i];
        }

        let norm: f64 = w.iter().map(|x| x * x).sum::<f64>().sqrt();
        if !norm.is_finite() || norm < 1e-300 {
            return None;
        }
        for i in 0..N {
            v[i] = w[i] / norm;
        }
    }

    Some(v)
}

/// Compute residual of Essential matrix constraints (used for validation in tests)
#[cfg(test)]
#[allow(clippy::needless_range_loop)]
fn constraint_residual(e: &[[f64; 3]; 3]) -> f64 {
    let mut eet = [[0.0f64; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            for k in 0..3 {
                eet[i][j] += e[i][k] * e[j][k];
            }
        }
    }
    let trace = eet[0][0] + eet[1][1] + eet[2][2];

    let mut eete = [[0.0f64; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            for k in 0..3 {
                eete[i][j] += eet[i][k] * e[k][j];
            }
        }
    }

    let mut residual = 0.0;
    for i in 0..3 {
        for j in 0..3 {
            let diff = 2.0 * eete[i][j] - trace * e[i][j];
            residual += diff * diff;
        }
    }

    let det = e[0][0] * (e[1][1] * e[2][2] - e[1][2] * e[2][1])
        - e[0][1] * (e[1][0] * e[2][2] - e[1][2] * e[2][0])
        + e[0][2] * (e[1][0] * e[2][1] - e[1][1] * e[2][0]);
    residual += det * det;

    residual.sqrt()
}

/// Enforce rank-2 constraint on Essential matrix via SVD
#[allow(clippy::needless_range_loop)]
fn enforce_rank2(e: &[[f64; 3]; 3]) -> Option<Mat3> {
    // Convert to our Mat3 type for SVD
    let mat = super::linalg::Matrix3x3 { data: *e };
    let svd = super::linalg::svd_3x3(&mat);

    // Check singular values are reasonable
    if svd.s[0] < 1e-10 {
        return None;
    }

    // Average first two singular values, set third to 0
    let avg = (svd.s[0] + svd.s[1]) / 2.0;

    // Reconstruct: E = U * diag(avg, avg, 0) * V^T
    let mut e_clean = [[0.0f64; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            e_clean[i][j] = svd.u.data[i][0] * avg * svd.v_t.data[0][j]
                + svd.u.data[i][1] * avg * svd.v_t.data[1][j];
        }
    }

    // Normalize
    let norm: f64 = e_clean
        .iter()
        .flat_map(|row| row.iter())
        .map(|x| x * x)
        .sum::<f64>()
        .sqrt();
    if norm < 1e-10 {
        return None;
    }

    Some(Mat3::new(
        e_clean[0][0] / norm,
        e_clean[0][1] / norm,
        e_clean[0][2] / norm,
        e_clean[1][0] / norm,
        e_clean[1][1] / norm,
        e_clean[1][2] / norm,
        e_clean[2][0] / norm,
        e_clean[2][1] / norm,
        e_clean[2][2] / norm,
    ))
}

/// Compute Essential matrix using 5-point algorithm with RANSAC.
///
/// This is the main entry point for robust 5-point estimation.
///
/// # Arguments
/// * `points1`, `points2` - Corresponding points in normalized camera coordinates
/// * `iterations` - Upper bound on the number of hypotheses. Sampling stops
///   earlier once an all-inlier sample has been drawn with 99% probability.
/// * `threshold` - Inlier threshold: maximum Sampson distance, in the same
///   (normalized) units as the points. For a threshold in pixels divide by the
///   focal length, e.g. `1.0 / fx`.
///
/// # Returns
/// The Essential matrix, refined on its inliers, and the inlier indices.
///
/// Hypotheses are ranked by MSAC cost (truncated squared Sampson distance)
/// rather than by inlier count alone, so among models that explain the same
/// points the best-fitting one wins.
///
/// Returns `None` if no hypothesis could be formed. This includes exactly
/// degenerate motion: with zero translation every `[t]x R` satisfies the
/// constraints and the minimal problem has no isolated solutions.
pub fn compute_essential_5pt_ransac(
    points1: &[Vec2],
    points2: &[Vec2],
    iterations: usize,
    threshold: f64,
) -> Option<(Mat3, Vec<usize>)> {
    if points1.len() < 5 || points1.len() != points2.len() {
        return None;
    }

    let n = points1.len();
    let threshold_sq = threshold * threshold;

    let mut best_e: Option<Mat3> = None;
    let mut best_cost = f64::INFINITY;

    // Simple deterministic RNG for RANSAC
    let mut rng_state: u64 = 12345;
    let next_rand = |state: &mut u64| -> usize {
        *state = state
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((*state >> 33) as usize) % n
    };

    let mut indices = Vec::with_capacity(5);
    let mut sample1 = Vec::with_capacity(5);
    let mut sample2 = Vec::with_capacity(5);

    // With exactly five points there is only one sample to draw.
    let mut iteration_limit = if n == 5 {
        iterations.min(1)
    } else {
        iterations
    };
    let mut iteration = 0;
    while iteration < iteration_limit {
        iteration += 1;

        // Select 5 distinct random points
        indices.clear();
        while indices.len() < 5 {
            let idx = next_rand(&mut rng_state);
            if !indices.contains(&idx) {
                indices.push(idx);
            }
        }

        sample1.clear();
        sample2.clear();
        for &i in &indices {
            sample1.push(points1[i]);
            sample2.push(points2[i]);
        }

        // Up to 10 Essential matrix candidates per sample
        if let Some(result) = compute_essential_5pt(&sample1, &sample2) {
            for e in &result.solutions {
                if let Some((cost, inliers)) =
                    msac_cost(e, points1, points2, threshold_sq, best_cost)
                {
                    if cost < best_cost {
                        best_cost = cost;
                        best_e = Some(*e);

                        let needed = required_iterations(inliers as f64 / n as f64, 5, 0.99);
                        iteration_limit = iteration_limit.min(needed.max(MIN_RANSAC_ITERATIONS));
                    }
                }
            }
        }
    }

    // Refine on all inliers. No linear (8-point) refit here: it is degenerate
    // for planar scenes, which this solver is meant to handle.
    let e = polish_on_inliers(best_e?, points1, points2, threshold_sq, false);

    let inliers: Vec<usize> = (0..n)
        .filter(|&i| sampson_distance(&points1[i], &points2[i], &e) < threshold_sq)
        .collect();

    Some((e, inliers))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_reshape_to_mat3() {
        let v = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0];
        let m = reshape_to_mat3(&v);
        assert_eq!(m[0][0], 1.0);
        assert_eq!(m[1][1], 5.0);
        assert_eq!(m[2][2], 9.0);
    }

    #[test]
    fn test_combine_essential() {
        let e1 = [[1.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]];
        let e2 = [[0.0, 1.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]];
        let e3 = [[0.0, 0.0, 1.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]];
        let e4 = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 0.0]];

        let e = combine_essential(&e1, &e2, &e3, &e4, 1.0, 2.0, 3.0, 4.0);
        assert_eq!(e[0][0], 1.0);
        assert_eq!(e[0][1], 2.0);
        assert_eq!(e[0][2], 3.0);
        assert_eq!(e[1][0], 4.0);
    }

    #[test]
    fn test_constraint_residual_identity() {
        // Identity matrix violates Essential constraints
        let e = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
        let residual = constraint_residual(&e);
        assert!(
            residual > 0.1,
            "Identity should not satisfy Essential constraints"
        );
    }

    #[test]
    fn test_constraint_residual_valid_essential() {
        // A valid Essential matrix has form [t]_x * R
        // For pure translation in x: E = [[0, 0, 0], [0, 0, -1], [0, 1, 0]]
        let e = [[0.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]];
        let residual = constraint_residual(&e);
        assert!(
            residual < 0.1,
            "Valid Essential should satisfy constraints, got {}",
            residual
        );
    }

    #[test]
    fn test_sampson_distance_zero() {
        // For points exactly on the epipolar line, distance should be small
        let e = Mat3::new(0.0, 0.0, 0.0, 0.0, 0.0, -1.0, 0.0, 1.0, 0.0);
        let p1 = Vec2::new(0.0, 0.0);
        let p2 = Vec2::new(0.0, 0.0);

        let d = sampson_distance(&p1, &p2, &e);
        assert!(d < 0.01, "Distance should be small for point at origin");
    }

    #[test]
    fn test_5point_insufficient_points() {
        let points1 = vec![Vec2::new(0.0, 0.0); 4];
        let points2 = vec![Vec2::new(0.0, 0.0); 4];

        let result = compute_essential_5pt(&points1, &points2);
        assert!(result.is_none(), "Should fail with fewer than 5 points");
    }
}
