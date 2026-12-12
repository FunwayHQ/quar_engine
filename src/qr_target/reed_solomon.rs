//! Reed-Solomon error correction over GF(256), as QR codes use it.
//!
//! A block is `data` codewords followed by `ec` check codewords, which
//! together are the coefficients of a polynomial (highest power first) that
//! is a multiple of the generator `(x - 1)(x - a)(x - a^2)...(x - a^(ec-1))`,
//! where `a` is the field's primitive element. Up to `ec / 2` wrong
//! codewords anywhere in the block can be found and put right.

/// The field's defining polynomial: x^8 + x^4 + x^3 + x^2 + 1.
const PRIMITIVE: u16 = 0x11D;

/// Powers of the primitive element (twice over, so that two logarithms can
/// be added without a reduction) and the logarithm of every element.
const fn tables() -> ([u8; 510], [u8; 256]) {
    let mut exp = [0u8; 510];
    let mut log = [0u8; 256];
    let mut value: u16 = 1;
    let mut power = 0;
    while power < 255 {
        exp[power] = value as u8;
        exp[power + 255] = value as u8;
        log[value as usize] = power as u8;
        value <<= 1;
        if value & 0x100 != 0 {
            value ^= PRIMITIVE;
        }
        power += 1;
    }
    (exp, log)
}

static TABLES: ([u8; 510], [u8; 256]) = tables();

fn mul(a: u8, b: u8) -> u8 {
    if a == 0 || b == 0 {
        return 0;
    }
    TABLES.0[TABLES.1[a as usize] as usize + TABLES.1[b as usize] as usize]
}

fn inverse(a: u8) -> u8 {
    debug_assert!(a != 0);
    TABLES.0[255 - TABLES.1[a as usize] as usize]
}

/// The primitive element to the power `n`.
fn alpha(n: usize) -> u8 {
    TABLES.0[n % 255]
}

/// Value of a polynomial (lowest power first) at `x`.
fn value_at(polynomial: &[u8], x: u8) -> u8 {
    polynomial
        .iter()
        .rev()
        .fold(0, |sum, &coefficient| mul(sum, x) ^ coefficient)
}

/// The block's value at each root of the generator: all zero for a block
/// without errors.
fn syndromes(block: &[u8], ec: usize) -> Vec<u8> {
    (0..ec)
        .map(|i| {
            let root = alpha(i);
            block.iter().fold(0, |sum, &byte| mul(sum, root) ^ byte)
        })
        .collect()
}

/// Put right the wrong codewords of a block whose last `ec` codewords are
/// its check codewords. Returns how many were wrong, or `None` if there are
/// more errors than the code can correct (the block is then left as it was).
pub fn correct(block: &mut [u8], ec: usize) -> Option<usize> {
    if ec == 0 || block.len() <= ec || block.len() > 255 {
        return None;
    }
    let syndrome = syndromes(block, ec);
    if syndrome.iter().all(|&s| s == 0) {
        return Some(0);
    }

    // Berlekamp-Massey: the shortest recurrence the syndromes obey. Its
    // polynomial has a root for every error, at the inverse of the error's
    // place value.
    let mut locator = vec![1u8];
    let mut previous = vec![1u8];
    let mut errors = 0usize;
    let mut shift = 1usize;
    let mut previous_gap = 1u8;
    for n in 0..ec {
        let mut gap = syndrome[n];
        for i in 1..=errors.min(locator.len() - 1) {
            gap ^= mul(locator[i], syndrome[n - i]);
        }
        if gap == 0 {
            shift += 1;
            continue;
        }
        let factor = mul(gap, inverse(previous_gap));
        let before = locator.clone();
        if locator.len() < previous.len() + shift {
            locator.resize(previous.len() + shift, 0);
        }
        for (i, &coefficient) in previous.iter().enumerate() {
            locator[i + shift] ^= mul(factor, coefficient);
        }
        if 2 * errors <= n {
            errors = n + 1 - errors;
            previous = before;
            previous_gap = gap;
            shift = 1;
        } else {
            shift += 1;
        }
    }
    while locator.len() > 1 && locator[locator.len() - 1] == 0 {
        locator.pop();
    }
    if errors == 0 || 2 * errors > ec || locator.len() - 1 != errors {
        return None;
    }

    // Where the errors are: every place whose inverse is a root.
    let length = block.len();
    let mut places = Vec::with_capacity(errors);
    for power in 0..length {
        if value_at(&locator, alpha(255 - power)) == 0 {
            places.push(power);
        }
    }
    if places.len() != errors {
        return None;
    }

    // How big each one is (Forney): the syndromes times the locator, cut
    // off at the number of check codewords, over the locator's derivative.
    let mut evaluator = vec![0u8; ec];
    for (i, &s) in syndrome.iter().enumerate() {
        for (j, &l) in locator.iter().enumerate() {
            if i + j < ec {
                evaluator[i + j] ^= mul(s, l);
            }
        }
    }
    // In this field the derivative keeps only the odd powers.
    let derivative: Vec<u8> = locator
        .iter()
        .enumerate()
        .skip(1)
        .map(|(i, &c)| if i % 2 == 1 { c } else { 0 })
        .collect();
    let mut corrected = block.to_vec();
    for &power in &places {
        let place = alpha(power);
        let at = alpha(255 - power);
        let slope = value_at(&derivative, at);
        if slope == 0 {
            return None;
        }
        let size = mul(place, mul(value_at(&evaluator, at), inverse(slope)));
        corrected[length - 1 - power] ^= size;
    }
    if syndromes(&corrected, ec).iter().any(|&s| s != 0) {
        return None;
    }
    block.copy_from_slice(&corrected);
    Some(errors)
}

/// The `ec` check codewords for `data`. (The engine only reads codes; this
/// is here for tests, and for anyone who wants to write one.)
pub fn check_codewords(data: &[u8], ec: usize) -> Vec<u8> {
    // The generator, highest power first.
    let mut generator = vec![1u8];
    for i in 0..ec {
        generator.push(0);
        let root = alpha(i);
        for k in (1..generator.len()).rev() {
            generator[k] ^= mul(generator[k - 1], root);
        }
    }
    // Remainder of the data, shifted up by `ec` places, divided by it.
    let mut remainder = vec![0u8; ec];
    for &byte in data {
        let lead = byte ^ remainder[0];
        remainder.rotate_left(1);
        remainder[ec - 1] = 0;
        for (k, r) in remainder.iter_mut().enumerate() {
            *r ^= mul(generator[k + 1], lead);
        }
    }
    remainder
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Lcg(u64);
    impl Lcg {
        fn next(&mut self) -> u64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            self.0 >> 33
        }
    }

    fn block(data_len: usize, ec: usize, rng: &mut Lcg) -> Vec<u8> {
        let data: Vec<u8> = (0..data_len).map(|_| rng.next() as u8).collect();
        let mut block = data.clone();
        block.extend(check_codewords(&data, ec));
        block
    }

    #[test]
    fn the_field_multiplies_as_it_should() {
        assert_eq!(mul(2, 2), 4);
        assert_eq!(mul(0x80, 2), 0x1D); // wraps through the defining polynomial
        assert_eq!(mul(0, 77), 0);
        for a in 1..=255u8 {
            assert_eq!(mul(a, inverse(a)), 1);
        }
        assert_eq!(alpha(0), 1);
        assert_eq!(alpha(255), 1);
    }

    #[test]
    fn the_check_codewords_of_a_known_block() {
        // The worked example in the QR standard (and in every tutorial):
        // "HELLO WORLD" as a version 1-M symbol.
        let data = [
            32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17,
        ];
        assert_eq!(
            check_codewords(&data, 10),
            vec![196, 35, 39, 119, 235, 215, 231, 226, 93, 23]
        );
    }

    #[test]
    fn a_clean_block_needs_nothing() {
        let mut rng = Lcg(1);
        let mut clean = block(19, 7, &mut rng);
        let before = clean.clone();
        assert_eq!(correct(&mut clean, 7), Some(0));
        assert_eq!(clean, before);
    }

    #[test]
    fn errors_up_to_half_the_check_codewords_are_put_right() {
        let mut rng = Lcg(7);
        for &(data_len, ec) in &[
            (19, 7),
            (16, 10),
            (9, 17),
            (55, 15),
            (44, 26),
            (108, 26),
            (15, 28),
            (68, 18),
        ] {
            for errors in 1..=ec / 2 {
                for _ in 0..20 {
                    let clean = block(data_len, ec, &mut rng);
                    let mut damaged = clean.clone();
                    let mut places: Vec<usize> = Vec::new();
                    while places.len() < errors {
                        let place = (rng.next() as usize) % damaged.len();
                        if !places.contains(&place) {
                            places.push(place);
                            damaged[place] ^= 1 + (rng.next() % 255) as u8;
                        }
                    }
                    assert_eq!(
                        correct(&mut damaged, ec),
                        Some(errors),
                        "{errors} errors in a ({data_len}, {ec}) block"
                    );
                    assert_eq!(damaged, clean);
                }
            }
        }
    }

    #[test]
    fn too_many_errors_are_reported_not_invented() {
        let mut rng = Lcg(99);
        let (data_len, ec) = (16, 10);
        let mut wrongly_fixed = 0;
        let trials = 300;
        for _ in 0..trials {
            let clean = block(data_len, ec, &mut rng);
            let mut damaged = clean.clone();
            // Two more errors than can be corrected.
            let mut places: Vec<usize> = Vec::new();
            while places.len() < ec / 2 + 2 {
                let place = (rng.next() as usize) % damaged.len();
                if !places.contains(&place) {
                    places.push(place);
                    damaged[place] ^= 1 + (rng.next() % 255) as u8;
                }
            }
            let before = damaged.clone();
            match correct(&mut damaged, ec) {
                None => assert_eq!(damaged, before, "an uncorrectable block is left alone"),
                // It can happen that the damage lands near another valid
                // block; that must be rare.
                Some(_) => {
                    assert_ne!(damaged, clean);
                    wrongly_fixed += 1;
                }
            }
        }
        assert!(
            wrongly_fixed * 50 < trials,
            "{wrongly_fixed} of {trials} blocks were 'corrected' into something else"
        );
    }
}
