//! Finding the tracker's place in its map again from the picture alone.
//!
//! After the picture has been lost (a hand over the lens, a phone put down
//! and picked up somewhere else) the pose goes on from wherever it was,
//! and the camera may by now be anywhere. The other searches for the map
//! (`find_lost_map_points`, `look_for_the_map_elsewhere`) look for mapped
//! points about where the pose expects them, and find nothing when the pose
//! is far out. Here every strong corner of the picture is compared with
//! every lost point of the map by its description (`describe`), which does
//! not depend on where the camera is. Three points recognised are enough to
//! say where the camera stands, and among all the recognised ones, many of
//! them wrong, the pose most of them agree on is found
//! (`pnp::pose_from_points`). With the gyroscope in use, that pose must be
//! turned as the gyroscope has it, and is fitted again with its orientation
//! held there, as every pose from the map is. That pose is then tried out as the elsewhere
//! search tries out its own: every lost point of that part of the map that
//! it puts in view is looked for about where it would be seen, drawn as it
//! would look from there. If enough are found, the tracker takes them up
//! and stands on that part of the map with the pose found.

use super::circle::{middle, LONG_AGO};
use super::mapping::{
    most_first, CornerSquares, ELSEWHERE_CORNERS, ELSEWHERE_CORNER_CELL, ELSEWHERE_SHARE,
    ELSEWHERE_WINDOW_PX, LEAST_TRUST, MAP_POINTS_TO_START, MAP_POINT_MIN_DEPTH,
    MAP_SPREAD_FOR_POSE, WELL_PLACED_PARALLAX,
};
use super::*;
use crate::features::{strongest_first, KeyPoint};
use crate::tracker::describe::{upright_turn, Described, Describer};
use crate::tracker::pnp::{pose_from_points, pose_held_level};

/// While the pose may be far from the map, the picture is compared with the
/// map every this many frames at first, and after each try that finds
/// nothing half as often, down to every `RELOCALIZE_LONGEST` (a try costs
/// about 10 ms on a laptop, natively).
pub(super) const RELOCALIZE_INTERVAL: u32 = 3;
pub(super) const RELOCALIZE_LONGEST: u32 = 24;

/// At most this many lost points are compared with the picture in one try:
/// half of them those seen last, the other half taken in turn from the
/// rest, so that a large map is gone through in a few tries.
const RELOCALIZE_MOST: usize = 400;

/// A corner of the picture and a map point are taken for the same piece of
/// the world when their descriptions differ in at most this many of their
/// 256 bits (two sightings of one point from about the same side differ in
/// 15 to 40; different points in 90 or so, and one in twenty in under 55)...
const RECOGNISED_WITHIN: u32 = 50;

/// ...and the likest point elsewhere differs from the corner by clearly
/// more: the likest by no more than this share of it.
const CLEARLY_LIKER: f64 = 0.8;

/// Map points closer together than this share of the scene distance are
/// one place mapped twice, and either may be the one recognised.
const SAME_PLACE: f64 = 0.03;

/// How far, in pixels, a recognised point may be seen from where a pose
/// puts it and still count as agreeing with that pose.
const RECOGNISED_FIT_PX: f64 = 4.0;

/// At least this many recognised points must agree on the pose.
const AGREEING: usize = 10;

/// With the gyroscope in use, the orientation is known through the loss: a
/// pose turned further than this from it (radians, 3 degrees) is wrong.
const GYRO_AGREES_WITHIN: f64 = 0.052;

/// A point of the map recognised in the picture: which, on which part of the
/// map, where that has it, and where it is seen (pixels).
struct Recognised {
    id: u32,
    island: u32,
    position: Vec3,
    at: (f64, f64),
}

/// What was mapped long ago is looked for in the whole picture this often at
/// first, and after looks that know nothing again down to this often (frames).
pub(super) const HOME_INTERVAL: u32 = 20;
pub(super) const HOME_LONGEST: u32 = 80;
/// Only by what was seen looking about the same way (the cosine of 60
/// degrees): from the other side nothing is known again.
const SAME_WAY: f64 = 0.5;
/// Coming back from afar the heading may have drifted by this much (radians;
/// gravity sees to the rest of the turn), and so few recognised points have to
/// agree: many more are looked for from there.
const MOST_HEADING: f64 = 0.35;
const AGREE: usize = 6;
/// Ways to try from two of the recognised points.
const HOME_TRIES: usize = 600;
/// How closely the orientation is held to the one found while the place is
/// fitted (radians).
const FOUND_ROTATION_SIGMA: f64 = 0.004;
/// From there so many times as many points have to be found as from where the
/// tracker takes itself to be (one in three was found from a place 9 cm off
/// that a few alike corners agreed on); and they have to be so far from where
/// they are expected (pixels of a picture 640 wide).
const CLEAR_OF_HERE: usize = 2;
const FAR_PX: f64 = 12.0;
/// And no further from there than it may have gone off since (`off_since`),
/// and this much (m; without metres, typical distances of the scene). Along a
/// hall of like columns, two minutes on, 7 to 11 of 41 recognised points
/// agreed on a place 6 m off, and 50 more were found from there.
const OFF_AT_ONCE: f64 = 0.5;

impl Tracker6DoF {
    /// Look for what was mapped long ago in the whole picture, wherever it is
    /// expected: a long walk may have drifted further than `come_full_circle`
    /// looks. Returns `None` if there is too little to be known by, and
    /// otherwise whether the pose was put right.
    pub(super) fn come_back_from_afar(
        &mut self,
        gray: &GrayImage,
        corners: &mut Option<Vec<KeyPoint>>,
        tracks: &mut Vec<Track>,
    ) -> Option<bool> {
        // Those first that were last seen from the nearest: a walk drifts by a
        // small share of its length.
        let centre = pose_position(&self.current_pose);
        let rotation = quaternion_to_mat3(&self.current_pose.rotation);
        let ahead = rotation.mul_vec(&Vec3::new(0.0, 0.0, 1.0));
        let mut near: Vec<(f64, (u32, u32, Vec3, u32))> = Vec::new();
        for (id, point) in self.map.iter() {
            let Some(looks) = point.looks.as_ref().filter(|_| !point.tracked) else {
                continue;
            };
            if point.described.is_some()
                && Some(point.island) != self.left_in_the_turn
                && self.frame_count.saturating_sub(point.last_seen) >= LONG_AGO
                && looks.way.dot(&ahead) > SAME_WAY
            {
                let from = point.position.sub(&looks.way.scale(looks.from));
                near.push((
                    from.sub(&centre).norm(),
                    (id, point.island, point.position, point.last_seen),
                ));
            }
        }
        order::sort_by(&mut near, |&(away, _)| away);
        near.truncate(RELOCALIZE_MOST);
        let old: Vec<(u32, u32, Vec3, u32)> = near.into_iter().map(|(_, old)| old).collect();
        if old.len() < AGREEING {
            return None;
        }
        let parts: Vec<(u32, u32)> = old.iter().map(|&(id, part, ..)| (id, part)).collect();
        let mut recognised = self.recognise(gray, corners, old)?;
        // The part of the map that most of them are on.
        let mut by_part: Vec<(u32, usize)> = Vec::new();
        for known in &recognised {
            match by_part.iter_mut().find(|(part, _)| *part == known.island) {
                Some(part) => part.1 += 1,
                None => by_part.push((known.island, 1)),
            }
        }
        most_first(&mut by_part);
        let Some(&(part, _)) = by_part.first() else {
            return Some(false);
        };
        recognised.retain(|known| known.island == part);
        let ids: Vec<u32> = parts
            .iter()
            .filter(|(_, p)| *p == part)
            .map(|&(id, _)| id)
            .collect();
        if recognised.len() < AGREE {
            return Some(false);
        }
        let (mut seen, mut world, mut trust) = (Vec::new(), Vec::new(), Vec::new());
        for known in &recognised {
            seen.push(self.camera.normalize_point(known.at.0, known.at.1));
            world.push(known.position);
            let opened = self.map.get(known.id).map_or(0.0, |point| point.opened);
            trust.push((opened / WELL_PLACED_PARALLAX).clamp(LEAST_TRUST, 1.0));
        }
        let threshold = RECOGNISED_FIT_PX / self.camera.fx;
        // Gravity holds the orientation but for the heading.
        let up = rotation.mul_vec(&self.up_in_the_camera());
        let seed = self.frame_count as u64;
        let (heading, guess) =
            pose_held_level(&seen, &world, &rotation, &up, threshold, HOME_TRIES, seed)?;
        let (turned, place, agree) = (guess.rotation, guess.centre, guess.count);
        if agree < AGREE || heading.abs() > MOST_HEADING {
            return Some(false);
        }
        // (Those that do not agree would pull it away from there.)
        for (trust, agrees) in trust.iter_mut().zip(&guess.inliers) {
            if !agrees {
                *trust = 0.0;
            }
        }
        let Some(fit) = pose_from_map(
            &world,
            &seen,
            Some(&trust),
            &turned,
            &place,
            Some(&RotationPrior {
                rotation: turned,
                sigma: FOUND_ROTATION_SIGMA,
            }),
            MATCH_NOISE_PX / self.camera.fx,
            threshold,
        ) else {
            return Some(false);
        };
        if fit.fits.iter().filter(|fits| **fits).count() < AGREE {
            return Some(false);
        }
        let last_seen = |known: &Recognised| Some(f64::from(self.map.get(known.id)?.last_seen));
        let since = middle(recognised.iter().filter_map(last_seen).collect()) as u32;
        let metre = match self.metres.units() {
            Units::Metres => 1.0,
            _ => self.scale as f64,
        };
        let may_be = metre * (OFF_AT_ONCE + self.together.off_since(since));
        if fit.centre.sub(&centre).norm() > may_be {
            return Some(false);
        }
        let (w, h) = (gray.width as usize, gray.height as usize);
        let squares = CornerSquares::new(self.corners_of(gray, corners), w, h);
        let (found, in_view) = self.try_out(
            gray,
            &squares,
            ids.iter().copied(),
            &fit.rotation,
            &fit.centre,
        );
        if found.len() < MAP_POINTS_TO_START || found.len() * ELSEWHERE_SHARE < in_view {
            return Some(false);
        }
        // What lies near is for `come_full_circle`: it asks more points, and
        // moves nothing for a step that is hardly one.
        let off = |&(id, x, y): &(u32, i64, i64)| {
            let point = self.map.get(id)?.position;
            let expected = self.where_seen(&rotation, &centre, &point);
            Some(expected.map_or(f64::INFINITY, |at| (at.0 - x as f64).hypot(at.1 - y as f64)))
        };
        if middle(found.iter().filter_map(off).collect()) < FAR_PX * w.max(h) as f64 / 640.0 {
            return Some(false);
        }
        let (here, _) = self.try_out(gray, &squares, ids.into_iter(), &rotation, &centre);
        if found.len() < CLEAR_OF_HERE * here.len().max(MAP_POINTS_TO_START) {
            return Some(false);
        }
        Some(self.close_the_circle(tracks, found, fit, part))
    }

    /// Look for the tracker's place in its map from the picture alone, and
    /// if it is found, stand there: the points found are taken up by the
    /// followed points, the pose is set, and the tracker's own part of the
    /// map since it came adrift is carried over into the part found, if
    /// that is an older one.
    ///
    /// Returns `None` if no part of the map has enough points to be
    /// recognised by, and otherwise whether the place was found.
    pub(super) fn find_its_place_again(
        &mut self,
        gray: &GrayImage,
        corners: &mut Option<Vec<KeyPoint>>,
        tracks: &mut Vec<Track>,
    ) -> Option<bool> {
        // The points that can be recognised, of every part of the map but
        // the one begun since the pose came adrift: that one rests on the
        // pose as it is, and could only agree with it. Points of another
        // part that are followed already count too: taken up by a search
        // about where the pose expects them, they wait for a pose that
        // agrees with them, and the pose may be too far out to find it.
        let mut others: Vec<(u32, u32, Vec3, u32)> = Vec::new();
        let mut parts: Vec<(u32, usize)> = Vec::new();
        for (id, point) in self.map.iter() {
            if point.island == self.island
                || point.described.is_none()
                || Some(point.island) == self.left_in_the_turn
            {
                continue;
            }
            others.push((id, point.island, point.position, point.last_seen));
            match parts.iter_mut().find(|(island, _)| *island == point.island) {
                Some(part) => part.1 += 1,
                None => parts.push((point.island, 1)),
            }
        }
        if parts.iter().all(|&(_, count)| count < MAP_POINTS_TO_START) {
            return None;
        }
        let recognised = self.recognise(gray, corners, others)?;

        // The parts with most recognised points first; the first whose
        // points agree on a pose that stands up to trying out is taken.
        let mut by_part: Vec<(u32, usize)> = Vec::new();
        for known in &recognised {
            match by_part.iter_mut().find(|(part, _)| *part == known.island) {
                Some(part) => part.1 += 1,
                None => by_part.push((known.island, 1)),
            }
        }
        most_first(&mut by_part);
        let (w, h) = (gray.width as usize, gray.height as usize);
        let squares = CornerSquares::new(self.corners_of(gray, corners), w, h);
        let threshold = RECOGNISED_FIT_PX / self.camera.fx;
        let gyro_rotation = self.turned_since_that_part();
        for (part, count) in by_part {
            if count < MAP_POINTS_TO_START {
                break;
            }
            let mut seen = Vec::with_capacity(count);
            let mut world = Vec::with_capacity(count);
            let mut trust = Vec::with_capacity(count);
            for known in recognised.iter().filter(|known| known.island == part) {
                seen.push(self.camera.normalize_point(known.at.0, known.at.1));
                world.push(known.position);
                let opened = self.map.get(known.id).map_or(0.0, |point| point.opened);
                trust.push((opened / WELL_PLACED_PARALLAX).clamp(LEAST_TRUST, 1.0));
            }
            let seed = self.frame_count as u64 ^ ((part as u64) << 32);
            let Some(guess) = pose_from_points(&seen, &world, threshold, 0.999, 1000, seed) else {
                continue;
            };
            // The gyroscope kept the orientation through the loss: the pose
            // the points agree on must be turned as the gyroscope has it,
            // and is then fitted again with its orientation held there, as
            // every pose from the map is. On a wall seen from one side a
            // small turn and a small step look alike, and the points alone
            // trade one for the other: what was hung on that wall looks
            // right, and the next wall is out by as much.
            let (rotation, centre, fits) = match gyro_rotation {
                Some(gyro) => {
                    if rotation_vector(&gyro.transpose().mul(&guess.rotation)).norm()
                        > GYRO_AGREES_WITHIN
                    {
                        continue;
                    }
                    let prior = RotationPrior {
                        rotation: gyro,
                        sigma: GYRO_ROTATION_SIGMA,
                    };
                    let Some(fit) = pose_from_map(
                        &world,
                        &seen,
                        Some(&trust),
                        &gyro,
                        &guess.centre,
                        Some(&prior),
                        MATCH_NOISE_PX / self.camera.fx,
                        threshold,
                    ) else {
                        continue;
                    };
                    (fit.rotation, fit.centre, fit.fits)
                }
                None => (guess.rotation, guess.centre, guess.inliers),
            };
            let agreeing: Vec<Vec2> = seen
                .iter()
                .zip(&fits)
                .filter(|(_, agrees)| **agrees)
                .map(|(seen, _)| *seen)
                .collect();
            if agreeing.len() < AGREEING
                || !self.spread_over_the_frame(&agreeing, MAP_SPREAD_FOR_POSE)
            {
                continue;
            }
            // Tried out on every point of the part: a lost one is looked
            // for about where the pose puts it, and a followed one must be
            // followed about there.
            let ids: Vec<u32> = self
                .map
                .iter()
                .filter(|(_, point)| point.island == part && !point.tracked)
                .map(|(id, _)| id)
                .collect();
            let (found, mut in_view) =
                self.try_out(gray, &squares, ids.into_iter(), &rotation, &centre);
            let mut confirmed = 0;
            for track in tracks.iter() {
                let Some(point) = track
                    .map_point
                    .and_then(|id| self.map.get(id))
                    .filter(|point| point.island == part)
                else {
                    continue;
                };
                let Some((x, y)) = self.where_seen(&rotation, &centre, &point.position) else {
                    continue;
                };
                in_view += 1;
                if (x - track.point.x as f64).hypot(y - track.point.y as f64)
                    <= ELSEWHERE_WINDOW_PX as f64
                {
                    confirmed += 1;
                }
            }
            let agree = found.len() + confirmed;
            if agree < MAP_POINTS_TO_START || agree * ELSEWHERE_SHARE < in_view {
                continue;
            }

            self.stand_on(part, &rotation, &centre, tracks);
            self.take_up(found, tracks);
            // The pose rests on the points that came back now.
            for track in tracks.iter_mut() {
                track.returned = None;
            }
            return Some(true);
        }
        Some(false)
    }

    /// Compare the strongest corners of the picture with the points `others`
    /// of the map (which, on which part, where, when last seen) by their
    /// descriptions: each point that is recognised, and where. `None` where
    /// they cannot be compared.
    fn recognise(
        &mut self,
        gray: &GrayImage,
        corners: &mut Option<Vec<KeyPoint>>,
        mut others: Vec<(u32, u32, Vec3, u32)>,
    ) -> Option<Vec<Recognised>> {
        // Of a large map, the points seen last, and in turn some of the
        // others: each try costs in proportion to the points it compares.
        if others.len() > RELOCALIZE_MOST {
            order::sort_by(&mut others, |&(id, ..)| f64::from(id));
            order::sort_by(&mut others, |&(.., last_seen)| -f64::from(last_seen));
            let rest = others.split_off(RELOCALIZE_MOST / 2);
            let from = self.relocalize_turn % rest.len();
            others.extend(
                rest.iter()
                    .cycle()
                    .skip(from)
                    .take((RELOCALIZE_MOST / 2).min(rest.len())),
            );
            self.relocalize_turn = from + RELOCALIZE_MOST / 2;
        }
        let points: Vec<Described> = others
            .iter()
            .filter_map(|&(id, ..)| self.map.get(id))
            .filter_map(|point| point.described.as_deref().cloned())
            .collect();
        if points.len() != others.len() {
            return None;
        }

        // The strongest corners of the picture, described with the pattern
        // upright.
        let (w, h) = (gray.width as usize, gray.height as usize);
        let corners = self.corners_of(gray, corners);
        let mut strongest =
            non_maximum_suppression_grid(corners, gray.width, gray.height, ELSEWHERE_CORNER_CELL);
        strongest_first(&mut strongest);
        strongest.truncate(ELSEWHERE_CORNERS);
        let mut describer = Describer::new(&gray.data, w, h);
        let up = self.up_in_the_camera();
        let described: Vec<(f64, f64, Described)> = strongest
            .iter()
            .filter_map(|corner| {
                let (x, y) = (corner.x as f64, corner.y as f64);
                let turn = upright_turn(&up, &self.camera.normalize_point(x, y));
                describer.describe(x, y, turn).map(|d| (x, y, d))
            })
            .collect();

        // Each corner's likest lost point, where it is clearly likest: the
        // next likest that is not the same place must differ by clearly
        // more. And each point is recognised in one corner at most, the
        // likest.
        let same_place = SAME_PLACE * self.scale as f64;
        let mut recognised: Vec<(usize, usize, u32)> = Vec::new();
        for (corner, (_, _, description)) in described.iter().enumerate() {
            // The four likest, likest first: (bits, point).
            let mut likest = [(u32::MAX, usize::MAX); 4];
            for (index, point) in points.iter().enumerate() {
                let bits = description.unlike(point);
                if bits < likest[3].0 {
                    let mut at = 3;
                    while at > 0 && likest[at - 1].0 > bits {
                        likest[at] = likest[at - 1];
                        at -= 1;
                    }
                    likest[at] = (bits, index);
                }
            }
            let (bits, best) = likest[0];
            if bits > RECOGNISED_WITHIN {
                continue;
            }
            let elsewhere = likest[1..]
                .iter()
                .find(|(_, other)| {
                    *other == usize::MAX
                        || others[*other].2.sub(&others[best].2).norm() > same_place
                })
                .map_or(u32::MAX, |(bits, _)| *bits);
            if (bits as f64) > CLEARLY_LIKER * elsewhere as f64 {
                continue;
            }
            match recognised.iter_mut().find(|(_, point, _)| *point == best) {
                Some(entry) if entry.2 > bits => *entry = (corner, best, bits),
                Some(_) => {}
                None => recognised.push((corner, best, bits)),
            }
        }
        let known = |&(corner, point, _): &(usize, usize, u32)| Recognised {
            id: others[point].0,
            island: others[point].1,
            position: others[point].2,
            at: (described[corner].0, described[corner].1),
        };
        Some(recognised.iter().map(known).collect())
    }

    /// Where in the picture (pixels) the camera at `rotation`, `centre` sees
    /// `position`, if in the picture and in front of the camera.
    fn where_seen(&self, rotation: &Mat3, centre: &Vec3, position: &Vec3) -> Option<(f64, f64)> {
        let p = rotation.transpose().mul_vec(&position.sub(centre));
        if p.z < MAP_POINT_MIN_DEPTH * self.scale as f64 {
            return None;
        }
        let (x, y) = (
            self.camera.fx * p.x / p.z + self.camera.cx,
            self.camera.fy * p.y / p.z + self.camera.cy,
        );
        (x >= 0.0 && y >= 0.0 && x < self.camera.width as f64 && y < self.camera.height as f64)
            .then_some((x, y))
    }

    /// Stand on part `part` of the map at the pose found there (`rotation`,
    /// `centre`). Everything the tracker holds in its own reckoning (the
    /// part of the map begun since it came adrift, what was anchored on
    /// that, the keyframe, where followed points were first seen) moves by
    /// the step from the pose so far to the pose found, so that it tells the
    /// same story of the picture as before. That part of the map is carried
    /// over into the part found if that is the older; a younger part found
    /// is stood on as it is, and the tracker's own part left apart.
    fn stand_on(&mut self, part: u32, rotation: &Mat3, centre: &Vec3, tracks: &mut [Track]) {
        let here = (
            quaternion_to_mat3(&self.current_pose.rotation),
            pose_position(&self.current_pose),
        );
        let turn = rotation.mul(&here.0.transpose());
        let shift = centre.sub(&turn.mul_vec(&here.1));
        if part < self.island {
            self.map.carry_over(self.island, part, &turn, 1.0, &shift);
            self.carry_anchors(Some(self.island), part, &turn, 1.0, &shift);
        }
        self.island = part;
        self.metres.elsewhere(&turn, 1.0, REJOINED);

        let keyframe = (
            turn.mul(&quaternion_to_mat3(&self.keyframe_pose.rotation)),
            turn.mul_vec(&pose_position(&self.keyframe_pose))
                .add(&shift),
        );
        self.keyframe_pose.rotation = rotation_matrix_to_quaternion(&keyframe.0);
        self.keyframe_pose.translation = [
            keyframe.1.x as f32,
            keyframe.1.y as f32,
            keyframe.1.z as f32,
        ];
        for track in tracks.iter_mut() {
            for seen in track.sightings_mut() {
                seen.rotation = turn.mul(&seen.rotation);
                seen.centre = turn.mul_vec(&seen.centre).add(&shift);
            }
        }
        self.current_pose.rotation = rotation_matrix_to_quaternion(rotation);
        self.current_pose.translation = [centre.x as f32, centre.y as f32, centre.z as f32];
        // A leap that was being watched for, and the smoothing of what is
        // handed out, belong to the reckoning left behind.
        self.leap_seen = None;
        self.smoother.reset();
        self.relocalized = true;
        self.frame_report.relocalized = true;
    }
}
