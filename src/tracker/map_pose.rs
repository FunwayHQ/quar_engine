//! The camera's pose from points whose place in the world is known.
//!
//! Two views of unknown points give the direction a camera travelled but not
//! how far, and where the points are far away or lie in a plane they can
//! barely tell travelling from turning. Points that have already been placed
//! in the world say more: the camera is wherever makes them fall where they
//! are seen. That is what this module solves for, starting from a pose that
//! is already roughly right (the two-view estimate, or the previous frame's).
//!
//! The pose is the camera's orientation and position in the world
//! (camera-to-world): a world point `X` is seen at `R^T (X - C)`.

use super::essential_pure::rotation_from_vector;
use super::gyro::rotation_vector;
use super::linalg::{solve_linear, Mat3, Vec2, Vec3};

/// A point nearer the camera than this, in world units, is not used: its
/// direction changes too violently with the pose to steer by.
const NEAREST: f64 = 0.02;

/// Residuals beyond this many standard deviations pull with a constant
/// force instead of a growing one (Huber), so that a few wrong points cannot
/// drag the pose away.
const ROBUST_AT: f64 = 2.5;

/// Most rounds of improvement tried.
const ROUNDS: usize = 10;

/// A rotation believed beforehand (the gyroscope's), and how firmly.
#[derive(Debug, Clone, Copy)]
pub(crate) struct RotationPrior {
    /// Camera-to-world rotation.
    pub rotation: Mat3,
    /// How far it may be from the truth, in radians.
    pub sigma: f64,
}

/// A pose fitted to map points.
#[derive(Debug, Clone)]
pub(crate) struct MapFit {
    /// Camera-to-world rotation.
    pub rotation: Mat3,
    /// The camera's position in the world.
    pub centre: Vec3,
    /// For each point given, whether it falls where it was seen.
    pub fits: Vec<bool>,
    /// How many do.
    pub fitting: usize,
    /// How badly the pose fits: the robust cost of every point, and of the
    /// distance from the prior, in units of the noise. Two fits of the same
    /// points under the same prior compare by this.
    pub misfit: f64,
}

/// Sum of the robust costs of the points for a pose, in units of the noise,
/// each counted by its `weight` (a point of weight 0 is left out).
fn cost_of(
    world: &[Vec3],
    seen: &[Vec2],
    weight: &[f64],
    rotation: &Mat3,
    centre: &Vec3,
    prior: Option<&RotationPrior>,
    noise: f64,
) -> f64 {
    let to_camera = rotation.transpose();
    let mut cost = 0.0;
    for ((point, at), &trust) in world
        .iter()
        .zip(seen.iter())
        .zip(weight.iter())
        .filter(|(_, &trust)| trust > 0.0)
    {
        let p = to_camera.mul_vec(&point.sub(centre));
        if p.z < NEAREST {
            // Behind the camera or on top of it: as bad as a point can be,
            // but a finite amount, so that the sum stays comparable.
            cost += trust * ROBUST_AT * ROBUST_AT * 4.0;
            continue;
        }
        let dx = (p.x / p.z - at.x) / noise;
        let dy = (p.y / p.z - at.y) / noise;
        let r = (dx * dx + dy * dy).sqrt();
        cost += trust
            * if r <= ROBUST_AT {
                r * r
            } else {
                ROBUST_AT * (2.0 * r - ROBUST_AT)
            };
    }
    if let Some(prior) = prior {
        let away = rotation_vector(&prior.rotation.transpose().mul(rotation));
        cost += away.norm_squared() / (prior.sigma * prior.sigma);
    }
    cost
}

/// Fit the camera's pose to points of known position.
///
/// `world[i]` is seen at `seen[i]` (normalized image coordinates). The
/// search starts from `start_rotation` / `start_centre`, which must already
/// be close. `noise` is the standard deviation of an observation and
/// `fits_within` the distance up to which a point counts as fitting, both in
/// normalized image units. With a `prior`, the rotation is also held to it.
/// With `trust`, each point pulls on the pose in proportion to its value
/// there (between 0 and 1): a point whose place in the world is only roughly
/// known should not weigh like one that is well placed.
///
/// Returns `None` if there are too few usable points or the search fails.
#[allow(clippy::too_many_arguments)]
pub(crate) fn pose_from_map(
    world: &[Vec3],
    seen: &[Vec2],
    trust: Option<&[f64]>,
    start_rotation: &Mat3,
    start_centre: &Vec3,
    prior: Option<&RotationPrior>,
    noise: f64,
    fits_within: f64,
) -> Option<MapFit> {
    let n = world.len().min(seen.len());
    if n < 6 || noise <= 0.0 || trust.is_some_and(|trust| trust.len() < n) {
        return None;
    }
    let (world, seen) = (&world[..n], &seen[..n]);

    let fits_at = |rotation: &Mat3, centre: &Vec3| -> Vec<bool> {
        let to_camera = rotation.transpose();
        world
            .iter()
            .zip(seen.iter())
            .map(|(point, at)| {
                let p = to_camera.mul_vec(&point.sub(centre));
                p.z >= NEAREST && (p.x / p.z - at.x).hypot(p.y / p.z - at.y) <= fits_within
            })
            .collect()
    };

    // First with every point, wrong ones held back by the robust cost. That
    // is enough to tell most of them apart, but a group of wrong points that
    // agree with one another (points on something that moves) still pulls a
    // little. So the points that do not fit are then left out altogether and
    // the pose is settled on the rest.
    let everything: Vec<f64> = match trust {
        Some(trust) => trust[..n].iter().map(|t| t.clamp(0.0, 1.0)).collect(),
        None => vec![1.0; n],
    };
    let (rotation, centre) = improve(
        world,
        seen,
        &everything,
        (*start_rotation, *start_centre),
        prior,
        noise,
    );
    let first = fits_at(&rotation, &centre);
    if first.iter().filter(|&&f| f).count() < 6 {
        return None;
    }
    let fitting_only: Vec<f64> = first
        .iter()
        .zip(everything.iter())
        .map(|(&fits, &trust)| if fits { trust } else { 0.0 })
        .collect();
    let (rotation, centre) = improve(world, seen, &fitting_only, (rotation, centre), prior, noise);

    let fits = fits_at(&rotation, &centre);
    let fitting = fits.iter().filter(|&&f| f).count();
    if fitting < 6 || !centre.x.is_finite() || !centre.y.is_finite() || !centre.z.is_finite() {
        return None;
    }
    let misfit = cost_of(world, seen, &everything, &rotation, &centre, prior, noise);
    Some(MapFit {
        rotation,
        centre,
        fits,
        fitting,
        misfit,
    })
}

/// Improve a pose on the points of weight above 0 in `trust`, by damped
/// Gauss-Newton steps on the robust cost.
#[allow(clippy::needless_range_loop)]
fn improve(
    world: &[Vec3],
    seen: &[Vec2],
    trust: &[f64],
    start: (Mat3, Vec3),
    prior: Option<&RotationPrior>,
    noise: f64,
) -> (Mat3, Vec3) {
    let (mut rotation, mut centre) = start;
    let mut cost = cost_of(world, seen, trust, &rotation, &centre, prior, noise);
    let mut damping = 1e-3;

    for _ in 0..ROUNDS {
        // Normal equations for a small turn (in the camera's own axes) and a
        // small move (in the world's): six unknowns.
        let mut h = [[0.0f64; 6]; 6];
        let mut g = [0.0f64; 6];
        let to_camera = rotation.transpose();
        for ((point, at), &trust) in world
            .iter()
            .zip(seen.iter())
            .zip(trust.iter())
            .filter(|(_, &trust)| trust > 0.0)
        {
            let p = to_camera.mul_vec(&point.sub(&centre));
            if p.z < NEAREST {
                continue;
            }
            let inv_z = 1.0 / p.z;
            let (u, v) = (p.x * inv_z, p.y * inv_z);
            let r = [(u - at.x) / noise, (v - at.y) / noise];
            let size = (r[0] * r[0] + r[1] * r[1]).sqrt();
            let weight = trust
                * if size <= ROBUST_AT {
                    1.0
                } else {
                    ROBUST_AT / size
                };

            // How the projection moves with the point in camera axes...
            let du = [inv_z / noise, 0.0, -u * inv_z / noise];
            let dv = [0.0, inv_z / noise, -v * inv_z / noise];
            // ...and how the point in camera axes moves with the pose:
            // p' = p + p x turn - R^T move.
            let mut j = [[0.0f64; 6]; 2];
            for (row, d) in [du, dv].iter().enumerate() {
                // d . (p x turn) = (d x p) . turn
                j[row][0] = d[1] * p.z - d[2] * p.y;
                j[row][1] = d[2] * p.x - d[0] * p.z;
                j[row][2] = d[0] * p.y - d[1] * p.x;
                for k in 0..3 {
                    // -(d^T R^T) = -(R d)
                    j[row][3 + k] = -(rotation.data[k][0] * d[0]
                        + rotation.data[k][1] * d[1]
                        + rotation.data[k][2] * d[2]);
                }
            }
            for a in 0..6 {
                g[a] += weight * (j[0][a] * r[0] + j[1][a] * r[1]);
                for b in a..6 {
                    h[a][b] += weight * (j[0][a] * j[0][b] + j[1][a] * j[1][b]);
                }
            }
        }
        if let Some(prior) = prior {
            // The rotation's distance from the prior grows one for one with
            // the turn, to first order.
            let away = rotation_vector(&prior.rotation.transpose().mul(&rotation)).to_array();
            let firm = 1.0 / (prior.sigma * prior.sigma);
            for k in 0..3 {
                h[k][k] += firm;
                g[k] += firm * away[k];
            }
        }
        for a in 0..6 {
            for b in 0..a {
                h[a][b] = h[b][a];
            }
        }

        // Levenberg-Marquardt: raise the damping until a step helps.
        let mut improved = false;
        let mut settled = false;
        for _ in 0..6 {
            let mut damped = h;
            for k in 0..6 {
                damped[k][k] += damping * (h[k][k] + 1e-9);
            }
            let rhs = [-g[0], -g[1], -g[2], -g[3], -g[4], -g[5]];
            if let Some(step) = solve_linear(&damped, &rhs) {
                let turned =
                    rotation.mul(&rotation_from_vector(&Vec3::new(step[0], step[1], step[2])));
                let moved = centre.add(&Vec3::new(step[3], step[4], step[5]));
                let new_cost = cost_of(world, seen, trust, &turned, &moved, prior, noise);
                if new_cost.is_finite() && new_cost < cost {
                    settled = cost - new_cost <= 1e-9 * cost.max(1e-12);
                    rotation = turned;
                    centre = moved;
                    cost = new_cost;
                    damping = (damping * 0.2).max(1e-9);
                    improved = true;
                    break;
                }
            }
            damping *= 8.0;
        }
        if !improved || settled {
            break;
        }
    }
    (rotation, centre)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Lcg(u64);
    impl Lcg {
        fn next(&mut self) -> f64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((self.0 >> 11) as f64 / (1u64 << 53) as f64) * 2.0 - 1.0
        }
    }

    /// Points scattered in front of a camera, and where a camera at
    /// (`rotation`, `centre`) sees them, with `noise` added.
    fn scene(
        count: usize,
        rotation: &Mat3,
        centre: &Vec3,
        noise: f64,
        flat: bool,
    ) -> (Vec<Vec3>, Vec<Vec2>) {
        let mut rng = Lcg(7);
        let mut world = Vec::new();
        let mut seen = Vec::new();
        while world.len() < count {
            let depth = if flat {
                3.0
            } else {
                2.0 + 2.0 * rng.next().abs()
            };
            let point = Vec3::new(1.4 * rng.next(), 1.0 * rng.next(), depth);
            let p = rotation.transpose().mul_vec(&point.sub(centre));
            if p.z < 0.5 {
                continue;
            }
            world.push(point);
            seen.push(Vec2::new(
                p.x / p.z + noise * rng.next(),
                p.y / p.z + noise * rng.next(),
            ));
        }
        (world, seen)
    }

    fn turn(x: f64, y: f64, z: f64) -> Mat3 {
        rotation_from_vector(&Vec3::new(x, y, z))
    }

    fn angle_deg(a: &Mat3, b: &Mat3) -> f64 {
        rotation_vector(&a.transpose().mul(b)).norm().to_degrees()
    }

    const PIXEL: f64 = 1.0 / 450.0;

    #[test]
    fn exact_points_give_the_exact_pose() {
        let rotation = turn(0.05, -0.12, 0.03);
        let centre = Vec3::new(0.2, -0.05, 0.1);
        let (world, seen) = scene(40, &rotation, &centre, 0.0, false);
        // Start some way off: 3 degrees and 10 cm.
        let start = rotation.mul(&turn(0.03, 0.03, -0.02));
        let fit = pose_from_map(
            &world,
            &seen,
            None,
            &start,
            &Vec3::new(0.12, 0.0, 0.05),
            None,
            0.5 * PIXEL,
            3.0 * PIXEL,
        )
        .expect("a pose");
        assert!(angle_deg(&fit.rotation, &rotation) < 1e-4);
        assert!(fit.centre.sub(&centre).norm() < 1e-5);
        assert_eq!(fit.fitting, 40);
    }

    #[test]
    fn noise_moves_the_pose_only_a_little() {
        let rotation = turn(-0.02, 0.2, 0.0);
        let centre = Vec3::new(-0.3, 0.1, 0.2);
        let (world, seen) = scene(80, &rotation, &centre, 0.5 * PIXEL, false);
        let fit = pose_from_map(
            &world,
            &seen,
            None,
            &rotation,
            &Vec3::new(-0.25, 0.1, 0.15),
            None,
            0.5 * PIXEL,
            3.0 * PIXEL,
        )
        .expect("a pose");
        assert!(angle_deg(&fit.rotation, &rotation) < 0.1);
        assert!(fit.centre.sub(&centre).norm() < 0.01);
    }

    #[test]
    fn wrong_points_are_told_apart_and_do_not_pull() {
        let rotation = turn(0.0, 0.1, 0.0);
        let centre = Vec3::new(0.1, 0.0, 0.0);
        let (world, mut seen) = scene(60, &rotation, &centre, 0.2 * PIXEL, false);
        // A quarter of the points have wandered off by 20 to 40 pixels.
        let mut rng = Lcg(3);
        for i in (0..60).step_by(4) {
            seen[i].x += (30.0 + 10.0 * rng.next()) * PIXEL;
            seen[i].y -= (25.0 + 10.0 * rng.next()) * PIXEL;
        }
        let fit = pose_from_map(
            &world,
            &seen,
            None,
            &turn(0.0, 0.08, 0.0),
            &Vec3::new(0.05, 0.0, 0.0),
            None,
            0.5 * PIXEL,
            3.0 * PIXEL,
        )
        .expect("a pose");
        assert!(angle_deg(&fit.rotation, &rotation) < 0.1);
        assert!(fit.centre.sub(&centre).norm() < 0.01);
        assert_eq!(fit.fitting, 45);
        for i in (0..60).step_by(4) {
            assert!(!fit.fits[i]);
        }
    }

    #[test]
    fn a_roughly_placed_point_pulls_less() {
        // A third of the points are mapped a little off their true places,
        // all the same way and by too little to be told apart as wrong: the
        // sort of error a point has that was placed from two views close
        // together. Counted like the rest, they drag the pose with them;
        // counted for a fifth, they drag it much less.
        let rotation = turn(0.02, -0.05, 0.01);
        let centre = Vec3::new(0.2, -0.1, 0.0);
        let (mut world, seen) = scene(60, &rotation, &centre, 0.2 * PIXEL, false);
        let mut trust = vec![1.0; 60];
        for i in (0..60).step_by(3) {
            world[i] = world[i].add(&Vec3::new(0.012, 0.0, 0.0));
            trust[i] = 0.2;
        }
        let fit_with = |trust: Option<&[f64]>| {
            pose_from_map(
                &world,
                &seen,
                trust,
                &rotation,
                &Vec3::new(0.19, -0.1, 0.01),
                Some(&RotationPrior {
                    rotation,
                    sigma: 0.0005,
                }),
                0.5 * PIXEL,
                3.0 * PIXEL,
            )
            .expect("a pose")
        };
        let alike = fit_with(None);
        let weighed = fit_with(Some(&trust));
        // None of them is thrown out either way.
        assert_eq!(alike.fitting, 60);
        assert_eq!(weighed.fitting, 60);
        let (off_alike, off_weighed) = (
            alike.centre.sub(&centre).norm(),
            weighed.centre.sub(&centre).norm(),
        );
        assert!(
            off_weighed < 0.5 * off_alike,
            "off by {off_weighed:.5} weighed, {off_alike:.5} counted alike"
        );
        // Trust must come with every point.
        assert!(pose_from_map(
            &world,
            &seen,
            Some(&trust[..10]),
            &rotation,
            &centre,
            None,
            0.5 * PIXEL,
            3.0 * PIXEL
        )
        .is_none());
    }

    #[test]
    fn a_prior_settles_what_a_flat_scene_leaves_open() {
        // A wall seen head on: sliding along it and turning look alike, and
        // noise decides between them unless something else does.
        let rotation = turn(0.0, 0.02, 0.0);
        let centre = Vec3::new(0.05, 0.0, 0.0);
        let (world, seen) = scene(60, &rotation, &centre, 0.5 * PIXEL, true);
        let prior = RotationPrior {
            rotation,
            sigma: 0.15f64.to_radians(),
        };
        let free = pose_from_map(
            &world,
            &seen,
            None,
            &Mat3::identity(),
            &Vec3::zero(),
            None,
            0.5 * PIXEL,
            3.0 * PIXEL,
        )
        .expect("a pose");
        let held = pose_from_map(
            &world,
            &seen,
            None,
            &Mat3::identity(),
            &Vec3::zero(),
            Some(&prior),
            0.5 * PIXEL,
            3.0 * PIXEL,
        )
        .expect("a pose");
        assert!(angle_deg(&held.rotation, &rotation) < 0.1);
        assert!(held.centre.sub(&centre).norm() < 0.012);
        // And it is no worse than going without.
        assert!(
            angle_deg(&held.rotation, &rotation) <= angle_deg(&free.rotation, &rotation) + 0.02
        );
    }

    #[test]
    fn too_few_points_give_nothing() {
        let (world, seen) = scene(5, &Mat3::identity(), &Vec3::zero(), 0.0, false);
        assert!(pose_from_map(
            &world,
            &seen,
            None,
            &Mat3::identity(),
            &Vec3::zero(),
            None,
            PIXEL,
            3.0 * PIXEL
        )
        .is_none());
    }

    #[test]
    fn points_behind_the_camera_are_left_out_not_fatal() {
        let rotation = Mat3::identity();
        let centre = Vec3::zero();
        let (mut world, mut seen) = scene(30, &rotation, &centre, 0.0, false);
        for k in 0..4 {
            world.push(Vec3::new(0.1 * k as f64, 0.0, -1.0));
            seen.push(Vec2::new(0.0, 0.0));
        }
        let fit = pose_from_map(
            &world,
            &seen,
            None,
            &turn(0.01, 0.0, 0.0),
            &Vec3::new(0.02, 0.0, 0.0),
            None,
            0.5 * PIXEL,
            3.0 * PIXEL,
        )
        .expect("a pose");
        assert!(angle_deg(&fit.rotation, &rotation) < 1e-3);
        assert_eq!(fit.fitting, 30);
        assert!(fit.fits[30..].iter().all(|f| !f));
    }
}
