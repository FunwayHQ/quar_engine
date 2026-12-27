//! Following a picture from one frame to the next, once it has been found.
//!
//! Looking for a picture afresh in every frame (corners, descriptions,
//! matching, a homography fitted to matches some of which are chance) costs
//! a few milliseconds a picture and places its corners a few pixels
//! differently each time. Once found, a picture is followed instead:
//!
//! - its points are carried on from the last frame by optical flow, which
//!   says roughly where the picture is now (`predict`);
//! - each point is then looked for about where that puts it, by comparing
//!   the picture itself, drawn as the camera should see it there, with the
//!   frame (`measure`);
//! - the homography is fitted to what is found (`measure_and_fit`), or for
//!   a label round a bottle or a cup, its object's pose (`fit_placed`).
//!
//! Every point is measured against the picture, not against the frame
//! before, so errors do not add up from frame to frame.

use super::curved::Placed;
use super::template::{ImageTemplate, Mip};
use crate::tracker::homography::{
    apply_homography, compute_homography, homography_from_four, invert_normalization_transform,
    normalize_points,
};
use crate::tracker::linalg::{solve_linear, Mat3, Vec2, Vec3};
use crate::tracker::map_pose::pose_from_map;
use crate::tracker::{build_pyramid, GrayImage, LucasKanadeTracker, Point2};

/// Most points of a picture measured in a frame, and how closely they may
/// lie, as a share of the picture's size in the frame. A photograph's
/// corners gather where it has detail (none in a plain sky): spaced a tenth
/// of the picture apart, the demo picture seen a third of its registered
/// size gave 19, and the flow 9, too few to follow it.
const MEASURED: (usize, f64) = (64, 0.07);

/// Most points the flow carries on, and how closely: enough to say roughly
/// where the picture is (each costs as much as two measured).
const CARRIED: (usize, f64) = (24, 0.1);

/// Corners found at template levels up to this many times finer than the
/// size the picture is seen at are measured too, and up to...
const FINER_LEVELS: f64 = 4.0;

/// ...this many times coarser. A corner of a finer level is often still a
/// corner seen smaller, and if it is not, its patch does not match and it
/// is left out; most of a template's corners are of its finest levels (the
/// demo picture's: 354 of 1070 at its own size, 32 at a third of it).
const COARSER_LEVELS: f64 = 1.45;

/// Half the side of the patch compared, in pixels of the frame (9 by 9).
const HALF_PATCH: i32 = 4;

/// Pixels in a patch.
const PATCH_PIXELS: usize = ((2 * HALF_PATCH + 1) * (2 * HALF_PATCH + 1)) as usize;

/// A point counts as found where the picture's patch and the frame's are
/// this much alike (normalised cross-correlation).
const ALIKE: f64 = 0.75;

/// A patch of the picture with less contrast than this (standard deviation,
/// grey levels) says too little to be looked for.
const LEAST_CONTRAST: f64 = 4.0;

/// A point fits the homography where it falls within this many pixels of
/// where it was found.
const FITS_WITHIN: f64 = 2.0;

/// A point fits the flow's homography within this many pixels.
const FLOW_FITS_WITHIN: f64 = 3.0;

/// Fewest points found and fitting for the picture to count as followed
/// (and fewest carried on by the flow)...
const FEWEST: usize = 12;

/// ...and the least share of the points looked for.
const LEAST_SHARE: f64 = 0.4;

/// Tries at a homography from four points. Most points are right here: with
/// four in five right, 25 tries miss an all-right four once in thirty
/// thousand.
const FIT_TRIES: usize = 25;

/// Rounds of refining a homography on the points' distances.
const REFINE_ROUNDS: usize = 5;

/// A point of a curved label is measured only where its surface faces the
/// camera this squarely or more (the cosine of the angle between them, here
/// 60 degrees): further round, the picture is squeezed too thin to compare,
/// and a point there says little of how the label is turned. Made-up labels
/// followed along the ground-truth test's three paths came out 0.09 to 0.21
/// px out (rms) with this, 0.15 to 0.20 at 72 degrees and 0.15 to 0.26 at 46.
const LEAST_FACING: f64 = 0.5;

/// How many times a curved label's patch is put right on its surface after
/// it is drawn through the Jacobian (see `measure_and_fit`): on the same
/// paths, 0.09 to 0.21 px out against 0.13 to 0.26 without.
const ONTO_THE_SURFACE: usize = 2;

/// How far a measured point may be from where a label's pose puts it, as
/// the noise the pose is fitted for (pixels).
const NOISE_PX: f64 = 0.7;

/// A frame as the follower reads it: its grey, and its pyramid for the flow.
pub(crate) struct Frame {
    pub grey: Vec<u8>,
    pub width: usize,
    pub height: usize,
    pub pyramid: Vec<GrayImage>,
}

/// Levels of the pyramid the flow runs on: a picture swept 45 px between
/// frames is still followed (the ground-truth test's fast sweep; at 51 it is
/// lost now and then), a label round a bottle 39 px (lost at 43).
pub(crate) const FLOW_LEVELS: u32 = 4;

/// Side of the window the flow compares, in pixels. The flow need only land
/// within the measuring's search (`SEARCH_WHILE_FOLLOWING`, 3 px): 11
/// follows as 15 did, at half the cost.
const FLOW_WINDOW: u32 = 11;

impl Frame {
    pub fn new(grey: Vec<u8>, width: usize, height: usize) -> Self {
        let image = GrayImage::new(grey.clone(), width as u32, height as u32);
        let pyramid = build_pyramid(&image, FLOW_LEVELS);
        Self {
            grey,
            width,
            height,
            pyramid,
        }
    }

    fn at(&self, x: i32, y: i32) -> f64 {
        self.grey[y as usize * self.width + x as usize] as f64
    }
}

/// Where a picture is seen in a frame.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Seen {
    /// A flat picture: its pixels to the frame's.
    Flat(Mat3),
    /// A label round a cylinder or a cone, by its object's pose.
    Curved(Placed),
}

impl Seen {
    /// Where the picture's pixel `p` is seen in the frame: None where it is
    /// out of sight (behind the camera, or round the far side of its
    /// object).
    pub fn at(&self, p: &Vec2) -> Option<Vec2> {
        match self {
            Seen::Flat(h) => {
                let q = apply_homography(h, p);
                (q.x.is_finite() && q.y.is_finite()).then_some(q)
            }
            Seen::Curved(placed) => placed.at(p),
        }
    }

    /// Frame pixels per picture pixel about the picture's pixel `p`, row by
    /// row: [dx/du, dx/dv, dy/du, dy/dv].
    pub fn jacobian(&self, p: &Vec2) -> Option<[f64; 4]> {
        match self {
            Seen::Flat(h) => {
                let m = &h.data;
                let w = m[2][0] * p.x + m[2][1] * p.y + m[2][2];
                if !w.is_finite() || w.abs() < 1e-12 {
                    return None;
                }
                let x = (m[0][0] * p.x + m[0][1] * p.y + m[0][2]) / w;
                let y = (m[1][0] * p.x + m[1][1] * p.y + m[1][2]) / w;
                Some([
                    (m[0][0] - x * m[2][0]) / w,
                    (m[0][1] - x * m[2][1]) / w,
                    (m[1][0] - y * m[2][0]) / w,
                    (m[1][1] - y * m[2][1]) / w,
                ])
            }
            Seen::Curved(placed) => placed.jacobian(p),
        }
    }

    /// How much the frame enlarges the picture about its pixel `p` (the
    /// square root of the Jacobian's determinant there).
    pub fn scale_at(&self, p: &Vec2) -> f64 {
        self.jacobian(p)
            .map_or(f64::NAN, |j| (j[0] * j[3] - j[1] * j[2]).abs().sqrt())
    }

    /// The pixel of the picture its size in the frame is judged by: the
    /// middle of a flat picture, the middle of a label's column that faces
    /// the camera.
    pub fn reference(&self, template: &ImageTemplate) -> Vec2 {
        match self {
            Seen::Flat(_) => template.center(),
            Seen::Curved(placed) => placed.shape.facing_point(&placed.camera_centre()),
        }
    }

    /// The size of the part of the picture that can be in view, in the
    /// picture's pixels (the square root of its area): all of a flat
    /// picture, the columns of a curved label that face the camera.
    fn extent(&self, template: &ImageTemplate) -> f64 {
        let (width, height) = (template.image_width as f64, template.image_height as f64);
        match self {
            Seen::Flat(_) => (width * height).sqrt(),
            Seen::Curved(placed) => placed
                .columns_in_view()
                .map_or(0.0, |(first, last)| ((last - first) * height).sqrt()),
        }
    }

    /// Whether the picture's pixel `p` can be measured: on a curved label,
    /// where its surface faces the camera squarely enough.
    fn measurable(&self, p: &Vec2) -> bool {
        match self {
            Seen::Flat(_) => true,
            Seen::Curved(placed) => placed.facing(p) >= LEAST_FACING,
        }
    }
}

/// How a picture was followed into a frame.
#[derive(Debug, Clone)]
pub(crate) struct Followed {
    /// Where it is.
    pub seen: Seen,
    /// Points found and fitting.
    pub inliers: usize,
    /// Points looked for.
    pub looked_for: usize,
}

/// How much `h` enlarges the picture about the point `p` (the square root
/// of its Jacobian's determinant there).
pub(crate) fn local_scale(h: &Mat3, p: &Vec2) -> f64 {
    Seen::Flat(*h).scale_at(p)
}

/// The inverse of a 3x3 matrix, if it has one.
fn inverse(m: &Mat3) -> Option<Mat3> {
    let a = &m.data;
    let c =
        |r0: usize, c0: usize, r1: usize, c1: usize| a[r0][c0] * a[r1][c1] - a[r0][c1] * a[r1][c0];
    let det = a[0][0] * c(1, 1, 2, 2) - a[0][1] * c(1, 0, 2, 2) + a[0][2] * c(1, 0, 2, 1);
    if !det.is_finite() || det.abs() < 1e-300 {
        return None;
    }
    let inv = Mat3::new(
        c(1, 1, 2, 2) / det,
        -c(0, 1, 2, 2) / det,
        c(0, 1, 1, 2) / det,
        -c(1, 0, 2, 2) / det,
        c(0, 0, 2, 2) / det,
        -c(0, 0, 1, 2) / det,
        c(1, 0, 2, 1) / det,
        -c(0, 0, 2, 1) / det,
        c(0, 0, 1, 1) / det,
    );
    inv.data
        .iter()
        .flatten()
        .all(|v| v.is_finite())
        .then_some(inv)
}

/// The template's keypoints to follow where the picture is `seen` in a
/// frame `width` by `height`, each with where it is seen: those found at a
/// level near the size the picture is seen at (`FINER_LEVELS`,
/// `COARSER_LEVELS`), that can be measured there and fall inside the frame
/// far enough from its edges to be looked for, strongest first and spread
/// over the picture: no two nearer than `spacing` of the picture's size in
/// the frame, at most `most`.
fn points_to_follow(
    template: &ImageTemplate,
    seen: &Seen,
    width: usize,
    height: usize,
    (most, spacing): (usize, f64),
) -> Vec<(usize, Vec2)> {
    let scale = seen.scale_at(&seen.reference(template));
    if !scale.is_finite() || scale <= 0.0 {
        return Vec::new();
    }
    // A keypoint of a level far finer than the picture is seen at is a
    // detail the camera cannot show; one of a much coarser level a blur of
    // several.
    let margin = (HALF_PATCH + 2) as f64;
    let candidates: Vec<(usize, Vec2)> = (0..template.positions.len())
        .filter(|&i| {
            let level = template.scales.get(i).copied().unwrap_or(1.0);
            let seen = scale.min(1.0);
            level <= seen * FINER_LEVELS && level >= seen / COARSER_LEVELS
        })
        .filter(|&i| seen.measurable(&template.positions[i]))
        .filter_map(|i| {
            let q = seen.at(&template.positions[i])?;
            (q.x >= margin
                && q.y >= margin
                && q.x <= width as f64 - 1.0 - margin
                && q.y <= height as f64 - 1.0 - margin)
                .then_some((i, q))
        })
        .collect();
    // Strongest first, ties in the template's order. A corner's score is
    // positive, so its bits order as it does; sorted as pairs of `u32`, as
    // the map sorts its own (one sort compiled for both).
    let mut order: Vec<(u32, u32)> = candidates
        .iter()
        .enumerate()
        .map(|(k, (i, _))| {
            (
                u32::MAX - template.keypoints[*i].score.max(0.0).to_bits(),
                k as u32,
            )
        })
        .collect();
    crate::order::sort_by(&mut order, |&(weak, _)| f64::from(weak));
    let candidates: Vec<(usize, Vec2)> =
        order.iter().map(|&(_, k)| candidates[k as usize]).collect();

    // Spread (the same corner found at two levels is one point).
    let size_in_frame = scale * seen.extent(template);
    let spacing = (spacing * size_in_frame).max(2.0 * HALF_PATCH as f64);
    let mut chosen: Vec<(usize, Vec2)> = Vec::new();
    for (i, q) in candidates {
        if chosen.len() >= most {
            break;
        }
        if chosen
            .iter()
            .all(|(_, other)| (other.x - q.x).hypot(other.y - q.y) >= spacing)
        {
            chosen.push((i, q));
        }
    }
    chosen
}

/// Where the flow carries points of the template from the last frame, where
/// the picture was `seen_last`, to this one: where most of them agree the
/// picture is now. None where too few are carried.
pub(crate) fn predict(
    template: &ImageTemplate,
    seen_last: &Seen,
    last: &Frame,
    now: &Frame,
) -> Option<Seen> {
    if last.width != now.width || last.height != now.height {
        return None;
    }
    let points = points_to_follow(template, seen_last, last.width, last.height, CARRIED);
    let from: Vec<Point2> = points
        .iter()
        .map(|(_, q)| Point2::new(q.x as f32, q.y as f32))
        .collect();
    let flow = LucasKanadeTracker::new(FLOW_WINDOW, FLOW_LEVELS);
    let carried = flow.track_with_pyramids(&last.pyramid, &now.pyramid, &from);
    let (src, dst): (Vec<Vec2>, Vec<Vec2>) = points
        .iter()
        .zip(carried.iter())
        .filter(|(_, result)| result.status)
        .map(|((i, _), result)| {
            (
                template.positions[*i],
                Vec2::new(result.point.x as f64, result.point.y as f64),
            )
        })
        .unzip();
    if src.len() < FEWEST {
        return None;
    }
    let (seen, fits) = fit(seen_last, &src, &dst, FLOW_FITS_WITHIN)?;
    (fits >= FEWEST).then_some(seen)
}

/// Where the picture is, fitted to its pixels `src` seen at `dst` (within
/// `within` pixels), starting from `start`: a homography for a flat picture,
/// a pose for a curved label. With how many points agree with it.
fn fit(start: &Seen, src: &[Vec2], dst: &[Vec2], within: f64) -> Option<(Seen, usize)> {
    match start {
        Seen::Flat(_) => fit_homography(src, dst, within).map(|(h, n)| (Seen::Flat(h), n)),
        Seen::Curved(placed) => {
            fit_placed(placed, src, dst, within).map(|(p, n)| (Seen::Curved(p), n))
        }
    }
}

/// The pose of a curved label's object that puts its pixels `src` where
/// they are seen, `dst`, starting from `start` (which must be roughly
/// right): robust, then again on the points that fit. With how many fall
/// within `within` pixels of where they are seen.
pub(crate) fn fit_placed(
    start: &Placed,
    src: &[Vec2],
    dst: &[Vec2],
    within: f64,
) -> Option<(Placed, usize)> {
    let world: Vec<Vec3> = src.iter().map(|p| start.shape.point(p)).collect();
    let seen: Vec<Vec2> = dst.iter().map(|q| start.lens.normalised(q)).collect();
    let focal = 0.5 * (start.lens.fx + start.lens.fy);
    let fitted = pose_from_map(
        &world,
        &seen,
        None,
        &start.rotation.transpose(),
        &start.camera_centre(),
        None,
        NOISE_PX / focal,
        within / focal,
    )?;
    let rotation = fitted.rotation.transpose();
    let placed = Placed {
        rotation,
        translation: rotation.mul_vec(&fitted.centre).scale(-1.0),
        ..*start
    };
    let agreeing = src
        .iter()
        .zip(dst)
        .filter(|(p, q)| {
            placed
                .at(p)
                .is_some_and(|at| (at.x - q.x).hypot(at.y - q.y) <= within)
        })
        .count();
    Some((placed, agreeing))
}

/// The homography that most of the pairs `src` -> `dst` agree with (within
/// `within` pixels in the frame): tried from four pairs at a time, drawn in
/// a fixed order, the best fitted again to those that agree with it, by the
/// linear fit and then on their distances. With how many agree with the
/// result.
fn fit_homography(src: &[Vec2], dst: &[Vec2], within: f64) -> Option<(Mat3, usize)> {
    let n = src.len().min(dst.len());
    if n < 4 {
        return None;
    }
    let agreeing = |h: &Mat3| -> Vec<bool> {
        src.iter()
            .zip(dst)
            .map(|(a, b)| {
                let at = apply_homography(h, a);
                (at.x - b.x).hypot(at.y - b.y) <= within
            })
            .collect()
    };
    let mut state: u64 = 0x2545_f491_4f6c_dd1d ^ n as u64;
    let mut draw = |below: usize| {
        state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        ((state >> 33) as usize) % below
    };
    let mut best: Option<(Mat3, usize)> = None;
    for _ in 0..FIT_TRIES {
        let mut picked = [0usize; 4];
        for k in 0..4 {
            loop {
                let i = draw(n);
                if !picked[..k].contains(&i) {
                    picked[k] = i;
                    break;
                }
            }
        }
        let Some(h) = homography_from_four(&picked.map(|i| src[i]), &picked.map(|i| dst[i])) else {
            continue;
        };
        let count = agreeing(&h).iter().filter(|&&f| f).count();
        if best.as_ref().is_none_or(|(_, most)| count > *most) {
            best = Some((h, count));
        }
    }
    let (h, _) = best?;
    let keep = agreeing(&h);
    let (some_src, some_dst): (Vec<Vec2>, Vec<Vec2>) = src
        .iter()
        .zip(dst)
        .zip(&keep)
        .filter(|(_, &k)| k)
        .map(|((a, b), _)| (*a, *b))
        .unzip();
    let linear = compute_homography(&some_src, &some_dst).unwrap_or(h);
    let refined = refine(&linear, &some_src, &some_dst);
    let count = agreeing(&refined).iter().filter(|&&f| f).count();
    Some((refined, count))
}

/// A point of the template, looked for about `q`, where the picture is
/// seen to put it in the frame: the picture about it, drawn from `mip` as
/// the camera should see it there (`source` says which pixel of the
/// picture each pixel of the frame shows), is compared with the frame at
/// each whole pixel within `search` of there each way. Returns where it is
/// (to a fraction of a pixel), or None where the picture says too little
/// there, the best place is on the edge of the search (the point may lie
/// beyond it), or nothing there is alike enough.
fn measure(
    mip: &Mip,
    source: &dyn Fn(&Vec2) -> Option<Vec2>,
    q: &Vec2,
    frame: &Frame,
    search: i32,
) -> Option<Vec2> {
    if !q.x.is_finite() || !q.y.is_finite() {
        return None;
    }
    let (qx, qy) = (q.x.round() as i32, q.y.round() as i32);
    let reach = HALF_PATCH + search;
    if qx - reach < 0
        || qy - reach < 0
        || qx + reach >= frame.width as i32
        || qy + reach >= frame.height as i32
    {
        return None;
    }

    // The picture as it should look at the frame's pixels about q.
    let mut patch = [0.0f64; PATCH_PIXELS];
    let mut k = 0;
    for j in -HALF_PATCH..=HALF_PATCH {
        for i in -HALF_PATCH..=HALF_PATCH {
            let at = source(&Vec2::new((qx + i) as f64, (qy + j) as f64))?;
            patch[k] = mip.at(at.x, at.y)?;
            k += 1;
        }
    }
    let mean = patch.iter().sum::<f64>() / PATCH_PIXELS as f64;
    for value in patch.iter_mut() {
        *value -= mean;
    }
    let norm = patch.iter().map(|v| v * v).sum::<f64>().sqrt();
    if norm / (PATCH_PIXELS as f64).sqrt() < LEAST_CONTRAST {
        return None;
    }

    // How alike the frame is at each place within the search.
    let side = (2 * search + 1) as usize;
    let mut alike = vec![-1.0f64; side * side];
    for (cell, value) in alike.iter_mut().enumerate() {
        let dx = (cell % side) as i32 - search;
        let dy = (cell / side) as i32 - search;
        let (mut sum, mut sum_sq, mut product) = (0.0, 0.0, 0.0);
        let mut k = 0;
        for j in -HALF_PATCH..=HALF_PATCH {
            for i in -HALF_PATCH..=HALF_PATCH {
                let f = frame.at(qx + dx + i, qy + dy + j);
                sum += f;
                sum_sq += f * f;
                product += patch[k] * f;
                k += 1;
            }
        }
        let spread = sum_sq - sum * sum / PATCH_PIXELS as f64;
        if spread > 1e-9 {
            *value = product / (norm * spread.sqrt());
        }
    }
    let best = (0..alike.len()).max_by(|&a, &b| alike[a].total_cmp(&alike[b]).then(b.cmp(&a)))?;
    let (bx, by) = ((best % side) as i32, (best / side) as i32);
    if alike[best] < ALIKE || bx == 0 || by == 0 || bx == side as i32 - 1 || by == side as i32 - 1 {
        return None;
    }
    // A parabola through the best and its neighbours each way places it
    // between whole pixels.
    let at = |x: i32, y: i32| alike[y as usize * side + x as usize];
    let between = |before: f64, here: f64, after: f64| {
        let bend = before - 2.0 * here + after;
        if bend < -1e-12 {
            (0.5 * (before - after) / bend).clamp(-0.5, 0.5)
        } else {
            0.0
        }
    };
    let ox = between(at(bx - 1, by), at(bx, by), at(bx + 1, by));
    let oy = between(at(bx, by - 1), at(bx, by), at(bx, by + 1));
    Some(Vec2::new(
        q.x + (bx - search) as f64 + ox,
        q.y + (by - search) as f64 + oy,
    ))
}

/// `h` refined so that the points `src` fall as near as can be to `dst`
/// (Gauss-Newton on the distances in the frame, the fit's own measure, where
/// the four-point fit and its linear refit minimise something else).
fn refine(h: &Mat3, src: &[Vec2], dst: &[Vec2]) -> Mat3 {
    if src.len() < 5 {
        return *h;
    }
    let (s, ts) = normalize_points(src);
    let (d, td) = normalize_points(dst);
    let (ts_inv, td_inv) = (
        invert_normalization_transform(&ts),
        invert_normalization_transform(&td),
    );
    // The same homography between the normalised points.
    let g = td.mul(h).mul(&ts_inv);
    let corner = g.get(2, 2);
    if corner.abs() < 1e-12 {
        return *h;
    }
    let g = g.scale(1.0 / corner);
    let mut p = [
        g.get(0, 0),
        g.get(0, 1),
        g.get(0, 2),
        g.get(1, 0),
        g.get(1, 1),
        g.get(1, 2),
        g.get(2, 0),
        g.get(2, 1),
    ];
    let cost = |p: &[f64; 8]| -> f64 {
        s.iter()
            .zip(&d)
            .map(|(a, b)| {
                let w = p[6] * a.x + p[7] * a.y + 1.0;
                let u = (p[0] * a.x + p[1] * a.y + p[2]) / w - b.x;
                let v = (p[3] * a.x + p[4] * a.y + p[5]) / w - b.y;
                u * u + v * v
            })
            .sum()
    };
    let mut current = cost(&p);
    let mut damping = 1e-6;
    for _ in 0..REFINE_ROUNDS {
        let mut jtj = [[0.0f64; 8]; 8];
        let mut jtr = [0.0f64; 8];
        for (a, b) in s.iter().zip(&d) {
            let w = p[6] * a.x + p[7] * a.y + 1.0;
            let u = (p[0] * a.x + p[1] * a.y + p[2]) / w;
            let v = (p[3] * a.x + p[4] * a.y + p[5]) / w;
            let ju = [
                a.x / w,
                a.y / w,
                1.0 / w,
                0.0,
                0.0,
                0.0,
                -u * a.x / w,
                -u * a.y / w,
            ];
            let jv = [
                0.0,
                0.0,
                0.0,
                a.x / w,
                a.y / w,
                1.0 / w,
                -v * a.x / w,
                -v * a.y / w,
            ];
            let (ru, rv) = (u - b.x, v - b.y);
            for r in 0..8 {
                jtr[r] += ju[r] * ru + jv[r] * rv;
                for c in 0..8 {
                    jtj[r][c] += ju[r] * ju[c] + jv[r] * jv[c];
                }
            }
        }
        let mut stepped = false;
        for _ in 0..4 {
            let mut damped = jtj;
            for (r, row) in damped.iter_mut().enumerate() {
                row[r] += damping * (1.0 + jtj[r][r]);
            }
            let Some(step) = solve_linear(&damped, &jtr.map(|v| -v)) else {
                break;
            };
            let mut tried = p;
            for (value, change) in tried.iter_mut().zip(step) {
                *value += change;
            }
            let after = cost(&tried);
            if after.is_finite() && after <= current {
                p = tried;
                current = after;
                damping = (damping * 0.1).max(1e-12);
                stepped = true;
                break;
            }
            damping *= 10.0;
        }
        if !stepped {
            break;
        }
    }
    let g = Mat3::new(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], 1.0);
    let refined = td_inv.mul(&g).mul(&ts);
    let corner = refined.get(2, 2);
    if corner.abs() < 1e-12 {
        return *h;
    }
    refined.scale(1.0 / corner)
}

/// Points of the template, each looked for within `search` pixels of where
/// the picture is `seen` to put it in `frame`, and where the picture is
/// fitted to those found. None where too few are found and fit.
pub(crate) fn measure_and_fit(
    template: &ImageTemplate,
    seen: &Seen,
    frame: &Frame,
    search: i32,
) -> Option<Followed> {
    let points = points_to_follow(template, seen, frame.width, frame.height, MEASURED);
    let mip = template.mip_for(seen.scale_at(&seen.reference(template)))?;
    let h_inv = match seen {
        Seen::Flat(h) => Some(inverse(h)?),
        Seen::Curved(_) => None,
    };
    let mut src = Vec::with_capacity(points.len());
    let mut dst = Vec::with_capacity(points.len());
    for (i, q) in &points {
        let p = template.positions[*i];
        let found = match (seen, &h_inv) {
            // A flat picture is drawn through the homography's inverse.
            (Seen::Flat(_), Some(h_inv)) => measure(
                mip,
                &|f: &Vec2| Some(apply_homography(h_inv, f)),
                q,
                frame,
                search,
            ),
            // A curved label through the inverse of the Jacobian about the
            // point, put right on the surface: where the label turns away,
            // its curve bends a patch of nine pixels by a few tenths of a
            // pixel (see `ONTO_THE_SURFACE`).
            (Seen::Curved(placed), _) => {
                let Some(j) = seen.jacobian(&p) else {
                    continue;
                };
                let det = j[0] * j[3] - j[1] * j[2];
                if !det.is_finite() || det.abs() < 1e-12 {
                    continue;
                }
                let back = [j[3] / det, -j[1] / det, -j[2] / det, j[0] / det];
                let step = |from: &Vec2, to: &Vec2| {
                    let (dx, dy) = (to.x - from.x, to.y - from.y);
                    (back[0] * dx + back[1] * dy, back[2] * dx + back[3] * dy)
                };
                let onto_the_surface = |f: &Vec2| -> Option<Vec2> {
                    let (du, dv) = step(q, f);
                    let mut at = Vec2::new(p.x + du, p.y + dv);
                    for _ in 0..ONTO_THE_SURFACE {
                        let (du, dv) = step(&placed.at_any(&at)?, f);
                        at = Vec2::new(at.x + du, at.y + dv);
                    }
                    Some(at)
                };
                measure(mip, &onto_the_surface, q, frame, search)
            }
            _ => None,
        };
        if let Some(found) = found {
            src.push(p);
            dst.push(found);
        }
    }
    let looked_for = points.len();
    if src.len() < FEWEST {
        return None;
    }
    let (seen, inliers) = fit(seen, &src, &dst, FITS_WITHIN)?;
    if inliers < FEWEST || (inliers as f64) < LEAST_SHARE * looked_for as f64 {
        return None;
    }
    Some(Followed {
        seen,
        inliers,
        looked_for,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inverse_undoes_a_homography() {
        let h = Mat3::new(1.1, 0.2, 5.0, -0.1, 0.9, 3.0, 0.0008, -0.0005, 1.0);
        let back = inverse(&h).unwrap().mul(&h);
        for r in 0..3 {
            for c in 0..3 {
                let expected = if r == c { 1.0 } else { 0.0 };
                assert!((back.get(r, c) - expected).abs() < 1e-12);
            }
        }
        assert!(inverse(&Mat3::new(1.0, 2.0, 3.0, 2.0, 4.0, 6.0, 0.0, 0.0, 1.0)).is_none());
    }

    #[test]
    fn four_pairs_give_their_homography_and_a_fit_leaves_out_wrong_pairs() {
        let truth = Mat3::new(0.8, 0.1, 40.0, -0.05, 0.9, 25.0, 0.0004, 0.0002, 1.0);
        let src: Vec<Vec2> = (0..40)
            .map(|i| Vec2::new((i * 37 % 300) as f64, (i * 53 % 200) as f64))
            .collect();
        let mut dst: Vec<Vec2> = src.iter().map(|p| apply_homography(&truth, p)).collect();
        // Four that span the picture (the first few lie on a line).
        let four = homography_from_four(
            &[src[0], src[4], src[9], src[15]],
            &[dst[0], dst[4], dst[9], dst[15]],
        )
        .unwrap();
        assert!(homography_from_four(
            &[src[0], src[1], src[2], src[3]],
            &[dst[0], dst[1], dst[2], dst[3]],
        )
        .is_none());
        for p in &src {
            let (a, b) = (apply_homography(&four, p), apply_homography(&truth, p));
            assert!((a.x - b.x).hypot(a.y - b.y) < 1e-6);
        }
        // Eight of forty wrong.
        for (k, wrong) in dst.iter_mut().enumerate().filter(|(k, _)| k % 5 == 2) {
            wrong.x += 15.0 + k as f64;
        }
        let (fitted, agreeing) = fit_homography(&src, &dst, 2.0).unwrap();
        assert_eq!(agreeing, 32);
        for p in &src {
            let (a, b) = (apply_homography(&fitted, p), apply_homography(&truth, p));
            assert!((a.x - b.x).hypot(a.y - b.y) < 1e-6);
        }
    }

    #[test]
    fn refining_brings_a_homography_onto_its_points() {
        let truth = Mat3::new(0.8, 0.1, 40.0, -0.05, 0.9, 25.0, 0.0004, 0.0002, 1.0);
        let src: Vec<Vec2> = (0..30)
            .map(|i| Vec2::new((i * 37 % 300) as f64, (i * 53 % 200) as f64))
            .collect();
        let dst: Vec<Vec2> = src.iter().map(|p| apply_homography(&truth, p)).collect();
        // A little off to begin with.
        let start = Mat3::new(0.81, 0.1, 41.0, -0.05, 0.9, 24.0, 0.0004, 0.0002, 1.0);
        let refined = refine(&start, &src, &dst);
        for (a, b) in src.iter().zip(&dst) {
            let at = apply_homography(&refined, a);
            assert!((at.x - b.x).hypot(at.y - b.y) < 1e-6);
        }
    }
}
