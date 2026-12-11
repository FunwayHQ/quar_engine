//! Optimization module for Bundle Adjustment and pose refinement.
//!
//! This module implements local bundle adjustment to jointly optimize
//! camera poses and 3D point positions, minimizing reprojection error.
//!
//! Based on the Levenberg-Marquardt algorithm with Huber robust cost.

mod bundle_adjustment;
mod jacobians;
mod levenberg_marquardt;
mod residuals;

pub use bundle_adjustment::{
    optimize_points_only, optimize_pose_only, BAConfig, BAObservation, BAResult, LocalBA,
};
pub use jacobians::{jacobian_wrt_point, jacobian_wrt_pose, JacobianPoint, JacobianPose};
pub use levenberg_marquardt::{LMConfig, LMOptimizer, LMResult};
pub use residuals::{huber_cost, huber_weight, reprojection_residual, ReprojectionError};
