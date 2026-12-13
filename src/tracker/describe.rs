//! What a point of the picture looks like, written down so that it can be
//! recognised from another distance and with the phone held another way.
//!
//! A map point keeps a piece of picture (`map::Looks`), which tells it apart
//! very well when the tracker knows roughly where the camera is: the piece
//! is drawn again for that view and compared pixel by pixel. When the
//! tracker has lost its place, it knows neither the distance nor where in
//! the picture to look, and every corner of the picture has to be compared
//! with every point of the map. That needs something cheap to compare that
//! does not depend on the view: ORB's 256 brightness comparisons (Rublee et
//! al., 2011), as a string of bits.
//!
//! ORB compares single pixels of a smoothed picture, at one size. Here each
//! comparison is between the mean brightness of two small squares, read from
//! running sums of the picture (`Sums`), so the pattern can be laid down at
//! any size: `scale` 2 compares squares twice as large, twice as far apart,
//! which is what the point's surroundings look like from half as far away.
//! A point is described at a few sizes when it is placed, and a corner of
//! the picture at a few sizes when it is compared, and two descriptions are
//! comparable when they were made over the same piece of the world.
//!
//! Two things differ from ORB, both found by comparing descriptions of wall
//! points in a simulated room seen from where they were mapped and after a
//! walk to a spot half as far again from the wall (`tests/placed_ground_truth.rs`):
//!
//! - The pattern is laid upright, with its top towards which way is up in
//!   the picture at the point (`upright_turn`), not turned by the direction
//!   the brightness leans to around the point (ORB's intensity centroid).
//!   The tracker knows which way is up, and the lean was too unsteady: only
//!   17% of the descriptions of one point from the two places differed in
//!   50 bits or fewer when turned by it, 40% when laid upright.
//! - A comparison says "darker" only when the first square is darker by a
//!   clear margin (`TIE`). Where both squares fall on something even, their
//!   order is the noise's, and differed from one picture to the next. With
//!   the margin, 83% of the descriptions differed in 50 bits or fewer, and
//!   the point's own description was the likest of all the corners' in 82%
//!   of cases (62% without).

use super::linalg::{Vec2, Vec3};
use crate::features::ORB_PATTERN;

/// Each comparison is between squares this many pixels across at scale 1:
/// about the smoothing ORB applies before comparing single pixels.
const BOX: f64 = 5.0;

/// A square is taken to be darker than another only if its mean is darker
/// by this many grey levels.
const TIE: f64 = 2.0;

/// The pattern is turned by whole steps of a full turn divided by this: a
/// point's own turn is never more than half a step (2.8 degrees) from one,
/// which costs a description next to nothing, and the pattern is laid out
/// for each step only once.
const TURN_STEPS: usize = 64;

/// The sizes a point is described at, a third of an octave apart: a point
/// described at one of them and a corner of the picture at another are
/// compared where the camera is now nearer or further by about the ratio
/// of the two, and the nearest ratio is never more than 12% out.
const SCALES: [f64; 4] = [1.0, 1.26, 1.587, 2.0];

/// A description: 256 bits, as four words.
type Bits = [u64; 4];

/// How many bits two descriptions differ in.
#[inline]
fn distance(a: &Bits, b: &Bits) -> u32 {
    (a[0] ^ b[0]).count_ones()
        + (a[1] ^ b[1]).count_ones()
        + (a[2] ^ b[2]).count_ones()
        + (a[3] ^ b[3]).count_ones()
}

/// A point described at each of `SCALES`. Where the picture does not reach
/// far enough round it for a scale, the description at the first scale
/// stands in: compared in its place it compares what is compared anyway.
#[derive(Debug, Clone)]
pub(crate) struct Described {
    at: [Bits; SCALES.len()],
}

impl Described {
    /// How alike a corner of the picture (`self`) and a map point
    /// (`point`) look, as the fewest bits that differ between descriptions
    /// of the same piece of the world: the corner as it is against the
    /// point at each scale (the camera is further now than when the point
    /// was described), and the corner at each larger scale against the
    /// point as it was (the camera is nearer).
    #[inline]
    pub fn unlike(&self, point: &Self) -> u32 {
        let (corner, point) = (&self.at, &point.at);
        distance(&corner[0], &point[0])
            .min(distance(&corner[0], &point[1]))
            .min(distance(&corner[0], &point[2]))
            .min(distance(&corner[0], &point[3]))
            .min(distance(&corner[1], &point[0]))
            .min(distance(&corner[2], &point[0]))
            .min(distance(&corner[3], &point[0]))
    }
}

/// Running sums of a grey picture: the sum over any rectangle in four
/// lookups.
struct Sums {
    width: usize,
    height: usize,
    sums: Vec<u32>,
}

impl Sums {
    pub fn new(gray: &[u8], width: usize, height: usize) -> Self {
        let across = width + 1;
        let mut sums = vec![0u32; across * (height + 1)];
        if gray.len() >= width * height {
            for y in 0..height {
                let mut row = 0u32;
                for x in 0..width {
                    row += gray[y * width + x] as u32;
                    sums[(y + 1) * across + x + 1] = sums[y * across + x + 1] + row;
                }
            }
        }
        Self {
            width,
            height,
            sums,
        }
    }

    /// The sum over the square whose top left corner is at `corner` in the
    /// sums (`y * (width + 1) + x`), `side` pixels across, `down` being
    /// `side` rows of the sums.
    #[inline]
    fn square(&self, corner: usize, side: usize, down: usize) -> u32 {
        // The true sum fits, so wrapping in between does no harm.
        self.sums[corner + down + side]
            .wrapping_add(self.sums[corner])
            .wrapping_sub(self.sums[corner + side])
            .wrapping_sub(self.sums[corner + down])
    }
}

/// How far from the point the pattern reaches at scale 1, turned any way.
fn pattern_reach() -> f64 {
    static REACH: std::sync::OnceLock<f64> = std::sync::OnceLock::new();
    *REACH.get_or_init(|| {
        ORB_PATTERN
            .iter()
            .flat_map(|&(x1, y1, x2, y2)| [(x1, y1), (x2, y2)])
            .map(|(x, y)| (x as f64).hypot(y as f64))
            .fold(0.0, f64::max)
    })
}

/// How far from the edge of the picture a point must be to be described at
/// `scale`.
fn margin(scale: f64) -> f64 {
    pattern_reach() * scale + BOX * scale / 2.0 + 2.0
}

/// How far to turn the pattern for a point seen along `at` (normalised
/// picture coordinates) so that its top is towards which way is up in the
/// picture there, given which way is up in the camera's axes (`up`, X right,
/// Y down, Z forward). Upright lines of the world meet in the picture where
/// the camera looks up or down, and "up in the picture" is then a different
/// way at every point: it is taken where the point is. 0 where up is
/// straight up the picture, and where the camera looks along up there (it
/// has no way up in the picture then).
pub(crate) fn upright_turn(up: &Vec3, at: &Vec2) -> f64 {
    // The way a point moves in the picture as it moves up in the world.
    let (x, y) = (up.x - at.x * up.z, up.y - at.y * up.z);
    if x.hypot(y) < 0.2 {
        return 0.0;
    }
    // The pattern's top, (0, -1), turned by the angle, is (sin, -cos).
    x.atan2(-y)
}

/// The pattern laid out at one scale and turn for pictures of one width:
/// for each comparison, where the top left corners of its two squares are
/// in the running sums, from the point's own place there.
struct Laid {
    side: usize,
    down: usize,
    tie: u32,
    need: f64,
    pairs: Vec<(isize, isize)>,
}

impl Laid {
    fn new(scale: f64, turn: f64, width: usize) -> Self {
        let across = (width + 1) as isize;
        let (sin, cos) = turn.sin_cos();
        let side = ((BOX * scale).round() as usize).max(1);
        let half = side as f64 / 2.0;
        // Halves are rounded up, and so are slivers short of a half: a
        // square turned with the pattern then covers the pixels it covered
        // before it was turned. (A quarter turn leaves the cosine 6e-17,
        // not 0, and rounding to the nearest let that decide which way a
        // half went, putting some squares a pixel off their partners.)
        let up = |value: f64| (value + 1e-9).round() as isize;
        let corner = |dx: i8, dy: i8| {
            let (dx, dy) = (dx as f64 * scale, dy as f64 * scale);
            up(sin * dx + cos * dy - half) * across + up(cos * dx - sin * dy - half)
        };
        Self {
            side,
            down: side * (width + 1),
            tie: (TIE * (side * side) as f64).round() as u32,
            need: margin(scale),
            pairs: ORB_PATTERN
                .iter()
                .map(|&(x1, y1, x2, y2)| (corner(x1, y1), corner(x2, y2)))
                .collect(),
        }
    }

    /// The point at (`x`, `y`) described, if the pattern lies inside the
    /// picture there.
    fn describe(&self, sums: &Sums, x: f64, y: f64) -> Option<Bits> {
        if x < self.need
            || y < self.need
            || x + self.need >= sums.width as f64
            || y + self.need >= sums.height as f64
        {
            return None;
        }
        let at =
            ((y + 1e-9).round() as usize * (sums.width + 1) + (x + 1e-9).round() as usize) as isize;
        let mut bits = [0u64; 4];
        for (bit, &(a, b)) in self.pairs.iter().enumerate() {
            // Squares of one size: comparing their sums is comparing means.
            let darker = sums.square((at + a) as usize, self.side, self.down);
            let lighter = sums.square((at + b) as usize, self.side, self.down);
            if darker + self.tie < lighter {
                bits[bit / 64] |= 1 << (bit % 64);
            }
        }
        Some(bits)
    }
}

/// Describes points of one picture: its running sums, and the pattern laid
/// out at each of `SCALES` for each step of turn as it is wanted.
pub(crate) struct Describer {
    sums: Sums,
    laid: Vec<Option<Laid>>,
}

impl Describer {
    pub fn new(gray: &[u8], width: usize, height: usize) -> Self {
        Self {
            sums: Sums::new(gray, width, height),
            laid: (0..TURN_STEPS * SCALES.len()).map(|_| None).collect(),
        }
    }

    /// The point at (`x`, `y`) described at every scale the picture allows,
    /// with the pattern turned by `turn` (`upright_turn`); `None` where the
    /// picture allows none.
    pub fn describe(&mut self, x: f64, y: f64, turn: f64) -> Option<Described> {
        let step = (turn / std::f64::consts::TAU * TURN_STEPS as f64).round() as i64;
        let step = step.rem_euclid(TURN_STEPS as i64) as usize;
        let mut at: [Option<Bits>; SCALES.len()] = [None; SCALES.len()];
        for (k, &scale) in SCALES.iter().enumerate() {
            let width = self.sums.width;
            let laid = self.laid[step * SCALES.len() + k].get_or_insert_with(|| {
                Laid::new(
                    scale,
                    step as f64 * std::f64::consts::TAU / TURN_STEPS as f64,
                    width,
                )
            });
            at[k] = laid.describe(&self.sums, x, y);
            if at[k].is_none() {
                // (A larger scale reaches further still.)
                break;
            }
        }
        let first = at[0]?;
        Some(Described {
            at: at.map(|bits| bits.unwrap_or(first)),
        })
    }
}

/// The point at (`x`, `y`) described over the piece of picture that ORB
/// would look at in a picture `scale` times larger, the pattern turned by
/// `turn`: `None` where that piece reaches over the edge of the picture.
/// (For any scale and turn; the tracker describes through `Describer`.)
#[cfg(test)]
fn describe(sums: &Sums, x: f64, y: f64, scale: f64, turn: f64) -> Option<Bits> {
    Laid::new(scale, turn, sums.width).describe(sums, x, y)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A picture with detail at every size: random brightness on a coarse
    /// grid, smoothly joined, plus finer random detail.
    fn texture(width: usize, height: usize, seed: u64) -> Vec<f64> {
        let mut state = seed;
        let mut next = || {
            state = state
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            ((state >> 33) as f64) / (1u64 << 31) as f64
        };
        let mut picture = vec![0.0; width * height];
        for (cell, weight) in [(16usize, 0.6), (6, 0.4)] {
            let (cw, ch) = (width / cell + 2, height / cell + 2);
            let grid: Vec<f64> = (0..cw * ch).map(|_| next()).collect();
            for y in 0..height {
                for x in 0..width {
                    let (fx, fy) = (x as f64 / cell as f64, y as f64 / cell as f64);
                    let (ix, iy) = (fx as usize, fy as usize);
                    let (ax, ay) = (fx - ix as f64, fy - iy as f64);
                    let g = |i: usize, j: usize| grid[j * cw + i];
                    let v = (1.0 - ay) * ((1.0 - ax) * g(ix, iy) + ax * g(ix + 1, iy))
                        + ay * ((1.0 - ax) * g(ix, iy + 1) + ax * g(ix + 1, iy + 1));
                    picture[y * width + x] += weight * v * 255.0;
                }
            }
        }
        picture
    }

    /// The picture as seen turned by `angle` and `larger` times as large
    /// about (`cx`, `cy`).
    fn seen_otherwise(
        picture: &[f64],
        width: usize,
        height: usize,
        cx: f64,
        cy: f64,
        angle: f64,
        larger: f64,
    ) -> Vec<u8> {
        let (sin, cos) = angle.sin_cos();
        let mut out = vec![0u8; width * height];
        for y in 0..height {
            for x in 0..width {
                // Where this pixel came from in the original.
                let (dx, dy) = ((x as f64 - cx) / larger, (y as f64 - cy) / larger);
                let (sx, sy) = (cx + cos * dx + sin * dy, cy - sin * dx + cos * dy);
                let (ix, iy) = (sx.floor(), sy.floor());
                if ix < 0.0 || iy < 0.0 || ix + 1.0 >= width as f64 || iy + 1.0 >= height as f64 {
                    continue;
                }
                let (ax, ay) = (sx - ix, sy - iy);
                let (ix, iy) = (ix as usize, iy as usize);
                let p = |i: usize, j: usize| picture[j * width + i];
                let v = (1.0 - ay) * ((1.0 - ax) * p(ix, iy) + ax * p(ix + 1, iy))
                    + ay * ((1.0 - ax) * p(ix, iy + 1) + ax * p(ix + 1, iy + 1));
                out[y * width + x] = v.round().clamp(0.0, 255.0) as u8;
            }
        }
        out
    }

    fn as_bytes(picture: &[f64]) -> Vec<u8> {
        picture
            .iter()
            .map(|v| v.round().clamp(0.0, 255.0) as u8)
            .collect()
    }

    const SIDE: usize = 240;

    /// The median distance between the descriptions of points near the
    /// middle of the picture and of the same points seen otherwise.
    fn median_distance(angle: f64, larger: f64, scale_seen: f64) -> u32 {
        let picture = texture(SIDE, SIDE, 7);
        let (c, half) = (SIDE as f64 / 2.0, SIDE as f64 / 2.0);
        let original = Sums::new(&as_bytes(&picture), SIDE, SIDE);
        let other = Sums::new(
            &seen_otherwise(&picture, SIDE, SIDE, c, half, angle, larger),
            SIDE,
            SIDE,
        );
        let (sin, cos) = angle.sin_cos();
        let mut distances = Vec::new();
        for (dx, dy) in [
            (0.0, 0.0),
            (8.0, -5.0),
            (-6.0, 9.0),
            (10.0, 10.0),
            (-9.0, -7.0),
        ] {
            let a = describe(&original, c + dx, half + dy, 1.0, 0.0).expect("inside");
            let (ox, oy) = (
                c + larger * (cos * dx - sin * dy),
                half + larger * (sin * dx + cos * dy),
            );
            let b = describe(&other, ox, oy, scale_seen, up_turned_by(angle)).expect("inside");
            distances.push(distance(&a, &b));
        }
        distances.sort_unstable();
        distances[distances.len() / 2]
    }

    /// Which way is up in the picture, for a camera turned about its line of
    /// sight so that the picture is turned by `angle`.
    fn up_turned_by(angle: f64) -> f64 {
        upright_turn(
            &Vec3::new(angle.sin(), -angle.cos(), 0.0),
            &Vec2::new(0.0, 0.0),
        )
    }

    #[test]
    fn a_point_is_described_alike_whichever_way_up_it_is_seen() {
        for degrees in [0.0f64, 30.0, 90.0, 160.0] {
            let angle = degrees.to_radians();
            assert!((up_turned_by(angle) - angle).abs() < 1e-9);
            let d = median_distance(angle, 1.0, 1.0);
            assert!(d <= 25, "turned {degrees} degrees: {d} bits differ");
        }
    }

    #[test]
    fn up_in_the_picture_is_where_upright_lines_meet() {
        // A camera held upright: up is straight up the picture everywhere.
        let upright = Vec3::new(0.0, -1.0, 0.0);
        for at in [
            Vec2::new(0.0, 0.0),
            Vec2::new(0.4, -0.3),
            Vec2::new(-0.5, 0.6),
        ] {
            assert!(upright_turn(&upright, &at).abs() < 1e-12);
        }
        // Looking down by 60 degrees: upright lines meet below the picture,
        // and on its right they lean to the left at the top.
        let (sin, cos) = 60f64.to_radians().sin_cos();
        let down = Vec3::new(0.0, -cos, -sin);
        assert!(upright_turn(&down, &Vec2::new(0.0, 0.0)).abs() < 1e-12);
        assert!(upright_turn(&down, &Vec2::new(0.5, 0.0)) > 0.5);
        assert!(upright_turn(&down, &Vec2::new(-0.5, 0.0)) < -0.5);
        // Looking straight down there is no way up in the middle.
        assert_eq!(
            upright_turn(&Vec3::new(0.0, 0.0, -1.0), &Vec2::new(0.0, 0.0)),
            0.0
        );
    }

    #[test]
    fn a_point_seen_larger_is_described_alike_at_the_scale_it_is_seen_at() {
        for larger in [1.4f64, 2.0] {
            let alike = median_distance(0.3, larger, larger);
            assert!(alike <= 16, "{larger} times larger: {alike} bits differ");
            // At its own scale it is not the same piece of the world.
            let unlike = median_distance(0.3, larger, 1.0);
            assert!(unlike > alike + 40, "{larger}: {unlike} against {alike}");
        }
    }

    #[test]
    fn different_points_are_described_differently() {
        let picture = as_bytes(&texture(SIDE, SIDE, 11));
        let sums = Sums::new(&picture, SIDE, SIDE);
        let points: Vec<Bits> = (0..6)
            .flat_map(|i| (0..6).map(move |j| (50.0 + 28.0 * i as f64, 50.0 + 28.0 * j as f64)))
            .filter_map(|(x, y)| describe(&sums, x, y, 1.0, 0.0))
            .collect();
        assert!(points.len() >= 30);
        let mut distances = Vec::new();
        for (i, a) in points.iter().enumerate() {
            for b in &points[i + 1..] {
                distances.push(distance(a, b));
            }
        }
        distances.sort_unstable();
        let median = distances[distances.len() / 2];
        assert!(
            median >= 110,
            "median distance between different points {median}"
        );
        let twentieth = distances[distances.len() / 20];
        assert!(twentieth >= 65, "a twentieth closer than {twentieth}");
    }

    #[test]
    fn a_point_too_near_the_edge_is_not_described() {
        let sums = Sums::new(&vec![128u8; 100 * 100], 100, 100);
        assert!(describe(&sums, 50.0, 50.0, 1.0, 0.0).is_some());
        assert!(describe(&sums, 10.0, 50.0, 1.0, 0.0).is_none());
        assert!(describe(&sums, 50.0, 50.0, 3.0, 0.0).is_none());
    }

    #[test]
    fn the_running_sums_add_up() {
        let picture: Vec<u8> = (0..20 * 10).map(|i| (i * 7 % 251) as u8).collect();
        let sums = Sums::new(&picture, 20, 10);
        let direct: u32 = (3..8)
            .flat_map(|y| (4..9).map(move |x| (x, y)))
            .map(|(x, y)| picture[y * 20 + x] as u32)
            .sum();
        // The square 5 across from (4, 3) is x 4..9, y 3..8; the sums have
        // 21 to a row.
        assert_eq!(sums.square(3 * 21 + 4, 5, 5 * 21), direct);
    }
}
