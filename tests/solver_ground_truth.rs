//! Ground-truth tests for the relative-pose solvers.
//!
//! Every test builds point correspondences from a *known* camera motion and
//! checks that the solvers give that motion back. The unit tests inside the
//! crate check that functions run and return plausible shapes; these check
//! that the answers are right.
//!
//! The numbers asserted here are loose bounds around measured behaviour
//! (medians and 90th percentiles over many random trials), so they flag real
//! regressions without being sensitive to the exact random sequence.

mod common;

use common::*;
use quar_engine::tracker::essential_pure::{
    choose_valid_pose, choose_valid_pose_with_support, compute_essential_matrix,
    compute_essential_ransac, decompose_essential, refine_essential, sampson_distance,
};
use quar_engine::tracker::five_point::{compute_essential_5pt, compute_essential_5pt_ransac};
use quar_engine::tracker::linalg::{svd_3x3, Mat3, Vec2, Vec3};

/// One pixel of the reference camera, in normalized image units.
const ONE_PIXEL: f64 = 1.0 / REFERENCE_FOCAL_PX;

/// A random camera motion: rotation up to `max_rotation_deg` per axis and a
/// translation of the given length in a random direction.
fn random_motion(rng: &mut Rng, max_rotation_deg: f64, baseline: f64) -> (Mat3, Vec3) {
    let r = random_rotation(rng, max_rotation_deg);
    let t = random_direction(rng).scale(baseline);
    (r, t)
}

fn essential_from_pose(r: &Mat3, t: &Vec3) -> Mat3 {
    skew(t).mul(r)
}

// ---------------------------------------------------------------------------
// Decomposition
// ---------------------------------------------------------------------------

#[test]
fn decomposition_of_exact_essential_matrices_returns_the_true_pose() {
    let mut rng = Rng::new(2024);

    for trial in 0..2000 {
        let (r, t) = random_motion(&mut rng, 20.0, 1.0);
        let e = essential_from_pose(&r, &t);

        let solutions = decompose_essential(&e);

        // Every candidate must be a proper rotation with a unit translation.
        for s in &solutions {
            assert!(
                orthonormality_error(&s.rotation) < 1e-9,
                "trial {trial}: candidate rotation is not orthonormal"
            );
            assert!(
                (s.rotation.determinant() - 1.0).abs() < 1e-9,
                "trial {trial}: candidate rotation has determinant {}",
                s.rotation.determinant()
            );
            assert!((s.translation.norm() - 1.0).abs() < 1e-9);
        }

        // The true pose must be one of the four candidates.
        let best_rotation = solutions
            .iter()
            .map(|s| rotation_angle_deg(&r, &s.rotation))
            .fold(f64::MAX, f64::min);
        let best_translation = solutions
            .iter()
            .map(|s| angle_between_deg(&t, &s.translation))
            .fold(f64::MAX, f64::min);
        assert!(
            best_rotation < 1e-5,
            "trial {trial}: closest rotation is {best_rotation}° off"
        );
        assert!(
            best_translation < 1e-5,
            "trial {trial}: closest translation is {best_translation}° off"
        );
    }
}

#[test]
fn pose_selection_picks_the_true_pose_on_exact_data() {
    let mut rng = Rng::new(31);

    for trial in 0..300 {
        let (r, t) = random_motion(&mut rng, 10.0, 0.2);
        let c = make_correspondences(&mut rng, 60, &r, &t, 0.0, 0.0, SceneKind::General);
        let e = essential_from_pose(&r, &t);

        let chosen = choose_valid_pose(&decompose_essential(&e), &c.points1, &c.points2)
            .unwrap_or_else(|| panic!("trial {trial}: no pose selected for valid data"));

        assert!(
            rotation_angle_deg(&r, &chosen.rotation) < 1e-5,
            "trial {trial}: wrong rotation chosen"
        );
        assert!(
            angle_between_deg(&t, &chosen.translation) < 1e-4,
            "trial {trial}: wrong translation chosen"
        );
    }
}

#[test]
fn svd_of_rank_two_matrices_has_orthonormal_factors() {
    // Regression test for the rank decision in svd_3x3: Essential matrices
    // are exactly rank 2, and U must still come out as a full rotation basis.
    let mut rng = Rng::new(5);
    for _ in 0..2000 {
        let (r, t) = random_motion(&mut rng, 30.0, 1.0);
        let e = essential_from_pose(&r, &t);
        let svd = svd_3x3(&e.to_matrix3x3());

        let u = Mat3::from_matrix3x3(&svd.u);
        let v_t = Mat3::from_matrix3x3(&svd.v_t);
        assert!(orthonormality_error(&u) < 1e-10, "U is not orthonormal");
        assert!(orthonormality_error(&v_t) < 1e-10, "V^T is not orthonormal");
        assert!((svd.s[0] - 1.0).abs() < 1e-10 && (svd.s[1] - 1.0).abs() < 1e-10);
        assert!(svd.s[2] < 1e-10);
    }
}

// ---------------------------------------------------------------------------
// Minimal five-point solver
// ---------------------------------------------------------------------------

/// Fraction of random exact 5-point problems for which one of the returned
/// solutions is the true Essential matrix.
fn five_point_recovery_rate(
    seed: u64,
    trials: usize,
    max_rotation_deg: f64,
    scene: SceneKind,
) -> f64 {
    let mut rng = Rng::new(seed);
    let mut recovered = 0;

    for _ in 0..trials {
        let baseline = 0.05 + 0.3 * rng.uniform();
        let (r, t) = random_motion(&mut rng, max_rotation_deg, baseline);
        let c = make_correspondences(&mut rng, 5, &r, &t, 0.0, 0.0, scene);
        let e_true = essential_from_pose(&r, &t);

        if let Some(result) = compute_essential_5pt(&c.points1, &c.points2) {
            assert!(
                result.solutions.len() <= 10,
                "more than 10 solutions returned"
            );

            for e in &result.solutions {
                // Each solution must be a valid Essential matrix...
                let s = svd_3x3(&e.to_matrix3x3()).s;
                assert!(
                    (s[0] - s[1]).abs() < 1e-9 * s[0],
                    "singular values differ: {s:?}"
                );
                assert!(s[2] < 1e-9 * s[0], "not rank 2: {s:?}");
                // ...that satisfies all five epipolar constraints.
                for (p1, p2) in c.points1.iter().zip(c.points2.iter()) {
                    assert!(
                        sampson_distance(p1, p2, e).sqrt() < 1e-7,
                        "a returned solution does not fit its own sample"
                    );
                }
            }

            let closest = result
                .solutions
                .iter()
                .map(|e| essential_distance(e, &e_true))
                .fold(f64::MAX, f64::min);
            if closest < 1e-6 {
                recovered += 1;
            }
        }
    }

    recovered as f64 / trials as f64
}

#[test]
fn five_point_solver_recovers_exact_motion_in_general_scenes() {
    let rate = five_point_recovery_rate(12345, 500, 20.0, SceneKind::General);
    assert!(
        rate >= 0.99,
        "true solution found in only {:.1}% of samples",
        rate * 100.0
    );
}

#[test]
fn five_point_solver_recovers_exact_motion_for_small_rotations() {
    // Frame-to-frame motion: rotations of a degree or two.
    let rate = five_point_recovery_rate(777, 500, 2.0, SceneKind::General);
    assert!(
        rate >= 0.99,
        "true solution found in only {:.1}% of samples",
        rate * 100.0
    );
}

#[test]
fn five_point_solver_recovers_exact_motion_in_planar_scenes() {
    // All points on a floor: the case the 8-point algorithm cannot handle.
    let rate = five_point_recovery_rate(4242, 500, 10.0, SceneKind::Floor);
    assert!(
        rate >= 0.98,
        "true solution found in only {:.1}% of samples",
        rate * 100.0
    );
}

// ---------------------------------------------------------------------------
// Linear eight-point solver
// ---------------------------------------------------------------------------

#[test]
fn eight_point_solver_recovers_exact_motion() {
    let mut rng = Rng::new(99);

    for trial in 0..200 {
        let baseline = 0.05 + 0.3 * rng.uniform();
        let (r, t) = random_motion(&mut rng, 20.0, baseline);
        let c = make_correspondences(&mut rng, 20, &r, &t, 0.0, 0.0, SceneKind::General);

        let e = compute_essential_matrix(&c.points1, &c.points2)
            .unwrap_or_else(|| panic!("trial {trial}: no solution for valid data"));
        let distance = essential_distance(&e, &essential_from_pose(&r, &t));

        // Exact data must give the exact matrix. (Enforcing the singular
        // value constraint in the wrong coordinate system used to leave an
        // error of 1e-3..1e-2 here, i.e. several tenths of a degree.)
        assert!(
            distance < 1e-7,
            "trial {trial}: |E - E_true| = {distance:e}"
        );
    }
}

#[test]
fn eight_point_solver_reports_degenerate_configurations() {
    let mut rng = Rng::new(8);
    let (r, t) = random_motion(&mut rng, 5.0, 0.2);

    // Coplanar points do not determine E linearly.
    let floor = make_correspondences(&mut rng, 30, &r, &t, 0.0, 0.0, SceneKind::Floor);
    assert!(compute_essential_matrix(&floor.points1, &floor.points2).is_none());

    // Neither does a camera that did not move.
    let still = make_correspondences(
        &mut rng,
        30,
        &Mat3::identity(),
        &Vec3::zero(),
        0.0,
        0.0,
        SceneKind::General,
    );
    assert!(compute_essential_matrix(&still.points1, &still.points2).is_none());
}

// ---------------------------------------------------------------------------
// Robust estimation with noise and outliers
// ---------------------------------------------------------------------------

struct RansacStats {
    rotation_errors: Vec<f64>,
    translation_errors: Vec<f64>,
    /// Share of the true correspondences that were kept.
    inlier_recall: Vec<f64>,
    /// Share of the random mismatches that were (wrongly) kept.
    outlier_acceptance: Vec<f64>,
    failures: usize,
}

/// Run RANSAC + decomposition + pose selection on noisy data with mismatches.
fn run_ransac_trials(
    seed: u64,
    trials: usize,
    baseline: f64,
    max_rotation_deg: f64,
    scene: SceneKind,
    five_point: bool,
) -> RansacStats {
    let mut rng = Rng::new(seed);
    let mut stats = RansacStats {
        rotation_errors: Vec::new(),
        translation_errors: Vec::new(),
        inlier_recall: Vec::new(),
        outlier_acceptance: Vec::new(),
        failures: 0,
    };

    for _ in 0..trials {
        let (r, t) = random_motion(&mut rng, max_rotation_deg, baseline);
        let c = make_correspondences(&mut rng, 150, &r, &t, 0.3, 0.2, scene);

        let result: Option<(Mat3, Vec<usize>)> = if five_point {
            compute_essential_5pt_ransac(&c.points1, &c.points2, 100, ONE_PIXEL)
        } else {
            compute_essential_ransac(&c.points1, &c.points2, ONE_PIXEL, 100, 0.99).map(
                |(e, mask)| {
                    let indices = mask
                        .iter()
                        .enumerate()
                        .filter(|(_, &keep)| keep)
                        .map(|(i, _)| i)
                        .collect();
                    (e, indices)
                },
            )
        };

        let Some((e, inliers)) = result else {
            stats.failures += 1;
            continue;
        };

        let in1: Vec<Vec2> = inliers.iter().map(|&i| c.points1[i]).collect();
        let in2: Vec<Vec2> = inliers.iter().map(|&i| c.points2[i]).collect();
        let Some(pose) = choose_valid_pose(&decompose_essential(&e), &in1, &in2) else {
            stats.failures += 1;
            continue;
        };

        stats
            .rotation_errors
            .push(rotation_angle_deg(&r, &pose.rotation));
        if baseline > 0.0 {
            stats
                .translation_errors
                .push(angle_between_deg(&t, &pose.translation));
        }

        let true_total = c.is_inlier.iter().filter(|&&x| x).count() as f64;
        let false_total = c.is_inlier.len() as f64 - true_total;
        let true_kept = inliers.iter().filter(|&&i| c.is_inlier[i]).count() as f64;
        let false_kept = inliers.len() as f64 - true_kept;
        stats.inlier_recall.push(true_kept / true_total);
        if false_total > 0.0 {
            stats.outlier_acceptance.push(false_kept / false_total);
        }
    }

    stats
}

#[test]
fn five_point_ransac_is_accurate_with_noise_and_outliers() {
    // 150 matches, 0.3 px noise, 20% mismatches, 20 cm baseline.
    let mut s = run_ransac_trials(777, 60, 0.20, 5.0, SceneKind::General, true);

    assert_eq!(s.failures, 0, "RANSAC failed on solvable problems");
    let (r_med, r_p90) = (
        percentile(&mut s.rotation_errors, 0.5),
        percentile(&mut s.rotation_errors, 0.9),
    );
    let t_med = percentile(&mut s.translation_errors, 0.5);
    assert!(r_med < 0.15, "median rotation error {r_med:.3}°");
    assert!(r_p90 < 0.6, "90th percentile rotation error {r_p90:.3}°");
    assert!(
        t_med < 2.5,
        "median translation direction error {t_med:.2}°"
    );

    assert!(
        percentile(&mut s.inlier_recall, 0.5) > 0.9,
        "true matches are being rejected"
    );
    assert!(
        percentile(&mut s.outlier_acceptance, 0.5) < 0.15,
        "mismatches are being accepted"
    );
}

#[test]
fn eight_point_ransac_is_accurate_with_noise_and_outliers() {
    let mut s = run_ransac_trials(777, 60, 0.20, 5.0, SceneKind::General, false);

    assert_eq!(s.failures, 0, "RANSAC failed on solvable problems");
    let (r_med, r_p90) = (
        percentile(&mut s.rotation_errors, 0.5),
        percentile(&mut s.rotation_errors, 0.9),
    );
    let t_med = percentile(&mut s.translation_errors, 0.5);
    assert!(r_med < 0.2, "median rotation error {r_med:.3}°");
    assert!(r_p90 < 1.5, "90th percentile rotation error {r_p90:.3}°");
    assert!(
        t_med < 3.0,
        "median translation direction error {t_med:.2}°"
    );
}

#[test]
fn rotation_is_recovered_when_the_camera_does_not_translate() {
    // Pure rotation is the most common handheld motion and is degenerate for
    // the Essential matrix: the translation is undefined. The rotation must
    // still come out right, and never as the 180°-twisted alternative.
    for (label, max_rotation) in [("pure rotation", 5.0), ("no motion", 0.0)] {
        let mut s = run_ransac_trials(555, 60, 0.0, max_rotation, SceneKind::General, true);

        assert_eq!(s.failures, 0, "{label}: no pose returned");
        let worst = percentile(&mut s.rotation_errors, 1.0);
        let median = percentile(&mut s.rotation_errors, 0.5);
        assert!(median < 0.1, "{label}: median rotation error {median:.3}°");
        assert!(worst < 1.0, "{label}: worst rotation error {worst:.3}°");
    }
}

#[test]
fn pose_support_tells_translation_apart_from_pure_rotation() {
    let mut rng = Rng::new(909);
    let mut in_front_share_translating = Vec::new();
    let mut in_front_share_rotating = Vec::new();

    for _ in 0..40 {
        for (baseline, shares) in [
            (0.20, &mut in_front_share_translating),
            (0.0, &mut in_front_share_rotating),
        ] {
            let (r, t) = random_motion(&mut rng, 5.0, baseline);
            let c = make_correspondences(&mut rng, 120, &r, &t, 0.3, 0.0, SceneKind::General);
            let (e, inliers) = compute_essential_5pt_ransac(&c.points1, &c.points2, 100, ONE_PIXEL)
                .expect("solvable problem");
            let in1: Vec<Vec2> = inliers.iter().map(|&i| c.points1[i]).collect();
            let in2: Vec<Vec2> = inliers.iter().map(|&i| c.points2[i]).collect();
            let (_, support) = choose_valid_pose_with_support(&decompose_essential(&e), &in1, &in2)
                .expect("a pose must be selected");
            shares.push(support.in_front as f64 / support.total().max(1) as f64);
        }
    }

    // With a real baseline nearly every point triangulates in front of both
    // cameras; without one most rays are parallel and carry no depth.
    let translating = percentile(&mut in_front_share_translating, 0.5);
    let rotating = percentile(&mut in_front_share_rotating, 0.5);
    assert!(
        translating > 0.9,
        "translating camera: only {:.0}% of points in front",
        translating * 100.0
    );
    assert!(
        rotating < 0.6,
        "rotating camera: {:.0}% of points claim a depth",
        rotating * 100.0
    );
}

#[test]
fn five_point_ransac_fits_planar_scenes() {
    // A floor-only view. Two different motions explain a planar scene equally
    // well (a property of the geometry, not of the solver), so this checks
    // the fit rather than which of the two is returned.
    let mut rng = Rng::new(60);
    for trial in 0..30 {
        let (r, t) = random_motion(&mut rng, 5.0, 0.1);
        let c = make_correspondences(&mut rng, 100, &r, &t, 0.0, 0.0, SceneKind::Floor);

        let (e, inliers) = compute_essential_5pt_ransac(&c.points1, &c.points2, 100, ONE_PIXEL)
            .unwrap_or_else(|| panic!("trial {trial}: no solution for a planar scene"));

        assert_eq!(inliers.len(), 100, "trial {trial}: exact points rejected");
        let worst = c
            .points1
            .iter()
            .zip(c.points2.iter())
            .map(|(p1, p2)| sampson_distance(p1, p2, &e).sqrt())
            .fold(0.0, f64::max);
        assert!(
            worst < 1e-3 * ONE_PIXEL,
            "trial {trial}: residual {:.2e} px",
            worst / ONE_PIXEL
        );
    }
}

// ---------------------------------------------------------------------------
// Refinement and threshold semantics
// ---------------------------------------------------------------------------

#[test]
fn refinement_pulls_a_perturbed_estimate_back_to_the_truth() {
    let mut rng = Rng::new(17);
    let mut before = Vec::new();
    let mut after = Vec::new();

    for _ in 0..40 {
        let (r, t) = random_motion(&mut rng, 5.0, 0.2);
        let c = make_correspondences(&mut rng, 100, &r, &t, 0.3, 0.0, SceneKind::General);

        // Start about a degree away in rotation and five in translation.
        let r_start = random_rotation(&mut rng, 1.0).mul(&r);
        let t_start = t
            .normalize()
            .add(&random_direction(&mut rng).scale(0.09))
            .normalize();
        let e_start = essential_from_pose(&r_start, &t_start);

        let e_refined = refine_essential(&e_start, &c.points1, &c.points2);

        let error_of = |e: &Mat3| {
            decompose_essential(e)
                .iter()
                .map(|s| rotation_angle_deg(&r, &s.rotation))
                .fold(f64::MAX, f64::min)
        };
        before.push(error_of(&e_start));
        after.push(error_of(&e_refined));
    }

    let (before_med, after_med) = (percentile(&mut before, 0.5), percentile(&mut after, 0.5));
    assert!(
        before_med > 0.3,
        "test setup: start should be clearly off ({before_med:.3}°)"
    );
    assert!(
        after_med < 0.1,
        "median rotation error after refinement {after_med:.3}°"
    );
    assert!(percentile(&mut after, 0.9) < 0.3);
}

#[test]
fn ransac_threshold_is_a_distance_in_image_units() {
    // Sideways camera motion: epipolar lines are horizontal, so moving a
    // point vertically in the second image moves it off its line by exactly
    // that amount (Sampson distance = offset / sqrt(2)).
    let r = Mat3::identity();
    let t = Vec3::new(-0.2, 0.0, 0.0);
    let mut rng = Rng::new(3);
    let mut c = make_correspondences(&mut rng, 130, &r, &t, 0.0, 0.0, SceneKind::General);

    // Displace 30 points by 4..12 px, up or down at random. (A uniform shift
    // would itself be consistent with a slightly different camera motion and
    // would not be a set of outliers at all.) Their Sampson distance to the
    // true geometry is at least 4 / sqrt(2) = 2.8 px.
    for i in 100..130 {
        let magnitude_px = 4.0 + 8.0 * rng.uniform();
        let sign = if rng.uniform() < 0.5 { -1.0 } else { 1.0 };
        c.points2[i].y += sign * magnitude_px * ONE_PIXEL;
    }

    // 1 px threshold: every displaced point is rejected, every exact one kept.
    let (_, inliers) =
        compute_essential_5pt_ransac(&c.points1, &c.points2, 200, ONE_PIXEL).expect("solvable");
    assert_eq!(
        inliers.iter().filter(|&&i| i < 100).count(),
        100,
        "exact points rejected at 1 px"
    );
    assert_eq!(
        inliers.iter().filter(|&&i| i >= 100).count(),
        0,
        "displaced points accepted at 1 px"
    );

    let (_, mask) =
        compute_essential_ransac(&c.points1, &c.points2, ONE_PIXEL, 200, 0.99).expect("solvable");
    assert_eq!(mask[..100].iter().filter(|&&keep| keep).count(), 100);
    assert_eq!(mask[100..].iter().filter(|&&keep| keep).count(), 0);

    // The threshold used to be compared against the *squared* distance, which
    // turned "0.001" into roughly 17 px and made everything an inlier.
}
