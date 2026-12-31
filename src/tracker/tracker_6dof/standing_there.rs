//! A wall is carried on past what is mapped of it only where nothing else is
//! seen to stand there.
//!
//! A line of sight that meets no surface within its outline lands on a wall
//! continued, up to `WALL_GOES_ON` past its edge (`surfaces.rs`): a wall is
//! mapped where there are things on it to see, and pictures are hung between
//! them. In a furnished room that is a guess, and often a wrong one: a
//! cupboard ends, a door stands open, somebody's shelf sticks out. Over 408
//! such taps in two recorded rooms (TUM-VI 1 and 3) the place was typically
//! 18% too near or too far, and one in ten 94%, while the mapped points seen
//! round about the finger had it far better. So where those stand round it
//! and say one thing, and that is not the wall, the line lands as far off as
//! they are: 13 and 76%. (Asked to lie round it, or a tap on a bare wall just
//! above a sofa would land in the air over the cushions; and it is those that
//! say the one thing that have to, not the pictures left and right as well.)

use super::*;

/// The points heeded are followed now and lie no further from the line than
/// this share of the distance (19 degrees; 14 to 24 do as well).
const ABOUT: f64 = 0.35;
/// At least so many.
const FEWEST: usize = 3;
/// They say one thing where the middle half of them are as far off as each
/// other, give or take this share.
const AT_ONE: f64 = 0.35;
/// Of those that are as far off as the middle one, give or take this share,
/// some lie on every side: no gap round the line is wider than this (radians;
/// half a turn, and a little).
const LIKE_IT: f64 = 0.2;
const GAP: f64 = 3.2;
/// So near to the wall they are taken to be on it.
const THE_WALL: f64 = 0.1;

impl Tracker6DoF {
    /// `landing`, or where the points seen about the line say it should be.
    #[inline(never)]
    pub(super) fn unless_something_stands_there(
        &self,
        landing: Landing,
        origin: &Vec3,
        direction: &Vec3,
    ) -> Landing {
        if !landing.upright {
            return landing;
        }
        let any = if direction.x.abs() < 0.9 {
            Vec3::new(1.0, 0.0, 0.0)
        } else {
            Vec3::new(0.0, 1.0, 0.0)
        };
        let across = any.cross(direction).normalize();
        let along = direction.cross(&across);
        // Each as (how far along the line, how much it counts, on which side of
        // the line it lies).
        let mut about: Vec<(f64, f64, f64)> = Vec::new();
        for (_, point) in self.map.iter() {
            if !point.tracked || point.island != self.island {
                continue;
            }
            let way = point.position - *origin;
            let far = way.dot(direction);
            let (x, y) = (way.dot(&across), way.dot(&along));
            let beside = x.hypot(y) / far;
            if far > 0.0 && beside < ABOUT {
                about.push((far, (-(2.0 * beside / ABOUT).powi(2)).exp(), y.atan2(x)));
            }
        }
        if about.len() < FEWEST {
            return landing;
        }
        order::sort_by(&mut about, |&(far, _, _)| far);
        let n = about.len();
        if about[3 * n / 4].0 > about[n / 4].0 * (1.0 + AT_ONE) {
            return landing;
        }
        let mut left = about.iter().map(|&(_, counts, _)| counts).sum::<f64>() / 2.0;
        let middle = about.iter().find(|&&(_, counts, _)| {
            left -= counts;
            left <= 0.0
        });
        let distance = middle.map_or(landing.distance, |&(far, _, _)| far);
        if alike(distance, landing.distance, THE_WALL) {
            return landing;
        }
        let like_it = about.iter().filter(|at| alike(at.0, distance, LIKE_IT));
        let mut sides: Vec<f64> = like_it.map(|&(_, _, side)| side).collect();
        if widest_gap(&mut sides) > GAP {
            return landing;
        }
        Landing {
            kind: "points",
            surface: None,
            position: *origin + *direction * distance,
            distance,
            points: n as u32,
            ..landing
        }
    }
}

/// Whether two distances are the same, give or take a share.
fn alike(a: f64, b: f64, share: f64) -> bool {
    a < b * (1.0 + share) && b < a * (1.0 + share)
}

/// The widest gap between directions round a full turn.
fn widest_gap(sides: &mut [f64]) -> f64 {
    order::sort(sides);
    let (Some(first), Some(last)) = (sides.first(), sides.last()) else {
        return std::f64::consts::TAU;
    };
    let round = first + std::f64::consts::TAU - last;
    sides
        .windows(2)
        .fold(round, |gap, pair| gap.max(pair[1] - pair[0]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_gap_is_found_across_the_end_of_a_turn() {
        assert!((widest_gap(&mut [3.0, -3.0]) - 6.0).abs() < 1e-12);
        assert!((widest_gap(&mut [0.5, -2.0, 2.0]) - 2.5).abs() < 1e-12);
        assert!((widest_gap(&mut [1.0]) - std::f64::consts::TAU).abs() < 1e-12);
        assert!((widest_gap(&mut []) - std::f64::consts::TAU).abs() < 1e-12);
    }
}
