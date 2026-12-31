//! Shared support for the ground-truth integration tests.
//!
//! Everything here is deterministic: the same seed always produces the same
//! correspondences and the same rendered frames, so a failing test fails the
//! same way on every machine.
//!
//! Conventions (computer-vision frame): X right, Y down, Z forward.
//! A relative pose `(R, t)` maps camera-1 coordinates to camera-2 coordinates:
//! `x2 = R * x1 + t`. A camera pose in the world is `(R_wc, C)`: the camera's
//! orientation and centre, so `x_cam = R_wc^T * (x_world - C)`.

#![allow(dead_code)]

use quar_engine::tracker::linalg::{Mat3, Vec2, Vec3};

// ---------------------------------------------------------------------------
// Deterministic random numbers
// ---------------------------------------------------------------------------

/// Small deterministic generator (64-bit LCG); good enough for test data.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Rng(seed)
    }

    /// Uniform in [0, 1).
    pub fn uniform(&mut self) -> f64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((self.0 >> 11) as f64) / ((1u64 << 53) as f64)
    }

    /// Uniform in [-half_range, half_range).
    pub fn symmetric(&mut self, half_range: f64) -> f64 {
        (self.uniform() - 0.5) * 2.0 * half_range
    }

    /// Standard normal (Box-Muller).
    pub fn gauss(&mut self) -> f64 {
        let u1 = self.uniform().max(1e-12);
        let u2 = self.uniform();
        (-2.0 * u1.ln()).sqrt() * (2.0 * std::f64::consts::PI * u2).cos()
    }
}

// ---------------------------------------------------------------------------
// Rotations and error measures
// ---------------------------------------------------------------------------

pub fn rot_x(a: f64) -> Mat3 {
    let (s, c) = a.sin_cos();
    Mat3::new(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c)
}

pub fn rot_y(a: f64) -> Mat3 {
    let (s, c) = a.sin_cos();
    Mat3::new(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c)
}

pub fn rot_z(a: f64) -> Mat3 {
    let (s, c) = a.sin_cos();
    Mat3::new(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0)
}

/// Random rotation with each Euler angle within `max_angle_deg`.
pub fn random_rotation(rng: &mut Rng, max_angle_deg: f64) -> Mat3 {
    let m = max_angle_deg.to_radians();
    rot_x(rng.symmetric(m))
        .mul(&rot_y(rng.symmetric(m)))
        .mul(&rot_z(rng.symmetric(m)))
}

/// Random unit vector.
pub fn random_direction(rng: &mut Rng) -> Vec3 {
    loop {
        let v = Vec3::new(rng.symmetric(1.0), rng.symmetric(1.0), rng.symmetric(1.0));
        let n = v.norm();
        if n > 0.1 && n <= 1.0 {
            return v.scale(1.0 / n);
        }
    }
}

/// Cross-product matrix `[v]x`.
pub fn skew(v: &Vec3) -> Mat3 {
    Mat3::new(0.0, -v.z, v.y, v.z, 0.0, -v.x, -v.y, v.x, 0.0)
}

/// Angle in degrees of the rotation taking `a` to `b` (0 when equal).
pub fn rotation_angle_deg(a: &Mat3, b: &Mat3) -> f64 {
    let m = a.transpose().mul(b);
    let trace = m.data[0][0] + m.data[1][1] + m.data[2][2];
    ((trace - 1.0) / 2.0).clamp(-1.0, 1.0).acos().to_degrees()
}

/// Angle in degrees between two directions.
pub fn angle_between_deg(a: &Vec3, b: &Vec3) -> f64 {
    a.normalize()
        .dot(&b.normalize())
        .clamp(-1.0, 1.0)
        .acos()
        .to_degrees()
}

/// Largest deviation of `R^T R` from the identity (0 for a rotation).
pub fn orthonormality_error(r: &Mat3) -> f64 {
    let m = r.transpose().mul(r);
    let mut worst: f64 = 0.0;
    for i in 0..3 {
        for j in 0..3 {
            let expected = if i == j { 1.0 } else { 0.0 };
            worst = worst.max((m.data[i][j] - expected).abs());
        }
    }
    worst
}

/// Distance between two matrices that are only defined up to scale and sign
/// (0 when they describe the same Essential matrix).
pub fn essential_distance(a: &Mat3, b: &Mat3) -> f64 {
    let (na, nb) = (a.norm(), b.norm());
    let (mut plus, mut minus) = (0.0, 0.0);
    for i in 0..3 {
        for j in 0..3 {
            plus += (a.data[i][j] / na - b.data[i][j] / nb).powi(2);
            minus += (a.data[i][j] / na + b.data[i][j] / nb).powi(2);
        }
    }
    plus.min(minus).sqrt()
}

/// Rotation matrix of a unit quaternion `[x, y, z, w]`.
pub fn quaternion_to_matrix(q: &[f32; 4]) -> Mat3 {
    let (x, y, z, w) = (q[0] as f64, q[1] as f64, q[2] as f64, q[3] as f64);
    Mat3::new(
        1.0 - 2.0 * (y * y + z * z),
        2.0 * (x * y - w * z),
        2.0 * (x * z + w * y),
        2.0 * (x * y + w * z),
        1.0 - 2.0 * (x * x + z * z),
        2.0 * (y * z - w * x),
        2.0 * (x * z - w * y),
        2.0 * (y * z + w * x),
        1.0 - 2.0 * (x * x + y * y),
    )
}

/// `p`-th quantile (0..=1) of the values; sorts the slice.
pub fn percentile(values: &mut [f64], p: f64) -> f64 {
    assert!(!values.is_empty(), "percentile of an empty set");
    values.sort_by(|a, b| a.partial_cmp(b).expect("no NaN expected"));
    values[((values.len() - 1) as f64 * p).round() as usize]
}

// ---------------------------------------------------------------------------
// Synthetic point correspondences
// ---------------------------------------------------------------------------

/// Focal length (pixels) of the reference camera: 640 px wide, 60° horizontal
/// field of view. Used to express pixel noise in normalized image units.
pub const REFERENCE_FOCAL_PX: f64 = 554.256;

/// Half extents of the reference image in normalized units (640x480, 60°).
const HALF_WIDTH: f64 = 0.577;
const HALF_HEIGHT: f64 = 0.433;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum SceneKind {
    /// Points scattered through a volume 1.5–7 m in front of the camera.
    General,
    /// All points on one plane (a floor 1.2 m below the camera): the
    /// configuration where the linear 8-point algorithm is degenerate.
    Floor,
}

pub struct Correspondences {
    /// Points in the first image (normalized coordinates).
    pub points1: Vec<Vec2>,
    /// Points in the second image (normalized coordinates).
    pub points2: Vec<Vec2>,
    /// Whether each pair is a true correspondence (false: random mismatch).
    pub is_inlier: Vec<bool>,
}

/// Project random 3D points into two views related by `x2 = R * x1 + t`.
///
/// `noise_px` is the standard deviation of the image noise in pixels of the
/// reference camera; `outlier_fraction` of the pairs are replaced by random
/// mismatches. Only points visible in both (640x480) images are kept.
pub fn make_correspondences(
    rng: &mut Rng,
    count: usize,
    r: &Mat3,
    t: &Vec3,
    noise_px: f64,
    outlier_fraction: f64,
    scene: SceneKind,
) -> Correspondences {
    let sigma = noise_px / REFERENCE_FOCAL_PX;
    let mut out = Correspondences {
        points1: Vec::with_capacity(count),
        points2: Vec::with_capacity(count),
        is_inlier: Vec::with_capacity(count),
    };

    while out.points1.len() < count {
        let x = match scene {
            SceneKind::General => Vec3::new(
                rng.symmetric(2.5),
                rng.symmetric(2.0),
                1.5 + rng.uniform() * 5.5,
            ),
            SceneKind::Floor => Vec3::new(rng.symmetric(2.5), 1.2, 1.5 + rng.uniform() * 6.5),
        };
        let y = r.mul_vec(&x).add(t);
        if y.z < 0.3 {
            continue;
        }
        let (u1, v1, u2, v2) = (x.x / x.z, x.y / x.z, y.x / y.z, y.y / y.z);
        if u1.abs() > HALF_WIDTH
            || v1.abs() > HALF_HEIGHT
            || u2.abs() > HALF_WIDTH
            || v2.abs() > HALF_HEIGHT
        {
            continue;
        }

        if rng.uniform() < outlier_fraction {
            out.points1.push(Vec2::new(u1, v1));
            out.points2.push(Vec2::new(
                rng.symmetric(HALF_WIDTH),
                rng.symmetric(HALF_HEIGHT),
            ));
            out.is_inlier.push(false);
        } else {
            out.points1.push(Vec2::new(
                u1 + rng.gauss() * sigma,
                v1 + rng.gauss() * sigma,
            ));
            out.points2.push(Vec2::new(
                u2 + rng.gauss() * sigma,
                v2 + rng.gauss() * sigma,
            ));
            out.is_inlier.push(true);
        }
    }

    out
}

// ---------------------------------------------------------------------------
// Synthetic scene renderer (for end-to-end tracker tests)
// ---------------------------------------------------------------------------

/// Side length of a sprite's texture, in texels.
const TEXELS: usize = 6;

#[derive(Clone)]
struct ScenePoint {
    position: Vec3,
    /// Random high-contrast texture; gives each point corners to detect and track.
    texture: [f32; TEXELS * TEXELS],
    /// How wide the thing is, in the scene's units: it is then drawn smaller
    /// the further away it is, as a real thing looks. `None` for a point
    /// drawn the same size in the picture wherever it is seen from.
    size: Option<f64>,
    /// For a flat thing of a size of its own lying in a surface (a tile on
    /// a floor, a picture on a wall): the two directions of that surface
    /// along which its texture's columns and its rows run. It is then drawn
    /// in perspective, foreshortened and turned as such a thing is seen,
    /// rather than as a square facing the camera. `None` for a thing that
    /// faces the camera from anywhere.
    lying: Option<(Vec3, Vec3)>,
}

/// A static 3D scene: textured points on a floor, on a back wall and
/// scattered in between, so every view contains a range of depths.
pub struct Scene {
    points: Vec<ScenePoint>,
}

impl Scene {
    pub fn new(seed: u64, points_per_group: usize) -> Self {
        let mut rng = Rng::new(seed);
        let mut points = Vec::with_capacity(points_per_group * 3);

        let mut add = |rng: &mut Rng, x: f64, y: f64, z: f64| {
            let mut texture = [0.0f32; TEXELS * TEXELS];
            for texel in texture.iter_mut() {
                *texel = if rng.uniform() < 0.5 {
                    (40.0 + rng.uniform() * 40.0) as f32
                } else {
                    (170.0 + rng.uniform() * 80.0) as f32
                };
            }
            points.push(ScenePoint {
                position: Vec3::new(x, y, z),
                texture,
                size: None,
                lying: None,
            });
        };

        for _ in 0..points_per_group {
            // Floor 1.2 m below the camera (Y points down).
            let (x, z) = (rng.symmetric(3.5), 1.5 + rng.uniform() * 6.5);
            add(&mut rng, x, 1.2, z);
        }
        for _ in 0..points_per_group {
            // Back wall 7 m away.
            let (x, y) = (rng.symmetric(4.5), -2.0 + rng.uniform() * 3.2);
            add(&mut rng, x, y, 7.0);
        }
        for _ in 0..points_per_group {
            // Clutter at mixed depths.
            let (x, y, z) = (
                rng.symmetric(3.0),
                -1.5 + rng.uniform() * 2.5,
                1.5 + rng.uniform() * 5.0,
            );
            add(&mut rng, x, y, z);
        }

        Scene { points }
    }

    /// Nothing but a floor: `count` textured points on a plane `below` in
    /// front of a camera that looks straight at it from the origin (the
    /// plane z = `below`, reaching well beyond what such a camera sees). A
    /// scene with no depth to it at all, which is what a phone held over a
    /// floor has before it.
    pub fn floor(seed: u64, count: usize, below: f64) -> Self {
        let mut rng = Rng::new(seed);
        let mut points = Vec::with_capacity(count);
        for _ in 0..count {
            let mut texture = [0.0f32; TEXELS * TEXELS];
            for texel in texture.iter_mut() {
                *texel = if rng.uniform() < 0.5 {
                    (40.0 + rng.uniform() * 40.0) as f32
                } else {
                    (170.0 + rng.uniform() * 80.0) as f32
                };
            }
            points.push(ScenePoint {
                position: Vec3::new(rng.symmetric(2.4), rng.symmetric(2.0), below),
                texture,
                size: None,
                lying: None,
            });
        }
        Scene { points }
    }

    /// Textured points at the places given: a scene of the caller's own
    /// making (a room with a floor, a table and walls, say).
    pub fn of_points(seed: u64, places: &[Vec3]) -> Self {
        let mut rng = Rng::new(seed);
        let points = places
            .iter()
            .map(|place| {
                let mut texture = [0.0f32; TEXELS * TEXELS];
                for texel in texture.iter_mut() {
                    *texel = if rng.uniform() < 0.5 {
                        (40.0 + rng.uniform() * 40.0) as f32
                    } else {
                        (170.0 + rng.uniform() * 80.0) as f32
                    };
                }
                ScenePoint {
                    position: *place,
                    texture,
                    size: None,
                    lying: None,
                }
            })
            .collect();
        Scene { points }
    }

    /// Textured things of given sizes at the places given (`(place,
    /// width)`): each is drawn as large as a thing that wide looks from
    /// where the camera is, so the picture's detail shrinks as the camera
    /// backs away, as it does in a room.
    pub fn of_things(seed: u64, things: &[(Vec3, f64)]) -> Self {
        let mut scene = Scene::of_points(
            seed,
            &things.iter().map(|(place, _)| *place).collect::<Vec<_>>(),
        );
        for (point, (_, width)) in scene.points.iter_mut().zip(things) {
            point.size = Some(*width);
        }
        scene
    }

    /// The same scene with its things of a size of their own laid flat
    /// where `lying` says (one entry for each, in the order they were
    /// given): the two directions of the surface each lies in, along which
    /// its texture's columns and rows run (see `ScenePoint::lying`), or
    /// `None` for one that faces the camera as before. Flat things are drawn
    /// first, in the order given, as pictures painted on the walls and the
    /// floor of a room that the camera is inside, which never hide one
    /// another; anything that faces the camera is drawn over them.
    pub fn lying_flat(mut self, lying: &[Option<(Vec3, Vec3)>]) -> Scene {
        assert_eq!(lying.len(), self.points.len(), "one entry for each thing");
        for (point, axes) in self.points.iter_mut().zip(lying) {
            point.lying = axes.map(|(across, along)| (across.normalize(), along.normalize()));
        }
        self
    }

    /// The same scene with each thing painted as the one that `like` names
    /// for it (its place in the order given): a cloth whose squares are all
    /// alike, say.
    pub fn painted_like(mut self, like: &dyn Fn(usize) -> usize) -> Scene {
        for index in 0..self.points.len() {
            self.points[index].texture = self.points[like(index)].texture;
        }
        self
    }

    /// The same scene without the points that `hidden` picks out (given
    /// each point's place): what is left to see of it when something
    /// stands in the way.
    pub fn without(&self, hidden: &dyn Fn(&Vec3) -> bool) -> Scene {
        Scene {
            points: self
                .points
                .iter()
                .filter(|point| !hidden(&point.position))
                .cloned()
                .collect(),
        }
    }

    /// The same scene with every `every`-th point moved by `by`: rendered
    /// frame after frame with a growing `by`, a fifth (say) of the scene
    /// slides along as one rigid thing while the rest stays put.
    pub fn with_some_moved(&self, every: usize, by: &Vec3) -> Scene {
        let mut points = self.points.clone();
        for point in points.iter_mut().step_by(every.max(1)) {
            point.position = point.position.add(by);
        }
        Scene { points }
    }
}

/// Pinhole intrinsics used for rendering.
#[derive(Clone, Copy)]
pub struct Intrinsics {
    pub fx: f64,
    pub fy: f64,
    pub cx: f64,
    pub cy: f64,
}

impl Intrinsics {
    /// Exactly the intrinsics `Tracker6DoF::new(width, height)` assumes (the
    /// default field of view along the longer side, square pixels, centred
    /// principal point), so tests measure the tracker rather than a
    /// calibration error.
    pub fn tracker_default(width: u32, height: u32) -> Self {
        let cam = quar_engine::camera::CameraIntrinsics::default_webcam(width, height);
        Intrinsics {
            fx: cam.fx,
            fy: cam.fy,
            cx: cam.cx,
            cy: cam.cy,
        }
    }

    /// A camera whose field of view along the longer side is `degrees`.
    pub fn with_field_of_view(width: u32, height: u32, degrees: f64) -> Self {
        let cam = quar_engine::camera::CameraIntrinsics::with_field_of_view(width, height, degrees)
            .expect("a valid field of view");
        Intrinsics {
            fx: cam.fx,
            fy: cam.fy,
            cx: cam.cx,
            cy: cam.cy,
        }
    }
}

/// Render the scene as seen from the camera pose `(r_wc, centre)` into an
/// RGBA frame.
///
/// Each scene point is drawn as a small textured square, placed with
/// sub-pixel accuracy (bilinear sampling), nearest points last. `noise` is the
/// amplitude of uniform intensity noise added to every pixel.
#[allow(clippy::too_many_arguments)]
pub fn render(
    scene: &Scene,
    k: &Intrinsics,
    width: usize,
    height: usize,
    r_wc: &Mat3,
    centre: &Vec3,
    sprite_px: f64,
    noise: f64,
    rng: &mut Rng,
) -> Vec<u8> {
    let mut gray = vec![100.0f32; width * height];
    let r_cw = r_wc.transpose();

    // Flat things first, in the order given (see `Scene::lying_flat`).
    for point in &scene.points {
        if let (Some((across, along)), Some(size)) = (point.lying, point.size) {
            draw_lying(
                &mut gray, k, width, height, &r_cw, centre, point, &across, &along, size,
            );
        }
    }

    // Project, keep what is in front of the camera and near the image.
    let mut visible: Vec<(f64, f64, f64, f64, &ScenePoint)> = Vec::new();
    for point in &scene.points {
        if point.lying.is_some() && point.size.is_some() {
            continue;
        }
        let pc = r_cw.mul_vec(&point.position.sub(centre));
        if pc.z < 0.3 {
            continue;
        }
        let u = k.fx * pc.x / pc.z + k.cx;
        let v = k.fy * pc.y / pc.z + k.cy;
        // A thing of a size of its own looks as large as its distance
        // makes it; a bare point is drawn `sprite_px` wide from anywhere.
        let side = point.size.map_or(sprite_px, |size| k.fx * size / pc.z);
        if side < 1.0
            || u < -side
            || v < -side
            || u > width as f64 + side
            || v > height as f64 + side
        {
            continue;
        }
        visible.push((u, v, pc.z, side, point));
    }
    // Far to near, so near points occlude far ones.
    visible.sort_by(|a, b| b.2.partial_cmp(&a.2).expect("finite depth"));

    for (u, v, _, sprite_px, point) in visible {
        let cell = sprite_px / TEXELS as f64;
        let (left, top) = (u - sprite_px / 2.0, v - sprite_px / 2.0);
        let x0 = left.ceil().max(0.0) as usize;
        let y0 = top.ceil().max(0.0) as usize;
        let x1 = ((left + sprite_px).floor() as isize).min(width as isize - 1);
        let y1 = ((top + sprite_px).floor() as isize).min(height as isize - 1);
        if x1 < 0 || y1 < 0 {
            continue;
        }

        for y in y0..=(y1 as usize) {
            let ty = ((y as f64 - top) / cell - 0.5).clamp(0.0, (TEXELS - 1) as f64);
            let iy = (ty.floor() as usize).min(TEXELS - 2);
            let ay = (ty - iy as f64) as f32;
            for x in x0..=(x1 as usize) {
                let tx = ((x as f64 - left) / cell - 0.5).clamp(0.0, (TEXELS - 1) as f64);
                let ix = (tx.floor() as usize).min(TEXELS - 2);
                let ax = (tx - ix as f64) as f32;

                let t = &point.texture;
                let top_row = (1.0 - ax) * t[iy * TEXELS + ix] + ax * t[iy * TEXELS + ix + 1];
                let bottom_row =
                    (1.0 - ax) * t[(iy + 1) * TEXELS + ix] + ax * t[(iy + 1) * TEXELS + ix + 1];
                gray[y * width + x] = (1.0 - ay) * top_row + ay * bottom_row;
            }
        }
    }

    let mut rgba = vec![255u8; width * height * 4];
    for (i, value) in gray.iter().enumerate() {
        let noisy = *value as f64 + rng.symmetric(noise);
        let byte = noisy.round().clamp(0.0, 255.0) as u8;
        rgba[i * 4] = byte;
        rgba[i * 4 + 1] = byte;
        rgba[i * 4 + 2] = byte;
    }
    rgba
}

/// Where on a flat thing (0 to 1 across each way) each of four points of a
/// pixel looks: the pixel is the mean of what they see, so that a thing's
/// edges and a texture seen at a slant are not jagged.
const PIXEL_SAMPLES: [(f64, f64); 4] = [(-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)];

/// Draw a flat square thing `size` wide, lying in the plane its centre and
/// `across`, `along` (unit, at right angles) span, as the camera sees it:
/// each pixel's line of sight is followed to the plane and the texture read
/// where it meets it. A thing that reaches behind the camera is not drawn.
#[allow(clippy::too_many_arguments)]
fn draw_lying(
    gray: &mut [f32],
    k: &Intrinsics,
    width: usize,
    height: usize,
    r_cw: &Mat3,
    centre: &Vec3,
    point: &ScenePoint,
    across: &Vec3,
    along: &Vec3,
    size: f64,
) {
    // The thing in the camera's axes.
    let middle = r_cw.mul_vec(&point.position.sub(centre));
    let across = r_cw.mul_vec(across);
    let along = r_cw.mul_vec(along);
    let normal = across.cross(&along);
    let half = size / 2.0;
    let (mut left, mut right, mut top, mut bottom) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN);
    for (a, b) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
        let corner = middle
            .add(&across.scale(a * half))
            .add(&along.scale(b * half));
        if corner.z < 0.05 {
            return;
        }
        let u = k.fx * corner.x / corner.z + k.cx;
        let v = k.fy * corner.y / corner.z + k.cy;
        left = left.min(u);
        right = right.max(u);
        top = top.min(v);
        bottom = bottom.max(v);
    }
    let x0 = (left - 0.5).ceil().max(0.0) as isize;
    let y0 = (top - 0.5).ceil().max(0.0) as isize;
    let x1 = ((right + 0.5).floor() as isize).min(width as isize - 1);
    let y1 = ((bottom + 0.5).floor() as isize).min(height as isize - 1);
    if x1 < x0 || y1 < y0 {
        return;
    }
    let to_plane = normal.dot(&middle);
    let t = &point.texture;
    let last = (TEXELS - 1) as f64;
    for y in y0..=y1 {
        for x in x0..=x1 {
            let (mut sum, mut seen) = (0.0f32, 0u32);
            for (dx, dy) in PIXEL_SAMPLES {
                let sight = Vec3::new(
                    (x as f64 + dx - k.cx) / k.fx,
                    (y as f64 + dy - k.cy) / k.fy,
                    1.0,
                );
                let facing = normal.dot(&sight);
                if facing.abs() < 1e-12 {
                    continue;
                }
                let far = to_plane / facing;
                if far <= 0.0 {
                    continue;
                }
                let on = sight.scale(far).sub(&middle);
                let a = on.dot(&across) / size + 0.5;
                let b = on.dot(&along) / size + 0.5;
                if !(0.0..1.0).contains(&a) || !(0.0..1.0).contains(&b) {
                    continue;
                }
                let tx = (a * TEXELS as f64 - 0.5).clamp(0.0, last);
                let ty = (b * TEXELS as f64 - 0.5).clamp(0.0, last);
                let ix = (tx.floor() as usize).min(TEXELS - 2);
                let iy = (ty.floor() as usize).min(TEXELS - 2);
                let (ax, ay) = ((tx - ix as f64) as f32, (ty - iy as f64) as f32);
                let top_row = (1.0 - ax) * t[iy * TEXELS + ix] + ax * t[iy * TEXELS + ix + 1];
                let bottom_row =
                    (1.0 - ax) * t[(iy + 1) * TEXELS + ix] + ax * t[(iy + 1) * TEXELS + ix + 1];
                sum += (1.0 - ay) * top_row + ay * bottom_row;
                seen += 1;
            }
            if seen > 0 {
                let at = y as usize * width + x as usize;
                let all = PIXEL_SAMPLES.len() as f32;
                gray[at] = (gray[at] * (all - seen as f32) + sum) / all;
            }
        }
    }
}

/// Pixel position of a world point seen from the camera pose `(r_wc, centre)`.
pub fn project(k: &Intrinsics, r_wc: &Mat3, centre: &Vec3, world_point: &Vec3) -> (f64, f64) {
    let pc = r_wc.transpose().mul_vec(&world_point.sub(centre));
    (k.fx * pc.x / pc.z + k.cx, k.fy * pc.y / pc.z + k.cy)
}

// ----- a simulated gyroscope -------------------------------------------------

/// How a simulated browser reports its gyroscope.
#[derive(Clone, Copy)]
pub struct GyroModel {
    /// Name the axes as WebKit does (alpha about X) instead of as the
    /// standard does (alpha about Z).
    pub webkit_order: bool,
    /// Milliseconds between the motion a frame shows and the time the frame
    /// is stamped with.
    pub frame_delay_ms: f64,
    /// Noise on each rate, degrees per second (uniform, this amplitude).
    pub noise_deg_s: f64,
    /// Report the rate about the device's Y axis with the wrong sign: a
    /// gyroscope that no reading can reconcile with the camera.
    pub broken: bool,
}

impl GyroModel {
    /// An iPhone-like gyroscope: WebKit's axis order, frames stamped 30 ms late.
    pub fn iphone() -> Self {
        GyroModel {
            webkit_order: true,
            frame_delay_ms: 30.0,
            noise_deg_s: 0.2,
            broken: false,
        }
    }
}

/// Rotation vector (axis times angle) of a rotation matrix; small angles only.
fn small_rotation_vector(r: &Mat3) -> Vec3 {
    let trace = r.data[0][0] + r.data[1][1] + r.data[2][2];
    let angle = ((trace - 1.0) / 2.0).clamp(-1.0, 1.0).acos();
    let axis = Vec3::new(
        r.data[2][1] - r.data[1][2],
        r.data[0][2] - r.data[2][0],
        r.data[1][0] - r.data[0][1],
    );
    if angle < 1e-9 {
        axis.scale(0.5)
    } else {
        axis.scale(angle / (2.0 * angle.sin()))
    }
}

/// The reading a gyroscope gives at `t_ms` for a camera whose orientation
/// (camera-to-world) at any time is `orientation(t_ms)`: `(alpha, beta,
/// gamma)` in degrees per second, as a browser would report them with the
/// screen upright.
pub fn gyro_reading(
    orientation: &dyn Fn(f64) -> Mat3,
    t_ms: f64,
    model: &GyroModel,
    rng: &mut Rng,
) -> (f64, f64, f64) {
    // Turn rate in the camera's own axes, by a central difference.
    let half = 2.0;
    let before = orientation(t_ms - half);
    let after = orientation(t_ms + half);
    let rate = small_rotation_vector(&before.transpose().mul(&after)).scale(1000.0 / (2.0 * half));
    // Camera axes (X right, Y down, Z forward) to device axes (X right, Y up,
    // Z out of the screen), in degrees per second.
    let noise = model.noise_deg_s;
    let x = rate.x.to_degrees() + rng.symmetric(noise);
    let mut y = -rate.y.to_degrees() + rng.symmetric(noise);
    let z = -rate.z.to_degrees() + rng.symmetric(noise);
    if model.broken {
        y = -y;
    }
    if model.webkit_order {
        (x, y, z)
    } else {
        (z, x, y)
    }
}

// ----- a simulated orientation sensor ----------------------------------------

/// The reading an orientation sensor gives (`deviceorientation`, with the
/// screen upright) for a camera whose orientation in the world is `r_wc`,
/// where `up` is the direction opposite to gravity in that world: `(beta,
/// gamma)` in degrees, the tilt front to back and side to side. `noise` is
/// the amplitude of the error on each, in degrees.
pub fn orientation_reading(r_wc: &Mat3, up: &Vec3, noise: f64, rng: &mut Rng) -> (f64, f64) {
    // Up as the camera sees it (X right, Y down, Z forward), then in the
    // device's own axes (X right, Y to the top edge, Z out of the screen).
    let seen = r_wc.transpose().mul_vec(up);
    let (x, y, z) = (seen.x, -seen.y, -seen.z);
    // The sensor's convention: x = -cos(beta) sin(gamma), y = sin(beta),
    // z = cos(beta) cos(gamma).
    let beta = y.clamp(-1.0, 1.0).asin();
    let gamma = (-x).atan2(z);
    (
        beta.to_degrees() + rng.symmetric(noise),
        gamma.to_degrees() + rng.symmetric(noise),
    )
}

/// The heading a page is given with those (`alpha`, degrees), counted from
/// wherever the phone began to count: here from `ahead`.
pub fn heading_reading(r_wc: &Mat3, up: &Vec3, ahead: &Vec3, noise: f64, rng: &mut Rng) -> f64 {
    let top = r_wc.mul_vec(&Vec3::new(0.0, -1.0, 0.0));
    let left = up.cross(ahead);
    let (x, y) = (-top.dot(&left), top.dot(ahead));
    let alpha = (-x).atan2(y).to_degrees() + rng.symmetric(noise);
    alpha.rem_euclid(360.0)
}

// ----- a simulated accelerometer ---------------------------------------------

/// How a simulated browser reports its accelerometer.
#[derive(Clone, Copy)]
pub struct AccelModel {
    /// Report the readings with their sign reversed, as WebKit does.
    pub reversed: bool,
    /// Give only `accelerationIncludingGravity` (`acceleration` is null).
    pub gravity_only: bool,
    /// Noise on each axis of each reading (metres per second squared,
    /// uniform, this amplitude).
    pub noise: f64,
    /// A constant error on each of the device's axes (metres per second
    /// squared).
    pub bias: [f64; 3],
    /// Where the accelerometer sits from the camera, in the camera's axes
    /// (metres): it moves on an arc of its own when the phone turns.
    pub lever: Vec3,
}

impl AccelModel {
    /// An iPhone-like accelerometer: WebKit's sign, a little noise and
    /// bias, some centimetres from the camera.
    pub fn iphone() -> Self {
        AccelModel {
            reversed: true,
            gravity_only: false,
            noise: 0.03,
            bias: [0.02, -0.03, 0.015],
            lever: Vec3::new(0.02, 0.05, 0.0),
        }
    }
}

/// The readings an accelerometer gives at `t_ms` for a camera whose pose
/// (orientation camera-to-world, and centre in metres) at any time is
/// `pose(t_ms)`, where `up` is the direction opposite to gravity in that
/// world: `(acceleration, accelerationIncludingGravity)` in the device's
/// axes (X right, Y to the top edge, Z out of the screen), as a browser
/// reports them with the screen upright; NaN where it gives none.
pub fn acceleration_reading(
    pose: &dyn Fn(f64) -> (Mat3, Vec3),
    t_ms: f64,
    up: &Vec3,
    model: &AccelModel,
    rng: &mut Rng,
) -> ([f64; 3], [f64; 3]) {
    // Where the accelerometer is, and its acceleration by a central
    // difference (times in milliseconds).
    let place = |t: f64| {
        let (r, c) = pose(t);
        c.add(&r.mul_vec(&model.lever))
    };
    let h = 2.0;
    let acceleration = place(t_ms + h)
        .add(&place(t_ms - h))
        .sub(&place(t_ms).scale(2.0))
        .scale(1.0e6 / (h * h));
    let r = pose(t_ms).0;
    let device = |world: &Vec3, rng: &mut Rng| {
        let camera = r.transpose().mul_vec(world);
        let sign = if model.reversed { -1.0 } else { 1.0 };
        [
            sign * (camera.x + model.bias[0] + rng.symmetric(model.noise)),
            sign * (-camera.y + model.bias[1] + rng.symmetric(model.noise)),
            sign * (-camera.z + model.bias[2] + rng.symmetric(model.noise)),
        ]
    };
    // What an accelerometer feels is its acceleration and the push that
    // holds it up against gravity.
    let with_gravity = device(&acceleration.add(&up.scale(9.81)), rng);
    let linear = if model.gravity_only {
        [f64::NAN; 3]
    } else {
        device(&acceleration, rng)
    };
    (linear, with_gravity)
}
