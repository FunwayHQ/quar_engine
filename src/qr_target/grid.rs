//! From a picture to a symbol's grid of modules.
//!
//! The three finder patterns give a symbol's place, size and turn in the
//! picture, but not its tilt: a square seen at an angle has four corners,
//! and the fourth has no finder pattern. Symbols of version 2 and above
//! carry a small alignment pattern near that corner. Finding it gives a
//! fourth point, and with four points the grid can be laid over the picture
//! in true perspective: the modules can be read even when the symbol is
//! tilted, and where its fourth corner really is says how it is tilted.

use super::decode::{alignment_centre, decode, modules_per_side, Decoded, Grid, MAX_VERSION};
use super::finder::QrCandidate;
use crate::tracker::homography::compute_homography;
use crate::tracker::linalg::{Mat3, Vec2};

/// A symbol as it was read from the picture.
#[derive(Debug, Clone)]
pub struct Reading {
    /// Outer corners of the symbol in the picture: top-left, top-right,
    /// bottom-right, bottom-left.
    pub corners: [Vec2; 4],
    /// Whether the bottom-right corner was measured, which it is for every
    /// symbol that was read (through its alignment pattern, or for a
    /// version 1 symbol by fitting the grid to its modules). For a symbol
    /// that was not read it is completed as a parallelogram from the other
    /// three, which hides any tilt.
    pub tilt_measured: bool,
    /// What the symbol says, if it could be read.
    pub decoded: Option<Decoded>,
}

/// The least difference between light and dark (grey levels) at which a
/// symbol is worth reading.
const MIN_CONTRAST: f64 = 12.0;

/// The alignment pattern must agree with its template this well (1 is
/// perfect agreement on all 25 modules).
const ALIGNMENT_AGREEMENT: f64 = 0.7;

struct Picture<'a> {
    gray: &'a [u8],
    width: usize,
    height: usize,
}

impl Picture<'_> {
    /// Brightness at a point, between the pixels around it. `None` outside.
    fn at(&self, x: f64, y: f64) -> Option<f64> {
        // Pixel centres are at whole coordinates plus a half.
        let (x, y) = (x - 0.5, y - 0.5);
        if x < 0.0 || y < 0.0 || x > (self.width - 1) as f64 || y > (self.height - 1) as f64 {
            return None;
        }
        let (x0, y0) = (x.floor() as usize, y.floor() as usize);
        let (x1, y1) = ((x0 + 1).min(self.width - 1), (y0 + 1).min(self.height - 1));
        let (fx, fy) = (x - x0 as f64, y - y0 as f64);
        let pixel = |px: usize, py: usize| self.gray[py * self.width + px] as f64;
        Some(
            pixel(x0, y0) * (1.0 - fx) * (1.0 - fy)
                + pixel(x1, y0) * fx * (1.0 - fy)
                + pixel(x0, y1) * (1.0 - fx) * fy
                + pixel(x1, y1) * fx * fy,
        )
    }
}

/// How bright dark and light modules are around one finder pattern.
#[derive(Debug, Clone, Copy)]
struct Levels {
    dark: f64,
    light: f64,
}

impl Levels {
    fn threshold(&self) -> f64 {
        0.5 * (self.dark + self.light)
    }

    fn half_contrast(&self) -> f64 {
        0.5 * (self.light - self.dark)
    }

    /// How far on the dark (positive) or light (negative) side a brightness
    /// is, from -1 to 1.
    fn darkness(&self, value: f64) -> f64 {
        ((self.threshold() - value) / self.half_contrast()).clamp(-1.0, 1.0)
    }
}

/// A square pattern of modules around a centre module: whether a module is
/// dark, by the larger of its two distances from the centre.
type Pattern = fn(u32) -> bool;

/// The alignment pattern: a dark module, a light ring, a dark ring.
fn alignment_pattern(ring: u32) -> bool {
    ring != 1
}

/// How well a pattern is seen at `centre`, with one module along each side
/// being `across` and `down` in the picture: 1 if every module is fully on
/// its side of the threshold, 0 for no agreement at all.
fn agreement(
    picture: &Picture,
    centre: Vec2,
    across: Vec2,
    down: Vec2,
    pattern: Pattern,
    reach: i32,
    levels: &Levels,
) -> f64 {
    let mut sum = 0.0;
    let mut count = 0.0;
    for j in -reach..=reach {
        for i in -reach..=reach {
            let x = centre.x + i as f64 * across.x + j as f64 * down.x;
            let y = centre.y + i as f64 * across.y + j as f64 * down.y;
            count += 1.0;
            let Some(value) = picture.at(x, y) else {
                continue;
            };
            let dark = pattern(i.unsigned_abs().max(j.unsigned_abs()));
            let darkness = levels.darkness(value);
            sum += if dark { darkness } else { -darkness };
        }
    }
    sum / count
}

/// The place near `around` where a pattern is seen best, looking up to
/// `radius` modules away, and how well it is seen there.
#[allow(clippy::too_many_arguments)]
fn settle(
    picture: &Picture,
    around: Vec2,
    across: Vec2,
    down: Vec2,
    pattern: Pattern,
    reach: i32,
    radius: f64,
    levels: &Levels,
) -> (Vec2, f64) {
    let at = |u: f64, v: f64| {
        Vec2::new(
            around.x + u * across.x + v * down.x,
            around.y + u * across.y + v * down.y,
        )
    };
    let score = |u: f64, v: f64| agreement(picture, at(u, v), across, down, pattern, reach, levels);

    // Coarsely over the whole neighbourhood, then closer and closer around
    // the best place found.
    let mut best = (0.0, 0.0, score(0.0, 0.0));
    let steps = (radius / 0.5).ceil() as i32;
    for j in -steps..=steps {
        for i in -steps..=steps {
            let (u, v) = (i as f64 * 0.5, j as f64 * 0.5);
            let s = score(u, v);
            if s > best.2 {
                best = (u, v, s);
            }
        }
    }
    let mut step = 0.25;
    while step > 0.02 {
        let (u0, v0) = (best.0, best.1);
        for j in -1..=1 {
            for i in -1..=1 {
                if i == 0 && j == 0 {
                    continue;
                }
                let (u, v) = (u0 + i as f64 * step, v0 + j as f64 * step);
                let s = score(u, v);
                if s > best.2 {
                    best = (u, v, s);
                }
            }
        }
        step *= 0.5;
    }

    // The agreement is the same over a small stretch around the true place:
    // wherever every sample still falls inside its own module. The pattern
    // is at the middle of that stretch, so walk to its two ends, each way.
    let nearly = best.2 - 0.02;
    let (mut u, mut v) = (best.0, best.1);
    for axis in 0..2 {
        let reach = |direction: f64| {
            let mut far = 0.0;
            while far < 0.6 {
                let next = far + 0.05;
                let s = if axis == 0 {
                    score(u + direction * next, v)
                } else {
                    score(u, v + direction * next)
                };
                if s < nearly {
                    break;
                }
                far = next;
            }
            far
        };
        let shift = 0.5 * (reach(1.0) - reach(-1.0));
        if axis == 0 {
            u += shift;
        } else {
            v += shift;
        }
    }
    (at(u, v), best.2)
}

/// A finder pattern as measured in the picture: its centre, one module
/// across and one module down at that place, and how bright dark and light
/// are there.
#[derive(Debug, Clone, Copy)]
struct Finder {
    centre: Vec2,
    across: Vec2,
    down: Vec2,
    levels: Levels,
}

/// From a point inside a pattern's dark middle, walk along `direction` (a
/// unit vector) and report how far away the first `count` (at most three)
/// edges are: where the dark middle ends, where the light ring ends, where
/// the dark ring ends. For a finder pattern these are 1.5, 2.5 and 3.5
/// modules from its centre; for an alignment pattern 0.5, 1.5 and 2.5.
/// `None` if they are not there within `limit` pixels.
fn walk_out(
    picture: &Picture,
    from: Vec2,
    direction: Vec2,
    threshold: f64,
    limit: f64,
    count: usize,
) -> Option<[f64; 3]> {
    const STEP: f64 = 0.25;
    let value_at = |distance: f64| {
        picture.at(
            from.x + distance * direction.x,
            from.y + distance * direction.y,
        )
    };
    let mut edges = [0.0; 3];
    let mut found = 0;
    let mut previous = value_at(0.0)?;
    if previous >= threshold {
        return None; // not in the dark core
    }
    let mut distance = STEP;
    while distance <= limit && found < count {
        let value = value_at(distance)?;
        // Edges alternate: dark to light, light to dark, dark to light.
        let leaving_dark = found % 2 == 0;
        let crossed = if leaving_dark {
            previous < threshold && value >= threshold
        } else {
            previous >= threshold && value < threshold
        };
        if crossed {
            // Where between the two samples the threshold lies.
            let share = (threshold - previous) / (value - previous);
            edges[found] = distance - STEP + share * STEP;
            found += 1;
        }
        previous = value;
        distance += STEP;
    }
    (found == count).then_some(edges)
}

/// Measure a finder pattern: starting from a rough centre and a rough
/// module size, find where the pattern's edges are along the symbol's two
/// directions, and from them its centre and the size of a module each way
/// at this place in the picture.
///
/// A symbol seen at an angle has modules of different sizes at its three
/// finder patterns (the nearer ones are larger) and different sizes across
/// and down (the tilt squeezes one of them). Measuring each pattern for
/// itself is what tells the symbol's version, and what lets the patterns be
/// compared with a template of the right shape afterwards.
fn measure_finder(
    picture: &Picture,
    rough_centre: Vec2,
    across_direction: Vec2,
    down_direction: Vec2,
    rough_module: f64,
) -> Option<Finder> {
    let directions = [
        across_direction,
        Vec2::new(-across_direction.x, -across_direction.y),
        down_direction,
        Vec2::new(-down_direction.x, -down_direction.y),
    ];
    let limit = 7.0 * rough_module + 4.0;

    // Dark is what the middle of the core looks like; light, the brightest
    // stretch met on the way out through the ring.
    let dark = picture.at(rough_centre.x, rough_centre.y)?;
    let mut light = 0.0;
    for direction in &directions {
        let mut brightest: f64 = 0.0;
        let mut distance = 0.5 * rough_module;
        while distance <= 3.5 * rough_module {
            if let Some(value) = picture.at(
                rough_centre.x + distance * direction.x,
                rough_centre.y + distance * direction.y,
            ) {
                brightest = brightest.max(value);
            }
            distance += 0.5;
        }
        light += brightest / 4.0;
    }
    let mut levels = Levels { dark, light };
    if levels.light - levels.dark < MIN_CONTRAST {
        return None;
    }

    let mut centre = rough_centre;
    let mut modules = [rough_module; 2];
    // Twice: the walk across depends on being at the right height, and the
    // walk down on being at the right place across.
    for _ in 0..2 {
        for axis in 0..2 {
            let threshold = levels.threshold();
            let forward = walk_out(picture, centre, directions[2 * axis], threshold, limit, 3)?;
            let backward = walk_out(
                picture,
                centre,
                directions[2 * axis + 1],
                threshold,
                limit,
                3,
            )?;
            // The pattern is as far to one side of its centre as to the
            // other: move the centre to the middle of its outer edges.
            let shift = 0.5 * (forward[2] - backward[2]);
            centre = Vec2::new(
                centre.x + shift * directions[2 * axis].x,
                centre.y + shift * directions[2 * axis].y,
            );
            // Its three rings end 3, 5 and 7 modules apart.
            modules[axis] = ((forward[0] + backward[0]) / 3.0
                + (forward[1] + backward[1]) / 5.0
                + (forward[2] + backward[2]) / 7.0)
                / 3.0;
        }
    }
    if modules.iter().any(|&m| !(0.5..=400.0).contains(&m)) {
        return None;
    }
    let across = Vec2::new(
        across_direction.x * modules[0],
        across_direction.y * modules[0],
    );
    let down = Vec2::new(down_direction.x * modules[1], down_direction.y * modules[1]);
    if let Some(better) = finder_levels(picture, centre, across, down) {
        if better.light - better.dark >= MIN_CONTRAST {
            levels = better;
        }
    }
    Some(Finder {
        centre,
        across,
        down,
        levels,
    })
}

/// An alignment pattern as measured in the picture: its centre and one
/// module across and down there.
#[derive(Debug, Clone, Copy)]
struct Alignment {
    centre: Vec2,
    across: Vec2,
    down: Vec2,
}

/// Measure an alignment pattern from a point inside its dark middle module:
/// where its middle and its light ring end, each way along the symbol's
/// two directions, gives its centre and the size of a module there. (Its
/// outer dark ring is not used: what lies beyond is data, dark as often as
/// light, so the ring's outer edge is not always there to find.)
fn measure_alignment(
    picture: &Picture,
    rough_centre: Vec2,
    across_direction: Vec2,
    down_direction: Vec2,
    rough_module: f64,
    threshold: f64,
) -> Option<Alignment> {
    let directions = [
        across_direction,
        Vec2::new(-across_direction.x, -across_direction.y),
        down_direction,
        Vec2::new(-down_direction.x, -down_direction.y),
    ];
    let limit = 3.0 * rough_module + 2.0;
    let mut centre = rough_centre;
    let mut modules = [rough_module; 2];
    for _ in 0..2 {
        for axis in 0..2 {
            let forward = walk_out(picture, centre, directions[2 * axis], threshold, limit, 2)?;
            let backward = walk_out(
                picture,
                centre,
                directions[2 * axis + 1],
                threshold,
                limit,
                2,
            )?;
            // Both edges are as far to one side of the centre as to the other.
            let shift = 0.25 * ((forward[0] - backward[0]) + (forward[1] - backward[1]));
            centre = Vec2::new(
                centre.x + shift * directions[2 * axis].x,
                centre.y + shift * directions[2 * axis].y,
            );
            // They are one module and three modules apart.
            modules[axis] = 0.5 * ((forward[0] + backward[0]) + (forward[1] + backward[1]) / 3.0);
        }
    }
    // Something of quite another size is not the pattern that was found.
    if modules
        .iter()
        .any(|&m| m < 0.6 * rough_module || m > 1.6 * rough_module)
    {
        return None;
    }
    Some(Alignment {
        centre,
        across: scaled(&across_direction, modules[0]),
        down: scaled(&down_direction, modules[1]),
    })
}

/// How bright the dark core and the light ring of a finder pattern are.
fn finder_levels(picture: &Picture, centre: Vec2, across: Vec2, down: Vec2) -> Option<Levels> {
    let sample = |i: f64, j: f64| {
        picture.at(
            centre.x + i * across.x + j * down.x,
            centre.y + i * across.y + j * down.y,
        )
    };
    let mut dark = 0.0;
    for (i, j) in [
        (0.0, 0.0),
        (-0.6, -0.6),
        (0.6, -0.6),
        (0.6, 0.6),
        (-0.6, 0.6),
    ] {
        dark += sample(i, j)?;
    }
    let mut light = 0.0;
    for (i, j) in [
        (-2.0, -2.0),
        (0.0, -2.0),
        (2.0, -2.0),
        (2.0, 0.0),
        (2.0, 2.0),
        (0.0, 2.0),
        (-2.0, 2.0),
        (-2.0, 0.0),
    ] {
        light += sample(i, j)?;
    }
    Some(Levels {
        dark: dark / 5.0,
        light: light / 8.0,
    })
}

/// Where module coordinates (0,0 at the symbol's top-left corner, one unit
/// a module) fall in the picture.
fn to_picture(h: &Mat3, x: f64, y: f64) -> Vec2 {
    let w = h.get(2, 0) * x + h.get(2, 1) * y + h.get(2, 2);
    Vec2::new(
        (h.get(0, 0) * x + h.get(0, 1) * y + h.get(0, 2)) / w,
        (h.get(1, 0) * x + h.get(1, 1) * y + h.get(1, 2)) / w,
    )
}

/// One module across and one module down at a place in the grid, as the
/// grid lies in the picture there.
fn local_axes(h: &Mat3, x: f64, y: f64) -> (Vec2, Vec2) {
    let here = to_picture(h, x, y);
    let across = to_picture(h, x + 1.0, y);
    let down = to_picture(h, x, y + 1.0);
    (
        Vec2::new(across.x - here.x, across.y - here.y),
        Vec2::new(down.x - here.x, down.y - here.y),
    )
}

fn length(v: &Vec2) -> f64 {
    v.x.hypot(v.y)
}

fn scaled(v: &Vec2, factor: f64) -> Vec2 {
    Vec2::new(v.x * factor, v.y * factor)
}

/// How squarely a grid sits on the symbol's modules (0 to 1).
///
/// On the right grid every sample falls well inside a module, dark or
/// light; on a grid that is out of place, samples fall on the edges between
/// modules and come out grey. Coarsely, the picture is sampled at the
/// middle of each module. Finely, at the middle and at four points towards
/// the module's corners, and what counts is how far their average is from
/// the threshold: that only stays high while all five are in one module, so
/// it peaks more sharply around the right place.
fn sharpness(
    picture: &Picture,
    grid: &Mat3,
    finders: &[Finder; 3],
    version: u8,
    fine: bool,
) -> f64 {
    const MIDDLE: [(f64, f64); 1] = [(0.0, 0.0)];
    const SPREAD: [(f64, f64); 5] = [
        (0.0, 0.0),
        (-0.3, -0.3),
        (0.3, -0.3),
        (0.3, 0.3),
        (-0.3, 0.3),
    ];
    let points: &[(f64, f64)] = if fine { &SPREAD } else { &MIDDLE };
    let size = modules_per_side(version);
    let everywhere = Levels {
        dark: finders.iter().map(|f| f.levels.dark).sum::<f64>() / 3.0,
        light: finders.iter().map(|f| f.levels.light).sum::<f64>() / 3.0,
    };
    // Only the half of the symbol away from the top-left finder pattern is
    // looked at: near the three finder patterns every grid through them
    // sits the same, so the modules there say nothing about the rest.
    let mut sum = 0.0;
    let mut count = 0;
    for row in 0..size {
        for column in (size - 1 - row)..size {
            let mut module = 0.0;
            for &(dx, dy) in points {
                let p = to_picture(grid, column as f64 + 0.5 + dx, row as f64 + 0.5 + dy);
                if let Some(value) = picture.at(p.x, p.y) {
                    module += everywhere.darkness(value);
                }
            }
            sum += (module / points.len() as f64).abs();
            count += 1;
        }
    }
    sum / count as f64
}

/// The grid that takes the square of module coordinates with corners at
/// `low` and `high` (both ways) to four places in the picture: where its
/// top-left, top-right, bottom-left and bottom-right corners are seen.
/// Worked out directly (Heckbert's square-to-quadrilateral mapping), which
/// is what makes trying many fourth corners cheap. `None` if the four
/// places do not make a proper quadrilateral.
fn grid_from_corners(low: f64, high: f64, seen: &[Vec2; 4]) -> Option<Mat3> {
    let [p00, p10, p01, p11] = *seen;
    let (dx1, dy1) = (p10.x - p11.x, p10.y - p11.y);
    let (dx2, dy2) = (p01.x - p11.x, p01.y - p11.y);
    let (dx3, dy3) = (p00.x - p10.x + p11.x - p01.x, p00.y - p10.y + p11.y - p01.y);
    let det = dx1 * dy2 - dx2 * dy1;
    if det.abs() < 1e-12 {
        return None;
    }
    let g = (dx3 * dy2 - dx2 * dy3) / det;
    let h = (dx1 * dy3 - dx3 * dy1) / det;
    // From the unit square (u across, v down) to the picture.
    let unit = Mat3::new(
        p10.x - p00.x + g * p10.x,
        p01.x - p00.x + h * p01.x,
        p00.x,
        p10.y - p00.y + g * p10.y,
        p01.y - p00.y + h * p01.y,
        p00.y,
        g,
        h,
        1.0,
    );
    // From module coordinates to the unit square.
    let k = 1.0 / (high - low);
    let to_unit = Mat3::new(k, 0.0, -low * k, 0.0, k, -low * k, 0.0, 0.0, 1.0);
    Some(unit.mul(&to_unit))
}

/// A focused grid must sit this much more squarely on the modules than the
/// rough one to replace it. On a symbol facing the camera the rough grid is
/// already right, and what focusing finds there is the picture's noise.
const FOCUS_GAIN: f64 = 1.03;

/// Without an alignment pattern to go by, find the perspective by focus:
/// move the corner of the grid opposite the top-left finder pattern about
/// until the grid sits most squarely on the modules. Starts from `rough`
/// (the grid as the finder patterns alone give it) and looks a little over
/// two modules either way.
fn focus_grid(picture: &Picture, finders: &[Finder; 3], version: u8, rough: &Mat3) -> Mat3 {
    let n = modules_per_side(version) as f64;
    let fourth = to_picture(rough, n - 3.5, n - 3.5);
    let (across, down) = local_axes(rough, n - 3.5, n - 3.5);
    let grid_at = |u: f64, v: f64| {
        let seen = [
            finders[0].centre,
            finders[1].centre,
            finders[2].centre,
            Vec2::new(
                fourth.x + u * across.x + v * down.x,
                fourth.y + u * across.y + v * down.y,
            ),
        ];
        grid_from_corners(3.5, n - 3.5, &seen)
    };
    let score = |u: f64, v: f64, fine: bool| {
        grid_at(u, v).map_or(0.0, |grid| {
            sharpness(picture, &grid, finders, version, fine)
        })
    };

    // Coarsely over the neighbourhood, a third of a module at a time (fine
    // enough not to step over the peak), then finely around the best place.
    // The rough grid is seldom more than a module and a half out.
    let mut best = (0.0, 0.0, score(0.0, 0.0, false));
    let steps = 7;
    for j in -steps..=steps {
        for i in -steps..=steps {
            let (u, v) = (i as f64 / 3.0, j as f64 / 3.0);
            let s = score(u, v, false);
            if s > best.2 {
                best = (u, v, s);
            }
        }
    }
    best.2 = score(best.0, best.1, true);
    let mut step = 0.16;
    while step > 0.03 {
        let (u0, v0) = (best.0, best.1);
        for j in -1..=1 {
            for i in -1..=1 {
                if i == 0 && j == 0 {
                    continue;
                }
                let (u, v) = (u0 + i as f64 * step, v0 + j as f64 * step);
                let s = score(u, v, true);
                if s > best.2 {
                    best = (u, v, s);
                }
            }
        }
        step *= 0.5;
    }
    let before = sharpness(picture, rough, finders, version, true);
    match grid_at(best.0, best.1) {
        Some(grid) if best.2 > FOCUS_GAIN * before => grid,
        _ => *rough,
    }
}

/// The grid through everything that was measured: each finder pattern's
/// centre and the middles of its four sides, and the alignment pattern's
/// centre and the four places where its light ring ends, if there is one.
///
/// The finder patterns' centres alone fix a parallelogram. How the size of
/// a module differs from one pattern to the next says how the symbol
/// recedes, which bends the parallelogram into the right perspective,
/// roughly; the alignment pattern, far from all three, fixes it firmly.
fn grid_through(finders: &[Finder; 3], alignment: Option<&Alignment>, n: f64) -> Option<Mat3> {
    let places = [(3.5, 3.5), (n - 3.5, 3.5), (3.5, n - 3.5)];
    let mut modules = Vec::with_capacity(20);
    let mut seen = Vec::with_capacity(20);
    for (finder, &(x, y)) in finders.iter().zip(places.iter()) {
        for (dx, dy) in [(0.0, 0.0), (-3.5, 0.0), (3.5, 0.0), (0.0, -3.5), (0.0, 3.5)] {
            modules.push(Vec2::new(x + dx, y + dy));
            seen.push(Vec2::new(
                finder.centre.x + dx * finder.across.x + dy * finder.down.x,
                finder.centre.y + dx * finder.across.y + dy * finder.down.y,
            ));
        }
    }
    if let Some(alignment) = alignment {
        let at = n - 6.5;
        for (dx, dy) in [(0.0, 0.0), (-1.5, 0.0), (1.5, 0.0), (0.0, -1.5), (0.0, 1.5)] {
            modules.push(Vec2::new(at + dx, at + dy));
            seen.push(Vec2::new(
                alignment.centre.x + dx * alignment.across.x + dy * alignment.down.x,
                alignment.centre.y + dx * alignment.across.y + dy * alignment.down.y,
            ));
        }
    }
    compute_homography(&modules, &seen)
}

/// Lay the grid of a symbol of this version over the picture (module
/// coordinates to picture): through the finder patterns and, if the version
/// has one and it is found, the alignment pattern; otherwise through the
/// finder patterns alone, focused on the modules.
fn lay_grid(picture: &Picture, finders: &[Finder; 3], version: u8) -> Mat3 {
    let n = modules_per_side(version) as f64;
    let between = n - 7.0;
    let [top_left, top_right, bottom_left] =
        [finders[0].centre, finders[1].centre, finders[2].centre];
    let across = Vec2::new(
        (top_right.x - top_left.x) / between,
        (top_right.y - top_left.y) / between,
    );
    let down = Vec2::new(
        (bottom_left.x - top_left.x) / between,
        (bottom_left.y - top_left.y) / between,
    );
    let origin = Vec2::new(
        top_left.x - 3.5 * (across.x + down.x),
        top_left.y - 3.5 * (across.y + down.y),
    );
    let parallelogram = Mat3::new(
        across.x, down.x, origin.x, across.y, down.y, origin.y, 0.0, 0.0, 1.0,
    );
    let rough = grid_through(finders, None, n).unwrap_or(parallelogram);
    let Some(centre) = alignment_centre(version) else {
        return focus_grid(picture, finders, version, &rough);
    };
    let everywhere = Levels {
        dark: finders.iter().map(|f| f.levels.dark).sum::<f64>() / 3.0,
        light: finders.iter().map(|f| f.levels.light).sum::<f64>() / 3.0,
    };

    // The alignment pattern is looked for around where the rough grid has
    // it, with modules shaped as the rough grid has them there.
    let expected = centre as f64 + 0.5;
    let (near_across, near_down) = local_axes(&rough, expected, expected);
    let (found, score) = settle(
        picture,
        to_picture(&rough, expected, expected),
        near_across,
        near_down,
        alignment_pattern,
        2,
        (0.15 * n).max(3.0),
        &everywhere,
    );
    if score < ALIGNMENT_AGREEMENT {
        return focus_grid(picture, finders, version, &rough);
    }
    let mut alignment = Alignment {
        centre: found,
        across: near_across,
        down: near_down,
    };
    let mut finders = *finders;
    let Some(mut grid) = grid_through(&finders, Some(&alignment), n) else {
        return rough;
    };

    // In a tilted symbol the modules do not point the same way everywhere.
    // With a first grid in hand, each pattern is measured again along the
    // directions the grid has at its place, and the grid is laid again.
    let places = [(3.5, 3.5), (n - 3.5, 3.5), (3.5, n - 3.5)];
    for _ in 0..2 {
        for (finder, &(x, y)) in finders.iter_mut().zip(places.iter()) {
            let (local_across, local_down) = local_axes(&grid, x, y);
            let module = length(&local_across);
            if let Some(measured) = measure_finder(
                picture,
                finder.centre,
                scaled(&local_across, 1.0 / module),
                scaled(&local_down, 1.0 / length(&local_down)),
                module,
            ) {
                *finder = measured;
            }
        }
        let (local_across, local_down) = local_axes(&grid, expected, expected);
        let module = length(&local_across);
        if let Some(measured) = measure_alignment(
            picture,
            alignment.centre,
            scaled(&local_across, 1.0 / module),
            scaled(&local_down, 1.0 / length(&local_down)),
            module,
            everywhere.threshold(),
        ) {
            alignment = measured;
        } else {
            alignment.across = local_across;
            alignment.down = local_down;
        }
        match grid_through(&finders, Some(&alignment), n) {
            Some(better) => grid = better,
            None => break,
        }
    }
    grid
}

/// Read the modules of a symbol through a grid.
fn read_modules(
    picture: &Picture,
    grid: &Mat3,
    finders: &[Finder; 3],
    version: u8,
) -> Option<Grid> {
    let size = modules_per_side(version);
    let between = size as f64 - 7.0;
    // The threshold between light and dark slides across the symbol with
    // the lighting, as the three finder patterns show it.
    let thresholds = [
        finders[0].levels.threshold(),
        finders[1].levels.threshold(),
        finders[2].levels.threshold(),
    ];
    let threshold_at = |x: f64, y: f64| {
        let (u, v) = ((x - 3.5) / between, (y - 3.5) / between);
        thresholds[0] + u * (thresholds[1] - thresholds[0]) + v * (thresholds[2] - thresholds[0])
    };
    let mut dark = Vec::with_capacity(size * size);
    for row in 0..size {
        for column in 0..size {
            let (x, y) = (column as f64 + 0.5, row as f64 + 0.5);
            // The middle of the module, and four points around it.
            let mut sum = 0.0;
            let mut count = 0.0;
            for (dx, dy) in [
                (0.0, 0.0),
                (-0.2, -0.2),
                (0.2, -0.2),
                (0.2, 0.2),
                (-0.2, 0.2),
            ] {
                let p = to_picture(grid, x + dx, y + dy);
                if let Some(value) = picture.at(p.x, p.y) {
                    sum += value;
                    count += 1.0;
                }
            }
            dark.push(count > 0.0 && sum / count < threshold_at(x, y));
        }
    }
    Grid::new(size, dark)
}

/// The timing patterns of a symbol: from one finder pattern to the next, the
/// row beside the top two and the column beside the left two run dark, light,
/// dark, light. How large a share of each one's modules is as it should be,
/// looked at through the grid the finder patterns alone give (which is right
/// between them, however the symbol is tilted).
fn timing_patterns(picture: &Picture, finders: &[Finder; 3], version: u8) -> Option<[f64; 2]> {
    let size = modules_per_side(version);
    let grid = grid_through(finders, None, size as f64)?;
    let thresholds = finders.map(|finder| finder.levels.threshold());
    let mut shares = [0.0; 2];
    for (which, share) in shares.iter_mut().enumerate() {
        let mut right = 0;
        for along in 7..size - 7 {
            let (x, y) = if which == 0 {
                (along as f64 + 0.5, 6.5)
            } else {
                (6.5, along as f64 + 0.5)
            };
            let place = to_picture(&grid, x, y);
            let far = (along as f64 - 3.0) / (size as f64 - 7.0);
            let threshold = thresholds[0] + far * (thresholds[1 + which] - thresholds[0]);
            let dark = picture
                .at(place.x, place.y)
                .is_some_and(|value| value < threshold);
            right += (dark == (along % 2 == 0)) as usize;
        }
        *share = right as f64 / (size - 14) as f64;
    }
    Some(shares)
}

/// A symbol is worth reading where one of its timing patterns is seen this
/// well (the other may lie under a thumb), or both together are. (Modules
/// strewn at random have half of them right.)
const TIMING_ONE: f64 = 0.8;
const TIMING_BOTH: f64 = 0.7;

/// It is a symbol, read or not, where both together are seen this well, over
/// finder patterns that stand out from the picture by this much. (A phone's
/// noise on a bare wall makes finder patterns of a sort, a pixel or two to a
/// module and a dozen grey levels deep.)
const TIMING_CERTAIN: f64 = 0.85;
const CERTAIN_CONTRAST: f64 = 30.0;

/// Three finder patterns measured, and the versions they may be of.
pub struct Symbol<'a> {
    picture: Picture<'a>,
    finders: [Finder; 3],
    /// Each version worth reading, the likeliest first.
    versions: Vec<u8>,
    /// How well the timing patterns are seen, both together, at best.
    timing: f64,
}

/// Look at what three finder patterns point to, to see whether it is a
/// symbol: each is measured for itself, its centre and how big a module is
/// across and down at that place; the modules counted between them give the
/// version, near enough; and between them lie the symbol's timing patterns,
/// where that version has them. `None` where the patterns cannot be measured.
pub fn look_at<'a>(
    gray: &'a [u8],
    width: u32,
    height: u32,
    candidate: &QrCandidate,
) -> Option<Symbol<'a>> {
    let (width, height) = (width as usize, height as usize);
    if gray.len() < width * height || width < 2 || height < 2 {
        return None;
    }
    let picture = Picture {
        gray,
        width,
        height,
    };

    // The symbol's two directions in the picture, from its finder patterns.
    let rough = [
        candidate.finder_patterns[0].center,
        candidate.finder_patterns[1].center,
        candidate.finder_patterns[2].center,
    ];
    let top = Vec2::new(rough[1].x - rough[0].x, rough[1].y - rough[0].y);
    let left = Vec2::new(rough[2].x - rough[0].x, rough[2].y - rough[0].y);
    if length(&top) < 1.0 || length(&left) < 1.0 {
        return None;
    }
    let across_direction = scaled(&top, 1.0 / length(&top));
    let down_direction = scaled(&left, 1.0 / length(&left));

    let mut finders = [Finder {
        centre: rough[0],
        across: across_direction,
        down: down_direction,
        levels: Levels {
            dark: 0.0,
            light: 0.0,
        },
    }; 3];
    for k in 0..3 {
        finders[k] = measure_finder(
            &picture,
            rough[k],
            across_direction,
            down_direction,
            candidate.finder_patterns[k].module_size as f64,
        )?;
    }

    // Modules between the patterns' centres, along the top and down the
    // left side, with the module taken as the mean of its sizes at the two
    // ends. A symbol of version v has 10 + 4v of them.
    let along_top = length(&Vec2::new(
        finders[1].centre.x - finders[0].centre.x,
        finders[1].centre.y - finders[0].centre.y,
    )) / (0.5 * (length(&finders[0].across) + length(&finders[1].across)));
    let down_left = length(&Vec2::new(
        finders[2].centre.x - finders[0].centre.x,
        finders[2].centre.y - finders[0].centre.y,
    )) / (0.5 * (length(&finders[0].down) + length(&finders[2].down)));
    let version = (0.5 * (along_top + down_left) - 10.0) / 4.0;

    // Of the versions about that, those whose timing patterns are there, the
    // one that shows them best first. (Larger symbols than can be read are
    // looked at too: they are symbols all the same. The larger one is, the
    // further out the count of its modules can be.)
    let about = (0.04 * version).max(1.3);
    let mut seen: Vec<(u8, f64)> = Vec::new();
    let mut timing: f64 = 0.0;
    for v in (1..=40u8).filter(|&v| (v as f64 - version).abs() <= about) {
        let Some([along, down]) = timing_patterns(&picture, &finders, v) else {
            continue;
        };
        let both = 0.5 * (along + down);
        timing = timing.max(both);
        if v <= MAX_VERSION && (both >= TIMING_BOTH || along.max(down) >= TIMING_ONE) {
            seen.push((v, along.max(down) + both));
        }
    }
    seen.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    Some(Symbol {
        picture,
        finders,
        versions: seen.into_iter().map(|(version, _)| version).collect(),
        timing,
    })
}

impl Symbol<'_> {
    /// Whether it may be a symbol of a version that can be read.
    pub fn worth_reading(&self) -> bool {
        !self.versions.is_empty()
    }

    /// Whether it is plainly a symbol, though it may not be readable.
    pub fn certain(&self) -> bool {
        self.timing >= TIMING_CERTAIN
            && self
                .finders
                .iter()
                .all(|finder| finder.levels.light - finder.levels.dark >= CERTAIN_CONTRAST)
    }

    /// Read it: for each version it may be, the grid is laid over the
    /// picture and the modules are read, until one gives a symbol that
    /// decodes. One that does not decode keeps `corners`, as the finder
    /// patterns gave them.
    pub fn read(&self, corners: [Vec2; 4]) -> Reading {
        for &version in &self.versions {
            let n = modules_per_side(version) as f64;
            let grid = lay_grid(&self.picture, &self.finders, version);
            let Some(modules) = read_modules(&self.picture, &grid, &self.finders, version) else {
                continue;
            };
            if let Some(decoded) = decode(&modules) {
                return Reading {
                    corners: [
                        to_picture(&grid, 0.0, 0.0),
                        to_picture(&grid, n, 0.0),
                        to_picture(&grid, n, n),
                        to_picture(&grid, 0.0, n),
                    ],
                    tilt_measured: true,
                    decoded: Some(decoded),
                };
            }
        }
        Reading {
            corners,
            tilt_measured: false,
            decoded: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn brightness_is_read_between_pixels() {
        let gray = [0u8, 100, 200, 100];
        let picture = Picture {
            gray: &gray,
            width: 2,
            height: 2,
        };
        // Pixel centres.
        assert_eq!(picture.at(0.5, 0.5), Some(0.0));
        assert_eq!(picture.at(1.5, 0.5), Some(100.0));
        // Half way between all four.
        assert_eq!(picture.at(1.0, 1.0), Some(100.0));
        // Outside.
        assert_eq!(picture.at(-1.0, 0.5), None);
        assert_eq!(picture.at(0.5, 3.0), None);
    }

    #[test]
    fn a_pattern_is_settled_where_it_is() {
        // An alignment pattern drawn 6 pixels to a module with its centre
        // at (53, 47), on a light ground.
        let (width, height, module) = (100usize, 100usize, 6.0);
        let (cx, cy) = (53.0, 47.0);
        let mut gray = vec![220u8; width * height];
        for y in 0..height {
            for x in 0..width {
                let i = (((x as f64 + 0.5 - cx) / module).abs() + 0.5).floor() as u32;
                let j = (((y as f64 + 0.5 - cy) / module).abs() + 0.5).floor() as u32;
                let ring = i.max(j);
                if ring <= 2 && alignment_pattern(ring) {
                    gray[y * width + x] = 30;
                }
            }
        }
        let picture = Picture {
            gray: &gray,
            width,
            height,
        };
        let levels = Levels {
            dark: 30.0,
            light: 220.0,
        };
        // Looked for from two modules away.
        let (found, score) = settle(
            &picture,
            Vec2::new(cx + 9.0, cy - 8.0),
            Vec2::new(module, 0.0),
            Vec2::new(0.0, module),
            alignment_pattern,
            2,
            4.0,
            &levels,
        );
        assert!(score > 0.95, "agreement {score}");
        assert!(
            (found.x - cx).abs() < 0.5 && (found.y - cy).abs() < 0.5,
            "found at {:.2}, {:.2}",
            found.x,
            found.y
        );
        // Nothing like it on plain ground.
        let (_, nothing) = settle(
            &picture,
            Vec2::new(20.0, 80.0),
            Vec2::new(module, 0.0),
            Vec2::new(0.0, module),
            alignment_pattern,
            2,
            1.0,
            &levels,
        );
        assert!(nothing < 0.3, "agreement {nothing} on plain ground");
    }
}
