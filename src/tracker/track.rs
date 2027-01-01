//! A point being followed from frame to frame.
//!
//! A track is what ties the pieces of the tracker together: optical flow
//! moves it, the pose solvers read it, and once it has been seen from two
//! places far enough apart it is given a place in the map.

use super::linalg::{Mat3, Vec2, Vec3};
use super::types::Point2;

/// Where and from which pose a track was seen at some earlier moment, kept
/// so that the point can be placed in the world once the camera has moved
/// far enough from there.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Sighting {
    /// The frame it was seen in.
    pub frame: u32,
    /// Camera-to-world rotation at that moment.
    pub rotation: Mat3,
    /// The camera's position at that moment.
    pub centre: Vec3,
    /// Where the point was seen, in normalized image coordinates.
    pub at: Vec2,
}

/// One followed point.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Track {
    /// Its number, by which the solver knows it (`window.rs`); 0 until it
    /// has been told of it.
    pub number: u32,
    /// Where it is in the current frame, in pixels.
    pub point: Point2,
    /// Where it was in the keyframe; `None` if it was found later.
    pub keyframe_point: Option<Point2>,
    /// How many frames running it has disagreed with the camera's motion.
    pub misses: u8,
    /// Its place in the map, once it has one.
    pub map_point: Option<u32>,
    /// How many frames running it has not been where its map point says.
    pub map_misses: u8,
    /// An earlier sighting to place it in the world from.
    pub first_seen: Option<Sighting>,
    /// Where it was seen from when it was last placed in the map. A phone
    /// swung to and fro is as far from there at the other end of its swing
    /// as it ever gets, and twice as far as from the middle, where most
    /// points are first seen.
    pub placed_from: Option<Sighting>,
    /// How far apart in direction its two sight lines were when it was last
    /// placed in the map, in radians: the wider, the surer its distance.
    pub placed_at: f64,
    /// How like its map point it looked when it was last looked at in a
    /// sharp picture: the point's number, the likeness, and the frame.
    pub looked: Option<(u32, f32, u32)>,
    /// Set if its map point had been out of view for a good while when this
    /// followed point took it up: the point's number, the frame it had last
    /// been seen in before that, and the frame it was taken up in.
    pub returned: Option<(u32, u32, u32)>,
    /// It hardly stands out from what is about it (`take_fainter`).
    pub faint: bool,
}

impl Track {
    /// A track starting at `point`, not yet in the keyframe or the map.
    pub fn new(point: Point2) -> Self {
        Self {
            number: 0,
            point,
            keyframe_point: None,
            misses: 0,
            map_point: None,
            map_misses: 0,
            first_seen: None,
            placed_from: None,
            placed_at: 0.0,
            looked: None,
            returned: None,
            faint: false,
        }
    }

    /// The earlier sightings it is placed from, for when the world they were
    /// noted in is moved or made larger.
    pub fn sightings_mut(&mut self) -> impl Iterator<Item = &mut Sighting> {
        self.first_seen.iter_mut().chain(&mut self.placed_from)
    }

    /// Those sightings were noted from a pose that was wrong, or of another
    /// point.
    pub fn forget_sightings(&mut self) {
        self.first_seen = None;
        self.placed_from = None;
    }
}
