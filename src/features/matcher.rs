//! Matching ORB descriptors, as the image targets do it: every query
//! descriptor against every one of the picture's, kept where the likest is
//! clearly liker than the next (Lowe's ratio test).

use super::descriptor::OrbDescriptor;

/// Default ratio threshold for Lowe's ratio test
pub const DEFAULT_RATIO: f32 = 0.75;

/// A match between two descriptors
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Match {
    /// Index in the query descriptor set
    pub query_idx: usize,
    /// Index in the train descriptor set
    pub train_idx: usize,
    /// Hamming distance between descriptors (0-256)
    pub distance: u32,
}

impl Match {
    /// Create a new match
    pub fn new(query_idx: usize, train_idx: usize, distance: u32) -> Self {
        Self {
            query_idx,
            train_idx,
            distance,
        }
    }
}

/// Match with Lowe's ratio test.
///
/// Only keeps matches where the best match distance is significantly
/// better than the second-best match distance.
///
/// # Arguments
/// * `query` - Query descriptors
/// * `train` - Train descriptors
/// * `max_distance` - Maximum allowed distance for best match
/// * `ratio` - Ratio threshold (typically 0.7-0.8)
pub fn match_with_ratio_test(
    query: &[OrbDescriptor],
    train: &[OrbDescriptor],
    max_distance: u32,
    ratio: f32,
) -> Vec<Match> {
    if query.is_empty() || train.len() < 2 {
        return Vec::new();
    }

    let mut matches = Vec::with_capacity(query.len());

    for (query_idx, q_desc) in query.iter().enumerate() {
        // Find two best matches
        let mut best_distance = u32::MAX;
        let mut second_best_distance = u32::MAX;
        let mut best_train_idx = 0;

        for (train_idx, t_desc) in train.iter().enumerate() {
            let distance = q_desc.distance(t_desc);

            if distance < best_distance {
                second_best_distance = best_distance;
                best_distance = distance;
                best_train_idx = train_idx;
            } else if distance < second_best_distance {
                second_best_distance = distance;
            }
        }

        // Apply ratio test
        if best_distance <= max_distance {
            let best_f = best_distance as f32;
            let second_f = second_best_distance as f32;

            // Avoid division by zero
            if second_f > 0.0 && best_f / second_f < ratio {
                matches.push(Match::new(query_idx, best_train_idx, best_distance));
            } else if second_best_distance == u32::MAX {
                // Only one match possible, keep it if below threshold
                matches.push(Match::new(query_idx, best_train_idx, best_distance));
            }
        }
    }

    matches
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ratio_test() {
        // Create descriptors with clear best and second-best
        let mut query = vec![OrbDescriptor { data: [0u8; 32] }];

        let mut train = vec![
            OrbDescriptor { data: [0u8; 32] },  // Perfect match (distance 0)
            OrbDescriptor { data: [0xFF; 32] }, // Very different (distance 256)
        ];

        let matches = match_with_ratio_test(&query, &train, 256, 0.75);
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].distance, 0);

        // Now make them closer - ratio test should reject
        train[1] = OrbDescriptor { data: [0x01; 32] }; // Distance 32 (32 bits different)
        query[0] = OrbDescriptor { data: [0x02; 32] }; // Distance to train[0] = 32, to train[1] = 64

        let matches2 = match_with_ratio_test(&query, &train, 256, 0.4);
        // 32/64 = 0.5, which is > 0.4, so no match
        assert!(matches2.is_empty());
    }

    #[test]
    fn test_nothing_to_match() {
        let some = vec![OrbDescriptor { data: [7u8; 32] }; 5];
        assert!(match_with_ratio_test(&[], &some, 256, 0.75).is_empty());
        assert!(match_with_ratio_test(&some, &[], 256, 0.75).is_empty());
    }
}
