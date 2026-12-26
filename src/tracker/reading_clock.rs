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
use std::collections::VecDeque;

/// So many of the last arrivals are held against each other: two seconds.
const KEPT: usize = 120;
/// Fewer than this say too little.
const LEAST: usize = 30;
/// Two readings this close together, in milliseconds, were not taken so.
const TOGETHER_MS: f64 = 4.0;
/// Nothing for so long, in milliseconds: the readings begin anew.
const SILENCE_MS: f64 = 250.0;

#[derive(Default)]
pub(super) struct ReadingClock {
    arrivals: VecDeque<f64>,
    /// Two have come together: the stamps are those of the arrivals.
    waits: bool,
    given: f64,
}

impl ReadingClock {
    /// When the reading that is stamped `arrived` was taken.
    pub(super) fn taken(&mut self, arrived: f64) -> f64 {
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
