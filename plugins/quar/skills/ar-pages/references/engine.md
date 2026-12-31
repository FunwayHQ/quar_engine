# The QUAR engine by itself

`engine-page.html` drives the engine's tracker (`Tracker6DoFHandle` in
`quar/pkg/quar_engine.js`) with the page's own camera and sensors, and
draws with Three.js. The AR session does all of this for a page, better
(the engine in a worker on Android, frames read through WebGL where that is
faster, the world levelled, the browser's AR where there is one): use the
engine directly only when the session cannot give what is wanted. Every
method has a comment in `quar/pkg/quar_engine.d.ts`.

## Contents

- Loading it
- The frames
- The motion sensors, raw
- From the engine's axes to Three.js's
- Hit tests and anchors
- Surfaces, up, distances
- When something misbehaves

## Loading it

`import init, { Tracker6DoFHandle } from './quar/pkg/quar_engine.js'`, then
`await init()` once, before the tap (it fetches the `.wasm` beside the
`.js`). A tracker is made for one frame size:
`new Tracker6DoFHandle(width, height)`, and freed with `free()`.

## The frames

The tracker is given frames at the camera's own aspect ratio, never
stretched, about 640 px on the longer side. Its field of view (degrees
along the longer side, 70 by default) should be about right: guessing a
lens narrower than the real one is the costly mistake (on an iPhone, whose
lens is about 70, a guess of 60 put the turn three to five times further
from the gyroscope's), and changing it restarts tracking. With
`tracker.set_finding_the_lens(0.05)` the engine finds it in the first
seconds, by the picture and the gyroscope: read `tracker.get_field_of_view()`
after each frame, and set the page's camera by it. When the picture
comes turned (the phone turned between portrait and landscape) the same
tracker goes on in the same world; a picture of any other shape needs a new
tracker, and starts afresh:

<!-- from assets/engine-page.html -->
```js
function trackerForPicture() {
  const scale = LONGEST / Math.max(video.videoWidth, video.videoHeight);
  const width = Math.round(video.videoWidth * scale);
  const height = Math.round(video.videoHeight * scale);
  if (tracker && frame.width === width && frame.height === height) return;
  const turned = tracker && frame.width === height && frame.height === width;
  if (!turned) {
    clear();
    tracker?.free();
    tracker = new Tracker6DoFHandle(width, height);
    tracker.set_field_of_view(FIELD_OF_VIEW);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  frame = { width, height, context: canvas.getContext('2d', { willReadFrequently: true }) };
  fitView();
}
```

Each frame goes in with the time the camera captured it, which
`requestVideoFrameCallback` gives (`metadata.captureTime`, on the page's
clock); without a time the gyroscope is not used at all:

<!-- from assets/engine-page.html -->
```js
function track(metadata) {
  if (!video.videoWidth) return;
  trackerForPicture();
  const { width, height, context } = frame;
  context.drawImage(video, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  keepForPicture(); // the same frame, for the picture behind the scene
  const now = performance.now();
  const captured = metadata?.captureTime;
  const time = typeof captured === 'number' && captured <= now + 50 && captured >= now - 500 ? captured : now;
  const pose = tracker.process_frame_at(pixels, width, height, time);
  if (!pose) return;

  // Where the camera is and which way it faces, in the world.
  camera.quaternion.copy(turnFromEngine(pose.rotation));
  camera.position.copy(fromEngine(pose.translation));
```

The scene's camera must see what the picture shows: the picture covers the
stage, centred, so the camera's vertical field of view is that of the part
of the frame that shows (`fitView` in the page).

The starter draws the camera's picture itself, behind the scene, from the
frames it gives the engine; the `<video>` stays under the canvas only to
hand out its frames. Shown as the browser plays it, the video is a fault
on an iPhone: Safari puts each camera frame on the screen as soon as it
comes, while the scene for that frame is drawn only once the tracker has
been through it, so the drawing reaches the screen about a frame after its
picture and a hand's tremor shows as the drawing shaking against the
picture while the phone is held still. Each frame given to the engine is
copied into a canvas, which goes up with the next drawing together with
the pose found in it (`fitView` crops it as the stage shows it):

<!-- from assets/engine-page.html -->
```js
function keepForPicture() {
  const { videoWidth: width, videoHeight: height } = video;
  if (!backdrop || picture.width !== width || picture.height !== height) {
    // Three.js keeps a texture at the size of the picture it was first
    // given: a picture of another size needs a new one.
    picture.width = width;
    picture.height = height;
    backdrop?.dispose();
    backdrop = new THREE.CanvasTexture(picture);
    backdrop.colorSpace = THREE.SRGBColorSpace;
    scene.background = backdrop;
    fitView();
  }
  pictureContext.drawImage(video, 0, 0);
  backdrop.needsUpdate = true;
}
```

The session's engine back end does the same (its `backdrop` option,
`'frame'` unless told). A page that draws with another library can use
`CameraBackdrop` from `./quar/quar-sdk.js`, which draws the picture on a
canvas of its own:

- make one at the start (`new CameraBackdrop()`); where its `works` is
  false, `dispose()` it and keep the video;
- put its `canvas` just after the video, styled as the video is (covering
  the stage, `object-fit: cover`);
- call `take(video)` as the tracker's frame is read, and `show(number)`
  with what `take` returned once that frame's pose is on the camera;
- call `draw()` in every frame drawn, just before the scene is drawn.

The engine's own demos draw that way. The shaking was seen on an iPhone;
drawing in step has not been seen on a phone yet.

Reading frames through a 2D canvas on the page's thread is the simple way;
on a slow Android phone it took 77 ms a frame. The session's engine back
end reads them in a worker instead.

## The motion sensors, raw

<!-- from assets/engine-page.html -->
```js
const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;
// An event's own time, on the page's clock (some browsers have stamped
// these events with the time of day instead).
const timeOf = (event) => {
  const now = performance.now();
  return Math.abs(event.timeStamp - now) < 1000 ? event.timeStamp : now;
};
window.addEventListener('devicemotion', (event) => {
  if (!tracker) return;
  const t = timeOf(event);
  const rate = event.rotationRate;
  if (rate && rate.alpha !== null && rate.beta !== null && rate.gamma !== null) {
    tracker.push_rotation_rate(t, rate.alpha, rate.beta, rate.gamma, screenAngle());
  }
  // The accelerometer, with which the engine puts its world in metres
  // once the phone has been moved side to side for a few seconds.
  const a = event.acceleration;
  const g = event.accelerationIncludingGravity;
  if (a || g) {
    tracker.push_acceleration(t, a?.x ?? NaN, a?.y ?? NaN, a?.z ?? NaN, g?.x ?? NaN, g?.y ?? NaN, g?.z ?? NaN, screenAngle());
  }
});
// Which way is up (what tells a floor from a wall).
window.addEventListener('deviceorientation', (event) => {
  if (!tracker || event.beta === null || event.gamma === null) return;
  tracker.push_orientation(timeOf(event), event.alpha ?? NaN, event.beta, event.gamma, screenAngle());
});
```

Why raw: browsers disagree. They have not all named the gyroscope's axes
in one order, and Safari's `accelerationIncludingGravity` has the other
sign from the one the engine first expected. The engine tries every way of reading the gyroscope (two axis
orders, delays from -20 to 150 ms) against the matches in the picture and
uses one only once it explains them (`gyro_status()`: `'none'`,
`'checking'`, `'used'`, `'rejected'`; `gyro_waiting_for()` says why it is
still checking). A reading converted in JavaScript is one it cannot
recognise. A gyroscope that disagrees with the picture is left out, and
tracking is then the camera's alone.

On an iPhone the sensors need the person's permission, asked from inside
the tap, before anything is awaited:

<!-- from assets/engine-page.html -->
```js
const sensors = [window.DeviceMotionEvent, window.DeviceOrientationEvent]
  .filter((kind) => typeof kind?.requestPermission === 'function')
  .map((kind) => kind.requestPermission().catch(() => 'denied'));
```

A browser hands a busy page few sensor readings: below about ten a second
the gyroscope is never used. On a slow phone keep the page's own work per
frame small, or use the session, which runs the engine in a worker.

## From the engine's axes to Three.js's

The pose is the camera's orientation and position in the world (camera to
world). The world is the first frame's camera: X right, Y down, Z ahead.
Three.js has Y up and Z towards the viewer, so Y and Z change sign, for
positions, directions and turns alike:

<!-- from assets/engine-page.html -->
```js
const fromEngine = (v) => new THREE.Vector3(v[0], -v[1], -v[2]);
const turnFromEngine = (q) => new THREE.Quaternion(q[0], -q[1], -q[2], q[3]);
```

The engine's world is not levelled: its up is the first picture's up until
`get_up()` (from the orientation sensor) says otherwise. A page that wants
gravity's up turns the world itself, or uses the session, which does.

Things in the world go straight into the scene, never under an object that
the pose moves, or they follow the camera.

## Hit tests and anchors

`hit_test(x, y)` takes a point in pixels of the frames given (the middle of
the frame is the middle of the screen when the picture covers it centred),
and `hit_test_ray(ox, oy, oz, dx, dy, dz)` a line in the world. Either gives
`{ kind, surface, position, normal, distance, upright, points }` in the
engine's axes, or null.

What is placed goes on an anchor, and the anchor is read again every frame.
The engine revises its own past (a drifted map put right, the world put in
metres, two parts of the map joined), and a thing left at a fixed position
ends up beside the wall it was hung on:

<!-- from assets/engine-page.html -->
```js
for (const { id, holder } of placed) {
  const kept = tracker.anchor_pose(id);
  if (!kept) continue;
  holder.position.copy(fromEngine(kept.position));
  holder.quaternion.copy(turnFromEngine(kept.rotation));
  holder.scale.setScalar(kept.scale);
}
```

<!-- from assets/engine-page.html -->
```js
function place() {
  if (!landing) return;
  const [x, y, z] = landing.position;
  const id = tracker.place_anchor(x, y, z);
  if (id === undefined) return;
  // The box is turned and lifted in the anchor's own terms, the world as
  // it was when the anchor was placed.
  const holder = new THREE.Group();
  holder.position.copy(fromEngine(landing.position));
  const normal = fromEngine(landing.normal);
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.12, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x9a4fd8, roughness: 0.5 }),
  );
  box.quaternion.setFromUnitVectors(UP, normal);
  box.position.copy(normal).multiplyScalar(0.06);
  holder.add(box);
  scene.add(holder);
  placed.push({ id, holder });
}
```

`anchor_pose(id)` is `{ position, rotation, scale, located }`: `rotation`
how the world has been turned under the anchor since it was placed, `scale`
how many times larger it has been made, `located` false while the engine
stands on a part of its map not yet tied to the anchor's (the position is a
best guess meanwhile). When the engine corrects itself, an anchor in view
glides to its place over half a second rather than step there in one frame
(`set_anchor_easing(seconds)`, 0 to have it step). `remove_anchor(id)` lets one go; `reset()` and a new
field of view let go of all of them.

## Surfaces, up, distances

- `surfaces()`: `{ id, upright, floor, centre, normal, outline, area,
  points, thickness, changed, took_over }` for each floor, table top and
  wall found in the map (looked for about five times a second). A surface
  is found only where the map has points on it, after the phone has moved
  a little while seeing it.
- `get_up()`, `up_source()` (`'assumed'`, `'sensor'`, `'told'`),
  `set_up(x, y, z)` for a page without the orientation sensor.
- `units()` is `'assumed'` (the typical point in view `get_scale()` units
  away, 1.5 unless `set_scale` says otherwise) until the accelerometer has
  put the world in metres (`'metres'`); `metres_waiting_for()` (`'motion'`,
  `'readings'`, `'times'`, `'tracking'`, or `''` while measuring) and
  `metres_progress()` say how that stands. The accelerometer goes on
  holding the size: where what is in view has slipped from metres, it is put
  right along the walk, from where it slipped, the camera's place with it
  (`frame_report().metres_slipped`; what is anchored glides to its place,
  so a page that anchors what it places has nothing to do). Rarely, the whole part of the map the camera is on is made larger
  or smaller, with the camera and its anchors (`metres_applied` gives the
  factor, as when the world was put in metres, and `metres_again` is true;
  `metres_measured_again()` counts). `set_scale` afterwards takes the
  world out of metres. `metres_lever()` is where the engine has found the
  accelerometer to sit from the camera (`[x, y, z]`, metres, the camera's
  axes, with the sign the readings come with), whose swing as the phone
  turns it takes out of the measure.
- `get_map_points()`, `get_settled_map_points()`: the map's points, flat.

## When something misbehaves

- `frame_report()` says what was decided for the last frame (turned,
  travelled, held, unmatched, restarted; inliers, parallax, the gyroscope's
  part, mapped points in use; `spread_over`, in the frame a drift was taken
  out along the way the phone walked, over how many keyframes; `eased_px`,
  how large a step of what is anchored a correction would have made).
- `tracked_points()`, `map_point_count()`, `gyro_status()`,
  `gyro_waiting_for()`.
- A pose of `null` means there is none for that frame: draw nothing new.
- Smoothing (`set_smoothing`) is off by default on purpose: on recordings
  from a phone every strength made placed things slide more against the
  picture.
