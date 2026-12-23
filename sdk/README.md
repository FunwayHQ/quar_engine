# QUAR SDK

TypeScript for AR on the web with the [QUAR Engine](../README.md). At the
top is one AR session, written once and run by whichever back end the phone
has:

- **The engine**: this project's Rust core, compiled to WebAssembly and
  given the camera and the phone's motion sensors. It runs on an iPhone, and
  anywhere the browser has no AR of its own.
- **WebXR**: the browser's own AR (`immersive-ar`). Chrome and Samsung
  Internet offer it on Android phones with Google's ARCore, and headset
  browsers do too.

Both back ends report one world (Y up along gravity, the origin where the
phone was at the start). They give the same kinds of floors, table tops and
walls and the same hit tests, and both keep what is placed where it was put.
Below the session are the engine's own wrappers: the 6DoF tracker, the
motion sensors, light estimation and the worker. For React, `quar-engine/react`
runs the session in React Three Fiber's `<Canvas>` (below).

The package is **`quar-engine`**, and it is **not on npm yet**. Packed
(`npm pack`, below), it carries the engine as well: `quar-engine/load` loads
it, and makes the worker its tracker runs in. Until it is on npm, a project
installs it from a folder or from the packed file:

```bash
npm install ./quar-engine            # a folder (the React tutorial's zip has one)
npm install ./quar-engine-0.6.0.tgz  # the packed file
```

On the [project site](https://engine.quar.pro/), the demos
that place things (the AR cube, hit testing, the wall, the toy rocket, the
QR anchor, the image target, and in A-Frame the shapes and the toy ship) run
on this session, through a bundle of it (`docs/assets/quar-sdk.js`).
The demos that show the engine's insides take their camera, frame and sensor
code from the same bundle.

## Building

```bash
# The engine: writes quar_engine.js and quar_engine_bg.wasm
wasm-pack build --target web --release --out-dir pkg

# The SDK: writes dist/quar-sdk.esm.js, dist/quar-sdk.cjs and dist/quar-sdk.d.ts,
# and the React layer, dist/quar-react.js and dist/quar-react.d.ts
cd sdk
npm install
npm run build

# The package, quar-engine-0.6.0.tgz: the build, the engine (from ../docs/pkg,
# copied into engine/ first) and the licence
npm pack

# What the site loads: the session alone (docs/assets/quar-sdk.js), the React
# demos and the React tutorial's page, and the package's own files for the
# React tutorial's zip (docs/assets/quar-engine/)
npm run build:site
```

Checks: `npm test` (Jest), `npm run typecheck`, `npm run lint`.

- The type check includes `src/contract/`. It holds the SDK's idea of the
  engine's interface against the declarations that the engine build writes
  (`docs/pkg/quar_engine.d.ts`), and it compiles the examples in this file.
- The WebXR back end is type-checked against the standard's own declarations
  (`@types/webxr`).
- The session runs in the site's tests (`tests/site`) on both back ends. The
  engine back end gets a camera in a made-up room. The WebXR back end gets
  IWER, Meta's emulator of the WebXR interface, as a phone standing in a
  furnished office.

## The AR session

```typescript
import * as THREE from 'three';
import { ARSession, SurfaceOutlines, preferenceFromAddress } from 'quar-engine';

// The AR view: the renderer's canvas and the page's own buttons are in it.
const stage = document.getElementById('stage')!;
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);

// Before the tap: everything that does not need one.
const session = await ARSession.create({
  renderer, scene, camera, stage,
  // Loaded only if the engine runs: the browser's own AR does not need it.
  engine: async () => {
    const engine = await import('./pkg/quar_engine.js');
    await engine.default();
    return engine;
  },
  prefer: preferenceFromAddress(), // ?tracking=engine runs the engine on any phone
});

const outlines = new SurfaceOutlines(THREE); // floors and table tops green, walls amber
scene.add(outlines.group);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.1, 32), new THREE.MeshBasicMaterial());
scene.add(ring);

session.onFrame(({ tracked }) => {
  if (!tracked) return; // nothing new since the last frame drawn
  outlines.update(session.surfaces);
  const hit = session.hitTest(); // the middle of the screen
  ring.visible = hit !== null;
  if (hit) {
    ring.position.fromArray(hit.position);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3().fromArray(hit.normal));
  }
});

// From a tap: the browser grants AR, the camera and the motion sensors only inside one.
startButton.onclick = () => session.start();

// To leave a thing where the ring is: put it there, then hold it.
placeButton.onclick = () => {
  const marker = new THREE.Mesh(geometry, material);
  marker.position.copy(ring.position);
  scene.add(marker);
  session.hold(marker); // kept in place while the back end puts its world right
};

session.onEnd(() => {
  // The person left the browser's AR view, or the page called session.end().
});
```

The session runs the frame loop and draws the scene itself
(`renderer.setAnimationLoop`, `renderer.render`), because WebXR insists on
running the loop. A page does its per-frame work in `onFrame`. Where
something else runs the loop (A-Frame, below), the session is made with
`loop: 'page'`, and the page calls `beforeDraw(time, xrFrame)` before it
draws each frame and `afterDraw(time)` after. The session puts the phone's
pose on `camera`, or on `poseTarget` where that is given: an object that
holds the camera, which then stands at its origin (A-Frame's camera entity,
on which A-Frame's own Three.js puts the browser's AR pose).

| Member | What it is |
|---|---|
| `ARSession.create(options)` | A session on the back end the phone offers; nothing starts until `start()`. `renderer` has to be made with `alpha: true` and its canvas put in `stage`. `stage` is the element the AR view fills: on the engine the camera picture goes in it behind everything else, and on WebXR it is shown over the browser's AR view where the browser can do that. `engine` is the engine's module, or a function that loads it (called only if the engine runs). `prefer` is `auto` (the default), `engine`, `webxr`, `preview` (a made-up room at a desk, below) or `vr` (the same room all round, in a headset's VR view, below). For the engine there are also `fieldOfView` (the lens, in degrees along the longer side: the one set on this device with `setCameraFieldOfView`, or 70), `processingSize` (640), `cameraSize` (the longer side of the picture asked of the camera, 1280 at 16:9: smaller is cheaper to read on a slow phone, and softer to look at), `engineWorker` (a worker script that runs the tracker off the page's main thread, below), `engineThread` (`auto`, `page` or `worker`) and `phoneHeight` (how high the phone is held above the floor, in metres, which sizes the engine's world once it has found the floor: below). A page that reads the camera's picture says so with `cameraPicture`: `wanted`, or `needed` (on `auto`, where the browser's AR will not hand its picture over, the engine runs instead); `pictureSize` is its longer side (960). A page that takes photos or video says so with `capture: true` (on WebXR that asks for the camera's picture too, which the browser may refuse: see below). |
| `ARSession.supportsWebXR()`, `ARSession.supportsVR()`, `preferenceFromAddress()`, `threadFromAddress()` | Whether the browser has AR of its own, and whether it has a VR view (ask before the tap, to say what will run); the back end a page's address asks for (`?tracking=engine`, `?tracking=webxr`, `?tracking=preview` or `?tracking=vr`); where it asks the engine's tracker to run (`?thread=page` or `?thread=worker`). |
| `start()`, `end()`, `running` | Start, from a tap; stop. `end()` while it is still starting stops it as soon as the browser has granted it, and `start()` rejects; so it does where the person closes the AR view before it has opened. On `auto`, if the browser's AR does not start (refused, or not there after all), the engine runs instead. |
| `backend`, `units`, `can` | `engine`, `webxr`, `preview` (the made-up room, below) or `vr` (that room in VR, below); `metres` (WebXR, and the engine once it has measured distances from the phone's motion) or `assumed` (the engine's own units until then, below); what this back end offers: `{ surfaces, anchors, light, cameraPicture, overlay, worldSpace, photo, video, meshes, roomSetup, keep }` (`worldSpace`: a headset, where nothing of the page is over the view; `meshes`, `roomSetup` and `keep`: a headset's own room, below). |
| `scaleFrom`, `phoneHeight` | What sizes go by: `metres`; `height` (the engine, sized by the floor it found and `phoneHeight`); or `scene` (the engine's own units, the typical point of the scene 1.5 away). `phoneHeight` is the height the page gave, or null; set it as the session runs (a positive number, else the height is left aside) and the engine's world is sized again with the next frame in which the floor is found. |
| `tracking`, `levelled`, `up` | `starting`, `tracking`, `limited` or `lost`; whether the world's up is gravity's yet; up in the session's world. |
| `turnRate` | How fast the phone has turned over the last fifth of a second, in degrees a second, or null where that is not known: on the engine by the gyroscope (else by the turn between poses), on the browser's AR by the turn between its poses (each measured over a tenth of a second at least: a phone's AR can hand over one pose in two frames running), never in the desktop preview. From 3 degrees for each frame the engine tracks a second (`trackingRate`, `tooFastFor`), at most 90 degrees a second (`TOO_FAST_DEG_PER_S`), and on the browser's AR from 90, the picture moves too far between frames, or is smeared too much, to be followed, and coaching asks the person to slow down (below). |
| `trackingRate` | On the engine, how many frames a second its tracker keeps up with lately (`FrameRate`: the frames tracked, counted over about a second and a half), or null until frames covering a second have been tracked; null on the browser's AR and in the desktop preview. `details.fps` is the same count over the last half second. |
| `onFrame(callback)` | Called once per frame drawn, before it is drawn, with `{ time, delta, tracked }`. `tracked` is false for a frame with nothing new: the engine tracks the camera's frames (30 a second, as a rule) while the page draws at the screen's rate. |
| `hitTest(x?, y?)` | What the line of sight through a point of the stage (0 to 1 across it; the middle where only one is given) lands on: `{ position, normal, upright, distance, kind, surface, points }`, or null. Without arguments, where the person aims: the middle of the view on a phone, the ray of a controller or hand on a headset (below). `kind` is `surface` (a surface found), or on the engine `points` (mapped points that lie level together but are no surface yet) or `beyond` (a floor or a wall continued past what is mapped of it). |
| `lineOfSight(x, y)`, `seenAt(position)`, `stage` | The line of sight through a point of the stage (`{ origin, direction }` in the session's world), and where a point of the world is seen on the stage (`[x, y]`, 0 to 1 across and down; null behind the camera): both from where the camera is drawn from in this frame, answered at once on every back end, null before the session runs. `stage` is the element the AR view fills. |
| `pointer()` | On a headset, the ray of the controller or hand the person aims with: `{ id, origin, direction, hand }` in the session's world (`hand` is `left`, `right` or `none`; `id` a number that stays the source's). Null on a phone and on the engine. `pointers()` gives every one, and a gaze-and-pinch while it lasts. |
| `takePresses(taker)`, `metAlong(ray)` | For something drawn in the view that takes presses itself, as `XRPanel` and `Gestures` do: a press is offered first to the taker its ray meets nearest (`meets(ray)`), then to the rest, the latest given first; one its `pressStart(ray)` takes is its own until `pressEnd`, and never `onSelect`; `meets(ray)`, how far along a ray it is met, stops `PointerRay` there and keeps `hitTest()` where it last aimed in the room. Returns a function that stops it. |
| `surfaces`, `floor` | The floors, table tops and walls found: `{ id, upright, floor, centre, normal, outline, area, changed, label }`. `outline` is the corners in order, flat. `changed` is another number whenever the outline is: redraw by it. `label` is what the browser takes the surface for (`floor`, `wall`, `table`, ...), where it says. |
| `hold(object)`, `release(object)`, `releaseAll()`, `holds(object)`, `held` | Keep an object of the scene where it is now, while the back end puts its world right (on the engine's anchors, or the browser's). The object's own position and turn are taken for its place, so it has to sit in the scene itself. When the engine puts its world in metres, a held object is made larger or smaller with it, so it keeps its size against the scene. `held` lists what is held. |
| `located(object)` | Whether the back end knows where a held object is against what the camera sees now. On the engine it does not while the tracker stands on a part of its map that it has not tied to the object's (after a swing that smeared the picture): the object is drawn at a best guess until its surroundings are seen again. |
| `light` | The light in the room, where the browser estimates it: `{ direction, intensity, harmonics }`. Null on the engine. |
| `details` | The engine's readings for a readout: points followed, milliseconds per frame, frames per second, the gyroscope's status in words and how often its readings come (`sensorRate`), mapped points, the scene distance (`scale`), the measure of distances (`units`, `metresWaitingFor`: `motion`, `readings`, `times`, `tracking` or nothing while it measures; `metresProgress`, 0 to 1; `metresPerUnit`, metres per unit by the accelerometer so far on the part of the map the camera is on, null before any; `metresMeasuredAgain`, how many times a part of the map was measured again since), where the tracker runs (`thread`: `page` or `worker`), the sizes of the tracker's frames and of the camera's picture (`frameSize`, `videoSize`), how the camera's picture is shown (`backdrop`: `frame`, drawn in step with the scene, or `video`, below), and the tracker itself where it runs on the page (null in a worker). Null on WebXR. |
| `cameraPicture()` | The camera's picture of the frame being drawn, to look for QR codes or pictures in (below): `{ data, width, height, fx, fy, cx, cy, position, rotation, orientationKnown, readMs }`. Null where the page did not ask for pictures, the browser does not hand them over (`can.cameraPicture`), or none came with this frame. |
| `cameraFrame()` | The camera's new frame in the frame being drawn, for a module that looks at it (the hands): `{ image, width, height, fx, fy, cx, cy, position, rotation, time }`. On the engine, the camera's video, every camera frame: with the tracker on the page, the frame drawn behind the scene; with the tracker in a worker, the picture drawn behind the scene may be a frame or two older; on the browser's AR, the camera's picture once its way up is known (it needs `cameraPicture`); null in the desktop preview and in the frames in between. |
| `photo(options?)`, `record(options?)`, `recording` | A photo of the AR view, or a recording of it (below). |
| `beforeDraw(time, xrFrame?)`, `afterDraw(time)` | For a page that runs the frame loop itself (`loop: 'page'`): before the scene is drawn (the camera and what is held are put where they are, and `onFrame` is called; false while the session takes no part in the frame), and after (photos and recordings). On WebXR, `xrFrame` is the browser's frame. |
| `onEnd`, `onReset`, `onSelect`, `onError` | The session ended; the world started afresh (engine: the phone was turned between portrait and landscape, and nothing is held any more); the person tapped the AR view where the page is not shown over it; an error stopped the session. Each returns a function that removes the callback. |
| `onRescale(callback)` | The engine has measured distances and made its world larger or smaller about its origin to put it in metres: `callback(factor)`, before that frame's `onFrame`. It goes on measuring, and calls back again whenever the part of its map the camera is on has clearly come away from metres (only that part is made larger or smaller then, with the camera and what is held on it, about the place where the camera came onto it from another part where it did so without a break, so that the two stay joined; `details.metresMeasuredAgain` counts these). Before it measures, where the page gave `phoneHeight`, it calls back when its world is sized by the floor it found, and again for another floor or another height. The camera, surfaces, hit tests and held objects are in the new units from then on; anything else the page keeps in the world's units (a distance, a path, an object not held) should be multiplied by `factor` too, each time. That is right for a length; a place on a part made larger about where it joins another (the callback is not told where) comes out off by `factor - 1` times the distance from the origin to where they join, so hold what has a place. |

### Moving, turning and sizing with the fingers

`Gestures` lets the person move, turn and size what the page has placed,
with the fingers on a phone, with the mouse in the made-up room, and with a
controller's trigger on a headset:

```typescript
import { Gestures } from 'quar-engine';

const gestures = new Gestures(session); // things that stand on floors and tables
gestures.onGesture(({ phase, share, caught, sizeFrom }) => {
  if (phase === 'end') return;
  const size = caught ? 'Real size' : `${Math.round(share * 100)}% of real size`;
  sizeLabel.textContent = sizeFrom === 'guess' ? `${size}, a guess` : size;
});

placeButton.onclick = () => {
  const hit = session.hitTest();
  if (!hit) return;
  chair.position.fromArray(hit.position); // its origin at its base
  scene.add(chair);
  session.hold(chair);
  gestures.take(chair); // from now on the fingers move, turn and size it
};
realSizeButton.onclick = () => gestures.setShare(1);
// The same without a pinch or a twist, a press at a time (WCAG 2.5.1).
largerButton.onclick = () => gestures.sizeBy(1.25);
turnLeftButton.onclick = () => gestures.turnBy(15);
```

- **One finger on the thing** drags it along what it stands on: the
  session's hit test where the finger is, on the same kind of surface
  (level for a thing that stands; with `on: 'upright'`, a wall for a thing
  hung on one, which is turned to face out of the next wall it is dragged
  onto). Where the hit test says nothing, a surface found there; failing
  both, the plane it stood on, continued. A thing that stands slides on
  along its own plane over places found no more than a tenth of their
  distance above or below it (what the engine finds level lies a little
  off the floor it belongs to), and steps onto a table top.
  A press within 24 px of the thing (`GRAB_MARGIN_PX`) takes it.
- **Two fingers anywhere on the view** turn it about up (about the wall's
  normal for a thing hung), clockwise on the screen clockwise as seen, and
  pinched make it smaller or larger about its origin, which should be its
  base (its back, for a thing hung). They turn it only once they have
  turned 5 degrees, and size it only once they have come 4% nearer or
  further apart, so that a pinch does not turn it nor a twist size it.
- **A controller's trigger held on the thing** (a headset) drags it as a
  finger does: where the controller's ray lands, the base kept where it was
  from where the ray first met the plane it stands on, until the trigger is
  let go. The ray takes it within a degree and a half of its box at its
  distance (`GRAB_MARGIN_DEG`), and not from inside it (a person standing
  in a virtual armchair points past it). Turning and sizing are the
  buttons' there. Tried only on IWER's emulated Meta Quest 3.
- **With a mouse** (the made-up room, `prefer: 'preview'`): a drag that
  starts on the thing moves it, and one that starts elsewhere still turns
  the view; Shift and a drag on the thing turns it (a drag across the whole
  view is a whole turn); the wheel over it, or a trackpad's pinch anywhere
  on the view, sizes it.
- **Sizes are shares of its real size** (`share`, 1 at real size).
  `realScale` is the thing's scale at its real size (1 unless given). Where
  the session knows sizes (`scaleFrom` is `metres`, or on the engine
  `height`: by how high the phone is held), that is its real size; before
  that, on the engine, `sizeFrom` is `guess`, and the share is of the size
  it was placed at (`guessScale`, unless given the scale it had when it was
  taken). A pinch that passes real size stops there until the fingers have
  gone 7% further (`SIZE_CATCH`), and `setShare(1)` puts it back. It goes no
  smaller than a tenth of its real size and no larger than ten times
  (`SIZE_LEAST`, `SIZE_MOST`; `least` and `most` to change them): smaller,
  most things are smaller than a fingertip at arm's length; larger, larger
  than a room. The share chosen outlives a change of the world's units
  (`onRescale`): pinched to half its guessed size before the engine knew
  sizes, it is half its real size afterwards.
- **Buttons for what two fingers do**, for anyone who cannot pinch or
  twist (WCAG 2.1's 2.5.1 asks that what two fingers do can be done with
  one pointer and no path): `sizeBy(ratio)` makes it as many times larger
  about its origin, within the limits, and a step that would pass its real
  size stops there, as a pinch does; `turnBy(degrees)` turns it about up
  (about the wall's normal for a thing hung), anticlockwise as seen for a
  positive angle, and holds it again as it now is. Both end what fingers
  were doing. To move it without a drag, a page takes it up (`drop`,
  `release`) and places it again where the person points.
- **A tap stays a tap.** A press that moves less than 6 px and lifts within
  half a second is `onSelect` as before, on the thing or off it, where the
  back end has a select (the browser's AR and the made-up room; the engine
  has none). A press that
  became a drag or a pinch never is, on any back end: the browser's AR also
  makes a select of a touch on the page shown over its view, and the
  session drops the one that ends a gesture (or comes within 0.4 s of its
  end, `GESTURE_QUIET_MS`).
- **The page's own controls are left alone** (buttons, links, fields,
  `[data-xr-ui]`), and so is the thing once `drop()` is called.
- **What is moved stays held**: let go while the fingers move or turn it,
  and held again where it is left (a new anchor on the engine, the
  browser's own on WebXR).

`onGesture` is told when a gesture starts, each time it changes the thing
and when it ends: `{ phase, kind, object, share, caught, sizeFrom, along }`,
`kind` being `move`, `pinch` (two fingers), `turn` (Shift and a drag,
`turnBy`) or `size` (the wheel, `setShare`, `sizeBy`), and `along` saying
for a move whether its
new place was found on a surface (`surface`) or on the plane it stood on
(`plane`). `active` is the gesture in progress, `object` what was taken,
`measure()` measures it again after its model was changed (it is measured
when taken), and `detach()` stops the helper. Make one for each session;
it takes one thing at a time (`take` lets go of the one before, which stays
where it is). The fingers and the buttons have been tried on an iPhone, on
the engine; not on Android, and the trigger on no real headset.

### Coaching

`Coaching` says what the person holding the phone should do next, from how
the session stands: one piece of advice at a time, the most pressing first.

```typescript
import { Coaching } from 'quar-engine';

// A page that stands things on floors and tables, at their real size.
const coaching = new Coaching(session, { surfaces: 'level', metres: true });
session.onFrame(() => {
  const advice = coaching.update();
  hint.hidden = !advice;
  if (advice) hint.textContent = advice.words; // advice.topic, advice.progress
});
```

| Topic | When | Usual words |
|---|---|---|
| `tooFast` | The phone has turned for a fifth of a second (`turnRate`) at 3 degrees or more for each frame the engine tracks a second (`trackingRate`: 90 degrees a second at 30 frames, 60 at 20, 45 at 15, at most 90), or on the browser's AR at 90 degrees a second or more | "Slow down: the phone is moving too fast to follow." |
| `detail` | The engine follows fewer than 40 points; the browser's AR knows only its turn (`limited`) | "Point the camera at something with more detail, in good light." |
| `slowly` | The browser's AR has no pose yet, or lost it | "Move the phone slowly to look around the room." |
| `lookBack` | Something held is not `located` | "Point the camera back at where you placed things." |
| `depth` | The engine has no map yet: one camera sees depth only once it has moved (off with `depth: false`) | "Move the phone a little to one side, keeping the same things in view." |
| `surfaces` | The page wants surfaces (`surfaces`: `level`, `upright` or `any`), the back end reports them, and none of that kind is found | "Point at the floor or a table, and move the phone a little to one side." (and the like for walls) |
| `room` | On a headset that reports its room, the session has run 4 s (`ROOM_EMPTY_AFTER_MS`) and the headset has reported nothing of it (`roomEmpty`): no room is set up. In place of `surfaces` there | "This headset has no room set up: set it up, and its floor, tables and walls are known." |
| `metres` | The page wants metres (`metres: true`), and the engine waits for the motion that measures them, or is measuring (`progress`, 0 to 1) | "Move the phone side to side for a few seconds to measure distances." |

Advice is shown once it has been wanted for a moment (`COACHING_SETTLE_MS`:
at once for `tooFast`, whose turn has already been kept to for a fifth of a
second; from 0.8 s for `lookBack` to 2.5 s for `surfaces`), and stays at
least 2 s, and until it has not been wanted for 0.7 s, unless other advice
has settled meanwhile. `words` puts the page's own sentence in place of a
topic's usual one, and `options` may be changed at any time (a page that no
longer needs a floor once its thing stands on one).
`adviceFor(coachingState(session), options)` gives the advice of the
moment, unsettled.

On a headset (`can.worldSpace`) there is no phone to speak of: `tooFast` is
never given (a head turns as fast as it likes, and the headset's own
tracking keeps up), and `detail`, `slowly`, `lookBack` and `surfaces` say
what to look at or point a controller at ("Point a controller at the floor
or a table."; `HEADSET_COACHING_WORDS` has the rest). Where the headset has
reported nothing of its room, `room` says so in place of `surfaces`. The
page's own `words` still come first.

Why 3 degrees a frame: at 70 degrees across a frame 640 pixels long, a turn
of 3 degrees moves the picture 24 pixels from one frame to the next, and the
engine's optical flow loses half the points it follows from about 18 to 20
pixels (with the gyroscope in use, it leads them from 25). At 30 frames a
second that is 90 degrees a second, which also smears the picture 12 pixels
within an exposure of a sixtieth of a second; the advice never waits for a
faster turn than that, however many frames are tracked. A phone whose
tracker keeps up with fewer frames gets the advice sooner: 60 degrees a
second at 20 frames, 45 at 15, 24 at 8. On ten recordings from an iPhone
and a Galaxy A51, a hand looking about never kept to more than 50 degrees a
second for a fifth of a second; on the A51's two, tracked at about 8.5
frames a second on the page, at most 28 and 19, against about 26 there: the
advice would have shown for a third of the first one's 8 seconds (twice,
kept 2 s each time), and never in the second. The swings of the arm that
smear the picture in the simulated rooms turn at 180 to 270. The browser's
own AR does not say how many frames it tracks: there the advice goes by 90
degrees a second. How either fares on a phone has not been seen yet.

A page that drives the engine itself, without the session, asks the same of
the gyroscope: `watchMotion()` gives the watcher, whose `turning()` is the
turn rate, a `FrameRate` counts the frames the page has the engine track,
and `SettledAdvice` settles the advice as `Coaching` does (`TurnMeter` takes
rates or orientations of the page's own). Without `framesPerSecond`, too
fast is 90 degrees a second:

```typescript
import { FrameRate, SettledAdvice, slowDownAdvice, watchMotion } from 'quar-engine';

const motion = await watchMotion(); // first thing in the tap's handler
const settled = new SettledAdvice();
const tracked = new FrameRate();
// With each frame the engine has tracked: tracked.add(performance.now());
function slowDown() {
  // Once a frame: the advice to slow down, or null.
  const now = performance.now();
  const framesPerSecond = tracked.perSecond();
  return settled.settle(slowDownAdvice(motion.turning(now), { framesPerSecond }), now);
}
```

### Photos and video

`photo()` puts the camera's picture and the scene together as they are
drawn, and `record()` does the same for each frame until it is stopped.

```typescript
const session = await ARSession.create({ renderer, scene, camera, stage, engine, capture: true });

shutter.onclick = async () => {
  const photo = await session.photo(); // a JPEG Blob, at most 1920 along its longer side
  preview.src = URL.createObjectURL(photo);
};

recordButton.onclick = async () => {
  if (!session.recording) {
    session.record(); // 30 frames a second, at most 1280 along the longer side
    return;
  }
  const video = await session.recording.stop(); // MP4 where the browser makes it, else WebM
  await navigator.share?.({ files: [new File([video], 'ar.mp4', { type: video.type })] });
};
```

A photo is taken from the next frame drawn, at the size the page draws at
(`longest`, 1920 unless given; `type` and `quality` as for
`canvas.toBlob`, JPEG at 0.92 unless given). A recording takes frames as
they are drawn, up to `frameRate` (30) a second, the first frame setting
its size (`longest`, 1280); `bitsPerSecond` (4 million) and `type` (the
first of `VIDEO_TYPES` the browser can make) go to `MediaRecorder`.
`recording.seconds` is how long it has run, and `stop()` gives the video.
One recording at a time; ending the session stops it, and its video can
still be had.

- **On the engine** the camera's video is drawn as the page shows it
  (scaled to cover) with the scene over it. `can.photo` is always true;
  `can.video` where the browser has `MediaRecorder` and
  `canvas.captureStream` (`canRecord()`).
- **On WebXR** the browser draws its camera picture itself and keeps it
  from the page unless it grants camera access, which `capture: true`
  asks for (an optional feature: the browser may ask the person, or
  refuse). Three.js is given the older single layer on the browser's AR,
  which Chrome's camera access was made for; `projectionLayers: true`
  lets it take a projection layer. (Tried on an Android phone, a Galaxy
  A51 in Chrome, on 2026-12-14: the photo came out the right way up and
  the video played.)
  Where it is granted, the picture is drawn at its own size (up to
  `longest`) and the scene drawn over it again from the same view; where
  it is not, `can.photo` and `can.video` are false and `photo()` says why.
  `learnCameraWayUp: false` leaves the picture unread until a photo is
  taken (the way up it comes is then not learned, and a photo may be
  upside down).
  The browser does not say which way up it hands its picture over. The
  session learns it from how the picture moves as the phone tilts (a
  second or two of looking about, once per device: it is kept), and until
  then takes it as WebGL draws, which may be upside down.

### Headsets

A headset's browser offers its own AR as an Android phone's does, and the
session runs on it the same way, with three differences:

- Three.js draws a view for each eye.
- People aim with a controller or a hand, not with the middle of the view.
  `hitTest()` without arguments follows the ray of the one last used: its
  trigger, or a pinch, makes it the one. `pointer()` gives that ray. The
  browser draws nothing along it for the page, so `PointerRay` does.
- Headset browsers show no page over the AR view (`can.overlay` is false;
  `can.worldSpace` is true). A trigger pull or a pinch is `onSelect`, as a
  tap on a phone's view is. `XRPanel` draws the page's own controls in the
  view instead (below).

```typescript
import { PointerRay } from 'quar-engine';

const ray = new PointerRay(THREE); // a thin line to where it lands
scene.add(ray.object);
session.onFrame(() => ray.update(session));
session.onSelect(() => {
  if (session.can.overlay) return; // a phone: the page's buttons do it
  const hit = session.hitTest(); // where the controller points
  if (hit) placeMarker(hit);
});
```

#### The page's controls in the view

`XRPanel` puts the page's own controls on a panel in the view: its buttons,
switches (`role="switch"` and checkboxes), choices (radios and selects),
sliders (`type="range"`), readings (a `dl`) and words, read from the
elements a selector names (`[data-xr-panel]` unless given) every 150 ms.
Pressed with a trigger or a pinch, it presses the page's own control (a
click; `input`, then `change` once let go, for a slider), so the page's
handlers run as they do for a tap; a press on the panel is never
`onSelect`. It stands 55 cm ahead of the eyes and 22 cm below them, and
comes round after them once they have turned 40 degrees away; its heading
has "Pin here", which leaves it where it is in the room, and "Fold". While
the pointer is on it, `hitTest()` keeps where it last aimed in the room, so
that a Place button on the panel places there, and `PointerRay` stops at
it. It shows only on a headset (`can.worldSpace`), while the session runs.

```typescript
import { XRPanel } from 'quar-engine';

const panel = new XRPanel(THREE, session, { from: '.hint, .actions, [data-xr-panel]' });
scene.add(panel.object);
```

A press goes to whatever its ray meets nearest, among the panel and
anything else that takes presses (`takePresses`), such as `Gestures`
holding a placed thing; one that meets none is `onSelect`.

#### The headset's own room

A Meta Quest knows the room it is in from its room setup: its walls, floor,
ceiling, tables and windows as flat surfaces with labels (`session.surfaces`,
`label`), and, where the browser offers `mesh-detection` (`can.meshes`), its
furniture as boxes with labels and the room's own mesh (`session.meshes()`:
each an `ARMesh`, `{ id, label, room, position, rotation, vertices,
indices, box, changed }`, `box` an `ARBox` of its middle, turn and size for
furniture). The session asks for both on every browser's AR, and only a
headset has given them so far.

`RoomOccluder` draws them into the depth only, first of all, so that a real
wall or couch hides what stands behind it: the room's own mesh where there
is one, else the furniture's boxes and the surfaces. Each corner is drawn a
little further from the eye than it is (`push`, 4 cm), so that something
standing on a table or against a wall is not cut by it. It draws nothing on
a phone, whose browser gives no such room. `ROOM_OCCLUDER_ORDER` is its
render order.

Where the headset has reported nothing of its room 4 s in, it has none set
up (`roomEmpty`, and the coaching topic `room`). `setUpRoom()`, from a
press, starts the headset's own room setup from the page
(`can.roomSetup`: a Quest's `initiateRoomCapture`, which its browser allows
once a session).

```typescript
import { RoomOccluder } from 'quar-engine';

const room = new RoomOccluder(THREE); // real things hide yours
scene.add(room.object);
session.onFrame(() => room.update(session));

setUpButton.onclick = () => session.setUpRoom();
session.onFrame(() => {
  setUpButton.hidden = !(session.can.roomSetup && session.roomEmpty);
});
```

#### Kept between visits

A Quest's browser keeps anchors beyond the session (`can.keep`), at most
eight for a site. `keep(object, name, data)` keeps a held thing under a
name of the page's, with what the page wants back with it (anything JSON
can write); held again later (moved, placed again), it is kept where it
then stands. On the next visit `keptThings()` lists what is kept for the
page (`{ name, data }`), and `bringBack(object, name)` holds the object on
its anchor: it is put where it stood once the browser finds the anchor
(`located`). `setKeptData` changes the data, and `forget(name)` lets the
anchor go. What is kept is written in `localStorage` under the page's path
(`keepAs` to share it between pages). At the limit, anchors the site kept
that no page wrote down are let go first. A thing kept in one room stays
written down while the page is opened in another.

```typescript
// Placed: kept for next time, with its colour.
session.hold(chair);
if (session.can.keep) session.keep(chair, 'chair', { colour: 'teal' });

// The next visit, once the session runs.
const kept = session.keptThings().find((thing) => thing.name === 'chair');
if (kept && (await session.bringBack(chair, 'chair'))) {
  chair.visible = false; // until the browser finds it in the room
  session.onFrame(() => {
    chair.visible = session.located(chair);
  });
}

// Moved away for good.
await session.forget('chair');
```

On a real headset, a Meta Quest 3, the hoop demo has been seen working by
eye (2026-12-19: the hoop hung and balls thrown with the trigger, the panel
pressed, its sounds heard); everything else only on IWER's Meta Quest 3,
with its controllers. Hands are taken the same way and have not been
tried. Pointers
that last only as long as a pinch (gaze and pinch, as on Apple Vision Pro)
press the panel while the pinch lasts; the middle of the view is the aim in
the room there, and a pinch elsewhere is still `onSelect`. That has been
tried only in the VR view below, on an emulated headset.

### At a desk: the made-up room

A page can be worked on without a phone. With `prefer: 'preview'` (or
`?tracking=preview` in the address, through `preferenceFromAddress`) the
session runs in a made-up room drawn behind the page instead of a camera's
picture: a floor 1.5 m below where the view begins, a table 75 cm high
ahead, walls 4.5 m ahead and 3 m to each side. Drag to look round; walk with
W, A, S, D or the arrow keys, Q and E to crouch and rise, Shift to hurry;
the mouse wheel steps forward and back. A click on the view is `onSelect`.

It reports as the browser's AR does: `backend` is `'preview'`, `units`
`'metres'`, and the floor, the table top and the walls are found as they
come into view, with labels. Hit tests land on them, what is held stays
put, and photos and video take the room with the scene over it. There is no
camera picture (a page with `cameraPicture: 'needed'` is refused), no light
estimate and no engine. `'auto'` never chooses it.

```typescript
const session = await ARSession.create({
  renderer, scene, camera, stage,
  prefer: 'preview', // or preferenceFromAddress(), with ?tracking=preview
});
```

It shows how a page behaves, not how tracking does: the room never loses
its place, needs no motion to find a surface, and is in metres from the
start. Try the page on a phone before trusting it.

### In VR: the made-up room all round

A headset whose browser has a VR view and no AR of its own (Apple Vision
Pro's Safari) can be in the same room: with `prefer: 'vr'` (or
`?tracking=vr`), and on `'auto'` by itself where the browser offers
`immersive-vr` and not `immersive-ar` and is WebKit's, the session asks for
`immersive-vr` and draws the made-up room all round, at its real size, in
both eyes; Three.js draws the scene over it. Walk about in it and look round
as in a real room. `backend` is `'vr'`, `units` `'metres'`, `can.worldSpace`
true (nothing of the page is shown over the view: the panel in the view
shows its controls, as on a headset in AR), and surfaces, hit tests and
held things go as in the preview. There is no camera picture (a page with
`cameraPicture: 'needed'` is refused; on `'auto'` or `'vr'` a VR view that
will not start falls back to the preview), no photos or video, no light
estimate and no room of the headset's own.

Where the browser aims by looking and pinching (`transient-pointer` input
sources), the ray of a pinch is `pointer()` while it lasts, marked
`transient` (a `PointerRay` hides it: it is where the eyes looked, not a
hand), `hitTest()` lands where the eyes looked as the fingers met, and a
pinch is `onSelect`, or a press for the panel or `Gestures` where its ray
meets them first. Between pinches, the aim is the middle of the view.
Controllers, where a headset has them, aim as on a headset in AR. Coaching
speaks of looking (`Look at the floor or a table.`) where nothing else
aims.

```typescript
const inVR = await ARSession.supportsVR(); // say "Start in VR" before the tap
const session = await ARSession.create({
  renderer, scene, camera, stage,
  prefer: 'vr', // or 'auto': VR by itself where the browser has no AR
});
```

It has been tried only on an emulated headset (IWER), never on a Vision Pro.

### A-Frame

A-Frame draws with Three.js, so the same session runs in an A-Frame scene,
through seven components (tried with A-Frame 1.8):

```html
<a-scene embedded quar-ar="capture: true" quar-pointer xr-mode-ui="enabled: false"
         device-orientation-permission-ui="enabled: false">
  <a-entity camera></a-entity>
  <a-entity quar-surfaces></a-entity>
  <a-entity quar-reticle>
    <a-ring radius-inner="0.08" radius-outer="0.1" rotation="-90 0 0"></a-ring>
  </a-entity>
</a-scene>
```

```typescript
import { registerAFrame, aframeSession, preferenceFromAddress } from 'quar-engine';

// At the top of a module script, before anything is awaited: A-Frame starts
// its scene once the page has loaded, and needs to know the components then.
registerAFrame(AFRAME, { engine: loadEngine, prefer: preferenceFromAddress() });

const sceneEl = document.querySelector('a-scene')!;
const session = await aframeSession(sceneEl); // made once A-Frame has started the scene
startButton.onclick = () => session.start(); // from a tap

placeButton.onclick = () => {
  const hit = session.hitTest();
  if (!hit) return;
  const box = document.createElement('a-box');
  box.setAttribute('position', hit.position.join(' '));
  box.setAttribute('quar-hold', ''); // kept where it is while the session runs
  sceneEl.appendChild(box);
};
```

| Component | On | What it does |
|---|---|---|
| `quar-ar` | `<a-scene>` | Makes the session from the scene's renderer, scene and camera, with `loop: 'page'`, and drives it from A-Frame's tick and tock. The camera's entity stands at the origin, without `look-controls` or `wasd-controls`, and the camera at the entity's origin: the session moves the entity, as A-Frame does in the browser's AR, so the camera's world position and direction are the phone's. A-Frame's own way into AR (`xr-mode-ui`) and its dialog for the motion sensors are switched off; switch them off on the scene too, as above, since A-Frame may show them before the component runs. The attributes `prefer`, `capture`, `cameraPicture` and `stage` (a selector; the scene's parent element unless given) come before the options given to `registerAFrame`. Emits `quar-ready` (`{ session }`) or `quar-error` (`{ error }`). |
| `quar-hold` | an entity that is a child of the scene | Held where it is while the session runs (`session.hold`), held again after the world starts afresh, and let go when the component is removed. `located` says whether the session knows where it is, as of this frame. To move it, remove the component, move it, and add it again. |
| `quar-reticle` | an entity | Put where the person aims (`session.hitTest()`: the middle of the view on a phone, a controller's or hand's ray on a headset), or where the line of sight through a point of the view lands if `x`, `y` are given (0 to 1), its up along the surface's normal; hidden where nothing is hit. `on` is what it may land on: `any` (the default), `level` (floors and table tops) or `upright` (walls). `hit` is what it landed on in this frame. |
| `quar-surfaces` | an entity at the origin | The floors, table tops and walls found, outlined (`SurfaceOutlines`; colours `level`, `floor`, `upright`, and `fill`). |
| `quar-pointer` | `<a-scene>` | On a headset, the ray of the controller or hand the person aims with, drawn to where it lands (`PointerRay`; `colour`, `opacity`). Nothing on a phone. |
| `quar-panel` | `<a-scene>` | On a headset, the page's own controls on a panel in the view (`XRPanel`; `from`, a selector, `[data-xr-panel]` unless given; `title`). Nothing on a phone. |
| `quar-room-occluder` | `<a-scene>` | On a headset, the room it knows drawn into the depth only, so that real things hide what stands behind them (`RoomOccluder`; `push`, metres). Nothing on a phone. |

`registerAFrame` changes nothing when called again, and `AFRAME_COMPONENTS`
names the components. A-Frame 1.8 draws with its own copy of Three.js
(r184), and the session works with it as with the r187 the site hosts. The
site's A-Frame demo runs in the site's tests on the engine and on the
browser's AR through IWER, and works on the two phones it has been tried on,
an iPhone and a Galaxy A51 (2026-12-15, by eye).

### React Three Fiber: `quar-engine/react`

React pages draw 3D with [React Three Fiber](https://r3f.docs.pmnd.rs/)
(version 9, React 19). `quar-engine/react` runs the session in its
`<Canvas>`: the canvas's renderer, scene and camera are the session's, and
the session's frame (the camera and everything held put where they are) comes
before React Three Fiber's `useFrame` callbacks and the draw. QUAR's
tutorial "Sticky notes in React" builds a whole page with it, in a Vite
project.

```tsx
import { useState } from 'react';
import { Canvas } from '@react-three/fiber';
import {
  AR, Held, Reticle, Surfaces, createAR, useAR, useCoaching,
} from 'quar-engine/react';
import { engineWorker, loadEngine } from 'quar-engine/load';

// One session for the page, made once, outside any component. It takes the
// session's options but the renderer, the scene and the camera.
const ar = createAR({ engine: loadEngine, engineWorker });

type Spot = [number, number, number];

export function App() {
  const { session, running, starting, error, aiming } = useAR(ar);
  const advice = useCoaching({ surfaces: 'level' }, ar);
  const [boxes, setBoxes] = useState<Spot[]>([]);
  const place = () => {
    const hit = ar.aim; // where the <Reticle> lands now
    if (hit) setBoxes([...boxes, [...hit.position] as Spot]);
  };
  return (
    // The stage: the canvas and the page's own controls.
    <div ref={ar.stage} className="stage">
      {/* Presses go through the canvas to the stage. */}
      <Canvas flat style={{ pointerEvents: 'none' }}>
        <AR store={ar}>
          <Surfaces />
          <Reticle on="level">
            <mesh rotation-x={-Math.PI / 2}>
              <ringGeometry args={[0.08, 0.1, 48]} />
            </mesh>
          </Reticle>
          {boxes.map((at, i) => (
            <Held key={i} position={at}>
              <mesh position-y={0.05}>
                <boxGeometry args={[0.1, 0.1, 0.1]} />
                <meshNormalMaterial />
              </mesh>
            </Held>
          ))}
        </AR>
      </Canvas>
      {running ? (
        <>
          <p className="hint">{advice?.words}</p>
          <button disabled={!aiming} onClick={place}>Place a box</button>
        </>
      ) : (
        // start() in the tap itself: a phone hands over the camera only then.
        <button disabled={!session || starting}
          onClick={() => ar.start().catch(() => undefined)}>
          Start AR
        </button>
      )}
      {error ? <p>{error instanceof Error ? error.message : String(error)}</p> : null}
    </div>
  );
}
```

| | |
|---|---|
| `createAR(options)` | An `ARStore` for one session: the session's options (`ARSession.create`'s) but `renderer`, `scene` and `camera`. The session is made when `<AR>` mounts in a canvas. `store.start()` (from a tap; rejects where it cannot start, the reason kept in `error`), `store.end()`, `store.ready()` (a promise of the session, for code outside React), `store.onFrame(callback)`, `store.session`, `store.aim` (where the `<Reticle>` lands now, an `ARHit`, or null), `store.parts` (the canvas's renderer, scene and camera), `store.stage` (a ref for the stage element), `store.getState()` and `store.subscribe(listener)`. |
| `<AR store render>` | Inside `<Canvas>`: makes the session from the canvas, and runs it from React Three Fiber's frame loop. Its children are drawn in the session's world (Y up, metres where the session says so). `render={false}` for a page that draws the scene itself, in a `useFrame` of priority 1 to 999 (postprocessing): the camera is put where it is before that, and photos taken after it. |
| `useAR(store?)` | How the session stands, `{ session, starting, running, error, aiming }`; the component renders again when it changes. The store from the nearest `<AR>` where none is given (inside the canvas). |
| `useARFrame(callback, store?)` | `callback(frame, session)` in every frame the session runs, after the session's own work and before the draw (`ARFrame`: `tracked` and the rest). |
| `useCoaching(options?, store?)` | The session's advice (`Coaching`), settled in time, as `{ topic, words, progress }`, or null. |
| `<Held>` | A group the session keeps where it is in the world (`session.hold`), from the first frame the session runs, and again with a new `position` or `quaternion`; let go when it is removed. It must sit straight inside `<AR>`. `onLocated(located)`; `paused` while something else moves it (a gesture). |
| `<Reticle on>` | A group the session puts where the person aims (`hitTest()`; or the point `x`, `y` of the view), its +Y along the surface's normal, hidden where nothing is hit; `on` is `any`, `level` or `upright`; `accept(hit)` to refuse some; `onHit(hit)`. |
| `<Surfaces />` | The floors, table tops and walls found, outlined (`SurfaceOutlines`). |
| `<Pointer />` | A headset controller's ray to where it aims (`PointerRay`); nothing on a phone. |
| `<Panel from title />` | On a headset, the page's own controls on a panel in the view (`XRPanel`); nothing on a phone. |
| `<RoomOccluder push />` | On a headset, the room it knows drawn into the depth only, so that real things hide what stands behind them (`RoomOccluder`); nothing on a phone. |

**Loading the engine: `quar-engine/load`.** `loadEngine()` loads the engine
packed with the package (once; every call gives the same promise), and
`engineWorker()` makes the worker its tracker runs in (`quar-engine/worker`).
Both find their files beside themselves with `new URL(..., import.meta.url)`,
which Vite and other bundlers follow and copy into the built page. Vite needs
the package left out of its prebundling, and the worker built as a module:

```js
// vite.config.js
import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: { exclude: ['quar-engine'] },
  worker: { format: 'es' },
});
```

The site's React demos (sticky notes on walls, and a room planner) and the
tutorial's page are built from React sources by `npm run build:site`
(`build-react-demos.mjs`, Vite), with Three.js and the session left to the
page's import map. Both demos work on an iPhone, on the engine (2026-12-18,
by eye); neither has been tried on Android, nor the tutorial's page on a
phone.

### QR codes in the camera's picture

`cameraPicture()` gives the picture with what it takes to place what is
found in it: the camera's focal length and middle in the picture's pixels
(`fx`, `fy`, `cx`, `cy`, which is what the engine's detectors' `set_intrinsics`
takes) and where the camera was when it was taken (`position`; `rotation`
from axes like a Three.js camera's to the world's).

```typescript
const session = await ARSession.create({ renderer, scene, camera, stage, engine, cameraPicture: 'needed' });
const detector = new engine.QrDetectorHandle();
detector.set_qr_size(0.05); // the code is printed 5 cm across

session.onFrame(({ tracked }) => {
  const picture = tracked ? session.cameraPicture() : null;
  if (!picture) return;
  detector.set_intrinsics(picture.fx, picture.fy, picture.cx, picture.cy);
  const code = (detector.detect(picture.data, picture.width, picture.height) ?? []).find((c) => c.has_pose && c.decoded);
  if (!code) return;
  // The code as the camera sees it, in metres: the engine's camera axes
  // (Y down, Z ahead) turned to a Three.js camera's, then into the world.
  const seen = new THREE.Vector3(code.pose_tx, -code.pose_ty, -code.pose_tz);
  seen.applyQuaternion(new THREE.Quaternion().fromArray(picture.rotation));
  // In metres on WebXR. The engine's world has units of its own (`units` is
  // `assumed`): the QR anchor demo measures them from two sightings.
  marker.position.fromArray(picture.position).add(seen);
});
```

### Things of known size: `TargetAnchor` and `PictureWay`

A QR code or a picture of known size says where it is from the camera in
metres. `TargetAnchor` keeps it in the session's world: it places the
target from each sighting, and on the engine, whose world has units of its
own until the accelerometer has measured them, it works out how many make a
metre from two sightings a few centimetres apart (`unitsPerMetre`; until
then it places by `guess`, if the page gives one). `PictureWay` says which
way up to look at the camera's picture: the browser's own AR does not say
(`orientationKnown` false), so until something found in a picture has told,
the picture is looked at one way and the other by turns, and the way that
told is kept on the device. Everything is in the scene's axes; quaternions
are `[x, y, z, w]`.

```typescript
const anchor = new TargetAnchor();
const way = new PictureWay();
/** A new world: the session has started, or started afresh. */
function afresh() {
  // In metres on the browser's AR; on the engine the anchor measures the
  // world's units from sightings (the engine may put its world in metres later).
  anchor.knowScale(session.units === 'metres' ? 1 : null);
  anchor.forget();
}
startButton.addEventListener('click', async () => {
  await session.start();
  afresh();
});
session.onReset(afresh);
session.onRescale((factor) => anchor.rescaled(factor));

session.onFrame(({ tracked }) => {
  const picture = tracked ? session.cameraPicture() : null;
  if (!picture) return;
  const { seen, turned } = way.look(picture);
  detector.set_intrinsics(picture.fx, picture.fy, picture.cx, picture.cy);
  const code = (detector.detect(seen.data, seen.width, seen.height) ?? [])
    .find((c) => c.has_pose && c.decoded);
  // A code that reads says the picture was the right way up.
  way.found(picture, turned, Boolean(code));
  if (!code) return;
  // The code as the camera saw it, from the engine's camera axes (Y down,
  // Z ahead) to a Three.js camera's.
  anchor.see(
    picture.position,
    picture.rotation,
    [code.pose_tx, -code.pose_ty, -code.pose_tz],
    [code.pose_qx, -code.pose_qy, -code.pose_qz, code.pose_qw],
  );
  marker.position.fromArray(anchor.position!);
  marker.quaternion.fromArray(anchor.rotation!);
  // The marker is modelled in metres: the world has anchor.units() units to the metre.
  marker.scale.setScalar(anchor.units());
});
```

The QR anchor and image target demos use them as they are here; the
[tutorials](https://engine.quar.pro/tutorials/) build a page
with each step by step.

### Checking distances: `DistanceCheck`

How right are the session's distances? A QR code of known size says.
`DistanceCheck` keeps, for every picture the code is read in, where the
camera was and the lines of sight through the code's corners and middle;
once it has enough of them (ten at least, `CHECK_LEAST_SIGHTINGS`) and they
open a few degrees (three at least, `CHECK_LEAST_OPENING`: the camera has
moved about the code), it places the corners and the middle where their
lines meet. `measure(width)` then sets the code's width there against its
printed width (`byWidth`), and the camera's distance to it there against
the distance its size in the picture gives (`byDistance`, the median over
the sightings, with `low` and `high`, the tenth and ninetieth percentiles):
the world's metres for a true metre, 0.94 where distances read 6% short.
The first does not lean on the lens being right; the second does. It is
what `tools/replay.mjs --code-size` does with a recording, live. Sightings
must be in one world of one size: start it afresh when the world is made
larger or smaller (`rescaled()`) or is new (`forget()`). The demo
"Distance check" runs it on the sheet `docs/assets/quar-measuring-sheet.svg`.

```typescript
// The engine's QR reader, giving distances in widths of the code.
detector.set_qr_size(1);
const check = new DistanceCheck({ least: 30 });
session.onRescale(() => check.rescaled());
session.onReset(() => check.forget());

session.onFrame(({ tracked }) => {
  const picture = tracked ? session.cameraPicture() : null;
  if (!picture) return;
  // On the browser's AR, look through `PictureWay` as above, and hand
  // `check.see` the picture the code was read in.
  detector.set_intrinsics(picture.fx, picture.fy, picture.cx, picture.cy);
  const codes: QrReading[] = detector.detect(picture.data, picture.width, picture.height) ?? [];
  const reading = codes.find((c) => c.decoded && c.has_pose);
  const seen = reading ? seenCode(reading) : null;
  if (seen) check.see(picture, seen);
  // The code is 14 cm wide.
  const { byWidth, byDistance } = check.measure(0.14);
  if (byWidth !== null && byDistance !== null && session.units === 'metres') {
    readout.textContent = `${(byWidth * 14).toFixed(1)} cm wide, distances ${byDistance.toFixed(3)} m to a metre`;
  }
});
```

### What runs where

- **An iPhone**: the engine (Safari offers no `immersive-ar`).
- **An Android phone with ARCore, in Chrome or Samsung Internet**: WebXR.
  The engine runs instead if the page's address asks for it
  (`?tracking=engine`), or if the person declines the browser's AR.
- **Anything else with a camera**, a laptop for one: the engine.

What still differs between the two, by design or by what the browser gives:

- **Units.** WebXR's are metres. The engine's start as its own (`units` is
  `assumed`, `scaleFrom` is `scene`): one camera cannot measure distance,
  so the typical point of the scene is taken to be 1.5 units away, which
  makes them roughly metres. The phone's accelerometer can tell how far the
  phone moves, and once the phone has been moved about for a few seconds
  (side to side, with something near enough in view), the engine compares
  that with the picture's account of the motion and puts its world in
  metres (`units` becomes `metres`, and `onRescale` is called). It goes on
  measuring as its map grows. Held still or turned on the spot, the phone
  is never measured. Until then a known length says how many units make a
  metre: a QR code of known size, or how high the phone is held above the
  floor. Given `phoneHeight`, the session does that itself: once the engine
  has found the floor (which takes a step or so: a surface is mapped only
  while the phone travels), its world is made larger or smaller so that where
  the phone started lies that high above it (`scaleFrom` becomes `height`,
  `units` stays `assumed`, `onRescale` is called), and again for another
  floor (the real one, where a table top was taken for it first) or another
  height. Those sizes are as right as the height, and the measure from the
  phone's motion replaces them. The measure has been checked live three
  times, on an iPhone, with the tutorials' measuring tape: a bank card
  (85.6 mm) read about 7% short, an A4 sheet 6.4% short, and, once the way
  the engine works it out had been changed (2026-12-17), the A4 sheet 11 to
  13% long, a little differently at each marking. In simulation that is what
  a phone turned as it is swayed does, its accelerometer sitting a few
  centimetres from its camera; the engine has found where the accelerometer
  sits and allowed for it since 2026-12-19, which has not yet been tried on a
  phone. The height has not been measured on one either.
- **Level.** WebXR's world is level from the start. The engine's is
  levelled once the orientation sensor has been heard from (`levelled`).
  Before that, up is the screen's up as it was at the start.
- **Surfaces.** On the engine they are found in the tracker's map, once the
  phone has travelled a little while looking at them, and only where there
  is something on them to see. On WebXR they come from the browser's plane
  detection, where it offers that (`can.surfaces`). Hit tests work on both
  without it.
- **The page's controls.** On the engine the page is the AR view. On WebXR
  the stage is shown over the browser's AR view where the browser can do
  that (`can.overlay`). Where it cannot, a tap on the view arrives as
  `onSelect`, and the page should act on it.
- **The camera picture.** On the engine the page has one with every camera
  frame tracked. On WebXR only where the browser grants camera access
  (`can.cameraPicture`); there it comes with every frame and costs a few
  milliseconds to read, so ask for one only as often as needed. The browser
  does not say which way up it hands its picture over. The session learns
  that from how the picture moves as the phone tilts, and from then on hands
  it over the right way up (`orientationKnown` true). Until then it is read
  as WebGL draws (`orientationKnown` false), and `turnedOver(picture)` gives
  the other way: the QR anchor demo tries both until a code reads. Either
  way is remembered on the device (`localStorage` key `quar-camera-picture`,
  `WAY_UP_KEY`).
- **Light** is estimated on WebXR where the browser does that. The engine
  back end does not estimate it yet.

### The engine off the page's main thread

On a slow phone the engine takes most of every camera frame, and a browser
hands a page that busy next to no motion sensor readings (on a Galaxy A51:
55 to 58 ms a frame, and the gyroscope's readings 5 or 6 times a second,
with gaps of up to 380 ms, so the engine never got to use it). Given a
worker script, the session runs the tracker in a worker on Chromium's
browsers (`engineThread: 'auto'`), and on the page elsewhere. The script
loads the engine and hands it to `serveTracker`:

```js
// tracker-worker.js
import init, * as engine from './pkg/quar_engine.js';
import { serveTracker } from './quar-sdk.js';
serveTracker(init().then(() => engine));
```

```js
const session = await ARSession.create({
  renderer, scene, camera, stage, engine: loadEngine,
  engineWorker: new URL('./tracker-worker.js', import.meta.url),
});
```

The page hands the worker the camera's own frames, unread
(`new VideoFrame(video)`), with their capture time, and the worker reads
them; the sensors' readings go the same way, in the order they come. Which
way up the camera's frames come is checked against a small picture of the
same frame as the page shows it before the tracker is given any. Where the
browser cannot hand a frame over or the worker cannot read it, the page
reads the frames itself and hands over the pixels (`details.frameWay` says
`worker`, `webgl` or `canvas`). One frame is with the worker at a time.
Between frames the session answers from what the worker said after the
last one; a hit test at a point of the screen asked about for the first
time is answered from the next frame on. If the worker cannot run the
tracker, the page does (`details.thread` says which).

### The camera's picture, drawn in step

On the engine the camera's picture is drawn by the session, not by the
browser. The browser shows a `<video>` as soon as each frame comes (Safari
on an iPhone draws it on a layer of its own), while the scene for that
frame can be drawn only once the tracker has been through it. Shown that
way, what was drawn reached the screen about a frame after the picture it
belonged to. On a recording from an iPhone 13 Pro in Safari the page heard
of a frame 7 ms after it was taken and the tracker took 6 ms more. The
poses stayed within 0.05 px of the picture they were found in, yet every
tremor of a hand held still showed as the drawing shaking against the
picture.

So the session keeps the frame the tracker is given (`CameraBackdrop`) and
draws it on a canvas of its own, just above the video. It is drawn in the
same frame as the scene drawn from that frame's pose, so the two reach the
screen together. Photos and video take the frame drawn. Where the tracker
falls behind the camera, the picture moves at the tracker's pace. Where a
worker leaves it waiting for 400 ms, the newest frame is shown as it is.
Where the page cannot draw it, the video shows. `backdrop: 'video'` shows
the video as the browser plays it, as before version 0.6.0;
`backdropFromAddress()` reads `?backdrop=frame|video` from the address, to
compare the two on a phone. `details.backdrop` says which is shown. On
WebXR the browser draws its own picture with the scene. This has not yet
been seen on a phone.

A page that drives the engine itself can do the same:

```js
const backdrop = new CameraBackdrop();
if (backdrop.works) video.after(backdrop.canvas);

onVideoFrame(video, (at, metadata) => {
  const taken = backdrop.take(video); // the frame the tracker is given
  const pose = trackFrame(tracker, grabber.grab(), at, metadata);
  if (pose) {
    const [x, y, z, w] = pose.rotation;
    const [tx, ty, tz] = pose.translation;
    camera.quaternion.set(x, -y, -z, w);
    camera.position.set(tx, -ty, -tz);
  }
  backdrop.show(taken); // drawn from the next frame drawn on
});

renderer.setAnimationLoop(() => {
  backdrop.draw(); // first, in the same frame as the scene
  renderer.render(scene, camera);
});
```

### The engine's path, piece by piece

The engine back end is built from parts a page can use by itself, as the
site's demos of the engine's insides do:

- `startCamera`, `stopCamera`, `onVideoFrame` (each camera frame with its
  capture time), `onVideoResize`, `frameTime`, `cameraErrorMessage`.
- `FrameGrabber`, which gives frames at the camera's own aspect ratio, read
  through a canvas or through WebGL, whichever proves faster. Also
  `processingSize` and `coverRect`.
- `CameraBackdrop`, the camera's picture drawn in step with the scene
  (above), and `backdropFromAddress`.
- `requestSensorAccess`, `watchMotion` and `watchOrientation`, which hand
  the gyroscope and the orientation sensor, raw, to every tracker made with
  `newTracker`. Also `gyroLabel`.
- `newTracker`, which tells the tracker the lens and the gyroscope reading
  remembered on this device. `trackFrame` gives it a frame with its time and
  keeps that memory up to date. Also `cameraFieldOfView`,
  `setCameraFieldOfView` and `engineFocal`.
- `Levelling`, `surfacesInWorld` and `landingInWorld`: from the engine's
  axes to the session's world. Also `wallAxes`, which says how a thing
  hangs on a wall.
- `EngineAnchors`: Three.js objects kept on the engine's anchors.
- `serveTracker` (in the worker) and `TrackerWorker` (on the page): the
  tracker in a worker, as the session runs it.

## The tracker by itself: `Tracker6DoF`

Where a page drives the engine's tracker itself, without the session.

### Five things to know first

- **Axes.** The engine speaks computer vision axes: X right, Y down, Z
  forward, in a world that is the first frame's camera. Three.js has Y up
  and Z towards the viewer, so Y and Z change sign on the way.
  `Tracker6DoF.applyToCamera`, `getPoseForThreeJS` and
  `CoordinateUtils.cvToThree*` do that. (The session goes further: its
  world is also levelled by the engine's up.)
- **Scale.** One camera cannot measure distance. Positions are in units in
  which the typical scene point is `sceneDistance` away (1.5 unless set), not
  in metres, until the engine has measured distances with the accelerometer
  (`tracker.pushAcceleration`, raw like the gyroscope's): after a few
  seconds of the phone being moved side to side it puts its world in metres
  (`tracker.units`), poses, map and anchors together, and `getAnchor` says
  how much larger the world was made under each anchor (`scale`).
- **The gyroscope** is given to the engine exactly as the browser reports it,
  and frames then have to come with their capture time. Browsers disagree
  about the axes and devices about the timing, so the engine weighs every
  way of reading the gyroscope against the picture and uses it only once one
  of them clearly explains how the picture's points have moved:
  `tracker.gyroStatus` is `none`, `checking`, `used` or `rejected`. That
  takes the first second or so of a session. What it finds is about the
  device, so it is worth keeping: `tracker.gyroReading` gives it, and the
  `gyroReading` option hands it to the next tracker. The session does both
  by itself (in `localStorage`, under `quar-gyro-reading`). The gyroscope is
  then in use from the first frame, which matters most over a floor: until
  it is, a camera carried past a flat scene takes its own travel for
  turning.
- **Which way is up, and surfaces.** The tracker's world starts out aligned
  with the screen, however the phone is held. Given the orientation sensor's
  readings, raw like the gyroscope's (`tracker.pushOrientation`), the engine
  learns which way is really up in that world (`tracker.up`). With that it
  finds the flat parts of the scene in its map, level ones (a floor, a table
  top) and upright ones (a wall), each with an outline and a number that it
  keeps (`tracker.getSurfaces()`), and says what a line of sight lands on
  (`tracker.hitTest(x, y)`). A surface is found once the camera has
  travelled a little while looking at it, and only where it has something on
  it to see: a bare white wall gives the tracker nothing to hold on to.
- **Anchors.** The tracker revises its own past. When it finds its way back
  to a part of its map that it had drifted away from (after looking
  elsewhere for a while, or after a swing of the arm that smeared the
  picture), what it mapped in between is moved by the drift that is taken
  out (each part of it by its share, along the way the phone walked), and a
  thing placed in between has to move with it, or it ends up
  beside the wall it was hung on. So a place that something is put on is
  given to the engine (`tracker.placeAnchor`) and read again with every
  frame (`tracker.getAnchor`): the engine carries its anchors along. The
  session's `hold` does this.

### In a page

```typescript
import init, * as wasm from './pkg/quar_engine.js';
import { createTracker6DoF } from 'quar-engine';

await init();
const tracker = createTracker6DoF(wasm, { width: 640, height: 360 });

// The gyroscope and the accelerometer, raw. Do not convert or reorder them.
window.addEventListener('devicemotion', (event) => {
  const r = event.rotationRate;
  if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) {
    tracker.pushRotationRate(event.timeStamp, r.alpha, r.beta, r.gamma, screen.orientation.angle);
  }
  const a = event.acceleration;
  const g = event.accelerationIncludingGravity;
  tracker.pushAcceleration(
    event.timeStamp,
    a?.x ?? NaN, a?.y ?? NaN, a?.z ?? NaN,
    g?.x ?? NaN, g?.y ?? NaN, g?.z ?? NaN,
    screen.orientation.angle,
  );
});

// The orientation sensor, raw too: it tells the engine which way is up.
window.addEventListener('deviceorientation', (event) => {
  tracker.pushOrientation(event.timeStamp, event.alpha, event.beta, event.gamma, screen.orientation.angle);
});

// Per camera frame, with the time it was captured (same clock).
video.requestVideoFrameCallback((now, metadata) => {
  context.drawImage(video, 0, 0, 640, 360);
  const frame = context.getImageData(0, 0, 640, 360);
  const pose = tracker.processFrame(frame, metadata.captureTime ?? now);
  if (pose) tracker.applyToCamera(threeCamera, pose); // flips Y and Z

  // What the middle of the picture lands on: a floor, a table top, a wall.
  const landing = tracker.hitTestForThreeJS(640 / 2, 360 / 2);
  if (landing) {
    object3D.position.fromArray(landing.position);
    object3D.visible = true;
  }
});

// The surfaces found so far, for drawing: each has an outline.
for (const surface of tracker.getSurfacesForThreeJS()) {
  const kind = surface.upright ? 'upright' : surface.floor ? 'the floor' : 'level';
  console.log(surface.id, kind, surface.outline.length / 3, 'corners');
}

// To leave a thing where it is, give its place to the engine as an anchor,
// and read the anchor again with every frame: the engine moves its anchors
// along when it puts its map right.
const placed = object3D.clone();
const turned = placed.quaternion.clone(); // as it was turned when placed
const { x, y, z } = placed.position;
const anchor = tracker.placeAnchorForThreeJS([x, y, z]);

// Then per frame, after `processFrame`:
const kept = anchor === null ? null : tracker.getAnchorForThreeJS(anchor);
if (kept) {
  placed.position.fromArray(kept.position);
  placed.quaternion.fromArray(kept.rotation).multiply(turned);
}
```

An iPhone hands a page its motion and orientation sensors only if the page
asks from inside a tap (`DeviceMotionEvent.requestPermission()` and
`DeviceOrientationEvent.requestPermission()`). `IMUManager` below does the
asking and the feeding, and so does the session.

| Member | What it is |
|---|---|
| `processFrame(frame, timeMs?)` | The camera's pose in the world, or null. Without a time the gyroscope is not used. |
| `pushRotationRate(timeMs, alpha, beta, gamma, screenAngle)` | A `devicemotion` reading, as reported. |
| `pushAcceleration(timeMs, x, y, z, gx, gy, gz, screenAngle)` | The same event's `acceleration` and `accelerationIncludingGravity`, as reported (NaN where the browser gives none). |
| `units`, `metresWaitingFor`, `metresProgress`, `metresPerUnit`, `metresMeasuredAgain` | `assumed` or `metres`; while not in metres, what the measure waits for (`motion`: move the phone side to side with something near enough in view; `readings`: none, or too far apart; `times`: frames without their capture time; `tracking`: the pose was interrupted too often), or null while it measures; how far it has come, 0 to 1; metres per unit by the accelerometer so far on the part of the map the camera is on, or null; how many times, since the world was put in metres, that part had come away from metres and was made larger or smaller (`frameReport().metres_again` says in which frame). Setting `sceneDistance` after the world is in metres takes it out of them again until tracking starts afresh. |
| `gyroStatus`, `gyroAgreement`, `gyroDelayMs`, `gyroAxisOrder` | Where the check of the gyroscope stands and what it found. |
| `gyroWaitingFor` | While it is being checked, what the check is waiting for: `turning` (the phone has to turn a little), `readings` (they reach the engine more than a tenth of a second apart, as on a page too busy with each frame), `matches` (too few points in view), `times` (frames come without their capture time); null otherwise. |
| `gyroReading`, `setGyroReading(reading)` | How the gyroscope is read once it is in use (`{ axisOrder, delayMs }`), and handing a reading kept from an earlier session to a new tracker. |
| `frameReport()` | What the tracker made of the last frame: turned, travelled or held, inlier counts, parallax, mapped points in use, whether it found its place in its map again (`relocalized`), and over how many keyframes it spread a correction of drift along the way the phone walked (`spread_over`). |
| `sceneDistance`, `smoothing`, `fieldOfView` / `setFieldOfView()`, `setIntrinsics()` | Settings. Changing the lens restarts tracking; changing the scene distance rescales the world. |
| `getMapPoints()`, `getMapPointsForThreeJS()`, `getMapPointCount()`, `clearMapPoints()` | The map: points placed in the world, each once. |
| `getSettledMapPoints()`, `getSettledMapPointsForThreeJS()` | The mapped points whose place is known well (seen from far enough apart): the ones to fit surfaces through. |
| `pushOrientation(timeMs, alpha, beta, gamma, screenAngle)` | A `deviceorientation` reading, as reported (null where the browser gives none). |
| `up`, `getUpForThreeJS()`, `upSource`, `setUp(x, y, z)` | Which way is up in the tracker's world; on whose word (`assumed`: the top of the first picture, `sensor`, or `told`); and saying so for a page that has no sensor to pass on. |
| `getSurfaces()`, `getSurfacesForThreeJS()`, `getSurfaceCount()` | The flat parts of the scene found in the map: `{ id, upright, floor, centre, normal, outline, area, points, thickness, changed, took_over }`. `floor` marks the lowest level surface below the camera; `changed` is another number whenever the surface is; `took_over` lists surfaces that turned out to be part of this one. |
| `hitTest(x, y)`, `hitTestForThreeJS(x, y)`, `hitTestRay(origin, direction)` | What a line of sight lands on (`x`, `y` in pixels of the frames given): `{ kind, surface, position, normal, distance, upright, points }` or null. `kind` is `surface` (within a surface's outline), `points` (mapped points that lie level together but are no surface yet) or `beyond` (a floor or a wall continued past what is mapped of it). |
| `placeAnchor(position)`, `placeAnchorForThreeJS(position)` | Ask the engine to keep a place of the world where it is; gives the anchor's number, or null for a position that is not one. |
| `getAnchor(id)`, `getAnchorForThreeJS(id)` | Where the anchor is now: `{ position, rotation, scale, located }` or null. `rotation` is how the world has been turned under it since it was placed (none, as a rule): turn what stands on it by the same. `scale` is how many times larger the world has been made under it (1, as a rule; putting the world in metres changes it): make what stands on it as many times larger. `located` is false while the tracker stands on a part of its map that it has not tied to the anchor's (the position is then its best guess). |
| `removeAnchor(id)`, `getAnchorCount()` | Let an anchor go; how many are kept. They last until removed or until tracking starts afresh. |
| `getStats()`, `confidence`, `getTrackedPointCount()` | Readings for a status display. |
| `applyToCamera(camera, pose?)`, `getPoseForThreeJS(pose?)` | The pose in Three.js axes. |
| `reset()`, `destroy()` | Start afresh (settings kept); free the engine's memory. |

The field of view has to be about right: 70 degrees along the longer side
suits a phone's main camera. Assuming a lens ten degrees too narrow makes
the pose several times shakier.

## The optional modules

Faces, hands, the sky and places on a map are four modules beside the
session, each a file of its own with its declarations. **They are not in the
npm package**: take `quar-face.js`, `quar-hands.js`, `quar-sky.js` or
`quar-geo.js`, and the `.d.ts` beside it, from `docs/assets/` of this
repository, or from the downloads of the site's
[tutorials](https://engine.quar.pro/tutorials/), which hold MediaPipe and the
models too, and put them beside your page.

## Faces: an optional module

`quar-face.js` is a file of its own, built from `src/modules/face/` by
`npm run build:site` into `docs/assets/`, with its declarations
(`quar-face.d.ts`). Neither the engine nor `quar-sdk.js` holds any of it,
and a page that shows no faces loads none of it. It runs Google's MediaPipe
in the page on the front camera's picture, which goes nowhere. MediaPipe's
runtime and its face model come from wherever the page hosts them. The site
hosts MediaPipe 0.10.35 (`docs/assets/vendor/mediapipe/0.10.35/`) and the
model (`docs/assets/models/face_landmarker-float16-1.task`): 15 MB, about
7 MB over the wire, the first time. Later releases of MediaPipe send Google
metrics from the visitor's browser, so 0.10.35 is the one hosted.

```typescript
import * as THREE from 'three';
import { FaceSession, FaceMesh, FaceOccluder } from './quar-face.js';

const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(63, 1, 0.01, 20);

// Made before the tap: MediaPipe and the model begin to load at once.
const session = await FaceSession.create({
  THREE, renderer, scene, camera, stage,
  mediapipe: {
    bundle: 'mediapipe/vision_bundle.js',
    loader: 'mediapipe/vision_wasm_internal.js',
    wasm: 'mediapipe/vision_wasm_internal.wasm',
  },
  model: 'models/face_landmarker-float16-1.task',
  capture: true,
});

// A red ball on the tip of the nose (point 4), shown while the face is.
const nose = new THREE.Mesh(
  new THREE.SphereGeometry(0.012),
  new THREE.MeshBasicMaterial({ color: 'red' }),
);
scene.add(nose);
session.attach(nose, { point: 4 });

// Make-up: a picture laid out as MediaPipe's mean face's texture.
const makeup = new THREE.TextureLoader().load('makeup.png');
makeup.colorSpace = THREE.SRGBColorSpace;
const paint = new FaceMesh(THREE, {
  material: new THREE.MeshBasicMaterial({ map: makeup, transparent: true }),
});
scene.add(paint.object);

// The head hides what is behind it (the arms of a pair of glasses).
const hider = new FaceOccluder(THREE);
scene.add(hider.object);

session.onFrame(({ faces }) => {
  const face = faces[0] ?? null;
  paint.update(face);
  hider.update(face);
  if (face) nose.scale.setScalar(1 + face.expressions.jawOpen);
});

// How far MediaPipe and the model have come, while they come.
session.onLoading(({ share }) => {
  progress.value = share ?? 0;
});

startButton.onclick = () => session.start(); // from a tap: the camera first
```

- **The world** is the camera's, in metres: the camera at the origin
  looking down -Z, Y up. The session stands the camera there and sets its
  view; it draws the camera's picture behind the scene itself. The view is
  shown as a mirror would show it (`mirror`, true for the front camera), and
  photos and videos (`photo()`, `record()`, with `capture: true`) are saved
  as others see the face.
- **A face** (`faces` in each frame, `session.face(i)`): its `position` and
  `rotation` ([x, y, z, w], from the face's own axes, x towards its left, y
  up, z out of it), its 478 `points` in metres (468 over the face in
  MediaPipe's numbering, and 10 round the irises), the `landmarks` as the
  model gave them, and 52 `expressions` by MediaPipe's names (`jawOpen`,
  `browInnerUp`, `eyeBlinkLeft`, ...). Sizes and distances are those of an
  average face: a large face is taken to be nearer than it is, and what is
  drawn lines up with the picture all the same.
- **`attach(object, { face, point })`** keeps an object on a face, or on
  one of its points, turned as the face is; its children are in the face's
  axes, in metres. It must be a child of the scene itself.
- **`FaceMesh`** is the face's own surface, laid on it each frame
  (`update(face)`), with its eyes and mouth open unless `closeEyes` /
  `closeMouth`, and `lift` to stand it off the skin. **`FaceOccluder`**
  draws nothing and hides what lies behind the face and the rest of the head
  (an ellipsoid the size of an average head, `HEAD_SHAPE`).
- **Where the model runs**: `delegate: 'auto'` (the default) takes the
  graphics chip where the browser has WebGL 2, and the processor where it
  has not or where the graphics chip fails; `details.delegate` says which.
  `details` also gives the model's time a frame and how many frames a
  second it looks at.
- **While it loads**: MediaPipe and the model begin to load when the
  session is made, and the camera may be started before they have come
  (`state` is then 'loading'). `loading` says how far they have come:
  `stage` ('fetching', 'starting', 'ready' or 'failed'), `received` and
  `total` in bytes, and `share`, 0 to 1. `onLoading(callback)` is told at
  once and then as it changes. Where the server compresses the files (GitHub
  Pages does), give their sizes, `mediapipe.wasmSize` and `modelSize`: the
  length a server gives for a compressed file is not what the page reads,
  and without them `total` and `share` stay null while the files come.
- **What it needs**: WebAssembly with SIMD (Safari 16.4 or later, Chrome 91
  or later). Elsewhere `start()` rejects with a message for the person
  holding the phone, as it does where the camera is refused.
- **`end()`** stops the camera and keeps the model for another start;
  **`close()`** lets the model and its memory go as well, for a page that
  goes on without the session.
- **`loop: 'page'`**, with `beforeDraw(time)` and `afterDraw(time)`, for a
  page that runs its own frame loop, as A-Frame does.

In A-Frame, four components (tried with A-Frame 1.8):

```html
<a-scene embedded quar-face="capture: true" xr-mode-ui="enabled: false"
         device-orientation-permission-ui="enabled: false">
  <a-entity camera></a-entity>
  <a-entity quar-face-anchor="point: 4">
    <a-sphere radius="0.012" color="red"></a-sphere>
  </a-entity>
  <a-entity quar-face-paint="src: #freckles; blend: multiply"></a-entity>
  <a-entity quar-face-occluder></a-entity>
</a-scene>
```

```typescript
import { registerFaceAFrame, aframeFaceSession } from './quar-face.js';

// At the top of a module script, before anything is awaited.
registerFaceAFrame(AFRAME, { mediapipe, model });

const faceSession = await aframeFaceSession(document.querySelector('a-scene')!);
startButton.onclick = () => faceSession.start(); // from a tap
```

| Component | On | What it does |
|---|---|---|
| `quar-face` | `<a-scene>` | Makes the face session from the scene's renderer, scene and camera, with `loop: 'page'`, and drives it from A-Frame's tick and tock. The camera stands at the origin without `look-controls` or `wasd-controls`. Attributes `faces`, `delegate`, `capture`, `facing` and `stage` come before the options given to `registerFaceAFrame`. A scene has either this or the AR session's `quar-ar`. |
| `quar-face-anchor` | an entity | Kept on a face (`face`, 0 the first), or on one of its points (`point`, 0 to 477), turned as the face is, and shown only while that face is found. Its children are in the face's axes, in metres. |
| `quar-face-paint` | an entity at the origin | The face's surface painted with `src` (a picture, a canvas or a video laid out as MediaPipe's mean face's texture), `colour`, `opacity`, `lit`, `closeEyes`, `closeMouth` and `lift`. `blend: multiply` multiplies the camera's picture of the face by the paint, as make-up darkens skin. |
| `quar-face-occluder` | an entity at the origin | Hides what is behind the face, and the rest of the head unless `head: false`. |

`FACE_AFRAME_COMPONENTS` names them. The site's face demo
(`docs/face-demo.html`) and these components run in the site's tests in
headless Chromium, with a drawn head as the front camera and MediaPipe on
the processor. The demo has been seen working on an iPhone and on Android
(2026-12-15, by eye); these components have not been tried on a phone.

## Hands: an optional module

`quar-hands.js` is another file of its own, built from `src/modules/hands/`
by `npm run build:site` into `docs/assets/`, with its declarations
(`quar-hands.d.ts`). It finds hands with Google's MediaPipe, in the page, in
the camera of a session the page already has: the AR session's back camera,
or the face session's front camera. It shares MediaPipe's runtime with the
face module; the hand model is
`docs/assets/models/hand_landmarker-float16-1.task` (7.8 MB). A first visit
downloads about 11 MB.

```typescript
import * as THREE from 'three';
import { ARSession } from './quar-sdk.js';
import { Hands, HandOccluder } from './quar-hands.js';

// The AR session as usual, asking for the camera's picture: on the
// browser's AR the hands are looked for in it.
const session = await ARSession.create({
  renderer, scene, camera, stage, engine: loadEngine,
  cameraPicture: 'needed',
  pictureSize: 640,
});

// The hands, in that session's camera: the model begins to load at once.
const hands = await Hands.create({
  session,
  mediapipe: {
    bundle: 'mediapipe/vision_bundle.js',
    loader: 'mediapipe/vision_wasm_internal.js',
    wasm: 'mediapipe/vision_wasm_internal.wasm',
  },
  model: 'models/hand_landmarker-float16-1.task',
});

// A gold ball on the tip of the index finger, shown while a hand is.
const tip = new THREE.Mesh(
  new THREE.SphereGeometry(0.008),
  new THREE.MeshStandardMaterial({ color: 'gold' }),
);
scene.add(tip);
hands.attach(tip, { hand: 'any', at: 'indexTip' });

// The hand and the forearm hide what is behind them.
const hider = new HandOccluder(THREE);
scene.add(hider.object);

hands.onFrame(({ hands: found }) => {
  const hand = found[0] ?? null;
  hider.update(hand);
  // Thumb and finger touching: the ball grows.
  tip.scale.setScalar(hand && hand.pinch < 0.02 ? 2 : 1);
});

startButton.onclick = () => session.start(); // the hands follow it
```

- **Which camera**: `session` is the session whose camera is looked at, or
  several (`[backSession, frontSession]`), for a page that offers both: the
  hands are looked for in whichever runs. A face session made with
  `faces: 0` is the front camera alone, with its mirrored view, photos and
  videos, and loads no face model. Every session has `cameraFrame()`: the
  camera's new frame in the frame being drawn, with its lens and where the
  camera was.
- **Where they are looked for**: on the engine, in the camera's video, every
  camera frame, as the tracker's lens sees it (70 degrees along the longer
  side unless set), from where the camera is in that frame; on the browser's
  AR, in its camera's picture, which needs `cameraPicture` and camera access
  (some phones refuse it), once the session has learned which way up the
  picture comes; in the face session, in the front camera's video. The
  desktop preview has no camera, and finds no hands.
- **A hand** (`hands` in each frame, `hands.hand('left')`): `side` (the
  person's own left or right, as the model tells it, weighed over the last
  second and a half so that a moment's slip does not turn a hand over) and
  `sideScore` (how sure that is); its
  21 `joints` in the session's world (x, y and z of each in turn, in the
  order of `HAND_JOINT_NAMES`: the wrist, then each finger from its base to
  its tip); `wrist` and `palm`, each a `position` and a `rotation`
  ([x, y, z, w], from the hand's own axes: y towards the middle finger, z
  out of the palm); `distance`, `openness` (0 a fist, 1 every finger
  stretched out), `pinch` (between the tips of the thumb and the index
  finger, in metres), `forearm` (below), and the model's own `landmarks`
  and `worldLandmarks`. `id` stays with a hand while it is followed.
- **The forearm is measured in the picture, and followed where it runs**:
  its two edges are looked for 1.5 to 4.5 cm behind the wrist, and where
  they are clear (skin the colour of the palm between them, not a sleeve),
  `forearm.radii` is an average arm's half-width and half-thickness
  (`FOREARM_RADII`, 29 and 21 mm) made as many times larger as the arm is
  seen wider than an average arm would be where the hand is placed;
  `forearm.measured` says whether it was. It is set once, when four
  measures over half a second agree, kept between 0.8 and 1.25 times an
  average arm, and then stays while the hand is followed. Make what goes
  round the wrist (a strap, a bracelet) round it: as many times wider as
  `radii[0]` is than `FOREARM_RADII[0]`, which also makes up for a hand
  placed too far or too near. A watch's case keeps its own size.
  Where the arm runs is found in the picture as well, so a bent wrist is
  followed: `forearm.position` is where the arm's middle passes the wrist,
  and `forearm.rotation` turns the arm's axes into the world's (y along
  the arm towards the hand, z out on the palm's side, x across).
  `forearm.seen` says whether the arm was seen in the last two seconds.
  Until it has been, the arm is taken to go straight on from the hand,
  from the wrist, and it goes back to that over a second once it has not
  been seen for two. A new line is taken once two looks, a fifth of a
  second apart, agree on it, and the arm goes over to it in a quarter of a
  second, so a bend is followed about half a second late. One picture does
  not show a bend towards the camera or away from it: the arm is taken to
  bend no more than the picture says. `forearm: false` in the options
  measures nothing.
- **Sizes are an average hand's**: every hand is taken to have an average
  palm, 9.8 cm from the wrist to each knuckle (`HAND_SIZE`) and shaped as
  `PALM_SHAPE`, so a child's hand is taken to be further off than it is.
  How far the palm is tilted and how far off it is come from where the
  wrist and the four knuckles are seen; the model's own idea of the hand's
  shape says which way the palm is tilted, which a nearly flat palm leaves
  open, and how the fingers lie against it. A palm facing the camera and
  turned to one side can still be read as turned to the other. What is
  drawn on a hand lies over the picture of it all the same: each point is
  put on its own line of sight.
- **`attach(object, { hand, at })`** keeps an object on a hand (`left`,
  `right` or `any`), at its `wrist`, its `forearm` (on the arm as it runs,
  for what goes round the arm), its `palm` (the default) or one of its 21
  points, by name or number, turned as the hand is (on the forearm, as the
  arm is) and shown only while that hand is found. Its children are in the
  hand's axes (or the arm's), in metres. It must be a child of the scene
  itself.
- **`HandOccluder`** draws nothing and hides what lies behind the hand and
  the forearm, as wide as it was measured and along the arm where the wrist
  is bent (`update(hand)` each frame; `grow` adds to every radius,
  `forearm` is how far the forearm reaches, 0.25 m unless given).
- **A hand is kept steady**: a nearly flat palm's picture can be read two
  ways, tilted one way or the other about the line of sight. The reading
  kept is the one the hand's turn so far expects, until the picture
  plainly says the other, or the model has said it for two seconds. The
  wrist's place, its distance and the hand's turn are filtered in the
  world's axes, so the phone turning moves nothing that stays still.
  `smoothing` (0 to 1, 0.5 unless given) sets how strongly: it takes the
  model's jitter out while a hand is still, and little of its motion; 0
  gives every look as it is. `hands` is how many are followed at most, 1
  or 2.
- **Where the model runs, and while it loads**: as for faces (`delegate`,
  `details`, `loading`, `onLoading`, `modelSize` where the server
  compresses the files: 7,819,105 for this model). `details` gives the
  model's time a frame, how many camera frames it looked at in the last
  second, and how many hands it found. The model looks for no more than two
  thirds of the page's time, so that a slow phone's page is left some
  (`every` sets the least time between two looks, in milliseconds, instead).
  `close()` stops looking and lets the model go.

In A-Frame, three components, on the scene's own session (`quar-ar` or
`quar-face`):

```html
<a-scene embedded quar-ar quar-hands xr-mode-ui="enabled: false"
         device-orientation-permission-ui="enabled: false">
  <a-entity camera></a-entity>
  <a-entity quar-hand="hand: any; at: indexTip">
    <a-sphere radius="0.008" color="gold"></a-sphere>
  </a-entity>
  <a-entity quar-hand-occluder></a-entity>
</a-scene>
```

```typescript
import { registerAFrame } from './quar-sdk.js';
import { registerHandsAFrame, aframeHands } from './quar-hands.js';

// At the top of a module script, before anything is awaited.
registerAFrame(AFRAME, { engine: loadEngine, cameraPicture: 'needed' });
registerHandsAFrame(AFRAME, { mediapipe, model });

const found = await aframeHands(document.querySelector('a-scene')!);
found.onFrame(({ hands }) => console.log(hands.length, 'hands'));
```

| Component | On | What it does |
|---|---|---|
| `quar-hands` | `<a-scene>`, beside `quar-ar` or `quar-face` | Looks for hands in the camera of the scene's session. Attributes `hands`, `delegate` and `smoothing` come before the options given to `registerHandsAFrame`. |
| `quar-hand` | an entity | Kept on a hand (`hand`: `left`, `right` or `any`), at `at`: `wrist`, `forearm` (the arm as it runs), `palm` or one of its 21 points by name or number; turned as the hand is (on the forearm, as the arm is), and shown only while that hand is found. Its children are in the hand's axes (or the arm's), in metres. |
| `quar-hand-occluder` | an entity at the origin | Hides what is behind the hand (`hand`) and its forearm (`grow`, `forearm`). |

`HANDS_AFRAME_COMPONENTS` names them. The site's hands demo
(`docs/hands-demo.html`) and these components run in the site's tests in
headless Chromium, with a drawn hand as the camera's picture and MediaPipe
on the processor. The demo has been tried on a phone five times (the main
README says how it went), and Duskjar, a game in which a pinch catches
fireflies, works on an iPhone (2026-12-22); these components have not been
tried on one.

## The sky: an optional module

`quar-sky.js` is a third file of its own, built from `src/modules/sky/` by
`npm run build:site` into `docs/assets/`, with its declarations
(`quar-sky.d.ts`). It finds the sky in the camera's picture of the AR
session with 8th Wall's sky model (MIT: the model their sky effects ran),
run by Google's MediaPipe in the page, and keeps it in the session's world,
so that a new sky, or anything far off, is drawn only where the real sky
is, behind roofs and trees. It shares MediaPipe's runtime with the face and
hands modules; the model is
`docs/assets/models/sky_segmenter-8thwall-float16-1.tflite` (2.5 MB). The
two come to about 14 MB on a first visit, about 6 MB where the server
compresses the WebAssembly.

```typescript
import * as THREE from 'three';
import { ARSession } from './quar-sdk.js';
import { Sky, SkyLayer, SkyMask } from './quar-sky.js';

// The camera sees far: the sky is far off.
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 1000);

// The AR session as usual, asking for the camera's picture: on the
// browser's AR the sky is looked for in it. A small one does.
const session = await ARSession.create({
  renderer, scene, camera, stage, engine: loadEngine,
  cameraPicture: 'needed',
  pictureSize: 384,
});

// The sky, in that session's camera: the model begins to load at once.
const sky = await Sky.create({
  session,
  mediapipe: {
    bundle: 'mediapipe/vision_bundle.js',
    loader: 'mediapipe/vision_wasm_internal.js',
    wasm: 'mediapipe/vision_wasm_internal.wasm',
  },
  model: 'models/sky_segmenter-8thwall-float16-1.tflite',
});
const mask = new SkyMask(THREE, sky);

// A night sky where the real one is, and the rest of the picture veiled.
const night = new SkyLayer(THREE, mask, {
  fragment: `
    vec4 skyColour(vec3 d) {
      return vec4(mix(vec3(0.1, 0.1, 0.3), vec3(0.0, 0.0, 0.1), d.y), 1.0);
    }
    vec4 groundColour(vec3 d, float ground) {
      return vec4(0.0, 0.0, 0.02, 0.5);
    }`,
});
scene.add(night.object);

// The Moon, ahead of where the phone started, 20 degrees up: seen only
// where the sky is.
const moon = new THREE.Mesh(
  new THREE.SphereGeometry(25),
  new THREE.MeshBasicMaterial({ color: '#f2ecdc' }),
);
moon.position.set(0, 171, -470);
mask.apply(moon.material);
scene.add(moon);

startButton.onclick = () => session.start(); // the sky follows it
```

- **Where it is looked for**: in the camera of the AR session, every camera
  frame while the model takes little time, and never for more than a third
  of the time (`every` sets the least time between two looks, in
  milliseconds). On the engine, in the camera's video as the tracker's lens
  sees it; on the browser's AR, in its camera's picture, which needs
  `cameraPicture` and camera access (some phones refuse it), once the
  session has learned which way up the picture comes. The desktop preview
  has no camera, and finds no sky. `session` may name several sessions, one
  running at a time (a face session made with `faces: 0` gives the front
  camera).
- **The picture as the model sees it**: upright, the sky at its top,
  whichever way the phone is held. The camera's frame is turned by quarter
  turns by which way is up in the world (`details.turn`), and made 144
  pixels wide and 256 high, or 256 by 144 for a picture wider than it is
  high (through a copy of the model laid out for that, made in memory from
  the bytes fetched). A frame of another shape is squeezed up to 1.35 times,
  and its middle cut out beyond that.
- **Steadied, and kept all round**: each look is carried to where the same
  lines of sight fall in the next (the sky is so far off that only the
  camera's turn moves it) and mixed with it, as much as `smoothing` says
  (0 to 1, 0.5 unless given). It is also written into a map of the world's
  directions, a degree each, which says where the sky is beyond the edge of
  the view, and behind the person; what is not seen again fades in some
  seconds. `forget()` lets both go, as the session's `onReset` does, and
  so does the session's world being levelled (on the engine it turns under
  what was seen, by as much as the phone was tilted at the start).
- **What the sky reports**: `ready`; `share`, how much of the view was sky
  in the last look; `skyAt(direction)`, how likely a direction of the world
  is sky (0 to 1, or null where none has been seen); `onFrame`, with every
  frame drawn once its sky is known, before the scene is drawn; `details`
  (where the model runs, its time a look, looks a second, the share and the
  turn); `loading`, `onLoading` and `modelSize` as for faces (2,528,624 for
  this model); `onError`; `close()`.
- **`SkyMask`** hands the sky to Three.js. `apply(material)` draws one of
  Three.js's own materials only where the sky is (its alpha multiplied by
  how much the direction from the camera is sky; the material is made
  transparent). A `ShaderMaterial` includes `mask.glsl` (`SKY_GLSL`) and
  `mask.uniforms` instead, and multiplies by `quarSkyAt(direction)` itself.
  `edges` (two likelihoods, [0.35, 0.65] unless given) sets how hard the
  sky's edges are.
- **`SkyLayer`** draws a new sky before anything else, all over the view,
  and keeps itself round the camera. Its `fragment` defines
  `vec4 skyColour(vec3 direction)`, the colour where the sky is, and may
  define `vec4 groundColour(vec3 direction, float ground)`, what is laid
  over the rest of the picture. Both are premultiplied and shown as they
  are, without tone mapping, and each is worked out only where it shows.
  `uniforms` holds the fragment's own. The camera's picture lies under the
  page's canvas: the rest of it can be darkened evenly and given colour, no
  more.

In A-Frame, three components, on the scene's AR session (`quar-ar`):

```html
<a-scene embedded quar-ar quar-sky xr-mode-ui="enabled: false"
         device-orientation-permission-ui="enabled: false">
  <a-entity camera="far: 3000"></a-entity>
  <a-entity quar-sky-layer="top: #0b1030; horizon: #3b3f7a; dim: 0.4"></a-entity>
  <a-sphere quar-sky-mask position="0 300 -800" radius="60" color="#f4ecd8"></a-sphere>
</a-scene>
```

```typescript
import { registerAFrame } from './quar-sdk.js';
import { registerSkyAFrame, aframeSky } from './quar-sky.js';

// At the top of a module script, before anything is awaited.
registerAFrame(AFRAME, { engine: loadEngine, cameraPicture: 'needed' });
registerSkyAFrame(AFRAME, { mediapipe, model });

const found = await aframeSky(document.querySelector('a-scene')!);
found.onFrame(({ share }) => console.log(Math.round(share * 100), '% sky'));
```

| Component | On | What it does |
|---|---|---|
| `quar-sky` | `<a-scene>`, beside `quar-ar` | Looks for the sky in the camera of the scene's session. Attributes `delegate` and `smoothing` come before the options given to `registerSkyAFrame`. |
| `quar-sky-layer` | an entity of its own | A new sky where the real one is: a picture (`src`, an equirectangular panorama as `a-sky` takes it, turned by `turn` degrees) or two colours (`top`, `horizon`), at `opacity`; the rest of the picture darkened by `dim` (0 to 1) in `dimColour`. |
| `quar-sky-mask` | an entity | Its meshes, and its children's, drawn only where the sky is. |

`SKY_AFRAME_COMPONENTS` names them, and `aframeSkyMask(sceneEl)` gives the
scene's mask for materials of the page's own. The site's sky demo
(`docs/sky-demo.html`) and these components run in the site's tests in
headless Chromium, with a real park's panorama as the camera's picture and
MediaPipe on the processor. The demo has been seen on a phone once, at dusk
in a park (2026-12-16, by eye); these components have not been.

## Places on a map: an optional module

`quar-geo.js` is a fourth file of its own, built from `src/modules/geo/` by
`npm run build:site` into `docs/assets/`, with its declarations
(`quar-geo.d.ts`). It lays the AR session's world on the map, so that a
thing given a latitude and longitude stands at that place on the ground
the session has found, and stays there as the person walks. It needs no
model and nothing from another server: the phone's GPS and compass, and the
World Magnetic Model (2025 to 2030) for the difference between magnetic and
true north, written into the module. A page that does not load it never
asks for the person's location.

```typescript
import * as THREE from 'three';
import { ARSession } from './quar-sdk.js';
import { Geo } from './quar-geo.js';

const session = await ARSession.create({
  renderer, scene, camera, stage, engine: loadEngine,
  phoneHeight: 1.4,
});

// Made before the tap, like the session. In the desktop preview, which has
// neither GPS nor compass, it stands in for both at the place given.
const geo = await Geo.create({
  session,
  standIn: { latitude: 51.47787, longitude: -0.00147, heading: 25 },
});

// A flag at a place given by its latitude and longitude, on the ground
// there; hidden until where it goes is known.
const flag = new THREE.Mesh(
  new THREE.ConeGeometry(0.1, 0.4),
  new THREE.MeshStandardMaterial({ color: '#9a4fd8' }),
);
scene.add(flag);
geo.place(flag, { latitude: 51.4779, longitude: -0.0015, above: 0.2 });

// From the tap: the session first, and the location beside it, without
// waiting (the browser asks the person whether the page may know where
// they are).
startButton.onclick = async () => {
  const started = session.start();
  geo.start();
  try {
    await started;
  } catch (err) {
    geo.stop(); // refused: the page does not go on asking where the person is
    startError.textContent = (err as Error).message;
  }
};

session.onFrame(() => {
  if (!geo.ready) return;
  // Which way north is, and how far the flag is, for a readout.
  const north = geo.north; // a level unit vector in the session's world
  const far = geo.distanceTo({ latitude: 51.4779, longitude: -0.0015 });
  console.log(north, far);
});
```

- **What it listens to**: the GPS (`watchPosition`, with high accuracy),
  and the compass: Chrome's absolute orientation
  (`deviceorientationabsolute`) or Safari's `webkitCompassHeading`, which
  iOS hands over once the person has allowed the motion sensors (the
  session asks for them at the tap). Each GPS fix and each compass reading
  is paired with the pose the session tracked at the same moment.
- **How the world is laid on the map** (`Alignment`): one fit of four
  numbers, which way north is in the world, where its origin is east and
  north of the first fix, and, on QUAR's engine, the world's size, held to
  the session's own measure as far as that deserves (metres from the
  accelerometer, the phone's height, or a guess). Each fix counts as far as
  its accuracy says; the compass counts as far as its readings agree. Once
  the phone has walked some metres between fixes, the walk says which way
  north is, and where it plainly disagrees with the compass (a compass near
  steel, a car or a magnet), the compass is left out
  (`details.compassOverruled`). Fixes are kept for five minutes.
- **What it gives**: `state` ('off', 'asking', 'waiting', 'ready',
  'refused', 'unavailable') and `ready`, `onChange`; `here` (where the
  camera is, with how far it may be out), `north`, `northTurn` (a turn that
  points a thing's -Z north), `worldHeading`, `heading` (which way the
  camera looks), `directionOf(bearing)`, `bearingOf(direction)`,
  `headingSpread`, `placeSpread`, `headingFrom` ('compass', 'walk',
  'both', 'stand-in'), `metresPerUnit`; `toWorld(place, { above })` and
  `toPlace(position)` between the map and the world nearby (within 5 km);
  `distanceTo`, `bearingTo` and `directionTo` for places far off (great
  circles); `details` for a readout.
- **Things kept at places**: `place(thing, { latitude, longitude, above,
  whenUnknown })` moves `thing` (anything with a `position`) there each
  frame, gliding over `ease` seconds (0.6 unless given) as the fit gets
  better, on the floor the session has found where there is one, else the
  phone's height (`phoneHeight`, or `ASSUMED_PHONE_HEIGHT`, 1.4 m) below
  where the phone started; hidden while where it
  goes is not known, unless `whenUnknown` is 'stay'. It returns a placing
  with `moveTo` and `remove`. For something put down in the session (where
  a ring lands), hold it with the session and note its place with
  `toPlace`: the session keeps it against the room better than the map can.
  On another visit, `place` stands it again, as near its old spot as the
  GPS and the compass allow, a few metres.
- **A new world**: when the session's world begins afresh or is levelled,
  the fit begins again (the last fix carried over, with an accuracy that
  grows with its age); a rescale (`onRescale`) is followed. `stop()` stops
  listening, `close()` lets everything go.
- **Also exported**: `distanceBetween`, `bearingBetween`, `placeAlong`
  (great circles), `declination(latitude, longitude, date)` and
  `magneticField` (the World Magnetic Model), and `sunPosition(latitude,
  longitude, date)`, the Sun's azimuth and elevation.

The site's three demos (`signposts.html`, `notes-here.html`,
`treasure-hunt.html`) and the tutorial "Things at places on a map" run on
it, in the site's tests in headless Chromium with the GPS and the compass
emulated: on the engine in the made-up room, on the emulated WebXR phone,
and in the desktop preview. None has been tried on a phone or out of doors.
Where a thing stands is as right as the GPS: a few metres out of doors at
best, tens of metres indoors. There is no visual positioning: nothing is
recognised from the place itself.

## Modules

### IMU (`imu/`)

```typescript
import { IMUManager } from 'quar-engine';

const imu = new IMUManager({ sampleRate: 60, enableFiltering: true });

// On iOS 13+, from a user gesture.
if (await imu.requestPermission()) {
  await imu.start();
}

// For the tracker: the gyroscope and the accelerometer as the browser
// reports them, and the orientation sensor, from which it learns which way
// is up.
const stopFeed = imu.feedTracker(tracker);

// For anything else: device axes, SI units, filtered, bias taken off.
imu.onReading((reading) => {
  console.log(reading.rotationRate, reading.accelerationIncludingGravity);
});
```

Browsers disagree about which axis each rotation rate is about. The standard
has `alpha` about Z, `beta` about X and `gamma` about Y; WebKit (every
browser on an iPhone) reports them about X, Y and Z, and gives
`accelerationIncludingGravity` the opposite sign. `IMUManager` reads them as
the standard has them until it is told otherwise: `imu.setAxisOrder(order)`,
with what the tracker found (`tracker.gyroAxisOrder`).

`requestPermission` asks for the motion sensor and, in the same tap, for
the orientation sensor; what it returns is about the motion sensor.

- `IMUManager` - `requestPermission`, `start`, `stop`, `calibrate`,
  `onReading`, `onRawRotationRate`, `onRawAcceleration`, `onRawOrientation`, `feedTracker`,
  `setAxisOrder`, `getLatestReading`, `getBuffer`, `destroy`
- `LowPassFilter`, `Vector3Filter`, `IMUFilter`, `ComplementaryFilter`,
  `RingBuffer`, `IMURingBuffer`

### Lighting (`lighting/`)

```typescript
import * as THREE from 'three';
import { LightingManager, createThreeLightingCallbacks } from 'quar-engine';

const lighting = new LightingManager(createThreeLightingCallbacks(THREE), {
  smoothing: 0.8,
  minConfidence: 0.3,
});
lighting.init(wasm);
// The manager makes an ambient and a directional light; they go in the scene.
scene.add(lighting.ambientLight as THREE.Light, lighting.directionalLight as THREE.Light);

// Per camera frame: both lights follow the picture.
lighting.update(frame);
```

- `LightingManager` - lights in a scene that follow the estimate
- `LightingEstimator` - the estimate alone: `analyzeFrame`, `getEstimate`
- `colorTemperatureToRgb`, `rgbToHex`

### Worker (`worker/`)

The tracker in a Web Worker, with frames passed through a
`SharedArrayBuffer` where the page is cross-origin isolated and as
transferred buffers otherwise.

```typescript
import { WorkerBridge } from 'quar-engine';

const bridge = new WorkerBridge({
  wasmPath: new URL('./pkg/quar_engine.js', location.href).href,
  width: 640,
  height: 360,
  workerConfig: { fieldOfView: 70, smoothing: 0 }, // the tracker's settings
});
bridge.onPose(({ pose, trackedPoints, gyroStatus }) => {
  // pose is in the engine's axes: CoordinateUtils.cvToThreePosition / Quaternion
});
await bridge.init();

const stopFeed = imu.feedTracker(bridge); // the bridge takes gyroscope readings too
bridge.submitFrame(frame, captureTime);   // false if the worker is still busy
bridge.updateConfig({ sceneDistance: 2 }); // settings can change while it runs
```

- `WorkerBridge` - `init`, `submitFrame`, `pushRotationRate`, `updateConfig`,
  `reset`, `terminate`, `onPose`, `onError`, `onMetrics`
- `SharedFrameBuffer`, `TransferableFrameBuffer`, `isWorkerPipelineAvailable`

### Performance (`performance/`)

- `FrameTimer` - per-stage timing of a frame, with statistics
- `AdaptiveQuality` - steps a quality level down and up with the frame time
- `PerformanceDashboard` - an on-page panel fed by the two

### Debug (`debug/`)

```typescript
import { DebugOverlay } from 'quar-engine';

const overlay = new DebugOverlay({ showFPS: true, showStats: true, showSurfaces: true });
overlay.setTracker(tracker);
overlay.setSurfaceCount(() => tracker.getSurfaceCount());
document.body.appendChild(overlay.element);
overlay.startAutoUpdate();
```

Shows the frame rate, tracked points, mapped points in use, how the last
frame was explained, the gyroscope's status, the scene distance and how many
surfaces have been found.

### Utilities (`utils/`, exported as `CoordinateUtils`)

```typescript
import { CoordinateUtils } from 'quar-engine';

const position = CoordinateUtils.cvToThreePosition({ x: 1, y: 2, z: 3 }); // { x: 1, y: -2, z: -3 }

// Vertical field of view for a Three.js camera over a camera frame that
// fills a view the way CSS `object-fit: cover` does.
const fovY = CoordinateUtils.coverFieldOfViewY(640, 360, viewWidth, viewHeight, 70);
```

Also `threeToCv*`, `deviceToCameraAccel` / `deviceToCameraGyro` (device axes
to camera axes for a given screen angle), and small vector, quaternion and
4x4 matrix helpers.

## Compatibility

```typescript
import { checkCompatibility } from 'quar-engine';

const { supported, camera, wasm, imu, worker, sharedBuffer } = checkCompatibility();
```

`supported` means the camera and WebAssembly are there, which is what the
engine cannot do without. The motion sensor, Web Workers and
`SharedArrayBuffer` are used where available. Whether the browser has AR of
its own is a separate question, `ARSession.supportsWebXR()`, because the
browser has to be asked and answers later. The camera, the motion sensor
and WebXR need HTTPS (or localhost).

## Requirements

- Node.js 20.19 or newer (or 22.12 or newer) to build and test
- Three.js 0.156 or newer (a peer dependency; only its types are used at
  build time). The site runs release 187 (160 until 2026-12-14).

## License

MIT
