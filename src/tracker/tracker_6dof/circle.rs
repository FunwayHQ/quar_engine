//! Coming full circle: a walk round a thing ends where it began, and the
//! tracker is to know it.
//!
//! On a walk round something the map hangs together all the way: each point
//! is placed from a pose that rests on the points before it, and whatever
//! goes wrong on the way (a few hundredths of a degree a second, a
//! millimetre a step) stays in it. After a whole round the camera looks
//! again at what it saw at the beginning, and the map has two of
//! everything, a little apart. What was mapped first is right, for what was
//! placed then hangs on it.
//!
//! The other searches do not see this. `find_lost_map_points` asks each
//! followed point by itself which lost point it might be, and on a cloth of
//! equal squares, a tiled floor or a shelf of books each has many answers.
//! `look_for_the_map_elsewhere` is for a pose that is far out, and leaves
//! what lies near to the first. Here all the points of long ago that should
//! be in view are asked together: each is looked for among the corners
//! round about where it is expected, with every one that looks like it kept,
//! and then the one small step and turn of the camera is found that explains
//! most of them. The turn is about the vertical only: that is how a held
//! orientation drifts, gravity seeing to the rest.
//!
//! What was mapped since then is made a part of the map of its own, and
//! joined to the older part at the pose found (`join_parts`): the correction
//! is spread along the walk.

use super::mapping::{
    CornerSquares, LEAST_TRUST, MAP_FIT_PX, MAP_POINT_MIN_DEPTH, WELL_PLACED_PARALLAX,
};
use super::*;
use crate::features::KeyPoint;
use crate::tracker::essential_pure::rotation_from_vector;
use crate::tracker::linalg::solve_linear;

/// A point mapped since is the same as an older one where both are followed
/// within so many pixels of each other.
const SAME_CORNER_PX: f32 = 4.0;

/// Such a pair tells how large the older part has the scene to about this
/// much; a walk's size usually slips by `SIZE_SLIP` in a round; and a pair
/// that says more than `SIZE_MOST` is no pair.
const SIZE_BY_A_PAIR: f64 = 0.02;
const SIZE_SLIP: f64 = 0.04;
const SIZE_MOST: f64 = 0.15;

/// The beginning is looked for this often (frames), and after each look that
/// finds nothing half as often, down to `CIRCLE_LONGEST`.
pub(super) const CIRCLE_INTERVAL: u32 = 15;
pub(super) const CIRCLE_LONGEST: u32 = 60;

/// A point out of view for this many frames (15 seconds at thirty a second)
/// belongs to an earlier part of the walk.
pub(super) const LONG_AGO: u32 = 450;

/// It can be known again only from about the side it was mapped from (the
/// cosine of 35 degrees): on a table, from much higher up or lower down, it
/// looks drawn out or pressed together.
const SAME_SIDE: f64 = 0.82;

/// So many points are asked at most, those seen from the likest side first,
/// and no fewer than `LEAST_ASKED` are worth asking.
const MOST_ASKED: usize = 160;
const LEAST_ASKED: usize = 24;

/// A point is looked for within this fraction of the frame's longer side of
/// where it is expected...
const CIRCLE_REACH: f64 = 0.05;

/// ...at corners that look this much like it (a correlation), the likest
/// few of them kept.
const ALIKE: f64 = 0.8;
const MOST_FINDS: usize = 5;

/// So many steps are tried, each worked out from two points and one find of
/// each, and a find is explained by a step that puts it within so many
/// pixels of where it is.
const TRIES: usize = 600;
const EXPLAINED_PX: f64 = 2.5;

/// The two points a step is worked out from lie at least this far apart in
/// the picture (normalised: a tenth of the picture's width).
const APART: f64 = 0.12;

/// No walk drifts further than this in a round: a step of more than this
/// share of the scene's distance, or a turn of more than this (radians, 5
/// degrees), is a mistake.
const MOST_STEP: f64 = 0.12;
const MOST_TURN: f64 = 0.09;

/// The step found has to be explained by at least so many points, and to
/// count for at least `LEAST_COUNT` with a point that has several finds
/// counting for a share of one, for `CLEAR_OF_ANOTHER` times as much as any
/// step that would have the points somewhere else (`ANOTHER_PX`), and for
/// `CLEAR_OF_NONE` times as much as no step at all.
const LEAST_AGREEING: usize = 14;
const LEAST_COUNT: f64 = 8.0;
const CLEAR_OF_ANOTHER: f64 = 1.5;
const ANOTHER_PX: f64 = 5.0;
const CLEAR_OF_NONE: f64 = 2.5;

/// The map is moved only for a step that shifts the typical point by at
/// least this many pixels (at 640 along the longer side). One of two or
/// three is no more than the finds themselves may be out: the points found
/// are followed again then, and pull on the pose with the others.
const WORTH_MOVING_PX: f64 = 4.0;

/// How closely the orientation is held to the one found while the camera's
/// place is fitted (radians).
const FOUND_ROTATION_SIGMA: f64 = 0.004;

/// A small step of the camera (its right, down and ahead) and its turn
/// about the vertical.
type Step = [f64; 4];

/// A point of long ago that is looked for.
struct Old {
    id: u32,
    /// Where it is expected (normalised), and how far ahead.
    at: (f64, f64),
    far: f64,
    /// How a small step and turn of the camera shift it across and down in
    /// the picture (normalised), to the first order.
    across: Step,
    down: Step,
    /// The corners that look like it: how far each is from where the point
    /// is expected (normalised), and where it is (pixels).
    finds: Vec<Find>,
}

#[derive(Clone, Copy)]
struct Find {
    off: (f64, f64),
    at: (i64, i64),
}

fn along(row: &Step, step: &Step) -> f64 {
    row.iter().zip(step).map(|(a, b)| a * b).sum()
}

impl Old {
    /// A point seen at `p` (camera axes), with `up` the vertical there.
    fn new(id: u32, p: &Vec3, up: &Vec3, finds: Vec<Find>) -> Self {
        // A camera that steps by `s` and turns by `a` about `up` has the
        // point at `p - s - a (up x p)`.
        let swing = up.cross(p);
        let (u, v, z) = (p.x / p.z, p.y / p.z, p.z);
        Self {
            id,
            at: (u, v),
            far: z,
            across: [-1.0 / z, 0.0, u / z, -(swing.x - u * swing.z) / z],
            down: [0.0, -1.0 / z, v / z, -(swing.y - v * swing.z) / z],
            finds,
        }
    }

    /// Where the step would have it, from where it is expected.
    fn shift(&self, step: &Step) -> (f64, f64) {
        (along(&self.across, step), along(&self.down, step))
    }

    /// The find that the step explains best, if it explains one.
    fn explained(&self, step: &Step, within: f64) -> Option<Find> {
        let (dx, dy) = self.shift(step);
        self.finds
            .iter()
            .map(|find| ((find.off.0 - dx).hypot(find.off.1 - dy), *find))
            .filter(|(out, _)| *out <= within)
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|(_, find)| find)
    }

    /// One that has a single find says more than one that has five.
    fn counts(&self) -> f64 {
        1.0 / self.finds.len() as f64
    }
}

pub(super) fn middle(mut values: Vec<f64>) -> f64 {
    order::middle_of(&mut values).unwrap_or(0.0)
}

/// What the points of long ago say together.
struct Agreed {
    step: Step,
    /// How far it shifts the typical point (normalised).
    shift: f64,
}

/// The one small step and turn of the camera that explains most of the
/// finds, if one does clearly (`pixel`: a pixel, normalised).
fn agree_on_a_step(old: &[Old], pixel: f64, seed: u64) -> Option<Agreed> {
    let within = EXPLAINED_PX * pixel;
    let far = middle(old.iter().map(|point| point.far).collect());
    let count = |step: &Step| -> f64 {
        old.iter()
            .filter(|point| point.explained(step, within).is_some())
            .map(Old::counts)
            .sum()
    };
    let mut state = seed ^ 0x9E37_79B9_7F4A_7C15;
    let mut next = |most: usize| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        ((state >> 33) as usize) % most
    };
    let mut tried: Vec<(f64, Step)> = Vec::new();
    for _ in 0..TRIES {
        let (a, b) = (&old[next(old.len())], &old[next(old.len())]);
        if (a.at.0 - b.at.0).hypot(a.at.1 - b.at.1) < APART {
            continue;
        }
        let (f, g) = (
            a.finds[next(a.finds.len())].off,
            b.finds[next(b.finds.len())].off,
        );
        let rows = [a.across, a.down, b.across, b.down];
        let Some(step) = solve_linear(&rows, &[f.0, f.1, g.0, g.1]) else {
            continue;
        };
        let moved = Vec3::new(step[0], step[1], step[2]).norm();
        // (Not a number is no step either.)
        if moved < MOST_STEP * far && step[3].abs() < MOST_TURN {
            tried.push((count(&step), step));
        }
    }
    let (_, mut step) = *tried.iter().max_by(|a, b| a.0.total_cmp(&b.0))?;

    // Fitted to every find it explains, a few times over.
    for _ in 0..4 {
        let held = [MOST_STEP * far, MOST_STEP * far, MOST_STEP * far, MOST_TURN];
        let mut sums = [[0.0f64; 4]; 4];
        let mut right = [0.0f64; 4];
        for (k, sigma) in held.iter().enumerate() {
            sums[k][k] = 1.0 / (sigma * sigma);
        }
        for point in old {
            let Some(find) = point.explained(&step, within) else {
                continue;
            };
            let trust = point.counts() / (pixel * pixel);
            for (row, off) in [(&point.across, find.off.0), (&point.down, find.off.1)] {
                for i in 0..4 {
                    right[i] += trust * row[i] * off;
                    for j in 0..4 {
                        sums[i][j] += trust * row[i] * row[j];
                    }
                }
            }
        }
        step = solve_linear(&sums, &right)?;
    }

    let apart = |a: &Step, b: &Step| {
        middle(
            old.iter()
                .map(|point| {
                    let (a, b) = (point.shift(a), point.shift(b));
                    (a.0 - b.0).hypot(a.1 - b.1)
                })
                .collect(),
        )
    };
    let agreeing = old
        .iter()
        .filter(|point| point.explained(&step, within).is_some())
        .count();
    let counts = count(&step);
    if agreeing < LEAST_AGREEING
        || counts < LEAST_COUNT
        || counts < CLEAR_OF_NONE * count(&[0.0; 4])
        || tried.iter().any(|(other, elsewhere)| {
            counts < CLEAR_OF_ANOTHER * other && apart(elsewhere, &step) > ANOTHER_PX * pixel
        })
    {
        return None;
    }
    Some(Agreed {
        shift: apart(&step, &[0.0; 4]),
        step,
    })
}

impl Tracker6DoF {
    /// Look for what was mapped long ago and should be in view again, all of
    /// it together, and where it says that the pose has drifted since, take
    /// the drift out.
    ///
    /// Returns `None` if there was too little to look for, and otherwise
    /// whether the pose was put right.
    pub(super) fn come_full_circle(
        &mut self,
        gray: &GrayImage,
        corners: &mut Option<Vec<KeyPoint>>,
        tracks: &mut Vec<Track>,
    ) -> Option<bool> {
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let to_camera = rotation.transpose();
        let right = rotation.mul_vec(&Vec3::new(1.0, 0.0, 0.0));
        let centre = pose_position(&self.current_pose);
        let (w, h) = (gray.width as usize, gray.height as usize);
        let nearest = MAP_POINT_MIN_DEPTH * self.scale as f64;

        // The points of long ago that should be in view, seen from about the
        // side they were mapped from: how alike the sides are, which point,
        // where it is from the camera, how it should look.
        let mut asked: Vec<(f64, u32, Vec3, f64, f64)> = Vec::new();
        for (id, point) in self.map.iter() {
            let Some(looks) = point.looks.as_ref().filter(|_| !point.tracked) else {
                continue;
            };
            if point.island != self.island
                || self.frame_count.saturating_sub(point.last_seen) < LONG_AGO
            {
                continue;
            }
            let towards = point.position.sub(&centre);
            let p = to_camera.mul_vec(&towards);
            if p.z < nearest {
                continue;
            }
            let (x, y) = self.in_pixels(&p);
            if x < 0.0 || y < 0.0 || x >= w as f64 || y >= h as f64 {
                continue;
            }
            let away = towards.norm();
            let way = towards.scale(1.0 / away);
            let side = way.dot(&looks.way);
            if side < SAME_SIDE {
                continue;
            }
            let turn = turned_about(&way, &looks.right, &right);
            asked.push((side, id, p, looks.from / away, turn));
        }
        if asked.len() < LEAST_ASKED {
            return None;
        }
        if asked.len() > MOST_ASKED {
            let mut sides: Vec<f64> = asked.iter().map(|point| point.0).collect();
            order::sort(&mut sides);
            let bar = sides[sides.len() - MOST_ASKED];
            asked.retain(|point| point.0 >= bar);
        }

        // Each of them among the corners round about.
        let squares = CornerSquares::new(self.corners_of(gray, corners), w, h);
        let up = self.up_in_the_camera();
        let old: Vec<Old> = asked
            .iter()
            .filter_map(|(_, id, p, size, turn)| {
                let looks = self.map.get(*id)?.looks.as_ref()?.as_seen(*size, *turn)?;
                let finds = self.finds_of(&looks, p, gray, &squares);
                (!finds.is_empty()).then(|| Old::new(*id, p, &up, finds))
            })
            .collect();
        if old.len() < LEAST_ASKED {
            return Some(false);
        }
        let pixel = 1.0 / self.camera.fx;
        let Some(agreed) = agree_on_a_step(&old, pixel, self.frame_count as u64) else {
            return Some(false);
        };

        // Where the camera stands, fitted to the points that agree.
        let step = agreed.step;
        let turned = rotation.mul(&rotation_from_vector(&up.scale(step[3])));
        let stepped = centre.add(&rotation.mul_vec(&Vec3::new(step[0], step[1], step[2])));
        let agreeing: Vec<(&Old, Find)> = old
            .iter()
            .filter_map(|point| Some((point, point.explained(&step, EXPLAINED_PX * pixel)?)))
            .collect();
        let (mut world, mut seen, mut trust) = (Vec::new(), Vec::new(), Vec::new());
        for (point, find) in &agreeing {
            let mapped = self.map.get(point.id)?;
            world.push(mapped.position);
            trust.push((mapped.opened / WELL_PLACED_PARALLAX).clamp(LEAST_TRUST, 1.0));
            seen.push(
                self.camera
                    .normalize_point(find.at.0 as f64, find.at.1 as f64),
            );
        }
        let Some(fit) = pose_from_map(
            &world,
            &seen,
            Some(&trust),
            &turned,
            &stepped,
            Some(&RotationPrior {
                rotation: turned,
                sigma: FOUND_ROTATION_SIGMA,
            }),
            pixel,
            MAP_FIT_PX * pixel,
        )
        .filter(|fit| fit.fitting >= LEAST_AGREEING) else {
            return Some(false);
        };
        let found: Vec<(u32, i64, i64)> = agreeing
            .iter()
            .zip(&fit.fits)
            .filter(|(_, fits)| **fits)
            .map(|((point, find), _)| (point.id, find.at.0, find.at.1))
            .collect();
        if agreed.shift < WORTH_MOVING_PX * pixel * w.max(h) as f64 / 640.0 {
            self.take_up(found, tracks);
            return Some(false);
        }

        Some(self.close_the_circle(tracks, found, fit, self.island))
    }

    /// The camera stands at `fit` by the points `found` of long ago (which, and
    /// at which corner): what was mapped since the last of them left the view
    /// is laid out anew between there and here.
    pub(super) fn close_the_circle(
        &mut self,
        tracks: &mut Vec<Track>,
        found: Vec<(u32, i64, i64)>,
        fit: MapFit,
        part: u32,
    ) -> bool {
        let pixel = 1.0 / self.camera.fx;
        let (rotation, centre) = (
            quaternion_to_mat3(&self.current_pose.rotation),
            pose_position(&self.current_pose),
        );
        // What was mapped since the last of them left the view becomes a
        // part of its own, and the tracker stands on it.
        let last_seen = |(id, ..): &(u32, i64, i64)| self.map.get(*id).map(|p| p.last_seen);
        let Some(since) = found.iter().filter_map(last_seen).max() else {
            return false;
        };
        let older = if part == self.island {
            let Some(older) = self.part_from(since) else {
                return false;
            };
            older
        } else {
            part
        };
        // A followed point that some other search had taken for one of the
        // older ones, and that is not where the pose found has it, is not
        // that one.
        let back = fit.rotation.transpose();
        for track in tracks.iter_mut() {
            let Some(id) = track.map_point else {
                continue;
            };
            let Some(point) = self.map.get_mut(id).filter(|p| p.island == older) else {
                continue;
            };
            let p = back.mul_vec(&point.position.sub(&fit.centre));
            let at = self
                .camera
                .normalize_point(track.point.x as f64, track.point.y as f64);
            if p.z > 0.0 && (p.x / p.z - at.x).hypot(p.y / p.z - at.y) <= MAP_FIT_PX * pixel {
                continue;
            }
            point.tracked = false;
            if let Some((of, unseen_since, _)) = track.returned {
                if of == id {
                    // (It is as long unseen as it was.)
                    point.last_seen = unseen_since;
                }
            }
            track.map_point = None;
            track.map_misses = 0;
            track.forget_sightings();
            track.placed_at = 0.0;
            track.returned = None;
        }
        self.take_up(found, tracks);
        let which: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| {
                track
                    .map_point
                    .and_then(|id| self.map.get(id))
                    .is_some_and(|point| point.island == older)
            })
            .map(|(index, _)| index)
            .collect();
        let fit = MapFit {
            fits: vec![true; which.len()],
            ..fit
        };
        // One camera's size slips on a walk, by several hundredths in a round:
        // left as it was, the tracker would stand right and walk on at a size
        // that is no longer that of what it stands among, and what was put
        // right would slide away again at every step.
        let size = self.size_of_the_beginning(tracks, older, &(rotation, centre), &fit);
        self.join_parts(tracks, older, &which, fit, size)
    }

    /// How many times larger the older part of the map has the scene than what
    /// was mapped since. Where a point of the older part was found, the same
    /// corner has usually been mapped anew: how far it lies by the pose found,
    /// against how far by the new point from the pose so far (`own`). A pair
    /// is out by two or three hundredths, so the middle one of them is believed
    /// the more, the more there are. (By the points round about instead, as
    /// `size_of_another_part` has it, a thing standing on a table made it 1.04
    /// where 0.96 was true: they lie on another surface.)
    fn size_of_the_beginning(
        &self,
        tracks: &[Track],
        older: u32,
        own: &(Mat3, Vec3),
        found: &MapFit,
    ) -> f64 {
        let ahead = |rotation: &Mat3, centre: &Vec3, position: &Vec3| {
            rotation.transpose().mul_vec(&position.sub(centre)).z
        };
        let on = |track: &Track, island: u32| {
            let point = self.map.get(track.map_point?)?;
            (point.island == island).then_some(point.position)
        };
        let mut sizes: Vec<f64> = Vec::new();
        for track in tracks {
            let Some(theirs) = on(track, older) else {
                continue;
            };
            let apart = |other: &Track| {
                (other.point.x - track.point.x).hypot(other.point.y - track.point.y)
            };
            let ours = tracks
                .iter()
                .filter(|other| apart(other) <= SAME_CORNER_PX)
                .filter_map(|other| Some((apart(other), on(other, self.island)?)))
                .min_by(|a, b| a.0.total_cmp(&b.0));
            if let Some((_, ours)) = ours {
                let size =
                    ahead(&found.rotation, &found.centre, &theirs) / ahead(&own.0, &own.1, &ours);
                if (size - 1.0).abs() < SIZE_MOST {
                    sizes.push(size);
                }
            }
        }
        if sizes.is_empty() {
            return 1.0;
        }
        let (slip, out_by) = (
            SIZE_SLIP.powi(2),
            SIZE_BY_A_PAIR.powi(2) / sizes.len() as f64,
        );
        1.0 + (middle(sizes) - 1.0) * slip / (slip + out_by)
    }

    /// Where the camera sees a point at `p` (its own axes), in pixels.
    fn in_pixels(&self, p: &Vec3) -> (f64, f64) {
        (
            self.camera.fx * p.x / p.z + self.camera.cx,
            self.camera.fy * p.y / p.z + self.camera.cy,
        )
    }

    /// The corners that look like `looks`, round about where a point at `p`
    /// (camera axes) is expected: the likest few, no two of them the same.
    fn finds_of(
        &self,
        looks: &Patch,
        p: &Vec3,
        gray: &GrayImage,
        squares: &CornerSquares,
    ) -> Vec<Find> {
        let (w, h) = (gray.width as usize, gray.height as usize);
        let (x, y) = self.in_pixels(p);
        let reach = (CIRCLE_REACH * w.max(h) as f64) as i64;
        let mut alike: Vec<(f64, i64, i64)> = Vec::new();
        for (cx, cy) in squares.near(x.round() as i64, y.round() as i64, reach) {
            let there = |dx, dy| looks.likeness(&gray.data, w, h, cx + dx, cy + dy);
            // Where the corner is, and only if that is promising, a pixel
            // around it as well.
            let Some(value) = there(0, 0).filter(|value| *value >= ALIKE - 0.25) else {
                continue;
            };
            let mut best = (value, cx, cy);
            for dy in -1..=1 {
                for dx in -1..=1 {
                    if let Some(value) = there(dx, dy).filter(|value| *value > best.0) {
                        best = (value, cx + dx, cy + dy);
                    }
                }
            }
            if best.0 >= ALIKE {
                alike.push(best);
            }
        }
        let mut finds: Vec<Find> = Vec::new();
        while finds.len() < MOST_FINDS {
            let Some(&(_, cx, cy)) = alike.iter().max_by(|a, b| a.0.total_cmp(&b.0)) else {
                break;
            };
            alike.retain(|(_, x, y)| (x - cx).abs() > 4 || (y - cy).abs() > 4);
            finds.push(Find {
                off: (
                    (cx as f64 - x) / self.camera.fx,
                    (cy as f64 - y) / self.camera.fy,
                ),
                at: (cx, cy),
            });
        }
        finds
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PIXEL: f64 = 1.0 / 490.0;

    /// Points on a table and on the wall behind it, each found where the
    /// camera's drift `step` has it, give or take half a pixel, and among
    /// `others` corners that look the same, a square of a cloth away.
    fn drifted(step: &Step, others: usize) -> Vec<Old> {
        let up = Vec3::new(0.0, -0.83, -0.56);
        (0..60)
            .map(|i| {
                let (u, v) = (
                    -0.4 + 0.8 * ((i * 37) % 60) as f64 / 60.0,
                    -0.55 + 1.1 * ((i * 23) % 60) as f64 / 60.0,
                );
                let far = if i % 4 == 0 { 2.4 } else { 0.8 - 0.3 * v };
                let p = Vec3::new(u * far, v * far, far);
                let mut point = Old::new(i, &p, &up, Vec::new());
                let (dx, dy) = point.shift(step);
                let give = 0.5 * PIXEL * if i % 2 == 0 { 1.0 } else { -1.0 };
                let square = 24.0 * PIXEL;
                point.finds = (0..=others)
                    .map(|k| Find {
                        off: (
                            dx + give + square * k as f64 * if i % 3 == 0 { 1.0 } else { -1.0 },
                            dy - give + square * ((i as usize + k) % 3) as f64 * k.min(1) as f64,
                        ),
                        at: (i as i64, k as i64),
                    })
                    .collect();
                point
            })
            .collect()
    }

    #[test]
    fn a_small_step_and_turn_is_told_among_points_that_look_alike() {
        let step = [0.029, 0.008, -0.03, 0.036];
        for others in [0, 1, 3] {
            let agreed = agree_on_a_step(&drifted(&step, others), PIXEL, 7).expect("no step");
            for k in 0..3 {
                assert!(
                    (agreed.step[k] - step[k]).abs() < 0.004,
                    "{:?}",
                    agreed.step
                );
            }
            assert!((agreed.step[3] - step[3]).abs() < 0.004);
            assert!(agreed.shift > WORTH_MOVING_PX * PIXEL);
        }
    }

    #[test]
    fn finds_that_do_not_agree_say_nothing() {
        let mut old = drifted(&[0.0; 4], 1);
        for (i, find) in old
            .iter_mut()
            .flat_map(|point| point.finds.iter_mut())
            .enumerate()
        {
            find.off = (
                (((i * 7919) % 61) as f64 - 30.0) * PIXEL,
                (((i * 104_729) % 59) as f64 - 29.0) * PIXEL,
            );
        }
        assert!(agree_on_a_step(&old, PIXEL, 7).is_none());
    }

    #[test]
    fn a_map_that_holds_is_left_alone() {
        // Where the points are where they are expected, no step explains
        // more of them than none does.
        assert!(agree_on_a_step(&drifted(&[0.0; 4], 1), PIXEL, 7).is_none());
    }
}
