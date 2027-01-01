# The AR session in full

`quar/quar-sdk.js` exports the session and what goes with it; its
declarations, with a comment on every member, are in `quar/quar-sdk.d.ts`.
This page says what a page author needs of them, and why.

## Contents

- Options of `ARSession.create`
- The session's members
- What runs where
- Surfaces and the floor
- Coaching
- Units, and `onRescale`
- Moving, turning and sizing with the fingers
- Photos and video
- The camera's picture: QR codes and pictures
- Light
- The engine's readings
- A page that runs its own loop
- Errors

## Options of `ARSession.create`

| Option | What it is |
|---|---|
| `renderer`, `scene`, `camera` | Three.js's. The renderer made with `alpha: true`, its canvas inside `stage`. The camera is the phone's: the session moves it. |
| `stage` | The element the AR view fills, normally fixed over the whole window. On the engine the camera's picture is put in it, behind everything; on WebXR the browser shows it over its AR view (its "DOM overlay"), so the page's buttons and words go in it. |
| `engine` | The engine's module, or a function that loads it (called only if the engine runs, so a phone on WebXR never downloads it). |
| `prefer` | `'auto'` (the default: WebXR where the browser offers AR, else VR in Safari where it offers VR and no AR, as on Apple Vision Pro, unless the page needs the camera's picture, else the engine), `'engine'`, `'webxr'`, `'preview'` (the made-up room, at a desk; `'auto'` never chooses it) or `'vr'` (that room all round in a headset's VR view; the preview where there is none). `preferenceFromAddress()` reads `?tracking=`. |
| `engineWorker`, `engineThread` | A worker script that runs the engine off the page (get-quar.mjs writes `quar/quar-engine-worker.js`), and where to run it: `'auto'` (the worker on Chromium's browsers, the page on Safari), `'page'` or `'worker'`. `threadFromAddress()` reads `?thread=`. On a slow Android phone the engine takes most of each frame, and a busy page is handed next to no motion sensor readings; in a worker it leaves the page free. |
| `backdrop` | On the engine, how the camera's picture is shown: `'frame'` (the default) draws the frame the engine tracked, in the same frame as the scene drawn from its pose, so the two reach the screen together; `'video'` shows the camera's video as the browser plays it, which on an iPhone reached the screen about a frame before the drawing, so a hand's tremor showed as the drawing shaking. `backdropFromAddress()` reads `?backdrop=`. Leave it unless comparing the two. |
| `fieldOfView`, `processingSize`, `cameraSize` | The engine's lens along the picture's longer side, in degrees (the engine finds it in the first seconds, unless it is given here), the size of the frames it tracks (640), and of the picture asked of the camera (1280). Leave them unless measured: smaller frames are cheaper on a slow phone, and the picture softer. |
| `phoneHeight` | How high the phone is held above the floor, in metres: on the engine, once it has found the floor, its world is sized by it until distances are measured (below). Leave it out unless the page knows, or asks. |
| `cameraPicture`, `pictureSize` | Whether the page reads the camera's picture (`'wanted'`, or `'needed'`: on `'auto'`, where the browser's AR will not hand it over, the engine runs instead), and its longer side (960). |
| `capture` | Whether the page takes photos or video of the AR view. On WebXR this asks the browser for camera access, which it may ask the person about, or refuse. |
| `learnCameraWayUp`, `projectionLayers` | WebXR details; leave them. |
| `poseTarget`, `loop` | For a page that runs its own frame loop (A-Frame does): below. |

## The session's members

| Member | What it is |
|---|---|
| `ARSession.supportsWebXR()` | Whether the browser has AR of its own: ask before the tap, to say on the start screen what will run. |
| `start()`, `end()`, `running` | Start from a tap (first thing in the handler), stop. |
| `backend`, `can` | `'engine'`, `'webxr'`, `'preview'` or `'vr'`, and what it offers: `{ surfaces, anchors, light, cameraPicture, overlay, photo, video }`. Both are known for certain only after `start()`. |
| `tracking`, `levelled`, `up` | `'starting'`, `'tracking'`, `'limited'` or `'lost'`; whether the world's up is gravity's yet (always on WebXR; on the engine once the orientation sensor has been heard from); up in the world. |
| `turnRate` | How fast the phone has turned over the last fifth of a second, in degrees a second, or null where nothing says (never in the made-up room). Coaching asks the person to slow down from 3 degrees for each frame the engine tracks a second (90 at 30 frames, 60 at 20, 45 at 15; never more than 90), and on the browser's AR from 90. |
| `trackingRate` | On the engine, how many frames a second its tracker keeps up with lately (counted over about a second and a half), or null until a second's worth; null on the browser's AR and in the made-up room. `tooFastFor(trackingRate)` is the turn rate coaching goes by. |
| `onFrame(callback)` | Once per frame drawn, before it is drawn, with `{ time, delta, tracked }`. `tracked` is false on a frame with nothing new (the engine tracks the camera's 30 frames a second while the screen may draw 60 or more): work that follows the tracking can skip those. |
| `hitTest(x?, y?)` | What the line of sight through a point of the stage lands on (0 to 1 across and down; without a point, where the person aims: the middle of the view on a phone, a controller's ray on a headset): `{ position, normal, upright, distance, kind, surface, points }` or null. `kind` is `'surface'` (a surface found), or on the engine `'points'` (mapped points lying level together, no surface yet) or `'beyond'` (a floor or wall continued past what is mapped of it). On WebXR a point other than the middle is answered from the next frame on. |
| `pointer()` | On a headset, the ray of the controller or hand that aims (`{ origin, direction, hand }`): the one whose trigger or pinch came last, the right hand's at first; in VR without a controller, while a look-and-pinch lasts, the ray along where the person looks (`transient: true`, which `PointerRay` does not draw). Null on a phone, on the engine and in the made-up room. `new PointerRay(THREE)` draws it: add its `object` to the scene and call `update(session)` every frame. |
| `RoomOccluder` | On a headset that knows its room (a Meta Quest's room setup: `session.meshes()`, its furniture as boxes with labels and the room's own mesh, and its surfaces), `new RoomOccluder(THREE)` draws it into the depth only, first of all, so that a real wall or table hides what stands behind it: add its `object` to the scene and call `update(session)` each frame. Nothing is drawn on a phone. A headset that reports nothing of its room 4 s in has none set up (`roomEmpty`, coaching's `room`); `setUpRoom()`, from a press, starts its room setup (`can.roomSetup`). |
| `keep`, `bringBack` | On a Meta Quest (`can.keep`, its persistent anchors, eight a site): `session.keep(object, name, data)` keeps a held thing for the next visit with data of the page's; `keptThings()` lists what is kept (`{ name, data }`); `bringBack(object, name)` holds it where it stood, put there once the headset finds it (`located`); `setKeptData`, `forget(name)`. Kept in `localStorage` under the page's path. Only tried on an emulated Quest. |
| `XRPanel` | On a headset, `new XRPanel(THREE, session, { from, title })` puts the page's own controls (from the elements `from` names, `[data-xr-panel]` unless given) on a panel in the view: add its `object` to the scene. It reads buttons, switches, radios, selects, sliders, a `dl` of readings and words every 150 ms; a trigger or pinch on it clicks the page's own control (a slider gets `input`, then `change`), never `onSelect`. It stands 55 cm ahead and 22 cm below the eyes, follows them once they have turned 40 degrees away, and can be pinned and folded. While the controller points at it, `hitTest()` keeps its last aim in the room. Nothing shows on a phone. |
| `surfaces`, `floor`, `aboveFloor(position)` | The floors, table tops and walls found; the one taken for the floor; how far a place is above the floor along up (null until a floor is found). |
| `lineOfSight(x, y)`, `seenAt(position)` | The camera's line of sight through a point of the stage (0 to 1 across and down: `{ origin, direction }`), and where a point of the world is seen on the stage (null behind the camera). |
| `hold(object)`, `release(object)`, `releaseAll()`, `holds(object)`, `held`, `located(object)` | Keep a thing where it is against the world as tracking puts itself right. `located` is false while the engine cannot tell where a held thing is against what the camera sees (after a fast swing that smeared the picture, until its surroundings are seen again): it is drawn at a best guess meanwhile. |
| `units`, `onRescale(callback)` | Below. |
| `light` | Below. |
| `details` | Below. |
| `cameraPicture()` | Below. |
| `photo(options?)`, `record(options?)`, `recording` | Below. |
| `onEnd`, `onReset`, `onSelect`, `onError` | The session ended (the person left the browser's AR view, or `end()`); the world started afresh: clear what was placed (on the engine, when the camera's pictures come in another shape; turning the phone between portrait and landscape keeps the world); a tap on the AR view where the page is not shown over it (`can.overlay` false), a headset's trigger pull or pinch, or a click on the made-up room; an error stopped the session. Each returns a function that removes the callback. |
| `beforeDraw(time, xrFrame?)`, `afterDraw(time)` | For a page that runs its own loop. |

## What runs where

- An iPhone: the engine (Safari offers no `immersive-ar`). Safari asks the
  person about the motion sensors when Start is tapped.
- An Android phone with ARCore, in Chrome or Samsung Internet: WebXR. The
  engine runs instead with `?tracking=engine`, or if the person declines the
  browser's AR.
- A headset's browser (one demo seen on a Meta Quest 3, the rest only in
  an emulator): WebXR, a view for each eye drawn by Three.js. People aim
  with a controller (`hitTest()`, `pointer()`), a trigger pull is
  `onSelect`, and nothing of the page is shown over the AR view
  (`can.worldSpace`): `XRPanel` puts the page's own controls on a panel in
  the view, which a trigger presses, and a trigger held on a thing
  `Gestures` has taken drags it. `Coaching` speaks of looking and pointing
  there, never of a phone.
- Anything else with a camera, a laptop for one: the engine. A laptop has no
  motion sensors, so the engine tracks with the camera alone there, which
  reads a flat scene poorly.
- `?tracking=preview`, anywhere: the made-up room, for working at a desk
  (SKILL.md, "Try it at a desk").
- A headset whose browser has VR and no AR (Safari on Apple Vision Pro;
  never tried there): that room drawn all round in VR, at its real size.
  People aim by looking and place with a pinch, and `Coaching` speaks of
  looking. `?tracking=vr` asks for it anywhere. A page whose
  `cameraPicture` is `'needed'` is not offered it, and gets the engine.

What differs between the two, by design or by what the browser gives:

- **Surfaces**: on the engine they are found in its map once the phone has
  moved a little while looking at them, and only where there is something to
  see on them; on WebXR they come from the browser's plane detection, where
  it offers that (`can.surfaces`). Hit tests work on both either way.
- **Level**: WebXR's world is level from the start; the engine's once the
  orientation sensor has been heard from (`levelled`).
- **The page's controls**: on the engine the page is the AR view; on WebXR
  the stage is shown over it where the browser can (`can.overlay`), and a
  tap elsewhere arrives as `onSelect`.
- **Light** is estimated on WebXR only, where the browser does it.

## Surfaces and the floor

Each surface is `{ id, upright, floor, centre, normal, outline, area,
changed, label }`. `id` stays the same while the surface lasts; `changed`
becomes another number whenever its outline does (redraw by it); `outline`
is its corners in order, flat (`[x1, y1, z1, x2, ...]`); `label` is what the
browser takes it for (`'floor'`, `'wall'`, `'table'`), where it says.
`SurfaceOutlines` draws them:

<!-- compiled in sdk/src/contract/skill.ts -->
```js
const outlines = new SurfaceOutlines(THREE); // floors and table tops green, walls amber
scene.add(outlines.group);
session.onFrame(({ tracked }) => {
  if (tracked) outlines.update(session.surfaces);
});
```

The floor is the lowest level surface found well below the phone (on WebXR
also the plane the browser calls the floor). Until the real floor has been
in view, the engine may take a table top for it. `aboveFloor` tells a table
from the floor once both are found:

<!-- compiled in sdk/src/contract/skill.ts -->
```js
const tables = session.surfaces.filter((surface) => !surface.upright && !surface.floor);
const height = session.floor && tables.length ? session.aboveFloor(tables[0].centre) : null;
```

A hit names the surface it lands on (`hit.surface`, an `id`), or null.

## Coaching

`Coaching` says what the person holding the phone should do next: one
sentence at a time, the most pressing first, settled in time so that it
does not flicker.

<!-- compiled in sdk/src/contract/skill.ts -->
```js
// A page that stands things on floors and tables, at their real size.
const coaching = new Coaching(session, { surfaces: 'level', metres: true });
session.onFrame(() => {
  const advice = coaching.update();
  hint.hidden = !advice;
  if (advice) hint.textContent = advice.words;
});
```

| Topic | When |
|---|---|
| `tooFast` | The phone turns faster than the picture can be followed, for a fifth of a second (`session.turnRate`): on the engine 3 degrees or more for each frame it tracks a second (`session.trackingRate`; 90 degrees a second at 30 frames, 60 at 20, 45 at 15, at most 90), on the browser's AR 90 degrees a second or more: slow down. Asked before anything else. |
| `detail` | The engine follows few points, or the browser's AR knows only its turn: more detail in view, more light. |
| `slowly` | The browser's AR has no pose yet. |
| `lookBack` | Something held is not located: look back at where things were placed. |
| `depth` | The engine has no map yet: one camera sees depth only once it has moved a little to one side (`depth: false` leaves it out). |
| `surfaces` | The page wants surfaces (`surfaces: 'level'`, `'upright'` or `'any'`) and none of that kind is found. |
| `metres` | The page wants metres (`metres: true`) and the engine is waiting for, or measuring, the side-to-side motion (`advice.progress`, 0 to 1). |

`words: { topic: 'sentence' }` puts the page's own sentence in place of a
topic's, and `coaching.options` may be changed at any time (a page that
needs no surface once its thing stands).

### The gauge of real sizes

On the engine a page that stands things at their real size best waits with
the first one until sizes are known. `SizeGauge` draws how far the measure
has come (a ruler that fills, a phone sliding over it):

<!-- compiled in sdk/src/contract/skill.ts -->
```js
const gauge = new SizeGauge();
hint.before(gauge.element);
session.onFrame(() => {
  const state = gauge.update(session); // 'measuring', 'measured' (about a second), or null
  hint.hidden = state !== 'measuring';
  hint.textContent = 'Slide the phone from shoulder to shoulder and back.';
  placeButton.disabled = gauge.holdOn || !session.hitTest();
});
```

`holdOn` gives up after 15 seconds, and where the phone gives no motion
readings. On the browser's own AR, in the made-up room and in VR sizes are
known from the start, and nothing shows.

## Units, and `onRescale`

`session.units` is `'metres'` on WebXR. On the engine it is `'assumed'` at
first: one camera cannot measure distance, so the typical point in view is
taken to be 1.5 units away, which makes a unit roughly a metre. Once the
person has moved the phone side to side for a few seconds with something
near enough in view, the engine compares the accelerometer's account of the
motion with the picture's and puts its world in metres:
`onRescale(factor)` is called before that frame's `onFrame`. It goes on
measuring, and calls `onRescale` again where the part of its map the camera
is on has clearly come away from metres (a part mapped after the picture
was lost, whose scale the engine could only guess): only that part is made
larger or smaller then, with the camera and what is held on it (about the
place where the camera walked onto it from another part, where it did so
without a break, so that the two stay joined). Camera, surfaces, hit tests
and held things are in the new units from then on, and held things are
made `factor` times larger so that they keep their size against the
scene. Hold anything that has a place: a place on a part made larger
about where it joins another would be off by `factor - 1` times the
distance from the origin to where they join, and the page is not told
where that is. Any other length the page keeps in world units is the
page's to multiply, every time:

<!-- compiled in sdk/src/contract/skill.ts -->
```js
// A length the page keeps in the world's units, other than what is held.
let orbit = 0.5;
session.onRescale((factor) => {
  orbit *= factor; // held things are carried over by the session
});
const sizes = session.units === 'metres' ? 'real sizes' : 'sizes roughly right';
```

A page that wants sizes before the person has moved the phone side to
side (held still or turned on the spot, the phone is never measured) can
say how high it is held above the floor, as an option or as the session
runs. Once the engine has found the floor (which takes a step or so: a
surface is mapped only while the phone travels), its world is made larger or
smaller so that where the phone started lies that high above it, and
`onRescale` is called; again for another floor (the real one, where a table
top was taken for it first) or another height. `units` stays `'assumed'`:
such sizes are as right as the height (a phone held at 1.4 m taken for 1.2
makes everything a seventh small), and the measure from the motion replaces
them. Not tried on a phone.

<!-- compiled in sdk/src/contract/skill.ts -->
```js
// How high the phone is held above the floor, in metres: on the engine,
// once it has found the floor, sizes go by it until they are measured.
session.phoneHeight = 1.4;
const roughly = session.scaleFrom !== 'metres'; // 'height' or 'scene'
```

A thing meant to be shown at its real size can only be on WebXR, or on the
engine once `units` is `'metres'`; until then, size it by how far away it
is placed (`hit.distance`), or by the height, and say that sizes are
approximate. Coaching
with `metres: true` asks for the motion. The measure has been checked on
recordings from an iPhone and in simulation, and three times against
something of known size, live on an iPhone, as it was worked out before
version 0.7.0: 6 to 7% short, then 11 to 13% long. Since then (2026-12-25)
the accelerometer holds the size all the time: 2 to 7% long on replays of
two iPhone recordings with a printed code of known size, not yet tried live
on a phone. A phone that hands the page few sensor readings never measures.

## Moving, turning and sizing with the fingers

`new Gestures(session, options)` (exported beside the session) hands what
was placed to the person's fingers: one finger on it drags it over what it
stands on (where the finger is, on the same kind of surface; failing that,
the plane it stood on, continued; over places found a little higher or
lower than its own plane it slides on along that plane, and onto a table
top it steps up), two fingers anywhere on the view turn it
about up, and a pinch makes it smaller or larger about its origin, which
should be its base. In the made-up room a mouse drag that starts on it
moves it (elsewhere it still turns the view), Shift and a drag turns it,
and the wheel over it sizes it. It is let go while fingers have it and held
again where they leave it (a new anchor on the engine, the browser's own on
WebXR).

<!-- compiled in sdk/src/contract/skill.ts -->
```js
// One finger drags what was placed over level ground, two turn it, and a
// pinch makes it larger or smaller about its base, stopping at its real
// size on the way (a mouse does the same in the made-up room).
const gestures = new Gestures(session, { on: 'level' });
gestures.take(chair); // once it stands where it should, at its real size
gestures.onGesture(({ share, caught, sizeFrom }) => {
  const of = sizeFrom === 'guess' ? 'its guessed size' : 'its real size';
  sizeLabel.textContent = caught ? 'Real size' : `${Math.round(share * 100)}% of ${of}`;
});
realSizeButton.addEventListener('click', () => gestures.setShare(1));
```

- **Sizes are shares of the thing's real size** (`gestures.share`, 1 its
  real size). They are real where `sizeFrom` is `'metres'` (the browser's
  AR, the made-up room, the engine once it has measured distances) or
  `'height'` (the engine sized by `phoneHeight`); before that, on the
  engine, `'guess'`: say so. A pinch that passes real size stops there for
  7% more of the fingers' travel either way (`caught`), and goes no smaller
  than a tenth or larger than ten times (`least`, `most`). `setShare(1)`
  puts it back. The share chosen is kept when the engine sizes its world
  again (`onRescale`): leave the thing's scale to the session and the
  helper.
- **A page that listens for drags itself** (`pointermove` on the stage) sets
  `touch-action: none` on the stage in its styles, as the helper does for
  its own: without it a phone's browser takes the drag for a scroll after a
  few pixels and cancels it (`pointercancel`). A mouse never shows this.
- **Give buttons for what two fingers do** (WCAG 2.1's 2.5.1, level A:
  what takes two fingers must also be possible with one pointer and no
  path). `gestures.sizeBy(1.25)` and `sizeBy(1 / 1.25)` make it a step
  larger or smaller, stopping at its real size on the way as a pinch does;
  `gestures.turnBy(15)` and `turnBy(-15)` turn it anticlockwise or
  clockwise as seen, and hold it again as it now is. Name each button for
  screen readers (`aria-label`), show them only while there is something
  to act on, and say its size in a status (`role="status"`) written only
  when it changes. For a drag, a Move button that takes it up and placing it
  again is the way without one: keep the share chosen (`gestures.share`)
  and `setShare` it after `take`.
- **Taps stay taps.** A press that moves under 6 px and lifts within half a
  second is still `onSelect` where the back end has one (the browser's AR,
  the made-up room; the engine has none); a drag or a pinch never is.
- **The page's own controls are left alone**: buttons, links, fields and
  anything marked `data-xr-ui`. Keep panels out of where the thing stands.
- On WebXR the fingers reach the page only where the browser shows it over
  its AR view (`can.overlay`); on a headset there is no such page, and only
  `onSelect` arrives (and presses on an `XRPanel`).
- `on: 'upright'` is for something hung on a wall (its +Z out of the wall):
  dragged over walls, turned about the wall's normal. `realScale` is the
  thing's scale at its real size where it is not 1.

None of it has been tried on a phone: QUAR's tests drive it in the made-up
room, with pointer events made in the page, and with the buttons pressed
by the keyboard and by clicks.

## Photos and video

Made with `capture: true`:

<!-- compiled in sdk/src/contract/skill.ts -->
```js
const session = await ARSession.create({ renderer, scene, camera, stage, engine: loadEngine, capture: true });
```

<!-- compiled in sdk/src/contract/skill.ts -->
```js
// After session.start(): what the back end can do is known for certain then.
shutter.hidden = !session.can.photo;
recordButton.hidden = !session.can.video;

shutter.addEventListener('click', async () => {
  const photo = await session.photo(); // a JPEG of the view as the person sees it
  const file = new File([photo], 'ar-photo.jpg', { type: photo.type });
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
  else Object.assign(document.createElement('a'), { href: URL.createObjectURL(photo), download: file.name }).click();
});

recordButton.addEventListener('click', async () => {
  if (!session.recording) {
    session.record(); // until it is stopped, or the session ends
    return;
  }
  const video = await session.recording.stop(); // MP4 where the browser can make it, else WebM
  const file = new File([video], video.type.includes('mp4') ? 'ar-video.mp4' : 'ar-video.webm', { type: video.type });
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
  else Object.assign(document.createElement('a'), { href: URL.createObjectURL(video), download: file.name }).click();
});
```

A photo is the camera's picture with the scene over it, the page's own
elements left out, taken from the next frame drawn (`photo({ type,
quality, longest })`, JPEG at most 1920 px along its longer side unless
asked). A recording takes frames as they are drawn (`record({ longest,
frameRate, bitsPerSecond, type })`, at most 1280 px and 30 frames a
second); one at a time, and ending the session stops it.

- On the engine `can.photo` is always true, and `can.video` where the
  browser can record a canvas.
- On WebXR the browser keeps its camera picture from the page unless it
  grants camera access, which `capture: true` asks for. Where it is refused
  `can.photo` and `can.video` are false, and `photo()` rejects with a
  sentence that says why: hide the buttons rather than offer them.
- Tried on one Android phone on WebXR (a photo the right way up, a video
  that played); on the engine only in a desktop browser's tests.

## The camera's picture: QR codes and pictures

With `cameraPicture: 'wanted'` or `'needed'`, `session.cameraPicture()`
(from `onFrame`) gives the picture of the frame being drawn with what it
takes to place what is found in it: `{ data, width, height, fx, fy, cx, cy,
position, rotation, orientationKnown, readMs }`, RGBA rows from the top,
the focal length and middle in its own pixels, and where the camera was.
The engine's detectors read it (`QrDetectorHandle`,
`ImageTargetDetectorHandle`), on both back ends, so the page loads the
engine itself for them:

<!-- compiled in sdk/src/contract/skill.ts -->
```js
const session = await ARSession.create({ renderer, scene, camera, stage, engine: loadEngine, cameraPicture: 'needed' });
const engine = await loadEngine(); // the detector is the engine's, on both back ends
const detector = new engine.QrDetectorHandle();
detector.set_qr_size(0.05); // the code is printed 5 cm across

session.onFrame(({ tracked }) => {
  const picture = tracked ? session.cameraPicture() : null;
  if (!picture) return;
  detector.set_intrinsics(picture.fx, picture.fy, picture.cx, picture.cy);
  for (const code of detector.detect(picture.data, picture.width, picture.height) ?? []) {
    if (!code.decoded || !code.has_pose) continue; // code.text is what it says
    // The code as the camera sees it, in metres: the engine's camera axes
    // (Y down, Z ahead) turned to a Three.js camera's, then into the world.
    const seen = new THREE.Vector3(code.pose_tx, -code.pose_ty, -code.pose_tz);
    seen.applyQuaternion(new THREE.Quaternion().fromArray(picture.rotation));
    marker.position.fromArray(picture.position).add(seen);
    break;
  }
});
```

`loadEngine` here is the same loader the session is given
(`async () => { const engine = await import('./quar/pkg/quar_engine.js'); await engine.default(); return engine; }`).

This is a sketch of the reading. For a page, start from the QR tutorial's
page (`get-quar.mjs --page qr-code`), which does what the sketch leaves
out, with two helpers the session's bundle exports:

- `TargetAnchor` places a code (or a picture) of known size in the world.
  The code's pose is in metres, and the engine's world is in its own units
  until `units` is `'metres'`, so on the engine the anchor measures how
  many units make a metre from two sightings of the code a few centimetres
  apart, and guesses until then.
- `PictureWay` says which way up to look at the picture. On WebXR the
  browser does not say: until the session has learned it from how the
  picture moves as the phone turns, `orientationKnown` is false.
  `PictureWay` tries both ways until a code reads, and remembers the way on
  the device (`turnedOver(picture)` gives the other way by hand).

The page also holds the thing where the code was last seen once it goes
out of view, and forgets the sightings when the world starts afresh or is
levelled.

Things to know:

- On WebXR the picture comes only where the browser grants camera access
  (`can.cameraPicture`), and reading it costs a few milliseconds a frame:
  the tutorial's page reads it ten times a second there.
- On the engine the picture is read only while the page keeps asking for it
  (within the last 1.5 s): the first `cameraPicture()` after a pause gives
  null, and the next frame tracked has one.
- QR codes of versions 1 to 6 are read. Image targets
  (`ImageTargetDetectorHandle.add_template(id, rgba, width, height,
  widthInMetres)`, then `track(...)` each picture) want the picture
  registered at about the frame's size; a label round a bottle or a cup is
  `add_curved_template`. The picture tutorial's page (`--page picture`) does
  both; the engine's declarations say the rest.

## Light

<!-- compiled in sdk/src/contract/skill.ts -->
```js
const probe = new THREE.LightProbe();
scene.add(probe);
session.onFrame(() => {
  const light = session.light; // WebXR, where the browser estimates it; null on the engine
  if (light?.harmonics) probe.sh.fromArray(light.harmonics);
});
```

`light` also has `direction` (towards the strongest light, or null) and
`intensity` (linear RGB), all in the session's world (the harmonics too,
turned there from the browser's probe). The engine and the made-up room
give no estimate: keep the page's own lights for them. The tutorial page
`looking-real` (`--page looking-real`) does both: a soft room
(`RoomEnvironment`) and the page's own light, then the room's eased in
where it comes, its main light kept 30 degrees above the floor so that
the shadow stays on it, and the shadow as dark as that light's share of
the floor's light.

## The engine's readings

`session.details` is null on WebXR. On the engine it says what a readout or
a bug report needs: `points` followed, `engineMs` a frame, `fps`, `gyro`
(the gyroscope's status in words), `sensorRate` (how often its readings
come, and the longest gap), `mapPoints`, `scale` (how far the typical point
of the scene is, in the world's units), `units`, `metresWaitingFor`,
`metresProgress`, `metresPerUnit` (metres per unit by the accelerometer so
far, null before any), `thread` (`'page'` or `'worker'`), `frameWay`,
`frameSize` and `videoSize` (the tracker's frames and the camera's
picture), and `backdrop` (`'frame'`, the picture drawn in step with the scene, or
`'video'`).

<!-- compiled in sdk/src/contract/skill.ts -->
```js
session.onFrame(({ tracked }) => {
  const details = session.details; // the engine's readings; null on WebXR
  if (!tracked || !details) return;
  readings.textContent = `${details.points} points, ${details.engineMs.toFixed(1)} ms, gyroscope: ${details.gyro}`;
});
```

## A page that runs its own loop

A framework that drives the loop itself (A-Frame does, through its
components) makes the session with `loop: 'page'`; the session then never
touches `renderer.setAnimationLoop` or draws. Each frame the page calls
`session.beforeDraw(time, xrFrame)` before it draws (false while the
session takes no part in the frame) and `session.afterDraw(time)` after
(photos and recordings are taken there). `poseTarget` is the object the
session moves, where that is not the camera itself (A-Frame's camera
entity). Three.js pages leave all three alone.

## Errors

`start()` rejects with an `ARSessionError` whose `message` is written for
the person holding the phone (allow the camera, open the page over https,
the browser's AR was refused, ...): show it as it is. `cause` holds what
went wrong underneath. Errors after the start arrive at `onError`.
