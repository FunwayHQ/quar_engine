//! Reading what a QR code says: from its grid of dark and light modules to
//! the text it holds.
//!
//! Versions 1 to 6 (21 to 41 modules a side), which is as far as a web
//! address needs, with numeric, alphanumeric and byte segments. Larger
//! symbols and kanji segments are not read.

use super::reed_solomon;

/// The largest version that is read.
pub const MAX_VERSION: u8 = 6;

/// Modules along one side of a symbol of this version.
pub fn modules_per_side(version: u8) -> usize {
    17 + 4 * version as usize
}

/// How much of a symbol may be damaged and still be read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    /// About 7% of the codewords.
    L,
    /// About 15%.
    M,
    /// About 25%.
    Q,
    /// About 30%.
    H,
}

impl Level {
    /// The letter the standard gives it.
    pub fn name(self) -> &'static str {
        match self {
            Level::L => "L",
            Level::M => "M",
            Level::Q => "Q",
            Level::H => "H",
        }
    }

    fn index(self) -> usize {
        match self {
            Level::L => 0,
            Level::M => 1,
            Level::Q => 2,
            Level::H => 3,
        }
    }
}

/// A symbol's modules: `true` is dark.
#[derive(Debug, Clone, PartialEq)]
pub struct Grid {
    size: usize,
    dark: Vec<bool>,
}

impl Grid {
    /// A grid from its modules, row by row. `None` unless there are
    /// `size * size` of them.
    pub fn new(size: usize, dark: Vec<bool>) -> Option<Self> {
        (size > 0 && dark.len() == size * size).then_some(Self { size, dark })
    }

    pub fn size(&self) -> usize {
        self.size
    }

    pub fn is_dark(&self, row: usize, column: usize) -> bool {
        self.dark[row * self.size + column]
    }
}

/// What a symbol says.
#[derive(Debug, Clone, PartialEq)]
pub struct Decoded {
    pub version: u8,
    pub level: Level,
    /// Which of the eight mask patterns the symbol was written with.
    pub mask: u8,
    pub text: String,
    /// How many codewords error correction had to put right.
    pub corrected: usize,
}

/// How a symbol's codewords are divided into blocks: check codewords per
/// block, then the number of blocks and the data codewords in each, for the
/// one or two groups of blocks.
type BlockLayout = (usize, usize, usize, usize, usize);

/// The block layouts for versions 1 to 6 and levels L, M, Q, H.
const BLOCKS: [[BlockLayout; 4]; MAX_VERSION as usize] = [
    [
        (7, 1, 19, 0, 0),
        (10, 1, 16, 0, 0),
        (13, 1, 13, 0, 0),
        (17, 1, 9, 0, 0),
    ],
    [
        (10, 1, 34, 0, 0),
        (16, 1, 28, 0, 0),
        (22, 1, 22, 0, 0),
        (28, 1, 16, 0, 0),
    ],
    [
        (15, 1, 55, 0, 0),
        (26, 1, 44, 0, 0),
        (18, 2, 17, 0, 0),
        (22, 2, 13, 0, 0),
    ],
    [
        (20, 1, 80, 0, 0),
        (18, 2, 32, 0, 0),
        (26, 2, 24, 0, 0),
        (16, 4, 9, 0, 0),
    ],
    [
        (26, 1, 108, 0, 0),
        (24, 2, 43, 0, 0),
        (18, 2, 15, 2, 16),
        (22, 2, 11, 2, 12),
    ],
    [
        (18, 2, 68, 0, 0),
        (16, 4, 27, 0, 0),
        (24, 4, 19, 0, 0),
        (28, 4, 15, 0, 0),
    ],
];

/// How many wrong codewords a symbol of this version and level can stand
/// if they are spread evenly over its blocks. (A codeword is eight modules.)
/// 0 for versions that are not read.
pub fn correctable_codewords(version: u8, level: Level) -> usize {
    if version == 0 || version > MAX_VERSION {
        return 0;
    }
    let (ec, count_1, _, count_2, _) = BLOCKS[version as usize - 1][level.index()];
    (count_1 + count_2) * (ec / 2)
}

/// The module at the centre of the alignment pattern (row and column), for
/// versions 2 to 6, which have one. Version 1 has none.
pub fn alignment_centre(version: u8) -> Option<usize> {
    (2..=MAX_VERSION)
        .contains(&version)
        .then(|| modules_per_side(version) - 7)
}

/// Whether a module belongs to the symbol's fixed furniture (finder
/// patterns and their separators, timing patterns, the alignment pattern,
/// format information) rather than to its data.
fn is_function(version: u8, row: usize, column: usize) -> bool {
    let size = modules_per_side(version);
    // Finder patterns with their separators and the format information
    // beside them (the dark module is in the bottom-left one).
    let near_top = row <= 8;
    let near_left = column <= 8;
    if (near_top && (near_left || column >= size - 8)) || (near_left && row >= size - 8) {
        return true;
    }
    // Timing patterns.
    if row == 6 || column == 6 {
        return true;
    }
    match alignment_centre(version) {
        Some(centre) => row.abs_diff(centre) <= 2 && column.abs_diff(centre) <= 2,
        None => false,
    }
}

/// Whether mask pattern `mask` flips the module at `row`, `column`.
fn is_masked(mask: u8, row: usize, column: usize) -> bool {
    let (i, j) = (row, column);
    match mask {
        0 => (i + j) % 2 == 0,
        1 => i % 2 == 0,
        2 => j % 3 == 0,
        3 => (i + j) % 3 == 0,
        4 => (i / 2 + j / 3) % 2 == 0,
        5 => (i * j) % 2 + (i * j) % 3 == 0,
        6 => ((i * j) % 2 + (i * j) % 3) % 2 == 0,
        _ => ((i + j) % 2 + (i * j) % 3) % 2 == 0,
    }
}

/// The 15 format bits that stand for five bits of data (two for the level,
/// three for the mask): the data, ten check bits, and a fixed pattern laid
/// over the whole so that it is never all light.
fn format_codeword(data: u32) -> u32 {
    let mut remainder = data;
    for _ in 0..10 {
        remainder = (remainder << 1) ^ ((remainder >> 9) * 0x537);
    }
    ((data << 10) | (remainder & 0x3FF)) ^ 0x5412
}

/// Read the level and the mask. The format bits are in the symbol twice;
/// each copy is matched against the 32 possible codewords, and the nearest
/// match of the two stands if it is no more than three bits away (the
/// codewords are at least seven apart).
fn read_format(grid: &Grid) -> Option<(Level, u8)> {
    let size = grid.size();
    let bit = |row: usize, column: usize| grid.is_dark(row, column) as u32;
    // Beside the top-left finder pattern, lowest bit first.
    let mut first = 0u32;
    for i in 0..=5 {
        first |= bit(i, 8) << i;
    }
    first |= bit(7, 8) << 6;
    first |= bit(8, 8) << 7;
    first |= bit(8, 7) << 8;
    for i in 9..15 {
        first |= bit(8, 14 - i) << i;
    }
    // Under the top-right finder pattern and beside the bottom-left one.
    let mut second = 0u32;
    for i in 0..8 {
        second |= bit(8, size - 1 - i) << i;
    }
    for i in 8..15 {
        second |= bit(size - 15 + i, 8) << i;
    }

    let mut best: Option<(u32, u32)> = None;
    for data in 0..32u32 {
        let codeword = format_codeword(data);
        for read in [first, second] {
            let off = (read ^ codeword).count_ones();
            if best.is_none_or(|(least, _)| off < least) {
                best = Some((off, data));
            }
        }
    }
    let (off, data) = best?;
    if off > 3 {
        return None;
    }
    let level = match data >> 3 {
        0b01 => Level::L,
        0b00 => Level::M,
        0b11 => Level::Q,
        _ => Level::H,
    };
    Some((level, (data & 7) as u8))
}

/// The symbol's codewords in the order they were written: the data modules
/// are visited in a zigzag up and down pairs of columns from the right,
/// each put back to what it was before the mask.
fn read_codewords(grid: &Grid, version: u8, mask: u8) -> Vec<u8> {
    let size = grid.size();
    let mut codewords = Vec::with_capacity(size * size / 8);
    let mut current = 0u8;
    let mut bits = 0;
    let mut right = size - 1;
    loop {
        if right == 6 {
            right = 5; // the vertical timing pattern takes a column of its own
        }
        let upward = (right + 1) & 2 == 0;
        for step in 0..size {
            let row = if upward { size - 1 - step } else { step };
            for column in [right, right - 1] {
                if is_function(version, row, column) {
                    continue;
                }
                let dark = grid.is_dark(row, column) != is_masked(mask, row, column);
                current = (current << 1) | dark as u8;
                bits += 1;
                if bits == 8 {
                    codewords.push(current);
                    current = 0;
                    bits = 0;
                }
            }
        }
        if right < 2 {
            break;
        }
        right -= 2;
    }
    codewords
}

/// Undo the interleaving of the blocks, put each block right, and return
/// the data codewords in order, with the number of codewords corrected.
fn correct_blocks(codewords: &[u8], version: u8, level: Level) -> Option<(Vec<u8>, usize)> {
    let (ec, count_1, data_1, count_2, data_2) = BLOCKS[version as usize - 1][level.index()];
    let block_count = count_1 + count_2;
    let data_len = |block: usize| if block < count_1 { data_1 } else { data_2 };
    let total = count_1 * data_1 + count_2 * data_2 + block_count * ec;
    if codewords.len() < total {
        return None;
    }

    // Data codewords are dealt out one to each block in turn (the shorter
    // blocks drop out first), then the check codewords likewise.
    let mut blocks: Vec<Vec<u8>> = (0..block_count)
        .map(|block| Vec::with_capacity(data_len(block) + ec))
        .collect();
    let mut next = codewords.iter();
    for i in 0..data_1.max(data_2) {
        for (block, codewords) in blocks.iter_mut().enumerate() {
            if i < data_len(block) {
                codewords.push(*next.next()?);
            }
        }
    }
    for _ in 0..ec {
        for codewords in blocks.iter_mut() {
            codewords.push(*next.next()?);
        }
    }

    let mut data = Vec::with_capacity(total - block_count * ec);
    let mut corrected = 0;
    for (block, codewords) in blocks.iter_mut().enumerate() {
        corrected += reed_solomon::correct(codewords, ec)?;
        data.extend_from_slice(&codewords[..data_len(block)]);
    }
    Some((data, corrected))
}

/// Bits of the data codewords, read from the front.
struct Bits<'a> {
    data: &'a [u8],
    at: usize,
}

impl Bits<'_> {
    fn left(&self) -> usize {
        self.data.len() * 8 - self.at
    }

    fn take(&mut self, count: usize) -> Option<u32> {
        if count > self.left() {
            return None;
        }
        let mut value = 0u32;
        for _ in 0..count {
            let byte = self.data[self.at / 8];
            value = (value << 1) | ((byte >> (7 - self.at % 8)) & 1) as u32;
            self.at += 1;
        }
        Some(value)
    }
}

const ALPHANUMERIC: &[u8; 45] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

/// The text in the data codewords: a run of segments, each with its mode
/// and length. `None` for a segment this reader does not know (kanji) or a
/// stream that ends in the middle of one.
fn read_text(data: &[u8]) -> Option<String> {
    let mut bits = Bits { data, at: 0 };
    let mut bytes: Vec<u8> = Vec::new();
    // Until fewer than four bits are left, or four zeros say it is the end.
    while let Some(mode) = bits.take(4) {
        match mode {
            0b0000 => break,
            0b0001 => {
                // Digits, three to ten bits.
                let mut count = bits.take(10)? as usize;
                while count >= 3 {
                    let group = bits.take(10)?;
                    if group > 999 {
                        return None;
                    }
                    bytes.extend_from_slice(format!("{group:03}").as_bytes());
                    count -= 3;
                }
                if count == 2 {
                    let group = bits.take(7)?;
                    if group > 99 {
                        return None;
                    }
                    bytes.extend_from_slice(format!("{group:02}").as_bytes());
                } else if count == 1 {
                    let digit = bits.take(4)?;
                    if digit > 9 {
                        return None;
                    }
                    bytes.push(b'0' + digit as u8);
                }
            }
            0b0010 => {
                // Capitals, digits and a few signs, two to eleven bits.
                let mut count = bits.take(9)? as usize;
                while count >= 2 {
                    let pair = bits.take(11)? as usize;
                    if pair >= 45 * 45 {
                        return None;
                    }
                    bytes.push(ALPHANUMERIC[pair / 45]);
                    bytes.push(ALPHANUMERIC[pair % 45]);
                    count -= 2;
                }
                if count == 1 {
                    let single = bits.take(6)? as usize;
                    if single >= 45 {
                        return None;
                    }
                    bytes.push(ALPHANUMERIC[single]);
                }
            }
            0b0100 => {
                let count = bits.take(8)? as usize;
                for _ in 0..count {
                    bytes.push(bits.take(8)? as u8);
                }
            }
            0b0111 => {
                // Which character set follows. It is one to three bytes
                // long; the text is taken as UTF-8 where it is valid UTF-8
                // whatever this says.
                let first = bits.take(8)?;
                if first & 0x80 != 0 {
                    bits.take(if first & 0x40 != 0 { 16 } else { 8 })?;
                }
            }
            // "This symbol is one of several": position, total and parity.
            0b0011 => {
                bits.take(16)?;
            }
            // Markers for GS1 and industry formats; the second names an application.
            0b0101 => {}
            0b1001 => {
                bits.take(8)?;
            }
            _ => return None,
        }
    }
    Some(match String::from_utf8(bytes) {
        Ok(text) => text,
        // Not UTF-8: the standard's default is Latin-1, byte for character.
        Err(error) => error.into_bytes().iter().map(|&b| b as char).collect(),
    })
}

/// Read a symbol from its modules.
///
/// Returns `None` if the grid is not the size of a version 1 to 6 symbol,
/// its format information cannot be made out, it is damaged beyond what its
/// error correction can repair, or it holds a kind of segment that is not
/// read.
pub fn decode(grid: &Grid) -> Option<Decoded> {
    let size = grid.size();
    if size < 21 || !(size - 17).is_multiple_of(4) {
        return None;
    }
    let version = ((size - 17) / 4) as u8;
    if version > MAX_VERSION {
        return None;
    }
    let (level, mask) = read_format(grid)?;
    let codewords = read_codewords(grid, version, mask);
    let (data, corrected) = correct_blocks(&codewords, version, level)?;
    let text = read_text(&data)?;
    Some(Decoded {
        version,
        level,
        mask,
        text,
        corrected,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tables_add_up() {
        // Codewords in a symbol of each version.
        let totals = [26, 44, 70, 100, 134, 172];
        for (version, row) in BLOCKS.iter().enumerate() {
            for &(ec, count_1, data_1, count_2, data_2) in row {
                assert_eq!(
                    count_1 * (data_1 + ec) + count_2 * (data_2 + ec),
                    totals[version],
                    "version {}",
                    version + 1
                );
            }
            // And the data modules hold exactly that many codewords, with
            // at most seven bits over.
            let version = version as u8 + 1;
            let size = modules_per_side(version);
            let free = (0..size)
                .flat_map(|row| (0..size).map(move |column| (row, column)))
                .filter(|&(row, column)| !is_function(version, row, column))
                .count();
            assert_eq!(free / 8, totals[version as usize - 1], "version {version}");
            assert!(free % 8 == if version == 1 { 0 } else { 7 });
        }
    }

    #[test]
    fn format_codewords_match_the_standard() {
        // Level M with mask 5, the standard's own example.
        assert_eq!(format_codeword(0b00101), 0b100000011001110);
        // Level L with mask 0.
        assert_eq!(format_codeword(0b01000), 0b111011111000100);
        // All 32 are at least seven bits apart, so three wrong bits can be
        // put right.
        for a in 0..32 {
            for b in (a + 1)..32 {
                assert!((format_codeword(a) ^ format_codeword(b)).count_ones() >= 7);
            }
        }
    }

    #[test]
    fn segments_are_read_in_every_mode() {
        // "01234567" as digits: mode 0001, count 8, then 012, 345, 67.
        let data = [
            0b0001_0000,
            0b0010_0000,
            0b0000_1100,
            0b0101_0110,
            0b0110_0001,
            0b1000_0000,
        ];
        assert_eq!(read_text(&data).as_deref(), Some("01234567"));
        // "AC-42" in capitals: mode 0010, count 5 (the standard's example).
        let data = [
            0b0010_0000,
            0b0010_1001,
            0b1100_1110,
            0b1110_0111,
            0b0010_0001,
            0b0000_0000,
        ];
        assert_eq!(read_text(&data).as_deref(), Some("AC-42"));
        // Two bytes of UTF-8 for one letter.
        let data = [0b0100_0000, 0b0010_1100, 0b0011_1010, 0b1001_0000];
        assert_eq!(read_text(&data).as_deref(), Some("é"));
        // Bytes that are not UTF-8 are taken as Latin-1.
        let data = [0b0100_0000, 0b0001_1110, 0b1001_0000];
        assert_eq!(read_text(&data).as_deref(), Some("é"));
        // Kanji is not read.
        assert_eq!(read_text(&[0b1000_0000, 0b0001_0000, 0, 0]), None);
        // A segment that runs off the end is not read either.
        assert_eq!(read_text(&[0b0100_0000, 0b0101_0000]), None);
    }

    #[test]
    fn a_grid_of_the_wrong_size_is_refused() {
        assert!(Grid::new(21, vec![false; 440]).is_none());
        assert!(decode(&Grid::new(22, vec![false; 484]).unwrap()).is_none());
        assert!(decode(&Grid::new(45, vec![false; 2025]).unwrap()).is_none());
        // The right size but nothing in it.
        assert!(decode(&Grid::new(21, vec![false; 441]).unwrap()).is_none());
    }
}
