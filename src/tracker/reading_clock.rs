//! When a motion reading was truly taken.
//!
//! An iPhone measures its motion every 16.667 ms and never leaves one out,
//! but tells the page when the page has a moment, and stamps the event with
//! that moment: on a recording made while the page was busy one reading in
//! ten was stamped 12 ms late or more, the latest 42 ms, and one in twelve
//! came in the same instant as the one before it. Speeds are summed from
//! these times, so a quick swing came out as another swing.
//!
//! What is late can only be late: a line laid under the last two seconds of
//! arrivals touches those that were told at once, and the reading's own
//! place on it is when it was taken, to within a millisecond.
//!
//! Chrome on Android asks for the latest reading at each moment it stamps,
//! so its times are right as they are. It never gives two in one instant; so
//! the stamps are gone by until two come so close together (`TOGETHER_MS`)
//! that one of them must have waited.
//!
//! A page that stood still hears of all it missed at once, stamped with that
//! one moment: on an iPhone 16 readings after a silence of 275 ms, 40 after
//! 681, 49 after 838. (Of 123 silences of more than a tenth of a second that
//! ended with four readings or more together, on its recordings, 113 were
//! filled to within two readings.) Taken as they are stamped, a turn of most
//! of a second would have been over in fifty milliseconds. So what comes after
//! a silence is kept until the last of it is there (`Readings`), and spread
//! over the silence.
use std::collections::VecDeque;

/// So many of the last arrivals are held against each other: two seconds.
const KEPT: usize = 120;
/// Fewer than this say too little.
const LEAST: usize = 30;
/// Two readings this close together, in milliseconds, were not taken so.
const TOGETHER_MS: f64 = 4.0;
/// Nothing for so long, in milliseconds: the readings begin anew.
const SILENCE_MS: f64 = 250.0;
/// Nothing for so long: what comes next may be all that was missed.
const LATE_AFTER_MS: f64 = 100.0;
/// They fill the silence if at most so many are missing.
const MISSING: f64 = 2.0;
/// An iPhone's readings are so far apart (ms).
const USUAL_MS: f64 = 50.0 / 3.0;

/// What a sensor told: which one, when the page heard of it, and what.
#[derive(Clone, Copy)]
pub(super) struct Told {
    pub sensor: Sensor,
    pub t_ms: f64,
    pub values: [f64; 7],
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Sensor {
    Turning,
    Felt,
    Held,
}

/// The clocks of the three sensors, and what came after a silence, until the
/// last of it is there.
#[derive(Default)]
pub(super) struct Readings {
    clocks: [ReadingClock; 3],
    late: Vec<Told>,
}

impl Readings {
    /// A reading as the page heard of it; what can be handed on now, with the
    /// times at which it was taken.
    pub(super) fn hear(&mut self, told: Told) -> Vec<Told> {
        let mut ready = Vec::new();
        if self
            .late
            .last()
            .is_some_and(|last| !(0.0..TOGETHER_MS).contains(&(told.t_ms - last.t_ms)))
        {
            ready = self.all_there();
        }
        let clock = &mut self.clocks[told.sensor as usize];
        let silent = clock.arrivals.back().map_or(0.0, |last| told.t_ms - last);
        if !self.late.is_empty() || silent > LATE_AFTER_MS {
            self.late.push(told);
        } else {
            let t_ms = clock.taken(told.t_ms);
            ready.push(Told { t_ms, ..told });
        }
        ready
    }

    /// Nothing more is to be waited for: another reading has come later, or a
    /// picture.
    #[inline(never)]
    pub(super) fn all_there(&mut self) -> Vec<Told> {
        let mut late = std::mem::take(&mut self.late);
        for sensor in [Sensor::Turning, Sensor::Felt, Sensor::Held] {
            let clock = &mut self.clocks[sensor as usize];
            let count = late.iter().filter(|told| told.sensor == sensor).count() as f64;
            let of_it = late.iter_mut().filter(|told| told.sensor == sensor);
            let Some(&before) = clock.arrivals.back() else {
                of_it.for_each(|told| told.t_ms = clock.taken(told.t_ms));
                continue;
            };
            let mut ends = f64::NAN;
            let mut every = USUAL_MS;
            for (i, told) in of_it.enumerate() {
                if i == 0 {
                    ends = told.t_ms;
                    if ends - before > (count + MISSING) * USUAL_MS {
                        // Some are lost for good: those that came are the last.
                        *clock = ReadingClock::default();
                    } else {
                        every = every.min((ends - before) / count);
                    }
                }
                told.t_ms = clock.taken(ends - (count - 1.0 - i as f64) * every);
            }
        }
        late
    }
}

#[derive(Default)]
struct ReadingClock {
    arrivals: VecDeque<f64>,
    /// Two have come together: the stamps are those of the arrivals.
    waits: bool,
    given: f64,
}

impl ReadingClock {
    /// When the reading that is stamped `arrived` was taken.
    #[inline(never)]
    fn taken(&mut self, arrived: f64) -> f64 {
        if !arrived.is_finite() {
            return arrived;
        }
        let last = self.arrivals.back().copied();
        if last.is_some_and(|last| !(0.0..SILENCE_MS).contains(&(arrived - last))) {
            *self = Self::default();
        } else if last.is_some_and(|last| arrived - last < TOGETHER_MS) {
            self.waits = true;
        }
        self.arrivals.push_back(arrived);
        if self.arrivals.len() > KEPT {
            self.arrivals.pop_front();
        }
        let mut taken = arrived;
        if self.waits && self.arrivals.len() >= LEAST {
            taken = self.under(self.arrivals.len() - 1).min(arrived);
            taken = taken.max(self.given + 1.0);
        }
        self.given = taken;
        taken
    }

    /// The line under the arrivals, at the reading numbered `at`.
    fn under(&self, at: usize) -> f64 {
        // Their lower hull; of its edges the one over the middle, which is
        // held by arrivals of both halves.
        let mut hull: Vec<(f64, f64)> = Vec::with_capacity(16);
        for (i, &t) in self.arrivals.iter().enumerate() {
            let i = i as f64;
            while let [.., a, b] = hull[..] {
                if (b.1 - a.1) * (i - a.0) < (t - a.1) * (b.0 - a.0) {
                    break;
                }
                hull.pop();
            }
            hull.push((i, t));
        }
        let middle = self.arrivals.len() as f64 / 2.0;
        let edge = hull
            .partition_point(|p| p.0 < middle)
            .clamp(1, hull.len() - 1);
        let (a, b) = (hull[edge - 1], hull[edge]);
        b.1 + (b.1 - a.1) / (b.0 - a.0) * (at as f64 - b.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const EVERY: f64 = 50.0 / 3.0;

    /// How late a busy page hears of a reading: at most, in one of three
    /// frames; the next ones wait behind it. Whole milliseconds, as Safari's.
    fn told(k: usize, before: f64) -> f64 {
        let taken = 1000.0 + k as f64 * EVERY;
        let busy = match k % 7 {
            0 => 41.0,
            3 => 12.0,
            5 => 3.0,
            _ => 0.4,
        };
        (taken + busy).max(before).floor()
    }

    #[test]
    fn late_readings_are_put_where_they_were_taken() {
        let mut clock = ReadingClock::default();
        let (mut before, mut last) = (0.0, 0.0);
        for k in 0..600 {
            let stamp = told(k, before);
            before = stamp;
            let taken = clock.taken(stamp);
            if k > 60 {
                assert!(taken > last, "reading {k} is not after the one before it");
                let off = taken - (1000.0 + k as f64 * EVERY);
                assert!(off.abs() < 1.5, "reading {k} is {off:.1} ms off");
            }
            last = taken;
        }
    }

    /// Readings of all three sensors, one every `EVERY`, heard at once but for
    /// a page that stands still from the 100th for `missed` of them, of which
    /// it hears the last `kept` as it wakes. Of each sensor the greatest error
    /// of a time from then on.
    fn slept(missed: usize, kept: usize) -> [f64; 3] {
        let mut readings = Readings::default();
        let mut out = Vec::new();
        for k in 0..300 {
            let (first, woke) = (100, 100 + missed);
            if (first..woke - kept).contains(&k) {
                continue;
            }
            let at = 1000.0 + k.max(if k < first { 0 } else { woke - 1 }) as f64 * EVERY;
            for sensor in [Sensor::Turning, Sensor::Felt, Sensor::Held] {
                // (Before that two came together: it is known that they wait.)
                let t_ms = if k == 50 { at + EVERY - 1.0 } else { at };
                let values = [k as f64; 7];
                out.extend(readings.hear(Told {
                    sensor,
                    t_ms,
                    values,
                }));
            }
        }
        out.extend(readings.all_there());
        let mut worst = [0.0f64; 3];
        for told in out.iter().filter(|told| told.values[0] >= 100.0) {
            let off = told.t_ms - (1000.0 + told.values[0] * EVERY);
            worst[told.sensor as usize] = worst[told.sensor as usize].max(off.abs());
        }
        let heard = out.iter().filter(|told| told.sensor == Sensor::Felt);
        assert_eq!(heard.count(), 300 - missed + kept);
        worst
    }

    #[test]
    fn what_a_page_missed_is_spread_over_the_silence() {
        // All of it, or the last sixty of eighty, as an iPhone has it; or the
        // newest alone, as on Android.
        for (missed, kept) in [(8, 8), (24, 24), (50, 50), (80, 60), (40, 1)] {
            let worst = slept(missed, kept);
            assert!(
                worst.iter().all(|off| *off < 1.5),
                "{kept} of {missed}: {worst:?} ms off"
            );
        }
    }

    #[test]
    fn stamps_that_never_come_together_are_kept() {
        let mut clock = ReadingClock::default();
        for k in 0..300 {
            let stamp = 1000.0 + k as f64 * EVERY + f64::from(k % 5) * 2.0;
            assert_eq!(clock.taken(stamp), stamp);
        }
    }

    #[test]
    fn after_a_silence_or_by_another_clock_it_begins_anew() {
        let mut clock = ReadingClock::default();
        let mut before = 0.0;
        for k in 0..200 {
            before = told(k, before);
            clock.taken(before);
        }
        for stamp in [before + 5000.0, before + 5016.0, 40.0, 57.0] {
            assert_eq!(clock.taken(stamp), stamp);
        }
    }
}
