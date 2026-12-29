//! The map: points of the scene whose place in the world has been worked out.
//!
//! A point enters the map when a track has been seen from two places far
//! enough apart for its two sight lines to cross at a definite spot. From
//! then on the camera's pose is found from where the mapped points appear
//! (`map_pose`), in one consistent scale, where before every keyframe set a
//! scale of its own.
//!
//! A map point outlives the track that made it. When the camera comes back
//! to a place it has seen, the points mapped there are looked for again by
//! their appearance, which is what pulls accumulated drift back out. The
//! camera seldom comes back to quite the same spot: seen from further off a
//! point's surroundings look smaller, and with the phone held another way
//! they are turned. So a point keeps a wider piece of the picture than it is
//! compared by, with how far away and which way up it was seen, and is drawn
//! again as it should look from where the camera is now (`Looks::as_seen`).

use super::describe::Described;
use super::linalg::{Mat3, Vec3};
use super::pose_graph::{Keyframe, Spread};
use crate::order;

/// Half the side of the square of picture a map point is recognised by.
const PATCH_RADIUS: usize = 5;
const PATCH_SIDE: usize = 2 * PATCH_RADIUS + 1;

/// Half the side of the wider square of picture kept with a map point, from
/// which the small one is drawn again for another distance: wide enough for
/// a camera up to 2.2 times further away than it was (what the small square
/// then shows was `WIDE_RADIUS` out from the point).
const WIDE_RADIUS: usize = 12;
const WIDE_SIDE: usize = 2 * WIDE_RADIUS + 1;

/// The keyframes remembered, for spreading a correction along the way the
/// camera walked (`pose_graph`): about five minutes of them at the usual
/// three a second. A walk longer than that is corrected in one piece. (The
/// oldest are let go a hundred at a time.)
const MOST_KEYFRAMES: usize = 900;

/// So many points of each second (frames) of the walk are its landmarks, and
/// of the whole walk so many: on a longer one, fewer of each second.
const SECOND: u32 = 30;
const LANDMARKS_A_SECOND: usize = 12;
const LANDMARKS: usize = 4000;
const KEYFRAMES_LET_GO: usize = 100;

/// Seen from this much nearer or further (as a share of the distance), and
/// with the picture turned by no more than this (radians, under two
/// degrees), a point looks as it did, and is compared as it was cut.
const SAME_SIZE: f64 = 0.04;
const SAME_TURN: f64 = 0.03;

/// A point cannot be drawn for a camera more than this many times nearer
/// than it was: the detail that would be seen from there was never
/// recorded.
const MOST_ENLARGED: f64 = 2.0;

/// A small square of picture: what a point is recognised by.
#[derive(Debug, Clone)]
pub(crate) struct Patch {
    pixels: [u8; PATCH_SIDE * PATCH_SIDE],
}

/// What a point looked like when it was put in the map: the picture around
/// it, with how far the camera was from it and which way up the camera was
/// held.
#[derive(Debug, Clone)]
pub(crate) struct Looks {
    wide: [u8; WIDE_SIDE * WIDE_SIDE],
    /// How far the camera was from the point.
    pub from: f64,
    /// Which way was "right" in the picture, as a direction of the world
    /// (the camera's X axis).
    pub right: Vec3,
    /// Which way the point lay from the camera, as a direction of the
    /// world: the side it was seen from.
    pub way: Vec3,
}

impl Looks {
    /// Cut the picture around (`x`, `y`) out of a grey image, taken with
    /// the camera `from` away from the point, which lay along `way` from it,
    /// and its X axis along `right`.
    /// `None` if the small square would reach over the edge. (Where only
    /// the wider one does, the picture's edge is carried on outwards: that
    /// part is looked at only from further away, and then only in passing.)
    #[allow(clippy::too_many_arguments)]
    pub fn cut(
        image: &[u8],
        width: usize,
        height: usize,
        x: i64,
        y: i64,
        from: f64,
        right: Vec3,
        way: Vec3,
    ) -> Option<Self> {
        let r = PATCH_RADIUS as i64;
        if x < r || y < r || x + r >= width as i64 || y + r >= height as i64 {
            return None;
        }
        let mut wide = [0u8; WIDE_SIDE * WIDE_SIDE];
        for row in 0..WIDE_SIDE {
            let v = (y + row as i64 - WIDE_RADIUS as i64).clamp(0, height as i64 - 1) as usize;
            for col in 0..WIDE_SIDE {
                let u = (x + col as i64 - WIDE_RADIUS as i64).clamp(0, width as i64 - 1) as usize;
                wide[row * WIDE_SIDE + col] = image[v * width + u];
            }
        }
        Some(Self {
            wide,
            from,
            right,
            way,
        })
    }

    /// The small square as it was cut.
    pub fn as_cut(&self) -> Patch {
        let mut pixels = [0u8; PATCH_SIDE * PATCH_SIDE];
        let margin = WIDE_RADIUS - PATCH_RADIUS;
        for row in 0..PATCH_SIDE {
            let from = (row + margin) * WIDE_SIDE + margin;
            pixels[row * PATCH_SIDE..(row + 1) * PATCH_SIDE]
                .copy_from_slice(&self.wide[from..from + PATCH_SIDE]);
        }
        Patch { pixels }
    }

    /// The small square as it should look now: `size` times as large as
    /// when it was cut (the distance then over the distance now), with the
    /// camera turned by `turn` radians about its line of sight since (its
    /// right towards its down). `None` if that cannot be drawn from what
    /// was kept: the camera is too much further off, or too much nearer.
    ///
    /// What lay `p` pixels from the point then lies at `size * R(-turn) p`
    /// now; so each pixel of the square now is read at `R(turn) p / size`
    /// in the picture kept. From further away a pixel covers more than one
    /// of those, and is their mean.
    pub fn as_seen(&self, size: f64, turn: f64) -> Option<Patch> {
        if !size.is_finite() || !turn.is_finite() || size <= 0.0 || size > MOST_ENLARGED {
            return None;
        }
        if (size - 1.0).abs() <= SAME_SIZE && turn.abs() <= SAME_TURN {
            return Some(self.as_cut());
        }
        let (sin, cos) = turn.sin_cos();
        let covers = 1.0 / size;
        let takes = (covers.ceil() as usize).clamp(1, 3);
        let mut pixels = [0u8; PATCH_SIDE * PATCH_SIDE];
        for row in 0..PATCH_SIDE {
            for col in 0..PATCH_SIDE {
                let mut sum = 0.0;
                for a in 0..takes {
                    for b in 0..takes {
                        let u = col as f64 - PATCH_RADIUS as f64 + (b as f64 + 0.5) / takes as f64
                            - 0.5;
                        let v = row as f64 - PATCH_RADIUS as f64 + (a as f64 + 0.5) / takes as f64
                            - 0.5;
                        sum +=
                            self.at((cos * u - sin * v) * covers, (sin * u + cos * v) * covers)?;
                    }
                }
                pixels[row * PATCH_SIDE + col] =
                    (sum / (takes * takes) as f64).round().clamp(0.0, 255.0) as u8;
            }
        }
        Some(Patch { pixels })
    }

    /// The picture kept, (`x`, `y`) pixels from the point, between its
    /// pixels. `None` outside it.
    fn at(&self, x: f64, y: f64) -> Option<f64> {
        let reach = WIDE_RADIUS as f64;
        let (u, v) = (x + reach, y + reach);
        if !(u >= 0.0 && v >= 0.0 && u <= 2.0 * reach && v <= 2.0 * reach) {
            return None;
        }
        let (col, row) = (
            (u.floor() as usize).min(WIDE_SIDE - 2),
            (v.floor() as usize).min(WIDE_SIDE - 2),
        );
        let (ax, ay) = (u - col as f64, v - row as f64);
        let pixel = |r: usize, c: usize| self.wide[r * WIDE_SIDE + c] as f64;
        Some(
            (1.0 - ay) * ((1.0 - ax) * pixel(row, col) + ax * pixel(row, col + 1))
                + ay * ((1.0 - ax) * pixel(row + 1, col) + ax * pixel(row + 1, col + 1)),
        )
    }
}

/// How far the camera has turned about its line of sight to a point since
/// its X axis lay along `right_then`: the angle, about `towards` (the unit
/// vector from the camera to the point), from that to `right_now`, in
/// radians. With X to the right and Y down, positive is the camera's right
/// turning towards its down.
pub(crate) fn turned_about(towards: &Vec3, right_then: &Vec3, right_now: &Vec3) -> f64 {
    let across = |right: &Vec3| right.sub(&towards.scale(right.dot(towards)));
    let (then, now) = (across(right_then), across(right_now));
    if then.norm() < 1e-6 || now.norm() < 1e-6 {
        return 0.0;
    }
    then.cross(&now).dot(towards).atan2(then.dot(&now))
}

impl Patch {
    /// How alike this patch and the picture around (`x`, `y`) are, as a
    /// correlation: 1 is the same up to brightness and contrast, 0 is
    /// unrelated. `None` if the place is too near the edge, or either is
    /// featureless.
    pub fn likeness(
        &self,
        image: &[u8],
        width: usize,
        height: usize,
        x: i64,
        y: i64,
    ) -> Option<f64> {
        let r = PATCH_RADIUS as i64;
        if x < r || y < r || x + r >= width as i64 || y + r >= height as i64 {
            return None;
        }
        let n = (PATCH_SIDE * PATCH_SIDE) as f64;
        let (mut sum_a, mut sum_b, mut aa, mut bb, mut ab) =
            (0.0f64, 0.0f64, 0.0f64, 0.0f64, 0.0f64);
        for row in 0..PATCH_SIDE {
            let from = (y as usize + row - PATCH_RADIUS) * width + x as usize - PATCH_RADIUS;
            for col in 0..PATCH_SIDE {
                let a = self.pixels[row * PATCH_SIDE + col] as f64;
                let b = image[from + col] as f64;
                sum_a += a;
                sum_b += b;
                aa += a * a;
                bb += b * b;
                ab += a * b;
            }
        }
        let spread_a = aa - sum_a * sum_a / n;
        let spread_b = bb - sum_b * sum_b / n;
        // A patch with next to no contrast matches anything.
        if spread_a < 25.0 * n || spread_b < 25.0 * n {
            return None;
        }
        Some((ab - sum_a * sum_b / n) / (spread_a * spread_b).sqrt())
    }
}

/// How many pixels of a patch a glance takes in: every other one each way.
const GLANCE_SIDE: usize = PATCH_SIDE.div_ceil(2);

/// A patch at a glance, for telling quickly that two things are nothing
/// alike: every other pixel each way, with their mean taken off and scaled
/// to unit length, so that how alike two are is their inner product. Made
/// once for a place in the picture, it is compared with any number of
/// patches for a thirtieth of the work of `Patch::likeness`.
#[derive(Debug, Clone)]
pub(crate) struct Glance {
    values: [f32; GLANCE_SIDE * GLANCE_SIDE],
}

impl Glance {
    /// From the pixels a glance takes in, in order. `None` if there is next
    /// to no contrast among them.
    fn of(pixels: impl Iterator<Item = u8>) -> Option<Self> {
        let mut values = [0.0f32; GLANCE_SIDE * GLANCE_SIDE];
        let mut sum = 0.0f32;
        for (value, pixel) in values.iter_mut().zip(pixels) {
            *value = pixel as f32;
            sum += *value;
        }
        let n = values.len() as f32;
        let mean = sum / n;
        let mut spread = 0.0f32;
        for value in values.iter_mut() {
            *value -= mean;
            spread += *value * *value;
        }
        if spread < 25.0 * n {
            return None;
        }
        let length = spread.sqrt();
        for value in values.iter_mut() {
            *value /= length;
        }
        Some(Self { values })
    }

    /// A patch at a glance.
    pub fn of_patch(patch: &Patch) -> Option<Self> {
        Self::of((0..PATCH_SIDE).step_by(2).flat_map(|row| {
            (0..PATCH_SIDE)
                .step_by(2)
                .map(move |col| patch.pixels[row * PATCH_SIDE + col])
        }))
    }

    /// The picture around (`x`, `y`) at a glance. `None` too near the edge.
    pub fn of_picture(image: &[u8], width: usize, height: usize, x: i64, y: i64) -> Option<Self> {
        let r = PATCH_RADIUS as i64;
        if x < r || y < r || x + r >= width as i64 || y + r >= height as i64 {
            return None;
        }
        let corner = (y as usize - PATCH_RADIUS) * width + x as usize - PATCH_RADIUS;
        Self::of((0..PATCH_SIDE).step_by(2).flat_map(|row| {
            (0..PATCH_SIDE)
                .step_by(2)
                .map(move |col| image[corner + row * width + col])
        }))
    }

    /// How alike two are: 1 the same up to brightness and contrast, 0
    /// unrelated.
    pub fn likeness(&self, other: &Self) -> f64 {
        self.values
            .iter()
            .zip(other.values.iter())
            .map(|(a, b)| a * b)
            .sum::<f32>() as f64
    }
}

/// A point of the scene.
#[derive(Debug, Clone)]
pub(crate) struct MapPoint {
    /// Where it is, in world coordinates.
    pub position: Vec3,
    /// What it looks like, for finding it again once its track is lost.
    pub looks: Option<Looks>,
    /// Whether a track is following it at the moment.
    pub tracked: bool,
    /// The frame in which it was last followed.
    pub last_seen: u32,
    /// How far apart in direction its two sight lines were when it was
    /// placed, in radians: the wider, the surer its distance.
    pub opened: f64,
    /// Which part of the map it belongs to. The map can come to be in
    /// several parts that are each true in themselves but not tied to one
    /// another: what was mapped before the camera looked away, and what it
    /// mapped while it was unsure of its place. A part is carried over into
    /// another when the two are seen together (`Map::carry_over`).
    pub island: u32,
    /// The frame in which it was put in the map.
    pub born: u32,
    /// The frame in which it was last placed (put in the map, or placed
    /// again from a wider view): it moves with the keyframe of that frame
    /// when a correction is spread along the walk.
    pub placed: u32,
    /// The point as it was last drawn for the view of the moment, with the
    /// size and the turn it was drawn for (`MapPoint::as_seen`).
    pub drawn: Option<(f64, f64, Patch)>,
    /// What it looks like written down at a few sizes, for recognising it
    /// when the tracker has lost its place and knows neither the distance
    /// nor where in the picture to look (`describe`).
    pub described: Option<Box<Described>>,
}

impl MapPoint {
    /// What the point should look like now (`Looks::as_seen`). It is not
    /// drawn again while the view has hardly changed since it last was.
    pub fn as_seen(&mut self, size: f64, turn: f64) -> Option<Patch> {
        if let Some((drawn_size, drawn_turn, patch)) = &self.drawn {
            if (size / drawn_size - 1.0).abs() <= SAME_SIZE
                && (turn - drawn_turn).abs() <= SAME_TURN
            {
                return Some(patch.clone());
            }
        }
        let patch = self.looks.as_ref()?.as_seen(size, turn)?;
        self.drawn = Some((size, turn, patch.clone()));
        Some(patch)
    }
}

/// The points mapped so far. A point keeps its number for as long as it is
/// in the map; numbers of removed points are handed out again.
#[derive(Debug, Clone, Default)]
pub(crate) struct Map {
    slots: Vec<Option<MapPoint>>,
    free: Vec<u32>,
    count: usize,
    /// The keyframes of the walk, oldest first, moved with the parts of the
    /// map as their points are.
    keyframes: Vec<Keyframe>,
}

impl Map {
    pub fn new() -> Self {
        Self::default()
    }

    /// Number of points in the map.
    pub fn len(&self) -> usize {
        self.count
    }

    pub fn clear(&mut self) {
        self.slots.clear();
        self.free.clear();
        self.count = 0;
        self.keyframes.clear();
    }

    /// Remember a keyframe (one begun again in the same frame replaces it).
    pub fn remember_keyframe(&mut self, keyframe: Keyframe) {
        if self
            .keyframes
            .last()
            .is_some_and(|last| last.frame == keyframe.frame)
        {
            self.keyframes.pop();
        }
        self.keyframes.push(keyframe);
        if self.keyframes.len() > MOST_KEYFRAMES + KEYFRAMES_LET_GO {
            self.keyframes.drain(..KEYFRAMES_LET_GO);
        }
    }

    /// How long a unit is may have slipped since `frame`: what is found of
    /// it from here on goes for what was mapped before by so much less.
    pub fn share_less(&mut self, by: f64, frame: u32) {
        for keyframe in self.keyframes.iter_mut().filter(|k| k.frame < frame) {
            keyframe.share *= by;
        }
    }

    /// Note where the camera was in `frame`, no keyframe though it was.
    pub fn mark_the_walk(&mut self, frame: u32, centre: Vec3, island: u32) {
        if self
            .keyframes
            .last()
            .is_some_and(|last| last.frame < frame && last.island == island)
        {
            self.remember_keyframe(Keyframe {
                frame,
                centre,
                island,
                joined: true,
                share: 1.0,
            });
        }
    }

    /// Forget the keyframes: the walk so far cannot be told in the world's
    /// terms any more (its orientation was put right underneath it).
    pub fn forget_keyframes(&mut self) {
        self.keyframes.clear();
    }

    /// The keyframes remembered, oldest first.
    pub fn keyframes(&self) -> &[Keyframe] {
        &self.keyframes
    }

    /// Put a point in the map; returns its number.
    pub fn add(&mut self, point: MapPoint) -> u32 {
        self.count += 1;
        match self.free.pop() {
            Some(id) => {
                self.slots[id as usize] = Some(point);
                id
            }
            None => {
                self.slots.push(Some(point));
                (self.slots.len() - 1) as u32
            }
        }
    }

    pub fn remove(&mut self, id: u32) {
        if let Some(slot) = self.slots.get_mut(id as usize) {
            if slot.take().is_some() {
                self.count -= 1;
                self.free.push(id);
            }
        }
    }

    pub fn get(&self, id: u32) -> Option<&MapPoint> {
        self.slots.get(id as usize).and_then(|slot| slot.as_ref())
    }

    pub fn get_mut(&mut self, id: u32) -> Option<&mut MapPoint> {
        self.slots
            .get_mut(id as usize)
            .and_then(|slot| slot.as_mut())
    }

    /// Every point with its number.
    pub fn iter(&self) -> impl Iterator<Item = (u32, &MapPoint)> {
        self.slots
            .iter()
            .enumerate()
            .filter_map(|(id, slot)| slot.as_ref().map(|point| (id as u32, point)))
    }

    /// Multiply every position by `factor`: the world in other units.
    pub fn rescale(&mut self, factor: f64) {
        for point in self.slots.iter_mut().flatten() {
            point.position = point.position.scale(factor);
            // How far off it was seen from is a length too.
            if let Some(looks) = point.looks.as_mut() {
                looks.from *= factor;
            }
        }
        for keyframe in self.keyframes.iter_mut() {
            keyframe.centre = keyframe.centre.scale(factor);
        }
    }

    /// The lens is `longer` times as long as it was taken to be: each point
    /// goes to where `moved` has it.
    pub fn seen_through(&mut self, longer: f64, moved: impl Fn(&MapPoint) -> Vec3) {
        for point in self.slots.iter_mut().flatten() {
            point.position = moved(point);
            if let Some(looks) = point.looks.as_mut() {
                looks.from *= longer;
            }
        }
    }

    /// Make a part of its own (`into`) of the points of the part `from` that
    /// were put in the map after the frame `since`. Returns how many.
    pub fn part_off(&mut self, from: u32, since: u32, into: u32) -> usize {
        let mut moved = 0;
        for point in self
            .slots
            .iter_mut()
            .flatten()
            .filter(|point| point.island == from && point.born > since)
        {
            point.island = into;
            moved += 1;
        }
        // The keyframes of the walk since go with them.
        for keyframe in self
            .keyframes
            .iter_mut()
            .filter(|keyframe| keyframe.island == from && keyframe.frame > since)
        {
            keyframe.island = into;
        }
        moved
    }

    /// Carry every point of the part `from` over into the part `into`: each
    /// is turned by `turn`, made `size` times as far from the world's
    /// origin, and moved by `shift`, which puts it where the other part's
    /// own reckoning has it (`size` is how many times larger that part has
    /// the scene), and belongs to `into` from then on.
    pub fn carry_over(&mut self, from: u32, into: u32, turn: &Mat3, size: f64, shift: &Vec3) {
        for point in self
            .slots
            .iter_mut()
            .flatten()
            .filter(|point| point.island == from)
        {
            point.position = turn.mul_vec(&point.position).scale(size).add(shift);
            if let Some(looks) = point.looks.as_mut() {
                looks.right = turn.mul_vec(&looks.right);
                looks.way = turn.mul_vec(&looks.way);
                // How far off it was seen from is a length too.
                looks.from *= size;
            }
            point.island = into;
        }
        for keyframe in self
            .keyframes
            .iter_mut()
            .filter(|keyframe| keyframe.island == from)
        {
            keyframe.centre = turn.mul_vec(&keyframe.centre).scale(size).add(shift);
            keyframe.island = into;
        }
    }

    /// Carry every point of the part `from` over into the part `into` as
    /// `carry_over` does, but each by the move for the frame it was placed
    /// in (`Spread::at`): what was mapped early on a walk moves by little,
    /// what was mapped lately by the whole correction. The keyframes of
    /// `from` move by their own moves.
    #[inline(never)]
    pub fn carry_over_along(
        &mut self,
        from: u32,
        into: u32,
        spread: &Spread,
        goes_by: fn(&MapPoint) -> u32,
    ) {
        for point in self
            .slots
            .iter_mut()
            .flatten()
            .filter(|point| point.island == from)
        {
            let by = spread.at(goes_by(point));
            point.position = by.apply(&point.position);
            if let Some(looks) = point.looks.as_mut() {
                looks.right = by.turn.mul_vec(&looks.right);
                looks.way = by.turn.mul_vec(&looks.way);
                looks.from *= by.size;
            }
            point.island = into;
        }
        for keyframe in self
            .keyframes
            .iter_mut()
            .filter(|keyframe| keyframe.island == from)
        {
            keyframe.centre = spread.at(keyframe.frame).apply(&keyframe.centre);
            keyframe.island = into;
        }
    }

    /// What is followed, or was since the frame `since`, is where `grown`
    /// says, `factor` times as large as it was.
    pub fn grow_what_was_seen(
        &mut self,
        island: u32,
        since: u32,
        grown: &impl Fn(&Vec3) -> Vec3,
        factor: f64,
    ) {
        for point in self.slots.iter_mut().flatten() {
            if point.island == island && (point.tracked || point.last_seen >= since) {
                point.position = grown(&point.position);
                if let Some(looks) = point.looks.as_mut() {
                    looks.from *= factor;
                }
            }
        }
    }

    /// Keep the map to `most` points and its landmarks, by forgetting the
    /// points that have gone longest without being followed. Points being
    /// followed stay, and so do the landmarks: of every second of the walk,
    /// the few points that were followed longest and can be recognised.
    /// (Left with what was seen last alone, a walk of some minutes had
    /// nothing to know the place by where it had begun.)
    pub fn forget_oldest(&mut self, most: usize) {
        if self.count <= most {
            return;
        }
        // Second by second, and in each those last that can be recognised and
        // were followed longest.
        let mut idle: Vec<(u32, f64, u32)> = self
            .iter()
            .filter(|(_, point)| !point.tracked)
            .map(|(id, point)| {
                let known = point.described.is_some();
                let lived = point.last_seen.saturating_sub(point.born) + 1;
                let worth = if known { f64::from(lived) } else { 0.0 };
                (point.last_seen / SECOND, worth, id)
            })
            .collect();
        order::sort_by(&mut idle, |&(.., id)| f64::from(id));
        order::sort_by(&mut idle, |&(_, worth, _)| worth);
        order::sort_by(&mut idle, |&(second, ..)| f64::from(second));
        let changes = idle.windows(2).filter(|two| two[0].0 != two[1].0).count();
        let kept = (LANDMARKS / (changes + 1)).min(LANDMARKS_A_SECOND);
        let stays = |k: usize| {
            let (second, worth, _) = idle[k];
            let among_the_last = idle.get(k + kept).is_none_or(|next| next.0 != second);
            among_the_last && worth > 0.0
        };
        let others: Vec<u32> = (0..idle.len())
            .filter(|&k| !stays(k))
            .map(|k| idle[k].2)
            .collect();
        let landmarks = idle.len() - others.len();
        let over = self.count.saturating_sub(landmarks + most);
        for id in others.into_iter().take(over) {
            self.remove(id);
        }
    }
}

/// Where two sight lines come closest: the point half way between them at
/// that place, with its distance along each line and the gap between the
/// lines there. Line `k` starts at `from_k` and runs along the unit vector
/// `along_k`. `None` if the lines are parallel.
pub(crate) fn meeting_point(
    from_0: &Vec3,
    along_0: &Vec3,
    from_1: &Vec3,
    along_1: &Vec3,
) -> Option<(Vec3, f64, f64, f64)> {
    let between = from_1.sub(from_0);
    let cosine = along_0.dot(along_1);
    let spread = 1.0 - cosine * cosine;
    if spread < 1e-10 {
        return None;
    }
    let a = between.dot(along_0);
    let b = between.dot(along_1);
    let s = (a - cosine * b) / spread;
    let t = (cosine * a - b) / spread;
    let on_0 = from_0.add(&along_0.scale(s));
    let on_1 = from_1.add(&along_1.scale(t));
    let gap = on_0.sub(&on_1).norm();
    Some((on_0.add(&on_1).scale(0.5), s, t, gap))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tracker::pose_graph::{spread, Move};

    fn point(x: f64, last_seen: u32, tracked: bool) -> MapPoint {
        MapPoint {
            position: Vec3::new(x, 0.0, 1.0),
            looks: None,
            tracked,
            last_seen,
            opened: 0.05,
            island: 0,
            born: 0,
            placed: 0,
            drawn: None,
            described: None,
        }
    }

    #[test]
    fn what_was_mapped_since_a_given_frame_is_made_a_part_of_its_own() {
        let mut map = Map::new();
        let mut older = point(1.0, 0, false);
        older.born = 40;
        let mut newer = point(2.0, 0, false);
        newer.born = 90;
        let mut elsewhere = point(3.0, 0, false);
        elsewhere.born = 95;
        elsewhere.island = 2;
        let (older, newer, elsewhere) = (map.add(older), map.add(newer), map.add(elsewhere));
        assert_eq!(map.part_off(0, 60, 5), 1);
        assert_eq!(map.get(older).unwrap().island, 0);
        assert_eq!(map.get(newer).unwrap().island, 5);
        // Another part is left as it is.
        assert_eq!(map.get(elsewhere).unwrap().island, 2);
        assert_eq!(map.part_off(0, 60, 6), 0);
    }

    #[test]
    fn a_part_is_carried_over_into_another_and_the_rest_stays() {
        let mut map = Map::new();
        let here = map.add(point(1.0, 0, false));
        let mut apart = point(2.0, 0, false);
        apart.island = 3;
        apart.looks = cut(&picture(40, 40, 0), 40, 40, 20, 20);
        let there = map.add(apart);
        // A quarter turn about the vertical, then a step: X goes to -Z.
        let turn = Mat3::new(0.0, 0.0, 1.0, 0.0, 1.0, 0.0, -1.0, 0.0, 0.0);
        map.carry_over(3, 0, &turn, 1.0, &Vec3::new(0.5, 0.0, 0.0));
        let moved = map.get(there).unwrap();
        assert_eq!(moved.island, 0);
        // (2, 0, 1) turned is (1, 0, -2); with the step, (1.5, 0, -2).
        assert!(moved.position.sub(&Vec3::new(1.5, 0.0, -2.0)).norm() < 1e-12);
        // Which way was "right" when it was seen turns with it.
        let right = moved.looks.as_ref().unwrap().right;
        assert!(right.sub(&Vec3::new(0.0, 0.0, -1.0)).norm() < 1e-12);
        let stayed = map.get(here).unwrap();
        assert!(stayed.position.sub(&Vec3::new(1.0, 0.0, 1.0)).norm() < 1e-12);
        assert_eq!(stayed.island, 0);
    }

    fn keyframe(frame: u32, x: f64, island: u32) -> Keyframe {
        Keyframe {
            frame,
            centre: Vec3::new(x, 0.0, 0.0),
            island,
            joined: true,
            share: 1.0,
        }
    }

    #[test]
    fn a_walk_is_carried_over_by_the_moves_of_its_keyframes() {
        // A walk along X: a keyframe on the older part, then three on the
        // younger, which ends a tenth out sideways. Carried over along the
        // walk, a point placed in the first keyframe of the walk moves by a
        // third of that, one placed half way to the next keyframe by half
        // again as much, and the keyframes move with their own moves.
        let mut map = Map::new();
        map.remember_keyframe(keyframe(0, 0.0, 0));
        for (frame, x) in [(10, 1.0), (20, 2.0)] {
            map.remember_keyframe(keyframe(frame, x, 1));
        }
        let mut early = point(1.0, 0, false);
        early.island = 1;
        early.placed = 10;
        let mut between = point(1.5, 0, false);
        between.island = 1;
        between.placed = 15;
        let (early, between) = (map.add(early), map.add(between));
        let elsewhere = map.add(point(5.0, 0, false));

        let shift = Vec3::new(0.0, 0.0, 0.3);
        let end = Move {
            turn: Mat3::identity(),
            size: 1.0,
            shift,
        };
        let chain: Vec<(u32, Vec3)> = map
            .keyframes()
            .iter()
            .map(|keyframe| (keyframe.frame, keyframe.centre))
            .collect();
        let spread = spread(&chain, 30, &Vec3::new(3.0, 0.0, 0.0), &end).unwrap();
        map.carry_over_along(1, 0, &spread, |point| point.placed);

        let moved = |id: u32| map.get(id).unwrap().position.sub(&Vec3::new(0.0, 0.0, 1.0));
        assert!(moved(early).sub(&Vec3::new(1.0, 0.0, 0.1)).norm() < 1e-12);
        assert!(moved(between).sub(&Vec3::new(1.5, 0.0, 0.15)).norm() < 1e-12);
        assert_eq!(map.get(early).unwrap().island, 0);
        // The older part stays as it was.
        assert!(moved(elsewhere).sub(&Vec3::new(5.0, 0.0, 0.0)).norm() < 1e-12);
        let keyframes: Vec<(f64, u32)> = map
            .keyframes()
            .iter()
            .map(|keyframe| (keyframe.centre.z, keyframe.island))
            .collect();
        assert_eq!(keyframes.len(), 3);
        for ((z, island), expected) in keyframes.iter().zip([0.0, 0.1, 0.2]) {
            assert!((z - expected).abs() < 1e-12, "{keyframes:?}");
            assert_eq!(*island, 0);
        }
    }

    #[test]
    fn the_keyframes_of_a_part_made_of_its_own_go_with_it() {
        let mut map = Map::new();
        let mut newer = point(2.0, 0, false);
        newer.born = 90;
        map.add(newer);
        for frame in [40, 60, 90, 120] {
            map.remember_keyframe(keyframe(frame, 0.0, 0));
        }
        // Begun again in the same frame, a keyframe replaces the last.
        map.remember_keyframe(keyframe(120, 1.0, 0));
        assert_eq!(map.part_off(0, 60, 5), 1);
        let islands: Vec<(u32, u32)> = map
            .keyframes()
            .iter()
            .map(|keyframe| (keyframe.frame, keyframe.island))
            .collect();
        assert_eq!(islands, vec![(40, 0), (60, 0), (90, 5), (120, 5)]);
        assert_eq!(map.keyframes().last().unwrap().centre.x, 1.0);
        map.rescale(2.0);
        assert_eq!(map.keyframes().last().unwrap().centre.x, 2.0);
        map.clear();
        assert!(map.keyframes().is_empty());
    }

    #[test]
    fn numbers_stay_put_and_are_reused() {
        let mut map = Map::new();
        let a = map.add(point(1.0, 0, true));
        let b = map.add(point(2.0, 0, true));
        let c = map.add(point(3.0, 0, true));
        assert_eq!(map.len(), 3);
        map.remove(b);
        assert_eq!(map.len(), 2);
        assert!(map.get(b).is_none());
        assert_eq!(map.get(a).unwrap().position.x, 1.0);
        assert_eq!(map.get(c).unwrap().position.x, 3.0);
        let d = map.add(point(4.0, 0, true));
        assert_eq!(d, b);
        assert_eq!(map.iter().count(), 3);
        map.remove(b);
        map.remove(b); // twice is once
        assert_eq!(map.len(), 2);
    }

    #[test]
    fn forgetting_takes_the_longest_unseen_and_spares_the_followed() {
        let mut map = Map::new();
        let followed = map.add(point(0.0, 1, true));
        let old = map.add(point(1.0, 5, false));
        let older = map.add(point(2.0, 2, false));
        let recent = map.add(point(3.0, 40, false));
        map.forget_oldest(2);
        assert_eq!(map.len(), 2);
        assert!(map.get(followed).is_some());
        assert!(map.get(recent).is_some());
        assert!(map.get(old).is_none() && map.get(older).is_none());
    }

    #[test]
    fn of_every_second_a_few_points_stay_to_know_the_place_by() {
        use crate::tracker::describe::Describer;
        let image = picture(80, 80, 0);
        let mut describer = Describer::new(&image, 80, 80);
        let described = describer.describe(40.0, 40.0, 0.0).map(Box::new);
        assert!(described.is_some());
        // Ten seconds of a walk: each leaves a hundred points behind, every
        // other one described, some followed longer than others.
        let mut map = Map::new();
        let mut ids = Vec::new();
        for k in 0..1000u32 {
            let last_seen = 1000 + 30 * (k / 100);
            let mut left = point(f64::from(k), last_seen, false);
            left.born = last_seen - k % 100;
            left.described = described.clone().filter(|_| k % 2 == 0);
            ids.push(map.add(left));
        }
        map.forget_oldest(200);
        assert_eq!(map.len(), 200 + 10 * LANDMARKS_A_SECOND);
        // (The last two hundred of the others are of the last three.)
        for second in 0..7 {
            let of_it = |k: &usize| map.get(ids[second * 100 + k]).is_some();
            let stay: Vec<usize> = (0..100).filter(of_it).collect();
            let longest: Vec<usize> = (0..LANDMARKS_A_SECOND).rev().map(|k| 98 - 2 * k).collect();
            assert_eq!(stay, longest, "of second {second}");
        }
    }

    #[test]
    fn rescaling_keeps_how_a_point_looks_from_where() {
        // In other units the point is as many times further off as it was
        // when its picture was cut: it is drawn the same size as before.
        let mut map = Map::new();
        let mut seen = point(1.0, 0, false);
        seen.looks = cut(&picture(40, 40, 0), 40, 40, 20, 20);
        let id = map.add(seen);
        let far = |map: &Map| map.get(id).unwrap().position.norm();
        let size = |map: &Map| map.get(id).unwrap().looks.as_ref().unwrap().from / far(map);
        let before = size(&map);
        map.rescale(3.0);
        assert!((size(&map) - before).abs() < 1e-12);
    }

    #[test]
    fn rescaling_moves_every_point() {
        let mut map = Map::new();
        let id = map.add(point(2.0, 0, false));
        map.rescale(1.5);
        let p = map.get(id).unwrap().position;
        assert!((p.x - 3.0).abs() < 1e-12 && (p.z - 1.5).abs() < 1e-12);
    }

    #[test]
    fn sight_lines_meet_where_the_point_is() {
        let target = Vec3::new(0.3, -0.2, 2.0);
        let from_0 = Vec3::new(0.0, 0.0, 0.0);
        let from_1 = Vec3::new(0.5, 0.1, 0.0);
        let along_0 = target.sub(&from_0).normalize();
        let along_1 = target.sub(&from_1).normalize();
        let (meet, s, t, gap) = meeting_point(&from_0, &along_0, &from_1, &along_1).unwrap();
        assert!(meet.sub(&target).norm() < 1e-12);
        assert!((s - target.norm()).abs() < 1e-12);
        assert!((t - target.sub(&from_1).norm()).abs() < 1e-12);
        assert!(gap < 1e-12);
        // Lines that do not quite meet: the gap says by how much.
        let skewed = Vec3::new(along_1.x, along_1.y + 0.01, along_1.z).normalize();
        let (_, _, _, gap) = meeting_point(&from_0, &along_0, &from_1, &skewed).unwrap();
        assert!(gap > 1e-3);
        // Parallel lines never meet.
        assert!(meeting_point(&from_0, &along_0, &from_1, &along_0).is_none());
    }

    /// A grey image with some structure: a few blobs on a gradient.
    fn picture(width: usize, height: usize, shift: usize) -> Vec<u8> {
        let mut image = vec![0u8; width * height];
        for y in 0..height {
            for x in 0..width {
                let u = (x + shift) as f64;
                let v = y as f64;
                let value = 120.0
                    + 50.0 * (u * 0.37).sin() * (v * 0.29).cos()
                    + 40.0 * ((u * 0.11 + v * 0.17).sin())
                    + 20.0 * ((u * 0.9).cos() * (v * 0.7).sin());
                image[y * width + x] = value.clamp(0.0, 255.0) as u8;
            }
        }
        image
    }

    #[test]
    fn a_patch_is_like_itself_and_unlike_elsewhere() {
        let (w, h) = (80, 60);
        let image = picture(w, h, 0);
        let patch = cut(&image, w, h, 30, 25).unwrap().as_cut();
        assert!((patch.likeness(&image, w, h, 30, 25).unwrap() - 1.0).abs() < 1e-9);
        // Somewhere else it is clearly less alike.
        assert!(patch.likeness(&image, w, h, 52, 40).unwrap() < 0.7);
        // The same scene three pixels along: found again where it has moved to.
        let moved = picture(w, h, 3);
        let best = (20..40)
            .max_by(|&a, &b| {
                patch
                    .likeness(&moved, w, h, a, 25)
                    .partial_cmp(&patch.likeness(&moved, w, h, b, 25))
                    .unwrap()
            })
            .unwrap();
        assert_eq!(best, 27);
        // Brighter and with more contrast: still the same patch.
        let brighter: Vec<u8> = image
            .iter()
            .map(|&v| (v as f64 * 0.6 + 60.0) as u8)
            .collect();
        assert!(patch.likeness(&brighter, w, h, 30, 25).unwrap() > 0.98);
    }

    #[test]
    fn a_glance_tells_what_is_alike_from_what_is_not() {
        let (w, h) = (80, 60);
        let image = picture(w, h, 0);
        let patch = cut(&image, w, h, 30, 25).unwrap().as_cut();
        let glance = Glance::of_patch(&patch).unwrap();
        // The same place: the same at a glance as on a full look.
        let there = Glance::of_picture(&image, w, h, 30, 25).unwrap();
        assert!((glance.likeness(&there) - 1.0).abs() < 1e-5);
        // Elsewhere: a glance says about what the full look says, enough to
        // tell that the two are nothing alike.
        for (x, y) in [(52, 40), (15, 12), (60, 20), (41, 33)] {
            let full = patch.likeness(&image, w, h, x, y).unwrap();
            let at_a_glance = glance.likeness(&Glance::of_picture(&image, w, h, x, y).unwrap());
            assert!(
                (full - at_a_glance).abs() < 0.35,
                "at ({x}, {y}) {full:.2} and at a glance {at_a_glance:.2}"
            );
        }
        // At the edge there is nothing to glance at, nor where nothing
        // stands out.
        assert!(Glance::of_picture(&image, w, h, 2, 25).is_none());
        assert!(Glance::of_picture(&vec![128u8; w * h], w, h, 30, 25).is_none());
    }

    #[test]
    fn a_point_is_not_drawn_again_while_the_view_hardly_changes() {
        let (w, h) = (96, 96);
        let mut point = point(0.0, 0, true);
        point.looks = cut(&view(w, h, 211.0, 97.0, 1.0, 0.0), w, h, 48, 48);
        let first = point.as_seen(0.7, 0.2).unwrap();
        assert_eq!(
            point.drawn.as_ref().map(|(size, turn, _)| (*size, *turn)),
            Some((0.7, 0.2))
        );
        // A little nearer, turned a little more: as it was drawn.
        let again = point.as_seen(0.71, 0.21).unwrap();
        assert_eq!(first.pixels, again.pixels);
        assert_eq!(point.drawn.as_ref().map(|(size, _, _)| *size), Some(0.7));
        // From clearly nearer it is drawn afresh.
        let nearer = point.as_seen(0.9, 0.2).unwrap();
        assert_ne!(first.pixels, nearer.pixels);
        assert_eq!(point.drawn.as_ref().map(|(size, _, _)| *size), Some(0.9));
        // And not at all from where it cannot be drawn.
        assert!(point.as_seen(5.0, 0.0).is_none());
    }

    #[test]
    fn patches_at_the_edge_or_without_contrast_are_refused() {
        let (w, h) = (40, 40);
        let image = picture(w, h, 0);
        assert!(cut(&image, w, h, 3, 20).is_none());
        assert!(cut(&image, w, h, 20, 36).is_none());
        let patch = cut(&image, w, h, 20, 20).unwrap().as_cut();
        assert!(patch.likeness(&image, w, h, 2, 20).is_none());
        let flat = vec![128u8; w * h];
        assert!(patch.likeness(&flat, w, h, 20, 20).is_none());
        assert!(cut(&flat, w, h, 20, 20)
            .unwrap()
            .as_cut()
            .likeness(&image, w, h, 20, 20)
            .is_none());
        // Near the edge the small square is still whole, and the wider one
        // is filled out with the edge itself.
        let near_edge = cut(&image, w, h, 6, 20).unwrap();
        assert!((near_edge.as_cut().likeness(&image, w, h, 6, 20).unwrap() - 1.0).abs() < 1e-9);
    }

    /// A scene to look at from different distances and with the camera
    /// turned: smooth light and dark, with no pattern that repeats.
    fn scene(x: f64, y: f64) -> f64 {
        120.0
            + 45.0 * (x * 0.23).sin() * (y * 0.19 + 0.4).cos()
            + 35.0 * (x * 0.071 + y * 0.113).sin()
            + 25.0 * ((x * 0.31 - y * 0.27).cos())
            + 15.0 * (x * 0.53 + 1.0).sin() * (y * 0.47).sin()
    }

    /// The scene as a camera sees it when what lies at (`cx`, `cy`) of the
    /// scene is at the middle of the picture, `size` times as large as in
    /// the scene's own pixels, with the camera turned by `turn` about its
    /// line of sight. Each pixel is the mean of what it covers.
    fn view(w: usize, h: usize, cx: f64, cy: f64, size: f64, turn: f64) -> Vec<u8> {
        let (sin, cos) = turn.sin_cos();
        let mut image = vec![0u8; w * h];
        for y in 0..h {
            for x in 0..w {
                let mut sum = 0.0;
                for a in 0..4 {
                    for b in 0..4 {
                        let u = x as f64 - (w / 2) as f64 + (b as f64 + 0.5) / 4.0 - 0.5;
                        let v = y as f64 - (h / 2) as f64 + (a as f64 + 0.5) / 4.0 - 0.5;
                        // Where this lay in the scene: R(turn) p / size.
                        sum += scene(
                            cx + (cos * u - sin * v) / size,
                            cy + (sin * u + cos * v) / size,
                        );
                    }
                }
                image[y * w + x] = (sum / 16.0).round().clamp(0.0, 255.0) as u8;
            }
        }
        image
    }

    fn cut(image: &[u8], w: usize, h: usize, x: i64, y: i64) -> Option<Looks> {
        Looks::cut(
            image,
            w,
            h,
            x,
            y,
            2.0,
            Vec3::new(1.0, 0.0, 0.0),
            Vec3::new(0.0, 0.0, 1.0),
        )
    }

    #[test]
    fn a_point_is_known_again_from_further_off_and_from_nearer() {
        let (w, h) = (96, 96);
        let (cx, cy) = (211.0, 97.0);
        let looks = cut(&view(w, h, cx, cy, 1.0, 0.0), w, h, 48, 48).unwrap();
        for size in [0.45, 0.6, 0.8, 1.25, 1.6, 2.0] {
            let now = view(w, h, cx, cy, size, 0.0);
            let as_it_was = looks.as_cut().likeness(&now, w, h, 48, 48).unwrap();
            let redrawn = looks
                .as_seen(size, 0.0)
                .unwrap_or_else(|| panic!("not drawn at {size}"))
                .likeness(&now, w, h, 48, 48)
                .unwrap();
            assert!(redrawn > 0.9, "at {size} times the size: {redrawn:.3}");
            // Never worse than the square as it was cut, and clearly better
            // once the distance has changed by half or more.
            assert!(
                redrawn >= as_it_was - 1e-9,
                "at {size}: {redrawn:.3} redrawn, {as_it_was:.3} as it was"
            );
            // From well further off, the square as it was cut is no longer
            // alike enough to be taken for the point at all.
            if size <= 0.6 {
                assert!(as_it_was < 0.85, "at {size}: {as_it_was:.3} as it was");
            }
            // And it is found at its own place, not a few pixels along.
            let elsewhere = looks
                .as_seen(size, 0.0)
                .unwrap()
                .likeness(&now, w, h, 54, 44)
                .unwrap();
            assert!(
                elsewhere < redrawn - 0.1,
                "at {size}: {elsewhere:.3} beside it"
            );
        }
        // Too far off, or too near, for what was kept.
        assert!(looks.as_seen(0.3, 0.0).is_none());
        assert!(looks.as_seen(2.5, 0.0).is_none());
        assert!(looks.as_seen(f64::NAN, 0.0).is_none());
        assert!(looks.as_seen(0.0, 0.0).is_none());
    }

    #[test]
    fn a_point_is_known_again_with_the_camera_turned() {
        let (w, h) = (96, 96);
        let (cx, cy) = (150.0, 260.0);
        let looks = cut(&view(w, h, cx, cy, 1.0, 0.0), w, h, 48, 48).unwrap();
        for (size, turn) in [
            (1.0, 0.35f64),
            (1.0, -0.6),
            (0.7, 0.3),
            (1.4, -0.25),
            (1.0, 1.5),
        ] {
            let now = view(w, h, cx, cy, size, turn);
            let redrawn = looks
                .as_seen(size, turn)
                .unwrap_or_else(|| panic!("not drawn at {size}, {turn}"))
                .likeness(&now, w, h, 48, 48)
                .unwrap();
            assert!(redrawn > 0.9, "{size} times, turned {turn}: {redrawn:.3}");
            // Turned the other way it is another picture.
            let wrong = looks
                .as_seen(size, -turn)
                .unwrap()
                .likeness(&now, w, h, 48, 48)
                .unwrap();
            assert!(
                wrong < redrawn - 0.1,
                "turned {turn}: {wrong:.3} the wrong way"
            );
        }
    }

    #[test]
    fn a_point_seen_as_it_was_is_compared_as_it_was_cut() {
        let (w, h) = (64, 64);
        let image = picture(w, h, 0);
        let looks = cut(&image, w, h, 30, 30).unwrap();
        let same = looks.as_seen(1.03, 0.02).unwrap();
        assert_eq!(same.pixels, looks.as_cut().pixels);
        assert!((same.likeness(&image, w, h, 30, 30).unwrap() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn the_turn_about_the_line_of_sight_is_told_from_the_two_cameras() {
        let towards = Vec3::new(0.0, 0.0, 1.0);
        let right = Vec3::new(1.0, 0.0, 0.0);
        let down = Vec3::new(0.0, 1.0, 0.0);
        // The camera's right now points half way towards where its down was.
        let turned = right.add(&down).normalize();
        assert!(
            (turned_about(&towards, &right, &turned) - std::f64::consts::FRAC_PI_4).abs() < 1e-12
        );
        assert!(
            (turned_about(&towards, &turned, &right) + std::f64::consts::FRAC_PI_4).abs() < 1e-12
        );
        assert_eq!(turned_about(&towards, &right, &right), 0.0);
        // Looking at the point from the side changes nothing about that.
        let aside = Vec3::new(0.3, 0.0, 1.0).normalize();
        assert!(turned_about(&aside, &right, &right).abs() < 1e-12);
        // A camera whose right lies along the line of sight says nothing.
        assert_eq!(turned_about(&towards, &towards, &right), 0.0);
    }
}
