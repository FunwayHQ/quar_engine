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
    behind_a_top(eye, place, TABLE, TABLE_X, TABLE_Z)
}

/// Whether a table top (at height `top`, spanning `xs` and `zs`) hides a
/// place of the room from an eye.
fn behind_a_top(eye: &Vec3, place: &Vec3, top: f64, xs: (f64, f64), zs: (f64, f64)) -> bool {
    let drop = place.y - eye.y;
    if drop.abs() < 1e-9 {
        return false;
    }
    let along = (top - eye.y) / drop;
    if along <= 0.0 || along >= 0.999 {
        return false; // the table is not between them (or the place is on it)
    }
    let x = eye.x + along * (place.x - eye.x);
    let z = eye.z + along * (place.z - eye.z);
    x > xs.0 && x < xs.1 && z > zs.0 && z < zs.1
}

/// Walk the camera through `places` (in the room's axes) and track it. With
/// `table`, what the table top hides is not drawn.
fn walk(places: &[Vec3], seed: u64, table: bool) -> Walk {
    walk_along(
        &camera_in_room,
        &|eye, place| table && behind_the_table(eye, place),
        places,
        seed,
        &mut |_, _| {},
    )
}

/// Walk the camera along `path` (its pose in the room at progress 0 to 1)
/// through `places`, leaving out what `hides` says is hidden from the eye,
/// and track it. `watch` is shown the tracker after every frame.
fn walk_along(
    path: &dyn Fn(f64) -> (Mat3, Vec3),
    hides: &dyn Fn(&Vec3, &Vec3) -> bool,
    places: &[Vec3],
    seed: u64,
    watch: &mut dyn FnMut(usize, &Tracker6DoF),
) -> Walk {
    let (r0, c0) = path(0.0);
    let to_world = |room: &Vec3| r0.transpose().mul_vec(&room.sub(&c0));
    let scene = Scene::of_points(seed, &places.iter().map(to_world).collect::<Vec<_>>());
    let pose = |s: f64| {
        let (orientation, centre) = path(s);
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
        let eye = path(shown_ms / duration_ms).1;
        let seen = scene.without(&|world: &Vec3| hides(&eye, &r0.mul_vec(world).add(&c0)));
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
        watch(i, &tracker);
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

/// Things on the wall ahead where `x` lies in one of `on`, others standing
/// about in the box `xs`, `ys`, `zs` before it, and the floor.
fn wall_and_things(on: &[(f64, f64)], xs: (f64, f64), ys: (f64, f64), zs: (f64, f64)) -> Walk {
    let mut rng = Rng::new(88);
    let mut within = |(from, to): (f64, f64)| from + (to - from) * rng.uniform();
    let mut places = Vec::new();
    for _ in 0..420 {
        places.push(Vec3::new(within((-2.2, 2.2)), FLOOR, within((0.6, 5.0))));
    }
    for &x in on {
        for _ in 0..(110.0 * (x.1 - x.0)) as usize {
            places.push(Vec3::new(within(x), within((-1.2, 1.1)), BACK_WALL));
        }
    }
    for _ in 0..70 {
        places.push(Vec3::new(within(xs), within(ys), within(zs)));
    }
    walk(&places, 57, false)
}

#[test]
fn a_wall_is_not_carried_on_through_what_stands_beside_it() {
    // The wall is mapped as far as a plant that stands at its end.
    let walk = wall_and_things(&[(-2.2, 1.0)], (1.3, 2.3), (-0.8, 1.0), (3.1, 3.6));
    let plant = Vec3::new(1.8, 0.0, 3.35);
    let landing = walk.looking_at(&plant).expect("something");
    let away = landing.distance / walk.units / (plant - walk.r0.mul_vec(&walk.last.1)).norm();
    assert!(
        (away - 1.0).abs() < 0.12,
        "lands at {away:.2} of the plant's distance ({})",
        landing.kind
    );
}

#[test]
fn a_tap_on_a_bare_wall_over_a_sofa_lands_on_the_wall() {
    let walk = wall_and_things(
        &[(-2.2, -0.9), (1.0, 2.2)],
        (-0.8, 0.9),
        (0.35, 1.1),
        (3.4, 4.2),
    );
    for height in [-0.7, -0.4, -0.1] {
        let place = Vec3::new(0.05, height, BACK_WALL);
        let landing = walk.looking_at(&place).expect("a wall");
        let there = walk.in_room(&landing.position);
        assert!(landing.upright);
        assert!(
            (there.z - BACK_WALL).abs() < 0.2,
            "{height} up the wall lands {:.2} away, not {BACK_WALL} ({})",
            there.z,
            landing.kind
        );
    }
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

/// A phone held out at a floor and only swung a little, to and fro about
/// where it was, once in two seconds: `ahead` and back or side to side,
/// setting out at `phase` of a turn. Nobody takes a step.
fn swung(ahead: bool, phase: f64, s: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let t = 10.0 * s;
    let main = SWING * (turn * (0.5 * t + phase)).sin();
    let little = 0.01 * (turn * 0.35 * t + 2.0).sin();
    let lift = 0.02 * (turn * 0.8 * t + 0.5).sin();
    let yaw = (2.0 * (turn * 0.17 * t).sin()).to_radians();
    let pitch = -(35.0 + 2.0 * (turn * 0.23 * t + 1.0).sin()).to_radians();
    let centre = if ahead {
        Vec3::new(little, lift, main)
    } else {
        Vec3::new(main, lift, little)
    };
    (rot_y(yaw).mul(&rot_x(pitch)), centre)
}
const SWING: f64 = 0.1;

/// When a floor is first found by such a swing (seconds), and how far below
/// the camera's start it is at the end of ten seconds, in the room's units.
fn floor_by_a_swing(ahead: bool, phase: f64) -> (Option<f64>, Option<f64>) {
    let path = |s: f64| swung(ahead, phase, s);
    let (r0, c0) = path(0.0);
    let mut rng = Rng::new(2033);
    let places: Vec<Vec3> = (0..1000)
        .map(|_| Vec3::new(rng.symmetric(2.0), FLOOR, 0.3 + 3.7 * rng.uniform()))
        .collect();
    let mut found = None;
    // The tracker's units per unit of the room, by where it says the camera
    // was from its start against where it was, over all frames.
    let (mut both, mut truth) = (0.0, 0.0);
    let walk = walk_along(&path, &|_, _| false, &places, 47, &mut |i, tracker| {
        let t = tracker.get_pose().translation;
        let is = r0
            .transpose()
            .mul_vec(&path(i as f64 / (FRAMES - 1) as f64).1.sub(&c0));
        both += Vec3::new(t[0] as f64, t[1] as f64, t[2] as f64).dot(&is);
        truth += is.dot(&is);
        if found.is_none() && tracker.surfaces().iter().any(|surface| surface.floor) {
            found = Some(i as f64 * FRAME_MS / 1000.0);
        }
    });
    let below = walk
        .floor()
        .map(|floor| r0.mul_vec(&floor.centre).y * truth / both + c0.y);
    (found, below)
}

fn report_swings() -> Vec<(Option<f64>, Option<f64>)> {
    [false, true]
        .into_iter()
        .flat_map(|ahead| [0.0, 0.25, 0.5, 0.75].map(|phase| (ahead, phase)))
        .map(|(ahead, phase)| {
            let (found, below) = floor_by_a_swing(ahead, phase);
            println!(
                "{} from {phase}: found after {found:.2?} s, {below:.3?} below",
                if ahead { "ahead" } else { "aside" }
            );
            (found, below)
        })
        .collect()
}

#[test]
fn a_small_swing_shows_the_floor() {
    // Ten centimetres either way: from the middle of the swing, where most
    // points are first seen, either end is too near for a point's place to
    // be known well, and the two ends are twice as far from each other.
    let swings = report_swings();
    for (found, below) in &swings {
        let below = below.expect("a floor at the end");
        assert!(found.is_some_and(|at| at < 3.0), "found after {found:?} s");
        assert!(
            (below - FLOOR).abs() < 0.06,
            "{below:.3} below, not {FLOOR}"
        );
    }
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

// Standing at a table. The phone is 1.3 above the floor and the table's top
// 0.72 above the floor (0.58 below the phone); its near edge is 0.2 ahead.
const AT_FLOOR: f64 = 1.3;
const AT_TABLE: f64 = 0.58;
const AT_TABLE_X: (f64, f64) = (-0.6, 0.6);
const AT_TABLE_Z: (f64, f64) = (0.2, 1.0);
const AT_WALL: f64 = 3.2;

/// Someone at a table, looking down at it: swaying side to side and
/// stepping along it to the right for six seconds, then turning to the
/// floor beside it.
fn at_the_table(s: f64) -> (Mat3, Vec3) {
    let turn = std::f64::consts::TAU;
    let away = smooth((s - 0.6) / 0.15);
    let yaw = (6.0 * (turn * 0.8 * s).sin() + 45.0 * away).to_radians();
    let pitch = -(48.0 + 3.0 * (turn * 1.3 * s).sin() + 14.0 * away).to_radians();
    let roll = (1.5 * (turn * 2.1 * s).sin()).to_radians();
    let orientation = rot_y(yaw).mul(&rot_x(pitch)).mul(&rot_z(roll));
    let centre = Vec3::new(
        0.5 * s + 0.12 * (turn * 1.5 * s).sin(),
        0.02 * (turn * 1.1 * s).sin(),
        0.03 * (turn * 0.9 * s).sin(),
    );
    (orientation, centre)
}

/// What the table's top hides from an eye.
fn under_the_top(eye: &Vec3, place: &Vec3) -> bool {
    behind_a_top(eye, place, AT_TABLE, AT_TABLE_X, AT_TABLE_Z)
}

/// The room at the table: the floor about it, the table's top with
/// `on_top` things on it to see, and a wall ahead.
fn table_room_places(on_top: usize) -> Vec<Vec3> {
    let mut rng = Rng::new(2027);
    let mut places = Vec::new();
    for _ in 0..450 {
        places.push(Vec3::new(
            rng.symmetric(2.6),
            AT_FLOOR,
            -0.4 + 3.6 * rng.uniform(),
        ));
    }
    for _ in 0..on_top {
        places.push(Vec3::new(
            AT_TABLE_X.0 + (AT_TABLE_X.1 - AT_TABLE_X.0) * rng.uniform(),
            AT_TABLE,
            AT_TABLE_Z.0 + (AT_TABLE_Z.1 - AT_TABLE_Z.0) * rng.uniform(),
        ));
    }
    for _ in 0..200 {
        places.push(Vec3::new(
            rng.symmetric(2.6),
            -1.0 + 2.3 * rng.uniform(),
            AT_WALL,
        ));
    }
    places
}

/// What the middle of the picture truly looks at from a camera in the room
/// at the table: "table", "floor" or "other".
fn truly_in_the_middle(orientation: &Mat3, centre: &Vec3) -> &'static str {
    let ahead = orientation.mul_vec(&Vec3::new(0.0, 0.0, 1.0));
    if ahead.y <= 1e-6 {
        return "other";
    }
    let to_top = (AT_TABLE - centre.y) / ahead.y;
    let (x, z) = (centre.x + to_top * ahead.x, centre.z + to_top * ahead.z);
    if x > AT_TABLE_X.0 && x < AT_TABLE_X.1 && z > AT_TABLE_Z.0 && z < AT_TABLE_Z.1 {
        return "table";
    }
    let to_floor = (AT_FLOOR - centre.y) / ahead.y;
    if centre.z + to_floor * ahead.z < AT_WALL {
        "floor"
    } else {
        "other"
    }
}

/// A walk at the table with `on_top` things on its top, and what the
/// middle of the picture landed on in every frame.
fn at_a_table(on_top: usize, seed: u64) -> (Walk, Vec<Option<Landing>>) {
    let (walk, middle, _) = at_a_table_mapping(on_top, seed);
    (walk, middle)
}

/// As `at_a_table`, with the map's points (all, and the well-placed ones)
/// every 20 frames.
#[allow(clippy::type_complexity)]
fn at_a_table_mapping(
    on_top: usize,
    seed: u64,
) -> (Walk, Vec<Option<Landing>>, Vec<(Vec<f64>, Vec<f64>)>) {
    let mut middle = Vec::new();
    let mut maps = Vec::new();
    let walk = walk_along(
        &at_the_table,
        &under_the_top,
        &table_room_places(on_top),
        seed,
        &mut |i, tracker| {
            middle.push(tracker.landing_at(WIDTH as f64 / 2.0, HEIGHT as f64 / 2.0));
            if i % 20 == 0 {
                maps.push((tracker.get_map_points(), tracker.get_settled_map_points()));
            }
        },
    );
    (walk, middle, maps)
}

/// What a landing is, in the room at the table: "table", "floor", "other"
/// or "nothing".
fn landed_on(walk: &Walk, landing: &Option<Landing>) -> &'static str {
    match landing {
        None => "nothing",
        Some(landing) => {
            let height = walk.in_room(&landing.position).y;
            if (height - AT_TABLE).abs() < 0.06 {
                "table"
            } else if (height - AT_FLOOR).abs() < 0.08 {
                "floor"
            } else {
                "other"
            }
        }
    }
}

/// `cargo test --release --test surfaces_ground_truth -- --ignored --nocapture report_at_the_table`
#[test]
#[ignore]
fn report_at_the_table() {
    let duration_ms = (FRAMES - 1) as f64 * FRAME_MS;
    let counts: Vec<usize> = std::env::var("QUAR_ON_TOP")
        .ok()
        .map(|v| v.split(",").filter_map(|n| n.trim().parse().ok()).collect())
        .unwrap_or(vec![30, 60, 120]);
    for on_top in counts {
        let (walk, middle, maps) = at_a_table_mapping(on_top, 41);
        let on_top_of = |flat: &Vec<f64>| {
            flat.chunks(3)
                .map(|p| walk.in_room(&Vec3::new(p[0], p[1], p[2])))
                .filter(|p| {
                    (p.y - AT_TABLE).abs() < 0.05
                        && p.x > AT_TABLE_X.0 - 0.05
                        && p.x < AT_TABLE_X.1 + 0.05
                        && p.z > AT_TABLE_Z.0 - 0.05
                        && p.z < AT_TABLE_Z.1 + 0.05
                })
                .count()
        };
        println!(
            "{on_top} things on the table: units {:.3}, {} mapped points, {} surfaces",
            walk.units,
            walk.tracker.map_point_count(),
            walk.surfaces().len()
        );
        for surface in walk.surfaces() {
            let centre = walk.in_room(&surface.centre);
            println!(
                "  id {} {} {} on {} points, area {:.2}, centre ({:.2},{:.2},{:.2})",
                surface.id,
                if surface.upright { "upright" } else { "level" },
                if surface.floor { "floor" } else { "" },
                surface.points,
                surface.area / (walk.units * walk.units),
                centre.x,
                centre.y,
                centre.z
            );
        }
        for start in (0..FRAMES).step_by(20) {
            let mut counts = std::collections::BTreeMap::new();
            let mut truth = std::collections::BTreeMap::new();
            for i in start..(start + 20).min(FRAMES) {
                let (orientation, centre) = at_the_table(i as f64 * FRAME_MS / duration_ms);
                *truth
                    .entry(truly_in_the_middle(&orientation, &centre))
                    .or_insert(0) += 1;
                let kind = middle[i].as_ref().map(|l| l.kind).unwrap_or("-");
                *counts
                    .entry(format!("{}/{kind}", landed_on(&walk, &middle[i])))
                    .or_insert(0) += 1;
            }
            let (all, settled) = &maps[start / 20];
            println!(
                "  frames {start:3}: on the table {} mapped, {} well placed; truly {truth:?}; landed {counts:?}",
                on_top_of(all),
                on_top_of(settled)
            );
        }
    }
}

/// How the middle of the picture landed over some frames of a walk at the
/// table: on the table, on the floor, elsewhere (neither), or nowhere.
fn tally(walk: &Walk, middle: &[Option<Landing>], frames: std::ops::Range<usize>) -> [usize; 4] {
    let mut counts = [0; 4];
    for landing in &middle[frames] {
        counts[match landed_on(walk, landing) {
            "table" => 0,
            "floor" => 1,
            "other" => 2,
            _ => 3,
        }] += 1;
    }
    counts
}

/// The first frames of the walk look down at the table (to frame 180), the
/// last ones at the floor beside it (from frame 225).
const LOOKING_AT_THE_TABLE: std::ops::Range<usize> = 0..180;
const LOOKING_AT_THE_FLOOR: std::ops::Range<usize> = 225..FRAMES;

#[test]
fn standing_at_a_table_the_middle_of_the_picture_lands_on_it_then_on_the_floor() {
    let (walk, middle) = at_a_table(30, 41);
    let duration_ms = (FRAMES - 1) as f64 * FRAME_MS;
    for i in LOOKING_AT_THE_TABLE.chain(LOOKING_AT_THE_FLOOR) {
        let (orientation, centre) = at_the_table(i as f64 * FRAME_MS / duration_ms);
        assert_eq!(
            truly_in_the_middle(&orientation, &centre),
            if i < 180 { "table" } else { "floor" },
            "the walk itself, frame {i}"
        );
    }
    // From the second third of a second on, the table; the floor at the end.
    let [table, floor, other, nothing] = tally(&walk, &middle, 10..180);
    assert!(
        table >= 165 && other == 0,
        "looking at the table: {table} on it, {floor} on the floor, {other} elsewhere, {nothing} on nothing"
    );
    let [table, floor, other, nothing] = tally(&walk, &middle, LOOKING_AT_THE_FLOOR);
    assert!(
        floor == LOOKING_AT_THE_FLOOR.len(),
        "looking at the floor: {floor} on it, {table} on the table, {other} elsewhere, {nothing} on nothing"
    );
    // Each where it is: within 3% of how far away.
    let table = walk.level_at(AT_TABLE).expect("the table");
    let floor = walk.floor().expect("the floor");
    assert_ne!(table.id, floor.id);
    assert!((walk.in_room(&table.centre).y - AT_TABLE).abs() < 0.03);
    assert!((walk.in_room(&floor.centre).y - AT_FLOOR).abs() < 0.05);
}

#[test]
fn a_table_with_a_few_things_on_it_is_not_seen_through_to_the_floor() {
    // Twelve things on a table top of a square metre: too few, for most of
    // the walk, for the table to be a surface (that takes ten), and too far
    // apart for five of them to lie about the place where the line comes
    // down. The floor is found, and its plane continued would take the
    // line, under the table. The few points round the place are taken
    // instead, once they surround it. (Before they were, the line went
    // through to the floor until frame 160.)
    let (walk, middle) = at_a_table(12, 41);
    let [table, floor, other, nothing] = tally(&walk, &middle, 100..180);
    assert!(
        table >= 76 && other == 0,
        "looking at the table: {table} on it, {floor} on the floor, {other} elsewhere, {nothing} on nothing"
    );
    let [table, floor, other, nothing] = tally(&walk, &middle, LOOKING_AT_THE_FLOOR);
    assert!(
        floor == LOOKING_AT_THE_FLOOR.len(),
        "looking at the floor: {floor} on it, {table} on the table, {other} elsewhere, {nothing} on nothing"
    );
    // And no landing at all at a height where there is nothing.
    let [_, _, other, _] = tally(&walk, &middle, 0..FRAMES);
    assert_eq!(
        other, 0,
        "landings at neither the table's height nor the floor's"
    );
}
