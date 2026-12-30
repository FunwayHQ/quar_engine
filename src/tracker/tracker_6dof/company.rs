//! What is put down stays with the mapped points around it.
//!
//! A mapped point is placed again whenever it is seen from a wider angle, and
//! grown with what is in view while the size of the world is put right
//! (`mapping.rs`, `slip.rs`). What a page put down there was placed once, by
//! what was known of those points at that moment. In a room where that was 4%
//! too near, the floor about the thing went back to where it belongs in the
//! next seconds and the thing did not: walked half round, it stood 12 cm
//! beside the place it had been put on. So it goes where most of the points
//! around it go, until they are well placed.

use super::*;

/// As many points about a place are its company, the nearest ones, no
/// further from it than this share of how far off the camera is.
const MOST: usize = 32;
const NEAR: f64 = 0.3;
/// With fewer than this it goes nowhere, and looks for others.
const ENOUGH: usize = 6;
/// A point is heeded until its sight lines stood this far apart (radians, 35
/// degrees; 20 and 50 do as well). What is placed again after that comes from
/// a camera a good way round, with what the walk has slipped by then: heeded
/// all along, the foot of a thing walked round once was 3.1 px off at the end
/// and not 0.6.
const WELL_PLACED: f64 = 0.6;
/// It goes there over about so long (s).
const FOLLOWS_OVER: f64 = 0.5;
/// Company is looked for where a place is no further from the middle of the
/// picture than this (a cosine).
const IN_VIEW: f64 = 0.6;

/// A mapped point about a place: its name and the frame it was put in the map
/// (names are given again), where it was as the company was made, and where it
/// has gone since; for as long as it is `heeded`.
#[derive(Debug, Clone)]
struct Companion {
    name: u32,
    born: u32,
    was: Vec3,
    is: Vec3,
    heeded: bool,
}

/// The mapped points about a place, and where the place was as they became
/// its company.
#[derive(Debug, Clone)]
pub(super) struct Company {
    place: Vec3,
    points: Vec<Companion>,
}

impl Company {
    pub fn none(place: Vec3) -> Self {
        Company {
            place,
            points: Vec::new(),
        }
    }

    /// The points followed on the part `island` that are nearest to a place
    /// seen from the camera `centre`.
    fn about(place: Vec3, centre: &Vec3, map: &Map, island: u32) -> Self {
        let within = NEAR * (place - *centre).norm();
        let mut points: Vec<Companion> = map
            .iter()
            .filter(|(_, point)| point.tracked && point.island == island)
            .filter(|(_, point)| (point.position - place).norm() < within)
            .map(|(name, point)| Companion {
                name,
                born: point.born,
                was: point.position,
                is: point.position,
                heeded: true,
            })
            .collect();
        order::sort_by(&mut points, |point| (point.was - place).norm());
        points.truncate(MOST);
        if points.len() < ENOUGH {
            points.clear();
        }
        Company { place, points }
    }

    pub fn is_none(&self) -> bool {
        self.points.is_empty()
    }

    /// The world is moved under them all.
    pub fn moved(&mut self, how: &impl Fn(&Vec3) -> Vec3) {
        self.place = how(&self.place);
        for point in &mut self.points {
            point.was = how(&point.was);
            point.is = how(&point.is);
        }
    }

    /// What is in view has grown, and they with it.
    pub fn grown(&mut self, grown: &impl Fn(&Vec3) -> Vec3) {
        for point in &mut self.points {
            point.is = grown(&point.is);
        }
    }

    /// Where the place is by now, if it went as most of them did.
    fn has_it(&mut self, map: &Map) -> Option<Vec3> {
        for point in self.points.iter_mut().filter(|point| point.heeded) {
            let mapped = map.get(point.name).filter(|now| now.born == point.born);
            if let Some(now) = mapped {
                point.is = now.position;
            }
            point.heeded = mapped.is_some_and(|now| now.opened < WELL_PLACED);
        }
        let middle = |along: fn(&Vec3) -> f64| {
            let ways = self.points.iter();
            let mut ways: Vec<f64> = ways.map(|point| along(&(point.is - point.was))).collect();
            order::middle_of(&mut ways)
        };
        let way = Vec3::new(middle(|w| w.x)?, middle(|w| w.y)?, middle(|w| w.z)?);
        Some(self.place + way)
    }
}

impl Tracker6DoF {
    /// Company for what is put down at a place now.
    pub(super) fn company_about(&self, place: Vec3) -> Company {
        let centre = pose_position(&self.current_pose);
        Company::about(place, &centre, &self.map, self.island)
    }

    /// After each picture: what is anchored goes a little of the way to where
    /// its company is. What has none is given some once there is any.
    pub(super) fn keep_company(&mut self) {
        let centre = pose_position(&self.current_pose);
        let ahead = quaternion_to_mat3(&self.current_pose.rotation) * Vec3::new(0.0, 0.0, 1.0);
        let share = (self.since_the_last_s / FOLLOWS_OVER).min(1.0);
        let relied_on = matches!(self.frame_report.mode, "travelled" | "turned");
        for anchor in self.anchors.iter_mut().flatten() {
            if let Some(place) = anchor.company.has_it(&self.map) {
                anchor.position = anchor.position + (place - anchor.position) * share;
                continue;
            }
            let way = anchor.position - centre;
            if relied_on
                && self.frame_report.new_keyframe
                && anchor.island == self.island
                && way.dot(&ahead) > IN_VIEW * way.norm()
            {
                anchor.company = Company::about(anchor.position, &centre, &self.map, self.island);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn point(place: Vec3, opened: f64) -> MapPoint {
        MapPoint {
            position: place,
            looks: None,
            tracked: true,
            last_seen: 0,
            opened,
            island: 0,
            born: 0,
            placed: 0,
            drawn: None,
            described: None,
        }
    }

    /// Nine points on the floor about a place 2 m off, and one far from it.
    fn floor(map: &mut Map) -> Vec<u32> {
        let at = |k: i32| {
            Vec3::new(
                0.1 * f64::from(k % 3 - 1),
                1.0,
                2.0 + 0.1 * f64::from(k / 3),
            )
        };
        let mut names: Vec<u32> = (0..9).map(|k| map.add(point(at(k), 0.03))).collect();
        names.push(map.add(point(Vec3::new(3.0, 1.0, 2.0), 0.03)));
        names
    }

    #[test]
    fn a_place_goes_where_most_of_the_points_about_it_go() {
        let (mut map, place) = (Map::default(), Vec3::new(0.0, 1.0, 2.0));
        let names = floor(&mut map);
        let mut company = Company::about(place, &Vec3::zero(), &map, 0);
        assert_eq!(company.points.len(), 9, "and not what lies far from it");
        // Placed again from further round they lie 4% further off, but for
        // one that has gone astray and one that is no longer mapped.
        for &name in &names[..8] {
            let point = map.get_mut(name).unwrap();
            point.position = point.position * 1.04;
        }
        map.get_mut(names[0]).unwrap().position = Vec3::new(9.0, 9.0, 9.0);
        map.remove(names[1]);
        let goes = company.has_it(&map).unwrap() - place;
        assert!(
            (goes - Vec3::new(0.0, 0.04, 0.08)).norm() < 0.01,
            "{goes:?}"
        );
        // The world made twice as large, all of it is twice as far.
        map.rescale(2.0);
        company.moved(&|place: &Vec3| *place * 2.0);
        let larger = company.has_it(&map).unwrap() - place * 2.0;
        assert!((larger - goes * 2.0).norm() < 1e-9, "{larger:?}");
    }

    #[test]
    fn a_point_is_heeded_until_it_is_well_placed() {
        let (mut map, place) = (Map::default(), Vec3::new(0.0, 1.0, 2.0));
        let names = floor(&mut map);
        let mut company = Company::about(place, &Vec3::zero(), &map, 0);
        let mut all_go = |by: f64, opened: f64, company: &mut Company| {
            for &name in &names {
                let point = map.get_mut(name).unwrap();
                point.position = point.position + Vec3::new(by, 0.0, 0.0);
                point.opened = opened;
            }
            (company.has_it(&map).unwrap() - place).x
        };
        assert!((all_go(0.05, 0.2, &mut company) - 0.05).abs() < 1e-9);
        assert!((all_go(0.02, 0.7, &mut company) - 0.07).abs() < 1e-9);
        assert!((all_go(0.30, 0.8, &mut company) - 0.07).abs() < 1e-9);
        // What is in view is made larger: they go with that all the same.
        company.grown(&|place: &Vec3| *place * 1.01);
        assert!((all_go(0.0, 0.9, &mut company) - 0.07).abs() < 0.002);
    }

    #[test]
    fn with_too_few_points_about_it_a_place_has_no_company() {
        let mut map = Map::default();
        floor(&mut map);
        let beside = Company::about(Vec3::new(3.0, 1.0, 2.0), &Vec3::zero(), &map, 0);
        assert!(beside.is_none());
    }
}
