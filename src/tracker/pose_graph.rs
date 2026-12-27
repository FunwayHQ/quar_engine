//! Corrections spread along the way the camera walked.
//!
//! When the tracker comes back to a part of the map it left a while ago and
//! finds itself out of place against it, it knows how far it has drifted by
//! now: the move that puts the camera of the moment where that older part
//! says it is. Everything mapped since the older part was left was mapped on
//! the way, and drifted by less the earlier it was mapped. Moved as one
//! piece by the drift at the end, as it used to be, what was mapped early on
//! (and what was hung there) lands as far out of place as it had been right.
//!
//! So the tracker remembers its keyframes, each with where its camera was
//! when it was begun (`Keyframe`), and every point and anchor knows the
//! frame it was placed in. A correction then becomes a move for each
//! keyframe of the walk (`spread`): none for the last keyframe before the
//! walk left the older part, which stays where it is, the whole of it for
//! the camera of the moment, and in between as little as lets each step
//! from one keyframe to the next stay as it was followed. What was placed in
//! the frames between two keyframes takes the move between theirs
//! (`Spread::at`).
//!
//! This is a pose graph of the simplest kind, a chain with its two ends
//! known, solved the way such chains usually are: the turn and the scale
//! first, then the places. Each step from one keyframe to the next takes an
//! equal share, as each brings the same chance of drift with it. (Shared out
//! by the length of the steps instead, so that a turn on the spot took none
//! of the camera's place, what was hung on the second wall came back 0.5 to
//! 3.3 px from its place in the six simulated walks round a room that needed
//! the most correction, where with equal shares it came back 0.3 to 1.9 px
//! from it: a wall is mapped over many keyframes, and the fewer of the
//! correction's shares fall between them, the less its parts are moved
//! apart.)

use super::essential_pure::rotation_from_vector;
use super::gyro::rotation_vector;
use super::linalg::{Mat3, Vec3};

/// A keyframe as the map remembers it.
#[derive(Debug, Clone)]
pub(crate) struct Keyframe {
    /// The frame it was begun in.
    pub frame: u32,
    /// Where its camera was, in the world.
    pub centre: Vec3,
    /// The part of the map the tracker stood on when it was begun; it moves
    /// with that part, as the points do.
    pub island: u32,
    /// Whether the tracker came to it from the keyframe before by following
    /// the picture, so that the step between the two is what the picture
    /// showed. Not after the picture was lost, a frame that could not be
    /// matched, or a pose that leapt onto the map.
    pub joined: bool,
    /// How much of a change in how long a unit is found to be now goes for
    /// what was mapped then: all of it (1) while nothing has slipped since.
    pub share: f64,
}

/// A move of the world: turned by `turn`, made `size` times larger about
/// the origin, then shifted by `shift`.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Move {
    pub turn: Mat3,
    pub size: f64,
    pub shift: Vec3,
}

impl Move {
    pub fn none() -> Self {
        Self {
            turn: Mat3::identity(),
            size: 1.0,
            shift: Vec3::zero(),
        }
    }

    pub fn apply(&self, position: &Vec3) -> Vec3 {
        self.turn
            .mul_vec(position)
            .scale(self.size)
            .add(&self.shift)
    }

    /// Part way from `self` (`share` 0) to `other` (1).
    fn towards(&self, other: &Self, share: f64) -> Self {
        let between = rotation_vector(&self.turn.transpose().mul(&other.turn));
        Self {
            turn: self.turn.mul(&rotation_from_vector(&between.scale(share))),
            size: self.size * (other.size / self.size).powf(share),
            shift: self.shift.scale(1.0 - share).add(&other.shift.scale(share)),
        }
    }
}

/// A correction spread along a walk: a move for each keyframe of it, by the
/// frame the keyframe was begun in, ending with the camera of the moment.
#[derive(Debug, Clone)]
pub(crate) struct Spread {
    moves: Vec<(u32, Move)>,
}

impl Spread {
    /// These moves, by the frames they are for (oldest first, one at least).
    pub fn of(moves: Vec<(u32, Move)>) -> Self {
        Self { moves }
    }

    /// The move for what was placed in `frame`: that of the last keyframe
    /// begun no later, part way to the next one's as the frames between
    /// them go by. Before the first, the first's (none); after the last,
    /// the last's.
    pub fn at(&self, frame: u32) -> Move {
        let after = self.moves.partition_point(|(begun, _)| *begun <= frame);
        if after == 0 {
            return self.moves[0].1;
        }
        let (from, ref before) = self.moves[after - 1];
        let Some((to, next)) = self.moves.get(after) else {
            return *before;
        };
        let share = (frame - from) as f64 / (*to - from).max(1) as f64;
        before.towards(next, share)
    }

    /// The keyframes the correction was spread over (the first, which
    /// stays, and the camera of the moment are not counted).
    pub fn keyframes(&self) -> usize {
        self.moves.len().saturating_sub(2)
    }
}

/// Spread the move `end`, which puts the camera of the moment (in frame
/// `now_frame`, at `now`) where it should be, along the keyframes `chain`
/// (oldest first: `(frame, centre)`), the first of which stays where it is.
/// `None` for a chain without keyframes, with a step that goes back in
/// time, or with a move that is no move of the world.
pub(crate) fn spread(
    chain: &[(u32, Vec3)],
    now_frame: u32,
    now: &Vec3,
    end: &Move,
) -> Option<Spread> {
    let steps = chain.len();
    if steps == 0 || !end.size.is_finite() || end.size <= 0.0 {
        return None;
    }
    // The keyframes, then the camera of the moment.
    let node = |i: usize| chain.get(i).copied().unwrap_or((now_frame, *now));
    if (1..=steps).any(|i| node(i).0 < node(i - 1).0) {
        return None;
    }
    // The turn and the size, spread evenly along the chain.
    let turned = rotation_vector(&end.turn);
    let turn = |i: usize| rotation_from_vector(&turned.scale(i as f64 / steps as f64));
    let size = |i: usize| end.size.powf(i as f64 / steps as f64);
    // Each step as it was followed, turned and sized as the keyframe it
    // starts from is.
    let walked = |i: usize| {
        turn(i - 1)
            .mul_vec(&node(i).1.sub(&node(i - 1).1))
            .scale(size(i - 1))
    };
    // What that leaves between the first keyframe and where the camera
    // should be now is shared out evenly.
    let mut left = end.apply(now).sub(&node(0).1);
    for i in 1..=steps {
        left = left.sub(&walked(i));
    }
    let each = left.scale(1.0 / steps as f64);

    let mut moves = Vec::with_capacity(steps + 1);
    moves.push((node(0).0, Move::none()));
    let mut placed = node(0).1;
    for i in 1..steps {
        placed = placed.add(&walked(i)).add(&each);
        let (turn, size) = (turn(i), size(i));
        let shift = placed.sub(&turn.mul_vec(&node(i).1).scale(size));
        moves.push((node(i).0, Move { turn, size, shift }));
    }
    // The camera of the moment takes the correction itself.
    moves.push((now_frame, *end));
    Some(Spread { moves })
}

/// A walk whose steps were taken too short: every keyframe of `chain` (oldest
/// first: `(frame, centre, size)`) and what was mapped by it made `size` times
/// larger, and each step between two of them by what lies half way between
/// theirs. The first stays where it is. `None` for a chain without keyframes.
pub(crate) fn grown(chain: &[(u32, Vec3, f64)]) -> Option<Spread> {
    let mut moves: Vec<(u32, Move)> = Vec::with_capacity(chain.len());
    let (_, mut was, mut larger) = *chain.first()?;
    let mut now = was;
    for &(frame, centre, size) in chain {
        now = now.add(&centre.sub(&was).scale((larger * size).sqrt()));
        (was, larger) = (centre, size);
        moves.push((
            frame,
            Move {
                turn: Mat3::identity(),
                size,
                shift: now.sub(&centre.scale(size)),
            },
        ));
    }
    Some(Spread { moves })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn turn_about_y(angle: f64) -> Mat3 {
        rotation_from_vector(&Vec3::new(0.0, angle, 0.0))
    }

    fn walk(steps: usize, length: f64) -> Vec<(u32, Vec3)> {
        (0..steps)
            .map(|i| (10 * i as u32, Vec3::new(length * i as f64, 0.0, 0.0)))
            .collect()
    }

    #[test]
    fn the_first_keyframe_stays_and_the_camera_takes_the_whole_correction() {
        let chain = walk(5, 0.2);
        let now = Vec3::new(1.0, 0.0, 0.0);
        let end = Move {
            turn: turn_about_y(0.05),
            size: 1.1,
            shift: Vec3::new(0.02, -0.01, 0.03),
        };
        let spread = spread(&chain, 50, &now, &end).unwrap();
        let first = spread.at(0);
        assert!(first.apply(&chain[0].1).sub(&chain[0].1).norm() < 1e-12);
        let last = spread.at(50);
        assert!(last.apply(&now).sub(&end.apply(&now)).norm() < 1e-12);
        assert_eq!(spread.keyframes(), 4);
    }

    #[test]
    fn a_shift_is_shared_out_along_an_even_walk() {
        // A walk of even steps, out by a shift at its end: each keyframe is
        // moved by its share of the walk.
        let chain = walk(5, 0.2);
        let now = Vec3::new(1.0, 0.0, 0.0);
        let shift = Vec3::new(0.0, 0.0, 0.1);
        let end = Move {
            turn: Mat3::identity(),
            size: 1.0,
            shift,
        };
        let spread = spread(&chain, 50, &now, &end).unwrap();
        for (i, (frame, centre)) in chain.iter().enumerate() {
            let moved = spread.at(*frame).apply(centre).sub(centre);
            let expected = shift.scale(i as f64 / 5.0);
            assert!(
                moved.sub(&expected).norm() < 1e-12,
                "keyframe {i} moved by {moved:?}"
            );
        }
        // Half way between two keyframes, half way between their moves.
        let between = spread.at(15).apply(&Vec3::zero());
        let expected = shift.scale(0.3);
        assert!(between.sub(&expected).norm() < 1e-12);
    }

    #[test]
    fn each_step_takes_an_equal_share_however_long() {
        // Two keyframes on the spot (turning), then a walk: the shift at
        // the end is shared out a step at a time.
        let chain = vec![
            (0, Vec3::zero()),
            (10, Vec3::zero()),
            (20, Vec3::zero()),
            (30, Vec3::new(0.5, 0.0, 0.0)),
        ];
        let now = Vec3::new(1.0, 0.0, 0.0);
        let end = Move {
            turn: Mat3::identity(),
            size: 1.0,
            shift: Vec3::new(0.0, 0.0, 0.1),
        };
        let spread = spread(&chain, 40, &now, &end).unwrap();
        for (i, (frame, centre)) in chain.iter().enumerate() {
            let moved = spread.at(*frame).apply(centre).z;
            assert!((moved - 0.1 * i as f64 / 4.0).abs() < 1e-12, "{i}: {moved}");
        }
    }

    #[test]
    fn a_turn_at_the_end_bends_the_walk_by_degrees() {
        // The camera ends turned by a few degrees about where it stands,
        // and the walk is bent to suit: each step turned by its share, the
        // walk's start where it was, its end where the correction puts it.
        let chain = walk(4, 0.25);
        let now = Vec3::new(1.0, 0.0, 0.0);
        let angle = 0.04;
        let turn = turn_about_y(angle);
        // About the camera of the moment.
        let end = Move {
            turn,
            size: 1.0,
            shift: now.sub(&turn.mul_vec(&now)),
        };
        let spread = spread(&chain, 40, &now, &end).unwrap();
        // Every step keeps its length, and turns by a share of the angle.
        let mut placed: Vec<Vec3> = chain
            .iter()
            .map(|(frame, centre)| spread.at(*frame).apply(centre))
            .collect();
        placed.push(end.apply(&now));
        let mut lengths = Vec::new();
        for pair in placed.windows(2) {
            lengths.push(pair[1].sub(&pair[0]).norm());
        }
        let longest = lengths.iter().cloned().fold(0.0, f64::max);
        let shortest = lengths.iter().cloned().fold(f64::MAX, f64::min);
        assert!(longest - shortest < 1e-3, "{lengths:?}");
        let turns: Vec<f64> = chain
            .iter()
            .map(|(frame, _)| rotation_vector(&spread.at(*frame).turn).y)
            .collect();
        for (i, turned) in turns.iter().enumerate() {
            assert!((turned - angle * i as f64 / 4.0).abs() < 1e-9);
        }
    }

    #[test]
    fn a_drift_in_scale_is_spread_as_well() {
        let chain = walk(3, 0.5);
        let now = Vec3::new(1.5, 0.0, 0.0);
        let end = Move {
            turn: Mat3::identity(),
            size: 1.21,
            shift: Vec3::zero(),
        };
        let spread = spread(&chain, 30, &now, &end).unwrap();
        assert!((spread.at(10).size - 1.1f64.powf(2.0 / 3.0)).abs() < 1e-9);
        // The walk ends where the correction puts the camera.
        let last = spread.at(30).apply(&now);
        assert!(last.sub(&end.apply(&now)).norm() < 1e-12);
    }

    #[test]
    fn a_walk_that_slipped_half_way_is_put_right_from_there_on() {
        // A metre a step; from the third keyframe on everything was mapped
        // at half its size, the steps as well.
        let chain: Vec<(u32, Vec3, f64)> = [
            (0, 0.0, 1.0),
            (10, 1.0, 1.0),
            (20, 2.0, 1.0),
            (21, 2.0, 2.0),
            (30, 2.5, 2.0),
            (40, 3.0, 2.0),
        ]
        .iter()
        .map(|&(frame, x, size)| (frame, Vec3::new(x, 0.0, 0.0), size))
        .collect();
        let spread = grown(&chain).unwrap();
        let moved = |frame: u32, x: f64| spread.at(frame).apply(&Vec3::new(x, 0.0, 0.0)).x;
        // What was mapped before stays, wherever it lies.
        assert!((moved(5, 3.0) - 3.0).abs() < 1e-12);
        // The camera is where it truly went, and a thing half a unit ahead
        // of it is a whole one ahead.
        assert!((moved(40, 3.0) - 4.0).abs() < 1e-12);
        assert!((moved(40, 3.5) - 5.0).abs() < 1e-12);
        assert!((moved(30, 2.5) - 3.0).abs() < 1e-12);
        assert!(grown(&[]).is_none());
    }

    #[test]
    fn a_chain_that_goes_back_in_time_is_refused() {
        let chain = vec![(10, Vec3::zero()), (5, Vec3::new(0.1, 0.0, 0.0))];
        let end = Move::none();
        assert!(spread(&chain, 20, &Vec3::zero(), &end).is_none());
        assert!(spread(&[], 20, &Vec3::zero(), &end).is_none());
    }
}
