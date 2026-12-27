//! The tracker and the solver of the camera and the sensors together
//! (`window.rs`). At first the tracker says where the camera is, and the
//! solver how long its units are: the points it has placed are held against
//! the map's. Once the world is in metres and the solver sure of its own
//! size it leads: its world is laid into the tracker's where the two have
//! the camera, and from there on the pose is the solver's. The map goes on
//! being made from it, names the points for it, and has the last word where
//! a part of it is found again: there the two are laid together anew.

use super::so_far::{Arrears, Picture, SoFar};
use super::*;
use crate::tracker::window::{Seen, Solver, LENS_HELD};

/// The solver leads once it knows its size this well (a share), and the
/// tracker's units are metres within this much (a logarithm).
const LEADS_KNOWING: f64 = 0.12;
const LEADS_WITHIN: f64 = 0.08;
/// Its word alone puts the world in metres where this little of it may be
/// wrong; where the accelerometer's own filter comes to the same (within
/// this much, a logarithm), this little.
const SURE: f64 = 0.07;
const SURE_TOGETHER: f64 = 0.15;
const THE_SAME: f64 = 0.1;
/// Not sure of it yet, that filter still says no where the two are further
/// apart than that by so many times as much as it may be wrong.
const AT_ODDS: f64 = 3.0;
/// The filter alone is heard where the solver has not run for this long (ms):
/// for want of a gyroscope, and not because it has just begun anew. (A phone
/// held still over a printed code: the solver said for ten seconds that it
/// did not know by a quarter, lost its way, and in that picture the filter
/// had its way, sure to a fifteenth. Its metre was 1.4 times too long.)
const SILENT: f64 = 2_000.0;
/// The solver may have begun wrong, and what it made of its first second it
/// does not let go of. (With the phone moved a little to and fro close over a
/// printed code it took the accelerometer to sit 6 cm from where it sits, and
/// had a metre at half its length, sure of that to a twelfth, for the minute
/// and a half it ran.) So until the world is in metres it begins again where
/// it has taken the phone for one there hardly is for so long (s): where the
/// squares of nine numbers (`Solver::oddness`), and that of how far its size is
/// from the filter's (`apart`), add up to this much.
const TOO_ODD: f64 = 20.0;
const TOO_ODD_FOR: f64 = 0.5;
const LEAST_APART: f64 = 0.03;
/// That is only for a phone that stays about one place: one that has gone no
/// faster than this (m/s) of late, a speed counting for less by a factor of e
/// in so long (s). Held over a printed code it goes at 0.24 at most, a walker
/// at 0.8 and more. On a walk it is the filter that errs, and what the solver
/// learned as the walk began does not come again: along one hall one that was
/// right began again twelve times.
const STAYS: f64 = 0.3;
const OF_LATE: f64 = 10.0;
/// The world has come away from metres where it is out by this much at the
/// least (a logarithm), and by twice what may be wrong; and no sooner than the
/// solver would be heard on them at all. (Begun anew on what moved with a hand
/// before the lens, half unsure of its size, it made a sheet of paper six
/// times as large.)
const OUT: f64 = 0.04;

/// The solver's world is moved towards where the map has the camera, by most
/// of the way in this long (s) while the solver is sure of its size: it
/// knows best how the phone goes on into what is not mapped yet, the map
/// where it was before. Where the solver may be this much out or more (a
/// share), the map alone says where the camera is.
const LEANS_OVER: f64 = 1.0;
const LEANS_WHOLLY: f64 = 0.06;

/// Led for this long with nothing of the map in view (s), the tracker is
/// adrift: the solver goes on well, but the place is to be recognised when
/// it comes back into view.
const ADRIFT_AFTER: f64 = 1.0;

/// A turn and a shift: how the solver's world lies in the tracker's, or how
/// the camera is held in it and where it is.
type Lie = (Mat3, Vec3);

pub(super) struct Together {
    pub solver: Solver,
    /// While the solver leads.
    laid: Option<Lie>,
    /// Where it has the camera at this picture, if it leads.
    pub led: Option<Lie>,
    /// The pictures it has still to be told of, and the walk until the world
    /// is in metres (`so_far.rs`).
    arrears: Arrears,
    pub so_far: SoFar,
    /// How long it has led with nothing of the map followed (s).
    alone_s: f64,
    /// When it last ran (ms).
    ran_ms: f64,
    /// How long it has looked as if it had begun wrong (s).
    odd_s: f64,
    /// How fast the phone has gone of late (m/s, `OF_LATE`).
    pace: f64,
    /// It has been told of this picture.
    asked: bool,
    /// How many times as long as was told the tracker takes the lens to be.
    pub lens: f64,
    /// That is not changed any more; and how far it may be wrong, if it was
    /// found and not only told (a share).
    pub lens_settled: bool,
    pub lens_found: Option<f64>,
    /// The next track's number.
    next: u32,
}

impl Together {
    pub fn new(lens_within: Option<f64>) -> Self {
        Self {
            solver: Solver::new(1.0, lens_within.unwrap_or(LENS_HELD)),
            laid: None,
            led: None,
            arrears: Arrears::default(),
            so_far: SoFar::default(),
            alone_s: 0.0,
            ran_ms: f64::NEG_INFINITY,
            odd_s: 0.0,
            pace: 0.0,
            asked: false,
            lens: 1.0,
            lens_settled: false,
            lens_found: None,
            next: 1,
        }
    }

    /// Whether the solver has led for a while without the map.
    pub fn adrift(&self) -> bool {
        self.alone_s >= ADRIFT_AFTER
    }

    /// A picture `seconds` after the last, on the map or without it.
    pub fn on_the_map(&mut self, on_it: bool, seconds: f64) {
        self.alone_s = if on_it || self.led.is_none() {
            0.0
        } else {
            self.alone_s + seconds
        };
    }

    /// Whether the solver has looked for a while as if it had begun wrong; if
    /// so, it begins again. `sizes` is how far its size is from the filter's
    /// (`apart`), and `seconds` how long since the picture before.
    fn begins_again(&mut self, sizes: f64, seconds: f64) -> bool {
        self.pace = (self.pace * (-seconds / OF_LATE).exp()).max(self.solver.speed());
        self.odd_s = if began_wrong(self.solver.oddness(), sizes, self.pace) {
            self.odd_s + seconds
        } else {
            0.0
        };
        let again = self.odd_s > TOO_ODD_FOR;
        if again {
            self.odd_s = 0.0;
            self.solver.begin_again();
        }
        again
    }
}

/// Whether the solver looks to have begun wrong, by how odd a phone it takes
/// this one to be, how far its size is from the filter's (`apart`), and how
/// fast the phone has gone of late.
fn began_wrong(oddness: f64, sizes: f64, pace: f64) -> bool {
    pace < STAYS && oddness + sizes * sizes > TOO_ODD
}

/// How far apart two sizes of a unit are, against how far off they may be.
fn apart(one: (f64, f64), other: (f64, f64)) -> f64 {
    (one.0 / other.0).ln() / one.1.hypot(other.1).max(LEAST_APART)
}

/// How many metres a unit is, once that is known well enough to put the world
/// in metres. The solver says how many and how far that may be wrong (`told`),
/// if it can say; the filter as well, and whether it is `sure`. Alone it is
/// heard where there is no solver and the phone is moved.
fn first_metre(
    told: Option<(f64, f64)>,
    (by_filter, filter_doubt): (f64, f64),
    sure: bool,
    alone: bool,
) -> Option<f64> {
    let Some((unit, doubt)) = told else {
        return (sure && alone).then_some(by_filter);
    };
    // Two that count otherwise and come to the same are sure sooner than
    // either; and where they do not come to the same, one of them is wrong,
    // and it is too soon.
    let (enough, near) = if sure {
        (SURE_TOGETHER, THE_SAME)
    } else {
        (SURE, THE_SAME + AT_ODDS * filter_doubt)
    };
    (doubt < enough && (unit / by_filter).ln().abs() < near).then_some(unit)
}

impl Tracker6DoF {
    /// This picture, with the points followed into it, told to the solver.
    pub(super) fn ask_the_solver(&mut self, tracks: &mut [Track]) {
        let ours = &mut self.together;
        if std::mem::replace(&mut ours.asked, true) {
            return;
        }
        ours.led = None;
        for track in tracks.iter_mut().filter(|track| track.number == 0) {
            track.number = ours.next;
            ours.next += 1;
        }
        let Some(at_ms) = self.previous_frame_time_ms else {
            return;
        };
        let read = self.gyro.read_since(ours.solver.gyro_to_ms);
        if read.is_none() && ours.solver.runs() {
            // Without the gyroscope there is no telling a turn from a step.
            let (lens, within) = ours.solver.lens();
            ours.solver = Solver::new(lens, within);
            if ours.laid.take().is_some() {
                self.metres.is_left_in_metres();
            }
        }
        let lens = ours.lens;
        let seen = tracks
            .iter()
            .map(|track| {
                let at = self
                    .camera
                    .normalize_point(track.point.x as f64, track.point.y as f64);
                Seen {
                    track: track.number,
                    // (What is mapped while the gyroscope is on trial goes.)
                    name: track.map_point.filter(|_| read.is_some()).unwrap_or(0),
                    // (The solver goes on by the lens that was told.)
                    at: [at.x * lens, at.y * lens],
                }
            })
            .collect();
        let picture = Picture {
            frame: self.frame_count,
            at_ms,
            seen,
        };
        let on_trial = self.gyro.status() == GyroStatus::Checking;
        let hoped_for = self.metres.feels() && (on_trial || read.is_some());
        let felt = self.metres.felt_since(ours.solver.felt_to_ms);
        let (Some((delay_ms, gyro)), Some(felt)) = (read, felt) else {
            if hoped_for {
                ours.arrears.wait(picture);
            }
            return;
        };
        ours.solver.told(delay_ms, &gyro, &felt);
        for picture in ours.arrears.next(picture) {
            ours.solver.frame(picture.at_ms, picture.seen);
            if self.metres.wanted() {
                ours.so_far
                    .solved(picture.frame, picture.at_ms, &ours.solver);
            }
        }
        if ours.arrears.any() {
            return;
        }
        let pose = ours.solver.pose();
        if pose.is_none() && ours.laid.take().is_some() {
            self.metres.is_left_in_metres();
        }
        if let (Some((turn, shift)), Some((held, place))) = (&ours.laid, pose) {
            ours.led = Some((*turn * held, *turn * place + *shift));
        }
    }

    /// Stand where the solver has the camera, if it leads.
    pub(super) fn stand_where_it_says(&mut self) {
        let Some((held, place)) = &self.together.led else {
            return;
        };
        self.current_pose.rotation = rotation_matrix_to_quaternion(held);
        self.current_pose.translation = [place.x as f32, place.y as f32, place.z as f32];
        if self.frame_report.mode != "restarted" {
            self.frame_report.mode = "travelled";
        }
        self.frame_report.travel_share = 1.0;
    }

    /// The map has the camera where the tracker now stands, and the solver
    /// where it leads to: its world is moved a little towards the map's.
    /// Without that it crept away from what is mapped, and the same sheet
    /// of paper read up to a hundredth longer from one mark to the next.
    /// And unsure of its size, as it is while it settles and again while
    /// the phone is held still, it moved in other lengths than the map's: a
    /// door just put down was 5 px off as one walked up to it, not one.
    pub(super) fn lean_on_the_map(&mut self) {
        let ours = &mut self.together;
        let (Some((held, place)), Some((turn, _)), Some((_, own))) =
            (ours.led, ours.laid, ours.solver.pose())
        else {
            return;
        };
        let share = 1.0 - (-self.since_the_last_s / LEANS_OVER).exp();
        let unsure = (ours.solver.size_doubt() / LEANS_WHOLLY).powi(2).min(1.0);
        let share = share + (1.0 - share) * unsure;
        let by_map = quaternion_to_mat3(&self.current_pose.rotation);
        let off = rotation_vector(&(by_map * held.transpose()));
        let bend = rotation_from_vector(&(off * share));
        let there = place + (pose_position(&self.current_pose) - place) * share;
        let turn = bend * turn;
        ours.laid = Some((turn, there - turn * own));
        ours.led = Some((bend * held, there));
    }

    /// The solver's world laid into the tracker's so that both have the
    /// camera where the tracker now has it. From the next picture on the
    /// solver leads.
    pub(super) fn lay_the_worlds_together(&mut self) {
        self.together.led = None;
        self.together.laid = self.together.solver.pose().map(|(held, place)| {
            let turn = quaternion_to_mat3(&self.current_pose.rotation) * held.transpose();
            (turn, pose_position(&self.current_pose) - turn * place)
        });
    }

    /// After each picture: the solver is told how the tracker has the
    /// camera, and the points it has placed are held against the map's.
    pub(super) fn compare_with_the_solver(&mut self) {
        let mut tracks = std::mem::take(&mut self.tracks);
        self.ask_the_solver(&mut tracks);
        self.tracks = tracks;
        self.together.asked = false;
        if self.metres.wanted() {
            let place = pose_position(&self.current_pose);
            let held = quaternion_to_mat3(&self.current_pose.rotation);
            self.together.so_far.stood(self.frame_count, held, place);
        }
        if self.together.arrears.any() {
            return;
        }

        self.take_the_lens();
        let held = quaternion_to_mat3(&self.current_pose.rotation);
        let relied_on = matches!(self.frame_report.mode, "travelled" | "turned");
        let keyframe = self.frame_report.new_keyframe || self.keyframe_frame == self.frame_count;
        let ours = &mut self.together;
        ours.solver
            .tracker_has(relied_on.then_some(&held), keyframe);
        if ours.laid.is_none() && !self.map_tracking {
            return;
        }
        let camera = pose_position(&self.current_pose);
        let (map, island) = (&self.map, self.island);
        ours.solver.compare(|name| {
            let point = map.get(name).filter(|point| point.island == island)?;
            Some((point.position - camera).norm())
        });
        let unit = ours.solver.unit();
        if let Some((unit, _)) = unit {
            ours.so_far.told_the_unit(self.frame_count, unit);
        }
        if ours.laid.is_some() {
            if let Some((unit, doubt)) = unit {
                self.grow_what_is_in_view(unit.ln(), doubt);
            }
            return;
        }
        let known = ours.solver.size_doubt() < LEADS_KNOWING;
        let near = |unit: (f64, f64)| unit.0.ln().abs() < LEADS_WITHIN;
        if self.metres.units() == Units::Metres && known && unit.is_some_and(near) {
            self.lay_the_worlds_together();
        }
    }

    /// How far the phone came since the keyframe by what it felt, in the
    /// world's units.
    pub(super) fn way_since_the_keyframe(&self) -> Option<Vec3> {
        let solver = &self.together.solver;
        let unit = if self.metres.units() == Units::Metres {
            Some(1.0)
        } else {
            let known = solver.unit().filter(|unit| unit.1 < SURE_TOGETHER);
            known.map(|unit| unit.0)
        };
        let way = || Some(solver.way(self.previous_frame_time_ms?)? * (1.0 / unit?));
        way().or_else(|| self.metres.way())
    }

    /// Put the world in metres once it is clear how large its units are, and
    /// keep it there: where the size has slipped, at the next keyframe, the
    /// part of the map the tracker stands on is made larger or smaller, or
    /// the walk from where it slipped (`slip.rs`). While the solver leads
    /// the map is kept in metres another way (`grow_what_is_in_view`).
    pub(super) fn measure_metres(&mut self) {
        let (by_filter, doubt) = self.metres.unit();
        self.frame_report.metres_doubt = if doubt.is_finite() { doubt as f32 } else { 0.0 };
        let runs = self.together.solver.runs();
        let now = self.previous_frame_time_ms.unwrap_or(0.0);
        if runs {
            self.together.ran_ms = now;
        }
        let relied_on = matches!(self.frame_report.mode, "travelled" | "turned");
        if !relied_on {
            self.together.so_far.astray(self.frame_count);
        }
        if !relied_on || self.together.laid.is_some() {
            return;
        }
        let mut told = self.together.solver.unit();
        if self.metres.wanted() {
            let ours = &self.together;
            if told.is_none() && ours.solver.settled() && !ours.arrears.any() {
                // There is no map to hold it against yet, or none that
                // lasts: the way does as well.
                let way = ours.so_far.unit();
                told = way.map(|unit| (unit, ours.solver.size_doubt()));
            }
            let sizes = told.map_or(0.0, |told| apart(told, (by_filter, doubt)));
            let seconds = self.since_the_last_s;
            if self.together.begins_again(sizes, seconds) {
                told = None;
            }
            let alone = now - self.together.ran_ms > SILENT && self.metres.moves();
            let sure = self.metres.sure();
            if let Some(unit) = first_metre(told, (by_filter, doubt), sure, alone) {
                // (What is mapped goes further off with a longer lens.)
                let unit = unit / self.settle_the_lens();
                self.rescale_world(self.scale * unit as f32);
                self.lay_the_walk_so_far(unit);
                self.metres.settled();
                self.frame_report.metres_applied = unit as f32;
                // A unit is the solver's metre now: from here on it leads.
                if told.is_some() && self.together.solver.size_doubt() < LEADS_KNOWING {
                    self.lay_the_worlds_together();
                }
            }
            return;
        }
        // What is in metres is made larger or smaller only where the two say
        // the same, or where the filter is alone and sure. (With a phone held
        // still close to a printed code they did not. Each put right what it
        // took to be wrong, and the code went from 12.5 cm to 6, 20, 13 and 30.
        // It is 14.5 cm wide.)
        let out = match told {
            Some((unit, doubt)) => (self.metres.units() == Units::Metres
                && doubt < SURE_TOGETHER
                && (unit / by_filter).ln().abs() < THE_SAME
                && unit.ln().abs() > (2.0 * doubt).max(OUT))
            .then(|| (unit, self.metres.may_be_the_whole())),
            None if runs => None,
            None => self.metres.out_of_metres(),
        };
        let Some((unit, whole)) = out.filter(|_| self.frame_report.new_keyframe) else {
            return;
        };
        self.together.solver.forget_ratios();
        if whole {
            self.rescale_own_part(unit);
            self.metres.settled();
            self.measured_again += 1;
            self.frame_report.metres_applied = unit as f32;
            self.frame_report.metres_again = true;
        } else {
            self.spread_the_slip(unit);
            self.frame_report.metres_slipped = unit as f32;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{apart, began_wrong, first_metre};

    /// What the two said in recorded sessions as metres came.
    #[test]
    fn metres_come_by_two_that_agree_or_by_one_that_knows() {
        // Swayed over a printed code (true to 1%); and in a room.
        let agreed = first_metre(Some((0.859, 0.059)), (0.914, 0.046), true, false);
        assert_eq!(agreed, Some(0.859));
        let unsure = first_metre(Some((0.215, 0.069)), (0.207, 0.119), false, false);
        assert_eq!(unsure, Some(0.215));
        // The filter knows nothing yet.
        let first = first_metre(Some((0.3, 0.05)), (1.0, f64::INFINITY), false, false);
        assert_eq!(first, Some(0.3));
        // No gyroscope, so no solver.
        assert_eq!(first_metre(None, (0.3, 0.04), true, true), Some(0.3));
    }

    /// What the two said in recorded sessions and along a hall.
    #[test]
    fn a_solver_that_began_wrong_is_told_from_one_that_did_not() {
        // Held close over a printed code; a unit was 0.235 m.
        let short = apart((0.128, 0.084), (0.250, 0.05));
        assert!(began_wrong(7.5, short, 0.03));
        // Its clocks too far apart, and the camera too far ahead.
        assert!(began_wrong(18.4, -1.8, 0.05));
        // The filter 22% long, as it can be, the solver right.
        let long = apart((0.239, 0.05), (0.292, 0.08));
        assert!(!began_wrong(5.0, long, 0.05));
        // On a walk nothing is made of either.
        assert!(!began_wrong(1.8, -7.2, 1.18));
        assert!(!began_wrong(76.5, 0.0, 0.72));
        // It knows nothing yet; and the two are sure, and all but the same.
        assert_eq!(apart((0.239, 0.05), (1.0, f64::INFINITY)), 0.0);
        assert!(apart((0.239, 0.004), (0.245, 0.005)).abs() < 1.0);
    }

    #[test]
    fn metres_wait_where_one_is_unsure_or_the_two_are_at_odds() {
        // Held still over the code: the solver cannot say.
        assert_eq!(first_metre(None, (0.344, 0.066), true, false), None);
        // Begun in quick motion, the tracker lost: 87 metres to a unit.
        let lost = first_metre(Some((86.8, 0.066)), (1.25, 0.656), false, false);
        assert_eq!(lost, None);
        // Both sure, and of different things.
        assert_eq!(
            first_metre(Some((0.4, 0.05)), (0.3, 0.04), true, false),
            None
        );
        // Neither sure enough.
        assert_eq!(
            first_metre(Some((0.3, 0.1)), (0.3, 0.2), false, false),
            None
        );
    }
}
