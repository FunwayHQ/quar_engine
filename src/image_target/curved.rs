//! Pictures on curved surfaces: a label round a bottle or a can (a
//! cylinder), or round a cup (a cone).
//!
//! The picture registered is the label unrolled: its columns run round the
//! axis, its rows down the side, from the label's top edge to its bottom
//! edge. Round a cylinder that is the label as printed. Round a cone it is
//! the label straightened: a label printed for a cone is a curved band, and
//! the picture registered is that band with its arcs drawn straight.
//!
//! A label has a place in the frame of its object: the origin on the axis
//! at the height of the label's middle, X across the label's middle, Y down
//! the axis, Z away from someone facing the label's middle. A label facing
//! the camera head on has the turn of a flat picture facing it: none.

use crate::tracker::linalg::{Mat3, Vec2, Vec3};

/// A label round a cylinder or a cone frustum, in metres.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Curved {
    /// The radius at the label's top edge.
    pub radius_top: f64,
    /// The radius at its bottom edge.
    pub radius_bottom: f64,
    /// Its length down the side, from its top edge to its bottom edge (as
    /// a tape measure laid on the surface reads it).
    pub side: f64,
    /// The angle round the axis the label covers (radians).
    pub arc: f64,
    /// Its height along the axis.
    pub height: f64,
    /// Width and height of the picture registered, in pixels.
    pub picture: (f64, f64),
}

impl Curved {
    /// The shape of a label whose picture is `width` by `height` pixels:
    /// its radii at its top and bottom edges and its length down the side.
    /// The label covers as much of the way round as its picture's shape
    /// says (its width at the middle against its length down the side).
    /// None where the measures do not make a label: a radius or the side not
    /// positive, the side shorter than the difference of the radii, or a
    /// label that would go round more than once.
    pub fn new(
        radius_top: f64,
        radius_bottom: f64,
        side: f64,
        width: u32,
        height: u32,
    ) -> Option<Self> {
        let all_finite = [radius_top, radius_bottom, side]
            .iter()
            .all(|v| v.is_finite());
        if !all_finite || radius_top <= 0.0 || radius_bottom <= 0.0 || side <= 0.0 {
            return None;
        }
        if width == 0 || height == 0 {
            return None;
        }
        let rise = radius_bottom - radius_top;
        if rise.abs() >= side {
            return None;
        }
        let middle = 0.5 * (radius_top + radius_bottom);
        let arc = width as f64 / height as f64 * side / middle;
        // A label a little over the whole way round overlaps itself, which is
        // how labels are stuck on; more than that is a mistake in a measure.
        if arc > std::f64::consts::TAU * 1.05 {
            return None;
        }
        Some(Self {
            radius_top,
            radius_bottom,
            side,
            arc,
            height: (side * side - rise * rise).sqrt(),
            picture: (width as f64, height as f64),
        })
    }

    /// The label's width at its middle, in metres.
    pub fn width(&self) -> f64 {
        self.arc * 0.5 * (self.radius_top + self.radius_bottom)
    }

    /// The angle round the axis (0 across the label's middle) and the share
    /// of the way down the side (-0.5 at the top edge, 0.5 at the bottom)
    /// of the picture's pixel `p`.
    fn angle_and_share(&self, p: &Vec2) -> (f64, f64) {
        (
            (p.x / self.picture.0 - 0.5) * self.arc,
            p.y / self.picture.1 - 0.5,
        )
    }

    /// Where the picture's pixel `p` is in the object's frame.
    pub fn point(&self, p: &Vec2) -> Vec3 {
        let (angle, share) = self.angle_and_share(p);
        let radius = 0.5 * (self.radius_top + self.radius_bottom)
            + share * (self.radius_bottom - self.radius_top);
        Vec3::new(
            radius * angle.sin(),
            share * self.height,
            -radius * angle.cos(),
        )
    }

    /// The way out of the surface at the picture's pixel `p` (unit length).
    pub fn normal(&self, p: &Vec2) -> Vec3 {
        let (angle, _) = self.angle_and_share(p);
        let rise = self.radius_bottom - self.radius_top;
        Vec3::new(
            self.height * angle.sin() / self.side,
            -rise / self.side,
            -self.height * angle.cos() / self.side,
        )
    }

    /// The pixel of the picture whose column faces a camera at `centre` (in
    /// the object's frame) most nearly, half way down: where the label is
    /// best seen. Clamped to the label's edges where the camera looks at
    /// the back of the object.
    pub fn facing_point(&self, centre: &Vec3) -> Vec2 {
        let towards = centre.x.atan2(-centre.z);
        let share = (towards / self.arc).clamp(-0.5, 0.5);
        Vec2::new((share + 0.5) * self.picture.0, 0.5 * self.picture.1)
    }
}

/// A lens: focal lengths and the middle of the picture, in pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Lens {
    pub fx: f64,
    pub fy: f64,
    pub cx: f64,
    pub cy: f64,
}

impl Lens {
    /// Where a point in the camera's frame is seen, or None behind it.
    pub fn project(&self, at: &Vec3) -> Option<Vec2> {
        (at.z > 1e-9).then(|| {
            Vec2::new(
                self.fx * at.x / at.z + self.cx,
                self.fy * at.y / at.z + self.cy,
            )
        })
    }

    /// A pixel as a point of the plane one unit ahead of the camera.
    pub fn normalised(&self, p: &Vec2) -> Vec2 {
        Vec2::new((p.x - self.cx) / self.fx, (p.y - self.cy) / self.fy)
    }
}

/// A label on its object, seen by a camera: the object's pose in the
/// camera's frame, the label's shape, and the camera's lens.
#[derive(Debug, Clone, Copy)]
pub struct Placed {
    /// Object to camera.
    pub rotation: Mat3,
    /// The object's origin in the camera's frame.
    pub translation: Vec3,
    pub shape: Curved,
    pub lens: Lens,
}

impl Placed {
    /// The camera's centre in the object's frame.
    pub fn camera_centre(&self) -> Vec3 {
        self.rotation
            .transpose()
            .mul_vec(&self.translation)
            .scale(-1.0)
    }

    /// How squarely the surface at the picture's pixel `p` faces the
    /// camera: the cosine of the angle between the way out of the surface
    /// and the way to the camera (below zero where it faces away).
    pub fn facing(&self, p: &Vec2) -> f64 {
        let point = self.shape.point(p);
        let towards = self.camera_centre().sub(&point);
        let length = towards.norm();
        if length < 1e-12 {
            return -1.0;
        }
        self.shape.normal(p).dot(&towards) / length
    }

    /// Where the picture's pixel `p` is seen in the frame, or None where
    /// the surface there faces away from the camera or is behind it.
    pub fn at(&self, p: &Vec2) -> Option<Vec2> {
        if self.facing(p) <= 0.0 {
            return None;
        }
        self.at_any(p)
    }

    /// How the frame moves with the picture about its pixel `p`: frame
    /// pixels per picture pixel, row by row ([dx/du, dx/dv, dy/du, dy/dv]).
    pub fn jacobian(&self, p: &Vec2) -> Option<[f64; 4]> {
        let seen = |u: f64, v: f64| self.at_any(&Vec2::new(u, v));
        let step = 0.5;
        let (right, left) = (seen(p.x + step, p.y)?, seen(p.x - step, p.y)?);
        let (down, up) = (seen(p.x, p.y + step)?, seen(p.x, p.y - step)?);
        Some([
            (right.x - left.x) / (2.0 * step),
            (down.x - up.x) / (2.0 * step),
            (right.y - left.y) / (2.0 * step),
            (down.y - up.y) / (2.0 * step),
        ])
    }

    /// The columns of the picture that face the camera, as the stretch from
    /// the first to the last (in pixels): the longest run of them, where the
    /// label goes so far round that it is seen at both ends. None where no
    /// column does.
    pub fn columns_in_view(&self) -> Option<(f64, f64)> {
        const STEPS: usize = 96;
        let (width, height) = self.shape.picture;
        let facing: Vec<bool> = (0..=STEPS)
            .map(|k| self.facing(&Vec2::new(width * k as f64 / STEPS as f64, 0.5 * height)) > 0.0)
            .collect();
        let mut best: Option<(usize, usize)> = None;
        let mut start = None;
        for (k, &seen) in facing.iter().enumerate() {
            match (seen, start) {
                (true, None) => start = Some(k),
                (false, Some(s)) => {
                    if best.is_none_or(|(a, b)| k - 1 - s > b - a) {
                        best = Some((s, k - 1));
                    }
                    start = None;
                }
                _ => {}
            }
        }
        if let Some(s) = start {
            if best.is_none_or(|(a, b)| STEPS - s > b - a) {
                best = Some((s, STEPS));
            }
        }
        best.map(|(a, b)| {
            (
                width * a as f64 / STEPS as f64,
                width * b as f64 / STEPS as f64,
            )
        })
    }

    /// The outline of the part of the label in view, round it from its top
    /// left: along its top edge, down its right side, back along its bottom
    /// edge and up its left side.
    pub fn outline(&self) -> Vec<Vec2> {
        let Some((first, last)) = self.columns_in_view() else {
            return Vec::new();
        };
        let height = self.shape.picture.1;
        const ALONG: usize = 24;
        const DOWN: usize = 6;
        let mut outline = Vec::with_capacity(2 * (ALONG + DOWN));
        // Along the top, down the right, back along the bottom, up the left.
        for k in 0..2 * (ALONG + DOWN) {
            let (u, v) = match k {
                k if k < ALONG => (first + (last - first) * k as f64 / ALONG as f64, 0.0),
                k if k < ALONG + DOWN => (last, height * (k - ALONG) as f64 / DOWN as f64),
                k if k < 2 * ALONG + DOWN => {
                    let back = 2 * ALONG + DOWN - k;
                    (first + (last - first) * back as f64 / ALONG as f64, height)
                }
                k => (
                    first,
                    height * (2 * (ALONG + DOWN) - k) as f64 / DOWN as f64,
                ),
            };
            if let Some(seen) = self.at_any(&Vec2::new(u, v)) {
                outline.push(seen);
            }
        }
        outline
    }

    /// Where the picture's pixel `p` is seen, facing the camera or not
    /// (None only behind the camera). Not inlined: it is called from many
    /// places, and each copy would cost the download a few hundred bytes.
    #[inline(never)]
    pub fn at_any(&self, p: &Vec2) -> Option<Vec2> {
        let point = self
            .rotation
            .mul_vec(&self.shape.point(p))
            .add(&self.translation);
        self.lens.project(&point)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bottle() -> Curved {
        // A label 9 cm down the side of a bottle 3.3 cm across the radius,
        // its picture 480 x 320.
        Curved::new(0.033, 0.033, 0.09, 480, 320).unwrap()
    }

    #[test]
    fn a_label_goes_round_as_far_as_its_picture_says() {
        let label = bottle();
        // 480 / 320 * 9 cm = 13.5 cm round a radius of 3.3 cm.
        assert!((label.arc - 0.135 / 0.033).abs() < 1e-12);
        assert!((label.width() - 0.135).abs() < 1e-12);
        assert!((label.height - 0.09).abs() < 1e-12);
        // Its middle faces -Z, its top edge is above the origin (Y down).
        let middle = label.point(&Vec2::new(240.0, 160.0));
        assert!((middle.x).abs() < 1e-12 && (middle.y).abs() < 1e-12);
        assert!((middle.z + 0.033).abs() < 1e-12);
        let top = label.point(&Vec2::new(240.0, 0.0));
        assert!((top.y + 0.045).abs() < 1e-12);
        let n = label.normal(&Vec2::new(240.0, 160.0));
        assert!((n.z + 1.0).abs() < 1e-12);
        // Too far round, or a side shorter than the radii's difference.
        assert!(Curved::new(0.01, 0.01, 0.09, 480, 320).is_none());
        assert!(Curved::new(0.03, 0.05, 0.01, 480, 320).is_none());
        assert!(Curved::new(0.0, 0.03, 0.09, 480, 320).is_none());
    }

    #[test]
    fn a_cone_leans_its_surface_and_its_normal() {
        // Wider at the top, as a cup is.
        let cup = Curved::new(0.042, 0.032, 0.095, 480, 320).unwrap();
        let rise: f64 = 0.032 - 0.042;
        assert!((cup.height - (0.095f64.powi(2) - rise.powi(2)).sqrt()).abs() < 1e-12);
        let top = cup.point(&Vec2::new(240.0, 0.0));
        let bottom = cup.point(&Vec2::new(240.0, 320.0));
        assert!((top.z + 0.042).abs() < 1e-12 && (bottom.z + 0.032).abs() < 1e-12);
        // The way out of the surface is square to the side.
        let n = cup.normal(&Vec2::new(240.0, 160.0));
        let down_the_side = bottom.sub(&top);
        assert!(n.dot(&down_the_side).abs() < 1e-12);
        assert!((n.norm() - 1.0).abs() < 1e-12);
        // Wider at the top, the side faces down a little (Y is down).
        assert!(n.y > 0.0);
    }

    #[test]
    fn a_label_seen_head_on_is_in_view_about_its_middle_only() {
        let label = bottle();
        let lens = Lens {
            fx: 600.0,
            fy: 600.0,
            cx: 320.0,
            cy: 240.0,
        };
        let placed = Placed {
            rotation: Mat3::identity(),
            translation: Vec3::new(0.0, 0.0, 0.3),
            shape: label,
            lens,
        };
        let centre = placed.camera_centre();
        assert!((centre.z + 0.3).abs() < 1e-12);
        // The label's middle is where the camera looks, 30 cm - 3.3 cm away.
        let middle = placed.at(&Vec2::new(240.0, 160.0)).unwrap();
        assert!((middle.x - 320.0).abs() < 1e-9 && (middle.y - 240.0).abs() < 1e-9);
        // Its ends go round the back: out of view.
        assert!(placed.at(&Vec2::new(0.0, 160.0)).is_none());
        let (first, last) = placed.columns_in_view().unwrap();
        assert!(first > 0.0 && last < 480.0);
        assert!(((first + last) / 2.0 - 240.0).abs() < 6.0);
        // Seen square on, the middle grows as a flat picture would.
        let j = placed.jacobian(&Vec2::new(240.0, 160.0)).unwrap();
        let metres_per_pixel = 0.09 / 320.0;
        let expected = 600.0 * metres_per_pixel / (0.3 - 0.033);
        // (a difference over a pixel: a little off the derivative)
        assert!((j[0] - expected).abs() < 1e-4 * expected);
        assert!((j[3] - expected).abs() < 1e-4 * expected);
        assert!(j[1].abs() < 1e-9 && j[2].abs() < 1e-9);
        let outline = placed.outline();
        assert_eq!(outline.len(), 60);
    }
}
