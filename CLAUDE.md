# CLAUDE.md

Guidance for Claude Code (claude.ai/code) in this repository: what binds, how
to build and test, and which document to read before touching what. The long
accounts (how each thing works, what was measured, what was chosen and why)
are in `documentation/`. Keep this file short: a rule goes here, its story
goes there.

## What this is

**QUAR Engine**: markerless AR in the browser. A 6DoF tracker written in Rust
and compiled to WebAssembly, a TypeScript SDK (`quar-engine`) whose one AR
session runs on that engine or on the browser's own AR (WebXR), and the site
with its demos and tutorials (`engine.quar.pro`, GitHub Pages from `main`).

- Version 0.7.7 (crate and SDK, tag `v0.7.7`). Nothing is on crates.io or npm
  yet. What changes goes under `[Unreleased]` in `CHANGELOG.md`.
- The engine is about 297 KB gzipped; keep it under 300 (things are put in
  order by `src/order.rs` only: each other way is a copy of the sorting more;
  `opt-level = 2`: with 3 it is 15 KB larger and some 3% faster).

## Read before you touch

| Before changing | Read |
|---|---|
| `src/` (the tracker, QR codes, pictures, light) | `documentation/ENGINE.md`: the tracker's contract, every module, the ground-truth tests, recordings, costs |
| `sdk/src/session/`, `sdk/src/react/`, the package | `documentation/SESSION.md`: the session's contract, back end by back end |
| `sdk/src/modules/`, faces, hands, the map, shoes, splats | `documentation/MODULES.md` (and `OPTIONAL-MODULES.md` for why they are as they are) |
| A demo (`site/demos/`, `site/react/`, `docs/assets/quar-*.js`) | its entry in `documentation/DEMOS.md` |
| The build (`scripts/`), the landing page, tutorials, comparisons, notes, the plugin and its skill | `documentation/SITE.md` |
| Tests, or what one means when it fails | `documentation/TESTS.md` |
| Any sentence about what works where | `documentation/LIMITS.md` |
| The marketing videos | `documentation/VIDEOS.md` |

Also there: `HISTORY.md` (what was made when, and what the user chose),
`PHONE-CHECKS.md` and `headset.md` (what to try on devices; a new round adds
its check), `a51.md` (one slow Android phone), `RECORDING.md`, `DOMAIN.md`,
and `PRD.md`, `SPRINTS.md`, `ADDITIONAL_SPRINTS.md`, `ORB-SLAM3-REFERENCE.md`
(the early plans). These documents are long: search them for the name you are
about to change rather than reading them whole. When a change makes a line in
one of them untrue, change that line with it.

## Rules that hold everywhere

- **`docs/` is the website and nothing else**: GitHub Pages publishes all of
  it, Markdown included. Documents go in `documentation/`.
- **Never edit what is built.** Built: `docs/*.html` (but `docs/index.html`,
  which is written by hand except between its `[found]`, `[version]` and
  `[questions]` lines), `docs/tutorials/`, `docs/compare/`, `docs/notes/`,
  `docs/architecture/`, `examples/`, `docs/llms.txt`, `docs/sitemap.xml`,
  `docs/pkg/`, `docs/assets/quar-engine/`, `docs/assets/quar-starter-files.js`,
  and in `docs/assets/`: `quar-sdk`, `quar-face`, `quar-hands`,
  `quar-geo`, `quar-shoes` (`.js` minified, `.d.ts`),
  `quar-shoes-worker.js`, `quar-sticky-notes.js`,
  `quar-room-planner.js`, `quar-glasswell.js`, `quar-tutorial-*.js`. Edit the
  source and build; CI builds them again and fails on a difference.
- **Say only what has been seen.** A page, a README or a document never says
  something works on a phone or a headset until it has been seen there, and
  says who saw what, by eye or measured. The user has no Apple Vision Pro;
  tries on a Quest 3 are few and short.
- **Private things stay out**: no recording, photo, video or splat that
  someone sent, nothing of who they are, no path or detail of this machine.
  Recordings from phones hold camera pictures: never commit or upload one.
- **Nothing loads from another server.** Libraries, models and fonts are
  hosted with the site, with their licences; a demo's page test fails on a
  request elsewhere. Models and pictures are CC0 or made here. Names, pieces,
  tracks and characters are the project's own.
- **Numbers are measured, or not given.** Say where a figure comes from (a
  simulated room, a recording, headless Chromium, a phone).

## Commands

```bash
# The engine for the site: always through this script (about 2.5 minutes). It
# cuts this machine's paths out of the WebAssembly and notes a hash of src/,
# Cargo.toml, Cargo.lock and .cargo/config.toml in docs/pkg/BUILT_FROM.txt;
# build-site.py --check fails if they changed since, a comment even.
sh scripts/build-engine.sh docs/pkg

# The SDK's bundles for the site, then the pages, their sizes and version tags
(cd sdk && npm run build:site) && python3 scripts/build-site.py
python3 scripts/build-site.py --check     # what CI runs
make site                                 # all of the above

# Rust
cargo test --release                      # unit and ground-truth tests
cargo fmt --check && cargo clippy -- -D warnings

# The SDK (in sdk/)
npm run typecheck && npm run lint && npm test

# The built engine, the plugin, the site
node --test tests/wasm/engine.test.mjs
node --test tests/skill/get-quar.test.mjs tests/skill/skill.test.mjs
cd tests/site && npx playwright test -g "part of a test's name"

# A recording from a phone, replayed
node tools/replay.mjs recording.zip [--slide] [--surfaces] [--csv out.csv] [--pkg dir]
```

The site tests take about an hour and a half of one core here. Run two parts
side by side at most (`--fully-parallel --workers=1 --shard=k/2`, each with
its own `QUAR_SITE_PORT` and `--output`), run what failed again by itself, and
change nothing in `docs/` or `site/` meanwhile. CI runs them in twelve parts;
its failures can be read as annotations without signing in
(`documentation/TESTS.md`).

## The engine

- **Axes**: the engine speaks computer vision's (X right, Y down, Z forward);
  Three.js has Y up and Z backward. Positions: `(t[0], -t[1], -t[2])`.
  Quaternions `[x, y, z, w]`: `(q[0], -q[1], -q[2], q[3])`. Things that stay
  in the world are children of the scene, never of a group that is moved.
- **The pose is camera-to-world**; the world is the first frame's camera.
- **Feed frames in the camera's own shape** (640 along the longer side), with
  their capture time (`process_frame_at`), and tell the lens about right (70
  degrees along the longer side unless known), or have it found
  (`set_finding_the_lens`) and draw through `get_field_of_view()` each frame.
  Never stretch a picture.
- **Sensor readings go in raw**: `push_rotation_rate`, `push_acceleration`,
  `push_orientation`, exactly as the browser gives them. Never convert or
  reorder them in JavaScript: the engine finds the axes, signs and delays.
- **The gyroscope is checked against the picture's matches**, never against an
  orientation; gravity, as the accelerometer feels it, is a second witness and
  not enough alone. Smoothing is off by default and touches the output only.
- **One camera has no scale**: units are the engine's own until the
  accelerometer has put the world in metres (`units()`); then everything held
  is rescaled at once, and `set_scale` would take it out of metres again. The
  accelerometer goes on holding the size (`metres.rs`, a filter told in the
  world's units): judge a change on walks with a known path as well.
- **From metres on the solver leads** (`window.rs`, `together.rs`: the camera and
  the sensors solved together over the last twelve places), where it knows its
  size; it leans on the map, and sees through one lens with the tracker.
- **What is placed goes on an anchor** (`place_anchor`), read again every
  frame: the tracker moves its map, and anchors with it. A correction in view
  is eased over half a second (`tracker_6dof/easing.rs`), the pose never.
- **Do not go back to** what was tried and left (each with its reason in
  `ENGINE.md`): bundle adjustment at each keyframe, fitting all mapped points
  together across parts of the map, moving an unbroken walk in one piece,
  metres from stretches compared, one estimator's size taken for two that agree
  or the older filter waited for (`first_metre`: judged over many starts, never
  by one replay), slopes kept from the first estimate, leading the
  flow by the gyroscope from fewer than 25 px, beginning surfaces from the
  best-fitting plane, SIMD by compiler flag.
- **A change to tracking needs a ground-truth test** (`tests/`), and judging
  on the recordings over several starts (`--slide`), never by unit tests
  alone: 543 of them once passed while the tracker returned the identity
  pose for every input.
- **Never export a `#[wasm_bindgen]` function under a libm name** (`log`,
  `exp`, `pow`, `sin`): it replaces the maths library's symbol, and the module
  fails to validate ("expected i32, found f64"). Use `js_name`.
- Pure Rust, no maths libraries; seeded random numbers, never `thread_rng`.
- When the engine's interface changes: rebuild `docs/pkg`, then
  `sdk/src/contract/engine.ts` fails the type check where a wrapper no longer
  fits.

## The session and the SDK

- **One world on every back end** (engine, WebXR, the desktop preview, VR): Y
  up along gravity, the origin where the phone was, -Z the way it faced.
- **Nothing may be awaited before the tap's grant**: `start()` asks for the
  sensors or the AR view first. Pages make everything before the tap.
- **The session owns the loop**, unless `loop: 'page'` (A-Frame, React).
  Work that follows the tracker skips frames whose `tracked` is false.
- **What is placed is held** (`session.hold`), a child of the scene itself.
  Follow `onRescale` for anything kept in world units, and `onReset`.
- **Hit tests, surfaces and anchors differ by back end**: test on the engine
  (the made-up room), on the emulated phone (IWER), at the desk, and on the
  emulated headset. IWER does not show the page over the AR view, taps on it,
  real camera access or real light.
- The SDK imports no Three.js at run time: it is handed the page's.
- `sdk/src/contract/` compiles every example of `sdk/README.md` and the code
  of the skill: change them together. Jest does not type-check.
- The three A-Frame registrations (`registerAFrame`, and the modules') run
  before anything is awaited in the page's script.
- **Optional modules stay optional**: neither the engine nor `quar-sdk.js`
  gains tracking for faces, hands, the map or shoes, and a page that does
  not use one loads none of it. MediaPipe stays at 0.10.35 (from 1.0 it sends
  Google metrics). The location is asked for only by `quar-geo.js`.

## The site and its demos

- **A page is built from its source**: `site/demos/<name>.html` in the shared
  shell (`site/layout.html`), React demos from `site/react/`, tutorials from
  `site/tutorials/` with their code cut out of the finished pages in
  `pages/`, comparisons, notes and the architecture page from `site/`. A
  reference is written with `?v=0`; the build stamps the tag. A size is
  written `{{size: engine}}` (`session`, `three`); the build fills it in.
- **A new demo** goes in `DEMOS` (`tests/site/site.spec.mjs`), on the landing
  page, in the README's table and `site/llms.md`, gets an entry in `DEMOS.md`
  and a check in `PHONE-CHECKS.md`; and one line in the headset's words if it
  places things.
- **A page to try before it is listed** has `unlisted: yes` at its top: it is on
  the site, in none of its lists, and search engines are asked to leave it out.
  It goes in `UNLISTED` beside `DEMOS`.
- **What demos have in common is written once** (`SITE.md`, "What the demos
  share"): `docs/assets/quar-{shared,place,size,parked,standing,sound,stick,race,
  loading,organ,city,made-up-room}.js`, `quar-controls.css`, and `site/parts/` by `{{part: name}}`. Look
  there before writing a helper in a page.
- **Everything is made ready on the start screen**: models loaded, textures
  painted, the soft room made, every shader compiled (`warmUp`), again after
  `webglcontextrestored`. A tap that places something compiles nothing.
- **Lost graphics**: a 2D canvas comes back blank after the graphics process
  dies. A picture painted once is painted again when the context is restored.
- **Meshes in pieces of at most 16,384 vertices**: an AMD chip in this
  project's Mac draws larger buffers torn. Do not merge them back.
- **The made-up room the demos show** (on a computer, in VR) is one file made by
  `tools/made-up-room/`; its floor, walls and table stay where the SDK's are.
- **The camera's picture lies under the page's canvas**: it can be darkened
  or tinted, never brightened or erased. Lights are added without touching
  the canvas's alpha.
- **Through an opening, by the stencil** (the door, the hole, the pond, the
  wall): the opening writes 1 first, what lies behind is drawn where it is 1.
- **A game waits only where its thing is not ahead** (`waitsFor`); a thing put
  down on a floor only guessed is set on the real one later (`GuessedFloor`);
  a press a page takes for itself goes through `takeEvent`; a page that
  listens for drags needs `touch-action: none` on its stage.
- **On a headset** the page is not shown: its controls are read off the page
  onto a panel (`XRPanel`), so real buttons, sliders and hints with words are
  what make a demo work there. Hints go through `forHeadset`.
- Less motion where the person asked for it; buttons at least 44 px; what a
  finger does by a gesture, a button does too (WCAG 2.1, 2.5.1).
- **The comparisons are fair, sourced and dated**: every statement about
  another engine comes from its own pages, listed under Sources. Read those
  again, and move `checked`, before changing one.
- Never call Waxglow a "lava lamp" on the site or draw it in the rocket
  shape: a registered trademark. Never add the mill's source photographs.
- `site/llms.md`, `site/questions.md` and the landing page's words are what
  search and assistants quote: change them only with `LIMITS.md` in hand.

## Tests, in numbers

440 unit and 133 ground-truth tests (Rust), 719 of the SDK (Jest), 30 of the
built engine (Node), 20 of the plugin (Node), and the site's (Playwright,
about 570). Say so here when they change.
