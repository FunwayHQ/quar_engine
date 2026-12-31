//! Surfaces: the flat parts of the scene, found among the mapped points.
//!
//! A floor, a table top or a wall shows in the map as points that lie in
//! one plane. They are found by growing: a handful of neighbouring points
//! that lie flat together is taken as the beginning of a surface, the plane
//! through them is fitted, the neighbours that lie on it are taken in, the
//! plane is fitted again, and so on until no neighbour fits. The same
//! method serves every tilt. Which way is up (`super::up`) then says whether
//! a surface is level, upright or neither; only the first two are reported.
//!
//! A map made by a phone in a hand is never quite true: the same floor may
//! be mapped a few hundredths higher at one end of a room than at the
//! other. Growing follows such a floor where layers of height across the
//! whole map lose it, and the plane is allowed a tilt of a few degrees.
//!
//! Surfaces are kept from one look to the next. Each look begins with the
//! surfaces already known, oldest first, which take up their points again
//! and whatever has been mapped beside them since; only what is left over
//! can begin a new one. So a surface keeps its number while it lasts, and
//! of two that grow into each other the older remains.
//!
//! All lengths below are shares of the scene distance (the tracker's
//! `scale`): the map has no other unit.

use super::linalg::{jacobi_eigen_symmetric, Vec3};
use crate::order;

/// A point belongs to a surface if it lies within this of its plane, at
/// most. A surface whose own points lie flatter than that is held to its
/// own measure: three times how far its well-placed points lie from the
/// plane (root mean square), and never less than `LEAST_THICKNESS`. (A
/// point mapped at the edge of something, where the picture jumps from near
/// to far, is often placed somewhere along the line of sight between the
/// two. Such stragglers lie near the plane of a table top without lying on
/// it, and an outline drawn round them reached a table's length past the
/// table.)
const THICKNESS: f64 = 0.045;
const LEAST_THICKNESS: f64 = 0.012;

/// A surface grows by the points on its plane that lie within this of its
/// outline, and so bridges a bare stretch that wide.
const REACH: f64 = 0.2;

/// Two surfaces that lie in one plane and come within this of each other
/// are one: a floor does not end where a plain rug begins. (Wider than a
/// surface grows by. A plane that reaches far for a few stray points will
/// find some and tilt to suit them, as a table top once took a strip of the
/// wall behind it; two surfaces that each stand on their own points and
/// agree are another matter.) And they agree if they face the same way to
/// within the angle whose cosine this is (8 degrees).
const JOIN_REACH: f64 = 0.6;
const JOIN_FACING: f64 = 0.990;

/// Any plane cut through a cloud of points finds some points on it. On a
/// real surface the points are gathered at the plane. Of the well-placed
/// points within its outline and within three times `THICKNESS` of it, at
/// least this share lie on it; and at least `ABOVE_CHANCE` times the share
/// that would lie in a layer as thick as the surface if the points were
/// spread evenly through that depth (for a surface of the full thickness,
/// that asks for five in six). And there are at least `CLEAR_IN_FRONT`
/// times as many on it as just in front of it, on the side it is seen from
/// (in a cloud there are as many, also at the cloud's edge, where nothing
/// lies behind).
const GATHERED: f64 = 0.6;
const ABOVE_CHANCE: f64 = 2.5;
const CLEAR_IN_FRONT: f64 = 2.0;

/// Mapped points this close together are one point of the scene mapped
/// more than once (a corner that was lost and picked up again is mapped
/// again), and count once: three or four places, each mapped a few times
/// over, would otherwise pass for a dozen points in a plane.
const SAME_PLACE: f64 = 0.015;

/// A surface begins from the points within this of one point. (Wider than
/// it grows by: where the map is thin, a handful of points close enough
/// together would otherwise never be found.)
const SEED_REACH: f64 = 0.3;

/// A surface is grown in at most this many rounds. (Each takes it `REACH`
/// further, so this is no limit in a room; it is there so that growing
/// ends whatever the map holds.)
const ROUNDS: usize = 64;

/// A surface is wide both ways: across its narrower side its well-placed
/// points are spread by at least this (standard deviation), and a handful
/// of points that begins one by a third of it. A row of points along the
/// foot of a wall has no width, and is not a surface.
const WIDTH: f64 = 0.05;

/// How far from level a level surface may be, as the sine of the angle (7
/// degrees: a map is never quite true, and a floor may be mapped a few
/// hundredths higher at one end than at the other); and how far from plumb
/// a plane fitted freely may stand to be taken for an upright one (15
/// degrees: a strip of wall, fitted freely, leans by as much as the strip
/// is narrow). An upright surface is then fitted plumb, and stays so.
const LEVEL_TILT: f64 = 0.1219;
const UPRIGHT_TILT: f64 = 0.2588;

/// A roughly placed point is taken into a surface only this close to the
/// outline its well-placed points make, as a share of `REACH`: such points
/// lie about a surface, off it as often as on it, and a surface that grew
/// by them would creep along wherever they led.
const ROUGH_REACH: f64 = 0.25;

/// A surface begins from at least this many neighbouring points.
const SEED: usize = 6;

/// A surface rests on at least this many points whose place is known well,
/// a roughly placed point counting for half; and at least `WELL_PLACED` of
/// them are known well. Those alone say how wide it is and where it ends:
/// a roughly placed point is known in direction far better than in
/// distance, and a row of them along a wall, all at one height, looks as
/// wide as their distances are wrong.
const SUPPORT: f64 = 10.0;
const WELL_PLACED: usize = 6;

/// That many do for a surface whose points lie as flat as this (three
/// times their root mean square distance from its plane). The thicker the
/// layer, the more it takes: at the full `THICKNESS`, `THICK_NEEDS` times
/// as many. (Among things scattered through a room, a dozen points can be
/// found within any layer that thick; a surface that rests on so few has to
/// be flatter than chance makes them. The floors and walls in recordings
/// from a phone, which do come out that thick, rest on fifty points and
/// more.)
const FLAT: f64 = 0.02;
const THICK_NEEDS: f64 = 2.5;

/// A surface already found is kept on easier terms than a new one is
/// accepted on, by this factor on each count, so that one near a limit is
/// not lost at one look and found again, under another number, at the
/// next.
const TO_KEEP: f64 = 0.7;

/// No more than this many beginnings are tried in one look, among at most
/// this many of the points about each.
const MOST_SEEDS: usize = 60;
const MOST_NEIGHBOURS: usize = 28;
/// Nor does it begin any more once it has looked at so many points in
/// growing what it began. In a hall, where hundreds of points lie about at
/// all heights, each beginning grows through all of them and comes to
/// nothing: sixty took 60 to 100 ms, five times a second. (A room's map of
/// 300 points, all sixty tried: 200,000 points, 6 ms.)
const MOST_LOOKED_AT: usize = 200_000;

/// The floor lies below the camera by at least this (a level surface at the
/// height of the phone, or above it, is a shelf or a table seen from
/// below).
const FLOOR_BELOW: f64 = 0.1;

/// A line of sight lands on a level patch of mapped points if this many
/// well-placed ones at one height are near where it lands, or this many
/// when roughly placed ones have to be counted. (Five to nine roughly
/// placed points on a cabinet front once passed for a ledge half way up
/// it; the floor behind showed on twelve and more.)
const NEAR: usize = 5;
const NEAR_ROUGHLY: usize = 10;

/// "Near" is within this share of the distance along the line of sight (and
/// never less than `NEAR_AT_LEAST` of the scene distance).
const NEAR_SHARE: f64 = 0.2;
const NEAR_AT_LEAST: f64 = 0.08;

/// Where the surface a line of sight would meet has no mapped points of its
/// own about the place it meets it (its plane continued past what is
/// mapped of it, or its outline drawn across a gap: the floor under a
/// table, whose top hides it), a few well-placed points at one height,
/// clearly in front of it, round the place where the line comes down, are
/// something in the way: this many (`sparse_patch_under`). A bare table top
/// is mapped on a handful of points spread over it, and was passed through
/// to the floor continued under it.
const NEAR_IN_FRONT: usize = 3;

/// The few points are looked for within this share of the distance along
/// the line; their outline, widened by `SPARSE_MARGIN` of that distance,
/// must hold the place where the line comes down, and they must spread
/// both ways by `SPARSE_WIDTH` of it.
const SPARSE_SHARE: f64 = 0.6;
const SPARSE_MARGIN: f64 = 0.15;
const SPARSE_WIDTH: f64 = 0.04;

/// The few points must lie flat, as a table top does: within this of one
/// another in height (a share of the scene distance), not the looser
/// `ONE_HEIGHT` of a patch that many points bear out. On an iPhone
/// recording looking down at a floor with the holder's feet in view, four
/// points spread over 13 cm of height passed for a ledge in front of the
/// floor; a simulated table's spread over less than 0.015.
const SPARSE_ONE_HEIGHT: f64 = 0.045;

/// A surface has points of its own about a place where a line of sight
/// meets it if one lies within its thickness of its plane and within this
/// share of the distance along the line (never less than `NEAR_AT_LEAST` of
/// the scene distance) of the place.
const OWN_SHARE: f64 = 0.1;

/// Few points have to stand this far in front of the surface the line
/// meets, along the line, as a share of the scene distance: a table top
/// stands clear of the floor by more. On an iPhone recording looking down at
/// a floor, the holder's shoes stood 0.09 to 0.1 of it in front.
const SPARSE_CLEAR: f64 = 0.15;

/// "At one height" is within this of each other.
const ONE_HEIGHT: f64 = 0.09;

/// Such a patch counts only below where the camera started, by this much.
const PATCH_BELOW: f64 = 0.1;

/// A floor is taken to go on beyond what has been mapped of it, for a line
/// of sight that meets it within this distance; and a wall for one that
/// meets it within this of its outline (a wall is mapped where there are
/// things on it to see, and a picture is hung above them). Anything else
/// goes on by half of `REACH` only: a table ends at its edge.
const FLOOR_GOES_ON: f64 = 3.0;
const WALL_GOES_ON: f64 = 1.0;

const NOBODY: u32 = u32::MAX;

/// The number of a surface found in the look in hand, until the look is
/// over and it is given one of its own.
const UNNUMBERED: u32 = u32::MAX;

/// A mapped point, as the surface finder sees it.
#[derive(Debug, Clone, Copy)]
pub(crate) struct SurfacePoint {
    pub position: Vec3,
    /// Whether its place is known well (its sight lines stood well apart
    /// when it was placed).
    pub settled: bool,
    /// The part of the map it belongs to.
    pub part: u32,
}

/// A plane through some points: where it is, which way it faces, two
/// directions within it (the second along its narrower side), and how far
/// the points are spread along the normal and along those two.
#[derive(Debug, Clone, Copy)]
struct Plane {
    centre: Vec3,
    normal: Vec3,
    long: Vec3,
    narrow: Vec3,
    /// Standard deviations along `normal`, `narrow` and `long`.
    spread: [f64; 3],
}

impl Plane {
    fn height_of(&self, point: &Vec3) -> f64 {
        point.sub(&self.centre).dot(&self.normal)
    }

    /// Where a point lies within the plane.
    fn place_of(&self, point: &Vec3) -> (f64, f64) {
        let from_centre = point.sub(&self.centre);
        (from_centre.dot(&self.long), from_centre.dot(&self.narrow))
    }

    fn point_at(&self, place: (f64, f64)) -> Vec3 {
        self.centre
            .add(&self.long.scale(place.0))
            .add(&self.narrow.scale(place.1))
    }
}

/// The plane that fits `points` best (least squares, a well-placed point
/// counting four times a roughly placed one). `None` for fewer than three.
fn fit_plane(points: &[SurfacePoint], members: &[u32]) -> Option<Plane> {
    if members.len() < 3 {
        return None;
    }
    let weight_of = |index: u32| {
        if points[index as usize].settled {
            1.0
        } else {
            0.25
        }
    };
    let mut total = 0.0;
    let mut centre = Vec3::zero();
    for &index in members {
        let weight = weight_of(index);
        centre = centre.add(&points[index as usize].position.scale(weight));
        total += weight;
    }
    let centre = centre.scale(1.0 / total);
    let mut spread = [[0.0f64; 3]; 3];
    for &index in members {
        let weight = weight_of(index);
        let d = points[index as usize].position.sub(&centre).to_array();
        for row in 0..3 {
            for column in 0..3 {
                spread[row][column] += weight * d[row] * d[column];
            }
        }
    }
    for row in spread.iter_mut() {
        for value in row.iter_mut() {
            *value /= total;
        }
    }
    let (values, vectors) = jacobi_eigen_symmetric(&spread);
    if !values.iter().all(|value| value.is_finite()) {
        return None;
    }
    Some(Plane {
        centre,
        normal: Vec3::from_array(vectors[0]),
        narrow: Vec3::from_array(vectors[1]),
        long: Vec3::from_array(vectors[2]),
        spread: [
            values[0].max(0.0).sqrt(),
            values[1].max(0.0).sqrt(),
            values[2].max(0.0).sqrt(),
        ],
    })
}

/// The points with each place of the scene in once: of points within
/// `SAME_PLACE` of each other, the first well-placed one is kept (or the
/// first, if none is). This is what the surface finder is to be given.
pub(crate) fn each_place_once(points: &[SurfacePoint], scale: f64) -> Vec<SurfacePoint> {
    let within = SAME_PLACE * scale;
    let cell = within.max(1e-12);
    let mut taken = Cells::for_points(points.len());
    let mut kept: Vec<SurfacePoint> = Vec::with_capacity(points.len());
    // The well-placed ones first, so that it is they that stay.
    for settled in [true, false] {
        for point in points.iter().filter(|point| point.settled == settled) {
            let (x, y, z) = Grid::cell_of(&point.position, cell);
            let mut there = false;
            'cells: for dx in -1..=1 {
                for dy in -1..=1 {
                    for dz in -1..=1 {
                        if taken.of((x + dx, y + dy, z + dz)).any(|other| {
                            let other = &kept[other as usize].position;
                            other.sub(&point.position).norm_squared() <= within * within
                        }) {
                            there = true;
                            break 'cells;
                        }
                    }
                }
            }
            if !there {
                taken.file((x, y, z), kept.len() as u32);
                kept.push(*point);
            }
        }
    }
    kept
}

/// The plane that fits `points` best, knowing which way is up: a plane that
/// comes out upright (within `UPRIGHT_TILT` of plumb) is fitted again as one that
/// stands plumb exactly. Walls do; and a wall of which only a strip is
/// mapped is otherwise free to lean by as much as the strip is narrow (one
/// came out eight degrees off on thirteen points).
fn fit(points: &[SurfacePoint], members: &[u32], up: &Vec3) -> Option<Plane> {
    let free = fit_plane(points, members)?;
    if tilt_of(&free.normal, up) != Some(true) {
        return Some(free);
    }
    // Seen from above, a plumb plane is a line: the line that fits the
    // points' places on the ground best.
    let any = if up.x.abs() < 0.9 {
        Vec3::new(1.0, 0.0, 0.0)
    } else {
        Vec3::new(0.0, 0.0, 1.0)
    };
    let east = any.cross(up).normalize();
    let north = up.cross(&east);
    let (mut ee, mut en, mut nn, mut uu, mut total) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for &member in members {
        let point = &points[member as usize];
        let weight = if point.settled { 1.0 } else { 0.25 };
        let from_centre = point.position.sub(&free.centre);
        let (e, n, u) = (
            from_centre.dot(&east),
            from_centre.dot(&north),
            from_centre.dot(up),
        );
        ee += weight * e * e;
        en += weight * e * n;
        nn += weight * n * n;
        uu += weight * u * u;
        total += weight;
    }
    let (ee, en, nn, uu) = (ee / total, en / total, nn / total, uu / total);
    // The direction on the ground along which the points are spread least
    // is the way the wall faces; the other is the way it runs.
    let middle = (ee + nn) / 2.0;
    let half = ((ee - nn) / 2.0).hypot(en);
    let (across, along) = ((middle - half).max(0.0), middle + half);
    let facing = if en.abs() > 1e-12 * along.max(1e-300) {
        Vec3::new(en, across - ee, 0.0)
    } else if ee <= nn {
        Vec3::new(1.0, 0.0, 0.0)
    } else {
        Vec3::new(0.0, 1.0, 0.0)
    };
    let length = facing.norm();
    if !length.is_finite() || length < 1e-300 {
        return Some(free);
    }
    let normal = east
        .scale(facing.x / length)
        .add(&north.scale(facing.y / length));
    let runs = up.cross(&normal);
    let (rise, run) = (uu.max(0.0).sqrt(), along.max(0.0).sqrt());
    let (long, narrow, wide, slim) = if run >= rise {
        (runs, *up, run, rise)
    } else {
        (*up, runs, rise, run)
    };
    Some(keep_facing(
        Plane {
            centre: free.centre,
            normal,
            long,
            narrow,
            spread: [across.sqrt(), slim, wide],
        },
        &free.normal,
    ))
}

/// Numbers filed under the cells of a grid without end. (An ordered tree of
/// lists took most of a look's time once the map held a thousand points.)
struct Cells {
    /// The entry filed last under each of the slots the cells are strewn
    /// over (a power of two of them).
    last: Vec<u32>,
    /// Every entry: its cell, its number, and the entry filed before it
    /// under the same slot.
    filed: Vec<((i32, i32, i32), u32, u32)>,
}

impl Cells {
    /// Room for so many entries.
    fn for_points(count: usize) -> Self {
        Self {
            last: vec![NOBODY; (2 * count.max(4)).next_power_of_two()],
            filed: Vec::with_capacity(count),
        }
    }

    fn slot(&self, cell: (i32, i32, i32)) -> usize {
        let mixed = (cell.0 as u32)
            .wrapping_mul(0x9E37_79B1)
            .wrapping_add(cell.1 as u32)
            .wrapping_mul(0x85EB_CA77)
            .wrapping_add(cell.2 as u32)
            .wrapping_mul(0xC2B2_AE3D);
        (mixed ^ (mixed >> 15)) as usize & (self.last.len() - 1)
    }

    fn file(&mut self, cell: (i32, i32, i32), number: u32) {
        let slot = self.slot(cell);
        self.filed.push((cell, number, self.last[slot]));
        self.last[slot] = self.filed.len() as u32 - 1;
    }

    /// The numbers filed under a cell, the latest first.
    fn of(&self, cell: (i32, i32, i32)) -> impl Iterator<Item = u32> + '_ {
        let mut at = self.last[self.slot(cell)];
        std::iter::from_fn(move || {
            while at != NOBODY {
                let (theirs, number, before) = self.filed[at as usize];
                at = before;
                if theirs == cell {
                    return Some(number);
                }
            }
            None
        })
    }
}

/// The points, sorted into cells of a grid for finding neighbours.
struct Grid {
    cell: f64,
    cells: Cells,
}

impl Grid {
    fn new(points: &[SurfacePoint], cell: f64) -> Self {
        let mut cells = Cells::for_points(points.len());
        for (index, point) in points.iter().enumerate() {
            cells.file(Self::cell_of(&point.position, cell), index as u32);
        }
        Self { cell, cells }
    }

    fn cell_of(position: &Vec3, cell: f64) -> (i32, i32, i32) {
        (
            (position.x / cell).floor() as i32,
            (position.y / cell).floor() as i32,
            (position.z / cell).floor() as i32,
        )
    }

    /// The points within one cell's width of `position`, in the order they
    /// have in the map.
    fn near(&self, points: &[SurfacePoint], position: &Vec3, found: &mut Vec<u32>) {
        found.clear();
        let (x, y, z) = Self::cell_of(position, self.cell);
        let within = self.cell * self.cell;
        for dx in -1..=1 {
            for dy in -1..=1 {
                for dz in -1..=1 {
                    for index in self.cells.of((x + dx, y + dy, z + dz)) {
                        let apart = points[index as usize].position.sub(position);
                        if apart.norm_squared() <= within {
                            found.push(index);
                        }
                    }
                }
            }
        }
        order::sort_by(found, |&index| f64::from(index));
    }
}

/// The outline of points in a plane: their hull, counter-clockwise.
/// Pairs in order, by their first number and then their second.
fn in_order(pairs: &mut [(f64, f64)]) {
    order::sort_by(pairs, |pair| pair.1);
    order::sort_by(pairs, |pair| pair.0);
}

fn hull_of(mut places: Vec<(f64, f64)>) -> Vec<(f64, f64)> {
    in_order(&mut places);
    places.dedup();
    if places.len() < 3 {
        return places;
    }
    let turn = |o: (f64, f64), a: (f64, f64), b: (f64, f64)| {
        (a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0)
    };
    let mut hull: Vec<(f64, f64)> = Vec::with_capacity(places.len() + 1);
    for &place in &places {
        while hull.len() >= 2 && turn(hull[hull.len() - 2], hull[hull.len() - 1], place) <= 0.0 {
            hull.pop();
        }
        hull.push(place);
    }
    let lower = hull.len() + 1;
    for &place in places.iter().rev().skip(1) {
        while hull.len() >= lower && turn(hull[hull.len() - 2], hull[hull.len() - 1], place) <= 0.0
        {
            hull.pop();
        }
        hull.push(place);
    }
    hull.pop();
    hull
}

fn area_of(hull: &[(f64, f64)]) -> f64 {
    let mut twice = 0.0;
    for (i, a) in hull.iter().enumerate() {
        let b = hull[(i + 1) % hull.len()];
        twice += a.0 * b.1 - a.1 * b.0;
    }
    twice.abs() / 2.0
}

/// How far outside an outline a place is: 0 inside it.
fn outside_by(hull: &[(f64, f64)], place: (f64, f64)) -> f64 {
    if hull.is_empty() {
        return f64::INFINITY;
    }
    let mut inside = hull.len() >= 3;
    let mut nearest = f64::INFINITY;
    for (i, a) in hull.iter().enumerate() {
        let b = hull[(i + 1) % hull.len()];
        let (ex, ey) = (b.0 - a.0, b.1 - a.1);
        let (px, py) = (place.0 - a.0, place.1 - a.1);
        if ex * py - ey * px < 0.0 {
            inside = false;
        }
        let length = ex * ex + ey * ey;
        let along = if length > 0.0 {
            ((px * ex + py * ey) / length).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let (dx, dy) = (px - along * ex, py - along * ey);
        nearest = nearest.min((dx * dx + dy * dy).sqrt());
    }
    if inside {
        0.0
    } else {
        nearest
    }
}

/// A flat part of the scene.
#[derive(Debug, Clone)]
pub struct Surface {
    /// Its number, which it keeps for as long as it lasts. Numbers are not
    /// used twice.
    pub id: u32,
    /// Upright (a wall, the front of a cabinet) rather than level (a floor,
    /// a table top).
    pub upright: bool,
    /// The lowest level surface found so far that lies well below the
    /// camera: the floor, as far as the map can tell.
    pub floor: bool,
    /// The middle of its points, in world coordinates.
    pub centre: Vec3,
    /// Which way it faces: a unit vector at right angles to it, pointing to
    /// the side it was seen from.
    pub normal: Vec3,
    /// Its outline: the hull of its points, in order round it.
    pub outline: Vec<Vec3>,
    /// The area within the outline, in world units squared.
    pub area: f64,
    /// How many mapped points it rests on.
    pub points: u32,
    /// The frame in which it last changed: in where it lies, where it
    /// ends, or what it rests on.
    pub changed: u32,
    /// Surfaces that turned out to be part of this one in the latest look.
    pub took_over: Vec<u32>,
    /// How far from its plane a point may lie to belong to it: three times
    /// how far its own well-placed points lie from it, within limits. A
    /// measure of how flat the map has it.
    pub thickness: f64,
    plane: Plane,
    hull: Vec<(f64, f64)>,
}

impl Surface {
    /// Whether a point is this surface's to take up: within its own
    /// thickness of its plane, and no further than `REACH` (of the scene
    /// distance `scale`) outside its outline.
    fn takes_up(&self, point: &Vec3, scale: f64) -> bool {
        self.plane.height_of(point).abs() <= self.thickness
            && outside_by(&self.hull, self.plane.place_of(point)) <= REACH * scale
    }
}

/// What a line of sight lands on.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Landing {
    /// "surface" (within a surface's outline), "points" (mapped points that
    /// are not a surface yet: a level patch, or what stands where a wall would
    /// be carried on) or "beyond" (the plane of a surface, continued past its
    /// outline).
    pub kind: &'static str,
    /// The surface, where there is one.
    pub surface: Option<u32>,
    /// Where the line lands, and which way the surface faces there.
    pub position: Vec3,
    pub normal: Vec3,
    /// How far along the line that is.
    pub distance: f64,
    /// Whether what it landed on is upright.
    pub upright: bool,
    /// How many mapped points say so.
    pub points: u32,
}

/// The surfaces found so far.
#[derive(Debug, Clone, Default)]
pub(crate) struct Surfaces {
    found: Vec<Surface>,
    next_id: u32,
}

impl Surfaces {
    pub fn all(&self) -> &[Surface] {
        &self.found
    }

    /// Forget them (the map they were found in is gone). Numbers go on
    /// from where they were.
    pub fn clear(&mut self) {
        self.found.clear();
    }

    /// The world in other units: every length times `factor`, after frame
    /// `frame` was processed. Every surface now lies elsewhere in the
    /// world's numbers, so each counts as changed (a page redraws by
    /// `changed`): in this frame, or in the next where it had changed in
    /// this one already, so that the number is one no page has seen yet.
    pub fn rescale(&mut self, factor: f64, frame: u32) {
        self.carried(factor, &Vec3::zero(), frame);
    }

    /// The same, with the world shifted as well: x becomes x factor + shift.
    pub fn carried(&mut self, factor: f64, shift: &Vec3, frame: u32) {
        self.carry_where(factor, shift, frame, |_| true);
    }

    /// Make the surfaces that rest on the part of the map `part` (more of
    /// the points of `points` that each takes up belong to it than to any
    /// other part) `factor` times larger about the place `about`, as that
    /// part has been. `points` are the points of the last look, as they
    /// were.
    pub fn rescale_part(
        &mut self,
        factor: f64,
        about: &Vec3,
        frame: u32,
        points: &[SurfacePoint],
        part: u32,
        scale: f64,
    ) {
        // Larger about `about`: x becomes about + (x - about) factor.
        let shift = about.scale(1.0 - factor);
        self.carry_where(factor, &shift, frame, |surface| {
            let (mut on_it, mut elsewhere) = (0, 0);
            for point in points
                .iter()
                .filter(|point| surface.takes_up(&point.position, scale))
            {
                if point.part == part {
                    on_it += 1;
                } else {
                    elsewhere += 1;
                }
            }
            on_it > elsewhere
        });
    }

    fn carry_where(
        &mut self,
        factor: f64,
        shift: &Vec3,
        frame: u32,
        which: impl Fn(&Surface) -> bool,
    ) {
        // What is measured from a surface's own middle is only made larger.
        let rescaled = |position: &Vec3| position.scale(factor).add(shift);
        for surface in self.found.iter_mut().filter(|surface| which(surface)) {
            surface.changed = frame.max(surface.changed + 1);
            surface.centre = rescaled(&surface.centre);
            surface.plane.centre = rescaled(&surface.plane.centre);
            for corner in &mut surface.outline {
                *corner = rescaled(corner);
            }
            for place in &mut surface.hull {
                *place = (place.0 * factor, place.1 * factor);
            }
            for spread in &mut surface.plane.spread {
                *spread *= factor;
            }
            surface.thickness *= factor;
            surface.area *= factor * factor;
        }
    }

    /// Look at the map again. `up` is the direction opposite to gravity,
    /// `eye` where the camera is, `scale` the scene distance and `frame`
    /// the number of the frame.
    pub fn look(&mut self, points: &[SurfacePoint], up: &Vec3, eye: &Vec3, scale: f64, frame: u32) {
        let reach = REACH * scale;
        let thickness = THICKNESS * scale;
        let grid = Grid::new(points, SEED_REACH * scale);
        // Which surface of `found` each point belongs to, if any.
        let mut owner = vec![NOBODY; points.len()];
        let mut near = Vec::new();
        let mut found: Vec<Surface> = Vec::new();

        // The surfaces already known take up their points again, oldest
        // first, and what has been mapped beside them since.
        let known = std::mem::take(&mut self.found);
        let mut gone: Vec<(u32, bool, Vec3)> = Vec::new();
        for surface in known {
            let tag = found.len() as u32;
            let mut start = Vec::new();
            for (index, point) in points.iter().enumerate() {
                if owner[index] == NOBODY && surface.takes_up(&point.position, scale) {
                    start.push(index as u32);
                }
            }
            let shape = (start.len() >= 3)
                .then(|| {
                    grow(
                        points,
                        &mut owner,
                        tag,
                        start,
                        surface.plane,
                        up,
                        scale,
                        &mut 0,
                    )
                })
                .flatten()
                .and_then(|(members, plane)| {
                    let shape = finish(
                        points,
                        &members,
                        plane,
                        up,
                        eye,
                        Some(&surface.normal),
                        scale,
                    );
                    if shape.is_none() {
                        for &member in &members {
                            owner[member as usize] = NOBODY;
                        }
                    }
                    shape
                });
            match shape {
                Some(shape) => {
                    // Changed if it lies or ends anywhere else than it did.
                    // (The same points give the same outline, but for the
                    // last bits: they are added up in another order.)
                    let same = shape.points == surface.points
                        && shape.upright == surface.upright
                        && shape.outline.len() == surface.outline.len()
                        && shape
                            .outline
                            .iter()
                            .zip(&surface.outline)
                            .all(|(now, before)| now.sub(before).norm() <= 1e-9 * scale);
                    let changed = if same { surface.changed } else { frame };
                    found.push(Surface {
                        id: surface.id,
                        floor: false,
                        changed,
                        took_over: Vec::new(),
                        ..shape
                    });
                }
                None => gone.push((surface.id, surface.upright, surface.centre)),
            }
        }

        // What is left over may begin new ones. Only level and upright
        // surfaces are wanted, and which way is up is known, so a surface
        // begins from points about a well-placed one that share a height,
        // or that stand in one line as seen from above. (The plane that
        // best fits whatever is near serves badly: a few points of a table
        // top and of the floor beside it lie on a slope together.) Each
        // look begins its round somewhere else, so that the same hopeless
        // beginnings are not the only ones ever tried.
        let (mut tried, mut looked_at) = (0, 0);
        let first = if points.is_empty() {
            0
        } else {
            (frame as usize).wrapping_mul(37) % points.len()
        };
        for step in 0..points.len() {
            let index = (first + step) % points.len();
            if owner[index] != NOBODY || !points[index].settled {
                continue;
            }
            if tried >= MOST_SEEDS || looked_at >= MOST_LOOKED_AT {
                break;
            }
            grid.near(points, &points[index].position, &mut near);
            let free: Vec<u32> = near
                .iter()
                .copied()
                .filter(|&other| owner[other as usize] == NOBODY)
                .take(MOST_NEIGHBOURS)
                .collect();
            if free.len() < SEED {
                continue;
            }
            tried += 1;
            for beginning in [level_beginning, upright_beginning] {
                let Some(start) = beginning(points, &free, &owner, up, scale) else {
                    continue;
                };
                let Some(plane) = fit(points, &start, up) else {
                    continue;
                };
                let tag = found.len() as u32;
                let Some((members, plane)) = grow(
                    points,
                    &mut owner,
                    tag,
                    start,
                    plane,
                    up,
                    scale,
                    &mut looked_at,
                ) else {
                    continue;
                };
                match finish(points, &members, plane, up, eye, None, scale) {
                    Some(shape) => {
                        found.push(Surface {
                            id: UNNUMBERED,
                            floor: false,
                            changed: frame,
                            took_over: Vec::new(),
                            ..shape
                        });
                        break;
                    }
                    // Too small to be a surface yet, or not gathered at its
                    // plane: its points are let go.
                    None => {
                        for &member in &members {
                            owner[member as usize] = NOBODY;
                        }
                    }
                }
            }
        }

        // Two surfaces that lie in one plane and all but touch are one. The
        // older keeps its number.
        loop {
            let mut joined = None;
            'pairs: for a in 0..found.len() {
                for b in a + 1..found.len() {
                    if !one_plane(&found[a], &found[b], scale) {
                        continue;
                    }
                    let members: Vec<u32> = (0..points.len() as u32)
                        .filter(|&index| {
                            owner[index as usize] == a as u32 || owner[index as usize] == b as u32
                        })
                        .collect();
                    let Some(plane) = fit(points, &members, up) else {
                        continue;
                    };
                    let plane = keep_facing(plane, &found[a].normal);
                    let on_it = members
                        .iter()
                        .filter(|&&member| {
                            plane.height_of(&points[member as usize].position).abs() <= thickness
                        })
                        .count();
                    if on_it * 10 < members.len() * 9 {
                        continue;
                    }
                    if finish(
                        points,
                        &members,
                        plane,
                        up,
                        eye,
                        Some(&found[a].normal),
                        scale,
                    )
                    .is_some()
                    {
                        joined = Some((a, b, members, plane));
                        break 'pairs;
                    }
                }
            }
            let Some((a, b, members, plane)) = joined else {
                break;
            };
            // The points of the younger go to the older, which then takes in
            // what lies between and about the two; the surfaces after the
            // younger move up a place.
            for point in owner.iter_mut() {
                if *point == b as u32 {
                    *point = NOBODY;
                } else if *point != NOBODY && *point > b as u32 {
                    *point -= 1;
                }
            }
            for &member in &members {
                owner[member as usize] = NOBODY;
            }
            let younger = found.remove(b);
            let facing = found[a].normal;
            let whole = grow(
                points, &mut owner, a as u32, members, plane, up, scale, &mut 0,
            )
            .and_then(|(members, plane)| {
                finish(points, &members, plane, up, eye, Some(&facing), scale)
            });
            if let Some(shape) = whole {
                let older = &mut found[a];
                let mut took_over = std::mem::take(&mut older.took_over);
                if younger.id != UNNUMBERED {
                    took_over.push(younger.id);
                }
                took_over.extend(younger.took_over);
                *older = Surface {
                    id: older.id,
                    floor: false,
                    changed: frame,
                    took_over,
                    ..shape
                };
            }
        }

        // A surface that is gone and now lies within another has become
        // part of it; or, if that other was only found at this look, is that
        // surface found again, which then keeps its number. (A surface near
        // a limit may fail to take up its points and be found afresh from
        // them in the same look. It is still the same surface.)
        for (id, upright, centre) in gone {
            if let Some(heir) = found.iter_mut().find(|surface| {
                surface.upright == upright
                    && surface.plane.height_of(&centre).abs() <= thickness
                    && outside_by(&surface.hull, surface.plane.place_of(&centre)) <= reach
            }) {
                if heir.id == UNNUMBERED {
                    heir.id = id;
                } else {
                    heir.took_over.push(id);
                }
                heir.changed = frame;
            }
        }

        // New surfaces get their numbers, in the order they were found.
        for surface in found.iter_mut() {
            if surface.id == UNNUMBERED {
                surface.id = self.next_id;
                self.next_id += 1;
            }
        }
        // Oldest first, as the next look will take them.
        order::sort_by(&mut found, |surface| f64::from(surface.id));

        // The floor: the lowest level surface seen from above that lies
        // well below the camera.
        let eye_height = eye.dot(up);
        let floor = found
            .iter()
            .enumerate()
            .filter(|(_, surface)| {
                !surface.upright
                    && surface.normal.dot(up) > 0.0
                    && surface.centre.dot(up) < eye_height - FLOOR_BELOW * scale
            })
            .min_by(|(_, a), (_, b)| {
                a.centre
                    .dot(up)
                    .partial_cmp(&b.centre.dot(up))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .map(|(index, _)| index);
        if let Some(index) = floor {
            found[index].floor = true;
        }
        self.found = found;
    }

    /// What a line of sight lands on: `origin` and the unit vector
    /// `direction` in world coordinates.
    pub fn landing(
        &self,
        points: &[SurfacePoint],
        origin: &Vec3,
        direction: &Vec3,
        up: &Vec3,
        scale: f64,
    ) -> Option<Landing> {
        // The nearest surface the line meets within its outline, and the
        // nearest whose plane goes on to meet it.
        let mut within: Option<(Landing, &Surface)> = None;
        let mut beyond: Option<(Landing, &Surface)> = None;
        for surface in &self.found {
            let closing = direction.dot(&surface.plane.normal);
            if closing.abs() < 1e-6 {
                continue;
            }
            let distance = surface.plane.centre.sub(origin).dot(&surface.plane.normal) / closing;
            if distance <= 1e-9 {
                continue;
            }
            let position = origin.add(&direction.scale(distance));
            let outside = outside_by(&surface.hull, surface.plane.place_of(&position));
            let landing = Landing {
                kind: "surface",
                surface: Some(surface.id),
                position,
                normal: surface.normal,
                distance,
                upright: surface.upright,
                points: surface.points,
            };
            if outside <= 0.0 {
                if within.is_none_or(|(best, _)| distance < best.distance) {
                    within = Some((landing, surface));
                }
            } else {
                // A floor goes on past what has been mapped of it, and so
                // does a wall; anything else only by the width of a hand.
                let goes_on = if surface.floor {
                    distance <= FLOOR_GOES_ON * scale
                } else if surface.upright {
                    outside <= WALL_GOES_ON * scale
                } else {
                    outside <= REACH * scale / 2.0
                };
                if goes_on && beyond.is_none_or(|(best, _)| distance < best.distance) {
                    beyond = Some((
                        Landing {
                            kind: "beyond",
                            ..landing
                        },
                        surface,
                    ));
                }
            }
        }

        // A level patch of points about the line, where no surface has
        // formed yet, or one lies nearer than the surface behind it.
        let mut patch = patch_under(points, origin, direction, up, scale, true, NEAR)
            .or_else(|| patch_under(points, origin, direction, up, scale, false, NEAR_ROUGHLY));
        // Where the surface the line would meet has none of its own points
        // about the place, fewer points standing clear in front of it will
        // do: where no patch was found, and before a level surface also
        // where the patch found lies at that surface's own depth (its points
        // round a table top that hides it from the camera).
        if let Some((met, surface)) = within.as_ref().or(beyond.as_ref()) {
            let in_front =
                |landing: &Landing| landing.distance < met.distance - SPARSE_CLEAR * scale;
            let wanted = match &patch {
                None => true,
                Some(found) => !surface.upright && !in_front(found),
            };
            if wanted && !has_points_about(points, surface, met, scale) {
                if let Some(sparse) =
                    sparse_patch_under(points, &self.found, origin, direction, up, scale)
                        .filter(|patch| in_front(patch))
                {
                    patch = Some(sparse);
                }
            }
        }
        let within = within.map(|(landing, _)| landing);
        let beyond = beyond.map(|(landing, _)| landing);
        match (within, patch) {
            (Some(surface), Some(patch)) => {
                if patch.distance < surface.distance - 2.0 * THICKNESS * scale {
                    Some(patch)
                } else {
                    Some(surface)
                }
            }
            (Some(surface), None) => Some(surface),
            (None, Some(patch)) => Some(patch),
            (None, None) => beyond,
        }
    }
}

/// Whether a surface has mapped points of its own about the place where a
/// line of sight meets it (`met`): within its thickness of its plane, and
/// within `OWN_SHARE` of the distance along the line of the place.
fn has_points_about(points: &[SurfacePoint], surface: &Surface, met: &Landing, scale: f64) -> bool {
    let reach = (OWN_SHARE * met.distance).max(NEAR_AT_LEAST * scale);
    let thick = surface.thickness.max(THICKNESS * scale);
    let normal = surface.plane.normal;
    points.iter().any(|point| {
        let off = point.position.sub(&met.position);
        let across = off.dot(&normal);
        across.abs() <= thick && off.sub(&normal.scale(across)).norm() <= reach
    })
}

/// The beginning of a level surface among `near` (points about one point):
/// the most of them that share a height, if they are enough and spread both
/// ways.
fn level_beginning(
    points: &[SurfacePoint],
    near: &[u32],
    owner: &[u32],
    up: &Vec3,
    scale: f64,
) -> Option<Vec<u32>> {
    let mut heights: Vec<(f64, u32)> = near
        .iter()
        .filter(|&&index| owner[index as usize] == NOBODY)
        .map(|&index| (points[index as usize].position.dot(up), index))
        .collect();
    order::sort_by(&mut heights, |&(_, index)| f64::from(index));
    order::sort_by(&mut heights, |&(height, _)| height);
    // The fullest run of heights no further apart than a surface is thick.
    let within = THICKNESS * scale;
    let (mut best, mut end) = ((0, 0), 0);
    for begin in 0..heights.len() {
        while end < heights.len() && heights[end].0 - heights[begin].0 <= within {
            end += 1;
        }
        if end - begin > best.1 - best.0 {
            best = (begin, end);
        }
    }
    let mut members: Vec<u32> = heights[best.0..best.1]
        .iter()
        .map(|&(_, index)| index)
        .collect();
    if members.len() < SEED {
        return None;
    }
    order::sort_by(&mut members, |&index| f64::from(index));
    let plane = fit_plane(points, &members)?;
    (plane.spread[1] >= WIDTH * scale / 3.0).then_some(members)
}

/// The beginning of an upright surface among `near`: the most of them that
/// stand in one line as seen from above, if they are enough, and spread
/// both along that line and up it.
fn upright_beginning(
    points: &[SurfacePoint],
    near: &[u32],
    owner: &[u32],
    up: &Vec3,
    scale: f64,
) -> Option<Vec<u32>> {
    let any = if up.x.abs() < 0.9 {
        Vec3::new(1.0, 0.0, 0.0)
    } else {
        Vec3::new(0.0, 0.0, 1.0)
    };
    let east = any.cross(up).normalize();
    let north = up.cross(&east);
    // Where each point is on the ground, and how high.
    let places: Vec<(f64, f64, f64, u32)> = near
        .iter()
        .filter(|&&index| owner[index as usize] == NOBODY)
        .map(|&index| {
            let position = &points[index as usize].position;
            (
                position.dot(&east),
                position.dot(&north),
                position.dot(up),
                index,
            )
        })
        .collect();
    let within = THICKNESS * scale / 2.0;
    let apart = SEED_REACH * scale / 4.0;
    let mut best: Vec<usize> = Vec::new();
    for (i, a) in places.iter().enumerate() {
        for b in &places[i + 1..] {
            let (run_e, run_n) = (b.0 - a.0, b.1 - a.1);
            let length = run_e.hypot(run_n);
            if length < apart {
                continue;
            }
            let on_it = |p: &(f64, f64, f64, u32)| {
                (((p.0 - a.0) * run_n - (p.1 - a.1) * run_e) / length).abs() <= within
            };
            // Counted first, and written down only where they are the most.
            if places.iter().filter(|p| on_it(p)).count() > best.len() {
                best.clear();
                best.extend((0..places.len()).filter(|&k| on_it(&places[k])));
            }
        }
    }
    if best.len() < SEED {
        return None;
    }
    // It has to rise as well as run: a row of points along a skirting board
    // is no wall.
    let count = best.len() as f64;
    let mean = best.iter().map(|&k| places[k].2).sum::<f64>() / count;
    let rise = (best
        .iter()
        .map(|&k| (places[k].2 - mean).powi(2))
        .sum::<f64>()
        / count)
        .sqrt();
    if rise < WIDTH * scale / 3.0 {
        return None;
    }
    let mut members: Vec<u32> = best.iter().map(|&k| places[k].3).collect();
    order::sort_by(&mut members, |&index| f64::from(index));
    let plane = fit_plane(points, &members)?;
    (plane.spread[1] >= WIDTH * scale / 3.0).then_some(members)
}

/// Whether two surfaces lie in one plane and come near enough to each other
/// to be one surface.
fn one_plane(a: &Surface, b: &Surface, scale: f64) -> bool {
    let thickness = THICKNESS * scale;
    if a.upright != b.upright
        || a.normal.dot(&b.normal) < JOIN_FACING
        || a.plane.height_of(&b.centre).abs() > thickness
        || b.plane.height_of(&a.centre).abs() > thickness
    {
        return false;
    }
    let gap = |of: &Surface, to: &Surface| {
        of.outline
            .iter()
            .map(|corner| outside_by(&to.hull, to.plane.place_of(corner)))
            .fold(f64::INFINITY, f64::min)
    };
    gap(a, b).min(gap(b, a)) <= JOIN_REACH * scale
}

/// Whether a plane facing `normal` is level (`Some(false)`), upright
/// (`Some(true)`) or neither.
fn tilt_of(normal: &Vec3, up: &Vec3) -> Option<bool> {
    let along = normal.dot(up).abs();
    if along >= (1.0 - LEVEL_TILT * LEVEL_TILT).sqrt() {
        Some(false)
    } else if along <= UPRIGHT_TILT {
        Some(true)
    } else {
        None
    }
}

/// How far from `plane` a point may lie to belong to the surface made of
/// `members`: three times how far its well-placed members lie from it (root
/// mean square), within `LEAST_THICKNESS` and `THICKNESS`.
fn thickness_of(points: &[SurfacePoint], members: &[u32], plane: &Plane, scale: f64) -> f64 {
    let (mut sum, mut count) = (0.0, 0);
    for &member in members {
        if points[member as usize].settled {
            sum += plane.height_of(&points[member as usize].position).powi(2);
            count += 1;
        }
    }
    if count < 3 {
        return THICKNESS * scale;
    }
    (3.0 * (sum / count as f64).sqrt())
        .max(LEAST_THICKNESS * scale)
        .min(THICKNESS * scale)
}

/// Grow a surface from `start`: take in every free point that lies on the
/// plane and within reach of the outline of the points taken so far, fit
/// the plane again as the surface grows, and go on until a round adds
/// nothing. (Going by the outline, not from neighbour to neighbour: a map
/// is thin in places, and a floor does not end at a bare patch.)
///
/// The outline is that of the well-placed members, and only well-placed
/// points push it outwards; roughly placed ones are taken in within and
/// just about it. And the plane stays what it began as: a fit that would
/// tip a level surface past `LEVEL_TILT`, or make of an upright one
/// something else, is not taken.
///
/// The points looked at are counted in `looked_at`. The members are marked
/// `tag` in `owner`. `None`, with nothing marked, if
/// too little is left to fit a plane to.
#[allow(clippy::too_many_arguments)]
fn grow(
    points: &[SurfacePoint],
    owner: &mut [u32],
    tag: u32,
    start: Vec<u32>,
    plane: Plane,
    up: &Vec3,
    scale: f64,
    looked_at: &mut usize,
) -> Option<(Vec<u32>, Plane)> {
    let reach = REACH * scale;
    let kind = tilt_of(&plane.normal, up);
    // The plane fitted to the members as they stand, if it is still of the
    // kind the surface began as.
    let fitted = |members: &[u32], facing: &Vec3| {
        fit(points, members, up)
            .filter(|fitted| kind.is_none() || tilt_of(&fitted.normal, up) == kind)
            .map(|fitted| keep_facing(fitted, facing))
    };
    let mut plane = plane;
    let mut members = start;
    for &member in &members {
        owner[member as usize] = tag;
    }
    let mut fitted_at = members.len();
    for _ in 0..ROUNDS {
        *looked_at += points.len();
        let well_placed: Vec<(f64, f64)> = members
            .iter()
            .filter(|&&member| points[member as usize].settled)
            .map(|&member| plane.place_of(&points[member as usize].position))
            .collect();
        let hull = if well_placed.len() >= 3 {
            hull_of(well_placed)
        } else {
            hull_of(
                members
                    .iter()
                    .map(|&member| plane.place_of(&points[member as usize].position))
                    .collect(),
            )
        };
        let before = members.len();
        let thickness = thickness_of(points, &members, &plane, scale);
        for (index, point) in points.iter().enumerate() {
            if owner[index] != NOBODY || plane.height_of(&point.position).abs() > thickness {
                continue;
            }
            let within = if point.settled {
                reach
            } else {
                ROUGH_REACH * reach
            };
            if outside_by(&hull, plane.place_of(&point.position)) <= within {
                owner[index] = tag;
                members.push(index as u32);
            }
        }
        // The plane is fitted again when the surface has grown by a
        // quarter, and when a round adds nothing while points taken since
        // the last fit have yet to be counted in: with the plane put right,
        // points that lay just off it may lie on it.
        let grew = members.len() > before;
        if members.len() > fitted_at && (!grew || members.len() * 4 >= fitted_at * 5) {
            if let Some(again) = fitted(&members, &plane.normal) {
                plane = again;
            }
            fitted_at = members.len();
            continue;
        }
        if !grew {
            break;
        }
    }
    // The plane as it ends up, and only the points that lie on it.
    if let Some(last) = fitted(&members, &plane.normal) {
        plane = last;
    }
    let thickness = thickness_of(points, &members, &plane, scale);
    let mut kept = Vec::with_capacity(members.len());
    for member in members {
        if plane.height_of(&points[member as usize].position).abs() <= thickness {
            kept.push(member);
        } else {
            owner[member as usize] = NOBODY;
        }
    }
    if kept.len() < 3 {
        for &member in &kept {
            owner[member as usize] = NOBODY;
        }
        return None;
    }
    order::sort_by(&mut kept, |&index| f64::from(index));
    Some((kept, plane))
}

/// The same plane, facing the way `facing` does.
fn keep_facing(mut plane: Plane, facing: &Vec3) -> Plane {
    if plane.normal.dot(facing) < 0.0 {
        plane.normal = plane.normal.neg();
        plane.narrow = plane.narrow.neg();
    }
    plane
}

/// Make a surface of the points grown, if they amount to one: enough of
/// them, wide both ways, level or upright. (Its number, and what is kept
/// from one look to the next, is for the caller to fill in.)
fn finish(
    points: &[SurfacePoint],
    members: &[u32],
    plane: Plane,
    up: &Vec3,
    eye: &Vec3,
    facing: Option<&Vec3>,
    scale: f64,
) -> Option<Surface> {
    let well_placed: Vec<u32> = members
        .iter()
        .copied()
        .filter(|&member| points[member as usize].settled)
        .collect();
    // A surface that is known already (it comes with the way it faced) is
    // kept on easier terms.
    let ease = if facing.is_some() { TO_KEEP } else { 1.0 };
    let thickness = thickness_of(points, members, &plane, scale);
    let thick = ((thickness / scale - FLAT) / (THICKNESS - FLAT)).clamp(0.0, 1.0);
    let needed = SUPPORT * (1.0 + (THICK_NEEDS - 1.0) * thick);
    let support = well_placed.len() as f64 + (members.len() - well_placed.len()) as f64 / 2.0;
    if support < ease * needed || (well_placed.len() as f64) < ease * WELL_PLACED as f64 {
        return None;
    }
    let upright = tilt_of(&plane.normal, up)?;
    // It faces the side it is seen from, and keeps facing that way.
    let towards = match facing {
        Some(facing) => *facing,
        None => eye.sub(&plane.centre),
    };
    let plane = keep_facing(plane, &towards);

    // How wide it is, and where it ends, by its well-placed points.
    let places: Vec<(f64, f64)> = well_placed
        .iter()
        .map(|&member| plane.place_of(&points[member as usize].position))
        .collect();
    let count = places.len() as f64;
    let (mid_long, mid_narrow) = (
        places.iter().map(|p| p.0).sum::<f64>() / count,
        places.iter().map(|p| p.1).sum::<f64>() / count,
    );
    let (mut ll, mut ln, mut nn) = (0.0, 0.0, 0.0);
    for place in &places {
        let (l, n) = (place.0 - mid_long, place.1 - mid_narrow);
        ll += l * l / count;
        ln += l * n / count;
        nn += n * n / count;
    }
    let narrow = ((ll + nn) / 2.0 - ((ll - nn) / 2.0).hypot(ln))
        .max(0.0)
        .sqrt();
    if narrow < WIDTH * scale {
        return None;
    }
    let hull = hull_of(places);
    if hull.len() < 3 {
        return None;
    }

    // The points have to be gathered at the plane, not merely cut by it.
    let (mut on, mut in_front, mut behind) = (0.0, 0.0, 0.0);
    for point in points.iter().filter(|point| point.settled) {
        let height = plane.height_of(&point.position);
        if height.abs() > 3.0 * THICKNESS * scale
            || outside_by(&hull, plane.place_of(&point.position)) > 0.0
        {
            continue;
        }
        if height.abs() <= thickness {
            on += 1.0;
        } else if height > 0.0 {
            in_front += 1.0;
        } else {
            behind += 1.0;
        }
    }
    let by_chance = thickness / (3.0 * THICKNESS * scale);
    let gathered = GATHERED.max(ABOVE_CHANCE * by_chance).min(0.9);
    if on < ease * gathered * (on + in_front + behind) || on < ease * CLEAR_IN_FRONT * in_front {
        return None;
    }
    Some(Surface {
        id: 0,
        upright,
        floor: false,
        centre: plane.centre,
        normal: plane.normal,
        outline: hull.iter().map(|&place| plane.point_at(place)).collect(),
        area: area_of(&hull),
        points: members.len() as u32,
        changed: 0,
        took_over: Vec::new(),
        thickness,
        plane,
        hull,
    })
}

/// The level patch of mapped points a line of sight lands on, going by the
/// points about the place where it comes down.
///
/// A point bears on the line if the line, at that point's own height,
/// passes close to it. Points on a level surface that bear on it share a
/// height and lie about the place where the line meets them; where two
/// heights qualify (a table top, and the floor beyond its edge), the line
/// has met the nearer first. Points up a wall bear on it at every height
/// and gather at none, and those along its foot lie in a row: a surface has
/// to spread both ways.
fn patch_under(
    points: &[SurfacePoint],
    origin: &Vec3,
    direction: &Vec3,
    up: &Vec3,
    scale: f64,
    settled_only: bool,
    fewest: usize,
) -> Option<Landing> {
    let descent = direction.dot(up);
    if descent >= -1e-6 {
        return None; // not looking down
    }
    // Two directions at right angles to up and to each other.
    let any = if up.x.abs() < 0.9 {
        Vec3::new(1.0, 0.0, 0.0)
    } else {
        Vec3::new(0.0, 0.0, 1.0)
    };
    let side = any.cross(up).normalize();
    let ahead = side.cross(up);
    let eye_height = origin.dot(up);

    struct Bearing {
        height: f64,
        reach: f64,
        across: f64,
        away: f64,
    }
    let mut near: Vec<Bearing> = Vec::new();
    for point in points {
        if settled_only && !point.settled {
            continue;
        }
        let height = point.position.dot(up);
        if height > -PATCH_BELOW * scale {
            continue;
        }
        let along = (height - eye_height) / descent;
        if along <= 0.0 {
            continue;
        }
        let reach = (NEAR_SHARE * along).max(NEAR_AT_LEAST * scale);
        let off = point.position.sub(origin).sub(&direction.scale(along));
        if off.norm() <= reach {
            near.push(Bearing {
                height,
                reach,
                across: off.dot(&side),
                away: off.dot(&ahead),
            });
        }
    }
    if near.len() < fewest {
        return None;
    }
    // The highest is the first the line passes.
    order::sort_by(&mut near, |bearing| -bearing.height);

    // Every run of points within one height of each other that is a
    // surface: enough of them, spread both ways about the line.
    struct Patch {
        top: f64,
        bottom: f64,
        count: usize,
        middle: f64,
    }
    let thick = ONE_HEIGHT * scale;
    let mut patches: Vec<Patch> = Vec::new();
    let mut end = 0;
    for begin in 0..near.len() {
        while end < near.len() && near[begin].height - near[end].height <= thick {
            end += 1;
        }
        let count = end - begin;
        if count < fewest {
            continue;
        }
        let run = &near[begin..end];
        let mean =
            |pick: &dyn Fn(&Bearing) -> f64| run.iter().map(pick).sum::<f64>() / count as f64;
        let (mid_across, mid_away) = (mean(&|b| b.across), mean(&|b| b.away));
        let across = mean(&|b| (b.across - mid_across).powi(2));
        let away = mean(&|b| (b.away - mid_away).powi(2));
        let both = mean(&|b| (b.across - mid_across) * (b.away - mid_away));
        // The narrower of the two widths of the patch.
        let narrow = ((across + away) / 2.0 - ((across - away) / 2.0).hypot(both))
            .max(0.0)
            .sqrt();
        if narrow < 0.15 * mean(&|b| b.reach) {
            continue;
        }
        patches.push(Patch {
            top: near[begin].height,
            bottom: near[end - 1].height,
            count,
            middle: run[count / 2].height,
        });
    }
    // The fullest patch is a surface. One that lies clear above it is
    // another, nearer one.
    let mut fullest = patches.first()?;
    for patch in &patches {
        if patch.count > fullest.count {
            fullest = patch;
        }
    }
    let mut chosen = fullest;
    let mut nearer: Option<&Patch> = None;
    for patch in &patches {
        if patch.bottom > fullest.top + thick && nearer.is_none_or(|best| patch.count > best.count)
        {
            nearer = Some(patch);
        }
    }
    if let Some(nearer) = nearer {
        chosen = nearer;
    }
    let distance = (chosen.middle - eye_height) / descent;
    Some(Landing {
        kind: "points",
        surface: None,
        position: origin.add(&direction.scale(distance)),
        normal: *up,
        distance,
        upright: false,
        points: chosen.count as u32,
    })
}

/// Where a line of sight comes down among a few well-placed points that lie
/// level together: the nearest run of at least `NEAR_IN_FRONT` of them at
/// one height, spread both ways, whose outline holds the place where the
/// line comes down at their height (give or take `SPARSE_MARGIN` of the
/// distance). Points are taken from further about than `patch_under` takes
/// them (`SPARSE_SHARE` of the distance), and the outline keeps the landing
/// to where they are.
fn sparse_patch_under(
    points: &[SurfacePoint],
    surfaces: &[Surface],
    origin: &Vec3,
    direction: &Vec3,
    up: &Vec3,
    scale: f64,
) -> Option<Landing> {
    let descent = direction.dot(up);
    if descent >= -1e-6 {
        return None; // not looking down
    }
    let any = if up.x.abs() < 0.9 {
        Vec3::new(1.0, 0.0, 0.0)
    } else {
        Vec3::new(0.0, 0.0, 1.0)
    };
    let side = any.cross(up).normalize();
    let ahead = side.cross(up);
    let eye_height = origin.dot(up);

    // Each point near the line as (how far down it lies, its number).
    let mut near: Vec<(f64, f64)> = Vec::new();
    let mut positions: Vec<Vec3> = Vec::new();
    for point in points {
        if !point.settled {
            continue;
        }
        let height = point.position.dot(up);
        if height > -PATCH_BELOW * scale {
            continue;
        }
        let along = (height - eye_height) / descent;
        if along <= 0.0 {
            continue;
        }
        let off = point.position.sub(origin).sub(&direction.scale(along));
        // A point that a surface found already takes up is that surface's:
        // a wall's points at one height lie level in a row.
        if off.norm() <= SPARSE_SHARE * along
            && !surfaces
                .iter()
                .any(|surface| surface.takes_up(&point.position, scale))
        {
            near.push((-height, positions.len() as f64));
            positions.push(point.position);
        }
    }
    if near.len() < NEAR_IN_FRONT {
        return None;
    }
    // The highest is the first the line passes.
    in_order(&mut near);

    let thick = SPARSE_ONE_HEIGHT * scale;
    let mut end = 0;
    for begin in 0..near.len() {
        while end < near.len() && near[end].0 - near[begin].0 <= thick {
            end += 1;
        }
        let run = &near[begin..end];
        if run.len() < NEAR_IN_FRONT {
            continue;
        }
        // Where the line comes down at the run's height, and the run's
        // points about that place, seen from above.
        let middle = -run[run.len() / 2].0;
        let distance = (middle - eye_height) / descent;
        let down = origin.add(&direction.scale(distance));
        let places: Vec<(f64, f64)> = run
            .iter()
            .map(|&(_, number)| {
                let off = positions[number as usize].sub(&down);
                (off.dot(&side), off.dot(&ahead))
            })
            .collect();
        let count = places.len() as f64;
        let mean = |pick: &dyn Fn(&(f64, f64)) -> f64| places.iter().map(pick).sum::<f64>() / count;
        let (mid_across, mid_away) = (mean(&|p| p.0), mean(&|p| p.1));
        let across = mean(&|p| (p.0 - mid_across).powi(2));
        let away = mean(&|p| (p.1 - mid_away).powi(2));
        let both = mean(&|p| (p.0 - mid_across) * (p.1 - mid_away));
        let narrow = ((across + away) / 2.0 - ((across - away) / 2.0).hypot(both))
            .max(0.0)
            .sqrt();
        if narrow < SPARSE_WIDTH * distance {
            continue;
        }
        let hull = hull_of(places);
        if hull.len() < 3 || outside_by(&hull, (0.0, 0.0)) > SPARSE_MARGIN * distance {
            continue;
        }
        return Some(Landing {
            kind: "points",
            surface: None,
            position: down,
            normal: *up,
            distance,
            upright: false,
            points: run.len() as u32,
        });
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A small repeatable source of numbers in 0..1.
    struct Dice(u64);
    impl Dice {
        fn roll(&mut self) -> f64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((self.0 >> 11) as f64) / ((1u64 << 53) as f64)
        }
        fn about(&mut self, half: f64) -> f64 {
            (self.roll() - 0.5) * 2.0 * half
        }
    }

    // The world of these tests is the tracker's: X right, Y down, Z
    // forward, with the camera at the origin looking along Z. Up is -Y.
    const UP: Vec3 = Vec3 {
        x: 0.0,
        y: -1.0,
        z: 0.0,
    };
    const SCALE: f64 = 1.5;

    fn settled(x: f64, y: f64, z: f64) -> SurfacePoint {
        SurfacePoint {
            position: Vec3::new(x, y, z),
            settled: true,
            part: 0,
        }
    }

    /// A floor 1.1 below the camera, from 1.5 to 4.5 ahead and 3 wide.
    fn floor(dice: &mut Dice, count: usize) -> Vec<SurfacePoint> {
        (0..count)
            .map(|_| {
                settled(
                    dice.about(1.5),
                    1.1 + dice.about(0.01),
                    1.5 + 3.0 * dice.roll(),
                )
            })
            .collect()
    }

    /// A table top 0.5 below the camera, 0.8 by 0.6, two ahead.
    fn table(dice: &mut Dice, count: usize) -> Vec<SurfacePoint> {
        (0..count)
            .map(|_| {
                settled(
                    dice.about(0.4),
                    0.5 + dice.about(0.008),
                    2.0 + dice.about(0.3),
                )
            })
            .collect()
    }

    /// A wall 4.6 ahead, from the floor to 0.8 above the camera.
    fn wall(dice: &mut Dice, count: usize) -> Vec<SurfacePoint> {
        (0..count)
            .map(|_| {
                settled(
                    dice.about(1.5),
                    1.1 - 1.9 * dice.roll(),
                    4.6 + dice.about(0.012),
                )
            })
            .collect()
    }

    fn eye() -> Vec3 {
        Vec3::zero()
    }

    fn looked(points: &[SurfacePoint]) -> Surfaces {
        let mut surfaces = Surfaces::default();
        surfaces.look(points, &UP, &eye(), SCALE, 1);
        surfaces
    }

    fn towards(x: f64, y: f64, z: f64) -> Vec3 {
        Vec3::new(x, y, z).normalize()
    }

    #[test]
    fn a_floor_a_table_and_a_wall_are_three_surfaces() {
        let mut dice = Dice(7);
        let mut points = floor(&mut dice, 160);
        points.extend(table(&mut dice, 40));
        points.extend(wall(&mut dice, 90));
        let surfaces = looked(&points);
        let found = surfaces.all();
        assert_eq!(found.len(), 3, "{found:#?}");

        let level: Vec<&Surface> = found.iter().filter(|s| !s.upright).collect();
        assert_eq!(level.len(), 2);
        let ground = level.iter().find(|s| s.floor).expect("a floor");
        assert!((ground.centre.y - 1.1).abs() < 0.02, "{:?}", ground.centre);
        assert!(ground.normal.dot(&UP) > 0.995, "{:?}", ground.normal);
        // About 3 by 3.
        assert!(ground.area > 6.5 && ground.area < 9.5, "{}", ground.area);
        let top = level.iter().find(|s| !s.floor).expect("a table");
        assert!((top.centre.y - 0.5).abs() < 0.02, "{:?}", top.centre);
        assert!(top.area > 0.3 && top.area < 0.5, "{}", top.area);

        let upright = found.iter().find(|s| s.upright).expect("a wall");
        assert!(
            (upright.centre.z - 4.6).abs() < 0.03,
            "{:?}",
            upright.centre
        );
        // It faces the camera, which looks along +Z.
        assert!(upright.normal.z < -0.995, "{:?}", upright.normal);
        assert!(!upright.floor);
    }

    #[test]
    fn a_line_of_sight_lands_on_what_it_meets_first() {
        let mut dice = Dice(11);
        let mut points = floor(&mut dice, 160);
        points.extend(table(&mut dice, 40));
        points.extend(wall(&mut dice, 90));
        let surfaces = looked(&points);
        let land = |direction: Vec3| surfaces.landing(&points, &eye(), &direction, &UP, SCALE);
        let id_of =
            |pick: &dyn Fn(&Surface) -> bool| surfaces.all().iter().find(|s| pick(s)).map(|s| s.id);

        // Down at the floor, clear of the table.
        let on_floor = land(towards(0.9, 1.1, 3.0)).expect("the floor");
        assert_eq!(on_floor.kind, "surface");
        assert_eq!(on_floor.surface, id_of(&|s| s.floor));
        assert!((on_floor.position.y - 1.1).abs() < 0.02);
        assert!((on_floor.position.z - 3.0).abs() < 0.08);
        assert!(!on_floor.upright);

        // At the table: the table, not the floor under it.
        let on_table = land(towards(0.0, 0.5, 2.0)).expect("the table");
        assert_eq!(on_table.surface, id_of(&|s| !s.upright && !s.floor));
        assert!((on_table.position.y - 0.5).abs() < 0.02);

        // Straight ahead: the wall.
        let on_wall = land(towards(0.2, -0.1, 4.6)).expect("the wall");
        assert_eq!(on_wall.surface, id_of(&|s| s.upright));
        assert!(on_wall.upright);
        assert!((on_wall.position.z - 4.6).abs() < 0.03);
        assert!(on_wall.normal.z < -0.99);

        // Past the mapped part of the floor, to the side: the floor goes on.
        let further = land(towards(2.4, 1.1, 3.0)).expect("the floor, continued");
        assert_eq!(further.kind, "beyond");
        assert_eq!(further.surface, id_of(&|s| s.floor));
        assert!((further.position.y - 1.1).abs() < 0.03);

        // Up at the ceiling, where nothing is mapped.
        assert!(land(towards(0.0, -1.0, 0.5)).is_none());
    }

    #[test]
    fn a_few_things_lying_flat_round_the_place_are_landed_on_and_a_few_at_odd_heights_are_not() {
        // A floor with nothing mapped about where the line meets it (a low
        // table top hides it; the floor round it is mapped), and four things
        // round the place where the line passes 0.2 above the floor: fewer
        // than any patch of points wants.
        let mut dice = Dice(5);
        let mut points: Vec<SurfacePoint> = floor(&mut dice, 400)
            .into_iter()
            .filter(|point| point.position.x.hypot(point.position.z - 3.5) > 0.6)
            .collect();
        let floor_only = points.len();
        let round = [(0.25, 2.9), (-0.25, 2.9), (0.0, 2.65), (0.0, 3.15)];
        let line = towards(0.0, 0.9, 2.9);

        // Lying flat: they are what the line comes down on.
        points.extend(round.iter().map(|&(x, z)| settled(x, 0.9, z)));
        let surfaces = looked(&points);
        let floor_id = surfaces.all().iter().find(|s| s.floor).map(|s| s.id);
        assert!(floor_id.is_some(), "{:#?}", surfaces.all());
        let landed = surfaces
            .landing(&points, &eye(), &line, &UP, SCALE)
            .expect("the things");
        assert_eq!(landed.kind, "points", "{landed:?}");
        assert!((landed.position.y - 0.9).abs() < 0.01, "{landed:?}");
        assert_eq!(landed.points, 4);

        // At heights 16 cm apart (feet and legs, say): not a table top.
        points.truncate(floor_only);
        let heights = [0.82, 0.98, 0.86, 0.94];
        points.extend(
            round
                .iter()
                .zip(heights)
                .map(|(&(x, z), y)| settled(x, y, z)),
        );
        let surfaces = looked(&points);
        let landed = surfaces
            .landing(&points, &eye(), &line, &UP, SCALE)
            .expect("the floor");
        assert_eq!(landed.surface, floor_id, "{landed:?}");
        assert!((landed.position.y - 1.1).abs() < 0.02, "{landed:?}");
    }

    #[test]
    fn the_holders_shoes_are_no_table() {
        // Looking down at the floor between one's feet: the shoes hide the
        // floor under them, the floor round them is mapped, and their tops
        // lie flat enough, a little above it.
        let mut dice = Dice(17);
        let mut points: Vec<SurfacePoint> = (0..300)
            .map(|_| {
                settled(
                    dice.about(1.0),
                    1.1 + dice.about(0.01),
                    0.2 + 2.0 * dice.roll(),
                )
            })
            .filter(|point| point.position.x.hypot(point.position.z - 0.85) > 0.2)
            .collect();
        let line = towards(0.0, 1.0, 0.8);
        // The line passes 0.975 down 0.78 ahead, and meets the floor 0.16
        // further along.
        let round = [(0.12, 0.78), (-0.12, 0.78), (0.0, 0.66), (0.0, 0.9)];
        points.extend(round.iter().map(|&(x, z)| settled(x, 0.975, z)));
        let surfaces = looked(&points);
        let floor_id = surfaces.all().iter().find(|s| s.floor).map(|s| s.id);
        assert!(floor_id.is_some(), "{:#?}", surfaces.all());
        let landed = surfaces
            .landing(&points, &eye(), &line, &UP, SCALE)
            .expect("the floor");
        assert_eq!(landed.surface, floor_id, "{landed:?}");
        assert!((landed.position.y - 1.1).abs() < 0.02, "{landed:?}");
    }

    #[test]
    fn two_walls_at_a_corner_are_no_table() {
        // A floor mapped only near the camera, and two walls meeting in a
        // corner beyond it. The walls' points at any one height lie level
        // in an L round the bare floor in front of the corner.
        let mut dice = Dice(13);
        let mut points: Vec<SurfacePoint> = (0..160)
            .map(|_| {
                settled(
                    dice.about(1.5),
                    1.1 + dice.about(0.01),
                    1.5 + 1.5 * dice.roll(),
                )
            })
            .collect();
        points.extend(wall(&mut dice, 90));
        points.extend((0..70).map(|_| {
            settled(
                1.5 + dice.about(0.012),
                1.1 - 1.9 * dice.roll(),
                2.4 + 2.2 * dice.roll(),
            )
        }));
        let surfaces = looked(&points);
        assert_eq!(
            surfaces.all().iter().filter(|s| s.upright).count(),
            2,
            "{:#?}",
            surfaces.all()
        );
        let floor_id = surfaces.all().iter().find(|s| s.floor).map(|s| s.id);
        assert!(floor_id.is_some());

        // Down at the bare floor in front of the corner: the floor, continued.
        let landed = surfaces
            .landing(&points, &eye(), &towards(1.0, 1.1, 4.0), &UP, SCALE)
            .expect("the floor");
        assert_eq!(landed.kind, "beyond", "{landed:?}");
        assert_eq!(landed.surface, floor_id);
        assert!((landed.position.y - 1.1).abs() < 0.03, "{landed:?}");
    }

    #[test]
    fn a_surface_keeps_its_number_and_grows() {
        let mut dice = Dice(3);
        let near_part: Vec<SurfacePoint> = (0..60)
            .map(|_| settled(dice.about(1.0), 1.1 + dice.about(0.01), 1.5 + dice.roll()))
            .collect();
        let mut surfaces = Surfaces::default();
        surfaces.look(&near_part, &UP, &eye(), SCALE, 10);
        assert_eq!(surfaces.all().len(), 1);
        let (id, area, changed) = {
            let first = &surfaces.all()[0];
            (first.id, first.area, first.changed)
        };
        assert_eq!(changed, 10);

        // The same map again: nothing has changed.
        surfaces.look(&near_part, &UP, &eye(), SCALE, 16);
        assert_eq!(surfaces.all()[0].id, id);
        assert_eq!(surfaces.all()[0].changed, 10);

        // More of the floor is mapped, further off.
        let mut more = near_part.clone();
        more.extend((0..80).map(|_| {
            settled(
                dice.about(1.0),
                1.1 + dice.about(0.01),
                2.5 + 1.5 * dice.roll(),
            )
        }));
        surfaces.look(&more, &UP, &eye(), SCALE, 22);
        assert_eq!(surfaces.all().len(), 1);
        let grown = &surfaces.all()[0];
        assert_eq!(grown.id, id);
        assert_eq!(grown.changed, 22);
        assert!(grown.area > 2.0 * area, "{} against {area}", grown.area);
        assert_eq!(grown.points as usize, more.len());
    }

    #[test]
    fn two_parts_of_one_floor_become_one_surface_and_the_older_number_stays() {
        let mut dice = Dice(5);
        let part = |dice: &mut Dice, from: f64| -> Vec<SurfacePoint> {
            (0..50)
                .map(|_| {
                    settled(
                        dice.about(0.8),
                        1.1 + dice.about(0.01),
                        from + 0.8 * dice.roll(),
                    )
                })
                .collect()
        };
        // Two patches of floor with a bare stretch between them.
        let mut points = part(&mut dice, 1.5);
        points.extend(part(&mut dice, 3.4));
        let mut surfaces = Surfaces::default();
        surfaces.look(&points, &UP, &eye(), SCALE, 1);
        assert_eq!(surfaces.all().len(), 2, "{:#?}", surfaces.all());
        let (older, younger) = (surfaces.all()[0].id, surfaces.all()[1].id);
        assert!(older < younger);

        // The stretch between them is mapped.
        points.extend((0..50).map(|_| {
            settled(
                dice.about(0.8),
                1.1 + dice.about(0.01),
                2.3 + 1.1 * dice.roll(),
            )
        }));
        surfaces.look(&points, &UP, &eye(), SCALE, 7);
        assert_eq!(surfaces.all().len(), 1, "{:#?}", surfaces.all());
        let whole = &surfaces.all()[0];
        assert_eq!(whole.id, older);
        assert_eq!(whole.took_over, vec![younger]);
        assert_eq!(whole.changed, 7);

        // A surface found later gets a number of its own, not a used one.
        let mut with_table = points.clone();
        with_table.extend(table(&mut dice, 40));
        surfaces.look(&with_table, &UP, &eye(), SCALE, 13);
        assert_eq!(surfaces.all().len(), 2);
        assert!(surfaces
            .all()
            .iter()
            .all(|s| s.id == older || s.id > younger));
        // What it took over is news for one look only.
        assert!(surfaces.all()[0].took_over.is_empty());
    }

    #[test]
    fn a_surface_that_loses_its_points_is_gone() {
        let mut dice = Dice(9);
        let mut points = floor(&mut dice, 120);
        let table_points = table(&mut dice, 40);
        points.extend(table_points);
        let mut surfaces = Surfaces::default();
        surfaces.look(&points, &UP, &eye(), SCALE, 1);
        assert_eq!(surfaces.all().len(), 2);
        // The map forgets the table (it has not been seen for long).
        points.truncate(120);
        surfaces.look(&points, &UP, &eye(), SCALE, 2);
        assert_eq!(surfaces.all().len(), 1);
        assert!(surfaces.all()[0].floor);
        surfaces.clear();
        assert!(surfaces.all().is_empty());
    }

    #[test]
    fn scattered_points_a_row_of_points_and_a_ramp_are_not_surfaces() {
        let mut dice = Dice(13);
        // Clutter at all depths.
        let clutter: Vec<SurfacePoint> = (0..200)
            .map(|_| settled(dice.about(1.5), dice.about(1.0), 1.5 + 3.0 * dice.roll()))
            .collect();
        assert!(
            looked(&clutter).all().is_empty(),
            "{:#?}",
            looked(&clutter).all()
        );

        // A skirting board: a row of points at one height.
        let row: Vec<SurfacePoint> = (0..60)
            .map(|_| {
                settled(
                    dice.about(1.5),
                    1.1 + dice.about(0.008),
                    4.6 + dice.about(0.01),
                )
            })
            .collect();
        assert!(looked(&row).all().is_empty());

        // A ramp rising 30 degrees: flat and wide, neither level nor
        // upright.
        let ramp: Vec<SurfacePoint> = (0..150)
            .map(|_| {
                let along = 3.0 * dice.roll();
                settled(
                    dice.about(1.2),
                    1.1 - 0.5 * along + dice.about(0.008),
                    1.5 + 0.866 * along,
                )
            })
            .collect();
        assert!(looked(&ramp).all().is_empty());
    }

    #[test]
    fn a_floor_mapped_on_a_slight_slope_is_still_a_floor() {
        // The map of a phone in a hand is never quite true: the same floor,
        // mapped five hundredths higher for every unit further off.
        let mut dice = Dice(17);
        let points: Vec<SurfacePoint> = (0..160)
            .map(|_| {
                let depth = 1.5 + 3.0 * dice.roll();
                settled(
                    dice.about(1.5),
                    1.1 - 0.05 * (depth - 1.5) + dice.about(0.01),
                    depth,
                )
            })
            .collect();
        let surfaces = looked(&points);
        assert_eq!(surfaces.all().len(), 1, "{:#?}", surfaces.all());
        let ground = &surfaces.all()[0];
        assert!(!ground.upright && ground.floor);
        // The line of sight lands on it where it is there.
        let near = surfaces
            .landing(&points, &eye(), &towards(0.0, 1.085, 1.8), &UP, SCALE)
            .expect("near");
        let far = surfaces
            .landing(&points, &eye(), &towards(0.0, 0.96, 4.3), &UP, SCALE)
            .expect("far");
        assert!(
            (near.position.y - 1.085).abs() < 0.03,
            "{:?}",
            near.position
        );
        assert!((far.position.y - 0.96).abs() < 0.03, "{:?}", far.position);
    }

    #[test]
    fn roughly_placed_points_count_for_half() {
        // A lattice of points on a floor, a fifth of a unit apart; the first
        // `well` of them are well placed, the rest roughly.
        let patch = |count: usize, well: usize| -> Vec<SurfacePoint> {
            (0..count)
                .map(|i| SurfacePoint {
                    position: Vec3::new(
                        0.2 * (i % 4) as f64 - 0.3,
                        1.1 + 0.004 * ((i * 7) % 5) as f64 - 0.008,
                        2.0 + 0.2 * (i / 4) as f64,
                    ),
                    settled: i < well,
                    part: 0,
                })
                .collect()
        };
        // Nothing begins among roughly placed points alone.
        assert!(looked(&patch(40, 0)).all().is_empty());
        // Six well-placed points and six rough ones: support 9, not enough.
        assert!(looked(&patch(12, 6)).all().is_empty());
        // Six and eight: support 10.
        let surfaces = looked(&patch(14, 6));
        assert_eq!(surfaces.all().len(), 1, "{:#?}", surfaces.all());
        assert_eq!(surfaces.all()[0].points, 14);
        // Five well-placed points are too few whatever lies about them.
        assert!(looked(&patch(30, 5)).all().is_empty());
        // Ten well-placed points need no help; nine are too few.
        assert_eq!(looked(&patch(10, 10)).all().len(), 1);
        assert!(looked(&patch(9, 9)).all().is_empty());
    }

    #[test]
    fn a_level_patch_too_small_for_a_surface_still_takes_a_landing() {
        let mut dice = Dice(23);
        // Seven well-placed points on a floor: no surface yet, but a line
        // of sight that comes down among them lands on them.
        let points: Vec<SurfacePoint> = (0..7)
            .map(|_| {
                settled(
                    dice.about(0.25),
                    1.1 + dice.about(0.01),
                    2.5 + dice.about(0.25),
                )
            })
            .collect();
        let surfaces = looked(&points);
        assert!(surfaces.all().is_empty());
        let landing = surfaces
            .landing(&points, &eye(), &towards(0.0, 1.1, 2.5), &UP, SCALE)
            .expect("a landing");
        assert_eq!(landing.kind, "points");
        assert_eq!(landing.surface, None);
        assert!((landing.position.y - 1.1).abs() < 0.02);
        assert!(landing.normal.dot(&UP) > 0.999);
        // Elsewhere on the same floor nothing is mapped, and nothing is
        // offered.
        assert!(surfaces
            .landing(&points, &eye(), &towards(1.5, 1.1, 2.5), &UP, SCALE)
            .is_none());
        // Looking up or level lands on nothing.
        assert!(surfaces
            .landing(&points, &eye(), &towards(0.0, 0.0, 1.0), &UP, SCALE)
            .is_none());
    }

    #[test]
    fn the_world_in_other_units_takes_the_surfaces_along() {
        let mut dice = Dice(29);
        let points = floor(&mut dice, 160);
        let mut surfaces = looked(&points);
        let before = surfaces.all()[0].clone();
        surfaces.rescale(2.0, 5);
        let after = &surfaces.all()[0];
        // It lies elsewhere in the world's numbers: a page has to redraw it.
        assert_eq!(after.changed, 5);
        assert!((after.centre.y - 2.0 * before.centre.y).abs() < 1e-9);
        assert!((after.area - 4.0 * before.area).abs() < 1e-6);
        assert!((after.outline[0].sub(&before.outline[0].scale(2.0))).norm() < 1e-9);
        // The same points in the new units give the same surface back.
        let doubled: Vec<SurfacePoint> = points
            .iter()
            .map(|point| SurfacePoint {
                position: point.position.scale(2.0),
                settled: true,
                part: 0,
            })
            .collect();
        surfaces.look(&doubled, &UP, &eye(), 2.0 * SCALE, 2);
        assert_eq!(surfaces.all().len(), 1);
        assert_eq!(surfaces.all()[0].id, before.id);
        assert_eq!(surfaces.all()[0].points, before.points);
    }

    #[test]
    fn a_place_mapped_several_times_counts_once() {
        // Four places, each mapped three times over (a corner lost and
        // picked up again is mapped again), a hair apart: twelve points
        // that lie in a plane as any four places nearly do.
        let mut points = Vec::new();
        for (x, z) in [(0.0, 2.0), (0.4, 2.1), (0.1, 2.5), (0.5, 2.6)] {
            for again in 0..3 {
                points.push(SurfacePoint {
                    position: Vec3::new(x + 0.004 * again as f64, 1.1, z - 0.003 * again as f64),
                    settled: again > 0,
                    part: 0,
                });
            }
        }
        // Counted once each, they are four points, and no surface. The
        // well-placed one of each place is the one kept.
        let once = each_place_once(&points, SCALE);
        assert_eq!(once.len(), 4);
        assert!(once.iter().all(|point| point.settled));
        assert!(looked(&once).all().is_empty());
        // Points that are apart stay apart.
        let lattice: Vec<SurfacePoint> = (0..60)
            .map(|i| settled(0.1 * (i % 10) as f64, 1.1, 2.0 + 0.1 * (i / 10) as f64))
            .collect();
        assert_eq!(each_place_once(&lattice, SCALE).len(), 60);
    }

    #[test]
    fn the_outline_runs_round_the_points() {
        let square = vec![
            (0.0, 0.0),
            (1.0, 0.0),
            (1.0, 1.0),
            (0.0, 1.0),
            (0.5, 0.5),
            (0.2, 0.7),
        ];
        let hull = hull_of(square);
        assert_eq!(hull.len(), 4);
        assert!((area_of(&hull) - 1.0).abs() < 1e-12);
        assert_eq!(outside_by(&hull, (0.5, 0.5)), 0.0);
        assert!((outside_by(&hull, (1.5, 0.5)) - 0.5).abs() < 1e-12);
        assert!((outside_by(&hull, (2.0, 2.0)) - 2f64.sqrt()).abs() < 1e-12);
    }
}
