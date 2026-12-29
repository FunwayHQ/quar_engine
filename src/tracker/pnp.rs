//! The camera's pose from points whose place in the world is known, with no
//! idea beforehand where the camera is.
//!
//! `map_pose` fits a pose that is already roughly right. When the tracker has
//! lost its place (the lens was covered while the phone was carried
//! somewhere else), nothing says roughly where it is: what it has are
//! matches between corners of the picture and points of its map, by their
//! appearance alone, some of them wrong. Three right matches fix the camera
//! up to four ways (`pose_from_three`, the "lambda twist" solution of
//! Persson and Nordberg, ECCV 2018); drawing triples at random until a pose
//! that many matches agree with turns up sorts the right ones from the
//! wrong (`pose_from_points`, RANSAC).
//!
//! A pose is the camera's orientation and position in the world
//! (camera-to-world), as everywhere in the tracker: a world point `X` is
//! seen along `R^T (X - C)`.

use super::essential_pure::{required_iterations, rotation_from_vector, MIN_RANSAC_ITERATIONS};
use super::linalg::{jacobi_eigen_symmetric, solve_linear, svd_3x3, Mat3, Vec2, Vec3};
use super::map_pose::pose_from_map;
use crate::order;

/// A point nearer than this to the camera (in the units of the world
/// points) is taken to be behind it: no pose is believed that puts a point
/// on top of the camera.
const NEAREST: f64 = 1e-9;

/// A camera's pose in the world.
#[derive(Debug, Clone, Copy)]
pub struct CameraPose {
    /// Camera-to-world rotation.
    pub rotation: Mat3,
    /// The camera's position in the world.
    pub centre: Vec3,
}

/// What `pose_from_points` found.
#[derive(Debug, Clone)]
pub struct PointsFit {
    /// Camera-to-world rotation.
    pub rotation: Mat3,
    /// The camera's position in the world.
    pub centre: Vec3,
    /// For each match given, whether the pose puts its point where it was
    /// seen.
    pub inliers: Vec<bool>,
    /// How many do.
    pub count: usize,
}

/// The poses of a camera that sees the world points `world[i]` along the
/// sight lines `towards[i]` (in the camera's frame: X right, Y down, Z ahead;
/// any length but zero). Up to four, every one with all three points in
/// front of the camera; none where the three points are in a line or two
/// sight lines are one.
pub fn pose_from_three(towards: &[Vec3; 3], world: &[Vec3; 3]) -> Vec<CameraPose> {
    let mut poses = Vec::new();
    let [y1, y2, y3] = [
        towards[0].normalize(),
        towards[1].normalize(),
        towards[2].normalize(),
    ];
    if [y1, y2, y3]
        .iter()
        .any(|y| !y.norm().is_finite() || y.norm() < 0.5)
    {
        return poses;
    }
    let [x1, x2, x3] = *world;

    // The three distances along the sight lines, l1 to l3, are such that
    // the points they reach are as far apart as the world points are:
    //   l_i^2 + l_j^2 + b_ij l_i l_j = a_ij
    let b12 = -2.0 * y1.dot(&y2);
    let b13 = -2.0 * y1.dot(&y3);
    let b23 = -2.0 * y2.dot(&y3);
    let d12 = x1.sub(&x2);
    let d13 = x1.sub(&x3);
    let d23 = x2.sub(&x3);
    let d12xd13 = d12.cross(&d13);
    let a12 = d12.norm_squared();
    let a13 = d13.norm_squared();
    let a23 = d23.norm_squared();
    let size = a12.max(a13).max(a23);
    // Points in a line (or on top of each other) do not fix a pose.
    if size.is_nan() || size <= 0.0 || d12xd13.norm_squared() <= 1e-18 * size * size {
        return poses;
    }

    // Two of the three equations, as quadratic forms in (l1, l2, l3), are
    // combined into one that is degenerate (a pair of planes through the
    // origin): its weight `g` is a root of a cubic.
    let c31 = -0.5 * b13;
    let c23 = -0.5 * b23;
    let c12 = -0.5 * b12;
    let blob = c12 * c23 * c31 - 1.0;
    let s31_squared = 1.0 - c31 * c31;
    let s23_squared = 1.0 - c23 * c23;
    let s12_squared = 1.0 - c12 * c12;
    let p3 = a13 * (a23 * s31_squared - a13 * s23_squared);
    let p2 = 2.0 * blob * a23 * a13
        + a13 * (2.0 * a12 + a13) * s23_squared
        + a23 * (a23 - a12) * s31_squared;
    let p1 = a23 * (a13 - a23) * s12_squared
        - a12 * a12 * s23_squared
        - 2.0 * a12 * (blob * a23 + a13 * s23_squared);
    let p0 = a12 * (a12 * s23_squared - a23 * s12_squared);
    let g = if p3.abs() >= 1e-12 * size * size * size {
        cubic_root(p2 / p3, p1 / p3, p0 / p3)
    } else if p0.abs() >= 1e-12 * size * size * size {
        // The cubic's leading term vanishes: its roots are the inverses of
        // those of the reversed cubic.
        let r = cubic_root(p1 / p0, p2 / p0, p3 / p0);
        if r.abs() < 1e-300 {
            return poses;
        }
        1.0 / r
    } else {
        return poses;
    };
    if !g.is_finite() {
        return poses;
    }

    let a = [
        [a23 * (1.0 - g), 0.5 * a23 * b12, -0.5 * a23 * b13 * g],
        [
            0.5 * a23 * b12,
            a23 - a12 + a13 * g,
            0.5 * b23 * (a13 * g - a12),
        ],
        [
            -0.5 * a23 * b13 * g,
            0.5 * b23 * (a13 * g - a12),
            g * (a13 - a23) - a12,
        ],
    ];
    // Its eigenvalues: one is zero; the other two have opposite signs, and
    // the degenerate form is the pair of planes along the eigenvectors of
    // those two, mixed by `v`.
    let (values, vectors) = jacobi_eigen_symmetric(&a);
    let mut order = [0usize, 1, 2];
    order::sort_by(&mut order, |&i| -values[i].abs());
    let (l0, l1) = (values[order[0]], values[order[1]]);
    if l0 == 0.0 {
        return poses;
    }
    let (e0, e1) = (vectors[order[0]], vectors[order[1]]);
    let v = (-l1 / l0).max(0.0).sqrt();

    let mut depths: Vec<[f64; 3]> = Vec::with_capacity(4);
    for s in [v, -v] {
        // On the plane, l1 = w0 l2 + w1 l3.
        let across = s * e1[0] - e0[0];
        if across.abs() < 1e-300 {
            continue;
        }
        let w2 = 1.0 / across;
        let w0 = (e0[1] - s * e1[1]) * w2;
        let w1 = (e0[2] - s * e1[2]) * w2;
        // Put into the second equation, that leaves a quadratic in the ratio
        // tau = l3 / l2.
        let under = (a13 - a12) * w1 * w1 - a12 * b13 * w1 - a12;
        if under.abs() < 1e-300 {
            continue;
        }
        let a_inv = 1.0 / under;
        let b = (a13 * b12 * w1 - a12 * b13 * w0 - 2.0 * w0 * w1 * (a12 - a13)) * a_inv;
        let c = ((a13 - a12) * w0 * w0 + a13 * b12 * w0 + a13) * a_inv;
        for tau in quadratic_roots(b, c) {
            if tau <= 0.0 {
                continue;
            }
            // And the third equation gives l2.
            let d = a23 / (tau * (b23 + tau) + 1.0);
            if d <= 0.0 || !d.is_finite() {
                continue;
            }
            let l2 = d.sqrt();
            let l3 = tau * l2;
            let l1 = w0 * l2 + w1 * l3;
            if l1 >= 0.0 {
                depths.push([l1, l2, l3]);
            }
        }
    }

    // The world points as columns, and the inverse, for the rotation.
    let x = Mat3::new(
        d12.x, d13.x, d12xd13.x, d12.y, d13.y, d12xd13.y, d12.z, d13.z, d12xd13.z,
    );
    let Some(x_inv) = inverse(&x) else {
        return poses;
    };
    for l in depths {
        let l = refine_depths(l, [a12, a13, a23], [b12, b13, b23]);
        if l.iter().any(|value| value.is_nan() || *value <= NEAREST) {
            continue;
        }
        let ry1 = y1.scale(l[0]);
        let ry2 = y2.scale(l[1]);
        let ry3 = y3.scale(l[2]);
        let yd1 = ry1.sub(&ry2);
        let yd2 = ry1.sub(&ry3);
        let yd1xd2 = yd1.cross(&yd2);
        let y = Mat3::new(
            yd1.x, yd2.x, yd1xd2.x, yd1.y, yd2.y, yd1xd2.y, yd1.z, yd2.z, yd1xd2.z,
        );
        // World to camera: a point X is at R X + T in the camera's frame.
        let Some(r) = nearest_rotation(&y.mul(&x_inv)) else {
            continue;
        };
        let t = ry1.sub(&r.mul_vec(&x1));
        let rotation = r.transpose();
        let centre = rotation.mul_vec(&t).neg();
        if [x1, x2, x3]
            .iter()
            .all(|point| r.mul_vec(point).add(&t).z > NEAREST)
        {
            poses.push(CameraPose { rotation, centre });
        }
    }
    poses
}

/// The pose that most of the matches agree with: `world[i]` is the place of
/// the point seen at `seen[i]` (normalized image coordinates). A match
/// counts as agreeing where the pose puts its point within `threshold`
/// (normalized units) of where it was seen. Triples of matches are drawn
/// (at most `most_tries`; fewer once a pose is found that enough agree with
/// to be sure of it, by `confidence`), each pose is scored over all the
/// matches, and the best is fitted again to those that agree with it.
/// `seed` makes the draws repeatable. `None` with fewer than four matches,
/// or where no triple gives a pose that four agree with.
pub fn pose_from_points(
    seen: &[Vec2],
    world: &[Vec3],
    threshold: f64,
    confidence: f64,
    most_tries: usize,
    seed: u64,
) -> Option<PointsFit> {
    let n = seen.len().min(world.len());
    if n < 4 || threshold.is_nan() || threshold <= 0.0 {
        return None;
    }
    let (seen, world) = (&seen[..n], &world[..n]);
    let towards: Vec<Vec3> = seen.iter().map(|at| Vec3::new(at.x, at.y, 1.0)).collect();
    let threshold_sq = threshold * threshold;

    let mut state = seed ^ 0x9e37_79b9_7f4a_7c15;
    let mut best: Option<(f64, CameraPose)> = None;
    let mut needed = most_tries;
    let mut tries = 0;
    while tries < needed.max(MIN_RANSAC_ITERATIONS).min(most_tries) {
        tries += 1;
        let i = next_index(&mut state, n);
        let mut j = next_index(&mut state, n - 1);
        if j >= i {
            j += 1;
        }
        let mut k = next_index(&mut state, n - 2);
        for taken in sorted_pair(i, j) {
            if k >= taken {
                k += 1;
            }
        }
        for pose in pose_from_three(
            &[towards[i], towards[j], towards[k]],
            &[world[i], world[j], world[k]],
        ) {
            let abort_above = best.as_ref().map_or(f64::INFINITY, |(cost, _)| *cost);
            let Some((cost, count)) = score(&pose, seen, world, threshold_sq, abort_above) else {
                continue;
            };
            if best.as_ref().is_none_or(|(best_cost, _)| cost < *best_cost) {
                best = Some((cost, pose));
                needed = required_iterations(count as f64 / n as f64, 3, confidence);
            }
        }
    }
    let (mut cost, mut pose) = best?;

    // The pose from three matches carries their noise: it is fitted again to
    // every match that agrees with it, and kept if that fits them all better.
    for _ in 0..2 {
        let agree: Vec<usize> = (0..n)
            .filter(|&i| error_sq(&pose, &seen[i], &world[i]) < threshold_sq)
            .collect();
        if agree.len() < 6 {
            break;
        }
        let some_world: Vec<Vec3> = agree.iter().map(|&i| world[i]).collect();
        let some_seen: Vec<Vec2> = agree.iter().map(|&i| seen[i]).collect();
        let Some(fit) = pose_from_map(
            &some_world,
            &some_seen,
            None,
            &pose.rotation,
            &pose.centre,
            None,
            threshold / 2.5,
            threshold,
        ) else {
            break;
        };
        let refitted = CameraPose {
            rotation: fit.rotation,
            centre: fit.centre,
        };
        match score(&refitted, seen, world, threshold_sq, cost) {
            Some((refitted_cost, _)) if refitted_cost < cost => {
                cost = refitted_cost;
                pose = refitted;
            }
            _ => break,
        }
    }

    let inliers: Vec<bool> = (0..n)
        .map(|i| error_sq(&pose, &seen[i], &world[i]) < threshold_sq)
        .collect();
    let count = inliers.iter().filter(|inlier| **inlier).count();
    (count >= 4).then_some(PointsFit {
        rotation: pose.rotation,
        centre: pose.centre,
        inliers,
        count,
    })
}

/// The squared distance in the picture between where `pose` puts `point`
/// and where it was seen; infinite for a point behind the camera.
fn error_sq(pose: &CameraPose, seen: &Vec2, point: &Vec3) -> f64 {
    let p = pose.rotation.transpose().mul_vec(&point.sub(&pose.centre));
    if p.z <= NEAREST {
        return f64::INFINITY;
    }
    let (dx, dy) = (p.x / p.z - seen.x, p.y / p.z - seen.y);
    dx * dx + dy * dy
}

/// MSAC cost of a pose over all matches (each squared error, cut off at
/// `threshold_sq`), and how many are within it; `None` as soon as the cost
/// reaches `abort_above`.
fn score(
    pose: &CameraPose,
    seen: &[Vec2],
    world: &[Vec3],
    threshold_sq: f64,
    abort_above: f64,
) -> Option<(f64, usize)> {
    let mut cost = 0.0;
    let mut count = 0;
    for (at, point) in seen.iter().zip(world.iter()) {
        let e = error_sq(pose, at, point);
        if e < threshold_sq {
            cost += e;
            count += 1;
        } else {
            cost += threshold_sq;
        }
        if cost >= abort_above {
            return None;
        }
    }
    Some((cost, count))
}

/// Deterministic pseudo-random index below `n`.
fn next_index(state: &mut u64, n: usize) -> usize {
    *state = state
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1_442_695_040_888_963_407);
    ((*state >> 33) as usize) % n.max(1)
}

fn sorted_pair(a: usize, b: usize) -> [usize; 2] {
    if a < b {
        [a, b]
    } else {
        [b, a]
    }
}

/// A real root of `x^3 + b x^2 + c x + d`: one of the outer ones, where the
/// cubic crosses zero most steeply. Newton's method from a starting point
/// that the shape of the cubic suggests, with bisection where that fails.
fn cubic_root(b: f64, c: f64, d: f64) -> f64 {
    let f = |x: f64| ((x + b) * x + c) * x + d;
    let slope = |x: f64| (3.0 * x + 2.0 * b) * x + c;
    let mut r = if b * b > 3.0 * c * (1.0 + 1e-12) + 1e-300 {
        // Two turning points: start beside the outer root on the side
        // where the cubic crosses.
        let v = (b * b - 3.0 * c).sqrt();
        let t1 = (-b - v) / 3.0;
        let k = f(t1);
        if k > 0.0 {
            t1 - (k / v).sqrt()
        } else {
            let t2 = (-b + v) / 3.0;
            t2 + (-f(t2) / v).max(0.0).sqrt()
        }
    } else {
        let start = -b / 3.0;
        if slope(start).abs() < 1e-4 {
            start + 1.0
        } else {
            start
        }
    };
    let scale = 1.0 + b.abs().max(c.abs()).max(d.abs());
    for _ in 0..50 {
        let fx = f(r);
        if fx.abs() <= 1e-15 * scale {
            break;
        }
        let fpx = slope(r);
        if fpx == 0.0 || !fpx.is_finite() {
            break;
        }
        let step = fx / fpx;
        r -= step;
        if step.abs() <= 1e-15 * (1.0 + r.abs()) {
            break;
        }
    }
    if r.is_finite() && f(r).abs() <= 1e-8 * scale * (1.0 + r.abs()).powi(3) {
        return r;
    }
    // Bisection within Cauchy's bound on the roots, where a cubic always
    // changes sign.
    let (mut low, mut high) = (-scale, scale);
    for _ in 0..200 {
        let middle = 0.5 * (low + high);
        if f(middle) < 0.0 {
            low = middle;
        } else {
            high = middle;
        }
    }
    0.5 * (low + high)
}

/// The real roots of `x^2 + b x + c`, computed without cancellation.
fn quadratic_roots(b: f64, c: f64) -> Vec<f64> {
    let disc = b * b - 4.0 * c;
    if disc.is_nan() || disc < 0.0 {
        return Vec::new();
    }
    let q = -0.5 * (b + b.signum() * disc.sqrt());
    if q == 0.0 {
        return vec![0.0];
    }
    vec![q, c / q]
}

/// A few rounds of Newton's method on the three distance equations: the
/// distances found along the way carry the rounding of each step.
fn refine_depths(mut l: [f64; 3], a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    let residual = |l: &[f64; 3]| {
        [
            l[0] * l[0] + l[1] * l[1] + b[0] * l[0] * l[1] - a[0],
            l[0] * l[0] + l[2] * l[2] + b[1] * l[0] * l[2] - a[1],
            l[1] * l[1] + l[2] * l[2] + b[2] * l[1] * l[2] - a[2],
        ]
    };
    let size = |r: &[f64; 3]| r[0].abs() + r[1].abs() + r[2].abs();
    let mut r = residual(&l);
    for _ in 0..5 {
        if size(&r) <= 1e-15 * (a[0] + a[1] + a[2]) {
            break;
        }
        let j = [
            [2.0 * l[0] + b[0] * l[1], 2.0 * l[1] + b[0] * l[0], 0.0],
            [2.0 * l[0] + b[1] * l[2], 0.0, 2.0 * l[2] + b[1] * l[0]],
            [0.0, 2.0 * l[1] + b[2] * l[2], 2.0 * l[2] + b[2] * l[1]],
        ];
        let Some(step) = solve_linear(&j, &r) else {
            break;
        };
        let next = [l[0] - step[0], l[1] - step[1], l[2] - step[2]];
        let next_r = residual(&next);
        if size(&next_r) >= size(&r) {
            break;
        }
        l = next;
        r = next_r;
    }
    l
}

/// The inverse of a 3x3 matrix, by its adjugate; `None` if it is singular.
fn inverse(m: &Mat3) -> Option<Mat3> {
    let d = &m.data;
    let det = m.determinant();
    if !det.is_finite() || det.abs() <= 1e-300 {
        return None;
    }
    let cof =
        |r0: usize, r1: usize, c0: usize, c1: usize| d[r0][c0] * d[r1][c1] - d[r0][c1] * d[r1][c0];
    Some(
        Mat3::new(
            cof(1, 2, 1, 2),
            -cof(0, 2, 1, 2),
            cof(0, 1, 1, 2),
            -cof(1, 2, 0, 2),
            cof(0, 2, 0, 2),
            -cof(0, 1, 0, 2),
            cof(1, 2, 0, 1),
            -cof(0, 2, 0, 1),
            cof(0, 1, 0, 1),
        )
        .scale(1.0 / det),
    )
}

/// The rotation nearest to `m` (which should be nearly one already).
fn nearest_rotation(m: &Mat3) -> Option<Mat3> {
    let svd = svd_3x3(&m.to_matrix3x3());
    let u = Mat3::from_matrix3x3(&svd.u);
    let v_t = Mat3::from_matrix3x3(&svd.v_t);
    let mut r = u.mul(&v_t);
    if r.determinant() < 0.0 {
        let mut u_flipped = u;
        for row in 0..3 {
            u_flipped.data[row][2] = -u_flipped.data[row][2];
        }
        r = u_flipped.mul(&v_t);
    }
    r.data.iter().flatten().all(|x| x.is_finite()).then_some(r)
}

/// The poses, with the camera held level, from which two points of the world
/// are seen where they are: `rays` are the sightings turned into axes that
/// have the world's `up`, and what is not known is the turn about it
/// (`heading`) and where the camera is. At most two of them.
fn poses_from_two(rays: [Vec3; 2], world: [Vec3; 2], up: &Vec3) -> Vec<(f64, Vec3)> {
    // World 1 less world 2 is the turned `far1 ray1 - far2 ray2`: as high, and
    // as long along the ground.
    let level = |v: &Vec3| v.sub(&up.scale(v.dot(up)));
    let apart = world[0].sub(&world[1]);
    let (high, long) = (apart.dot(up), level(&apart));
    let (high0, high1) = (rays[0].dot(up), rays[1].dot(up));
    let (flat0, flat1) = (level(&rays[0]), level(&rays[1]));
    // far0 = (high + far1 high1) / high0, or the other way round where the
    // second ray is the steeper.
    let swap = high1.abs() > high0.abs();
    let (high, long, high0, high1, flat0, flat1) = if swap {
        (-high, long.scale(-1.0), high1, high0, flat1, flat0)
    } else {
        (high, long, high0, high1, flat0, flat1)
    };
    if high0.abs() < 1e-3 {
        return Vec::new();
    }
    let still = flat0.scale(high / high0);
    let going = flat0.scale(high1 / high0).sub(&flat1);
    let (a, b, c) = (
        going.dot(&going),
        still.dot(&going),
        still.dot(&still) - long.dot(&long),
    );
    let root = b * b - a * c;
    if root < 0.0 || a < 1e-12 {
        return Vec::new();
    }
    let mut poses = Vec::new();
    for sign in [-1.0, 1.0] {
        let far1 = (-b + sign * root.sqrt()) / a;
        let far0 = (high + far1 * high1) / high0;
        if far0 <= 0.0 || far1 <= 0.0 {
            continue;
        }
        let from = still.add(&going.scale(far1));
        let heading = from.cross(&long).dot(up).atan2(from.dot(&long));
        let turn = rotation_from_vector(&up.scale(heading));
        let (ray, point) = if swap {
            (rays[1], world[1])
        } else {
            (rays[0], world[0])
        };
        poses.push((heading, point.sub(&turn.mul_vec(&ray.scale(far0)))));
    }
    poses
}

/// As `pose_from_points`, where gravity holds the orientation but for the
/// heading: `held` is the orientation so far, `up` the world's. Two points say
/// the rest, and a turn cannot be traded for a step, as three points of one
/// wall or table let it. Returns the heading's change, and the pose.
pub fn pose_held_level(
    seen: &[Vec2],
    world: &[Vec3],
    held: &Mat3,
    up: &Vec3,
    threshold: f64,
    tries: usize,
    seed: u64,
) -> Option<(f64, PointsFit)> {
    let n = seen.len();
    if n < 4 {
        return None;
    }
    let ray = |i: usize| held.mul_vec(&Vec3::new(seen[i].x, seen[i].y, 1.0));
    let mut state = seed ^ 0x9e37_79b9_7f4a_7c15;
    let mut best: Option<(f64, usize, f64, CameraPose)> = None;
    for _ in 0..tries {
        let i = next_index(&mut state, n);
        let mut j = next_index(&mut state, n - 1);
        if j >= i {
            j += 1;
        }
        for (heading, centre) in poses_from_two([ray(i), ray(j)], [world[i], world[j]], up) {
            let rotation = rotation_from_vector(&up.scale(heading)).mul(held);
            let pose = CameraPose { rotation, centre };
            let least = best.as_ref().map_or(f64::INFINITY, |(cost, ..)| *cost);
            if let Some((cost, count)) = score(&pose, seen, world, threshold * threshold, least) {
                if cost < least {
                    best = Some((cost, count, heading, pose));
                }
            }
        }
    }
    let (_, count, heading, pose) = best?;
    let inliers = (0..n)
        .map(|i| error_sq(&pose, &seen[i], &world[i]) < threshold * threshold)
        .collect();
    Some((
        heading,
        PointsFit {
            rotation: pose.rotation,
            centre: pose.centre,
            inliers,
            count,
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rot(axis: Vec3, angle: f64) -> Mat3 {
        let a = axis.normalize();
        let (s, c) = angle.sin_cos();
        let t = 1.0 - c;
        Mat3::new(
            t * a.x * a.x + c,
            t * a.x * a.y - s * a.z,
            t * a.x * a.z + s * a.y,
            t * a.x * a.y + s * a.z,
            t * a.y * a.y + c,
            t * a.y * a.z - s * a.x,
            t * a.x * a.z - s * a.y,
            t * a.y * a.z + s * a.x,
            t * a.z * a.z + c,
        )
    }

    #[test]
    fn three_points_give_back_the_pose_they_were_seen_from() {
        let rotation = rot(Vec3::new(0.3, 1.0, -0.2), 0.7);
        let centre = Vec3::new(0.4, -0.3, -2.0);
        let world = [
            Vec3::new(0.5, 0.2, 1.0),
            Vec3::new(-0.7, 0.4, 1.8),
            Vec3::new(0.1, -0.6, 1.3),
        ];
        let towards = world.map(|x| rotation.transpose().mul_vec(&x.sub(&centre)));
        let poses = pose_from_three(&towards, &world);
        assert!(!poses.is_empty() && poses.len() <= 4);
        let angle = |a: &Mat3, b: &Mat3| {
            let m = a.transpose().mul(b);
            ((m.data[0][0] + m.data[1][1] + m.data[2][2] - 1.0) / 2.0)
                .clamp(-1.0, 1.0)
                .acos()
        };
        let best = poses
            .iter()
            .map(|pose| pose.centre.sub(&centre).norm() + angle(&pose.rotation, &rotation))
            .fold(f64::INFINITY, f64::min);
        assert!(best < 1e-6, "nearest pose {best}");
    }

    /// Held level by gravity, two points say the rest: among many wrong pairs
    /// as well, and on one wall, where three points trade a turn for a step.
    #[test]
    fn held_level_the_heading_and_the_place_are_found_among_wrong_pairs() {
        let up = Vec3::new(0.1, -0.99, 0.05).normalize();
        let held = rot(Vec3::new(1.0, 0.2, 0.0), 0.4);
        let truly = rot(up, 0.3).mul(&held);
        let centre = Vec3::new(1.5, 0.2, -0.7);
        let mut state = 5u64;
        let mut dice = || next_index(&mut state, 2001) as f64 / 1000.0 - 1.0;
        let (mut seen, mut world) = (Vec::new(), Vec::new());
        for k in 0..30 {
            // The points of a wall, three metres ahead of the camera.
            let sight = Vec3::new(0.6 * dice(), 0.6 * dice(), 1.0);
            let ahead = truly.mul_vec(&sight.scale(3.0 / sight.z));
            world.push(centre.add(&ahead));
            seen.push(if k < 12 {
                Vec2::new(sight.x, sight.y)
            } else {
                Vec2::new(0.6 * dice(), 0.6 * dice())
            });
        }
        let (heading, fit) =
            pose_held_level(&seen, &world, &held, &up, 0.01, 600, 1).expect("a pose");
        assert!((heading - 0.3).abs() < 1e-6, "{heading}");
        assert!(fit.centre.sub(&centre).norm() < 1e-6);
        assert!(fit.inliers[..12].iter().all(|fits| *fits) && fit.count < 16);
    }

    #[test]
    fn points_in_a_line_give_no_pose() {
        let world = [
            Vec3::new(0.0, 0.0, 2.0),
            Vec3::new(0.5, 0.0, 2.0),
            Vec3::new(1.0, 0.0, 2.0),
        ];
        assert!(pose_from_three(&world, &world).is_empty());
    }

    #[test]
    fn the_cubic_root_is_a_root() {
        for (b, c, d) in [
            (0.0, 0.0, -1.0),
            (-6.0, 11.0, -6.0),
            (3.0, 3.0, 1.0),
            (1e3, -2.0, 5.0),
            (0.0, -1e-6, 1e-9),
        ] {
            let r = cubic_root(b, c, d);
            let f = ((r + b) * r + c) * r + d;
            assert!(
                f.abs() < 1e-6 * (1.0 + r.abs().powi(3)),
                "{b} {c} {d}: {r} gives {f}"
            );
        }
    }

    #[test]
    fn the_inverse_inverts() {
        let m = Mat3::new(2.0, 1.0, 0.5, -1.0, 3.0, 0.2, 0.4, -0.3, 1.5);
        let product = m.mul(&inverse(&m).expect("invertible"));
        for (i, row) in product.data.iter().enumerate() {
            for (j, value) in row.iter().enumerate() {
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!((value - expected).abs() < 1e-12);
            }
        }
        assert!(inverse(&Mat3::zeros()).is_none());
    }
}
