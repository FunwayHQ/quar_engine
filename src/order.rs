//! Putting things in order. The standard library's sort is compiled anew for
//! every kind of thing sorted and every way of comparing: forty places here
//! came to a sixth of the WebAssembly. All of them go through the one below
//! instead, by a number each thing has.

/// The order of the numbers in `keys`, smallest first, ties as they came:
/// which place each of them has now.
#[inline(never)]
fn order_of(mut keys: Vec<(f64, u32)>) -> Vec<(f64, u32)> {
    keys.sort_unstable_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    keys
}

/// Sort `items` by a number each of them has, smallest first. Those with the
/// same number stay in the order they came, so that sorting by a second
/// number first and by the first one after gives both.
pub fn sort_by<T>(items: &mut [T], number: impl Fn(&T) -> f64) {
    // (A zero is a zero, whichever way it was come to.)
    let keys = items
        .iter()
        .enumerate()
        .map(|(place, item)| (number(item) + 0.0, place as u32))
        .collect();
    let mut order = order_of(keys);
    // Each thing makes way for the one that belongs in its place, round and
    // round until it comes to its own. (Looked for from every place anew, a
    // grainy picture's 40,000 corners took 25 ms to be put in order.)
    for start in 0..items.len() {
        let mut place = start;
        loop {
            let from = std::mem::replace(&mut order[place].1, place as u32) as usize;
            if from == start || from == place {
                break;
            }
            items.swap(place, from);
            place = from;
        }
    }
}

/// Numbers, smallest first.
#[inline(never)]
pub fn sort(numbers: &mut [f64]) {
    let keys = numbers.iter().map(|&number| (number, 0)).collect();
    for (number, (sorted, _)) in numbers.iter_mut().zip(order_of(keys)) {
        *number = sorted;
    }
}

/// The middle one of some numbers (of an even count, the greater of the two
/// in the middle); none of none. They are left in order.
pub fn middle_of(numbers: &mut [f64]) -> Option<f64> {
    sort(numbers);
    numbers.get(numbers.len() / 2).copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn things_are_put_in_order_as_a_stable_sort_does() {
        let mut state = 1u32;
        let mut next = move || {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            state >> 16
        };
        for count in [0usize, 1, 2, 3, 19, 20, 21, 200, 3000] {
            for many in [3, 50, 60_000] {
                let mut things: Vec<(u32, usize)> =
                    (0..count).map(|k| (next() % many, k)).collect();
                let mut expected = things.clone();
                expected.sort_by_key(|thing| thing.0);
                sort_by(&mut things, |thing| f64::from(thing.0));
                assert_eq!(things, expected, "{count} of {many}");

                expected.sort_by_key(|thing| std::cmp::Reverse(thing.0));
                sort_by(&mut things, |thing| -f64::from(thing.0));
                assert_eq!(things, expected, "{count} of {many}, the other way");
            }
        }
    }

    #[test]
    fn a_zero_with_a_sign_is_a_zero() {
        let mut things = [(0.0, 1), (-0.0, 2), (0.0, 3)];
        sort_by(&mut things, |thing| thing.0);
        assert_eq!(things.map(|thing| thing.1), [1, 2, 3]);
    }

    #[test]
    fn numbers_and_their_middle() {
        assert_eq!(middle_of(&mut []), None);
        assert_eq!(middle_of(&mut [4.0, -1.0, 3.0]), Some(3.0));
        let mut numbers = [4.0, f64::INFINITY, -1.0, 3.0];
        assert_eq!(middle_of(&mut numbers), Some(4.0));
        assert_eq!(numbers, [-1.0, 3.0, 4.0, f64::INFINITY]);
    }
}
