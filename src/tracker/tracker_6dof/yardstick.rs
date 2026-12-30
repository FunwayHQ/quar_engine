//! How long the yardstick is that surfaces are measured by.
//!
//! How flat a surface is, how wide, how close its points: all that is told in
//! shares of how far away the scene is (`surfaces.rs`), and that was taken to be
//! what was assumed as the map began (`scale`). Mostly it is. But where the
//! first map was lost and the way went on by the accelerometer alone, the next
//! may be drawn many times smaller: on a phone held nearly still for 15 s over
//! a carpet, five to ten times. With a yardstick that much too long, points
//! a hand's breadth apart counted as one, a floor had to be wider than the
//! room, and none was found in the half minute that followed. So where the map
//! says for a while that the scene is far nearer than assumed, the map is
//! believed. (Not where it says farther: that is a hall mostly, and with a
//! longer yardstick ledges and ceilings pass for surfaces there.)
//!
//! `scale` itself stays: pages hold the world's units against it.

use super::*;

/// Off by this factor at the least, and for so long (s), by the map.
const FAR_OFF: f64 = 2.5;
const SAID_FOR: f64 = 0.5;

/// What the map says, where that is far less than what was assumed, and for how
/// long it has said something else than what is used (s).
#[derive(Default)]
pub(super) struct Yardstick {
    length: Option<f64>,
    said_s: f64,
}

impl Yardstick {
    /// The typical distance by the map, in a picture so long after the last,
    /// where so much was `assumed`: never longer than that.
    fn told(&mut self, typical: f64, assumed: f64, seconds: f64) {
        let nearer = typical.min(assumed);
        let used = self.length.unwrap_or(assumed);
        if (nearer / used).ln().abs() < FAR_OFF.ln() {
            self.said_s = 0.0;
            return;
        }
        self.said_s += seconds;
        if self.said_s > SAID_FOR {
            *self = Self {
                length: Some(nearer),
                said_s: 0.0,
            };
        }
    }

    pub(super) fn rescaled(&mut self, factor: f64) {
        self.length = self.length.map(|length| length * factor);
    }
}

impl Tracker6DoF {
    /// How far away the scene is taken to be where surfaces are looked for, in
    /// world units.
    pub(super) fn yardstick(&self) -> f64 {
        self.yardstick.length.unwrap_or(f64::from(self.scale))
    }

    /// After each picture. What surfaces there are were measured by the
    /// yardstick as it is, and keep it.
    pub(super) fn measure_the_yardstick(&mut self) {
        if self.map.len() == 0 {
            self.yardstick = Yardstick::default();
        } else if self.map_tracking && self.surfaces.all().is_empty() {
            let (typical, assumed) = (self.scene_depth_lately, f64::from(self.scale));
            self.yardstick.told(typical, assumed, self.since_the_last_s);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tracker::map::MapPoint;

    /// A floor 0.25 units under the camera, where the scene was assumed to be
    /// 1.5 units away. (The camera looks straight down on it.)
    #[test]
    fn a_floor_is_found_in_a_map_drawn_far_smaller_than_assumed() {
        let mut tracker = Tracker6DoF::new(640, 480);
        tracker.set_up(0.0, 0.0, -1.0);
        for k in 0..100u32 {
            let place = |k: u32, off: f64| 0.03 * (f64::from(k) - 4.5) + off;
            tracker.map.add(MapPoint {
                position: Vec3::new(place(k % 10, 0.004), place(k / 10, -0.003), 0.25),
                looks: None,
                tracked: false,
                last_seen: 0,
                opened: 0.1,
                island: tracker.island,
                born: 0,
                placed: 0,
                drawn: None,
                described: None,
            });
        }
        (tracker.map_tracking, tracker.scene_depth_lately) = (true, 0.25);
        tracker.look_for_surfaces();
        assert!(
            tracker.surfaces.all().is_empty(),
            "the yardstick assumed fits"
        );

        tracker.since_the_last_s = 1.0 / 30.0;
        (0..16).for_each(|_| tracker.measure_the_yardstick());
        assert_eq!(tracker.yardstick(), 0.25);
        assert_eq!(tracker.scale, 1.5, "pages hold units against it");
        tracker.look_for_surfaces();
        assert_eq!(tracker.surfaces.all().len(), 1);

        // Found by it, it stays as it is, and what is put in metres goes along.
        tracker.scene_depth_lately = 1.5;
        (0..60).for_each(|_| tracker.measure_the_yardstick());
        assert_eq!(tracker.yardstick(), 0.25);
        tracker.rescale_world(6.0);
        assert!((tracker.yardstick() - 1.0).abs() < 1e-6);
        // A new map, and nothing is known of it.
        tracker.clear_map_points();
        tracker.measure_the_yardstick();
        assert_eq!(tracker.yardstick(), 6.0);
    }

    #[test]
    fn the_map_is_believed_where_it_says_for_a_while_that_all_is_nearer() {
        let each = 1.0 / 30.0;
        let mut ours = Yardstick::default();
        // Twice as near is no matter, nor farther off, and neither is a moment.
        (0..90).for_each(|_| ours.told(0.75, 1.5, each));
        (0..90).for_each(|_| ours.told(9.0, 1.5, each));
        (0..10).for_each(|_| ours.told(0.3, 1.5, each));
        ours.told(1.4, 1.5, each);
        (0..10).for_each(|_| ours.told(0.3, 1.5, each));
        assert_eq!(ours.length, None);
        (0..10).for_each(|_| ours.told(0.3, 1.5, each));
        assert_eq!(ours.length, Some(0.3));
        // And the world is put in metres.
        ours.rescaled(4.8);
        assert!((ours.length.unwrap() - 1.44).abs() < 1e-9);
        // The phone was held to something close, and is lifted from it.
        (0..20).for_each(|_| ours.told(5.0, 7.2, each));
        assert_eq!(ours.length, Some(5.0));
        ours.length = Some(1.44);
        (0..20).for_each(|_| ours.told(9.0, 7.2, each));
        assert_eq!(ours.length, Some(7.2));
    }
}
