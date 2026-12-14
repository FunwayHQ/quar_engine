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
//! A picture can also be a label round a bottle or a cup (a cylinder or a
//! cone), registered as the label unrolled. Here the frames are worked out
//! the other way about from the detector's: each point of the frame follows
//! its line of sight to the object (its side and its lids), where the
//! detector carries the label's points to the frame. Found, the label's
//! points have to be drawn by the pose found within a few pixels of where
//! they are; it must not be found printed the other way round, nor in a QR
//! code; and once found it is followed as the object turns and the camera
//! moves.
//!
//! `cargo test --release --test image_target_ground_truth -- --ignored
//! --nocapture report` lists every view, how often a QR code is taken for
//! the picture over many of them, and how following fares on each path and
//! what it costs against finding afresh; then the same for the labels.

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

/// What a thing shows at a point of the frame (as drawn: pixel x covers
/// [x, x + 1)), None where it is not there.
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

/// A frame: `seen(u, v)` says what a flat thing shows at its own point
/// `(u, v)` (None off it), `to_thing` takes frame pixels to the thing's
/// points. Each pixel is the mean of nine points in it; then a little blur
/// and noise.
fn frame(to_thing: &M3, seen: impl Fn(f64, f64) -> Option<f64>, seed: u64) -> Vec<u8> {
    let shows = |x: f64, y: f64| {
        let (u, v) = apply3(to_thing, x, y);
        seen(u, v)
    };
    frame_of(&[&shows], 3, seed)
}

/// A frame of things before the wall: the first that shows something at a
/// point is seen there. Each pixel is the mean of `side` by `side` points in
/// it; then a little blur and noise.
fn frame_of(things: &[Shows], side: usize, seed: u64) -> Vec<u8> {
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
                        .find_map(|shows| shows(px, py))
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
        .map(|(picture, view)| {
            let to_picture = inverse3(&view.picture_to_frame());
            Box::new(move |x, y| {
                let (u, v) = apply3(&to_picture, x, y);
                sample(picture, u, v)
            }) as Showing
        })
        .collect();
    let things: Vec<Shows> = shows.iter().map(|shows| shows.as_ref() as Shows).collect();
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
                View::at(0.65, 5.0, -10.0 + 20.0 * s, 0.0).aside(0.22 * (tau * s).sin(), 0.0)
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

// ---------------------------------------------------------------------------
// Labels round a bottle and a cup.

/// A label round a cylinder or a cone frustum, its picture (`PICTURE_W` by
/// `PICTURE_H`) the label unrolled. Its object is solid: the side, between
/// the label's top and bottom edges, and a lid at each.
#[derive(Clone, Copy, Debug)]
struct Label {
    name: &'static str,
    /// The radius at the label's top edge and at its bottom edge (metres).
    top: f64,
    bottom: f64,
    /// Its length down the side.
    side: f64,
}

/// The grey of the object where the label is not (it goes round most of
/// the way), and of its lids.
const BARE: f64 = 60.0;
const LID: f64 = 200.0;

impl Label {
    /// A label 9 cm down the side of a bottle 6.6 cm across.
    fn bottle() -> Self {
        Label {
            name: "a bottle",
            top: 0.033,
            bottom: 0.033,
            side: 0.09,
        }
    }

    /// A paper cup, 8.4 cm across at the label's top edge, 6.4 at its
    /// bottom.
    fn cup() -> Self {
        Label {
            name: "a cup",
            top: 0.042,
            bottom: 0.032,
            side: 0.095,
        }
    }

    /// Its height along the axis.
    fn height(&self) -> f64 {
        (self.side * self.side - (self.bottom - self.top).powi(2)).sqrt()
    }

    /// How far round it goes (radians): as wide at its middle as its
    /// picture's shape says.
    fn arc(&self) -> f64 {
        PICTURE_W as f64 / PICTURE_H as f64 * self.side / (0.5 * (self.top + self.bottom))
    }

    /// How much the radius grows down the axis.
    fn lean(&self) -> f64 {
        (self.bottom - self.top) / self.height()
    }

    /// The point of the label's picture `(u, v)` on the object (its axes:
    /// Y down the axis from the label's middle, Z away from someone facing
    /// the label's middle), and the way out of the surface there.
    fn point_and_normal(&self, u: f64, v: f64) -> ([f64; 3], [f64; 3]) {
        let angle = (u / PICTURE_W as f64 - 0.5) * self.arc();
        let y = (v / PICTURE_H as f64 - 0.5) * self.height();
        let radius = 0.5 * (self.top + self.bottom) + self.lean() * y;
        let across = (1.0 + self.lean() * self.lean()).sqrt();
        (
            [radius * angle.sin(), y, -radius * angle.cos()],
            [
                angle.sin() / across,
                -self.lean() / across,
                -angle.cos() / across,
            ],
        )
    }
}

/// What the camera sees of `label`'s object held at `view` at the point
/// `(x, y)` of the frame (as drawn): the picture where its line of sight
/// first meets the label, the bare object or a lid where it meets those,
/// None where it misses the object.
fn label_shows(label: &Label, picture: &[f64], view: &View, x: f64, y: f64) -> Option<f64> {
    let r = &view.rotation;
    // From the camera's axes to the object's.
    let into = |v: [f64; 3]| -> [f64; 3] {
        [
            r[0][0] * v[0] + r[1][0] * v[1] + r[2][0] * v[2],
            r[0][1] * v[0] + r[1][1] * v[1] + r[2][1] * v[2],
            r[0][2] * v[0] + r[1][2] * v[1] + r[2][2] * v[2],
        ]
    };
    let from = into([-view.centre[0], -view.centre[1], -view.centre[2]]);
    let along = into([
        (x - WIDTH as f64 / 2.0) / FOCAL,
        (y - HEIGHT as f64 / 2.0) / FOCAL,
        1.0,
    ]);
    let at = |l: f64| {
        [
            from[0] + l * along[0],
            from[1] + l * along[1],
            from[2] + l * along[2],
        ]
    };
    let (half, lean) = (0.5 * label.height(), label.lean());
    let middle = 0.5 * (label.top + label.bottom);
    let mut nearest: Option<(f64, f64)> = None;
    let mut meet = |l: f64, grey: f64| {
        if l > 0.0 && nearest.is_none_or(|(n, _)| l < n) {
            nearest = Some((l, grey));
        }
    };
    // The side: x^2 + z^2 = (middle + lean y)^2.
    let a = along[0] * along[0] + along[2] * along[2] - lean * lean * along[1] * along[1];
    let b = 2.0
        * (from[0] * along[0] + from[2] * along[2] - lean * (middle + lean * from[1]) * along[1]);
    let c = from[0] * from[0] + from[2] * from[2] - (middle + lean * from[1]).powi(2);
    let disc = b * b - 4.0 * a * c;
    if a.abs() > 1e-12 && disc >= 0.0 {
        for sign in [-1.0, 1.0] {
            let l = (-b + sign * disc.sqrt()) / (2.0 * a);
            let p = at(l);
            if p[1].abs() <= half && middle + lean * p[1] > 0.0 {
                let u = (p[0].atan2(-p[2]) / label.arc() + 0.5) * PICTURE_W as f64;
                let v = (p[1] / half + 1.0) * 0.5 * PICTURE_H as f64;
                meet(l, sample(picture, u, v).unwrap_or(BARE));
            }
        }
    }
    // The lids.
    if along[1].abs() > 1e-12 {
        for (lid, radius) in [(-half, label.top), (half, label.bottom)] {
            let l = (lid - from[1]) / along[1];
            let p = at(l);
            if p[0] * p[0] + p[2] * p[2] <= radius * radius {
                meet(l, LID);
            }
        }
    }
    nearest.map(|(_, grey)| grey)
}

/// The label as the camera sees it from `view` (its object's pose), `side`
/// by `side` points to a pixel.
fn draw_label(label: &Label, picture: &[f64], view: &View, side: usize, seed: u64) -> Vec<u8> {
    let shows = |x: f64, y: f64| label_shows(label, picture, view, x, y);
    frame_of(&[&shows], side, seed)
}

/// The picture printed the other way round.
fn mirrored(picture: &[f64]) -> Vec<f64> {
    picture
        .chunks(PICTURE_W)
        .flat_map(|row| row.iter().rev().copied())
        .collect()
}

/// A detector with `picture` registered as a label round `label`'s object.
fn label_detector(label: &Label, picture: &[f64]) -> ImageTargetDetector {
    let mut detector = ImageTargetDetector::new();
    let template = ImageTemplate::curved(
        "label",
        &rgba_of(picture),
        PICTURE_W as u32,
        PICTURE_H as u32,
        label.top,
        label.bottom,
        label.side,
    )
    .expect("the measures make a label");
    assert!(detector.add_template(template), "too little in the label");
    detector.set_intrinsics_from_params(
        FOCAL,
        FOCAL,
        WIDTH as f64 / 2.0 - 0.5,
        HEIGHT as f64 / 2.0 - 0.5,
    );
    detector
}

fn find_label(detector: &ImageTargetDetector, rgba: &[u8]) -> Option<DetectedTarget> {
    detector
        .detect(rgba, WIDTH as u32, HEIGHT as u32)
        .into_iter()
        .find(|d| d.template_id == "label")
}

/// A rotation from a quaternion `[x, y, z, w]`.
fn rotation_of(q: [f64; 4]) -> M3 {
    let [x, y, z, w] = q;
    [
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
    ]
}

/// How far out the pose found draws the label, at worst (pixels): a grid
/// of points over the label, those that truly face the camera by more than
/// 0.3, each drawn by the pose found and by the true one (both where the
/// detector puts pixels).
fn label_error(found: &DetectedTarget, label: &Label, view: &View) -> f64 {
    let pose = found.pose.expect("a pose, the intrinsics being known");
    let rotation = rotation_of(pose.rotation.map(f64::from));
    let centre = pose.translation.map(f64::from);
    let seen = |r: &M3, t: &[f64; 3], p: &[f64; 3]| {
        let c: Vec<f64> = (0..3)
            .map(|i| r[i][0] * p[0] + r[i][1] * p[1] + r[i][2] * p[2] + t[i])
            .collect();
        (
            FOCAL * c[0] / c[2] + WIDTH as f64 / 2.0 - 0.5,
            FOCAL * c[1] / c[2] + HEIGHT as f64 / 2.0 - 0.5,
        )
    };
    let r = &view.rotation;
    let camera: Vec<f64> = (0..3)
        .map(|i| -(r[0][i] * view.centre[0] + r[1][i] * view.centre[1] + r[2][i] * view.centre[2]))
        .collect();
    let mut worst: f64 = 0.0;
    for i in 0..=24 {
        for j in 0..=8 {
            let (u, v) = (
                PICTURE_W as f64 * i as f64 / 24.0,
                PICTURE_H as f64 * j as f64 / 8.0,
            );
            let (p, n) = label.point_and_normal(u, v);
            let towards: Vec<f64> = (0..3).map(|k| camera[k] - p[k]).collect();
            let length = towards.iter().map(|x| x * x).sum::<f64>().sqrt();
            let facing = (0..3).map(|k| n[k] * towards[k]).sum::<f64>() / length;
            if facing <= 0.3 {
                continue;
            }
            let (a, b) = (
                seen(&rotation, &centre, &p),
                seen(&view.rotation, &view.centre, &p),
            );
            worst = worst.max((a.0 - b.0).hypot(a.1 - b.1));
        }
    }
    worst
}

/// How far the pose found is turned from the true one (degrees).
fn turn_error(found: &DetectedTarget, view: &View) -> f64 {
    let pose = found.pose.expect("a pose");
    let r = rotation_of(pose.rotation.map(f64::from));
    let trace: f64 = (0..3)
        .map(|i| (0..3).map(|k| r[k][i] * view.rotation[k][i]).sum::<f64>())
        .sum();
    ((trace - 1.0) / 2.0).clamp(-1.0, 1.0).acos().to_degrees()
}

/// A label's object held before the camera, with how far out its points
/// (pixels) and its place (a share of its distance) may be found.
struct LabelCase {
    name: &'static str,
    label: Label,
    view: View,
    points: f64,
    place: f64,
}

/// A bottle and a cup, 28 to 45 cm away: facing, turned on their axes,
/// tilted towards and away, leaning, aside, upside down.
fn label_views() -> Vec<LabelCase> {
    let (bottle, cup) = (Label::bottle(), Label::cup());
    let case = |name, label, view, points, place| LabelCase {
        name,
        label,
        view,
        points,
        place,
    };
    vec![
        case(
            "a bottle facing",
            bottle,
            View::at(0.3, 0.0, 0.0, 0.0),
            4.0,
            0.03,
        ),
        case(
            "a bottle turned on its axis 60 degrees",
            bottle,
            View::at(0.3, 0.0, 60.0, 0.0),
            4.0,
            0.03,
        ),
        case(
            "a bottle tilted towards the camera 25 degrees",
            bottle,
            View::at(0.3, 25.0, 0.0, 0.0),
            4.0,
            0.03,
        ),
        case(
            "a bottle leaning 30 degrees",
            bottle,
            View::at(0.32, 0.0, 0.0, 30.0),
            4.0,
            0.03,
        ),
        case(
            "a bottle aside, tilted away",
            bottle,
            View::at(0.34, -15.0, -20.0, 0.0).aside(0.06, 0.03),
            4.0,
            0.03,
        ),
        case(
            "a bottle further off",
            bottle,
            View::at(0.45, 0.0, 10.0, 0.0),
            4.0,
            0.04,
        ),
        case(
            "a cup facing",
            cup,
            View::at(0.32, 0.0, 0.0, 0.0),
            4.0,
            0.03,
        ),
        case(
            "a cup from above",
            cup,
            View::at(0.32, 30.0, 20.0, 0.0),
            4.0,
            0.03,
        ),
        case(
            "a cup upside down",
            cup,
            View::at(0.32, 0.0, -30.0, 180.0),
            4.0,
            0.03,
        ),
    ]
}

#[test]
fn a_label_round_a_bottle_or_a_cup_is_found_where_it_is() {
    let picture = picture();
    for (i, case) in label_views().iter().enumerate() {
        let name = case.name;
        let detector = label_detector(&case.label, &picture);
        let rgba = draw_label(&case.label, &picture, &case.view, 3, 1300 + i as u64);
        let found = find_label(&detector, &rgba).unwrap_or_else(|| panic!("{name}: not found"));
        assert!(found.curved, "{name}: not reported as curved");
        let points = label_error(&found, &case.label, &case.view);
        let place = place_error(&found, &case.view);
        assert!(
            points < case.points,
            "{name}: the label drawn {points:.1} px out"
        );
        assert!(
            place < case.place,
            "{name}: placed {:.1}% of its distance out",
            100.0 * place
        );
    }
}

#[test]
fn a_label_printed_the_other_way_round_is_not_found() {
    let picture = picture();
    let other_way = mirrored(&picture);
    for (i, case) in label_views().iter().enumerate() {
        let detector = label_detector(&case.label, &picture);
        let rgba = draw_label(&case.label, &other_way, &case.view, 3, 1400 + i as u64);
        let found = find_label(&detector, &rgba);
        assert!(
            found.is_none(),
            "{}: the label printed the other way round was found ({} points)",
            case.name,
            found.map_or(0, |f| f.num_inliers)
        );
    }
}

#[test]
fn a_qr_code_is_not_taken_for_a_label() {
    let picture = picture();
    for label in [Label::bottle(), Label::cup()] {
        let detector = label_detector(&label, &picture);
        for (i, view) in code_views(8, 6).iter().enumerate() {
            let found = find_label(&detector, &draw_code(view, 1500 + i as u64));
            assert!(
                found.is_none(),
                "{}: code {i} taken for the label ({} points)",
                label.name,
                found.map_or(0, |f| f.num_inliers)
            );
        }
    }
}

/// Paths of a second about a label's object: a bottle turned on its axis
/// through 60 degrees, a bottle swept across fast (its label up to 37 px a
/// frame; at 43 it is lost now and then, and found afresh in the same
/// frame), and a cup brought in close and back.
fn label_paths() -> Vec<(Label, Path)> {
    let frames = |f: &dyn Fn(f64) -> View| (0..30).map(|i| f(i as f64 / 30.0)).collect();
    let tau = std::f64::consts::TAU;
    vec![
        (
            Label::bottle(),
            Path {
                name: "a bottle turned on its axis",
                views: frames(&|s| {
                    View::at(
                        0.32 + 0.02 * (tau * s).sin(),
                        8.0 * (tau * 1.3 * s).sin(),
                        -30.0 + 60.0 * s,
                        5.0 * (tau * 0.7 * s).sin(),
                    )
                    .aside(0.02 * (tau * 0.9 * s).sin(), 0.01 * (tau * s).cos())
                }),
            },
        ),
        (
            Label::bottle(),
            Path {
                name: "a bottle swept across fast",
                views: frames(&|s| {
                    View::at(0.36, 5.0, -10.0 + 20.0 * s, 0.0).aside(0.095 * (tau * s).sin(), 0.0)
                }),
            },
        ),
        (
            Label::cup(),
            Path {
                name: "a cup in close and back",
                views: frames(&|s| {
                    View::at(
                        0.42 - 0.14 * (std::f64::consts::PI * s).sin(),
                        15.0,
                        -10.0,
                        15.0 * s,
                    )
                }),
            },
        ),
    ]
}

fn follow_label(
    detector: &mut ImageTargetDetector,
    label: &Label,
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
        let rgba = draw_label(label, picture, view, 2, seed + i as u64);
        let began = std::time::Instant::now();
        let found = detector.track(&rgba, WIDTH as u32, HEIGHT as u32);
        out.track_ms.push(began.elapsed().as_secs_f64() * 1000.0);
        let found = found.into_iter().find(|d| d.template_id == "label");
        out.reported.push(found.is_some());
        out.followed
            .push(found.as_ref().is_some_and(|f| f.followed));
        out.corners.push(
            found
                .as_ref()
                .map_or(f64::NAN, |f| label_error(f, label, view)),
        );
        out.place
            .push(found.as_ref().map_or(f64::NAN, |f| place_error(f, view)));
    }
    out
}

#[test]
fn a_label_found_is_followed_as_its_object_turns_and_the_camera_moves() {
    let picture = picture();
    for (k, (label, path)) in label_paths().iter().enumerate() {
        let name = path.name;
        let mut detector = label_detector(label, &picture);
        let done = follow_label(&mut detector, label, &picture, path, 1600 + 100 * k as u64);
        assert!(done.reported[0], "{name}: not found in the first frame");
        for i in 1..path.views.len() {
            assert!(
                done.followed[i],
                "{name}: not followed into frame {i} (reported: {})",
                done.reported[i]
            );
            assert!(
                done.corners[i] < 1.0,
                "{name}: frame {i}: the label drawn {:.2} px out",
                done.corners[i]
            );
            assert!(
                done.place[i] < 0.005,
                "{name}: frame {i}: placed {:.2}% of its distance out",
                100.0 * done.place[i]
            );
        }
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

    // Labels round a bottle and a cup.
    let picture = self::picture();
    let other_way = mirrored(&picture);
    for (i, case) in label_views().iter().enumerate() {
        let (name, label, view) = (case.name, &case.label, &case.view);
        let detector = label_detector(label, &picture);
        let seen = find_label(
            &detector,
            &draw_label(label, &picture, view, 3, 1300 + i as u64),
        );
        let mirrored = find_label(
            &detector,
            &draw_label(label, &other_way, view, 3, 1400 + i as u64),
        );
        match seen {
            Some(found) => println!(
                "  {name}: found on {} points, the label drawn {:.2} px out, placed {:.2}% out, turned {:.2} degrees; printed the other way round {}",
                found.num_inliers,
                label_error(&found, label, view),
                100.0 * place_error(&found, view),
                turn_error(&found, view),
                mirrored.map_or("not found".to_string(), |m| format!("FOUND on {} points", m.num_inliers)),
            ),
            None => println!("  {name}: NOT FOUND"),
        }
    }
    let count: usize = std::env::var("QUAR_CODES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(400)
        / 4;
    for label in [Label::bottle(), Label::cup()] {
        let detector = label_detector(&label, &picture);
        let taken: Vec<usize> = code_views(count, 10)
            .iter()
            .enumerate()
            .filter_map(|(i, view)| {
                find_label(&detector, &draw_code(view, 2000 + i as u64)).map(|f| f.num_inliers)
            })
            .collect();
        println!(
            "QR codes taken for the label round {}: {} of {count} (on {:?} points)",
            label.name,
            taken.len(),
            taken
        );
    }
    for (k, (label, path)) in label_paths().iter().enumerate() {
        let mut detector = label_detector(label, &picture);
        let done = follow_label(&mut detector, label, &picture, path, 1600 + 100 * k as u64);
        if std::env::var("QUAR_FRAMES").is_ok() {
            for i in 0..path.views.len() {
                println!(
                    "    {i}: followed {} {:.2} px {:.3}% {:.1} ms",
                    done.followed[i],
                    done.corners[i],
                    100.0 * done.place[i],
                    done.track_ms[i]
                );
            }
        }
        let followed = done.followed.iter().filter(|&&f| f).count();
        let after: Vec<f64> = done
            .corners
            .iter()
            .skip(1)
            .copied()
            .filter(|x| x.is_finite())
            .collect();
        let mut ms: Vec<f64> = done.track_ms.iter().skip(1).copied().collect();
        ms.sort_by(f64::total_cmp);
        println!(
            "  {}: followed in {followed} of {} frames; the label drawn {:.2} px out (rms), {:.2} at worst; first frame {:.2} px; {:.1} ms a frame followed (median), first {:.1} ms",
            path.name,
            path.views.len() - 1,
            (after.iter().map(|x| x * x).sum::<f64>() / after.len().max(1) as f64).sqrt(),
            after.iter().copied().fold(0.0, f64::max),
            done.corners[0],
            ms[ms.len() / 2],
            done.track_ms[0],
        );
        let (mut errors, mut times) = (Vec::new(), Vec::new());
        for (i, view) in path.views.iter().enumerate() {
            let rgba = draw_label(label, &picture, view, 2, 1600 + 100 * k as u64 + i as u64);
            let began = std::time::Instant::now();
            let found = find_label(&detector, &rgba);
            times.push(began.elapsed().as_secs_f64() * 1000.0);
            if let Some(found) = found {
                errors.push(label_error(&found, label, view));
            }
        }
        times.sort_by(f64::total_cmp);
        println!(
            "      found afresh: in {} of {} frames; the label drawn {:.2} px out (rms), {:.2} at worst; {:.1} ms a frame (median)",
            errors.len(),
            path.views.len(),
            (errors.iter().map(|x| x * x).sum::<f64>() / errors.len().max(1) as f64).sqrt(),
            errors.iter().copied().fold(0.0, f64::max),
            times[times.len() / 2],
        );
    }
}
