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
//! Once found, a picture is followed from frame to frame (`track`): drawn
//! along a known path of the camera, it has to be followed in every frame,
//! with its corners and its place nearer the truth than a fresh find puts
//! them, and no further out at the end of the path than at its start. Taken
//! out of view, it is no longer reported; back in view, it is found again.
//!
//! `cargo test --release --test image_target_ground_truth -- --ignored
//! --nocapture report` lists every view, how often a QR code is taken for
//! the picture over many of them, and how following fares on each path and
//! what it costs against finding afresh.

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

    /// The same, its centre `x` and `y` metres to the side of the line of
    /// sight.
    fn aside(mut self, x: f64, y: f64) -> Self {
        self.centre[0] = x;
        self.centre[1] = y;
        self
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
    picture_of(7)
}

/// Another made-up picture, one for each `seed`.
fn picture_of(seed: u64) -> Vec<f64> {
    let mut rng = Rng::new(seed);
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

/// A made-up picture with a plain sky, as photographs often have: a smooth
/// sky over its upper part, detail only in a band at the bottom (islands)
/// and about a thing in the middle, smaller detail than `picture_of`'s.
fn picture_with_a_sky(seed: u64) -> Vec<f64> {
    let mut rng = Rng::new(seed);
    let (w, h) = (PICTURE_W as f64, PICTURE_H as f64);
    let mut grey = vec![0.0; PICTURE_W * PICTURE_H];
    for y in 0..PICTURE_H {
        for x in 0..PICTURE_W {
            grey[y * PICTURE_W + x] = 150.0 + 60.0 * y as f64 / h - 20.0 * x as f64 / w;
        }
    }
    for k in 0..110 {
        // Two in three in the band at the bottom, the rest about the middle.
        let (cx, cy) = if k % 3 < 2 {
            (rng.uniform() * w, h * (0.72 + 0.28 * rng.uniform()))
        } else {
            let (angle, reach) = (rng.uniform() * std::f64::consts::TAU, rng.uniform().sqrt());
            (
                0.5 * w + 0.12 * w * reach * angle.cos(),
                0.42 * h + 0.14 * h * reach * angle.sin(),
            )
        };
        let (rx, ry) = (3.0 + rng.uniform() * 14.0, 3.0 + rng.uniform() * 10.0);
        let value = rng.uniform() * 255.0;
        let disc = rng.uniform() < 0.5;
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

/// What a flat thing shows at a point of it (its own pixels), None off it.
type Shows<'a> = &'a dyn Fn(f64, f64) -> Option<f64>;

/// The same, kept.
type Showing<'a> = Box<dyn Fn(f64, f64) -> Option<f64> + 'a>;

/// A picture with its name.
type Named = (String, Vec<f64>);

/// The pictures in a frame, by their number, each with its view.
type Shown = Vec<(usize, View)>;

/// What `track` said of a frame: each picture's name, whether it was
/// followed and how far out its corners were; and the time it took.
type Said = (Vec<(String, bool, f64)>, f64);

/// A frame: `seen(u, v)` says what a thing shows at its own point `(u, v)`
/// (None off it), `to_thing` takes frame pixels to the thing's points. Each
/// pixel is the mean of nine points in it; then a little blur and noise.
fn frame(to_thing: &M3, seen: impl Fn(f64, f64) -> Option<f64>, seed: u64) -> Vec<u8> {
    frame_of(&[(*to_thing, &seen)], 3, seed)
}

/// A frame of flat things before the wall, each given as `frame`'s are: the
/// first that shows something at a point is seen there. Each pixel is the
/// mean of `side` by `side` points in it; then a little blur and noise.
fn frame_of(things: &[(M3, Shows)], side: usize, seed: u64) -> Vec<u8> {
    let mut grey = vec![0.0; WIDTH * HEIGHT];
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            let mut sum = 0.0;
            for sy in 0..side {
                for sx in 0..side {
                    let (px, py) = (
                        x as f64 + (sx as f64 + 0.5) / side as f64,
                        y as f64 + (sy as f64 + 0.5) / side as f64,
                    );
                    sum += things
                        .iter()
                        .find_map(|(to_thing, seen)| {
                            let (u, v) = apply3(to_thing, px, py);
                            seen(u, v)
                        })
                        .unwrap_or_else(|| wall(px, py));
                }
            }
            grey[y * WIDTH + x] = sum / (side * side) as f64;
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

/// Pictures, each as the camera sees it from its view, drawn more roughly
/// than `draw_picture` (four points to a pixel), for paths of many frames.
fn draw_pictures(pictures: &[(&[f64], View)], seed: u64) -> Vec<u8> {
    let shows: Vec<Showing> = pictures
        .iter()
        .map(|(picture, _)| Box::new(move |u, v| sample(picture, u, v)) as Showing)
        .collect();
    let things: Vec<(M3, Shows)> = pictures
        .iter()
        .zip(&shows)
        .map(|((_, view), shows)| (inverse3(&view.picture_to_frame()), shows.as_ref() as Shows))
        .collect();
    frame_of(&things, 2, seed)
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
    detector_of(&[("picture", picture)])
}

/// A detector with each picture registered under its name.
fn detector_of(pictures: &[(&str, &[f64])]) -> ImageTargetDetector {
    let mut detector = ImageTargetDetector::new();
    for (name, picture) in pictures {
        let template = ImageTemplate::from_image(
            name,
            &rgba_of(picture),
            PICTURE_W as u32,
            PICTURE_H as u32,
            PRINTED_WIDTH as f32,
        );
        assert!(
            detector.add_template(template),
            "{name} has too little in it to register"
        );
    }
    // The middle of the frame, where the drawing has it: frame pixel x is
    // drawn from [x, x + 1), while the detector takes it to be at x.
    detector.set_intrinsics_from_params(
        FOCAL,
        FOCAL,
        WIDTH as f64 / 2.0 - 0.5,
        HEIGHT as f64 / 2.0 - 0.5,
    );
    detector
}

fn find(detector: &ImageTargetDetector, rgba: &[u8]) -> Option<DetectedTarget> {
    detector
        .detect(rgba, WIDTH as u32, HEIGHT as u32)
        .into_iter()
        .find(|d| d.template_id == "picture")
}

/// How far the corners found are from the picture's, at worst, in pixels
/// (where the detector puts pixel x, the drawing has x + 0.5).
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
            (corner.x - (x - 0.5)).hypot(corner.y - (y - 0.5))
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

/// A path of the camera about the picture, as views of it frame by frame.
struct Path {
    name: &'static str,
    views: Vec<View>,
}

/// Paths of a second at 30 frames a second: drifting about it, sweeping
/// across it fast (up to 45 px a frame), and coming in close and backing
/// away again.
fn paths() -> Vec<Path> {
    let frames = |f: &dyn Fn(f64) -> View| (0..30).map(|i| f(i as f64 / 30.0)).collect();
    let tau = std::f64::consts::TAU;
    vec![
        Path {
            name: "drifting about it",
            views: frames(&|s| {
                View::at(
                    0.6 + 0.1 * (tau * s).sin(),
                    12.0 * (tau * 1.3 * s).sin(),
                    20.0 * (tau * s).sin(),
                    8.0 * (tau * 0.7 * s).sin(),
                )
                .aside(0.05 * (tau * 0.9 * s).sin(), 0.03 * (tau * s).cos() - 0.03)
            }),
        },
        Path {
            name: "swept across fast",
            views: frames(&|s| {
                View::at(0.65, 5.0, -10.0 + 20.0 * s, 0.0).aside(0.35 * (tau * s).sin() * 0.45, 0.0)
            }),
        },
        Path {
            name: "in close and back",
            views: frames(&|s| {
                View::at(
                    0.75 - 0.28 * (std::f64::consts::PI * s).sin(),
                    10.0,
                    -15.0,
                    20.0 * s,
                )
            }),
        },
    ]
}

/// What following a picture along a path came to: per frame, whether it was
/// reported and followed, and how far out its corners (pixels) and place
/// (a share of its distance) were.
struct Followed {
    reported: Vec<bool>,
    followed: Vec<bool>,
    corners: Vec<f64>,
    place: Vec<f64>,
    track_ms: Vec<f64>,
}

fn follow_along(
    detector: &mut ImageTargetDetector,
    picture: &[f64],
    path: &Path,
    seed: u64,
) -> Followed {
    detector.forget();
    let mut out = Followed {
        reported: Vec::new(),
        followed: Vec::new(),
        corners: Vec::new(),
        place: Vec::new(),
        track_ms: Vec::new(),
    };
    for (i, view) in path.views.iter().enumerate() {
        let rgba = draw_pictures(&[(picture, *view)], seed + i as u64);
        let began = std::time::Instant::now();
        let found = detector.track(&rgba, WIDTH as u32, HEIGHT as u32);
        out.track_ms.push(began.elapsed().as_secs_f64() * 1000.0);
        let found = found.into_iter().find(|d| d.template_id == "picture");
        out.reported.push(found.is_some());
        out.followed
            .push(found.as_ref().is_some_and(|f| f.followed));
        out.corners
            .push(found.as_ref().map_or(f64::NAN, |f| corner_error(f, view)));
        out.place
            .push(found.as_ref().map_or(f64::NAN, |f| place_error(f, view)));
    }
    out
}

#[test]
fn a_picture_found_is_followed_and_placed_better_than_a_fresh_find() {
    let picture = picture();
    let mut detector = detector(&picture);
    for (k, path) in paths().iter().enumerate() {
        let name = path.name;
        let done = follow_along(&mut detector, &picture, path, 400 + 100 * k as u64);
        assert!(done.reported[0], "{name}: not found in the first frame");
        for i in 1..path.views.len() {
            assert!(
                done.followed[i],
                "{name}: not followed into frame {i} (reported: {})",
                done.reported[i]
            );
            assert!(
                done.corners[i] < 0.6,
                "{name}: frame {i}: corners {:.2} px out",
                done.corners[i]
            );
            assert!(
                done.place[i] < 0.003,
                "{name}: frame {i}: placed {:.2}% of its distance out",
                100.0 * done.place[i]
            );
        }
    }
}

/// A third of the size it was registered at, drifting a little, as the
/// demo's picture is seen on its start screen: 160 px of the 480 registered.
fn small_and_drifting() -> Path {
    Path {
        name: "a picture with a sky, a third of its size",
        views: (0..30)
            .map(|i| {
                let s = i as f64 / 30.0;
                let tau = std::f64::consts::TAU;
                View::at(
                    1.12 + 0.04 * (tau * s).sin(),
                    6.0 * (tau * 0.8 * s).sin(),
                    -8.0 + 6.0 * (tau * s).sin(),
                    -8.0 + 3.0 * (tau * 0.6 * s).sin(),
                )
                .aside(0.03 * (tau * s).sin(), 0.02 * (tau * s).cos() - 0.02)
            })
            .collect(),
    }
}

#[test]
fn a_picture_with_a_plain_sky_seen_small_is_followed_too() {
    // Its corners gather in a few places: spread over the picture at the
    // spacing that suits a picture with detail everywhere, too few are left
    // at the levels it is seen at (the demo's photograph was found afresh in
    // every frame, followed in none).
    let picture = picture_with_a_sky(23);
    let mut detector = detector(&picture);
    let path = small_and_drifting();
    let done = follow_along(&mut detector, &picture, &path, 1200);
    assert!(done.reported[0], "not found in the first frame");
    for i in 1..path.views.len() {
        assert!(
            done.followed[i],
            "not followed into frame {i} (reported: {})",
            done.reported[i]
        );
        // Its corners lie far from the detail it is measured by (found
        // afresh, they come out 6.6 px out, and up to 17).
        assert!(
            done.corners[i] < 1.5,
            "frame {i}: corners {:.2} px out",
            done.corners[i]
        );
    }
}

#[test]
fn a_picture_taken_away_is_let_go_and_found_again_when_it_comes_back() {
    let picture = picture();
    let mut detector = detector(&picture);
    let view = View::at(0.6, 10.0, -15.0, 5.0);
    let away = View::at(0.6, 10.0, -15.0, 5.0).aside(3.0, 0.0);
    let mut reported = Vec::new();
    for (i, v) in [view, view, view, away, away, away, view, view]
        .iter()
        .enumerate()
    {
        let rgba = draw_picture(&picture, v, false, 700 + i as u64);
        let found = detector.track(&rgba, WIDTH as u32, HEIGHT as u32);
        reported.push(found.first().map(|f| f.followed));
    }
    assert_eq!(
        reported,
        vec![
            Some(false),
            Some(true),
            Some(true),
            None,
            None,
            None,
            Some(false),
            Some(true)
        ],
        "found (false), followed (true) or not reported (None), frame by frame"
    );
}

/// Three of `count` pictures side by side, a metre away, the camera
/// drifting a little, frame by frame (`frames`), each picture with its name.
fn three_of(count: usize, frames: usize) -> (Vec<Named>, Vec<Shown>) {
    let pictures: Vec<Named> = (0..count)
        .map(|k| (format!("picture {k}"), picture_of(31 + k as u64)))
        .collect();
    let shown = [0usize, count / 2, count - 1];
    let views = (0..frames)
        .map(|i| {
            let s = i as f64 / 30.0;
            shown
                .iter()
                .enumerate()
                .map(|(place, &k)| {
                    let x = 0.36 * (place as f64 - 1.0) + 0.02 * (6.0 * s).sin();
                    (
                        k,
                        View::at(
                            1.0,
                            8.0 * place as f64 - 8.0,
                            10.0 - 10.0 * place as f64,
                            4.0 * s,
                        )
                        .aside(x, 0.01 * s),
                    )
                })
                .collect()
        })
        .collect();
    (pictures, views)
}

/// Each frame of `views` given to `track`: per frame, the names reported
/// (followed or not), and the corners' error of each, and the time taken.
fn track_along(
    detector: &mut ImageTargetDetector,
    pictures: &[Named],
    views: &[Shown],
) -> Vec<Said> {
    views
        .iter()
        .enumerate()
        .map(|(i, shown)| {
            let drawn: Vec<(&[f64], View)> = shown
                .iter()
                .map(|(k, view)| (pictures[*k].1.as_slice(), *view))
                .collect();
            let rgba = draw_pictures(&drawn, 900 + i as u64);
            let began = std::time::Instant::now();
            let found = detector.track(&rgba, WIDTH as u32, HEIGHT as u32);
            let ms = began.elapsed().as_secs_f64() * 1000.0;
            let mut said: Vec<(String, bool, f64)> = found
                .iter()
                .map(|f| {
                    let error = shown
                        .iter()
                        .find(|(k, _)| pictures[*k].0 == f.template_id)
                        .map_or(f64::INFINITY, |(_, view)| corner_error(f, view));
                    (f.template_id.clone(), f.followed, error)
                })
                .collect();
            said.sort_by(|a, b| a.0.cmp(&b.0));
            (said, ms)
        })
        .collect()
}

#[test]
fn several_pictures_are_found_in_turn_and_followed_together() {
    let (pictures, views) = three_of(8, 8);
    let named: Vec<(&str, &[f64])> = pictures
        .iter()
        .map(|(name, grey)| (name.as_str(), grey.as_slice()))
        .collect();
    let mut detector = detector_of(&named);
    let done = track_along(&mut detector, &pictures, &views);
    let shown: Vec<String> = views[0]
        .iter()
        .map(|(k, _)| pictures[*k].0.clone())
        .collect();
    for (i, (said, _)) in done.iter().enumerate() {
        for (name, _, error) in said {
            assert!(
                shown.contains(name),
                "frame {i}: {name} reported, not shown"
            );
            assert!(
                *error < 1.5,
                "frame {i}: {name}'s corners {error:.2} px out"
            );
        }
    }
    // Eight pictures of 850 or so features each, looked for against up to
    // 400 corners of the frame, within 1.5 million comparisons a look: four
    // a look. The first look is in frame 0; once a picture is followed, the
    // rest are looked for in one frame of three, the next in frame 3.
    let (last, _) = done.last().unwrap();
    assert_eq!(
        last.iter()
            .map(|(name, followed, _)| (name.clone(), *followed))
            .collect::<Vec<_>>(),
        shown
            .iter()
            .map(|name| (name.clone(), true))
            .collect::<Vec<_>>(),
        "the three shown, all followed, by the last frame"
    );
    let all_found = done
        .iter()
        .position(|(said, _)| said.len() == 3)
        .expect("all three found");
    assert!(all_found <= 3, "all three found only in frame {all_found}");
    for (i, (said, _)) in done.iter().enumerate().skip(all_found + 1) {
        assert!(
            said.iter().all(|(_, followed, _)| *followed),
            "frame {i}: not all followed: {said:?}"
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

    let mut cases: Vec<(Vec<f64>, Path)> = paths()
        .into_iter()
        .map(|path| (picture.clone(), path))
        .collect();
    cases.push((picture_with_a_sky(23), small_and_drifting()));
    for (k, (picture, path)) in cases.iter().enumerate() {
        let mut detector = self::detector(picture);
        let done = follow_along(&mut detector, picture, path, 400 + 100 * k as u64);
        let followed = done.followed.iter().filter(|&&f| f).count();
        let worst = |v: &[f64]| {
            v.iter()
                .skip(1)
                .copied()
                .filter(|x| x.is_finite())
                .fold(0.0, f64::max)
        };
        let rms = |v: &[f64]| {
            let some: Vec<f64> = v
                .iter()
                .skip(1)
                .copied()
                .filter(|x| x.is_finite())
                .collect();
            (some.iter().map(|x| x * x).sum::<f64>() / some.len().max(1) as f64).sqrt()
        };
        let mut ms: Vec<f64> = done.track_ms.iter().skip(1).copied().collect();
        ms.sort_by(f64::total_cmp);
        println!(
            "  {}: followed in {followed} of {} frames; corners {:.2} px out (rms), {:.2} at worst; placed {:.2}% out (rms), {:.2}% at worst; first frame {:.2} px; {:.1} ms a frame followed (median), first {:.1} ms",
            path.name,
            path.views.len() - 1,
            rms(&done.corners),
            worst(&done.corners),
            100.0 * rms(&done.place),
            100.0 * worst(&done.place),
            done.corners[0],
            ms[ms.len() / 2],
            done.track_ms[0],
        );
        // Found afresh in each frame instead, for comparison.
        let (mut corners, mut place, mut times) = (Vec::new(), Vec::new(), Vec::new());
        for (i, view) in path.views.iter().enumerate() {
            let rgba = draw_pictures(&[(picture, *view)], 400 + 100 * k as u64 + i as u64);
            let began = std::time::Instant::now();
            let found = find(&detector, &rgba);
            times.push(began.elapsed().as_secs_f64() * 1000.0);
            if let Some(found) = found {
                corners.push(corner_error(&found, view));
                place.push(place_error(&found, view));
            }
        }
        times.sort_by(f64::total_cmp);
        println!(
            "      found afresh: in {} of {} frames; corners {:.2} px out (rms), {:.2} at worst; placed {:.2}% out (rms); {:.1} ms a frame (median)",
            corners.len(),
            path.views.len(),
            (corners.iter().map(|x| x * x).sum::<f64>() / corners.len().max(1) as f64).sqrt(),
            corners.iter().copied().fold(0.0, f64::max),
            100.0 * (place.iter().map(|x| x * x).sum::<f64>() / place.len().max(1) as f64).sqrt(),
            times[times.len() / 2],
        );
    }

    // Three pictures shown of many registered: how soon all are found, and
    // what a frame costs once they are followed (the rest still looked for).
    for count in [3usize, 8, 16, 32] {
        let (pictures, views) = three_of(count, 60);
        let named: Vec<(&str, &[f64])> = pictures
            .iter()
            .map(|(name, grey)| (name.as_str(), grey.as_slice()))
            .collect();
        let mut detector = detector_of(&named);
        let done = track_along(&mut detector, &pictures, &views);
        if std::env::var("QUAR_FRAMES").is_ok() {
            for (i, (said, ms)) in done.iter().enumerate() {
                println!("  {i}: {ms:.1} ms {said:?}");
            }
        }
        let all_found = done.iter().position(|(said, _)| said.len() == 3);
        let mut ms: Vec<f64> = done
            .iter()
            .skip(all_found.map_or(done.len(), |i| i + 1))
            .map(|(_, ms)| *ms)
            .collect();
        ms.sort_by(f64::total_cmp);
        let worst = done
            .iter()
            .flat_map(|(said, _)| said.iter().map(|(_, _, e)| *e))
            .fold(0.0, f64::max);
        let wrong = done
            .iter()
            .flat_map(|(said, _)| said.iter())
            .filter(|(_, _, e)| !e.is_finite())
            .count();
        println!(
            "{count} pictures registered, 3 shown: all found by frame {}; then {:.1} ms a frame (median), a tenth of frames over {:.1}; corners {:.2} px out at worst; {wrong} wrong finds",
            all_found.map_or("never".to_string(), |i| i.to_string()),
            ms.get(ms.len() / 2).copied().unwrap_or(f64::NAN),
            ms.get(ms.len() * 9 / 10).copied().unwrap_or(f64::NAN),
            worst,
        );
    }
}
