# A-Frame on the QUAR session

A-Frame draws with Three.js and runs the frame loop itself, so the session
runs inside it with `loop: 'page'`, driven from A-Frame's `tick` (before the
scene is drawn) and `tock` (after). Seven components do it, registered by
`registerAFrame(AFRAME, options)` from `quar/quar-sdk.js`. Only A-Frame
1.8.0 has been tried (`vendor/aframe.min.js` from get-quar.mjs `--aframe`):
in QUAR's tests on both back ends, and by eye on an iPhone and an Android
phone, where QUAR's two A-Frame demos work.

## The order of things

1. `<script src="./vendor/aframe.min.js">` in the head, then the scene in
   the body (see `aframe-page.html`).
2. In the page's module script, first of all: `registerAFrame(AFRAME,
   options)`. A-Frame starts its scene once the page has loaded, and a
   component it does not know by then is never set up; a single `await`
   before the call can be enough to miss it. The options are the session's
   (`engine`, `engineWorker`, `prefer`, `engineThread`, `capture`, ...),
   without the renderer, scene and camera, which are the scene's own.
3. Then wait for the session, and only then enable Start:

<!-- from assets/aframe-page.html -->
```js
const $ = (id) => document.getElementById(id);
const { THREE } = AFRAME;
const UP = new THREE.Vector3(0, 1, 0);
const sceneEl = document.querySelector('a-scene');
const reticle = $('reticle');

const session = await aframeSession(sceneEl);
// A-Frame's inspector would be fetched from another server if asked for.
sceneEl.removeAttribute('inspector');
```

4. Start from the tap with `await session.start()` first, as on any page.

## The components

| Component | On | What it does |
|---|---|---|
| `quar-ar` | `<a-scene>` | Makes the session from the scene's renderer, scene and camera, and drives it. Attributes: `prefer` (`auto`, `engine`, `webxr`, `preview`), `capture` (photos and video), `cameraPicture` (`wanted`, `needed`), `stage` (a selector; the scene's parent element unless given). They come before the options given to `registerAFrame`. Emits `quar-ready` (`detail.session`) or `quar-error` (`detail.error`) on the scene. |
| `quar-hold` | an entity that is a child of the scene | Held where it is (`session.hold`) whenever the session runs, held again after the world starts afresh, let go when the component is removed. `el.components['quar-hold'].located` says whether the session knows where it is this frame. |
| `quar-reticle` | an entity, usually holding a ring | Put where the line of sight through a point of the view lands, its up along the surface's normal, hidden where nothing is hit. `x`, `y`: a point of the view, 0 to 1; without them, where the person aims (the middle of the view on a phone, a controller's ray on a headset). `on`: `any` (the default), `level` (floors and table tops) or `upright` (walls). `el.components['quar-reticle'].hit` is what it landed on this frame, or null. |
| `quar-pointer` | `<a-scene>` | On a headset, a thin line from the aiming controller to where it lands; nothing on a phone. `colour`, `opacity`. |
| `quar-panel` | `<a-scene>` | On a headset, the page's own controls on a panel in the view, pressed with a trigger (`XRPanel`): `from`, a selector of the page's elements (`[data-xr-panel]` unless given), and `title`. Nothing on a phone. |
| `quar-room-occluder` | `<a-scene>` | On a headset that knows its room (a Meta Quest's room setup), its walls, floor and furniture drawn into the depth only, so that real things hide what stands behind them (`RoomOccluder`; `push`, how much further from the eye each corner is drawn, 0.04 m). Nothing on a phone. |
| `quar-surfaces` | an entity at the origin | Outlines the floors, table tops and walls found. Colours `level`, `floor`, `upright`, and `fill` (the opacity inside, 0.14). |

`aframeSession(sceneEl)` resolves to the scene's session once A-Frame has
started the scene and the session knows its back end; `AFRAME_COMPONENTS`
lists the components' names. A second `registerAFrame` changes nothing.

## Reading the ring, and placing

<!-- from assets/aframe-page.html -->
```js
session.onFrame(() => {
  const hit = reticle.components['quar-reticle'].hit;
  $('place-btn').disabled = !hit;
  const advice = coaching.update();
  const words = advice ? advice.words : hit ? '' : 'Point the camera at a floor, a table or a wall.';
  if ($('hint').textContent !== words) $('hint').textContent = words;
  $('hint').hidden = words === '';
});
```

<!-- from assets/aframe-page.html -->
```js
function place() {
  const hit = reticle.components['quar-reticle'].hit;
  if (!session.running || !hit) return;
  const normal = new THREE.Vector3().fromArray(hit.normal);
  const position = new THREE.Vector3().fromArray(hit.position).addScaledVector(normal, 0.06);
  const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, normal), 'YXZ');
  const degrees = THREE.MathUtils.radToDeg;
  const box = document.createElement('a-box');
  box.classList.add('placed');
  box.setAttribute('width', 0.12);
  box.setAttribute('height', 0.12);
  box.setAttribute('depth', 0.12);
  box.setAttribute('color', '#9a4fd8');
  box.setAttribute('position', { x: position.x, y: position.y, z: position.z });
  box.setAttribute('rotation', { x: degrees(turn.x), y: degrees(turn.y), z: degrees(turn.z) });
  // Kept there while the tracking puts itself right. The box must be a
  // child of the scene: its own position is its place in the world.
  box.setAttribute('quar-hold', '');
  sceneEl.appendChild(box);
}
```

- A placed entity goes straight into `<a-scene>`, not inside another
  entity: its own position is taken for its place in the world. To move it,
  remove `quar-hold`, move it, and add `quar-hold` again.
- Anything an entity contains goes with it: a model (`gltf-model`), its
  animation, a label. Children of the placed entity may be animated freely.
- `quar-reticle="on: level"` keeps the ring off walls, for a page that
  stands things on floors and tables; `upright` for one that hangs them.

## What the components change, and why

- **The camera.** `quar-ar` takes `look-controls` and `wasd-controls` off
  the camera's entity and stands it at the origin (A-Frame stands it 1.6 m
  up): only the session may move it. The session moves the camera's
  *entity*, as A-Frame's own Three.js does in the browser's AR, so read the
  camera's place in the world (`camera.getWorldPosition(...)`), not its
  position within the entity.
- **A-Frame's own AR and sensor prompts.** Put `xr-mode-ui="enabled: false"`
  and `device-orientation-permission-ui="enabled: false"` on the scene, as
  the starter does. The session starts the AR itself from the page's own
  button, and on an iPhone A-Frame would otherwise show its dialog for the
  motion sensors when the page loads, before the tap the session needs.
  `quar-ar` switches both off too, but only once it runs, which may be too
  late.
- **Three.js.** A-Frame 1.8 bundles its own Three.js (r184) and draws with
  it. Use `AFRAME.THREE` in an A-Frame page, and do not load
  `vendor/three.module.min.js` beside it: objects made by another copy of
  Three.js do not mix with A-Frame's. The session imports no Three.js of
  its own, so it works with either.
- **Nothing from other servers.** A-Frame's inspector (ctrl+alt+i, or
  `?inspector=` in the address) is fetched from another server: the
  starter removes the `inspector` component. On an iPhone A-Frame links a
  home-screen icon from its own server unless the page has an
  `apple-touch-icon` link: give the site's own.
- **The renderer.** A-Frame makes its renderer with `alpha: true`, as the
  engine needs to show the camera's picture behind the scene; leave it so.

The session itself is the same as on a Three.js page: `units` and
`onRescale` (held entities grow with the world; other lengths are the
page's to scale), `Coaching`, `photo()` and `record()` with `capture: true`
on `quar-ar`. See [session.md](session.md).
