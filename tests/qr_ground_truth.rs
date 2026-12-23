//! QR codes read against codes written by someone else.
//!
//! `tests/data/qr_codes.txt` holds symbols made by segno, a QR encoder that
//! shares no code with this engine (`tests/data/make_qr_codes.py` wrote the
//! file): versions 1 to 6, every correction level, every mask, digits,
//! capitals, bytes and UTF-8. Reading them back is evidence that the
//! decoder follows the standard and not merely its own idea of it.

use quar_engine::qr_target::decode::{
    correctable_codewords, decode, modules_per_side, Grid, Level,
};

struct Fixture {
    version: u8,
    level: Level,
    mask: u8,
    mode: String,
    text: String,
    modules: Vec<bool>,
}

impl Fixture {
    fn grid(&self) -> Grid {
        Grid::new(modules_per_side(self.version), self.modules.clone()).expect("a square grid")
    }
}

fn fixtures() -> Vec<Fixture> {
    let file = include_str!("data/qr_codes.txt");
    let mut out = Vec::new();
    let mut lines = file.lines();
    while let Some(line) = lines.next() {
        let Some(header) = line.strip_prefix("code ") else {
            continue;
        };
        let field = |name: &str| -> &str {
            header
                .split(' ')
                .find_map(|part| {
                    part.strip_prefix(name)
                        .and_then(|rest| rest.strip_prefix('='))
                })
                .unwrap_or_else(|| panic!("no {name} in {header}"))
        };
        let version: u8 = field("version").parse().unwrap();
        let level = match field("level") {
            "L" => Level::L,
            "M" => Level::M,
            "Q" => Level::Q,
            "H" => Level::H,
            other => panic!("level {other}"),
        };
        let text = lines
            .next()
            .and_then(|l| l.strip_prefix("text "))
            .expect("a text line")
            .to_string();
        let mut modules = Vec::new();
        for row in lines.by_ref() {
            if row == "end" {
                break;
            }
            modules.extend(row.chars().map(|c| c == '1'));
        }
        assert_eq!(modules.len(), modules_per_side(version).pow(2), "{header}");
        out.push(Fixture {
            version,
            level,
            mask: field("mask").parse().unwrap(),
            mode: field("mode").to_string(),
            text,
            modules,
        });
    }
    out
}

struct Lcg(u64);
impl Lcg {
    fn next(&mut self) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (self.0 >> 33) as usize
    }
}

#[test]
fn the_fixtures_cover_what_they_should() {
    let all = fixtures();
    assert!(all.len() >= 40);
    for version in 1..=6 {
        for level in [Level::L, Level::M, Level::Q, Level::H] {
            assert!(
                all.iter().any(|f| f.version == version && f.level == level),
                "no version {version} level {level:?}"
            );
        }
    }
    for mask in 0..8 {
        assert!(all.iter().any(|f| f.mask == mask), "no mask {mask}");
    }
    for mode in ["numeric", "alphanumeric", "byte", "mixed"] {
        assert!(all.iter().any(|f| f.mode == mode), "no {mode} code");
    }
    assert!(
        all.iter().any(|f| !f.text.is_ascii()),
        "no text beyond ASCII"
    );
}

#[test]
fn every_code_is_read_as_written() {
    for fixture in fixtures() {
        let read = decode(&fixture.grid()).unwrap_or_else(|| {
            panic!(
                "version {} level {:?} mask {} ({}) was not read",
                fixture.version, fixture.level, fixture.mask, fixture.mode
            )
        });
        assert_eq!(read.text, fixture.text);
        assert_eq!(read.version, fixture.version);
        assert_eq!(read.level, fixture.level);
        assert_eq!(read.mask, fixture.mask);
        assert_eq!(read.corrected, 0, "a clean code needs no correction");
    }
}

#[test]
fn damaged_codes_are_read_through_their_error_correction() {
    // Flip modules at random, half as many as the symbol can stand wrong
    // codewords (a flipped module spoils the codeword it belongs to).
    let mut rng = Lcg(2026);
    let mut read_back = 0;
    let mut repaired = 0;
    let mut total = 0;
    for fixture in fixtures() {
        let size = modules_per_side(fixture.version);
        let flips = (correctable_codewords(fixture.version, fixture.level) / 2).max(1);
        for _ in 0..10 {
            let mut modules = fixture.modules.clone();
            for _ in 0..flips {
                let at = rng.next() % modules.len();
                modules[at] = !modules[at];
            }
            total += 1;
            if let Some(read) = decode(&Grid::new(size, modules).unwrap()) {
                // Whatever is read must be right: damage may defeat the
                // reader, it must not deceive it.
                assert_eq!(read.text, fixture.text);
                read_back += 1;
                repaired += read.corrected;
            }
        }
    }
    assert!(
        read_back * 100 >= total * 95,
        "only {read_back} of {total} damaged codes were read"
    );
    assert!(
        repaired > total,
        "error correction was hardly needed: {repaired} codewords in {total} codes"
    );
}

#[test]
fn a_wrecked_code_is_refused_not_misread() {
    let mut rng = Lcg(5);
    for fixture in fixtures() {
        let size = modules_per_side(fixture.version);
        // A third of the modules flipped: beyond any level.
        let mut modules = fixture.modules.clone();
        for _ in 0..(size * size / 3) {
            let at = rng.next() % modules.len();
            modules[at] = !modules[at];
        }
        if let Some(read) = decode(&Grid::new(size, modules).unwrap()) {
            assert_eq!(read.text, fixture.text, "a wrecked code was misread");
        }
    }
}

// ---------------------------------------------------------------------------
// From here on the codes are drawn into pictures, as a camera at a known
// place would see them, and the whole detector is run on the pictures.
// ---------------------------------------------------------------------------

use quar_engine::camera::CameraIntrinsics;
use quar_engine::qr_target::{DetectedQr, QrDetector};

const WIDTH: usize = 640;
const HEIGHT: usize = 480;
const FOCAL: f64 = 600.0;
/// The printed side of the symbols, without their margin, in metres.
const SIDE: f64 = 0.10;

type M3 = [[f64; 3]; 3];

fn mul3(a: &M3, b: &M3) -> M3 {
    let mut out = [[0.0; 3]; 3];
    for (i, row) in out.iter_mut().enumerate() {
        for (j, value) in row.iter_mut().enumerate() {
            *value = (0..3).map(|k| a[i][k] * b[k][j]).sum();
        }
    }
    out
}

fn inverse3(m: &M3) -> M3 {
    let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    let c = |a: usize, b: usize, c: usize, d: usize| m[a][b] * m[c][d] - m[a][d] * m[c][b];
    [
        [
            c(1, 1, 2, 2) / det,
            -c(0, 1, 2, 2) / det,
            c(0, 1, 1, 2) / det,
        ],
        [
            -c(1, 0, 2, 2) / det,
            c(0, 0, 2, 2) / det,
            -c(0, 0, 1, 2) / det,
        ],
        [
            c(1, 0, 2, 1) / det,
            -c(0, 0, 2, 1) / det,
            c(0, 0, 1, 1) / det,
        ],
    ]
}

fn apply3(h: &M3, x: f64, y: f64) -> (f64, f64) {
    let w = h[2][0] * x + h[2][1] * y + h[2][2];
    (
        (h[0][0] * x + h[0][1] * y + h[0][2]) / w,
        (h[1][0] * x + h[1][1] * y + h[1][2]) / w,
    )
}

/// Rotation about the camera's X axis (a tilt back), then Y (a swing to the
/// side), then Z (a turn in the picture), in degrees.
fn rotation(tilt: f64, swing: f64, turn: f64) -> M3 {
    let (a, b, c) = (tilt.to_radians(), swing.to_radians(), turn.to_radians());
    let rx = [
        [1.0, 0.0, 0.0],
        [0.0, a.cos(), -a.sin()],
        [0.0, a.sin(), a.cos()],
    ];
    let ry = [
        [b.cos(), 0.0, b.sin()],
        [0.0, 1.0, 0.0],
        [-b.sin(), 0.0, b.cos()],
    ];
    let rz = [
        [c.cos(), -c.sin(), 0.0],
        [c.sin(), c.cos(), 0.0],
        [0.0, 0.0, 1.0],
    ];
    mul3(&rz, &mul3(&ry, &rx))
}

/// How a symbol is held in front of the camera.
#[derive(Clone, Copy)]
struct View {
    /// Rotation taking the symbol's axes (X right, Y down, Z away, seen
    /// from its front) to the camera's.
    rotation: M3,
    /// Where its centre is, in metres.
    centre: [f64; 3],
}

impl View {
    fn facing(distance: f64) -> Self {
        View {
            rotation: rotation(0.0, 0.0, 0.0),
            centre: [0.0, 0.0, distance],
        }
    }

    /// Module coordinates (0..n across the symbol) to pixels.
    fn modules_to_pixels(&self, modules: usize) -> M3 {
        let k = [
            [FOCAL, 0.0, WIDTH as f64 / 2.0],
            [0.0, FOCAL, HEIGHT as f64 / 2.0],
            [0.0, 0.0, 1.0],
        ];
        let r = &self.rotation;
        let plane = [
            [r[0][0], r[0][1], self.centre[0]],
            [r[1][0], r[1][1], self.centre[1]],
            [r[2][0], r[2][1], self.centre[2]],
        ];
        let step = SIDE / modules as f64;
        let to_metres = [
            [step, 0.0, -SIDE / 2.0],
            [0.0, step, -SIDE / 2.0],
            [0.0, 0.0, 1.0],
        ];
        mul3(&k, &mul3(&plane, &to_metres))
    }
}

/// What the camera does to the picture besides geometry.
#[derive(Clone, Copy)]
struct Camera {
    /// Standard deviation of the sensor's noise, in grey levels.
    noise: f64,
    /// How many times the picture is blurred with its neighbours.
    blur: usize,
    /// How much darker the right-hand side is than the left (0 to 1).
    shade: f64,
}

impl Camera {
    const CLEAN: Camera = Camera {
        noise: 0.0,
        blur: 0,
        shade: 0.0,
    };
    const PHONE: Camera = Camera {
        noise: 4.0,
        blur: 1,
        shade: 0.35,
    };
}

/// Draw a symbol with a margin of four modules on a grey wall.
fn draw(fixture: &Fixture, view: &View, camera: &Camera, seed: u64) -> Vec<u8> {
    let n = modules_per_side(fixture.version);
    let to_modules = inverse3(&view.modules_to_pixels(n));
    let mut grey = vec![0.0f64; WIDTH * HEIGHT];
    // Each pixel is the average of a 4x4 grid of points inside it.
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            let mut sum = 0.0;
            for sy in 0..4 {
                for sx in 0..4 {
                    let (u, v) = apply3(
                        &to_modules,
                        x as f64 + (sx as f64 + 0.5) / 4.0,
                        y as f64 + (sy as f64 + 0.5) / 4.0,
                    );
                    sum += if u >= 0.0 && v >= 0.0 && u < n as f64 && v < n as f64 {
                        if fixture.modules[v as usize * n + u as usize] {
                            25.0
                        } else {
                            235.0
                        }
                    } else if u >= -4.0 && v >= -4.0 && u < n as f64 + 4.0 && v < n as f64 + 4.0 {
                        235.0 // the quiet margin
                    } else {
                        120.0 // the wall
                    };
                }
            }
            grey[y * WIDTH + x] = sum / 16.0;
        }
    }
    for _ in 0..camera.blur {
        let before = grey.clone();
        for y in 1..HEIGHT - 1 {
            for x in 1..WIDTH - 1 {
                let mut sum = 0.0;
                for dy in 0..3 {
                    for dx in 0..3 {
                        sum += before[(y + dy - 1) * WIDTH + x + dx - 1];
                    }
                }
                grey[y * WIDTH + x] = sum / 9.0;
            }
        }
    }
    let mut rng = Lcg(seed);
    let mut rgba = vec![255u8; WIDTH * HEIGHT * 4];
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            let mut value = grey[y * WIDTH + x] * (1.0 - camera.shade * x as f64 / WIDTH as f64);
            if camera.noise > 0.0 {
                // The sum of three uniform numbers is near enough a bell curve.
                let u: f64 = (0..3)
                    .map(|_| (rng.next() % 2001) as f64 / 1000.0 - 1.0)
                    .sum();
                value += camera.noise * u;
            }
            let value = value.round().clamp(0.0, 255.0) as u8;
            let at = (y * WIDTH + x) * 4;
            rgba[at] = value;
            rgba[at + 1] = value;
            rgba[at + 2] = value;
        }
    }
    rgba
}

fn detector() -> QrDetector {
    let mut detector = QrDetector::new();
    detector.set_intrinsics(CameraIntrinsics::new(
        FOCAL,
        FOCAL,
        WIDTH as f64 / 2.0,
        HEIGHT as f64 / 2.0,
        WIDTH as u32,
        HEIGHT as u32,
    ));
    detector.set_qr_size(SIDE as f32);
    detector
}

/// The one symbol in the picture, if it was found.
fn find(detector: &QrDetector, rgba: &[u8]) -> Option<DetectedQr> {
    let mut found = detector.detect(rgba, WIDTH as u32, HEIGHT as u32);
    (found.len() == 1).then(|| found.remove(0))
}

/// Largest distance (pixels) between the corners found and the true ones.
fn corner_error(found: &DetectedQr, view: &View, modules: usize) -> f64 {
    let h = view.modules_to_pixels(modules);
    let n = modules as f64;
    [(0.0, 0.0), (n, 0.0), (n, n), (0.0, n)]
        .iter()
        .zip(found.corners.iter())
        .map(|(&(x, y), corner)| {
            let (u, v) = apply3(&h, x, y);
            (corner.x - u).hypot(corner.y - v)
        })
        .fold(0.0, f64::max)
}

/// Angle (degrees) between the rotation found and the true one.
fn rotation_error(found: &DetectedQr, view: &View) -> f64 {
    let q = found.pose.expect("a pose").rotation;
    let (x, y, z, w) = (q[0] as f64, q[1] as f64, q[2] as f64, q[3] as f64);
    let r = [
        [
            1.0 - 2.0 * (y * y + z * z),
            2.0 * (x * y - z * w),
            2.0 * (x * z + y * w),
        ],
        [
            2.0 * (x * y + z * w),
            1.0 - 2.0 * (x * x + z * z),
            2.0 * (y * z - x * w),
        ],
        [
            2.0 * (x * z - y * w),
            2.0 * (y * z + x * w),
            1.0 - 2.0 * (x * x + y * y),
        ],
    ];
    let mut trace = 0.0;
    for i in 0..3 {
        for j in 0..3 {
            trace += r[i][j] * view.rotation[i][j];
        }
    }
    ((trace - 1.0) / 2.0).clamp(-1.0, 1.0).acos().to_degrees()
}

#[test]
fn codes_facing_the_camera_are_found_and_read() {
    let detector = detector();
    // At 25 cm a 10 cm symbol is 240 pixels across; at 60 cm, 100.
    for (index, fixture) in fixtures().iter().enumerate() {
        for &(distance, turn) in &[(0.25, 0.0), (0.4, 30.0), (0.6, 205.0)] {
            // The smallest picture is too coarse for the largest symbols:
            // 100 pixels over 41 modules is under 2.5 a module.
            if distance > 0.5 && fixture.version > 4 {
                continue;
            }
            let view = View {
                rotation: rotation(0.0, 0.0, turn),
                centre: [0.01, -0.005, distance],
            };
            let rgba = draw(fixture, &view, &Camera::CLEAN, index as u64);
            let found = find(&detector, &rgba).unwrap_or_else(|| {
                panic!(
                    "code {index} (version {}) not found at {distance} m",
                    fixture.version
                )
            });
            let read = found.decoded.as_ref().unwrap_or_else(|| {
                panic!(
                    "code {index} (version {} level {:?}) not read at {distance} m, turned {turn}",
                    fixture.version, fixture.level
                )
            });
            assert_eq!(read.text, fixture.text);
            assert_eq!(found.estimated_version, fixture.version);
            let off = corner_error(&found, &view, modules_per_side(fixture.version));
            assert!(
                off < 1.5,
                "code {index}: corners {off:.2} px off at {distance} m"
            );
        }
    }
}

#[test]
fn tilted_codes_are_read_and_their_tilt_is_measured() {
    let detector = detector();
    let mut worst_corner: f64 = 0.0;
    let mut worst_turn: f64 = 0.0;
    let mut measured = 0;
    for (index, fixture) in fixtures().iter().enumerate() {
        if fixture.version < 2 {
            continue; // no alignment pattern: see the next test
        }
        for &(tilt, swing, turn) in &[(35.0, 0.0, 10.0), (0.0, -40.0, 0.0), (-30.0, 30.0, 100.0)] {
            let view = View {
                rotation: rotation(tilt, swing, turn),
                centre: [-0.01, 0.01, 0.3],
            };
            let rgba = draw(fixture, &view, &Camera::CLEAN, index as u64);
            let found = find(&detector, &rgba).unwrap_or_else(|| {
                panic!(
                    "code {index} (version {}) not found, tilted {tilt}/{swing}",
                    fixture.version
                )
            });
            let read = found.decoded.as_ref().unwrap_or_else(|| {
                panic!(
                    "code {index} (version {} level {:?} mask {}) not read, tilted {tilt}/{swing}/{turn}",
                    fixture.version, fixture.level, fixture.mask
                )
            });
            assert_eq!(read.text, fixture.text);
            assert!(found.tilt_measured, "code {index}: tilt not measured");
            measured += 1;
            worst_corner = worst_corner.max(corner_error(
                &found,
                &view,
                modules_per_side(fixture.version),
            ));
            worst_turn = worst_turn.max(rotation_error(&found, &view));
            // The distance too, to the symbol's centre.
            let t = found.pose.unwrap().translation;
            let off = ((t[0] as f64 - view.centre[0]).powi(2)
                + (t[1] as f64 - view.centre[1]).powi(2)
                + (t[2] as f64 - view.centre[2]).powi(2))
            .sqrt();
            assert!(
                off < 0.012,
                "code {index}: position {:.1} mm off",
                off * 1000.0
            );
        }
    }
    assert!(measured >= 100);
    // Measured when written: 1.08 px and 1.29 degrees.
    assert!(worst_corner < 2.0, "a corner was {worst_corner:.2} px off");
    assert!(
        worst_turn < 2.5,
        "the orientation was {worst_turn:.2} degrees off"
    );
}

#[test]
fn a_code_without_an_alignment_pattern_has_its_tilt_measured_too() {
    // Version 1 has no alignment pattern. The grid is laid through the
    // finder patterns (whose sizes say roughly how the symbol recedes) and
    // then focused on the modules. Not as exact as with an alignment
    // pattern, but the symbol reads and its pose shows the tilt.
    let detector = detector();
    let mut worst_corner: f64 = 0.0;
    let mut worst_turn: f64 = 0.0;
    let mut count = 0;
    for (index, fixture) in fixtures().iter().enumerate() {
        if fixture.version != 1 {
            continue;
        }
        for &(tilt, swing, turn) in &[(35.0, 0.0, 10.0), (0.0, -40.0, 0.0), (-30.0, 30.0, 100.0)] {
            let view = View {
                rotation: rotation(tilt, swing, turn),
                centre: [-0.01, 0.01, 0.3],
            };
            let rgba = draw(fixture, &view, &Camera::CLEAN, index as u64);
            let found = find(&detector, &rgba)
                .unwrap_or_else(|| panic!("code {index} not found, tilted {tilt}/{swing}"));
            assert_eq!(
                found.decoded.as_ref().map(|d| d.text.as_str()),
                Some(fixture.text.as_str()),
                "code {index}, tilted {tilt}/{swing}/{turn}"
            );
            assert!(found.tilt_measured);
            worst_corner = worst_corner.max(corner_error(&found, &view, 21));
            worst_turn = worst_turn.max(rotation_error(&found, &view));
            count += 1;
        }
    }
    assert_eq!(count, 12);
    // Measured when written: 1.87 px and 2.14 degrees. (Completed as a
    // parallelogram, the fourth corner was 26 px off in these pictures.)
    assert!(worst_corner < 3.5, "a corner was {worst_corner:.2} px off");
    assert!(
        worst_turn < 4.5,
        "the orientation was {worst_turn:.2} degrees off"
    );
}

#[test]
fn a_phone_camera_does_not_stop_the_reading() {
    // Blur, sensor noise and one side of the picture a third darker than
    // the other, with the symbol tilted as well.
    let detector = detector();
    let mut read = 0;
    let mut total = 0;
    for (index, fixture) in fixtures().iter().enumerate() {
        for &(tilt, swing, distance) in &[(0.0, 0.0, 0.3), (25.0, -15.0, 0.28)] {
            let view = View {
                rotation: rotation(tilt, swing, 5.0),
                centre: [0.0, 0.0, distance],
            };
            let rgba = draw(fixture, &view, &Camera::PHONE, 77 + index as u64);
            total += 1;
            if let Some(found) = find(&detector, &rgba) {
                if let Some(decoded) = &found.decoded {
                    assert_eq!(decoded.text, fixture.text, "code {index} was misread");
                    read += 1;
                }
            }
        }
    }
    assert!(read * 100 >= total * 90, "only {read} of {total} were read");
}

/// A sheet of codes, each with its margin of four modules, turned a little,
/// `module` pixels to a module, in the middle of a grey picture 960 by 720:
/// the codes named by `which` (from the fixtures), row by row.
fn sheet(columns: usize, which: &[usize], module: f64, seed: u64) -> Vec<u8> {
    let all = fixtures();
    let rows = which.len().div_ceil(columns);
    let (width, height) = (960usize, 720usize);
    let across = |index: usize| (modules_per_side(all[which[index]].version) + 8) as f64;
    let pitch = (0..which.len()).map(across).fold(0.0, f64::max) * module;
    let (cos, sin) = (0.05f64.cos(), 0.05f64.sin());
    let mut rng = Lcg(seed);
    let mut rgba = vec![255u8; width * height * 4];
    for y in 0..height {
        for x in 0..width {
            let mut sum = 0.0;
            for sample in 0..9 {
                let dx = x as f64 + (sample % 3) as f64 / 3.0 - width as f64 / 2.0;
                let dy = y as f64 + (sample / 3) as f64 / 3.0 - height as f64 / 2.0;
                let u = (cos * dx + sin * dy) / pitch + columns as f64 / 2.0;
                let v = (-sin * dx + cos * dy) / pitch + rows as f64 / 2.0;
                let inside = u >= 0.0 && v >= 0.0 && u < columns as f64 && v < rows as f64;
                let index = if inside {
                    v as usize * columns + u as usize
                } else {
                    which.len()
                };
                sum += if index >= which.len() {
                    150.0
                } else {
                    let n = modules_per_side(all[which[index]].version);
                    let column = (u.fract() * pitch / module).floor() - 4.0;
                    let row = (v.fract() * pitch / module).floor() - 4.0;
                    let on_it = column >= 0.0 && row >= 0.0 && column < n as f64 && row < n as f64;
                    if on_it && all[which[index]].modules[row as usize * n + column as usize] {
                        35.0
                    } else {
                        220.0
                    }
                };
            }
            let value = (sum / 9.0 + (rng.next() % 9) as f64 - 4.0).clamp(0.0, 255.0) as u8;
            let at = (y * width + x) * 4;
            rgba[at..at + 3].fill(value);
        }
    }
    rgba
}

#[test]
fn every_code_of_a_sheet_is_read() {
    // The patterns of codes side by side make right angles as good as each
    // code's own. Until 2026-12-23, of four codes two by two one or two were
    // read, and of six none to two.
    let all = fixtures();
    let of_version = |version: u8| -> Vec<usize> {
        (0..all.len())
            .filter(|&i| all[i].version == version)
            .collect()
    };
    let detector = detector();
    for version in [1, 2, 3] {
        let codes = of_version(version);
        for (columns, count, module) in [(2, 4, 4.0), (2, 4, 5.0), (3, 6, 4.0), (4, 8, 4.0)] {
            // The same code over and over, and different ones.
            for same in [true, false] {
                let which: Vec<usize> = (0..count)
                    .map(|i| codes[if same { 0 } else { i % codes.len() }])
                    .collect();
                let rgba = sheet(columns, &which, module, 5);
                let found = detector.detect(&rgba, 960, 720);
                let mut read: Vec<&str> = found
                    .iter()
                    .filter_map(|qr| qr.decoded.as_ref())
                    .map(|decoded| decoded.text.as_str())
                    .collect();
                let mut expected: Vec<&str> = which.iter().map(|&i| all[i].text.as_str()).collect();
                read.sort_unstable();
                expected.sort_unstable();
                assert_eq!(
                    read, expected,
                    "version {version}, {count} codes in {columns} columns, same: {same}"
                );
                assert_eq!(found.len(), count, "nothing else is taken for a code");
            }
        }
    }
}

#[test]
fn a_code_with_a_timing_pattern_covered_is_read() {
    // A thumb over the middle of the top edge: the row of alternating
    // modules between the two upper finder patterns is gone, and with it a
    // few codewords. The column down the left edge still says it is a code.
    let detector = detector();
    let mut read = 0;
    let mut total = 0;
    for (index, fixture) in fixtures().iter().enumerate() {
        if fixture.version < 3 || correctable_codewords(fixture.version, fixture.level) < 13 {
            continue;
        }
        let mut covered = Fixture {
            version: fixture.version,
            level: fixture.level,
            mask: fixture.mask,
            mode: fixture.mode.clone(),
            text: fixture.text.clone(),
            modules: fixture.modules.clone(),
        };
        let n = modules_per_side(fixture.version);
        for row in 5..8 {
            for column in 9..n - 9 {
                covered.modules[row * n + column] = false;
            }
        }
        let rgba = draw(&covered, &View::facing(0.25), &Camera::PHONE, index as u64);
        total += 1;
        read += find(&detector, &rgba)
            .and_then(|found| found.decoded)
            .is_some_and(|decoded| decoded.text == fixture.text) as usize;
    }
    assert!(total >= 8, "only {total} codes to try");
    assert!(read * 10 >= total * 9, "only {read} of {total} were read");
}

#[test]
fn a_code_that_cannot_be_read_is_still_outlined() {
    // Every module of the data flipped as chance has it: nothing to read,
    // and a code all the same.
    let detector = detector();
    let mut rng = Lcg(4);
    for index in [0, 9, 21] {
        let mut wrecked = fixtures().remove(index);
        let n = modules_per_side(wrecked.version);
        for row in 9..n - 9 {
            for column in 9..n - 9 {
                wrecked.modules[row * n + column] = rng.next().is_multiple_of(2);
            }
        }
        for row in 9..n {
            for column in n - 8..n {
                wrecked.modules[row * n + column] = rng.next().is_multiple_of(2);
            }
        }
        let view = View::facing(0.3);
        let rgba = draw(&wrecked, &view, &Camera::PHONE, 9);
        let found = find(&detector, &rgba).unwrap_or_else(|| panic!("code {index} not outlined"));
        assert!(found.decoded.is_none(), "code {index} was read");
        assert!(corner_error(&found, &view, n) < 6.0);
    }
}

#[test]
fn a_bare_wall_with_a_cameras_noise_is_no_code() {
    // The threshold between dark and light always splits the picture in
    // two; on a bare wall it splits the noise, which makes finder patterns
    // of a sort. Until 2026-12-23 fifty of sixty such pictures were handed
    // out as an unread code, half of them with a place in the room.
    let detector = detector();
    let (width, height) = (960usize, 720usize);
    let mut rng = Lcg(11);
    for round in 0..60 {
        let noise = [1.5, 3.0, 4.0, 6.0][round % 4];
        let soft = round % 3 == 0;
        let level = 60.0 + (round * 7 % 150) as f64;
        let mut grey: Vec<f64> = (0..width * height)
            .map(|_| {
                let u: f64 = (0..3)
                    .map(|_| (rng.next() % 2001) as f64 / 1000.0 - 1.0)
                    .sum();
                level + noise * u
            })
            .collect();
        if soft {
            // As a phone's own smoothing leaves it: neighbours alike.
            for i in 0..grey.len() - width - 1 {
                grey[i] = level
                    + (grey[i] + grey[i + 1] + grey[i + width] + grey[i + width + 1] - 4.0 * level)
                        / 2.0;
            }
        }
        let rgba: Vec<u8> = grey
            .iter()
            .flat_map(|&value| {
                let value = value.round().clamp(0.0, 255.0) as u8;
                [value, value, value, 255]
            })
            .collect();
        let found = detector.detect(&rgba, width as u32, height as u32);
        assert!(found.is_empty(), "round {round}: {} codes", found.len());
    }
}

#[test]
fn a_wall_without_a_code_gives_nothing() {
    let detector = detector();
    let fixture = &fixtures()[0];
    // The symbol far outside the picture: only the wall is in view.
    let view = View {
        rotation: rotation(0.0, 0.0, 0.0),
        centre: [5.0, 0.0, 0.3],
    };
    let rgba = draw(fixture, &view, &Camera::PHONE, 3);
    assert!(detector
        .detect(&rgba, WIDTH as u32, HEIGHT as u32)
        .is_empty());
    let _ = View::facing(0.3);
}

/// `cargo test --release --test qr_ground_truth -- --ignored --nocapture qr_report`
/// prints how each code fares in each view, for looking into a failure.
/// `QUAR_QR_TRACE=1 QUAR_CODE=4 QUAR_VIEW="0,-40,0,0.3" cargo test --release --test qr_ground_truth -- --ignored --nocapture qr_one`
#[test]
#[ignore]
fn qr_one() {
    let index: usize = std::env::var("QUAR_CODE")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4);
    let view: Vec<f64> = std::env::var("QUAR_VIEW")
        .unwrap_or_else(|_| "0,-40,0,0.3".to_string())
        .split(',')
        .map(|v| v.parse().unwrap())
        .collect();
    let all = fixtures();
    let fixture = &all[index];
    let view = View {
        rotation: rotation(view[0], view[1], view[2]),
        centre: [0.0, 0.0, view[3]],
    };
    let camera = if std::env::var("QUAR_PHONE").is_ok() {
        Camera::PHONE
    } else {
        Camera::CLEAN
    };
    let rgba = draw(fixture, &view, &camera, index as u64);
    let n = modules_per_side(fixture.version);
    println!(
        "code {index}: version {} level {:?} mask {}",
        fixture.version, fixture.level, fixture.mask
    );
    for row in 0..n {
        println!(
            "    {}",
            (0..n)
                .map(|c| if fixture.modules[row * n + c] {
                    '1'
                } else {
                    '0'
                })
                .collect::<String>()
        );
    }
    let found = detector().detect(&rgba, WIDTH as u32, HEIGHT as u32);
    println!("found {}", found.len());
    for qr in &found {
        println!(
            "  decoded {:?}, tilt measured {}, corners {:.2} px off",
            qr.decoded.as_ref().map(|d| &d.text),
            qr.tilt_measured,
            corner_error(qr, &view, n)
        );
    }
}

#[test]
#[ignore]
fn qr_report() {
    use quar_engine::features::rgba_to_grayscale;
    use quar_engine::qr_target::QrFinderDetector;
    let detector = detector();
    let finder = QrFinderDetector::new();
    let views: [(&str, f64, f64, f64, f64, Camera); 8] = [
        ("facing 0.25", 0.0, 0.0, 0.0, 0.25, Camera::CLEAN),
        ("facing 0.4 turned 30", 0.0, 0.0, 30.0, 0.4, Camera::CLEAN),
        ("facing 0.6 turned 205", 0.0, 0.0, 205.0, 0.6, Camera::CLEAN),
        ("tilt 35", 35.0, 0.0, 10.0, 0.3, Camera::CLEAN),
        ("swing -40", 0.0, -40.0, 0.0, 0.3, Camera::CLEAN),
        (
            "tilt -30 swing 30 turned 100",
            -30.0,
            30.0,
            100.0,
            0.3,
            Camera::CLEAN,
        ),
        ("phone facing", 0.0, 0.0, 5.0, 0.3, Camera::PHONE),
        (
            "phone tilt 25 swing -15",
            25.0,
            -15.0,
            5.0,
            0.28,
            Camera::PHONE,
        ),
    ];
    for (name, tilt, swing, turn, distance, camera) in views {
        let mut found_count = 0;
        let mut read_count = 0;
        let mut lines = Vec::new();
        let all = fixtures();
        for (index, fixture) in all.iter().enumerate() {
            let view = View {
                rotation: rotation(tilt, swing, turn),
                centre: [0.0, 0.0, distance],
            };
            let rgba = draw(fixture, &view, &camera, index as u64);
            let gray = rgba_to_grayscale(&rgba);
            let patterns = finder.detect_finder_patterns(&gray, WIDTH as u32, HEIGHT as u32);
            let candidates = finder.find_qr_candidates(&patterns);
            let n = modules_per_side(fixture.version);
            let h = view.modules_to_pixels(n);
            let found = find(&detector, &rgba);
            let status = match &found {
                None => "NOT FOUND".to_string(),
                Some(qr) => {
                    found_count += 1;
                    let corners = corner_error(qr, &view, n);
                    match &qr.decoded {
                        Some(decoded) => {
                            read_count += 1;
                            format!(
                                "read (corrected {}), corners {corners:.2} px, tilt measured {}",
                                decoded.corrected, qr.tilt_measured
                            )
                        }
                        None => format!(
                            "NOT READ, estimated version {}, corners {corners:.2} px",
                            qr.estimated_version
                        ),
                    }
                }
            };
            // How far the finder patterns are from where they truly are.
            let truth = [(3.5, 3.5), (n as f64 - 3.5, 3.5), (3.5, n as f64 - 3.5)]
                .map(|(x, y)| apply3(&h, x, y));
            let finders = candidates.first().map(|c| {
                c.finder_patterns
                    .iter()
                    .zip(truth.iter())
                    .map(|(p, t)| format!("{:.2}", (p.center.x - t.0).hypot(p.center.y - t.1)))
                    .collect::<Vec<_>>()
                    .join(" ")
            });
            if !status.starts_with("read") || std::env::var("QUAR_ALL").is_ok() {
                lines.push(format!(
                    "  code {index:2} v{} {:?} mask {}: {status}; patterns {} candidates {} finder centres off {}",
                    fixture.version,
                    fixture.level,
                    fixture.mask,
                    patterns.len(),
                    candidates.len(),
                    finders.unwrap_or_default()
                ));
            }
        }
        println!(
            "{name}: found {found_count}, read {read_count} of {}",
            all.len()
        );
        for line in lines {
            println!("{line}");
        }
    }
}

/// `cargo test --release --test qr_ground_truth -- --ignored --nocapture qr_timing`
/// prints how long finding and reading a code takes, natively.
#[test]
#[ignore]
fn qr_timing() {
    let detector = detector();
    let all = fixtures();
    for (name, index, tilt, camera) in [
        ("version 1, facing", 0usize, 0.0, Camera::CLEAN),
        ("version 3, facing", 9, 0.0, Camera::CLEAN),
        ("version 6, facing", 21, 0.0, Camera::CLEAN),
        ("version 1, tilted 35", 0, 35.0, Camera::PHONE),
        ("version 3, tilted 35", 9, 35.0, Camera::PHONE),
        ("version 6, tilted 35", 21, 35.0, Camera::PHONE),
    ] {
        let view = View {
            rotation: rotation(tilt, 0.0, 10.0),
            centre: [0.0, 0.0, 0.3],
        };
        let rgba = draw(&all[index], &view, &camera, 1);
        let began = std::time::Instant::now();
        let rounds = 40;
        let mut read = 0;
        for _ in 0..rounds {
            read += detector
                .detect(&rgba, WIDTH as u32, HEIGHT as u32)
                .iter()
                .filter(|qr| qr.decoded.is_some())
                .count();
        }
        println!(
            "{name}: {:.2} ms a frame of {WIDTH}x{HEIGHT} (read in {read} of {rounds})",
            began.elapsed().as_secs_f64() * 1000.0 / rounds as f64
        );
    }
    // Sheets of version 2 codes, and one that cannot be read.
    let twos: Vec<usize> = (0..all.len()).filter(|&i| all[i].version == 2).collect();
    for (columns, count) in [(2, 4), (3, 6), (4, 8)] {
        let which: Vec<usize> = (0..count).map(|i| twos[i % twos.len()]).collect();
        let rgba = sheet(columns, &which, 4.0, 5);
        let began = std::time::Instant::now();
        let mut read = 0;
        for _ in 0..20 {
            let found = detector.detect(&rgba, 960, 720);
            read = found.iter().filter(|qr| qr.decoded.is_some()).count();
        }
        println!(
            "a sheet of {count}: {read} read, {:.2} ms a frame of 960x720",
            began.elapsed().as_secs_f64() * 1000.0 / 20.0
        );
    }
    for index in [0usize, 9, 21] {
        let mut wrecked = fixtures().remove(index);
        let n = modules_per_side(wrecked.version);
        for row in 9..n - 9 {
            for column in 9..n - 9 {
                let at = row * n + column;
                wrecked.modules[at] ^= (row * 7 + column * 3) % 5 < 2;
            }
        }
        let rgba = draw(&wrecked, &View::facing(0.3), &Camera::PHONE, 1);
        let began = std::time::Instant::now();
        let mut read = 0;
        for _ in 0..20 {
            let found = detector.detect(&rgba, WIDTH as u32, HEIGHT as u32);
            read = found.iter().filter(|qr| qr.decoded.is_some()).count();
        }
        println!(
            "version {} that cannot be read: {read} read, {:.2} ms a frame",
            wrecked.version,
            began.elapsed().as_secs_f64() * 1000.0 / 20.0
        );
    }
    // A frame with no code in it.
    let view = View {
        rotation: rotation(0.0, 0.0, 0.0),
        centre: [5.0, 0.0, 0.3],
    };
    let rgba = draw(&all[0], &view, &Camera::PHONE, 1);
    let began = std::time::Instant::now();
    for _ in 0..40 {
        assert!(detector
            .detect(&rgba, WIDTH as u32, HEIGHT as u32)
            .is_empty());
    }
    println!(
        "no code in view: {:.2} ms a frame",
        began.elapsed().as_secs_f64() * 1000.0 / 40.0
    );
}
