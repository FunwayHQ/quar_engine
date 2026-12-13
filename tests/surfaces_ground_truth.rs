//! Ground-truth tests for the surfaces the tracker finds in its map.
//!
//! A room with a floor, a table and two walls is drawn along a known camera
//! path, as a phone held in a hand would see it while its holder takes a
//! step to the side: looking down and ahead, turning a little. The frames,
//! a gyroscope and an orientation sensor are fed to the tracker as a page
//! feeds them, and what the tracker then says of the room's surfaces is
//! compared with the room.
//!
//! One camera cannot measure distance, so the tracker's world is in units
//! of its own. They are compared with the room's through how far the
//! tracker says the camera travelled against how far it did.
//!
//! `cargo test --release --test surfaces_ground_truth -- --ignored --nocapture report`
//! prints what was found.

mod common;

use common::*;
use quar_engine::tracker::gyro::AxisOrder;
use quar_engine::tracker::linalg::{Mat3, Vec3};
use quar_engine::tracker::{Landing, Surface, Tracker6DoF, UpSource};
use std::sync::OnceLock;

const WIDTH: u32 = 480;
const HEIGHT: u32 = 360;
const FRAMES: usize = 300;
const FRAME_MS: f64 = 1000.0 / 30.0;

// The room, in its own axes: X right, Y down (gravity), Z forward, with the
// camera starting at the origin, 1.2 above the floor.
const FLOOR: f64 = 1.2;
const TABLE: f64 = 0.55;
const TABLE_X: (f64, f64) = (-0.65, 0.65);
const TABLE_Z: (f64, f64) = (1.7, 2.7);
const BACK_WALL: f64 = 5.0;
const LEFT_WALL: f64 = -2.2;

fn smooth(s: f64) -> f64 {
    let u = s.clamp(0.0, 1.0);
    u * u * (3.0 - 2.0 * u)
}

/// The camera in the room at progress `s` (0 to 1), as someone looking a
/// room over holds a phone: down at the floor and the table at first, then
/// raised towards the walls (the floor stays in the bottom of the picture),
/// swept slowly from the wall on the left round to the wall ahead, while
/// stepping steadily to the right and forward. One unbroken look: the
/// tracker has no way yet of joining up parts of a room seen separately,
/// and what it maps after turning right away comes out at a scale of its
/// own (see the limits in CLAUDE.md).
fn camera_in_room(s: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let yaw = (-35.0 + 50.0 * s + 2.0 * (turn * 2.6 * s).sin()).to_radians();
    let raised = smooth((s - 0.15) / 0.3);
    let pitch = -(31.0 - 21.0 * raised + 3.0 * (turn * 1.1 * s).sin()).to_radians();
    let roll = (1.5 * (turn * 2.1 * s).sin()).to_radians();
    let orientation = rot_y(yaw).mul(&rot_x(pitch)).mul(&rot_z(roll));
    let centre = Vec3::new(s, 0.02 * (turn * 1.6 * s).sin(), 0.5 * s);
    (orientation, centre)
}

/// What the tracker made of a walk through a scene.
struct Walk {
    tracker: Tracker6DoF,
    /// The first camera's orientation in the room: the tracker's world is
    /// that camera's frame.
    r0: Mat3,
    /// The camera's true pose in the tracker's world at the last frame.
    last: (Mat3, Vec3),
    /// The tracker's units per unit of the room.
    units: f64,
    /// The ids of the surfaces at every look, in order.
    looks: Vec<Vec<u32>>,
}

impl Walk {
    /// A place in the room, in the tracker's world and units.
    fn in_world(&self, room: &Vec3) -> Vec3 {
        self.r0.transpose().mul_vec(room).scale(self.units)
    }

    /// A direction in the room, in the tracker's world.
    fn direction(&self, room: &Vec3) -> Vec3 {
        self.r0.transpose().mul_vec(room)
    }

    /// A place of the tracker's world, in the room's axes and units.
    fn in_room(&self, world: &Vec3) -> Vec3 {
        self.r0.mul_vec(world).scale(1.0 / self.units)
    }

    fn up(&self) -> Vec3 {
        self.direction(&Vec3::new(0.0, -1.0, 0.0))
    }

    fn surfaces(&self) -> &[Surface] {
        self.tracker.surfaces()
    }

    fn floor(&self) -> Option<&Surface> {
        self.surfaces().iter().find(|surface| surface.floor)
    }

    /// The level surface nearest a height below the camera's start.
    fn level_at(&self, below: f64) -> Option<&Surface> {
        let height = |surface: &Surface| -self.in_room(&surface.centre).y;
        self.surfaces()
            .iter()
            .filter(|surface| !surface.upright)
            .min_by(|a, b| {
                (height(a) + below)
                    .abs()
                    .partial_cmp(&(height(b) + below).abs())
                    .expect("finite")
            })
    }

    /// The upright surface that faces nearest `facing` (a direction in the
    /// room).
    fn wall_facing(&self, facing: &Vec3) -> Option<&Surface> {
        let facing = self.direction(facing);
        self.surfaces()
            .iter()
            .filter(|surface| surface.upright)
            .max_by(|a, b| {
                a.normal
                    .dot(&facing)
                    .partial_cmp(&b.normal.dot(&facing))
                    .expect("finite")
            })
    }

    /// What the line of sight from the last camera position to a place in
    /// the room lands on.
    fn looking_at(&self, room: &Vec3) -> Option<Landing> {
        let eye = self.last.1.scale(self.units);
        let direction = self.in_world(room).sub(&eye);
        self.tracker.landing_of(&eye, &direction)
    }
}

/// Whether the table top hides a place of the room from an eye in the room:
/// the line from one to the other passes through it.
fn behind_the_table(eye: &Vec3, place: &Vec3) -> bool {
    let drop = place.y - eye.y;
    if drop.abs() < 1e-9 {
        return false;
    }
    let along = (TABLE - eye.y) / drop;
    if along <= 0.0 || along >= 0.999 {
        return false; // the table is not between them (or the place is on it)
    }
    let x = eye.x + along * (place.x - eye.x);
    let z = eye.z + along * (place.z - eye.z);
    x > TABLE_X.0 && x < TABLE_X.1 && z > TABLE_Z.0 && z < TABLE_Z.1
}

/// Walk the camera through `places` (in the room's axes) and track it. With
/// `table`, what the table top hides is not drawn.
fn walk(places: &[Vec3], seed: u64, table: bool) -> Walk {
    let (r0, c0) = camera_in_room(0.0);
    let to_world = |room: &Vec3| r0.transpose().mul_vec(&room.sub(&c0));
    let scene = Scene::of_points(seed, &places.iter().map(to_world).collect::<Vec<_>>());
    let pose = |s: f64| {
        let (orientation, centre) = camera_in_room(s);
        (r0.transpose().mul(&orientation), to_world(&centre))
    };
    let up = r0.transpose().mul_vec(&Vec3::new(0.0, -1.0, 0.0));

    let intrinsics = Intrinsics::tracker_default(WIDTH, HEIGHT);
    let mut noise = Rng::new(4321);
    let mut sensor_noise = Rng::new(77);
    let mut tracker = Tracker6DoF::new(WIDTH, HEIGHT);
    // The phone has been here before: how its gyroscope reads is known.
    let gyro = GyroModel::iphone();
    assert!(tracker.believe_gyro_reading(AxisOrder::WebKit, gyro.frame_delay_ms));

    let duration_ms = (FRAMES - 1) as f64 * FRAME_MS;
    let orientation = |t_ms: f64| pose(t_ms / duration_ms).0;
    let mut next_rate_ms = -200.0;
    let mut next_tilt_ms = -50.0;
    let mut looks = Vec::new();
    let mut last = pose(0.0);
    let mut travelled = (0.0, 0.0);
    for i in 0..FRAMES {
        let shown_ms = i as f64 * FRAME_MS;
        let (r_wc, centre) = pose(shown_ms / duration_ms);
        let eye = camera_in_room(shown_ms / duration_ms).1;
        let seen = scene
            .without(&|world: &Vec3| table && behind_the_table(&eye, &r0.mul_vec(world).add(&c0)));
        let frame = render(
            &seen,
            &intrinsics,
            WIDTH as usize,
            HEIGHT as usize,
            &r_wc,
            &centre,
            9.0,
            1.5,
            &mut noise,
        );
        let stamped_ms = shown_ms + gyro.frame_delay_ms;
        while next_rate_ms <= stamped_ms {
            let (alpha, beta, gamma) =
                gyro_reading(&orientation, next_rate_ms, &gyro, &mut sensor_noise);
            tracker.push_rotation_rate(next_rate_ms, alpha, beta, gamma, 0.0);
            next_rate_ms += 10.0;
        }
        // The orientation sensor, sixty times a second, a little off.
        while next_tilt_ms <= stamped_ms {
            let (beta, gamma) = orientation_reading(
                &orientation(next_tilt_ms.max(0.0)),
                &up,
                0.4,
                &mut sensor_noise,
            );
            tracker.push_orientation(next_tilt_ms, 0.0, beta, gamma, 0.0);
            next_tilt_ms += 1000.0 / 60.0;
        }
        let estimate = tracker
            .process_frame_at(&frame, WIDTH, HEIGHT, stamped_ms)
            .expect("a pose for every frame");
        looks.push(
            tracker
                .surfaces()
                .iter()
                .map(|surface| surface.id)
                .collect(),
        );
        last = (r_wc, centre);
        let t = estimate.translation;
        travelled = (
            Vec3::new(t[0] as f64, t[1] as f64, t[2] as f64).norm(),
            centre.norm(),
        );
    }
    Walk {
        tracker,
        r0,
        last,
        units: travelled.0 / travelled.1,
        looks,
    }
}

/// The room's points: a floor, a table top, the wall ahead and the wall to
/// the left, each with things on it to see.
fn room_places() -> Vec<Vec3> {
    let mut rng = Rng::new(2026);
    let mut places = Vec::new();
    for _ in 0..520 {
        places.push(Vec3::new(
            rng.symmetric(2.2),
            FLOOR,
            0.6 + 4.4 * rng.uniform(),
        ));
    }
    for _ in 0..170 {
        places.push(Vec3::new(
            TABLE_X.0 + (TABLE_X.1 - TABLE_X.0) * rng.uniform(),
            TABLE,
            TABLE_Z.0 + (TABLE_Z.1 - TABLE_Z.0) * rng.uniform(),
        ));
    }
    for _ in 0..380 {
        places.push(Vec3::new(
            rng.symmetric(2.2),
            -1.2 + 2.4 * rng.uniform(),
            BACK_WALL,
        ));
    }
    for _ in 0..260 {
        places.push(Vec3::new(
            LEFT_WALL,
            -1.2 + 2.4 * rng.uniform(),
            1.0 + 4.0 * rng.uniform(),
        ));
    }
    places
}

fn room() -> &'static Walk {
    static ROOM: OnceLock<Walk> = OnceLock::new();
    ROOM.get_or_init(|| walk(&room_places(), 31, true))
}

/// The angle between two directions, in degrees.
fn apart(a: &Vec3, b: &Vec3) -> f64 {
    angle_between_deg(a, b)
}

/// `cargo test --release --test surfaces_ground_truth -- --ignored --nocapture report`
#[test]
#[ignore]
fn report() {
    let walk = room();
    println!(
        "units per room unit {:.3}; up {:?} by the {} ({:.2} degrees off); {} mapped points; {} surfaces",
        walk.units,
        walk.tracker.up(),
        walk.tracker.up_source().name(),
        apart(&walk.tracker.up(), &walk.up()),
        walk.tracker.map_point_count(),
        walk.surfaces().len()
    );
    for surface in walk.surfaces() {
        let centre = walk.in_room(&surface.centre);
        let normal = walk.r0.mul_vec(&surface.normal);
        let corners: Vec<Vec3> = surface.outline.iter().map(|c| walk.in_room(c)).collect();
        let span = |pick: &dyn Fn(&Vec3) -> f64| {
            let values: Vec<f64> = corners.iter().map(pick).collect();
            (
                values.iter().cloned().fold(f64::INFINITY, f64::min),
                values.iter().cloned().fold(f64::NEG_INFINITY, f64::max),
            )
        };
        println!(
            "  id {} {} {} points {:3} area {:5.2} | centre ({:5.2},{:5.2},{:5.2}) normal ({:5.2},{:5.2},{:5.2}) | x {:5.2}..{:5.2} y {:5.2}..{:5.2} z {:5.2}..{:5.2}",
            surface.id,
            if surface.upright { "upright" } else { "level  " },
            if surface.floor { "floor" } else { "     " },
            surface.points,
            surface.area / (walk.units * walk.units),
            centre.x, centre.y, centre.z,
            normal.x, normal.y, normal.z,
            span(&|c| c.x).0, span(&|c| c.x).1,
            span(&|c| c.y).0, span(&|c| c.y).1,
            span(&|c| c.z).0, span(&|c| c.z).1,
        );
    }
    // How the map stands about the table and the walls.
    let about = |flat: Vec<f64>, pick: &dyn Fn(&Vec3) -> bool| {
        flat.chunks(3)
            .map(|p| walk.in_room(&Vec3::new(p[0], p[1], p[2])))
            .filter(|p| pick(p))
            .count()
    };
    let on_table = |p: &Vec3| {
        p.x > TABLE_X.0 - 0.1
            && p.x < TABLE_X.1 + 0.1
            && p.z > TABLE_Z.0 - 0.1
            && p.z < TABLE_Z.1 + 0.1
            && (p.y - TABLE).abs() < 0.15
    };
    let on_left = |p: &Vec3| (p.x - LEFT_WALL).abs() < 0.15 && p.y < FLOOR - 0.1;
    let on_back = |p: &Vec3| (p.z - BACK_WALL).abs() < 0.2 && p.y < FLOOR - 0.1;
    println!(
        "  mapped on the table {} ({} well placed), on the left wall {} ({}), on the wall ahead {} ({})",
        about(walk.tracker.get_map_points(), &on_table),
        about(walk.tracker.get_settled_map_points(), &on_table),
        about(walk.tracker.get_map_points(), &on_left),
        about(walk.tracker.get_settled_map_points(), &on_left),
        about(walk.tracker.get_map_points(), &on_back),
        about(walk.tracker.get_settled_map_points(), &on_back),
    );
    let first_seen = |id: u32| walk.looks.iter().position(|look| look.contains(&id));
    for surface in walk.surfaces() {
        println!(
            "  id {} first seen at frame {:?}",
            surface.id,
            first_seen(surface.id)
        );
    }
    for (name, place) in [
        ("floor", Vec3::new(0.9, FLOOR, 3.4)),
        ("table", Vec3::new(0.0, TABLE, 2.2)),
        ("wall ahead", Vec3::new(0.5, 0.2, BACK_WALL)),
        ("wall to the left", Vec3::new(LEFT_WALL, 0.3, 3.5)),
    ] {
        match walk.looking_at(&place) {
            Some(landing) => {
                let at = walk.in_room(&landing.position);
                println!(
                    "  looking at the {name}: {} (surface {:?}) at ({:.2},{:.2},{:.2}), {:.3} from the place aimed at",
                    landing.kind,
                    landing.surface,
                    at.x, at.y, at.z,
                    at.sub(&place).norm()
                );
            }
            None => println!("  looking at the {name}: nothing"),
        }
    }
}

#[test]
fn the_tracker_learns_which_way_is_up() {
    let walk = room();
    assert_eq!(walk.tracker.up_source(), UpSource::Sensor);
    let off = apart(&walk.tracker.up(), &walk.up());
    assert!(off < 1.0, "up is {off:.2} degrees off");
}

#[test]
fn the_floor_is_found_level_and_at_its_height() {
    let walk = room();
    let floor = walk.floor().expect("a floor");
    assert!(!floor.upright);
    let tilt = apart(&floor.normal, &walk.up());
    assert!(tilt < 2.0, "the floor is {tilt:.2} degrees from level");
    let below = walk.in_room(&floor.centre).y;
    // 3% of how far away it is seen (about two and a half).
    assert!(
        (below - FLOOR).abs() < 0.075,
        "the floor is {below:.3} below the camera's start, not {FLOOR}"
    );
    // A good part of it: the room's floor is 4.4 by 4.4.
    let area = floor.area / (walk.units * walk.units);
    assert!(area > 4.0, "only {area:.2} of the floor is outlined");
}

#[test]
fn the_table_is_a_surface_of_its_own() {
    let walk = room();
    let floor = walk.floor().expect("a floor");
    let table = walk.level_at(TABLE).expect("a level surface");
    assert_ne!(table.id, floor.id, "the table was taken for the floor");
    assert!(!table.floor);
    let tilt = apart(&table.normal, &walk.up());
    assert!(tilt < 2.0, "the table is {tilt:.2} degrees from level");
    let below = walk.in_room(&table.centre).y;
    assert!(
        (below - TABLE).abs() < 0.06,
        "the table is {below:.3} below the camera's start, not {TABLE}"
    );
    // Its outline lies on the table, give or take a tenth of its size.
    for corner in &table.outline {
        let at = walk.in_room(corner);
        assert!(
            at.x > TABLE_X.0 - 0.1
                && at.x < TABLE_X.1 + 0.1
                && at.z > TABLE_Z.0 - 0.1
                && at.z < TABLE_Z.1 + 0.1,
            "the table's outline reaches ({:.2}, {:.2})",
            at.x,
            at.z
        );
    }
    let area = table.area / (walk.units * walk.units);
    let whole = (TABLE_X.1 - TABLE_X.0) * (TABLE_Z.1 - TABLE_Z.0);
    assert!(
        area > 0.5 * whole,
        "only {area:.2} of the table's {whole:.2} is outlined"
    );
}

#[test]
fn the_walls_are_found_upright_where_they_stand() {
    let walk = room();
    // The wall ahead faces the camera, which looks along +Z.
    let ahead = walk
        .wall_facing(&Vec3::new(0.0, 0.0, -1.0))
        .expect("the wall ahead");
    let facing = apart(&walk.r0.mul_vec(&ahead.normal), &Vec3::new(0.0, 0.0, -1.0));
    assert!(facing < 2.0, "the wall ahead faces {facing:.2} degrees off");
    let away = walk.in_room(&ahead.centre).z;
    assert!(
        (away - BACK_WALL).abs() < 0.15,
        "the wall ahead is {away:.3} away, not {BACK_WALL}"
    );
    // The wall to the left faces right.
    let left = walk
        .wall_facing(&Vec3::new(1.0, 0.0, 0.0))
        .expect("the wall to the left");
    assert_ne!(left.id, ahead.id);
    let facing = apart(&walk.r0.mul_vec(&left.normal), &Vec3::new(1.0, 0.0, 0.0));
    assert!(
        facing < 2.0,
        "the wall to the left faces {facing:.2} degrees off"
    );
    let across = walk.in_room(&left.centre).x;
    assert!(
        (across - LEFT_WALL).abs() < 0.09,
        "the wall to the left is at {across:.3}, not {LEFT_WALL}"
    );
    for wall in [ahead, left] {
        assert!(!wall.floor);
        let plumb = apart(&wall.normal, &walk.up());
        assert!(
            (plumb - 90.0).abs() < 2.0,
            "a wall leans {:.2} degrees",
            (plumb - 90.0).abs()
        );
    }
}

#[test]
fn a_line_of_sight_lands_where_the_room_is() {
    let walk = room();
    let floor = walk.floor().expect("a floor").id;
    let table = walk.level_at(TABLE).expect("a table").id;
    let ahead = walk
        .wall_facing(&Vec3::new(0.0, 0.0, -1.0))
        .expect("the wall ahead")
        .id;
    let left = walk
        .wall_facing(&Vec3::new(1.0, 0.0, 0.0))
        .expect("the wall to the left")
        .id;
    for (name, place, surface, upright) in [
        ("floor", Vec3::new(0.9, FLOOR, 3.4), floor, false),
        ("table", Vec3::new(0.0, TABLE, 2.2), table, false),
        ("wall ahead", Vec3::new(0.5, 0.2, BACK_WALL), ahead, true),
        (
            "wall to the left",
            Vec3::new(LEFT_WALL, 0.3, 3.5),
            left,
            true,
        ),
    ] {
        let landing = walk
            .looking_at(&place)
            .unwrap_or_else(|| panic!("nothing under a look at the {name}"));
        assert_eq!(landing.kind, "surface", "the {name}");
        assert_eq!(landing.surface, Some(surface), "the {name}");
        assert_eq!(landing.upright, upright, "the {name}");
        // Within 3% of how far away the place is.
        let eye = walk.in_room(&walk.last.1.scale(walk.units));
        let far = place.sub(&eye).norm();
        let off = walk.in_room(&landing.position).sub(&place).norm();
        assert!(
            off < 0.03 * far,
            "the look at the {name} lands {off:.3} from the place, {far:.2} away"
        );
    }
    // Up at the ceiling, where nothing is mapped: nothing.
    let eye = walk.last.1.scale(walk.units);
    assert!(walk.tracker.landing_of(&eye, &walk.up()).is_none());
}

#[test]
fn a_surface_keeps_its_number_from_first_sight() {
    let walk = room();
    assert!(walk.surfaces().len() >= 4);
    for surface in walk.surfaces() {
        let first = walk
            .looks
            .iter()
            .position(|look| look.contains(&surface.id))
            .expect("seen at some look");
        let gone = walk.looks[first..]
            .iter()
            .filter(|look| !look.contains(&surface.id))
            .count();
        assert_eq!(
            gone, 0,
            "surface {} was lost and found again under the same number",
            surface.id
        );
    }
    // And the four found in the room were there for most of the walk.
    let floor = walk.floor().expect("a floor").id;
    let first = walk
        .looks
        .iter()
        .position(|look| look.contains(&floor))
        .expect("seen");
    assert!(first < FRAMES / 2, "the floor showed only at frame {first}");
}

#[test]
fn points_scattered_about_a_room_show_no_surface() {
    // The same walk through a room with no floor, table or walls in it:
    // three hundred things at every distance and height, nothing flat, and
    // no flat side to the heap of them either (a heap that ended at a level
    // floor would show that floor).
    let mut rng = Rng::new(99);
    let mut places = Vec::new();
    while places.len() < 300 {
        let (x, z) = (rng.symmetric(2.2), 0.8 + 4.2 * rng.uniform());
        let lowest = 0.55 + 0.55 * (2.3 * x + 1.0).sin() * (1.9 * z).cos();
        let y = -1.2 + 2.4 * rng.uniform();
        if y < lowest {
            places.push(Vec3::new(x, y, z));
        }
    }
    let walk = walk(&places, 57, false);
    assert!(
        walk.tracker.map_point_count() > 60,
        "only {} points were mapped",
        walk.tracker.map_point_count()
    );
    let found: Vec<String> = walk
        .surfaces()
        .iter()
        .map(|surface| {
            let centre = walk.in_room(&surface.centre);
            format!(
                "{} on {} points, area {:.2}, at ({:.2}, {:.2}, {:.2})",
                if surface.upright { "upright" } else { "level" },
                surface.points,
                surface.area / (walk.units * walk.units),
                centre.x,
                centre.y,
                centre.z
            )
        })
        .collect();
    if std::env::var("QUAR_TRACE").is_ok() {
        for surface in walk.surfaces() {
            let centre = walk.in_room(&surface.centre);
            let near = |p: &Vec3| p.sub(&centre).norm() < 0.9;
            let scene: Vec<&Vec3> = places.iter().filter(|p| near(p)).collect();
            let mapped: Vec<Vec3> = walk
                .tracker
                .get_map_points()
                .chunks(3)
                .map(|p| walk.in_room(&Vec3::new(p[0], p[1], p[2])))
                .filter(|p| near(p))
                .collect();
            eprintln!(
                "about ({:.2},{:.2},{:.2}): {} points of the scene, {} of the map; thickness {:.3} (room units {:.3})",
                centre.x, centre.y, centre.z, scene.len(), mapped.len(), surface.thickness, surface.thickness / walk.units
            );
            let mut heights: Vec<f64> = mapped.iter().map(|p| p.y).collect();
            heights.sort_by(|a, b| a.partial_cmp(b).unwrap());
            eprintln!(
                "  heights of the mapped ones: {:?}",
                heights
                    .iter()
                    .map(|h| (h * 100.0).round() / 100.0)
                    .collect::<Vec<_>>()
            );
            let mut scene_heights: Vec<f64> = scene.iter().map(|p| p.y).collect();
            scene_heights.sort_by(|a, b| a.partial_cmp(b).unwrap());
            eprintln!(
                "  heights of the scene's: {:?}",
                scene_heights
                    .iter()
                    .map(|h| (h * 100.0).round() / 100.0)
                    .collect::<Vec<_>>()
            );
        }
        let mut heights = [0usize; 12];
        let settled = walk.tracker.get_settled_map_points();
        for p in settled.chunks(3) {
            let y = walk.in_room(&Vec3::new(p[0], p[1], p[2])).y;
            let bin = (((y + 1.2) / 0.2).floor().max(0.0) as usize).min(11);
            heights[bin] += 1;
        }
        eprintln!(
            "well-placed points by height, from 1.2 above the camera in steps of 0.2: {heights:?}"
        );
        let all = walk.tracker.get_map_points();
        let mut depths = [0usize; 12];
        for p in all.chunks(3) {
            let z = walk.in_room(&Vec3::new(p[0], p[1], p[2])).z;
            depths[((z / 0.5).floor().max(0.0) as usize).min(11)] += 1;
        }
        eprintln!("all points by distance ahead, in steps of 0.5: {depths:?}");
    }
    assert!(
        found.is_empty(),
        "surfaces among scattered points ({} mapped): {found:#?}",
        walk.tracker.map_point_count()
    );
}
