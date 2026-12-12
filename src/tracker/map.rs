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
//! their appearance, which is what pulls accumulated drift back out.

use super::linalg::Vec3;

/// Half the side of the square of picture a map point is recognised by.
const PATCH_RADIUS: usize = 5;
const PATCH_SIDE: usize = 2 * PATCH_RADIUS + 1;

/// What a point looked like when it was put in the map: a small square of
/// the picture around it.
#[derive(Debug, Clone)]
pub(crate) struct Patch {
    pixels: [u8; PATCH_SIDE * PATCH_SIDE],
}

impl Patch {
    /// Cut the patch around (`x`, `y`) out of a grey image. `None` if it
    /// would reach over the edge.
    pub fn cut(image: &[u8], width: usize, height: usize, x: i64, y: i64) -> Option<Self> {
        let r = PATCH_RADIUS as i64;
        if x < r || y < r || x + r >= width as i64 || y + r >= height as i64 {
            return None;
        }
        let mut pixels = [0u8; PATCH_SIDE * PATCH_SIDE];
        for row in 0..PATCH_SIDE {
            let from = (y as usize + row - PATCH_RADIUS) * width + x as usize - PATCH_RADIUS;
            pixels[row * PATCH_SIDE..(row + 1) * PATCH_SIDE]
                .copy_from_slice(&image[from..from + PATCH_SIDE]);
        }
        Some(Self { pixels })
    }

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

/// A point of the scene.
#[derive(Debug, Clone)]
pub(crate) struct MapPoint {
    /// Where it is, in world coordinates.
    pub position: Vec3,
    /// What it looks like, for finding it again once its track is lost.
    pub looks: Option<Patch>,
    /// Whether a track is following it at the moment.
    pub tracked: bool,
    /// The frame in which it was last followed.
    pub last_seen: u32,
    /// How far apart in direction its two sight lines were when it was
    /// placed, in radians: the wider, the surer its distance.
    pub opened: f64,
}

/// The points mapped so far. A point keeps its number for as long as it is
/// in the map; numbers of removed points are handed out again.
#[derive(Debug, Clone, Default)]
pub(crate) struct Map {
    slots: Vec<Option<MapPoint>>,
    free: Vec<u32>,
    count: usize,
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
        }
    }

    /// Keep the map to `most` points, by forgetting the points that have
    /// gone longest without being followed. Points being followed stay.
    pub fn forget_oldest(&mut self, most: usize) {
        if self.count <= most {
            return;
        }
        let mut idle: Vec<(u32, u32)> = self
            .iter()
            .filter(|(_, point)| !point.tracked)
            .map(|(id, point)| (point.last_seen, id))
            .collect();
        idle.sort_unstable();
        for (_, id) in idle.into_iter().take(self.count - most) {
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

    fn point(x: f64, last_seen: u32, tracked: bool) -> MapPoint {
        MapPoint {
            position: Vec3::new(x, 0.0, 1.0),
            looks: None,
            tracked,
            last_seen,
            opened: 0.05,
        }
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
        let patch = Patch::cut(&image, w, h, 30, 25).unwrap();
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
    fn patches_at_the_edge_or_without_contrast_are_refused() {
        let (w, h) = (40, 40);
        let image = picture(w, h, 0);
        assert!(Patch::cut(&image, w, h, 3, 20).is_none());
        assert!(Patch::cut(&image, w, h, 20, 36).is_none());
        let patch = Patch::cut(&image, w, h, 20, 20).unwrap();
        assert!(patch.likeness(&image, w, h, 2, 20).is_none());
        let flat = vec![128u8; w * h];
        assert!(patch.likeness(&flat, w, h, 20, 20).is_none());
        assert!(Patch::cut(&flat, w, h, 20, 20)
            .unwrap()
            .likeness(&image, w, h, 20, 20)
            .is_none());
    }
}
