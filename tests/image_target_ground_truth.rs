//! Pictures found where they are, and nowhere else.
//!
//! A picture made up for the purpose (shapes of many greys over a gradient)
//! is registered as the demos register theirs, and drawn into camera frames
//! as a camera at a known pose would see it, on a wall with a few things on
//! it. The detector has to find it there, with its corners and its place
//! right. It must find nothing in the same picture seen mirrored (the front
//! of a flat picture never is), nor in a QR code.
//!
//! In the site test's QR code the demo picture was once "found" by a mirrored
//! fit to 8 chance matches, most of them of pyramid levels of other sizes than
//! the fit gave the picture. The detector now refuses both (`detector.rs`).
//! These cases pass with the detector as it was, too: a chance fit needed the
//! demo's photograph, and came about once in a thousand looks there.
//!
//! `cargo test --release --test image_target_ground_truth -- --ignored
//! --nocapture report` lists every view, and how often a QR code is taken
//! for the picture over many of them.

mod common;

use common::Rng;
use quar_engine::image_target::{DetectedTarget, ImageTargetDetector, ImageTemplate};

const WIDTH: usize = 640;
const HEIGHT: usize = 480;
const FOCAL: f64 = 600.0;
/// The picture as registered, in pixels.
const PICTURE_W: usize = 480;
const PICTURE_H: usize = 320;
/// Its printed width, in metres.
const PRINTED_WIDTH: f64 = 0.30;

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

/// How a flat thing is held in front of the camera.
#[derive(Clone, Copy, Debug)]
struct View {
    /// Rotation taking the thing's axes (X right, Y down, Z away, seen from
    /// its front) to the camera's.
    rotation: M3,
    /// Where its centre is, in metres.
    centre: [f64; 3],
}

impl View {
    fn at(distance: f64, tilt: f64, swing: f64, turn: f64) -> Self {
        View {
            rotation: rotation(tilt, swing, turn),
            centre: [0.0, 0.0, distance],
        }
    }

    /// Pixels of a thing `width` metres wide drawn `pixels_wide` pixels
    /// wide, its middle at `(mx, my)`, to pixels of the frame.
    fn mapped_to_frame(&self, width: f64, pixels_wide: f64, mx: f64, my: f64) -> M3 {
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
        let step = width / pixels_wide;
        let to_metres = [
            [step, 0.0, -mx * step],
            [0.0, step, -my * step],
            [0.0, 0.0, 1.0],
        ];
        mul3(&k, &mul3(&plane, &to_metres))
    }

    /// Pixels of the registered picture to pixels of the frame.
    fn picture_to_frame(&self) -> M3 {
        self.mapped_to_frame(
            PRINTED_WIDTH,
            PICTURE_W as f64,
            PICTURE_W as f64 / 2.0,
            PICTURE_H as f64 / 2.0,
        )
    }
}

/// The made-up picture, grey, `PICTURE_W` by `PICTURE_H`.
fn picture() -> Vec<f64> {
    let mut rng = Rng::new(7);
    let mut grey = vec![0.0; PICTURE_W * PICTURE_H];
    for y in 0..PICTURE_H {
        for x in 0..PICTURE_W {
            grey[y * PICTURE_W + x] =
                90.0 + 80.0 * x as f64 / PICTURE_W as f64 + 40.0 * y as f64 / PICTURE_H as f64;
        }
    }
    for _ in 0..160 {
        let (cx, cy) = (
            rng.uniform() * PICTURE_W as f64,
            rng.uniform() * PICTURE_H as f64,
        );
        let (rx, ry) = (6.0 + rng.uniform() * 40.0, 6.0 + rng.uniform() * 40.0);
        let value = rng.uniform() * 255.0;
        let disc = rng.uniform() < 0.4;
        for y in (cy - ry).max(0.0) as usize..((cy + ry) as usize).min(PICTURE_H) {
            for x in (cx - rx).max(0.0) as usize..((cx + rx) as usize).min(PICTURE_W) {
                let (dx, dy) = ((x as f64 - cx) / rx, (y as f64 - cy) / ry);
                if !disc || dx * dx + dy * dy <= 1.0 {
                    grey[y * PICTURE_W + x] = value;
                }
            }
        }
    }
    grey
}

fn rgba_of(grey: &[f64]) -> Vec<u8> {
    grey.iter()
        .flat_map(|&g| {
            let v = g.round().clamp(0.0, 255.0) as u8;
            [v, v, v, 255]
        })
        .collect()
}

/// The picture's grey at a point of it (pixels, bilinear), or None off it.
fn sample(picture: &[f64], u: f64, v: f64) -> Option<f64> {
    if u < 0.0 || v < 0.0 || u > (PICTURE_W - 1) as f64 || v > (PICTURE_H - 1) as f64 {
        return None;
    }
    let (x0, y0) = (u.floor() as usize, v.floor() as usize);
    let (x1, y1) = ((x0 + 1).min(PICTURE_W - 1), (y0 + 1).min(PICTURE_H - 1));
    let (fx, fy) = (u - x0 as f64, v - y0 as f64);
    let at = |x: usize, y: usize| picture[y * PICTURE_W + x];
    Some(
        at(x0, y0) * (1.0 - fx) * (1.0 - fy)
            + at(x1, y0) * fx * (1.0 - fy)
            + at(x0, y1) * (1.0 - fx) * fy
            + at(x1, y1) * fx * fy,
    )
}

/// A wall with a few things on it (as in the site test's desk).
fn wall(x: f64, y: f64) -> f64 {
    let inside = |x0: f64, y0: f64, w: f64, h: f64| x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
    if inside(30.0, 50.0, 60.0, 30.0) {
        110.0
    } else if inside(540.0, 380.0, 70.0, 45.0) {
        80.0
    } else if inside(70.0, 400.0, 45.0, 45.0) {
        95.0
    } else {
        175.0
    }
}

/// A frame: `seen(u, v)` says what a thing shows at its own point `(u, v)`
/// (None off it), `to_thing` takes frame pixels to the thing's points. Each
/// pixel is the mean of nine points in it; then a little blur and noise.
fn frame(to_thing: &M3, seen: impl Fn(f64, f64) -> Option<f64>, seed: u64) -> Vec<u8> {
    let mut grey = vec![0.0; WIDTH * HEIGHT];
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            let mut sum = 0.0;
            for sy in 0..3 {
                for sx in 0..3 {
                    let (px, py) = (
                        x as f64 + (sx as f64 + 0.5) / 3.0,
                        y as f64 + (sy as f64 + 0.5) / 3.0,
                    );
                    let (u, v) = apply3(to_thing, px, py);
                    sum += seen(u, v).unwrap_or_else(|| wall(px, py));
                }
            }
            grey[y * WIDTH + x] = sum / 9.0;
        }
    }
    let before = grey.clone();
    for y in 1..HEIGHT - 1 {
        for x in 1..WIDTH - 1 {
            let mut sum = 0.0;
            for dy in 0..3 {
                for dx in 0..3 {
                    sum += before[(y + dy - 1) * WIDTH + x + dx - 1];
                }
            }
            grey[y * WIDTH + x] = 0.5 * before[y * WIDTH + x] + 0.5 * sum / 9.0;
        }
    }
    let mut rng = Rng::new(seed);
    for value in grey.iter_mut() {
        *value += 3.0 * rng.gauss();
    }
    rgba_of(&grey)
}

/// The picture as the camera sees it from `view`; `mirrored` shows it as
/// it would look from behind, through the paper.
fn draw_picture(picture: &[f64], view: &View, mirrored: bool, seed: u64) -> Vec<u8> {
    let to_picture = inverse3(&view.picture_to_frame());
    frame(
        &to_picture,
        |u, v| {
            sample(
                picture,
                if mirrored {
                    (PICTURE_W - 1) as f64 - u
                } else {
                    u
                },
                v,
            )
        },
        seed,
    )
}

/// A QR code of 25 modules a side (random modules, the three finder
/// patterns, a margin of four), 12 cm across, as the camera sees it.
fn draw_code(view: &View, seed: u64) -> Vec<u8> {
    const N: usize = 25;
    let mut rng = Rng::new(seed);
    let mut dark = [[false; N]; N];
    for row in dark.iter_mut() {
        for module in row.iter_mut() {
            *module = rng.uniform() < 0.5;
        }
    }
    // Each finder pattern (dark, light, dark 3x3 middle) in a light border.
    for (fx, fy) in [(0, 0), (N as i64 - 7, 0), (0, N as i64 - 7)] {
        for y in fy - 1..fy + 8 {
            for x in fx - 1..fx + 8 {
                if (0..N as i64).contains(&x) && (0..N as i64).contains(&y) {
                    let (dx, dy) = (x - fx, y - fy);
                    let inside = (0..7).contains(&dx) && (0..7).contains(&dy);
                    dark[y as usize][x as usize] =
                        inside && dx.min(dy).min(6 - dx).min(6 - dy) != 1;
                }
            }
        }
    }
    let width = 0.12 * (N + 8) as f64 / N as f64;
    let to_code = inverse3(&view.mapped_to_frame(
        width,
        (N + 8) as f64,
        (N + 8) as f64 / 2.0,
        (N + 8) as f64 / 2.0,
    ));
    frame(
        &to_code,
        |u, v| {
            if u < 0.0 || v < 0.0 || u >= (N + 8) as f64 || v >= (N + 8) as f64 {
                return None;
            }
            let (x, y) = (u as i64 - 4, v as i64 - 4);
            let module = (0..N as i64).contains(&x)
                && (0..N as i64).contains(&y)
                && dark[y as usize][x as usize];
            Some(if module { 25.0 } else { 235.0 })
        },
        seed + 1,
    )
}

fn detector(picture: &[f64]) -> ImageTargetDetector {
    let mut detector = ImageTargetDetector::new();
    let template = ImageTemplate::from_image(
        "picture",
        &rgba_of(picture),
        PICTURE_W as u32,
        PICTURE_H as u32,
        PRINTED_WIDTH as f32,
    );
    assert!(
        detector.add_template(template),
        "the picture has too little in it to register"
    );
    detector.set_intrinsics_from_params(FOCAL, FOCAL, WIDTH as f64 / 2.0, HEIGHT as f64 / 2.0);
    detector
}

fn find(detector: &ImageTargetDetector, rgba: &[u8]) -> Option<DetectedTarget> {
    detector
        .detect(rgba, WIDTH as u32, HEIGHT as u32)
        .into_iter()
        .find(|d| d.template_id == "picture")
}

/// How far the corners found are from the picture's, at worst, in pixels.
fn corner_error(found: &DetectedTarget, view: &View) -> f64 {
    let h = view.picture_to_frame();
    let truth = [
        (0.0, 0.0),
        (PICTURE_W as f64, 0.0),
        (PICTURE_W as f64, PICTURE_H as f64),
        (0.0, PICTURE_H as f64),
    ];
    truth
        .iter()
        .zip(found.corners.iter())
        .map(|(&(u, v), corner)| {
            let (x, y) = apply3(&h, u, v);
            (corner.x - x).hypot(corner.y - y)
        })
        .fold(0.0, f64::max)
}

/// How far the picture's centre is found from where it is, as a share of
/// its distance.
fn place_error(found: &DetectedTarget, view: &View) -> f64 {
    let pose = found.pose.expect("a pose, the intrinsics being known");
    let t = pose.translation;
    let d = [
        t[0] as f64 - view.centre[0],
        t[1] as f64 - view.centre[1],
        t[2] as f64 - view.centre[2],
    ];
    (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt() / view.centre[2]
}

/// A view the picture is looked for in, with how far out its corners (in
/// pixels) and its place (a share of its distance) may be found.
struct Case {
    name: &'static str,
    view: View,
    corners: f64,
    place: f64,
}

/// From near (400 px wide, as near as a picture registered 480 px wide can
/// be found) to far (130 px, a fifth of the frame, where it is found on 15
/// points and placed 8% out), tilted, swung and turned.
fn views() -> Vec<Case> {
    let case = |name, view, corners, place| Case {
        name,
        view,
        corners,
        place,
    };
    vec![
        case("facing, near", View::at(0.45, 0.0, 0.0, 0.0), 3.0, 0.02),
        case("facing", View::at(0.7, 0.0, 0.0, 0.0), 3.0, 0.02),
        case("facing, far", View::at(1.0, 0.0, 0.0, 0.0), 3.0, 0.02),
        case(
            "facing, a fifth of the frame wide",
            View::at(1.4, 0.0, 0.0, 0.0),
            10.0,
            0.12,
        ),
        case(
            "tilted back 35 degrees",
            View::at(0.55, 35.0, 0.0, 0.0),
            3.0,
            0.02,
        ),
        case(
            "swung 40 degrees",
            View::at(0.55, 0.0, 40.0, 0.0),
            3.5,
            0.02,
        ),
        case(
            "turned 30 degrees",
            View::at(0.6, 0.0, 0.0, 30.0),
            3.0,
            0.02,
        ),
        case("upside down", View::at(0.6, 0.0, 0.0, 180.0), 3.0, 0.02),
        case(
            "tilted, swung and turned",
            View::at(0.6, 20.0, -25.0, -15.0),
            3.0,
            0.02,
        ),
    ]
}

/// QR codes held in front of the camera: 30 to 60 cm away, tilted and
/// swung up to 30 degrees, turned any way.
fn code_views(count: usize, seed: u64) -> Vec<View> {
    let mut rng = Rng::new(seed);
    (0..count)
        .map(|_| {
            View::at(
                0.3 + 0.3 * rng.uniform(),
                rng.symmetric(30.0),
                rng.symmetric(30.0),
                rng.symmetric(180.0),
            )
        })
        .collect()
}

#[test]
fn the_picture_is_found_where_it_is() {
    let picture = picture();
    let detector = detector(&picture);
    for (i, case) in views().iter().enumerate() {
        let name = case.name;
        let found = find(
            &detector,
            &draw_picture(&picture, &case.view, false, 100 + i as u64),
        )
        .unwrap_or_else(|| panic!("{name}: not found"));
        let corners = corner_error(&found, &case.view);
        let place = place_error(&found, &case.view);
        assert!(
            corners < case.corners,
            "{name}: corners {corners:.1} px out"
        );
        assert!(
            place < case.place,
            "{name}: placed {:.1}% of its distance out",
            100.0 * place
        );
    }
}

#[test]
fn a_mirrored_picture_is_not_found() {
    let picture = picture();
    let detector = detector(&picture);
    for (i, case) in views().iter().enumerate() {
        let found = find(
            &detector,
            &draw_picture(&picture, &case.view, true, 200 + i as u64),
        );
        assert!(
            found.is_none(),
            "{}: the mirrored picture was taken for the picture",
            case.name
        );
    }
}

#[test]
fn a_qr_code_is_not_taken_for_the_picture() {
    let picture = picture();
    let detector = detector(&picture);
    for (i, view) in code_views(16, 5).iter().enumerate() {
        let found = find(&detector, &draw_code(view, 300 + i as u64));
        assert!(
            found.is_none(),
            "code {i}: taken for the picture ({} inliers)",
            found.map_or(0, |f| f.num_inliers)
        );
    }
}

#[test]
#[ignore]
fn report() {
    let picture = picture();
    let detector = detector(&picture);
    println!(
        "The picture, {PICTURE_W} x {PICTURE_H} px, {:.0} cm wide, {} features:",
        100.0 * PRINTED_WIDTH,
        detector
            .get_template("picture")
            .map_or(0, |t| t.feature_count())
    );
    for (i, case) in views().iter().enumerate() {
        let (name, view) = (case.name, &case.view);
        let seen = find(
            &detector,
            &draw_picture(&picture, view, false, 100 + i as u64),
        );
        let mirrored = find(
            &detector,
            &draw_picture(&picture, view, true, 200 + i as u64),
        );
        match seen {
            Some(found) => println!(
                "  {name}: found on {} points, corners {:.2} px out, placed {:.2}% out; mirrored {}",
                found.num_inliers,
                corner_error(&found, view),
                100.0 * place_error(&found, view),
                mirrored.map_or("not found".to_string(), |m| format!("FOUND on {} points", m.num_inliers)),
            ),
            None => println!("  {name}: NOT FOUND"),
        }
    }
    let count: usize = std::env::var("QUAR_CODES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(400);
    let mut taken = Vec::new();
    for (i, view) in code_views(count, 9).iter().enumerate() {
        if let Some(found) = find(&detector, &draw_code(view, 1000 + i as u64)) {
            taken.push(found.num_inliers);
        }
    }
    println!(
        "QR codes taken for the picture: {} of {count} (on {:?} points)",
        taken.len(),
        taken
    );
}
