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
/// It puts the world in metres where the accelerometer's own filter comes to
/// the same (within this much, a logarithm) and this little of it may be
/// wrong.
const THE_SAME: f64 = 0.1;
const SURE: f64 = 0.15;
/// Or where it has said the same (within this much) for so long (s), and takes
/// the phone for no odd one (`Solver::oddness`). Over 71 starts on a phone
/// metres came 3 s sooner by that, off by 5% and not 7 (one in ten by 15, not
/// 21): the filter was 10 to 40% long, and sure of it. (On a walk it is the
/// solver that swings from step to step, and the two agree sooner.)
const STEADY: f64 = 0.05;
const STEADY_FOR: f64 = 0.7;
const ODD: f64 = 10.0;
/// Or at once, where only this little of it may be wrong, and the filter has
/// nothing against it: rooms came into metres 2 s sooner by that.
const VERY_SURE: f64 = 0.07;
/// The filter still says no where the two are this far apart (a logarithm),
/// and by so many times as much as it may be wrong.
const AT_ODDS: (f64, f64) = (0.5, 3.0);
/// It has a word only where it may be wrong by less than this (a logarithm).
/// Until then nobody is believed: a tracker that has just begun anew has a
/// solver that has too. (Begun 164 times in two rooms, the world came into
/// metres before the filter knew anything in 15, twice too large in three of
/// those and by a fifth in a fourth; at worst by 11% in the others.)
const HAS_A_WORD: f64 = 0.5;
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
/// But where the nine alone come to this much for so long (s) it is no phone
/// at all, and on a walk too the solver is not heard, and begins again with
/// the lens it was told. (Two of 50 starts in the middle of a walk were still
/// at 74 and 98 after eight seconds, with the camera 17 cm ahead of the
/// accelerometer and a lens 9% long; one went 45% too far ever after. The
/// others were under 30 within three seconds, and under 5 within eight.)
const NO_PHONE: f64 = 50.0;
const NO_PHONE_FOR: f64 = 1.5;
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

/// So fast the camera may go off its place (m/s), and so fast with fewer
/// points than this to follow; noted every so many pictures.
const GOES_OFF: f64 = 0.03;
const GOES_OFF_BLIND: f64 = 0.5;
const SEES: usize = 20;
const OUT_NOTED: u32 = 30;

/// A turn and a shift: how the solver's world lies in the tracker's, or how
/// the camera is held in it and where it is.
type Lie = (Mat3, Vec3);

pub(super) struct Together {
    pub solver: Solver,
    /// Which way it was told that the accelerometer counts (`Metres::counted`).
    counted: f64,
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
    /// How far off the place may be by now (m, `GOES_OFF`), and by which
    /// pictures it was how much.
    off: f64,
    off_by: Vec<(u32, f64)>,
    /// When it last ran (ms).
    ran_ms: f64,
    /// How long it has looked as if it had begun wrong (s).
    odd_s: f64,
    /// And how long as if there were no such phone (s).
    no_phone_s: f64,
    /// How fast the phone has gone of late (m/s, `OF_LATE`).
    pace: f64,
    /// What it has said a unit is (a logarithm), and since when (ms).
    said: (f64, f64),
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
            counted: 0.0,
            laid: None,
            led: None,
            arrears: Arrears::default(),
            so_far: SoFar::default(),
            alone_s: 0.0,
            off: 0.0,
            off_by: Vec::new(),
            ran_ms: f64::NEG_INFINITY,
            odd_s: 0.0,
            no_phone_s: 0.0,
            pace: 0.0,
            said: (f64::INFINITY, 0.0),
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

    /// How far off its place the camera may have gone since `frame` (m).
    pub fn off_since(&self, frame: u32) -> f64 {
        let until = self.off_by.partition_point(|by| by.0 <= frame);
        self.off - until.checked_sub(1).map_or(0.0, |k| self.off_by[k].1)
    }

    /// The picture `frame`, `seconds` after the last, with so many points
    /// followed into it.
    pub fn follows(&mut self, frame: u32, points: usize, seconds: f64) {
        let fast = if points < SEES {
            GOES_OFF_BLIND
        } else {
            GOES_OFF
        };
        self.off += seconds * fast;
        if frame.is_multiple_of(OUT_NOTED) {
            self.off_by.push((frame, self.off));
        }
    }

    /// A picture `seconds` after the last, on the map or without it.
    pub fn on_the_map(&mut self, on_it: bool, seconds: f64) {
        self.alone_s = if on_it || self.led.is_none() {
            0.0
        } else {
            self.alone_s + seconds
        };
    }

    /// Whether it has said for a while that a unit is this many metres, now
    /// (ms); and that of a phone that is not odd.
    fn holds_to(&mut self, unit: Option<f64>, now: f64) -> bool {
        let log = unit.map_or(f64::INFINITY, f64::ln);
        let as_before = (log - self.said.0).abs() < STEADY;
        if !as_before {
            self.said = (log, now);
        }
        as_before && now - self.said.1 >= 1000.0 * STEADY_FOR && self.solver.oddness() < ODD
    }

    /// Whether the solver is not to be heard, as it looks to have begun wrong;
    /// after a while of that it begins again. `sizes` is how far its size is
    /// from the filter's (`apart`), and `seconds` how long since the picture
    /// before.
    fn is_not_heard(&mut self, sizes: f64, seconds: f64) -> bool {
        self.pace = (self.pace * (-seconds / OF_LATE).exp()).max(self.solver.speed());
        let oddness = self.solver.oddness();
        let looks = self.looks(oddness, sizes, seconds);
        if matches!(looks, Looks::Wrong | Looks::LikeNoPhone) {
            self.odd_s = 0.0;
            self.no_phone_s = 0.0;
            self.solver.begin_again();
        }
        if looks == Looks::LikeNoPhone {
            self.solver.forget_the_lens();
        }
        looks != Looks::Well
    }

    /// What is to be made of a solver this odd, for so long by now.
    fn looks(&mut self, oddness: f64, sizes: f64, seconds: f64) -> Looks {
        let counted = |on: bool, so_far: f64| if on { so_far + seconds } else { 0.0 };
        self.odd_s = counted(began_wrong(oddness, sizes, self.pace), self.odd_s);
        self.no_phone_s = counted(oddness > NO_PHONE, self.no_phone_s);
        if self.no_phone_s > NO_PHONE_FOR {
            Looks::LikeNoPhone
        } else if self.odd_s > TOO_ODD_FOR {
            Looks::Wrong
        } else if oddness > NO_PHONE {
            Looks::Doubtful
        } else {
            Looks::Well
        }
    }
}

/// How a solver looks that has begun: well, or not to be heard for now; as if
/// it had begun wrong; or that, with a phone there cannot be.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Looks {
    Well,
    Doubtful,
    Wrong,
    LikeNoPhone,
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
/// if it can say, and whether it `holds` to that; the filter as well, and
/// whether it is `sure`, and both have to have a word. Alone the filter is
/// heard where there is no solver and the phone is moved.
fn first_metre(
    told: Option<(f64, f64)>,
    (by_filter, filter_doubt): (f64, f64),
    holds: bool,
    sure: bool,
    alone: bool,
) -> Option<f64> {
    let Some((unit, doubt)) = told else {
        return (sure && alone).then_some(by_filter);
    };
    let apart = (unit / by_filter).ln().abs();
    let near = AT_ODDS.1 * filter_doubt;
    let heard = filter_doubt < HAS_A_WORD;
    let agreed = sure && apart < THE_SAME;
    let known = !sure && doubt < VERY_SURE && apart < THE_SAME + near;
    let held = holds && apart < AT_ODDS.0 + near;
    (doubt < SURE && heard && (agreed || known || held)).then_some(unit)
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
        // (Told of half its readings upside down, it had the walk before
        // metres up to 10 m from where that went.)
        let counted = self.metres.counted();
        let upside_down = ours.counted * counted < 0.0;
        ours.counted = counted;
        let mut read = self.gyro.read_since(ours.solver.gyro_to_ms);
        if upside_down || read.is_none() && ours.solver.runs() {
            // Without the gyroscope there is no telling a turn from a step.
            ours.solver = ours.solver.anew();
            if ours.laid.take().is_some() {
                self.metres.is_left_in_metres();
            }
            read = self.gyro.read_since(ours.solver.gyro_to_ms);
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
                    faint: track.faint,
                }
            })
            .collect();
        let picture = Picture {
            frame: self.frame_count,
            at_ms,
            seen,
        };
        let hoped_for = self.metres.feels() && self.gyro.status() != GyroStatus::None;
        let felt = self.metres.felt_since(ours.solver.felt_to_ms);
        let (Some((delay_ms, gyro)), Some(felt)) = (read, felt) else {
            if hoped_for {
                ours.arrears.wait(picture);
            }
            return;
        };
        ours.solver
            .told(delay_ms, &gyro, &felt, ours.laid.is_some());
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
            let at_ms = self.previous_frame_time_ms.unwrap_or(0.0);
            self.together
                .so_far
                .stood(self.frame_count, at_ms, held, place);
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
            let known = solver.unit().filter(|unit| unit.1 < SURE);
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
            if self.together.is_not_heard(sizes, seconds) {
                told = None;
            }
            let alone = now - self.together.ran_ms > SILENT && self.metres.moves();
            let sure = self.metres.sure();
            let holds = self.together.holds_to(told.map(|told| told.0), now);
            if let Some(unit) = first_metre(told, (by_filter, doubt), holds, sure, alone) {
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
                && doubt < SURE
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
    use super::{apart, began_wrong, first_metre, Looks, Together};

    /// What the two said in recorded sessions as metres came, or could have.
    #[test]
    fn metres_come_by_the_solver_where_it_holds_to_what_it_says() {
        let (told, filter) = (Some((0.859, 0.059)), (0.914, 0.046));
        assert_eq!(first_metre(told, filter, false, true, false), Some(0.859));
        assert_eq!(first_metre(told, filter, true, false, false), Some(0.859));
        // (As sure as that it is heard at once.)
        assert_eq!(first_metre(told, filter, false, false, false), Some(0.859));
        let less = Some((0.859, 0.09));
        assert_eq!(first_metre(less, filter, false, false, false), None);
        // The filter a quarter long and sure of it, the solver right.
        let (told, filter) = (Some((0.448, 0.102)), (0.553, 0.05));
        assert_eq!(first_metre(told, filter, false, true, false), None);
        assert_eq!(first_metre(told, filter, true, true, false), Some(0.448));
        // The filter knows nothing yet, or next to nothing: both began anew a
        // moment ago. And then a little.
        for (filter, first) in [(f64::INFINITY, None), (0.6, None), (0.4, Some(0.3))] {
            let told = Some((0.3, 0.05));
            assert_eq!(first_metre(told, (0.5, filter), true, false, false), first);
        }
        // No gyroscope, so no solver.
        let alone = first_metre(None, (0.3, 0.04), false, true, true);
        assert_eq!(alone, Some(0.3));
    }

    #[test]
    fn the_solver_holds_to_what_it_has_said_for_a_while() {
        let mut ours = Together::new(None);
        // (Half a second of one size, then of another, and on.)
        let at = |k: u32| f64::from(k) * 33.0;
        let said = |k: u32| Some(if k < 15 { 0.3 } else { 0.4 });
        for k in 0..60 {
            let holds = ours.holds_to(said(k), at(k));
            assert_eq!(holds, k >= 15 && at(k) - at(15) >= 700.0, "at {k}");
        }
        assert!(!ours.holds_to(None, at(60)));
        assert!(!ours.holds_to(said(61), at(61)));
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

    /// The first four seconds of three starts in the middle of a walk, at a
    /// walker's pace: how odd the solver was each half second.
    #[test]
    fn on_a_walk_it_is_not_heard_as_long_as_it_takes_the_phone_for_none_there_is() {
        let looks = |odd: [f64; 8]| {
            let mut ours = Together::new(None);
            ours.pace = 1.0;
            odd.map(|odd| (0..15).fold(Looks::Well, |_, _| ours.looks(odd, 0.0, 1.0 / 30.0)))
        };
        // It came to its senses, as most do; at the worst of 48 so.
        assert_eq!(looks([30.0; 8]), [Looks::Well; 8]);
        let soon = looks([60.0, 44.0, 20.0, 9.0, 2.0, 1.0, 1.0, 0.0]);
        assert_eq!(soon[0], Looks::Doubtful);
        assert_eq!(soon[1..], [Looks::Well; 7]);
        // It never did: 45% too far, for the whole walk.
        let never = looks([77.0; 8]);
        assert_eq!(never[..2], [Looks::Doubtful; 2]);
        assert!(never[2..4].contains(&Looks::LikeNoPhone));
    }

    /// Three minutes on, a place may be 5 m further off than that and more;
    /// with points to follow all the while, or for all but ten seconds.
    #[test]
    fn a_place_can_be_so_far_off_and_no_further() {
        let mut ours = Together::new(None);
        let (each, all) = (1.0 / 30.0, 180 * 30);
        for frame in 1..=all {
            let blind = (3000..3300).contains(&frame);
            ours.follows(frame, if blind { 3 } else { 150 }, each);
        }
        assert!(ours.off_since(all) < 0.05);
        assert!((ours.off_since(all - 30 * 60) - 1.8).abs() < 0.05);
        assert!((ours.off_since(0) - (170.0 * 0.03 + 5.0)).abs() < 0.05);
    }

    #[test]
    fn metres_wait_where_the_solver_is_unsure_or_the_two_are_at_odds() {
        // Held still over the code: the solver cannot say.
        let still = first_metre(None, (0.344, 0.066), false, true, false);
        assert_eq!(still, None);
        // Begun in quick motion, the tracker lost: 87 metres to a unit.
        let lost = first_metre(Some((86.8, 0.066)), (1.25, 0.656), true, false, false);
        assert_eq!(lost, None);
        let unsure = first_metre(Some((0.3, 0.2)), (0.3, 0.04), true, true, false);
        assert_eq!(unsure, None);
    }
}
