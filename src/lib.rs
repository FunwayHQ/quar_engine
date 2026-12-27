//! QUAR WebAR SLAM Engine
//!
//! A Rust-based WebAR engine targeting 60FPS markerless 6DoF tracking in the browser.
//! This crate compiles to WebAssembly and provides the core computer vision functionality
//! for the QUAR SDK.

// Matrix and vector code is written with indexed loops on purpose: it reads
// like the maths it implements. Newer Clippy versions flag ever more of them.
#![allow(clippy::needless_range_loop)]

use wasm_bindgen::prelude::*;

// Re-export core types for use by other modules
pub mod camera;
pub mod features;
mod order;
pub mod tracker;

// Sprint 11: Lighting Estimation
pub mod lighting;

// Sprint 13: Image Target Detection
pub mod image_target;

// Sprint 13: QR codes: found, read (versions 1 to 6) and placed
pub mod qr_target;

/// Initialize the WASM module with panic hook for better error messages.
/// This function is automatically called when the WASM module is loaded.
#[wasm_bindgen(start)]
pub fn init() {
    // Set up better panic messages in the browser console
    #[cfg(feature = "console_error_panic_hook")]
    console_error_panic_hook::set_once();
}

/// Returns the version of the QUAR engine.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

// NOTE on export names: `#[wasm_bindgen]` exports a free function under its
// JavaScript name as a plain linker symbol. A function exported as `log`
// therefore *replaces* the math library's `log` (natural logarithm) for the
// whole module: every `f64::ln()` in reachable code then compiles into a call
// to the console logger, and the build fails with a cryptic
// "type mismatch: expected i32, found f64" from wasm-bindgen. The same would
// happen for `exp`, `pow`, `sin`, `cos`, `fmod`, ... Never export a free
// function under the name of a libm routine: give it another in JavaScript
// (`#[wasm_bindgen(js_name = ...)]`).

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_version() {
        let v = version();
        assert!(!v.is_empty());
        assert!(v.contains("."));
    }
}
