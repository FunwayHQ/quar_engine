//! The points' steps from one picture to the next, looked through before
//! anything is built on them. The gyroscope says how the phone turned, so all
//! that is left of a still thing's step points along one way: the phone's. A
//! step that does not is a corner taken for another, or something that moves.

use super::{at_of, Seen};
use crate::tracker::essential_pure::rotation_from_vector;
use crate::tracker::linalg::{Mat3, Vec3};
use crate::tracker::rotation_fit::pairs;

/// About one pixel of a picture 640 wide, as a slope.
const PIXEL: f64 = 1.0 / 457.0;
/// A step this far from one of a still thing is a wrong one. (Asked for a
/// pixel, one point in eleven was thrown out at every picture, those near by
/// first, whose steps are longest: and they say how large everything is. A
/// walk along a gallery then went faster and faster, up to three times as
/// fast as it was walked.)
const MOST: f64 = 3.0 * PIXEL;
/// Fewer steps than this say nothing of each other.
const LEAST: usize = 8;
/// Pairs of steps tried for the way.
const PAIRS: usize = 60;

struct Step {
    before: Vec3,
    now: Vec3,
}

/// How the points stepped: with the turn, and along which way (none where the
/// phone only turned).
#[derive(Clone, Copy)]
struct Motion {
    turn: Mat3,
    way: Option<Vec3>,
}

impl Motion {
    /// How far a step is from one that a still thing makes (as a slope).
    fn off(&self, step: &Step) -> f64 {
        let normal = step.before.cross(&(self.turn * step.now));
        let moved = normal.norm();
        let Some(way) = &self.way else {
            return moved;
        };
        let across = way.cross(&step.before).norm();
        if across < 0.05 {
            // Along the way itself a step may go anywhere, but not far.
            return moved.min(MOST);
        }
        (way.dot(&normal).abs() / across).min(moved)
    }

    /// How many steps it explains, those within `loose` counting by half and
    /// more.
    fn explains(&self, steps: &[Step], loose: f64) -> f64 {
        steps
            .iter()
            .map(|step| 1.0 / (1.0 + (self.off(step) / loose).powi(2)))
            .sum()
    }

    /// The turn a little better, by all the steps that agree within `loose`.
    fn turn_improved(&mut self, steps: &[Step], loose: f64, doubt: f64) -> Option<()> {
        let mut held = Mat3::identity() * (2.0 * PIXEL / doubt).powi(2);
        let mut pull = Vec3::zero();
        let mut told = |slope: Vec3, off: f64, weight: f64| {
            pull = pull + slope * (-weight * off);
            held = held + Mat3::outer(&slope, &slope) * weight;
        };
        for step in steps {
            let now = self.turn * step.now;
            if let Some(way) = &self.way {
                let normal = way.cross(&step.before);
                let across = normal.norm();
                if across < 0.05 {
                    continue;
                }
                let normal = normal * (1.0 / across);
                let off = normal.dot(&now);
                told(now.cross(&normal), off, agrees(off, loose));
            } else {
                let off = now - step.before;
                let weight = agrees(off.norm(), loose);
                for k in 0..3 {
                    let mut axis = [0.0; 3];
                    axis[k] = 1.0;
                    let axis = Vec3::from_array(axis);
                    told(now.cross(&axis), axis.dot(&off), weight);
                }
            }
        }
        self.turn = rotation_from_vector(&(held.inverse()? * pull)) * self.turn;
        Some(())
    }

    /// And the way, most nearly square to all the steps' normals.
    fn way_improved(&mut self, steps: &[Step], loose: f64) {
        let Some(mut way) = self.way else { return };
        let mut scatter = Mat3::zeros();
        for step in steps {
            let normal = step.before.cross(&(self.turn * step.now));
            let weight = agrees(self.off(step), loose);
            scatter = scatter + Mat3::outer(&normal, &normal) * weight;
        }
        let trace = scatter.data[0][0] + scatter.data[1][1] + scatter.data[2][2];
        let scatter = scatter + Mat3::identity() * (1e-4 * trace + 1e-12);
        if let Some(inverse) = scatter.inverse() {
            for _ in 0..6 {
                way = (inverse * way).normalize();
            }
            self.way = Some(way);
        }
    }
}

fn agrees(off: f64, loose: f64) -> f64 {
    1.0 / (1.0 + (off / loose).powi(2)).powi(2)
}

/// Which of the points `now` came there by a step that no still thing makes,
/// the phone having turned by `turn` since `before`, at `rate` (radians per
/// second). None where most would have: then it is the turn that is wrong.
pub(super) fn not_of_a_still_thing(
    before: &[Seen],
    now: &[Seen],
    turn: Mat3,
    rate: f64,
) -> Vec<bool> {
    let mut wrong = vec![false; now.len()];
    let sight = |at: [f64; 2]| Vec3::new(at[0], at[1], 1.0).normalize();
    let mut whose = Vec::new();
    let mut steps = Vec::new();
    for (k, seen) in now.iter().enumerate() {
        if let Some(was) = at_of(before, seen.track) {
            whose.push(k);
            steps.push(Step {
                before: sight(before[was].at),
                now: sight(seen.at),
            });
        }
    }
    let count = steps.len();
    if count < LEAST {
        return wrong;
    }

    // The readings' clock may be a little out yet.
    let loose = PIXEL + 0.002 * rate;
    let mut motion = Motion { turn, way: None };
    let mut best = motion.explains(&steps, loose);
    for (i, j) in pairs(count, PAIRS) {
        let normal = |k: usize| steps[k].before.cross(&(turn * steps[k].now));
        let way = normal(i).cross(&normal(j));
        if way.norm() < 1e-9 {
            continue;
        }
        let tried = Motion {
            turn,
            way: Some(way.normalize()),
        };
        let explained = tried.explains(&steps, loose);
        if explained > best + 1.0 {
            best = explained;
            motion = tried;
        }
    }
    for round in 0..6 {
        let loose = if round < 3 { loose } else { PIXEL };
        if motion
            .turn_improved(&steps, loose, 0.002 + 0.004 * rate)
            .is_none()
        {
            break;
        }
        motion.way_improved(&steps, loose);
    }

    let mut many = 0;
    for (step, &k) in steps.iter().zip(&whose) {
        wrong[k] = motion.off(step) > MOST;
        many += usize::from(wrong[k]);
    }
    if many * 2 > count {
        wrong.fill(false);
    }
    wrong
}
