//! Pure-Rust linear algebra implementations for WASM compatibility.
//!
//! These implementations avoid nalgebra's generic matrix operations which
//! have WASM type compatibility issues.

/// 9x9 matrix stored in row-major order.
#[derive(Clone, Copy)]
pub struct Matrix9x9 {
    pub data: [[f64; 9]; 9],
}

impl Matrix9x9 {
    /// Create a zero matrix.
    pub fn zeros() -> Self {
        Self {
            data: [[0.0; 9]; 9],
        }
    }

    /// Create an identity matrix.
    pub fn identity() -> Self {
        let mut m = Self::zeros();
        for i in 0..9 {
            m.data[i][i] = 1.0;
        }
        m
    }

    /// Get element at (row, col).
    #[inline]
    pub fn get(&self, row: usize, col: usize) -> f64 {
        self.data[row][col]
    }

    /// Set element at (row, col).
    #[inline]
    pub fn set(&mut self, row: usize, col: usize, val: f64) {
        self.data[row][col] = val;
    }

    /// Matrix inversion using Gauss-Jordan elimination.
    /// Returns None if matrix is singular.
    pub fn try_inverse(&self) -> Option<Self> {
        let mut a = *self;
        let mut inv = Self::identity();

        // Forward elimination with partial pivoting
        for col in 0..9 {
            // Find pivot
            let mut max_row = col;
            let mut max_val = a.data[col][col].abs();
            for row in (col + 1)..9 {
                let val = a.data[row][col].abs();
                if val > max_val {
                    max_val = val;
                    max_row = row;
                }
            }

            // Check for singularity
            if max_val < 1e-14 {
                return None;
            }

            // Swap rows if needed
            if max_row != col {
                a.data.swap(col, max_row);
                inv.data.swap(col, max_row);
            }

            // Scale pivot row
            let pivot = a.data[col][col];
            for j in 0..9 {
                a.data[col][j] /= pivot;
                inv.data[col][j] /= pivot;
            }

            // Eliminate column
            for row in 0..9 {
                if row != col {
                    let factor = a.data[row][col];
                    for j in 0..9 {
                        a.data[row][j] -= factor * a.data[col][j];
                        inv.data[row][j] -= factor * inv.data[col][j];
                    }
                }
            }
        }

        Some(inv)
    }

    /// Multiply matrix by vector.
    #[allow(clippy::needless_range_loop)]
    pub fn mul_vec(&self, v: &[f64; 9]) -> [f64; 9] {
        let mut result = [0.0; 9];
        for i in 0..9 {
            for j in 0..9 {
                result[i] += self.data[i][j] * v[j];
            }
        }
        result
    }
}

/// 4x4 matrix stored in row-major order.
#[derive(Clone, Copy)]
pub struct Matrix4x4 {
    pub data: [[f64; 4]; 4],
}

impl Matrix4x4 {
    /// Create a zero matrix.
    pub fn zeros() -> Self {
        Self {
            data: [[0.0; 4]; 4],
        }
    }

    /// Create an identity matrix.
    pub fn identity() -> Self {
        let mut m = Self::zeros();
        for i in 0..4 {
            m.data[i][i] = 1.0;
        }
        m
    }

    /// Get element at (row, col).
    #[inline]
    pub fn get(&self, row: usize, col: usize) -> f64 {
        self.data[row][col]
    }

    /// Set element at (row, col).
    #[inline]
    pub fn set(&mut self, row: usize, col: usize, val: f64) {
        self.data[row][col] = val;
    }

    /// Matrix inversion using Gauss-Jordan elimination.
    pub fn try_inverse(&self) -> Option<Self> {
        let mut a = *self;
        let mut inv = Self::identity();

        for col in 0..4 {
            // Find pivot
            let mut max_row = col;
            let mut max_val = a.data[col][col].abs();
            for row in (col + 1)..4 {
                let val = a.data[row][col].abs();
                if val > max_val {
                    max_val = val;
                    max_row = row;
                }
            }

            if max_val < 1e-14 {
                return None;
            }

            if max_row != col {
                a.data.swap(col, max_row);
                inv.data.swap(col, max_row);
            }

            let pivot = a.data[col][col];
            for j in 0..4 {
                a.data[col][j] /= pivot;
                inv.data[col][j] /= pivot;
            }

            for row in 0..4 {
                if row != col {
                    let factor = a.data[row][col];
                    for j in 0..4 {
                        a.data[row][j] -= factor * a.data[col][j];
                        inv.data[row][j] -= factor * inv.data[col][j];
                    }
                }
            }
        }

        Some(inv)
    }

    /// Multiply matrix by vector.
    #[allow(clippy::needless_range_loop)]
    pub fn mul_vec(&self, v: &[f64; 4]) -> [f64; 4] {
        let mut result = [0.0; 4];
        for i in 0..4 {
            for j in 0..4 {
                result[i] += self.data[i][j] * v[j];
            }
        }
        result
    }
}

/// 3x3 matrix stored in row-major order.
#[derive(Clone, Copy, Debug)]
pub struct Matrix3x3 {
    pub data: [[f64; 3]; 3],
}

impl Matrix3x3 {
    /// Create a zero matrix.
    pub fn zeros() -> Self {
        Self {
            data: [[0.0; 3]; 3],
        }
    }

    /// Create an identity matrix.
    pub fn identity() -> Self {
        Self {
            data: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        }
    }

    /// Create from row-major array.
    pub fn from_rows(r0: [f64; 3], r1: [f64; 3], r2: [f64; 3]) -> Self {
        Self { data: [r0, r1, r2] }
    }

    /// Get element at (row, col).
    #[inline]
    pub fn get(&self, row: usize, col: usize) -> f64 {
        self.data[row][col]
    }

    /// Set element at (row, col).
    #[inline]
    pub fn set(&mut self, row: usize, col: usize, val: f64) {
        self.data[row][col] = val;
    }

    /// Transpose.
    pub fn transpose(&self) -> Self {
        Self {
            data: [
                [self.data[0][0], self.data[1][0], self.data[2][0]],
                [self.data[0][1], self.data[1][1], self.data[2][1]],
                [self.data[0][2], self.data[1][2], self.data[2][2]],
            ],
        }
    }

    /// Matrix multiplication.
    pub fn mul(&self, other: &Self) -> Self {
        let mut result = Self::zeros();
        for i in 0..3 {
            for j in 0..3 {
                for k in 0..3 {
                    result.data[i][j] += self.data[i][k] * other.data[k][j];
                }
            }
        }
        result
    }

    /// Multiply by vector.
    pub fn mul_vec(&self, v: &[f64; 3]) -> [f64; 3] {
        [
            self.data[0][0] * v[0] + self.data[0][1] * v[1] + self.data[0][2] * v[2],
            self.data[1][0] * v[0] + self.data[1][1] * v[1] + self.data[1][2] * v[2],
            self.data[2][0] * v[0] + self.data[2][1] * v[1] + self.data[2][2] * v[2],
        ]
    }

    /// Determinant.
    pub fn determinant(&self) -> f64 {
        let a = self.data[0][0];
        let b = self.data[0][1];
        let c = self.data[0][2];
        let d = self.data[1][0];
        let e = self.data[1][1];
        let f = self.data[1][2];
        let g = self.data[2][0];
        let h = self.data[2][1];
        let i = self.data[2][2];

        a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    }

    /// Frobenius norm.
    pub fn norm(&self) -> f64 {
        let mut sum = 0.0;
        for i in 0..3 {
            for j in 0..3 {
                sum += self.data[i][j] * self.data[i][j];
            }
        }
        sum.sqrt()
    }

    /// Scale by scalar.
    pub fn scale(&self, s: f64) -> Self {
        let mut result = *self;
        for i in 0..3 {
            for j in 0..3 {
                result.data[i][j] *= s;
            }
        }
        result
    }

    /// From diagonal.
    pub fn from_diagonal(d: [f64; 3]) -> Self {
        Self {
            data: [[d[0], 0.0, 0.0], [0.0, d[1], 0.0], [0.0, 0.0, d[2]]],
        }
    }

    /// Negate all elements.
    pub fn negate(&self) -> Self {
        Self {
            data: [
                [-self.data[0][0], -self.data[0][1], -self.data[0][2]],
                [-self.data[1][0], -self.data[1][1], -self.data[1][2]],
                [-self.data[2][0], -self.data[2][1], -self.data[2][2]],
            ],
        }
    }
}

/// Result of 3x3 SVD: A = U * S * V^T
#[derive(Clone, Debug)]
pub struct Svd3x3 {
    pub u: Matrix3x3,
    pub s: [f64; 3],
    pub v_t: Matrix3x3,
}

/// Compute the SVD of a 3x3 matrix: `A = U * diag(S) * V^T`.
///
/// Uses one-sided (Hestenes) Jacobi rotations applied directly to the columns
/// of `A`. No `A^T A` is formed, so small singular values keep their relative
/// accuracy. The result always satisfies:
///
/// - `U` and `V` are orthonormal for every finite input, including
///   rank-deficient and zero matrices (missing directions are completed with
///   an orthonormal basis, never left as zero or rounding-noise columns);
/// - singular values are non-negative and sorted in descending order.
///
/// Rank is judged *relative* to the largest singular value. This matters for
/// Essential matrices, which are exactly rank 2: their third singular value is
/// pure rounding noise and must not be used to construct the third column of
/// `U` (doing so yields a non-orthogonal `U` and a bogus decomposition).
#[allow(clippy::needless_range_loop)]
pub fn svd_3x3(a: &Matrix3x3) -> Svd3x3 {
    /// Columns are considered orthogonal below this relative threshold.
    const ORTHO_EPS: f64 = 1e-15;
    /// Singular values below `RANK_EPS * s_max` are treated as zero.
    const RANK_EPS: f64 = 1e-13;

    // `g` starts as A; its columns are rotated until mutually orthogonal, at
    // which point g = U * diag(S) and the accumulated rotations give V.
    let mut g = a.data;
    let mut v = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];

    for _sweep in 0..60 {
        let mut rotated = false;

        for &(p, q) in &[(0usize, 1usize), (0, 2), (1, 2)] {
            let mut alpha = 0.0;
            let mut beta = 0.0;
            let mut gamma = 0.0;
            for row in &g {
                alpha += row[p] * row[p];
                beta += row[q] * row[q];
                gamma += row[p] * row[q];
            }

            if gamma == 0.0 || gamma.abs() <= ORTHO_EPS * (alpha * beta).sqrt() {
                continue;
            }
            rotated = true;

            // Rotation angle that makes columns p and q orthogonal.
            let zeta = (beta - alpha) / (2.0 * gamma);
            let t = zeta.signum() / (zeta.abs() + (1.0 + zeta * zeta).sqrt());
            let c = 1.0 / (1.0 + t * t).sqrt();
            let s = c * t;

            for k in 0..3 {
                let gp = g[k][p];
                let gq = g[k][q];
                g[k][p] = c * gp - s * gq;
                g[k][q] = s * gp + c * gq;

                let vp = v[k][p];
                let vq = v[k][q];
                v[k][p] = c * vp - s * vq;
                v[k][q] = s * vp + c * vq;
            }
        }

        if !rotated {
            break;
        }
    }

    let column = |m: &[[f64; 3]; 3], j: usize| [m[0][j], m[1][j], m[2][j]];
    let norms = [
        vec3::norm(&column(&g, 0)),
        vec3::norm(&column(&g, 1)),
        vec3::norm(&column(&g, 2)),
    ];

    // Order columns by descending singular value.
    let mut order = [0usize, 1, 2];
    if norms[order[1]] > norms[order[0]] {
        order.swap(0, 1);
    }
    if norms[order[2]] > norms[order[0]] {
        order.swap(0, 2);
    }
    if norms[order[2]] > norms[order[1]] {
        order.swap(1, 2);
    }

    let s = [norms[order[0]], norms[order[1]], norms[order[2]]];
    let tol = s[0] * RANK_EPS;

    // First left singular vector.
    let g0 = column(&g, order[0]);
    let u0 = if s[0] > 0.0 && s[0].is_finite() {
        [g0[0] / s[0], g0[1] / s[0], g0[2] / s[0]]
    } else {
        [1.0, 0.0, 0.0]
    };

    // Second: the Jacobi column, re-orthogonalized against u0 so that U is
    // orthonormal to machine precision; completed arbitrarily if rank < 2.
    let g1 = column(&g, order[1]);
    let u1 = if s[1] > tol {
        let d = vec3::dot(&g1, &u0);
        let w = [g1[0] - d * u0[0], g1[1] - d * u0[1], g1[2] - d * u0[2]];
        let n = vec3::norm(&w);
        if n > 0.5 * s[1] {
            [w[0] / n, w[1] / n, w[2] / n]
        } else {
            unit_orthogonal_to(&u0)
        }
    } else {
        unit_orthogonal_to(&u0)
    };

    // Third: fixed by orthogonality up to sign. The sign follows the Jacobi
    // column when that column is numerically meaningful (so that s[2] >= 0
    // reproduces A); for rank-deficient input it is a free choice.
    let mut u2 = vec3::cross(&u0, &u1);
    if s[2] > tol {
        let g2 = column(&g, order[2]);
        if vec3::dot(&u2, &g2) < 0.0 {
            u2 = [-u2[0], -u2[1], -u2[2]];
        }
    }

    let u = Matrix3x3 {
        data: [
            [u0[0], u1[0], u2[0]],
            [u0[1], u1[1], u2[1]],
            [u0[2], u1[2], u2[2]],
        ],
    };

    // V^T: rows are the right singular vectors in the same order.
    let mut v_t = Matrix3x3::zeros();
    for (i, &src) in order.iter().enumerate() {
        for k in 0..3 {
            v_t.data[i][k] = v[k][src];
        }
    }

    Svd3x3 { u, s, v_t }
}

/// A unit vector orthogonal to the given unit vector.
fn unit_orthogonal_to(u: &[f64; 3]) -> [f64; 3] {
    // Start from the coordinate axis least aligned with `u`.
    let mut axis = 0;
    if u[1].abs() < u[axis].abs() {
        axis = 1;
    }
    if u[2].abs() < u[axis].abs() {
        axis = 2;
    }
    let mut e = [0.0; 3];
    e[axis] = 1.0;

    let d = vec3::dot(&e, u);
    let w = [e[0] - d * u[0], e[1] - d * u[1], e[2] - d * u[2]];
    let n = vec3::norm(&w);
    if n > 1e-12 {
        [w[0] / n, w[1] / n, w[2] / n]
    } else {
        // Only reachable if `u` is not a unit vector (e.g. zero or NaN).
        e
    }
}

/// Ensure SVD factors U and V^T represent proper rotations (det = +1).
///
/// For Essential matrix decomposition, U and V must have positive determinants.
/// If det(U) < 0, negate the last column of U; if det(V) < 0, negate the last
/// column of V (last row of V^T). The corresponding singular value is also
/// negated to preserve A = U * S * V^T, but for Essential matrices s[2] ≈ 0
/// so this has negligible effect.
pub fn svd_ensure_proper_rotations(svd: &mut Svd3x3) {
    if svd.u.determinant() < 0.0 {
        for row in 0..3 {
            svd.u.data[row][2] = -svd.u.data[row][2];
        }
        svd.s[2] = -svd.s[2];
    }

    // V^T: det(V^T) = det(V). Negate last row of V^T = negate last column of V.
    let v_t_det = svd.v_t.determinant();
    if v_t_det < 0.0 {
        for col in 0..3 {
            svd.v_t.data[2][col] = -svd.v_t.data[2][col];
        }
        svd.s[2] = -svd.s[2];
    }
}

/// Solve `a x = b` for a small dense system, by Gaussian elimination with
/// partial pivoting. Returns `None` if the matrix is singular (or so nearly
/// that the answer would mean nothing).
#[allow(clippy::needless_range_loop)]
pub fn solve_linear<const N: usize>(a: &[[f64; N]; N], b: &[f64; N]) -> Option<[f64; N]> {
    let mut m = *a;
    let mut x = *b;
    let largest = m
        .iter()
        .flat_map(|row| row.iter())
        .fold(0.0f64, |acc, v| acc.max(v.abs()));
    if largest == 0.0 || !largest.is_finite() {
        return None;
    }
    for col in 0..N {
        // The row with the largest entry in this column goes on top.
        let mut pivot = col;
        for row in col + 1..N {
            if m[row][col].abs() > m[pivot][col].abs() {
                pivot = row;
            }
        }
        if m[pivot][col].abs() < 1e-13 * largest {
            return None;
        }
        m.swap(col, pivot);
        x.swap(col, pivot);
        for row in col + 1..N {
            let factor = m[row][col] / m[col][col];
            if factor != 0.0 {
                for k in col..N {
                    m[row][k] -= factor * m[col][k];
                }
                x[row] -= factor * x[col];
            }
        }
    }
    for col in (0..N).rev() {
        let mut sum = x[col];
        for k in col + 1..N {
            sum -= m[col][k] * x[k];
        }
        x[col] = sum / m[col][col];
    }
    x.iter().all(|v| v.is_finite()).then_some(x)
}

/// Eigen-decomposition of a real symmetric `N x N` matrix by cyclic Jacobi
/// rotations.
///
/// Returns `(eigenvalues, eigenvectors)` with eigenvalues in **ascending**
/// order and `eigenvectors[k]` the unit eigenvector belonging to
/// `eigenvalues[k]`. The eigenvectors are mutually orthonormal even when
/// eigenvalues repeat, which makes this suitable for extracting a
/// multi-dimensional null space (e.g. the four smallest eigenvectors of
/// `A^T A` in the five-point algorithm).
///
/// Only the symmetric part of the input is used.
#[allow(clippy::needless_range_loop)]
pub fn jacobi_eigen_symmetric<const N: usize>(a: &[[f64; N]; N]) -> ([f64; N], [[f64; N]; N]) {
    // Work on the symmetric part so slightly asymmetric input cannot derail
    // the rotations.
    let mut m = [[0.0f64; N]; N];
    for i in 0..N {
        for j in 0..N {
            m[i][j] = 0.5 * (a[i][j] + a[j][i]);
        }
    }

    // Accumulated rotations; columns become the eigenvectors.
    let mut v = [[0.0f64; N]; N];
    for i in 0..N {
        v[i][i] = 1.0;
    }

    for _sweep in 0..100 {
        let mut off = 0.0;
        let mut diag = 0.0;
        for p in 0..N {
            diag += m[p][p] * m[p][p];
            for q in (p + 1)..N {
                off += m[p][q] * m[p][q];
            }
        }
        // Converged when the off-diagonal part is negligible (norms are
        // squared here, so 1e-30 corresponds to ~1e-15 relative).
        if off == 0.0 || off <= 1e-30 * diag {
            break;
        }

        for p in 0..N {
            for q in (p + 1)..N {
                let apq = m[p][q];
                if apq == 0.0 {
                    continue;
                }

                let theta = (m[q][q] - m[p][p]) / (2.0 * apq);
                let t = theta.signum() / (theta.abs() + (theta * theta + 1.0).sqrt());
                let c = 1.0 / (t * t + 1.0).sqrt();
                let s = t * c;

                // m <- J^T m J, with J the rotation in the (p, q) plane.
                for k in 0..N {
                    let mkp = m[k][p];
                    let mkq = m[k][q];
                    m[k][p] = c * mkp - s * mkq;
                    m[k][q] = s * mkp + c * mkq;
                }
                for k in 0..N {
                    let mpk = m[p][k];
                    let mqk = m[q][k];
                    m[p][k] = c * mpk - s * mqk;
                    m[q][k] = s * mpk + c * mqk;
                }
                m[p][q] = 0.0;
                m[q][p] = 0.0;

                // v <- v J
                for k in 0..N {
                    let vkp = v[k][p];
                    let vkq = v[k][q];
                    v[k][p] = c * vkp - s * vkq;
                    v[k][q] = s * vkp + c * vkq;
                }
            }
        }
    }

    // Sort ascending by eigenvalue (selection sort; N is tiny).
    let mut order = [0usize; N];
    for (i, o) in order.iter_mut().enumerate() {
        *o = i;
    }
    for i in 0..N {
        let mut best = i;
        for j in (i + 1)..N {
            // NaN-safe: a NaN never compares smaller, so it sinks to the end.
            if m[order[j]][order[j]] < m[order[best]][order[best]] {
                best = j;
            }
        }
        order.swap(i, best);
    }

    let mut values = [0.0f64; N];
    let mut vectors = [[0.0f64; N]; N];
    for (k, &src) in order.iter().enumerate() {
        values[k] = m[src][src];
        for i in 0..N {
            vectors[k][i] = v[i][src];
        }
    }

    (values, vectors)
}

/// Orient an eigenvector so that the sum of its components is non-negative.
///
/// Eigenvectors are only defined up to sign; fixing one keeps results
/// deterministic (and matches the orientation the previous inverse-iteration
/// implementation converged to from its all-ones start vector).
fn orient_eigenvector<const N: usize>(mut v: [f64; N]) -> [f64; N] {
    let sum: f64 = v.iter().sum();
    if sum < 0.0 {
        for x in v.iter_mut() {
            *x = -*x;
        }
    }
    v
}

/// Unit eigenvector for the smallest eigenvalue of a 9x9 symmetric matrix.
///
/// Returns `None` only if the matrix contains non-finite values.
pub fn smallest_eigenvector_9x9(a: &Matrix9x9) -> Option<[f64; 9]> {
    let (values, vectors) = jacobi_eigen_symmetric(&a.data);
    if !values.iter().all(|x| x.is_finite()) {
        return None;
    }
    Some(orient_eigenvector(vectors[0]))
}

/// Unit eigenvector for the smallest eigenvalue of a 4x4 symmetric matrix.
///
/// Returns `None` only if the matrix contains non-finite values.
pub fn smallest_eigenvector_4x4(a: &Matrix4x4) -> Option<[f64; 4]> {
    let (values, vectors) = jacobi_eigen_symmetric(&a.data);
    if !values.iter().all(|x| x.is_finite()) {
        return None;
    }
    Some(orient_eigenvector(vectors[0]))
}

/// 3D vector operations (WASM-compatible replacements for nalgebra)
pub mod vec3 {
    /// Compute the norm (length) of a 3D vector.
    #[inline]
    pub fn norm(v: &[f64; 3]) -> f64 {
        (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
    }

    /// Normalize a 3D vector.
    #[inline]
    pub fn normalize(v: &[f64; 3]) -> [f64; 3] {
        let n = norm(v);
        if n > 1e-12 {
            [v[0] / n, v[1] / n, v[2] / n]
        } else {
            [0.0, 0.0, 0.0]
        }
    }

    /// Dot product of two 3D vectors.
    #[inline]
    pub fn dot(a: &[f64; 3], b: &[f64; 3]) -> f64 {
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    }

    /// Cross product of two 3D vectors.
    #[inline]
    pub fn cross(a: &[f64; 3], b: &[f64; 3]) -> [f64; 3] {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    }
}

/// Matrix-vector operations (WASM-compatible)
pub mod mat3 {
    /// Compute the Frobenius norm of a 3x3 matrix.
    #[inline]
    pub fn norm(m: &[[f64; 3]; 3]) -> f64 {
        let mut sum = 0.0;
        for row in m {
            for &val in row {
                sum += val * val;
            }
        }
        sum.sqrt()
    }
}

// ============================================================================
// Pure-Rust Vector and Matrix Types for WASM Compatibility
// These types completely replace nalgebra types in WASM builds to avoid
// the type mismatch issues caused by nalgebra's generic implementations.
// ============================================================================

/// 2D vector type (WASM-compatible replacement for nalgebra::Vector2)
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Vec2 {
    pub x: f64,
    pub y: f64,
}

impl Vec2 {
    #[inline]
    pub fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }

    #[inline]
    pub fn zero() -> Self {
        Self { x: 0.0, y: 0.0 }
    }

    #[inline]
    pub fn norm_squared(&self) -> f64 {
        self.x * self.x + self.y * self.y
    }

    #[inline]
    pub fn norm(&self) -> f64 {
        self.norm_squared().sqrt()
    }

    #[inline]
    pub fn dot(&self, other: &Self) -> f64 {
        self.x * other.x + self.y * other.y
    }

    #[inline]
    pub fn sub(&self, other: &Self) -> Self {
        Self {
            x: self.x - other.x,
            y: self.y - other.y,
        }
    }
}

/// 3D vector type (WASM-compatible replacement for nalgebra::Vector3)
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Vec3 {
    #[inline]
    pub fn new(x: f64, y: f64, z: f64) -> Self {
        Self { x, y, z }
    }

    #[inline]
    pub fn zero() -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            z: 0.0,
        }
    }

    #[inline]
    pub fn norm_squared(&self) -> f64 {
        self.x * self.x + self.y * self.y + self.z * self.z
    }

    #[inline]
    pub fn norm(&self) -> f64 {
        self.norm_squared().sqrt()
    }

    #[inline]
    pub fn normalize(&self) -> Self {
        let n = self.norm();
        if n > 1e-12 {
            Self {
                x: self.x / n,
                y: self.y / n,
                z: self.z / n,
            }
        } else {
            Self::zero()
        }
    }

    #[inline]
    pub fn dot(&self, other: &Self) -> f64 {
        self.x * other.x + self.y * other.y + self.z * other.z
    }

    #[inline]
    pub fn cross(&self, other: &Self) -> Self {
        Self {
            x: self.y * other.z - self.z * other.y,
            y: self.z * other.x - self.x * other.z,
            z: self.x * other.y - self.y * other.x,
        }
    }

    #[inline]
    pub fn add(&self, other: &Self) -> Self {
        Self {
            x: self.x + other.x,
            y: self.y + other.y,
            z: self.z + other.z,
        }
    }

    #[inline]
    pub fn sub(&self, other: &Self) -> Self {
        Self {
            x: self.x - other.x,
            y: self.y - other.y,
            z: self.z - other.z,
        }
    }

    #[inline]
    pub fn scale(&self, s: f64) -> Self {
        Self {
            x: self.x * s,
            y: self.y * s,
            z: self.z * s,
        }
    }

    #[inline]
    pub fn neg(&self) -> Self {
        Self {
            x: -self.x,
            y: -self.y,
            z: -self.z,
        }
    }

    #[inline]
    pub fn to_array(&self) -> [f64; 3] {
        [self.x, self.y, self.z]
    }

    #[inline]
    pub fn from_array(arr: [f64; 3]) -> Self {
        Self {
            x: arr[0],
            y: arr[1],
            z: arr[2],
        }
    }
}

/// 3x3 matrix type (WASM-compatible replacement for nalgebra::Matrix3)
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Mat3 {
    /// Row-major storage: data[row][col]
    pub data: [[f64; 3]; 3],
}

impl Mat3 {
    #[inline]
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        m00: f64,
        m01: f64,
        m02: f64,
        m10: f64,
        m11: f64,
        m12: f64,
        m20: f64,
        m21: f64,
        m22: f64,
    ) -> Self {
        Self {
            data: [[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]],
        }
    }

    #[inline]
    pub fn zeros() -> Self {
        Self {
            data: [[0.0; 3]; 3],
        }
    }

    #[inline]
    pub fn identity() -> Self {
        Self {
            data: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        }
    }

    #[inline]
    pub fn get(&self, row: usize, col: usize) -> f64 {
        self.data[row][col]
    }

    #[inline]
    pub fn set(&mut self, row: usize, col: usize, val: f64) {
        self.data[row][col] = val;
    }

    /// Matrix-vector multiplication: self * v
    #[inline]
    pub fn mul_vec(&self, v: &Vec3) -> Vec3 {
        Vec3 {
            x: self.data[0][0] * v.x + self.data[0][1] * v.y + self.data[0][2] * v.z,
            y: self.data[1][0] * v.x + self.data[1][1] * v.y + self.data[1][2] * v.z,
            z: self.data[2][0] * v.x + self.data[2][1] * v.y + self.data[2][2] * v.z,
        }
    }

    /// Matrix multiplication: self * other
    pub fn mul(&self, other: &Self) -> Self {
        let mut result = Self::zeros();
        for i in 0..3 {
            for j in 0..3 {
                for k in 0..3 {
                    result.data[i][j] += self.data[i][k] * other.data[k][j];
                }
            }
        }
        result
    }

    /// Transpose
    #[inline]
    pub fn transpose(&self) -> Self {
        Self {
            data: [
                [self.data[0][0], self.data[1][0], self.data[2][0]],
                [self.data[0][1], self.data[1][1], self.data[2][1]],
                [self.data[0][2], self.data[1][2], self.data[2][2]],
            ],
        }
    }

    /// Determinant
    pub fn determinant(&self) -> f64 {
        let a = self.data[0][0];
        let b = self.data[0][1];
        let c = self.data[0][2];
        let d = self.data[1][0];
        let e = self.data[1][1];
        let f = self.data[1][2];
        let g = self.data[2][0];
        let h = self.data[2][1];
        let i = self.data[2][2];

        a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    }

    /// Frobenius norm
    pub fn norm(&self) -> f64 {
        let mut sum = 0.0;
        for i in 0..3 {
            for j in 0..3 {
                sum += self.data[i][j] * self.data[i][j];
            }
        }
        sum.sqrt()
    }

    /// Scale all elements
    pub fn scale(&self, s: f64) -> Self {
        let mut result = *self;
        for i in 0..3 {
            for j in 0..3 {
                result.data[i][j] *= s;
            }
        }
        result
    }

    /// Negate all elements
    pub fn neg(&self) -> Self {
        Self {
            data: [
                [-self.data[0][0], -self.data[0][1], -self.data[0][2]],
                [-self.data[1][0], -self.data[1][1], -self.data[1][2]],
                [-self.data[2][0], -self.data[2][1], -self.data[2][2]],
            ],
        }
    }

    /// Convert to Matrix3x3 (for SVD compatibility)
    pub fn to_matrix3x3(&self) -> Matrix3x3 {
        Matrix3x3 { data: self.data }
    }

    /// Create from Matrix3x3
    pub fn from_matrix3x3(m: &Matrix3x3) -> Self {
        Self { data: m.data }
    }
}

/// Result of Essential matrix decomposition (pure-Rust version)
#[derive(Debug, Clone)]
pub struct EssentialSolution {
    pub rotation: Mat3,
    pub translation: Vec3,
}

/// Convert a 3x3 rotation matrix to a quaternion [x, y, z, w].
///
/// Uses Shepperd's method for numerical stability.
/// Guards against division by zero at 180° rotations by clamping sqrt arguments
/// and falling back to axis-aligned quaternions when s ≈ 0.
pub fn rotation_matrix_to_quaternion(r: &Mat3) -> [f32; 4] {
    let trace = r.data[0][0] + r.data[1][1] + r.data[2][2];

    let (w, x, y, z) = if trace > 0.0 {
        let s = (trace + 1.0).max(0.0).sqrt() * 2.0;
        if s < 1e-6 {
            // Degenerate: return identity
            return [0.0, 0.0, 0.0, 1.0];
        }
        (
            0.25 * s,
            (r.data[2][1] - r.data[1][2]) / s,
            (r.data[0][2] - r.data[2][0]) / s,
            (r.data[1][0] - r.data[0][1]) / s,
        )
    } else if r.data[0][0] > r.data[1][1] && r.data[0][0] > r.data[2][2] {
        let s = (1.0 + r.data[0][0] - r.data[1][1] - r.data[2][2])
            .max(0.0)
            .sqrt()
            * 2.0;
        if s < 1e-6 {
            // 180° about X axis
            return [1.0, 0.0, 0.0, 0.0];
        }
        (
            (r.data[2][1] - r.data[1][2]) / s,
            0.25 * s,
            (r.data[0][1] + r.data[1][0]) / s,
            (r.data[0][2] + r.data[2][0]) / s,
        )
    } else if r.data[1][1] > r.data[2][2] {
        let s = (1.0 + r.data[1][1] - r.data[0][0] - r.data[2][2])
            .max(0.0)
            .sqrt()
            * 2.0;
        if s < 1e-6 {
            // 180° about Y axis
            return [0.0, 1.0, 0.0, 0.0];
        }
        (
            (r.data[0][2] - r.data[2][0]) / s,
            (r.data[0][1] + r.data[1][0]) / s,
            0.25 * s,
            (r.data[1][2] + r.data[2][1]) / s,
        )
    } else {
        let s = (1.0 + r.data[2][2] - r.data[0][0] - r.data[1][1])
            .max(0.0)
            .sqrt()
            * 2.0;
        if s < 1e-6 {
            // 180° about Z axis
            return [0.0, 0.0, 1.0, 0.0];
        }
        (
            (r.data[1][0] - r.data[0][1]) / s,
            (r.data[0][2] + r.data[2][0]) / s,
            (r.data[1][2] + r.data[2][1]) / s,
            0.25 * s,
        )
    };

    let len = (w * w + x * x + y * y + z * z).sqrt();
    if len < 1e-12 {
        return [0.0, 0.0, 0.0, 1.0];
    }
    [
        (x / len) as f32,
        (y / len) as f32,
        (z / len) as f32,
        (w / len) as f32,
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    // ==================== Matrix4x4 Tests ====================

    #[test]
    fn test_matrix4x4_zeros() {
        let m = Matrix4x4::zeros();
        for i in 0..4 {
            for j in 0..4 {
                assert_eq!(m.data[i][j], 0.0);
            }
        }
    }

    #[test]
    fn test_matrix4x4_identity() {
        let m = Matrix4x4::identity();
        for i in 0..4 {
            for j in 0..4 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert_eq!(m.data[i][j], expected);
            }
        }
    }

    #[test]
    fn test_matrix4x4_get_set() {
        let mut m = Matrix4x4::zeros();
        m.set(1, 2, 3.5);
        assert_eq!(m.get(1, 2), 3.5);
    }

    #[test]
    fn test_matrix4x4_mul_vec() {
        let m = Matrix4x4::identity();
        let v = [1.0, 2.0, 3.0, 4.0];
        let result = m.mul_vec(&v);
        assert_eq!(result, v);
    }

    #[test]
    fn test_matrix4x4_inverse_identity() {
        let m = Matrix4x4::identity();
        let inv = m.try_inverse().unwrap();
        for i in 0..4 {
            for j in 0..4 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!((inv.data[i][j] - expected).abs() < 1e-10);
            }
        }
    }

    #[test]
    fn test_matrix4x4_inverse_general() {
        let mut m = Matrix4x4::identity();
        m.data[0][1] = 0.5;
        m.data[1][0] = -0.3;
        m.data[2][3] = 0.7;
        m.data[3][2] = -0.4;

        let inv = m.try_inverse().unwrap();

        // M * M^-1 should be identity
        let mut product = Matrix4x4::zeros();
        for i in 0..4 {
            for j in 0..4 {
                for k in 0..4 {
                    product.data[i][j] += m.data[i][k] * inv.data[k][j];
                }
            }
        }

        for i in 0..4 {
            for j in 0..4 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!(
                    (product.data[i][j] - expected).abs() < 1e-10,
                    "Element ({}, {}): {} != {}",
                    i,
                    j,
                    product.data[i][j],
                    expected
                );
            }
        }
    }

    #[test]
    fn test_matrix4x4_singular_returns_none() {
        let mut m = Matrix4x4::zeros();
        m.data[0][0] = 1.0;
        m.data[1][1] = 1.0;
        // Rows 2 and 3 are zero - singular matrix
        assert!(m.try_inverse().is_none());
    }

    // ==================== Matrix9x9 Tests ====================

    #[test]
    fn test_matrix9x9_zeros() {
        let m = Matrix9x9::zeros();
        for i in 0..9 {
            for j in 0..9 {
                assert_eq!(m.data[i][j], 0.0);
            }
        }
    }

    #[test]
    fn test_matrix9x9_identity() {
        let m = Matrix9x9::identity();
        for i in 0..9 {
            for j in 0..9 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert_eq!(m.data[i][j], expected);
            }
        }
    }

    #[test]
    fn test_matrix9x9_inverse_identity() {
        let m = Matrix9x9::identity();
        let inv = m.try_inverse().unwrap();
        for i in 0..9 {
            for j in 0..9 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!((inv.data[i][j] - expected).abs() < 1e-10);
            }
        }
    }

    #[test]
    fn test_matrix9x9_inverse_general() {
        let mut m = Matrix9x9::identity();
        m.data[0][1] = 0.1;
        m.data[3][5] = -0.2;
        m.data[7][2] = 0.3;
        m.data[8][4] = -0.15;

        let inv = m.try_inverse().unwrap();

        let mut product = Matrix9x9::zeros();
        for i in 0..9 {
            for j in 0..9 {
                for k in 0..9 {
                    product.data[i][j] += m.data[i][k] * inv.data[k][j];
                }
            }
        }

        for i in 0..9 {
            for j in 0..9 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!(
                    (product.data[i][j] - expected).abs() < 1e-10,
                    "Element ({}, {}): {} != {}",
                    i,
                    j,
                    product.data[i][j],
                    expected
                );
            }
        }
    }

    #[test]
    fn test_matrix9x9_mul_vec() {
        let m = Matrix9x9::identity();
        let v = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0];
        let result = m.mul_vec(&v);
        assert_eq!(result, v);
    }

    // ==================== Matrix3x3 Tests ====================

    #[test]
    fn test_matrix3x3_zeros() {
        let m = Matrix3x3::zeros();
        for i in 0..3 {
            for j in 0..3 {
                assert_eq!(m.data[i][j], 0.0);
            }
        }
    }

    #[test]
    fn test_matrix3x3_identity() {
        let m = Matrix3x3::identity();
        for i in 0..3 {
            for j in 0..3 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert_eq!(m.data[i][j], expected);
            }
        }
    }

    #[test]
    fn test_matrix3x3_from_rows() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]);
        assert_eq!(m.get(0, 0), 1.0);
        assert_eq!(m.get(1, 1), 5.0);
        assert_eq!(m.get(2, 2), 9.0);
    }

    #[test]
    fn test_matrix3x3_transpose() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]);
        let t = m.transpose();
        assert_eq!(t.get(0, 1), 4.0);
        assert_eq!(t.get(1, 0), 2.0);
        assert_eq!(t.get(2, 0), 3.0);
    }

    #[test]
    fn test_matrix3x3_mul_identity() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]);
        let i = Matrix3x3::identity();
        let result = m.mul(&i);
        for row in 0..3 {
            for col in 0..3 {
                assert!((result.data[row][col] - m.data[row][col]).abs() < 1e-10);
            }
        }
    }

    #[test]
    fn test_matrix3x3_mul_vec() {
        let m = Matrix3x3::identity();
        let v = [1.0, 2.0, 3.0];
        let result = m.mul_vec(&v);
        assert_eq!(result, v);
    }

    #[test]
    fn test_matrix3x3_determinant_identity() {
        let m = Matrix3x3::identity();
        assert!((m.determinant() - 1.0).abs() < 1e-10);
    }

    #[test]
    fn test_matrix3x3_determinant_general() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 10.0]);
        // det = 1*(5*10-6*8) - 2*(4*10-6*7) + 3*(4*8-5*7) = 1*2 - 2*(-2) + 3*(-3) = 2+4-9 = -3
        assert!((m.determinant() - (-3.0)).abs() < 1e-10);
    }

    #[test]
    fn test_matrix3x3_norm() {
        let m = Matrix3x3::identity();
        // Frobenius norm of identity = sqrt(3)
        assert!((m.norm() - 3.0_f64.sqrt()).abs() < 1e-10);
    }

    #[test]
    fn test_matrix3x3_scale() {
        let m = Matrix3x3::identity();
        let scaled = m.scale(2.0);
        for i in 0..3 {
            assert!((scaled.data[i][i] - 2.0).abs() < 1e-10);
        }
    }

    #[test]
    fn test_matrix3x3_from_diagonal() {
        let m = Matrix3x3::from_diagonal([2.0, 3.0, 4.0]);
        assert_eq!(m.get(0, 0), 2.0);
        assert_eq!(m.get(1, 1), 3.0);
        assert_eq!(m.get(2, 2), 4.0);
        assert_eq!(m.get(0, 1), 0.0);
    }

    // ==================== SVD Tests ====================

    #[test]
    fn test_svd_3x3_identity() {
        let m = Matrix3x3::identity();
        let svd = svd_3x3(&m);

        // Singular values should be [1, 1, 1]
        for i in 0..3 {
            assert!(
                (svd.s[i] - 1.0).abs() < 1e-10,
                "Singular value {}: {} != 1.0",
                i,
                svd.s[i]
            );
        }

        // U and V should be orthogonal
        let ut_u = svd.u.transpose().mul(&svd.u);
        for i in 0..3 {
            for j in 0..3 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!((ut_u.data[i][j] - expected).abs() < 1e-10);
            }
        }
    }

    #[test]
    fn test_svd_3x3_diagonal() {
        let m = Matrix3x3::from_diagonal([3.0, 2.0, 1.0]);
        let svd = svd_3x3(&m);

        // Singular values should be [3, 2, 1] (sorted descending)
        assert!((svd.s[0] - 3.0).abs() < 1e-10);
        assert!((svd.s[1] - 2.0).abs() < 1e-10);
        assert!((svd.s[2] - 1.0).abs() < 1e-10);
    }

    #[test]
    fn test_svd_3x3_reconstruction() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 10.0]);

        let svd = svd_3x3(&m);

        // Reconstruct: A = U * S * V^T
        let s_diag = Matrix3x3::from_diagonal(svd.s);
        let reconstructed = svd.u.mul(&s_diag).mul(&svd.v_t);

        for i in 0..3 {
            for j in 0..3 {
                assert!(
                    (reconstructed.data[i][j] - m.data[i][j]).abs() < 1e-10,
                    "Reconstruction error at ({}, {}): {} != {}",
                    i,
                    j,
                    reconstructed.data[i][j],
                    m.data[i][j]
                );
            }
        }
    }

    #[test]
    fn test_svd_3x3_orthogonal_u() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 10.0]);
        let svd = svd_3x3(&m);

        // U^T * U should be identity
        let ut_u = svd.u.transpose().mul(&svd.u);
        for i in 0..3 {
            for j in 0..3 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!(
                    (ut_u.data[i][j] - expected).abs() < 1e-8,
                    "U not orthogonal at ({}, {}): {}",
                    i,
                    j,
                    ut_u.data[i][j]
                );
            }
        }
    }

    #[test]
    fn test_svd_3x3_orthogonal_v() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 10.0]);
        let svd = svd_3x3(&m);

        // V * V^T should be identity
        let v = svd.v_t.transpose();
        let v_vt = v.mul(&svd.v_t);
        for i in 0..3 {
            for j in 0..3 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!(
                    (v_vt.data[i][j] - expected).abs() < 1e-8,
                    "V not orthogonal at ({}, {}): {}",
                    i,
                    j,
                    v_vt.data[i][j]
                );
            }
        }
    }

    #[test]
    fn test_svd_3x3_singular_values_positive() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 10.0]);
        let svd = svd_3x3(&m);

        for i in 0..3 {
            assert!(
                svd.s[i] >= 0.0,
                "Singular value {} is negative: {}",
                i,
                svd.s[i]
            );
        }
    }

    #[test]
    fn test_svd_3x3_singular_values_sorted() {
        let m = Matrix3x3::from_rows([1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 10.0]);
        let svd = svd_3x3(&m);

        assert!(
            svd.s[0] >= svd.s[1],
            "Singular values not sorted: {} < {}",
            svd.s[0],
            svd.s[1]
        );
        assert!(
            svd.s[1] >= svd.s[2],
            "Singular values not sorted: {} < {}",
            svd.s[1],
            svd.s[2]
        );
    }

    // ==================== Eigenvector Tests ====================

    #[test]
    fn test_smallest_eigenvector_4x4_diagonal() {
        // Diagonal matrix with known eigenvalues
        let mut m = Matrix4x4::zeros();
        m.data[0][0] = 4.0;
        m.data[1][1] = 3.0;
        m.data[2][2] = 2.0;
        m.data[3][3] = 1.0; // Smallest eigenvalue

        let v = smallest_eigenvector_4x4(&m).unwrap();

        // Should be close to [0, 0, 0, ±1]
        assert!(
            v[3].abs() > 0.99,
            "Expected eigenvector for smallest eigenvalue, got {:?}",
            v
        );
    }

    #[test]
    fn test_smallest_eigenvector_4x4_symmetric() {
        // Symmetric positive definite matrix
        let mut m = Matrix4x4::zeros();
        m.data[0][0] = 5.0;
        m.data[1][1] = 4.0;
        m.data[2][2] = 3.0;
        m.data[3][3] = 2.0;
        // Add small off-diagonal terms to make it more interesting
        m.data[0][1] = 0.1;
        m.data[1][0] = 0.1;
        m.data[2][3] = 0.1;
        m.data[3][2] = 0.1;

        let v = smallest_eigenvector_4x4(&m).unwrap();

        // Check it's normalized
        let norm: f64 = v.iter().map(|x| x * x).sum::<f64>().sqrt();
        assert!(
            (norm - 1.0).abs() < 1e-10,
            "Eigenvector not normalized: {}",
            norm
        );

        // Check Av is parallel to v (eigenvalue equation)
        let av = m.mul_vec(&v);
        // Find the eigenvalue
        let mut lambda = 0.0;
        for i in 0..4 {
            if v[i].abs() > 0.1 {
                lambda = av[i] / v[i];
                break;
            }
        }
        // Check all components satisfy Av = λv
        for i in 0..4 {
            assert!(
                (av[i] - lambda * v[i]).abs() < 1e-8,
                "Not an eigenvector at component {}: av={}, lambda*v={}",
                i,
                av[i],
                lambda * v[i]
            );
        }
    }

    #[test]
    fn test_smallest_eigenvector_9x9_diagonal() {
        let mut m = Matrix9x9::zeros();
        for i in 0..9 {
            m.data[i][i] = (9 - i) as f64; // 9, 8, 7, ..., 1
        }

        let v = smallest_eigenvector_9x9(&m).unwrap();

        // Should be close to [0, 0, ..., 0, ±1] (last component)
        assert!(
            v[8].abs() > 0.99,
            "Expected eigenvector for smallest eigenvalue, got {:?}",
            v
        );
    }

    #[test]
    fn test_smallest_eigenvector_9x9_symmetric() {
        let mut m = Matrix9x9::identity();
        // Make eigenvalues different
        for i in 0..9 {
            m.data[i][i] = (i + 1) as f64; // 1, 2, 3, ..., 9
        }
        // Add small off-diagonal terms
        m.data[0][1] = 0.05;
        m.data[1][0] = 0.05;

        let v = smallest_eigenvector_9x9(&m).unwrap();

        // Check it's normalized
        let norm: f64 = v.iter().map(|x| x * x).sum::<f64>().sqrt();
        assert!(
            (norm - 1.0).abs() < 1e-10,
            "Eigenvector not normalized: {}",
            norm
        );
    }

    // ==================== Symmetric Jacobi Eigen Tests ====================

    /// Deterministic pseudo-random values in [-1, 1) for the tests below.
    fn test_rng(seed: &mut u64) -> f64 {
        *seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((*seed >> 11) as f64) / ((1u64 << 52) as f64) - 1.0
    }

    fn assert_orthonormal(m: &Matrix3x3, tol: f64, what: &str) {
        let mtm = m.transpose().mul(m);
        for i in 0..3 {
            for j in 0..3 {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!(
                    (mtm.data[i][j] - expected).abs() < tol,
                    "{} is not orthonormal at ({}, {}): {}",
                    what,
                    i,
                    j,
                    mtm.data[i][j]
                );
            }
        }
    }

    #[test]
    fn test_jacobi_eigen_symmetric_3x3() {
        let m = [[4.0, 1.0, 0.0], [1.0, 3.0, 1.0], [0.0, 1.0, 2.0]];
        let (values, vectors) = jacobi_eigen_symmetric(&m);

        // Ascending order
        assert!(values[0] <= values[1] && values[1] <= values[2]);

        // A v = lambda v for every pair
        for k in 0..3 {
            for i in 0..3 {
                let av: f64 = (0..3).map(|j| m[i][j] * vectors[k][j]).sum();
                assert!(
                    (av - values[k] * vectors[k][i]).abs() < 1e-12,
                    "eigen equation failed for pair {}, component {}",
                    k,
                    i
                );
            }
        }
    }

    #[test]
    fn test_jacobi_eigen_symmetric_diagonal_sorted() {
        let m = [[3.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 2.0]];
        let (values, _) = jacobi_eigen_symmetric(&m);
        assert!((values[0] - 1.0).abs() < 1e-14);
        assert!((values[1] - 2.0).abs() < 1e-14);
        assert!((values[2] - 3.0).abs() < 1e-14);
    }

    #[test]
    fn test_jacobi_eigen_symmetric_null_space_is_orthonormal() {
        // A^T A of a random 5x9 matrix has a 4-dimensional null space. The four
        // smallest eigenvectors must span it and be mutually orthonormal — the
        // property the five-point solver depends on.
        let mut seed = 7u64;
        for _ in 0..50 {
            let mut a = [[0.0f64; 9]; 5];
            for row in a.iter_mut() {
                for x in row.iter_mut() {
                    *x = test_rng(&mut seed);
                }
            }
            let mut ata = [[0.0f64; 9]; 9];
            for i in 0..9 {
                for j in 0..9 {
                    for row in a.iter() {
                        ata[i][j] += row[i] * row[j];
                    }
                }
            }

            let (values, vectors) = jacobi_eigen_symmetric(&ata);
            assert!(
                values[4] > 1e-6,
                "fifth eigenvalue should be clearly non-zero"
            );

            for k in 0..4 {
                // In the null space of A
                for row in a.iter() {
                    let r: f64 = (0..9).map(|j| row[j] * vectors[k][j]).sum();
                    assert!(r.abs() < 1e-12, "vector {} not in null space: {}", k, r);
                }
                // Orthonormal against the others
                for l in 0..4 {
                    let d: f64 = (0..9).map(|j| vectors[k][j] * vectors[l][j]).sum();
                    let expected = if k == l { 1.0 } else { 0.0 };
                    assert!(
                        (d - expected).abs() < 1e-12,
                        "null-space basis not orthonormal"
                    );
                }
            }
        }
    }

    #[test]
    fn test_smallest_eigenvector_of_singular_matrix() {
        // Exactly singular input used to depend on a regularised inverse.
        let mut m = Matrix4x4::zeros();
        m.data[0][0] = 2.0;
        m.data[1][1] = 1.0;
        m.data[2][2] = 3.0;
        // m[3][3] = 0 -> null vector is e3
        let v = smallest_eigenvector_4x4(&m).unwrap();
        assert!(v[3].abs() > 1.0 - 1e-12, "expected e3, got {:?}", v);
    }

    // ==================== SVD Robustness Tests ====================

    #[test]
    fn test_svd_3x3_random_matrices() {
        let mut seed = 11u64;
        for _ in 0..500 {
            let mut m = Matrix3x3::zeros();
            for i in 0..3 {
                for j in 0..3 {
                    m.data[i][j] = 5.0 * test_rng(&mut seed);
                }
            }
            let svd = svd_3x3(&m);

            assert!(svd.s[0] >= svd.s[1] && svd.s[1] >= svd.s[2] && svd.s[2] >= 0.0);
            assert_orthonormal(&svd.u, 1e-12, "U");
            assert_orthonormal(&svd.v_t, 1e-12, "V^T");

            let rebuilt = svd.u.mul(&Matrix3x3::from_diagonal(svd.s)).mul(&svd.v_t);
            for i in 0..3 {
                for j in 0..3 {
                    assert!(
                        (rebuilt.data[i][j] - m.data[i][j]).abs() < 1e-11,
                        "reconstruction error at ({}, {})",
                        i,
                        j
                    );
                }
            }
        }
    }

    #[test]
    fn test_svd_3x3_rank2_essential_matrices() {
        // E = [t]x R is exactly rank 2 with two equal singular values. U must
        // still be a full orthonormal basis: this is the case that used to
        // produce a zero/noise third column and a non-rotation after
        // decomposition.
        let mut seed = 2024u64;
        for _ in 0..2000 {
            let (ax, ay, az) = (
                0.3 * test_rng(&mut seed),
                0.3 * test_rng(&mut seed),
                0.3 * test_rng(&mut seed),
            );
            let rx = Matrix3x3::from_rows(
                [1.0, 0.0, 0.0],
                [0.0, ax.cos(), -ax.sin()],
                [0.0, ax.sin(), ax.cos()],
            );
            let ry = Matrix3x3::from_rows(
                [ay.cos(), 0.0, ay.sin()],
                [0.0, 1.0, 0.0],
                [-ay.sin(), 0.0, ay.cos()],
            );
            let rz = Matrix3x3::from_rows(
                [az.cos(), -az.sin(), 0.0],
                [az.sin(), az.cos(), 0.0],
                [0.0, 0.0, 1.0],
            );
            let r = rx.mul(&ry).mul(&rz);

            let t = vec3::normalize(&[
                test_rng(&mut seed),
                test_rng(&mut seed),
                test_rng(&mut seed) + 1.5,
            ]);
            let tx =
                Matrix3x3::from_rows([0.0, -t[2], t[1]], [t[2], 0.0, -t[0]], [-t[1], t[0], 0.0]);
            let e = tx.mul(&r);

            let svd = svd_3x3(&e);
            assert!((svd.s[0] - 1.0).abs() < 1e-12 && (svd.s[1] - 1.0).abs() < 1e-12);
            assert!(
                svd.s[2] < 1e-12,
                "third singular value should vanish: {}",
                svd.s[2]
            );
            assert_orthonormal(&svd.u, 1e-12, "U");
            assert_orthonormal(&svd.v_t, 1e-12, "V^T");

            // The left null vector of E is the translation direction.
            let u2 = [svd.u.data[0][2], svd.u.data[1][2], svd.u.data[2][2]];
            assert!(
                vec3::dot(&u2, &t).abs() > 1.0 - 1e-10,
                "third column of U should be +-t"
            );
        }
    }

    #[test]
    fn test_svd_3x3_rank1_and_zero() {
        // Rank 1: outer product
        let a = [1.0, 2.0, -1.0];
        let b = [0.5, -1.0, 2.0];
        let mut m = Matrix3x3::zeros();
        for i in 0..3 {
            for j in 0..3 {
                m.data[i][j] = a[i] * b[j];
            }
        }
        let svd = svd_3x3(&m);
        assert!((svd.s[0] - vec3::norm(&a) * vec3::norm(&b)).abs() < 1e-12);
        assert!(svd.s[1] < 1e-12 && svd.s[2] < 1e-12);
        assert_orthonormal(&svd.u, 1e-12, "U (rank 1)");
        assert_orthonormal(&svd.v_t, 1e-12, "V^T (rank 1)");

        // Zero matrix
        let svd = svd_3x3(&Matrix3x3::zeros());
        assert_eq!(svd.s, [0.0, 0.0, 0.0]);
        assert_orthonormal(&svd.u, 1e-12, "U (zero)");
        assert_orthonormal(&svd.v_t, 1e-12, "V^T (zero)");
    }

    #[test]
    fn test_svd_3x3_scale_invariance_of_rank_decision() {
        // The same rank-2 matrix at very different scales must decompose the
        // same way (the old absolute 1e-10 cutoff did not).
        let base = Matrix3x3::from_rows([0.0, -0.3, 0.2], [0.3, 0.0, -0.9], [-0.2, 0.9, 0.0]);
        for &scale in &[1e-9, 1e-3, 1.0, 1e6] {
            let svd = svd_3x3(&base.scale(scale));
            assert_orthonormal(&svd.u, 1e-12, "U (scaled)");
            assert!(svd.s[2] <= 1e-12 * svd.s[0]);
        }
    }

    // ==================== rotation_matrix_to_quaternion Tests ====================

    #[test]
    fn test_rotation_to_quat_identity() {
        let r = Mat3::identity();
        let q = rotation_matrix_to_quaternion(&r);
        // Identity rotation → quaternion [0, 0, 0, 1]
        assert!((q[0]).abs() < 1e-6, "x should be ~0, got {}", q[0]);
        assert!((q[1]).abs() < 1e-6, "y should be ~0, got {}", q[1]);
        assert!((q[2]).abs() < 1e-6, "z should be ~0, got {}", q[2]);
        assert!((q[3] - 1.0).abs() < 1e-6, "w should be ~1, got {}", q[3]);
    }

    #[test]
    fn test_rotation_to_quat_180_about_x() {
        // 180° about X: diag(1, -1, -1)
        let r = Mat3::new(1.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, -1.0);
        let q = rotation_matrix_to_quaternion(&r);
        let len = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
        assert!(
            (len - 1.0).abs() < 1e-6,
            "quaternion should be unit, len={}",
            len
        );
        // Should be ±[1,0,0,0]
        assert!(
            (q[0].abs() - 1.0).abs() < 1e-4,
            "x should be ±1, got {}",
            q[0]
        );
        assert!(q[3].abs() < 1e-4, "w should be ~0, got {}", q[3]);
    }

    #[test]
    fn test_rotation_to_quat_180_about_y() {
        // 180° about Y: diag(-1, 1, -1)
        let r = Mat3::new(-1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, -1.0);
        let q = rotation_matrix_to_quaternion(&r);
        let len = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
        assert!(
            (len - 1.0).abs() < 1e-6,
            "quaternion should be unit, len={}",
            len
        );
        assert!(
            (q[1].abs() - 1.0).abs() < 1e-4,
            "y should be ±1, got {}",
            q[1]
        );
        assert!(q[3].abs() < 1e-4, "w should be ~0, got {}", q[3]);
    }

    #[test]
    fn test_rotation_to_quat_180_about_z() {
        // 180° about Z: diag(-1, -1, 1)
        let r = Mat3::new(-1.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 1.0);
        let q = rotation_matrix_to_quaternion(&r);
        let len = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
        assert!(
            (len - 1.0).abs() < 1e-6,
            "quaternion should be unit, len={}",
            len
        );
        assert!(
            (q[2].abs() - 1.0).abs() < 1e-4,
            "z should be ±1, got {}",
            q[2]
        );
        assert!(q[3].abs() < 1e-4, "w should be ~0, got {}", q[3]);
    }

    #[test]
    fn test_rotation_to_quat_near_180() {
        // 179.9° about X — should not produce NaN
        let angle = 179.9_f64.to_radians();
        let c = angle.cos();
        let s = angle.sin();
        let r = Mat3::new(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
        let q = rotation_matrix_to_quaternion(&r);
        let len = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
        assert!(
            (len - 1.0).abs() < 1e-4,
            "quaternion should be unit, len={}",
            len
        );
        assert!(!q[0].is_nan() && !q[1].is_nan() && !q[2].is_nan() && !q[3].is_nan());
    }

    #[test]
    fn test_rotation_to_quat_degenerate_zero_matrix() {
        // Zero matrix (degenerate, not a valid rotation) — should not panic
        let r = Mat3::new(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
        let q = rotation_matrix_to_quaternion(&r);
        let len = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
        assert!(
            (len - 1.0).abs() < 1e-4,
            "quaternion should be unit even for degenerate input, len={}",
            len
        );
        assert!(!q[0].is_nan() && !q[1].is_nan() && !q[2].is_nan() && !q[3].is_nan());
    }

    #[test]
    fn test_solve_linear() {
        let a = [[4.0, -2.0, 1.0], [3.0, 6.0, -4.0], [2.0, 1.0, 8.0]];
        let x = [1.5, -2.0, 0.25];
        let mut b = [0.0; 3];
        for i in 0..3 {
            b[i] = a[i][0] * x[0] + a[i][1] * x[1] + a[i][2] * x[2];
        }
        let solved = solve_linear(&a, &b).expect("a solution");
        for i in 0..3 {
            assert!((solved[i] - x[i]).abs() < 1e-12);
        }
        // A zero on the diagonal needs the rows exchanged.
        let swapped = [[0.0, 1.0], [1.0, 0.0]];
        assert_eq!(solve_linear(&swapped, &[2.0, 3.0]), Some([3.0, 2.0]));
        // Two equal rows have no single answer.
        assert!(solve_linear(&[[1.0, 2.0], [1.0, 2.0]], &[1.0, 1.0]).is_none());
        assert!(solve_linear(&[[0.0, 0.0], [0.0, 0.0]], &[0.0, 0.0]).is_none());
    }
}
