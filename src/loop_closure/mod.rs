//! Loop Closure module for drift correction in visual SLAM.
//!
//! When the camera revisits a previously seen location, loop closure:
//! 1. Detects the revisit using place recognition (Bag of Words)
//! 2. Verifies the match geometrically
//! 3. Corrects accumulated drift via pose graph optimization
//!
//! This module implements a simplified DBoW2-style approach for WebAR.

mod bow;
mod loop_closing;
mod place_recognition;
mod vocabulary;

pub use bow::{BowVector, FeatureVector};
pub use loop_closing::{LoopCandidate, LoopCloser, LoopClosure, LoopConfig};
pub use place_recognition::{PlaceMatch, PlaceRecognitionDB};
pub use vocabulary::{VocabConfig, Vocabulary};
