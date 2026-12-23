# Contributing to QUAR Engine

Thank you for considering a contribution. QUAR Engine is a camera tracking
engine for the browser, written in Rust and compiled to WebAssembly. This guide
covers how to report problems, how to build and test the project, and what a
change needs before it can be merged.

Everyone taking part is expected to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

**Try the demos on a real phone.** This is the most useful thing you can do
right now. The tracker is verified against simulated scenes and in desktop
Chrome, and has had little testing on real devices. Open the
[landing page](https://engine.quar.pro/), run a demo, and open an
issue with what you saw. Please include:

- the phone model, operating system version and browser;
- which demo, and what you pointed the camera at (a desk, a floor, a blank wall);
- what happened and what you expected;
- the readings in the bar at the top of the demo (state, points, engine time);
- a screen recording if you can make one;
- best of all, a recording made with the
  [Record a session](https://engine.quar.pro/record.html) page:
  it saves the camera frames (black and white) and the motion sensor readings
  of a few seconds as a zip file, and `node tools/replay.mjs recording.zip`
  replays it through the engine exactly as it ran on your phone. Mind what is
  in view before you share it: the file contains the pictures. Step-by-step
  instructions are in [documentation/RECORDING.md](documentation/RECORDING.md).

**Report a bug.** Open an issue. For a tracking problem, say what the camera was
doing (turning, walking sideways, standing still) and how the virtual object
misbehaved (drifted, jumped, followed the camera).

**Propose a change.** For anything larger than a small fix, open an issue first
and describe what you would like to do. It saves you from writing code that
does not fit the direction of the project.

**Pick up something that is not done.** The landing page lists what does not
work yet. The larger items:

- trying the tracker on more phones, Android above all, and sending
  [recordings](documentation/RECORDING.md) of what goes wrong;
- trying the demos that place things on an Android phone with Google's
  ARCore, where they run on the browser's own AR (WebXR), and saying what
  works and what does not;
- checking the distances the engine measures with the accelerometer on a
  phone, against something of known size
  ([a recording](documentation/RECORDING.md) with a printed QR code in view
  says how far off they are);
- recognising what was mapped when it is seen from the other side, or from
  much further off than it was mapped from, so that drift is taken out
  however the camera comes back to it;
- trying the tracker in a worker on a slow Android phone, where it should
  leave the page free to be handed the gyroscope's readings (so far measured
  only in desktop Chrome with a slowed processor);
- trying the image target demo in the browser's own AR on a phone (so far
  tried only on an emulated one).

## Setting up

You need:

- Rust (stable) with the `wasm32-unknown-unknown` target;
- [wasm-pack](https://rustwasm.github.io/wasm-pack/);
- Python 3, to serve the demos locally;
- Node.js 18 or newer, only if you work on the TypeScript SDK.

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --version 0.13.1 --locked
```

`make setup` does the same and also installs the SDK's dependencies.

## Building and testing

```bash
# Rust: unit tests and the ground-truth tests in tests/
cargo test

# The lint and formatting checks that CI runs
cargo clippy -- -D warnings
cargo fmt --check

# Rebuild the module that the demos load, the SDK's AR session as the demos
# load it (docs/assets/quar-sdk.js), then the pages (or: make site)
sh scripts/build-engine.sh docs/pkg
(cd sdk && npm run build:site)
python3 scripts/build-site.py

# The built WASM package under Node: the simulated room, a session replayed
node --test tests/wasm/engine.test.mjs

# The site in a headless browser: every page with a fake camera, QR and
# picture detection, recording, and the placing demos on the browser's own AR
# with an emulated phone (first time: npm ci && npx playwright install chromium)
cd tests/site && npx playwright test

# TypeScript SDK
cd sdk && npm ci && npm run typecheck && npm run lint && npm test
```

### Running the demos

The demos are static pages in `docs/`. They need a web server, because
browsers do not load WebAssembly from `file://`.

```bash
python3 -m http.server 8080 --directory docs
# then open http://localhost:8080/
```

A phone only gives camera access to a secure page. To test on a phone on the
same network, use the bundled HTTPS server, which creates a self-signed
certificate (the phone will warn about it once). It hands out `docs/` and
nothing else of your checkout:

```bash
python3 serve-https.py
# then open https://<your computer's address>:8443/ on the phone
```

## What a change to the engine needs

**A test that knows the right answer.** The tests in `tests/` build scenes with
known geometry, move a camera along a known path, and compare what the engine
reports with the truth:

- `tests/solver_ground_truth.rs` checks the geometry solvers on exact and noisy
  point correspondences;
- `tests/tracker_ground_truth.rs` renders frames and runs the whole tracker on
  them;
- `tests/common/mod.rs` holds the scene, the renderer and the helpers.

A change to the tracking maths should come with a test that fails before the
change and passes after it. Tests that only check that a function returns
something are how this project once reached 543 passing tests with a tracker
that reported no motion at all.

**The same conventions as the rest of the engine.**

- A pose is the camera's orientation and position in the world
  (camera-to-world), in computer vision axes: X right, Y down, Z forward.
- Thresholds in the public configuration are in pixels. Convert to normalised
  image coordinates inside the engine, using the focal length.
- Positions from a single camera have no absolute scale. The tracker scales
  them so that the typical scene point is `scale` units away (1.5 by default).
- Linear algebra is pure Rust in `src/tracker/linalg.rs`. Do not add nalgebra
  or a similar dependency; they cost binary size and compile badly to WASM.
- Random sampling (RANSAC) uses a seeded generator, so that runs repeat.

**No exported function named after a maths function.** A `#[wasm_bindgen]`
free function called `log`, `exp`, `pow`, `sin` and so on replaces the
maths library's function of that name in the WebAssembly binary, and the build
fails with a type mismatch as soon as any code calls `f64::ln()` or its like.
Give such an export another name with `#[wasm_bindgen(js_name = ...)]`, as
`src/lib.rs` does for its console helpers.

**An eye on the size.** The module is about 285 KB compressed. CI prints the
size; say so in the pull request if your change moves it noticeably.

## What a change to the demos needs

- **Edit the source, not the page.** A demo page in `docs/` is built from
  two files: `site/layout.html`, the shell every demo shares (head, start
  screen, how Three.js is brought in), and `site/demos/<name>.html`, the
  demo's own part. A source opens with a few `name: value` lines (`title`,
  `lede`, `note`, and `three: yes` if it draws with Three.js), then has a
  `<stage>` block (canvas, readout, panels) and a `<script>` block (the
  page's module); `<style>` and `<start>` blocks are optional. Then run
  `python3 scripts/build-site.py`. The landing page, `docs/index.html`, is
  written by hand.
- A new demo is a new file in `site/demos/`. Link it from the landing page
  and add it to `DEMOS` in `tests/site/site.spec.mjs` (a test compares the
  two).
- Build on the shared pieces in `docs/assets/`: `quar.css` for the look,
  `quar-demo.js` for the camera, frame grabbing and the readout, and what else
  the demos share (`documentation/SITE.md`, "What the demos share"). A demo that
  places things is built on the SDK's AR session (`prepareSession` and
  `wireSessionStart` in `quar-demo.js`), so that it runs on the browser's own
  AR on Android as well as on the engine.
- `docs/assets/quar-sdk.js` is built from `sdk/src/session` by
  `npm run build:site` in `sdk/`. Do not edit it by hand: CI builds it again
  and fails if the two differ.
- Hand frames to the engine at the camera's own aspect ratio. `FrameGrabber`
  does this; stretching a frame to a fixed size breaks the geometry.
- Write what the page does in plain words, and do not claim more than it does.
  If a value is assumed rather than measured, say so on the page.
- Check the page on a narrow phone screen and with a keyboard.

If the engine changed, rebuild `docs/pkg` in the same pull request. GitHub
Pages serves the `docs/` folder of `main`, so the demos run whatever is
committed there.

After changing anything in `docs/pkg`, `docs/assets` or `site/`, run
`python3 scripts/build-site.py`. Besides building the demo pages it writes
the version tags: the pages refer to their scripts and to the engine by a
tag (`quar-demo.js?v=...`), because browsers keep files from GitHub Pages
for ten minutes, and without the tag a visitor can get a new page with an
old script that does not fit it. In a source, write a new reference with
`?v=0`. CI fails if a page or a tag is out of date.

## Pull requests

1. Fork the repository and branch from `main`.
2. Keep one concern per pull request. A fix and an unrelated refactor are two
   pull requests.
3. Run the checks listed under "Building and testing".
4. Describe what the change does and how you verified it. For anything visual,
   add a screenshot or a short recording.
5. Commit messages follow the pattern already in the history: a type, a colon
   and a summary in the imperative, for example
   `fix: Reject essential matrices from degenerate point sets`. The types in
   use are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test` and
   `chore`.

A maintainer will review the pull request. Expect questions; they are about the
change, not about you.

## Known problems

These are open at the time of writing. Fixes are welcome.

- `cargo clippy --all-targets` reports lints in older test code. CI runs
  `cargo clippy -- -D warnings`, which covers the library and passes.

## Security

If you find a security problem, do not open a public issue with the details.
Use "Report a vulnerability" on the repository's Security tab if it is
available; otherwise follow the private route described in the
[Code of Conduct](CODE_OF_CONDUCT.md#enforcement).

## Licence

QUAR Engine is released under the [MIT licence](LICENSE). By contributing, you
agree that your contribution is released under the same licence.
