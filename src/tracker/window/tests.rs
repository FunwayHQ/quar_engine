//! A made-up walk: the phone swayed about in front of points in a room, with
//! what its sensors read and what its camera sees of them, both scattered.

use super::between::Between;
use super::steps::not_of_a_still_thing;
use super::*;
use crate::tracker::essential_pure::rotation_from_vector;
use crate::tracker::gyro::rotation_vector;

/// Where the camera sits beside the accelerometer (m).
const BESIDE: Vec3 = Vec3 {
    x: 0.02,
    y: -0.05,
    z: 0.0,
};
/// What the sensors read too much.
const GYRO_EXCESS: Vec3 = Vec3 {
    x: 0.004,
    y: -0.003,
    z: 0.002,
};
const FELT_EXCESS: Vec3 = Vec3 {
    x: 0.05,
    y: 0.02,
    z: -0.04,
};

/// Numbers that look random, the same each time.
struct Dice(u32);

impl Dice {
    /// From -1 to 1.
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        f64::from(self.0 >> 8) / f64::from(1u32 << 23) - 1.0
    }

    /// About bell-shaped, `scatter` wide.
    fn scattered(&mut self, scatter: f64) -> f64 {
        (0..6).map(|_| self.next()).sum::<f64>() * scatter / 2.0f64.sqrt()
    }

    fn vector(&mut self, scatter: f64) -> Vec3 {
        let mut one = || self.scattered(scatter);
        Vec3::new(one(), one(), one())
    }
}

/// How the phone is moved: how far and how quickly it sways, and how fast it
/// is carried onward (m/s).
#[derive(Clone, Copy)]
struct Walk {
    far: f64,
    quick: f64,
    onward: f64,
}

impl Walk {
    fn place(&self, t: f64) -> Vec3 {
        let (a, q) = (self.far, self.quick);
        Vec3::new(
            a * (1.3 * q * t).sin() + 0.05 * t,
            0.5 * a * (1.7 * q * t + 0.5).sin(),
            0.7 * a * (0.9 * q * t + 1.0).sin() + self.onward * t,
        )
    }

    fn turn(&self, t: f64) -> Mat3 {
        let (a, q) = (2.0 * self.far, self.quick);
        let lean = rotation_from_vector(&Vec3::new(0.3, 0.0, 0.1));
        let sway = Vec3::new(
            0.5 * a * (1.1 * q * t).sin(),
            a * (0.8 * q * t + 0.3).sin(),
            0.3 * a * (1.4 * q * t).sin(),
        );
        lean * rotation_from_vector(&sway)
    }

    fn speed(&self, t: f64) -> Vec3 {
        let h = 1e-4;
        (self.place(t + h) - self.place(t - h)) * (0.5 / h)
    }

    /// What the two sensors would read if they read true.
    fn felt(&self, t: f64) -> (Vec3, Vec3) {
        let h = 1e-3;
        let turned = self.turn(t - h).transpose() * self.turn(t + h);
        let rate = rotation_vector(&turned) * (0.5 / h);
        let pushed = (self.speed(t + h) - self.speed(t - h)) * (0.5 / h);
        (rate, self.turn(t).transpose() * (pushed - GRAVITY))
    }
}

struct World {
    walk: Walk,
    points: Vec<Vec3>,
    dice: Dice,
    /// The readings up to here have been taken (s).
    read_to: f64,
    /// The camera reads its picture from side to side: so much later for
    /// each unit of slope (s).
    read_across: f64,
    /// The camera's lens is this many times as long as it is taken to be.
    lens: f64,
    /// The points from this one on are faint: their places in the picture
    /// are so many times less exact, and the solver is told, or not.
    faint: (usize, f64, bool),
}

impl World {
    fn new(walk: Walk) -> Self {
        let mut dice = Dice(7);
        let points = (0..160)
            .map(|_| {
                let (x, y, z) = (dice.next(), dice.next(), dice.next());
                Vec3::new(2.0 * x, 1.5 * y, 2.6 + 1.2 * z)
            })
            .collect();
        Self {
            walk,
            points,
            dice,
            read_to: 0.0,
            read_across: 0.0,
            lens: 1.0,
            faint: (usize::MAX, 1.0, false),
        }
    }

    /// The readings since the last ones, up to `t` (ms, by a clock that is
    /// 20 ms early).
    fn read(&mut self, t: f64) -> [Vec<(f64, Vec3)>; 2] {
        let mut read = [Vec::new(), Vec::new()];
        while self.read_to <= t {
            let (rate, push) = self.walk.felt(self.read_to);
            let at_ms = 1000.0 * self.read_to - 20.0;
            read[0].push((at_ms, rate + GYRO_EXCESS + self.dice.vector(0.004)));
            read[1].push((at_ms, push + FELT_EXCESS + self.dice.vector(0.03)));
            self.read_to += 0.01;
        }
        read
    }

    fn camera(&self, t: f64) -> Vec3 {
        self.walk.place(t) + self.walk.turn(t) * BESIDE
    }

    fn see(&mut self, t: f64) -> Vec<Seen> {
        let mut seen = Vec::new();
        for (k, point) in self.points.iter().enumerate() {
            let shown = |t: f64| self.walk.turn(t).transpose() * (*point - self.camera(t));
            let sight = shown(t);
            let sight = shown(t + self.read_across * sight.x / sight.z);
            let at = [sight.x / sight.z, sight.y / sight.z];
            if sight.z > 0.2 && at[0].abs() < 0.7 && at[1].abs() < 0.5 {
                let (from, less_exact, told) = self.faint;
                let faint = k >= from;
                let scatter = if faint { 0.4 * less_exact } else { 0.4 };
                let mut off = || self.dice.scattered(scatter * PX);
                seen.push(Seen {
                    track: k as u32 + 1,
                    name: 0,
                    at: at.map(|at| self.lens * at + off()),
                    faint: faint && told,
                });
            }
        }
        seen
    }

    /// The solver told of the walk from one moment to another, thirty
    /// pictures a second.
    fn follow(&mut self, solver: &mut Solver, from: f64, to: f64) {
        self.follow_told((20.0, true), solver, from, to);
    }

    /// The same, told that the pictures come so much later (ms), and whether
    /// it leads.
    fn follow_told(&mut self, (late, leads): (f64, bool), solver: &mut Solver, from: f64, to: f64) {
        for k in (from * 30.0).ceil() as usize..(to * 30.0) as usize {
            let t = k as f64 / 30.0;
            let [gyro, felt] = self.read(t + 0.03);
            solver.told(late, &gyro, &felt, leads);
            let seen = self.see(t);
            solver.frame(1000.0 * t, seen);
        }
    }
}

const SWAYED: Walk = Walk {
    far: 0.12,
    quick: 1.5,
    onward: 0.0,
};

/// How far the solver's way since `t0` (where it had the camera at `begun`)
/// is off the true one at `t`, and how long the true one is. The two worlds
/// may be turned about the upright.
fn way_off(world: &World, solver: &Solver, begun: &(Mat3, Vec3), t0: f64, t: f64) -> (f64, f64) {
    let (_, place) = solver.pose().expect("it has lost its way");
    let into = world.walk.turn(t0) * begun.0.transpose();
    let told = into * (place - begun.1);
    let truly = world.camera(t) - world.camera(t0);
    ((told - truly).norm(), truly.norm())
}

#[test]
fn the_sensors_say_how_the_phone_came_from_one_place_to_the_next() {
    let readings = |gyro: Vec3, felt: Vec3| {
        let mut readings = Readings::default();
        for k in 0..60 {
            let t = 0.005 * f64::from(k);
            let (rate, push) = SWAYED.felt(t);
            readings.gyro.push((t, rate + gyro));
            readings.felt.push((t, push + felt));
        }
        readings
    };
    let none = Excess {
        gyro: Vec3::zero(),
        felt: Vec3::zero(),
    };
    let stand = |t: f64| Stand {
        turn: SWAYED.turn(t),
        place: SWAYED.place(t),
        speed: SWAYED.speed(t),
    };
    let off = |told: &Stand| {
        let truly = stand(0.25);
        let turned = rotation_vector(&(truly.turn.transpose() * told.turn)).norm();
        (
            turned,
            (truly.speed - told.speed).norm(),
            (truly.place - told.place).norm(),
        )
    };
    let over =
        |readings: &Readings| Between::over(None, none, (0.05, 0.25), Vec3::zero(), readings).0;
    let told = over(&readings(Vec3::zero(), Vec3::zero())).from(&stand(0.05), &none);
    let (turned, faster, further) = off(&told);
    assert!(turned < 1e-4 && faster < 1e-3 && further < 1e-4);
    // And counted back from where it came to, to where it began.
    let began = over(&readings(Vec3::zero(), Vec3::zero())).back_from(&stand(0.25));
    assert!((began.place - SWAYED.place(0.05)).norm() < 1e-4);
    assert!((began.speed - SWAYED.speed(0.05)).norm() < 1e-3);

    // With sensors that read too much, and once that is known: as well as
    // summed anew, without having been.
    let excess = Excess {
        gyro: GYRO_EXCESS,
        felt: FELT_EXCESS,
    };
    let between = over(&readings(GYRO_EXCESS, FELT_EXCESS));
    let (_, faster, further) = off(&between.from(&stand(0.05), &none));
    assert!(faster > 0.01 && further > 1e-3, "{faster}, {further}");
    for between in [between.anew(excess), between] {
        let (turned, faster, further) = off(&between.from(&stand(0.05), &excess));
        assert!(turned < 1e-4 && faster < 1e-3 && further < 1e-4);
    }
}

/// The lengths are held to what the solver itself says may be wrong with
/// them, and some drift: a point that is followed on begins anew when the
/// first of its sightings is let go. Measured over six walks of each kind,
/// that came in four seconds to 24 mm at the most where the phone hardly
/// moves and where it sways, and to 11 mm where it is in a hurry.
#[test]
fn it_begins_within_a_second_or_two_and_knows_how_well_it_knows_its_size() {
    let mut doubts = Vec::new();
    for (far, quick, drift) in [(0.06, 1.0, 0.025), (0.12, 1.5, 0.025), (0.25, 3.0, 0.012)] {
        let onward = 0.0;
        let walk = Walk { far, quick, onward };
        let mut world = World::new(walk);
        let mut solver = Solver::new(1.0, 0.05);
        world.follow(&mut solver, 0.0, 2.0);
        assert!(solver.runs(), "it has not begun after two seconds");
        world.follow(&mut solver, 2.0, 4.0);
        let begun = solver.pose().expect("it has lost its way");
        // (The last picture before a moment.)
        let picture = |t: f64| (t * 30.0).round() / 30.0 - 1.0 / 30.0;
        for k in 0..8 {
            let from = 4.0 + 0.5 * f64::from(k);
            world.follow(&mut solver, from, from + 0.5);
            let (start, now) = (picture(4.0), picture(from + 0.5));
            let (off, way) = way_off(&world, &solver, &begun, start, now);
            let may = drift + solver.size_doubt() * way;
            assert!(off < may, "{off:.3} m off of {way:.2}, not {may:.3}");
        }
        // The way is down that is down.
        let (turn, _) = solver.pose().expect("it has lost its way");
        let truly = walk.turn(picture(8.0)).transpose() * GRAVITY;
        let told = turn.transpose() * GRAVITY;
        let lean = told.cross(&truly).norm() / GRAVITY.y.powi(2);
        assert!(lean < 0.02, "down is {lean:.3} off");
        doubts.push(solver.size_doubt());
    }
    // A phone hardly moved says little of how long a metre is.
    assert!(doubts[0] > doubts[1] && doubts[1] > doubts[2], "{doubts:?}");
    assert!(doubts[1] < SIZE_KNOWN, "{doubts:?}");
}

/// All that is seen is 5 to 60 m off. The sums of the beginning once came to
/// a third of the true speed there, and it took the solver seconds to find
/// out.
#[test]
fn begun_at_a_walk_down_a_hall_it_goes_about_as_fast_as_the_phone() {
    let walk = Walk {
        far: 0.02,
        quick: 6.0,
        onward: 1.2,
    };
    let mut shares = Vec::new();
    for seed in 1..=8 {
        let mut world = World::new(walk);
        world.dice = Dice(1000 * seed);
        for point in &mut world.points {
            let [x, y, z] = [(); 3].map(|()| world.dice.next());
            *point = Vec3::new(
                x.signum() * (12.0 + 8.0 * x.abs()),
                6.0 * y,
                32.0 + 27.0 * z,
            );
        }
        let mut solver = Solver::new(1.0, 0.05);
        let mut t = 0.0;
        while !solver.runs() {
            world.follow(&mut solver, t, t + 0.1);
            t += 0.1;
            assert!(t < 3.0, "it has not begun after three seconds");
        }
        let window = solver.window.as_ref().expect("it runs");
        shares.push(window.now().1.speed.norm() / walk.speed(t).norm());
    }
    let middle = order::middle_of(&mut shares).expect("eight of them");
    assert!(
        (0.8..1.25).contains(&middle),
        "at {middle:.2} times its speed"
    );
}

#[test]
fn corners_that_travel_with_the_picture_do_not_keep_it_from_beginning() {
    let mut world = World::new(Walk {
        far: 0.25,
        quick: 3.0,
        onward: 0.0,
    });
    let mut solver = Solver::new(1.0, 0.05);
    let mut begun_at = None;
    for k in 0..60 {
        let t = f64::from(k) / 30.0;
        let [gyro, felt] = world.read(t + 0.03);
        solver.told(20.0, &gyro, &felt, true);
        let mut seen = world.see(t);
        // A third as many again, which hardly leave their places.
        for (i, extra) in (0..seen.len() / 3).enumerate() {
            let at = [0.1 * (i % 9) as f64 - 0.4, 0.1 * (i / 9) as f64 - 0.2];
            let creeps = 0.001 * f64::from(k);
            seen.push(Seen {
                track: 1000 + extra as u32,
                name: 0,
                at: [at[0] + creeps, at[1]],
                faint: false,
            });
        }
        solver.frame(1000.0 * t, seen);
        if solver.runs() && begun_at.is_none() {
            begun_at = Some(t);
        }
    }
    assert!(begun_at.is_some_and(|t| t < 1.2), "begun at {begun_at:?}");
}

#[test]
fn a_step_that_no_still_thing_makes_is_told_from_the_others() {
    let mut world = World::new(SWAYED);
    let (before, mut now) = (world.see(1.0), world.see(1.1));
    let turn = SWAYED.turn(1.0).transpose() * SWAYED.turn(1.1);
    let mut moved = Vec::new();
    for (k, seen) in now.iter_mut().enumerate() {
        if k % 7 == 3 {
            seen.at[0] += 0.02;
            seen.at[1] -= 0.02;
            moved.push(k);
        }
    }
    let wrong = not_of_a_still_thing(&before, &now, turn, 0.5);
    let found = moved.iter().filter(|&&k| wrong[k]).count();
    let many = wrong.iter().filter(|wrong| **wrong).count();
    assert!(found + 2 >= moved.len(), "{found} of {}", moved.len());
    assert!(many <= found + 4, "{many} thrown out for {found}");
    // Where the turn is wrong all of them are off, and none is thrown out.
    let other = turn * rotation_from_vector(&Vec3::new(0.0, 0.0, 0.3));
    let wrong = not_of_a_still_thing(&before, &now, other, 0.5);
    assert!(wrong.iter().filter(|wrong| **wrong).count() * 2 <= now.len());
}

#[test]
fn a_hole_in_the_readings_begins_it_anew() {
    let mut world = World::new(SWAYED);
    let mut solver = Solver::new(1.0, 0.05);
    world.follow(&mut solver, 0.0, 3.0);
    assert!(solver.runs());
    world.read(3.4);
    world.follow(&mut solver, 3.4, 3.5);
    assert!(!solver.runs(), "nobody knows how the phone went meanwhile");
    world.follow(&mut solver, 3.5, 5.5);
    assert!(solver.runs(), "it has not begun again");
}

/// As the gyroscope is trusted, how late the pictures come is known to some
/// 20 ms, and to a few by and by.
#[test]
fn told_of_the_clocks_what_it_has_found_it_goes_on_while_it_leads() {
    for (word, leads, goes_on) in [
        // What it has found for itself; and near what it was told, though far
        // from what it has found.
        (24.0, true, true),
        (48.0, true, true),
        // Nobody goes by it yet; and near neither.
        (24.0, false, false),
        (60.0, true, false),
    ] {
        let mut world = World::new(Walk {
            quick: 3.0,
            ..SWAYED
        });
        let mut solver = Solver::new(1.0, 0.05);
        world.follow_told((42.0, false), &mut solver, 0.0, 4.0);
        let window = solver.window.as_ref().expect("it runs");
        let found = window.clocks_apart();
        assert!((found - 22.0).abs() < 10.0, "{found:.1} ms");
        solver.told(word, &[], &[], leads);
        assert_eq!(solver.runs(), goes_on, "told {word} ms, leading: {leads}");
    }
}

#[test]
fn told_that_it_began_wrong_it_begins_again_from_where_it_stood() {
    let mut world = World::new(SWAYED);
    let mut solver = Solver::new(1.0, 0.05);
    world.follow(&mut solver, 0.0, 3.0);
    assert!(solver.runs() && solver.oddness() < 9.0);
    // The clocks may be found to be another way apart, later; that is not the
    // solver's fault, unless it does not find it.
    solver.delay_now_ms += 15.0;
    assert!(solver.oddness() > 20.0);
    solver.delay_now_ms -= 15.0;

    let (_, stood) = solver.pose().expect("it runs");
    solver.begin_again();
    assert!(!solver.runs() && solver.goes_on() && solver.oddness() == 0.0);
    world.follow(&mut solver, 3.0, 6.0);
    let (_, place) = solver.pose().expect("it has not begun again");
    let went = world.camera(6.0) - world.camera(3.0);
    let off = ((place - stood).norm() - went.norm()).abs();
    assert!(off < 0.1, "{off:.2} m off over {:.2} m", went.norm());
}

#[test]
fn it_does_not_go_on_where_the_readings_stop_and_the_pictures_do_not() {
    let mut world = World::new(SWAYED);
    let mut solver = Solver::new(1.0, 0.05);
    world.follow(&mut solver, 0.0, 3.0);
    assert!(solver.runs());
    for k in 90..144 {
        let t = k as f64 / 30.0;
        solver.told(20.0, &[], &[], true);
        let seen = world.see(t);
        solver.frame(1000.0 * t, seen);
        assert!(!solver.runs() || t < 3.15, "by what does it go at {t}?");
    }
    world.read(4.8);
    world.follow(&mut solver, 4.8, 6.8);
    assert!(solver.runs(), "it has not begun again");
}

#[test]
fn told_which_points_are_faint_it_goes_less_astray() {
    // A walk onward past few clear points and many whose places in the
    // picture are five times less exact, several times over: how far off it
    // is on the way, all moments together.
    let astray = |told: bool| {
        let mut sum = 0.0;
        for which in 0..5 {
            let mut world = World::new(Walk {
                onward: 0.25,
                ..SWAYED
            });
            world.dice = Dice(100 + which);
            world.faint = (20, 5.0, told);
            let mut solver = Solver::new(1.0, 0.05);
            world.follow(&mut solver, 0.0, 4.0);
            let begun = solver.pose().expect("it runs");
            for k in 0..30 {
                let from = 4.0 + 0.1 * f64::from(k);
                world.follow(&mut solver, from, from + 0.1);
                let now = 4.0 + 0.1 * f64::from(k + 1) - 1.0 / 30.0;
                sum += way_off(&world, &solver, &begun, 4.0 - 1.0 / 30.0, now).0;
            }
        }
        100.0 * sum / 150.0
    };
    let (told, not_told) = (astray(true), astray(false));
    println!("{told:.2} cm off, not told {not_told:.2}");
    assert!(
        told < 0.8 * not_told,
        "{told:.2} cm, not told {not_told:.2}"
    );
}

#[test]
fn it_finds_how_slowly_the_picture_is_read() {
    for across in [0.0, 0.02, -0.02] {
        let mut world = World::new(SWAYED);
        world.read_across = across;
        let mut solver = Solver::new(1.0, 0.05);
        world.follow(&mut solver, 0.0, 6.0);
        let [told, down] = solver.window.as_ref().expect("it runs").seen_through().0;
        // (It is told to expect little, and gives way to what it sees.)
        assert!((told - across).abs() < 0.005, "{told:.4} for {across}");
        assert!(down.abs() < 0.003, "{down:.4} down, for none");
    }
}

#[test]
fn it_finds_how_long_the_lens_is_and_makes_its_steps_no_longer_for_a_wrong_one() {
    for lens in [1.0, 0.95, 1.06] {
        let mut world = World::new(SWAYED);
        world.lens = lens;
        let mut solver = Solver::new(1.0, 0.05);
        world.follow(&mut solver, 0.0, 6.0);
        let told = solver.window.as_ref().expect("it runs").seen_through().1;
        assert!((told - lens).abs() < 0.006, "{told:.4} for {lens}");

        let begun = solver.pose().expect("it runs");
        let t0 = 6.0 - 1.0 / 30.0;
        world.follow(&mut solver, 6.0, 7.0);
        let (off, way) = way_off(&world, &solver, &begun, t0, 7.0 - 1.0 / 30.0);
        assert!(
            off < 0.03 * way + 0.003,
            "{off:.3} m off of {way:.3}, {lens}"
        );
    }
}

#[test]
fn beginning_again_and_again_does_not_carry_the_lens_away() {
    // Its lens was taken to be a twelfth too long when it lost its way. With
    // nothing seen of it in the pictures, what was told is what is left.
    let mut world = World::new(SWAYED);
    let mut solver = Solver::new(1.0, 0.05);
    world.follow(&mut solver, 0.0, 1.0);
    let still = Vec3::zero();
    let mut window = Window::new(0.5, Mat3::identity(), still, 0.01, 0.1, 0.05);
    window.sees_through(([0.0; 2], 1.08), 1.0);
    window.frame(0.6, &solver.readings, &[], true);
    let lens = window.seen_through().1;
    assert!((lens - 1.0).abs() < 1e-3, "{lens}");

    let mut solver = Solver::new(1.0, 0.05);
    solver.through.1 = 1.08;
    solver.begin_anew(1.0, 0.0);
    assert_eq!((solver.through.1, solver.lens()), (1.0, (1.0, 0.05)));

    // What it did see of it is kept, for as much as that was worth, however
    // often it begins again.
    (solver.through.1, solver.lens_doubt) = (1.08, 0.01);
    let (lens, doubt) = solver.lens();
    assert!((lens - 1.071).abs() < 1e-3, "{lens}");
    assert!((doubt - 0.019).abs() < 1e-3, "{doubt}");
    for k in 0..5 {
        solver.begin_anew(2.0 + f64::from(k), 0.0);
        assert_eq!(solver.through.1, lens);
        assert!((solver.lens().1 - doubt).abs() < 1e-9);
    }
    // Unless that was no phone at all.
    solver.forget_the_lens();
    assert_eq!((solver.through.1, solver.lens()), (1.0, (1.0, 0.05)));

    solver.hold_the_lens(1.03);
    solver.begin_anew(9.0, 0.0);
    assert_eq!((solver.through.1, solver.lens_held), (1.03, 1.03));
}

#[test]
fn it_says_how_long_the_trackers_units_are() {
    const UNIT: f64 = 0.4;
    let mut world = World::new(SWAYED);
    let mut solver = Solver::new(1.0, 0.05);
    let mut told = Vec::new();
    for k in 0..180 {
        let t = f64::from(k) / 30.0;
        let [gyro, felt] = world.read(t + 0.03);
        solver.told(20.0, &gyro, &felt, true);
        let mut seen = world.see(t);
        for seen in &mut seen {
            seen.name = seen.track;
        }
        solver.frame(1000.0 * t, seen);
        let camera = world.camera(t);
        solver.compare(|name| {
            let point = world.points[name as usize - 1];
            Some((point - camera).norm() / UNIT)
        });
        told.extend(solver.unit());
    }
    // (Told at 180 pictures; not in the first seconds, while it settles.)
    assert!(told.len() > 60, "only {} times", told.len());
    for (unit, doubt) in &told {
        let off = (unit / UNIT).ln().abs();
        assert!(off < 0.05 && off < 3.0 * doubt, "{unit:.3} +-{doubt:.3}");
    }
    // Units twice as long are half as many.
    let (unit, _) = solver.unit().expect("it knew it");
    solver.rescaled(0.5);
    let (longer, _) = solver.unit().expect("it knew it");
    assert!((longer / unit - 2.0).abs() < 1e-9);
}

/// The first seconds, on which it could not begin, are known once it runs: by
/// the sensors alone, counted back from where it is.
#[test]
fn where_the_camera_was_before_it_began_is_counted_back() {
    let walk = Walk {
        far: 0.12,
        quick: 1.5,
        onward: 0.3,
    };
    let mut world = World::new(walk);
    let mut solver = Solver::new(1.0, 0.05);
    world.follow(&mut solver, 0.0, 5.0);
    let (turn, now) = solver.pose().expect("it runs");
    let last = (5.0f64 * 30.0).round() / 30.0 - 1.0 / 30.0;
    let into = walk.turn(last) * turn.transpose();
    for k in 1..5 {
        let t = f64::from(k);
        let back = solver
            .counted_back(t * 1000.0)
            .expect("the readings are kept");
        let off = (into * (back - now) - (world.camera(t) - world.camera(last))).norm();
        assert!(
            off < 0.02 * (last - t).powi(2) + 0.02,
            "{off:.3} m at {t} s"
        );
    }
    // Not from before the first reading, nor from what is still to come.
    assert!(solver.counted_back(-100.0).is_none());
    assert!(solver.counted_back(6_000.0).is_none());
    // With a gyroscope read far wrong the phone would lean over, and what
    // holds it up carry it away: that is not how it went.
    for reading in &mut solver.readings.gyro {
        reading.1.x += 0.3;
    }
    assert!(solver.counted_back(1_000.0).is_none());
}
