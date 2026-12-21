---
name: ar-pages
description: Builds augmented reality (AR) web pages with QUAR, which put 3D things on real floors, tables and walls seen through a phone's camera, in the browser, with Three.js or A-Frame. One page runs on the browser's own AR (WebXR) on Android phones and on QUAR's own tracker (WebAssembly) on an iPhone and elsewhere. Use it whenever someone wants web AR or WebAR, an AR page, demo or product viewer that places objects in a room, hit tests, floors and walls found, AR photos or video, A-Frame AR, or AR on an iPhone, where Safari has no WebXR; and whenever a project uses quar-sdk.js, ARSession, registerAFrame, quar-ar or the QUAR engine (Tracker6DoFHandle), even when QUAR is not named.
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/get-quar.mjs" *)
license: MIT
compatibility: Fetching QUAR's files needs Node.js 18 or later and GitHub (github.com alone will do where git is there). Without them the skill writes the page all the same and points to a download of the files.
---

# AR pages with QUAR

QUAR puts 3D things on real floors, tables and walls, in a phone's browser.
A page is written once, against QUAR's AR session (`ARSession`), and the
session runs it on whichever of two back ends the phone has:

- **The browser's own AR (WebXR)**: Chrome and Samsung Internet on Android
  phones with Google's ARCore, and a headset's browser. The browser tracks
  the phone, in metres.
- **The QUAR engine**: a tracker compiled to WebAssembly that works from the
  camera picture and the motion sensors. It runs on an iPhone (Safari has no
  WebXR AR) and on any other phone or browser without AR of its own.

Both report one world: Y up along gravity, the origin where the phone was
when the session started, -Z the way it faced then. Pages draw with
Three.js, or with A-Frame through six components.

A third back end is for working at a desk: `?tracking=preview` runs a page
in a made-up room instead of a camera's picture (see "Try it at a desk").
A fourth draws that room all round in a headset's VR view, where the
browser has VR and no AR (Apple Vision Pro; `?tracking=vr`, untried there).

QUAR is not on npm or any CDN. Its files are copied into the site and
served from it, beside the page.

`${CLAUDE_SKILL_DIR}` below is this skill's own folder, the one this
SKILL.md is in. Claude Code fills it in; elsewhere (the Claude app, Codex)
read it as that folder.

## Start from a starter page

There are three tested pages in `${CLAUDE_SKILL_DIR}/assets/`. Copy the one
that fits into the project and change it, rather than writing a page from
nothing. Each holds the ordering rules that are easy to get wrong (below),
and each runs in QUAR's own tests on both back ends: in a made-up room on
the engine, and in an emulated Android phone on WebXR.

| Starter | For |
|---|---|
| `three-page.html` | Three.js on the AR session. The default. |
| `aframe-page.html` | An A-Frame scene on the AR session, for people who use A-Frame or want markup rather than code. |
| `engine-page.html` | The engine driven directly: the page's own camera, sensors and tracker, no session. Only when the person needs the engine itself (its map, its anchors, a loop of their own) or wants the engine on every phone. It never uses the browser's AR, which tracks better where there is one. |

Each shows a start screen, a ring where the middle of the view lands, words
that say what to do next, and a Place button that puts a box there and keeps
it in place. Keep that skeleton and replace the box with the person's
content: their model (`GLTFLoader`, which get-quar.mjs puts in `vendor/`;
the `model` page below shows it all, the `gestures` page hands it to
the person's fingers, and the `looking-real` page lights it as the room
is), their scene, their buttons.

For a page about one of the following, start instead from the finished page
of QUAR's tutorial on it. Each is written for the same folder as the
starters, and get-quar.mjs puts it beside the files (`--page <name>`,
below). QUAR's own tests run each on the engine, and all but the measuring
tape on the browser's AR too:

| `--page` | A page that |
|---|---|
| `model` | loads a glTF model (`model.glb`, an armchair; put the person's own in its place) with progress and errors said, stands it on its base where the ring lands on level ground, facing the person, at its real size, plays its own animations if it has any, and gives it a light and a shadow on the real floor |
| `gestures` | puts the same armchair where the ring lands, then hands it to the person's fingers (`Gestures`): one finger drags it over the floor or a table top, two turn it, a pinch sizes it with a stop at its real size and a button back to it, buttons turn and size it a press at a time for anyone who cannot pinch or twist, and the size is said as a share of its real size (or of a guess, on the engine before it knows sizes), kept when it is moved and placed again |
| `looking-real` | stands the same armchair in a soft room it reflects (`RoomEnvironment`, which get-quar.mjs puts in `vendor/`), tone mapped (`NeutralToneMapping`), with a soft shadow beside it and a soft shade under its footprint, and lights it with the room's own light where the browser measures it (`session.light`, on the browser's AR on Android: a `LightProbe` and its main light, eased in), else with the page's own |
| `qr-code` | stands a thing on a QR code at the code's real size, and keeps it there when the code is gone |
| `picture` | finds a picture and follows it, with a frame laid on it, or a band round a bottle it is wrapped round. It looks for `picture.jpg`: put the person's own in its place (one with plenty of detail: the engine refuses one with too little) and give its width in the address (`?width=20` for 20 cm) |
| `walls` | outlines the surfaces found and hangs a photo (`picture.jpg`) plumb on a wall |
| `coaching-and-measuring` | is a measuring tape: coaching tells the person how to move the phone, distances are given once the world is in metres, and it says what each end landed on |
| `coaching-of-your-own` | puts a rug on the floor at its real size, and shows which of coaching's advice is wanted and which is shown, in order, with the page's own words put among it |
| `portal` | stands a doorway on the floor with the sea behind it, drawn only where the doorway is seen (the stencil buffer, a clipping plane, the order things are drawn in), and lets the person walk through it into the sea and back out |
| `photos-and-video` | takes a photo or a video of what the person sees, with a sheet to share or save it |

The tutorial's text explains its page step by step, at
`https://engine.quar.pro/tutorials/<name>.html`. The other tutorials teach
what the starters hold, and those of QUAR's optional modules need files
get-quar.mjs does not fetch (see "What QUAR does not do yet").

## Get QUAR's files

```bash
node "${CLAUDE_SKILL_DIR}/scripts/get-quar.mjs" <site folder> [--aframe] [--no-three] [--page <name>] [--ref <commit>]
```

It writes two folders into the site folder:

- `quar/`: the session (`quar-sdk.js`, its declarations in `quar-sdk.d.ts`),
  the engine (`pkg/quar_engine.js` and its `.wasm`), a worker that runs the
  engine off the page (`quar-engine-worker.js`), the licence, and
  `SOURCE.txt`, which says which commit they came from;
- `vendor/`: Three.js r187 with its glTF loader (`GLTFLoader.min.js`) and
  its soft room for lighting models (`RoomEnvironment.min.js`), and
  A-Frame 1.8 with `--aframe` (an A-Frame page needs no Three.js of its own:
  `--aframe --no-three`).

It touches nothing else in the folder, but for the tutorial pages asked for:
`--page qr-code` (as many as wanted) writes `qr-code.html` beside the two
folders, from the same commit, with what the page needs besides (A-Frame,
`picture.jpg`, or `model.glb` with `model.txt`, which says where the model
came from). A page, picture or model already there is never written over.

The starter pages expect exactly these paths beside them. Without `--ref`
the files come from the repository's main branch, every one from the same
commit (the session and the engine must be built together). QUAR changes
often: once a page works, pin the commit `SOURCE.txt` names with `--ref`.
The release tags before v0.6.0 predate the starter pages (no coaching, no
worker, no A-Frame), so do not pin those.

Run it as a command of its own, as written above: in Claude Code the skill
lets that run without asking. Copy a starter page by reading it and writing it into the
project, not with `cp`: the skill's folder lies outside the project, so a
command that copies from it may need the person's leave, and where no one
can be asked (an automated run) it is refused whole, a download joined to
it included. The files come from GitHub: the commit from `api.github.com`,
the files from `raw.githubusercontent.com`. Where those two cannot be
reached (a sandbox that lets through `github.com` alone, as the Claude
app's does), the script fetches the same commit's files through git from
`github.com`, if git is there; `--via git` goes that way from the start.
Where the machine names a proxy (`HTTPS_PROXY`, as a sandbox may), the
script goes through it on Node 22.21 or later. If nothing can be reached it
says why; a checkout of the QUAR repository on the machine can stand in:
`--from <checkout>`.

**Where nothing can be fetched**, write the page all the same, from a
starter page, and tell the person how to have QUAR's files: download the
starter from https://engine.quar.pro/tutorials/ ("Download the starter"),
unpack it, and put the page beside its `index.html`. The starter holds
`quar/` and `vendor/` as the page expects them, A-Frame and the armchair
included, and every tutorial page above. That is the way in a sandbox with
no network or no Node: Codex's, unless the person lets the command reach
the network (Codex asks them, or they start it with
`codex -c sandbox_workspace_write.network_access=true`), and the Claude
app's where the network is off. Where files are handed over as downloads
(the Claude app), put the page, and the two folders if they came, in one
zip.

Read `quar/quar-sdk.d.ts` (the session) and `quar/pkg/quar_engine.d.ts` (the
engine) when a name or an option is in doubt: they are the build's own
declarations.

## Serve it over HTTPS

A phone gives a page its camera and motion sensors only over HTTPS. Any
static host does (GitHub Pages, Netlify, Cloudflare Pages, a server with a
certificate); `.wasm` should be served as `application/wasm`. On the
computer itself `http://localhost` counts as secure, which is enough to see
the page load; the AR is for a phone. Hosting, trying it on phones and
finding out what went wrong are in [references/hosting.md](references/hosting.md).

Two switches in the address help when trying a page: `?tracking=engine` runs
the engine where the browser has AR of its own (`?tracking=webxr` insists on
the browser's, without falling back to the engine when it fails to start),
and `?thread=page` keeps the engine on the page's thread. The starter pages
pass them to the session.

## Try it at a desk

`?tracking=preview` runs a page in a made-up room drawn behind it instead
of a camera's picture: a floor 1.5 m below where the view begins, a table
75 cm high 1.2 m ahead, walls 4.5 m ahead and 3 m to each side. Drag to
look round; walk with W, A, S, D or the arrow keys, crouch and rise with Q
and E; a click on the view is `onSelect`. The floor, the table top and the
walls are found as they come into view, hit tests land on them, what is
held stays put, and everything is in metres. It needs no phone and no
HTTPS (`http://localhost` does), so it is the quick way to see that a page
starts, that its ring lands and that its things are placed, by hand or in
a headless browser.

It shows how the page behaves, not how tracking does: the room never loses
its place, needs no motion to find a surface, and is in metres from the
start. A page that needs the camera's picture is refused there. Try the
page on the phones it is for before handing it over.

## The rules, and why

1. **Make everything before the tap, and call `session.start()` first in
   the tap's handler.** An iPhone grants the motion sensors, and Android's
   browser its AR, only from inside a tap; anything awaited before
   `start()` can use the tap up, and they are then refused. So the
   renderer, the scene, the camera and the session are made when the page
   loads, the Start button is enabled only once the session exists, and its
   handler awaits `session.start()` before anything else.
2. **The renderer is made with `alpha: true`, and its canvas sits in the
   stage.** On the engine the camera's picture is put in the stage behind
   the canvas; a renderer that is not transparent hides it. On WebXR the
   stage is what the browser shows over its AR view, so the page's buttons
   and words go in the stage too.
3. **The session runs the frame loop and draws.** The browser's AR insists
   on driving the loop. Do per-frame work in `session.onFrame`, and never
   call `renderer.setAnimationLoop` or `renderer.render` yourself (A-Frame
   is the exception, through its components).
4. **What is placed is held.** Add it to the scene itself at the hit, then
   `session.hold(object)`: the session keeps it in place as tracking puts
   itself right (on the engine's anchors or the browser's). Its own position
   and turn are taken for its place, so it must be a child of the scene, or
   of a group at the origin that is not turned. To move it: `release`, move,
   `hold` again.
5. **Units.** WebXR's are metres. The engine's are its own (`units` is
   `'assumed'`, about metres: the typical point in view is taken to be 1.5
   units away) until the person has moved the phone side to side for a few
   seconds; the engine then puts its world in metres, and
   `session.onRescale(factor)` is called. It is called again whenever the
   part of the map the camera is on is measured again. Held things grow
   with the world; any other length the page keeps (a path, a distance)
   must be multiplied by `factor`, each time. Hold anything that has a
   place: a part measured again can be made larger about where the camera
   walked onto it, not about the origin, and the page is not told. Do not
   promise real sizes on the engine before `units` is `'metres'`. A page
   that knows how high the phone is held can say so (`phoneHeight`, in
   metres): once the engine has found the floor, sizes go by it
   (`scaleFrom` is `'height'`, `units` stays `'assumed'`).
6. **Tell the person what to do.** `new Coaching(session, options)` and
   `coaching.update()` in `onFrame` give one sentence at a time, in the
   order tracking needs it: slow down, more detail in view, move a little
   to one side, look back at what was placed, find a floor or a wall, move
   side to side to measure. A page that shows nothing leaves people
   waiting.
7. **After `start()`, read `session.backend` and `session.can`.** On 'auto'
   a refused or missing browser AR runs the engine instead. Where the
   browser cannot show the page over its AR view (`can.overlay` false), a
   tap on the view arrives as `onSelect` (on a headset, a trigger pull or a
   pinch), and it is the only way the person can act, unless the page puts
   its controls on a panel in the view (`XRPanel`, below).
8. **The world can start afresh.** On the engine, turning the phone between
   portrait and landscape begins a new world: `onReset` should clear what
   was placed (nothing is held any more). `onEnd` (the person left the
   browser's AR, or `end()`) should bring the start screen back.
9. **The session's errors are written for people.** Show `err.message` from
   a failed `start()` as it is: it says what to do (allow the camera, open
   the page over https, ...).

## Three.js

The parts of `three-page.html` that matter, in order. Before the tap:

<!-- from assets/three-page.html -->
```js
const renderer = new THREE.WebGLRenderer({ canvas: $('scene'), alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);
```

<!-- from assets/three-page.html -->
```js
const session = await ARSession.create({
  renderer, scene, camera,
  stage: $('stage'),
  // The QUAR engine, loaded only where it is the one that runs (an
  // iPhone, or a browser without AR of its own).
  engine: async () => {
    const engine = await import('./quar/pkg/quar_engine.js');
    await engine.default();
    return engine;
  },
  // On Chrome the engine runs in this worker, which leaves the page free
  // to be handed the motion sensors' readings.
  engineWorker: './quar/quar-engine-worker.js',
  // ?tracking=engine, ?tracking=webxr or ?tracking=preview (a made-up
  // room, at a desk) in the address chooses the back end; otherwise the
  // browser's own AR where it has one.
  prefer: preferenceFromAddress(),
  engineThread: threadFromAddress(),
});
```

Every frame: where the person aims (`hitTest()` without a point is the
middle of the view on a phone and a controller's ray on a headset;
`hitTest(x, y)` takes points of the stage, 0 to 1 across and down), the
controller's ray drawn on a headset (`PointerRay`), and the coaching:

<!-- from assets/three-page.html -->
```js
session.onFrame(() => {
  hit = session.hitTest(); // where the person aims
  pointer.update(session); // a headset's controller ray, drawn
  ring.visible = hit !== null;
  if (hit) {
    ring.position.fromArray(hit.position);
    ring.quaternion.setFromUnitVectors(UP, new THREE.Vector3().fromArray(hit.normal));
  }
  $('place-btn').disabled = hit === null;
  const advice = coaching.update();
  const words = advice ? advice.words : hit ? '' : 'Point the camera at a floor, a table or a wall.';
  if ($('hint').textContent !== words) $('hint').textContent = words;
  $('hint').hidden = words === '';
});
```

On a headset, where the page is not over the view, its controls go on a
panel in the view, pressed with a trigger or a pinch (a press clicks the
page's own control, and is never `onSelect`); nothing shows on a phone:

<!-- from assets/three-page.html -->
```js
const panel = new XRPanel(THREE, session, { from: '#hint, #place-btn' });
scene.add(panel.object);
```

`from` names the elements it reads (`[data-xr-panel]` unless given). While
the controller points at it, `hitTest()` keeps its last aim in the room.
The starter page's `RoomOccluder` lets a Quest's room hide what stands
behind a real wall or table (references/session.md).

A hit has `position`, `normal` (a unit vector), `upright` (a wall rather than
a floor or a table top), `distance`, `kind` and `surface`. Placing, and
holding:

<!-- from assets/three-page.html -->
```js
function place() {
  if (!session.running || !hit) return;
  const normal = new THREE.Vector3().fromArray(hit.normal);
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.12, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x9a4fd8, roughness: 0.5 }),
  );
  box.quaternion.setFromUnitVectors(UP, normal);
  box.position.fromArray(hit.position).addScaledVector(normal, 0.06);
  // In the scene itself: its own position is its place in the world.
  scene.add(box);
  // Kept there while the tracking puts itself right.
  session.hold(box);
  placed.push(box);
}
```

To stand things only on floors and table tops, place only when
`!hit.upright` (and ask coaching for `surfaces: 'level'`); for walls,
`hit.upright`, and to hang something plumb, `wallAxes(hit.normal,
session.up)` (exported) gives the X, Y and Z of what is hung: `across` the
wall, `plumb` up it and `out` of it. `session.aboveFloor(hit.position)`
says how high a place is above the floor once one is found, which tells a
table top from the floor.

The tap:

<!-- from assets/three-page.html -->
```js
$('start-btn').addEventListener('click', async () => {
  $('start-btn').disabled = true;
  $('start-error').hidden = true;
  try {
    await session.start(); // first, while the tap still counts
  } catch (err) {
    // The session's errors are written for people: show them.
    $('start-error').textContent = err.message;
    $('start-error').hidden = false;
    $('start-btn').disabled = false;
    return;
  }
  $('start').hidden = true;
  $('place-btn').hidden = false;
});
```

Everything else the session offers (surfaces and their outlines, the floor,
light on WebXR, photos and video, the camera's picture for QR codes, the
engine's readings for a readout, a loop run by the page) is in
[references/session.md](references/session.md).

## A-Frame

`aframe-page.html` runs the same session in an A-Frame scene: `quar-ar`,
`quar-pointer` (a headset controller's ray), `quar-panel` (the hint and
button on a panel in the view) and `quar-room-occluder` on the scene,
`quar-hold` on what is placed, `quar-reticle` on a ring, `quar-surfaces`
for outlines.

<!-- from assets/aframe-page.html -->
```html
<a-scene embedded quar-ar quar-pointer quar-panel="from: #hint, #place-btn" quar-room-occluder xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false" loading-screen="enabled: false" keyboard-shortcuts="enterVR: false" renderer="antialias: true">
  <a-entity camera="near: 0.01; far: 100"></a-entity>
  <a-entity light="type: hemisphere; color: #ffffff; groundColor: #445566; intensity: 1.6"></a-entity>
  <a-entity light="type: directional; color: #ffffff; intensity: 0.8" position="1 3 2"></a-entity>
  <!-- Outlines of the floors, table tops and walls found. -->
  <a-entity quar-surfaces></a-entity>
  <!-- A ring that lies on whatever the middle of the view lands on. -->
  <a-entity id="reticle" quar-reticle>
    <a-ring radius-inner="0.07" radius-outer="0.09" rotation="-90 0 0" material="color: #ffffff; shader: flat; side: double"></a-ring>
  </a-entity>
</a-scene>
```

The components are registered at the top of the page's module script,
before anything is awaited: A-Frame starts its scene once the page has
loaded, and components it does not know by then are never set up.

<!-- from assets/aframe-page.html -->
```js
registerAFrame(AFRAME, {
  // The QUAR engine, loaded only where it is the one that runs (an
  // iPhone, or a browser without AR of its own).
  engine: async () => {
    const engine = await import('./quar/pkg/quar_engine.js');
    await engine.default();
    return engine;
  },
  // On Chrome the engine runs in this worker, which leaves the page free
  // to be handed the motion sensors' readings.
  engineWorker: './quar/quar-engine-worker.js',
  // ?tracking=engine, ?tracking=webxr or ?tracking=preview (a made-up
  // room, at a desk) in the address chooses the back end; otherwise the
  // browser's own AR where it has one.
  prefer: preferenceFromAddress(),
  engineThread: threadFromAddress(),
});
```

Then `const session = await aframeSession(sceneEl)`, and the Start button as
for Three.js. The rest (what each component does and takes, the camera
the session frees, A-Frame's own copy of Three.js, the iPhone's icon) is in
[references/aframe.md](references/aframe.md).

## React

For React, QUAR's npm package (`quar-engine`, not on npm yet) runs the
session in React Three Fiber's `<Canvas>` (`quar-engine/react`), in a
Vite project. get-quar.mjs does not fetch the package; how to have it,
Vite's settings and a page are in [references/react.md](references/react.md).

## The engine by itself

`engine-page.html` drives `Tracker6DoFHandle` directly. Four rules carry
all the weight there, and the session keeps them for every other page:

- **The motion sensors go to the engine raw.** `devicemotion` and
  `deviceorientation` readings are handed over exactly as the browser
  gives them, with the event's time and the screen's angle. The engine
  works out which axis is which and how late the camera's frames come by
  weighing the readings against the picture; WebKit and the standard name
  the gyroscope's axes differently. Converting them in JavaScript breaks
  this.
- **Each frame goes in with its capture time** (`process_frame_at`, the
  time from `requestVideoFrameCallback`), at the camera's own aspect
  ratio. Without the time the gyroscope is not used.
- **The engine's axes are not Three.js's.** It reports the camera's pose in
  the world (camera to world) with X right, Y down, Z ahead; for Three.js,
  Y and Z change sign: `position.set(t[0], -t[1], -t[2])`,
  `quaternion.set(q[0], -q[1], -q[2], q[3])`, and the same for hits and
  anchors.
- **What is placed goes on an anchor, read again every frame**
  (`place_anchor`, `anchor_pose`): the engine moves its anchors when it
  puts its map right, and a thing left at a fixed position drifts off the
  wall it was hung on.

The code, and the rest of the engine's interface, are in
[references/engine.md](references/engine.md).

## What QUAR does not do yet

Say so plainly when a request runs into these; do not promise them:

- On the engine, sizes are approximate until the phone has been moved side
  to side for a few seconds, and the measure has been checked against
  something of known size three times on an iPhone: a bank card and an A4
  sheet came out 6 to 7% short, and once the way it is worked out was
  changed (2026-12-17), the sheet 11 to 13% long. A phone turned as it is
  swayed threw the measure out (11% long in simulation, turned to keep one
  place in view); since 2026-12-19 the engine finds where the accelerometer
  sits and takes that out (within 1% in simulation, not yet tried on a
  phone). Still coach a slide that keeps the phone facing the same way.
  Measuring again as the map grows has been tried only in simulation. Phones that hand the page few sensor readings (seen on a
  slow Android phone) never measure.
- A surface is found only where there is something on it to see, and only
  once the phone has moved a little while looking at it: a bare white wall
  or a plain floor gives nothing. Until the real floor has been seen, the
  engine may take a table top for it.
- Nothing is kept between visits: anchors, maps and placed things go when
  the page closes. There is no shared AR between phones, and no occlusion
  of virtual things by real ones. Faces, hands, the sky and places on a
  map come as optional modules, new (faces seen working on an iPhone and
  an Android phone, hands tried on a phone, the sky seen once at dusk,
  places on a map not yet on a phone), which this skill does not set up
  yet (see [references/limits.md](references/limits.md)).
- WebXR has been tried on one Android phone, and A-Frame on that phone and
  an iPhone; photos on the engine only in a desktop browser; on a headset
  one demo (a Meta Quest 3), the rest only in an emulator.

The full list, with what has and has not been tried on phones, is in
[references/limits.md](references/limits.md).

## Before handing a page over

- Serve the folder locally and load the page: no errors in the console,
  and the Start button enables (it waits for the session). A page on the
  session can then be started in the made-up room (`?tracking=preview`):
  the ring lands, and what is placed stands where it should. (A page that
  drives the engine by itself cannot run there.)
- Leave `window.ar` (the starters set it) or something like it, so that the
  session can be looked at from a phone's console (remote debugging is in
  [references/hosting.md](references/hosting.md)).
- Say what was not tried, and what runs where: a page has to be tried on
  the phones it is for, over HTTPS. On an iPhone QUAR's own engine tracks
  (sizes approximate until it has measured them); on an Android phone with
  ARCore, the browser's own AR (in metres).
- For a page that drives the engine by itself, say once what the choice
  costs, even when the person asked for it: the AR session would do the
  same with less code, and would use the browser's own AR on Android,
  which tracks better there. The choice stays theirs.
