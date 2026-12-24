# What QUAR does not do yet

Tell the person plainly when a request runs into one of these, and do not
write a page that pretends otherwise. The QUAR repository's
`documentation/LIMITS.md` has the measurements behind each.

## What has been tried where

- **On phones**: an iPhone (Safari, the engine), by recordings replayed
  and by eye: hit testing, walls, a toy rocket on the floor. One Android
  phone, a Galaxy A51 in Chrome, by eye: the same on the browser's AR, and
  on it a photo and a video. QUAR's two A-Frame demos (shapes on surfaces,
  and a toy ship in a tank of water) work on both phones, by their user's
  word (the browsers not said). Everything else has been tried in simulated
  rooms, in replays of those recordings, and in a desktop browser with an
  emulated phone (IWER) or a camera showing a simulated room.
- **Not yet on a phone**: photos and video on the engine
  (so not on an iPhone); following a picture or a label round a bottle; the
  engine in a worker on a slow Android phone, which is what the worker is
  for; distances measured with the accelerometer as they are worked out
  since 2026-12-17 (two checks before, below); hands as they are now placed (below); the camera's picture drawn in step with the scene on the
  engine (since 2026-12-16; before, a hand's tremor showed as the drawing
  shaking on an iPhone); coaching's advice to slow down (`tooFast`, since
  2026-12-16), whose threshold, 3 degrees for each frame the engine tracks
  a second and at most 90 degrees a second (since 2026-12-18; 90 on the
  browser's AR), comes from recordings of a hand looking about, from what
  the engine's optical flow follows and from simulated swings, not from a
  phone (on a slow phone's recordings, tracked at about 8.5 frames a
  second, it would have shown for a third of one 8 s recording and in none
  of another); a
  page that draws by the stencil buffer (the doorway to the sea of the
  `portal` page, since 2026-12-17), and its photos on the browser's AR; a
  glTF model loaded and stood on the floor at its real size (the `model`
  page, since 2026-12-17; the demo that loads the same armchair, and hands
  it to the fingers and to buttons, works on an iPhone): how long a model
  takes to load and to draw on a phone, and how its size comes out there,
  have not been seen; the engine carried through a brisk turn by the
  gyroscope (since 2026-12-17; before that, on an iPhone at 30 frames a
  second, a door on the floor stayed put through a slow and a brisk half
  turn in front of it).
- **Headsets: one demo on a real one, the rest in an emulator.** On a
  Meta Quest 3 the hoop demo (A-Frame) has been seen working by eye
  (2026-12-19: the hoop hung and balls thrown with the trigger, the panel
  in the view pressed, its sounds heard). Everything else only on IWER's
  Meta Quest 3, with its controllers: drawn for both eyes and aimed with a
  controller; a trigger held on a thing `Gestures` has taken drags it;
  hands are taken as controllers are, untried. On a headset's AR, gaze and
  pinch is not followed: the middle of the view is the aim there. **VR**
  (since 2026-12-21, for Apple Vision Pro, whose Safari has VR and no AR):
  the made-up room drawn all round, aimed by looking and placed by a pinch
  (the transient pointer), never tried on a Vision Pro, only on an
  emulated headset with a look-and-pinch the tests make; pages that need
  the camera's picture are not offered it.
  Nothing of the page is shown over a headset's AR view; the panel in the
  view (`XRPanel`, `quar-panel`, `<Panel>`, since 2026-12-19) puts its
  controls there. A Quest's own room (`RoomOccluder`, `roomEmpty`,
  `setUpRoom()`, and things kept between visits with `keep` and
  `bringBack`, since 2026-12-19) has been tried only on the emulated Quest
  3 in its emulated office: not on a real headset.
- **This skill itself** has been run in Claude Code, by its eval cases (in
  a sandbox that can reach GitHub, which cannot run the pages it writes).
  In the Claude app and in Codex it has not been tried yet (since
  2026-12-18): there, where the sandbox lets through `github.com` alone,
  get-quar.mjs fetches through git, which was tried on a computer only, and
  where nothing can be fetched the page is written and the starter
  download named instead.
- **The made-up room** (`?tracking=preview`) says how a page behaves, never
  how tracking does: it never loses its place and is in metres from the
  start.
- **Not at all**: browsers other than Chrome, Samsung Internet and
  Safari; A-Frame other than 1.8.0; Three.js other than r187, which the
  site hosts, and r160, which it hosted until 2026-12-14 (and A-Frame's own
  r184).

## The engine (iPhone, and phones without the browser's AR)

- **Sizes are approximate at first.** One camera cannot measure distance.
  The world's units are taken to be about metres until the person has moved
  the phone side to side for a few seconds with something near in view;
  then the accelerometer puts the world in metres, and goes on measuring:
  where the part of the map the camera is on has clearly come away from
  metres, that part is measured again (`onRescale` is called again; tried
  only in simulation). The first measure has been checked on recordings and
  in simulation, and three times against something of known size, on an iPhone:
  a bank card came out about 7% short (2026-12-16) and an A4 sheet 6.4%
  short (2026-12-17). The way each stretch was worked out took the
  tracker's positions as exact, which makes distances short; it was changed
  on 2026-12-17, and the same sheet then read 11 to 13% long. A phone
  turned as it is swayed moves its accelerometer more or less than its
  camera: in simulation, turned to keep one place in view, distances came
  out 11% long, and slid without turning, right. Since 2026-12-19 the
  engine finds where the accelerometer sits and takes its swing out
  (within 1% in that simulation; not yet tried on a phone). Coach a slide
  that keeps the phone facing the same way (the tape tutorial's words do),
  and have
  lengths marked from above each end. Since the evening of 2026-12-17,
  turning the phone to aim at things no longer makes the engine measure
  again; not yet tried on a phone. On one recording it gave a scale that
  looks wrong and is unexplained. A phone held still, or only turned, is never measured, and
  neither is one whose browser hands the page fewer than about ten motion
  readings a second (seen on the slow Android phone, with the engine on the
  page). A page can give the phone's height above the floor instead
  (`phoneHeight`), which sizes the world once the floor is found: as right
  as that height, and not tried on a phone.
- **Depth needs a step to the side.** Until the phone has moved a little
  sideways the engine has no map, finds no surfaces and lands no hit tests
  on them. Turning on the spot, or tilting down at a floor without moving,
  maps nothing.
- **Surfaces need something on them to see.** A bare white wall or a plain
  floor gives no points, so no surface is found there. An outline reaches as
  far as what has been looked at.
- **The floor is the lowest level surface found.** Until the real floor has
  been in view, a table top can be taken for it.
- **Drift.** Placed things stay put while the camera stays near what it has
  mapped, and drift is taken back out when it comes back to a mapped part
  from about the same side and distance, spread along the way it walked so
  that what was placed early on a walk stays put too (in simulation only). Coming back from the other side,
  or from much further off, the place is not recognised. A brisk turn
  (from about 94 degrees a second at 30 frames a second, 63 at 20, 47 at
  15) is carried through by the gyroscope where it is in use, so that a
  thing walked through and looked back at from the other side stays within
  a few pixels of its place, 25 at worst (in simulation only); a turn a
  little slower than that, any brisk turn without the motion sensors, and
  any brisk turn on a phone that tracks fewer than 13 frames a second can
  still lose the place until a mapped side is seen again. After a fast
  swing that smears the picture, a placed thing can be drawn at a best
  guess (`located` false) until its surroundings are seen again. A rough
  walk costs a few pixels while it lasts.
- **Without the motion sensors** (refused, or a laptop), a flat scene that
  fills the picture, such as a floor, is read wrongly: travel is taken for
  turning. Rooms with depth in them track.
- **Slow phones.** On a Galaxy A51 the engine took 55 to 58 ms a frame on
  the page (8 to 9 frames a second); an iPhone takes 3 to 5 ms. The session
  runs the engine in a worker on Chromium's browsers (Chrome, Samsung
  Internet) so that the page keeps its sensor readings coming: on that phone
  60 a second came where there had been 5 or 6, and the gyroscope came into
  use, but only 5 frames a second were tracked, and what was placed drifted
  (2026-12-16, the engine asked for in the address). The engine takes less
  than half as long a frame since 2026-12-23, not yet tried there. The camera's picture is drawn in step with
  the scene, so where the engine falls behind the camera the picture moves
  at the engine's pace.
- **No light estimate.** Light is estimated on the browser's AR only.

## The browser's AR (Android with ARCore)

- Photos and video need camera access, which the browser may ask the
  person about, or refuse; where it is refused there are none.
- Surfaces come from the browser's plane detection where it offers that;
  the browser may report no planes while its hit tests still land.
- The browser decides whether the page's own buttons can show over the AR
  view (`can.overlay`); where they cannot, a tap on the view is the only
  input (`onSelect`).
- Once, on the Galaxy A51, the browser's AR view went black for every page
  (the WebXR project's own sample included) until the phone was restarted.
  Worth trying before blaming a page.

## Neither back end

- Nothing is shared between phones: no multi-user AR. On a phone nothing is
  kept between visits either: no saved anchors, maps or scenes. (A Meta Quest
  keeps anchors: `keep` and `bringBack`, tried only in an emulator.)
- No body tracking. On a phone, no depth of the real scene, so real things do
  not hide virtual ones (a page can draw a stand-in for a known real object
  into the depth buffer only, as QUAR's bottle label demo does; the face
  and hands modules hide what is behind a head or a hand, and the sky
  module draws only where the sky is). On a Meta Quest `RoomOccluder` hides
  them behind the room the headset knows, tried only in an emulator.
- Gaussian splats are drawn on QUAR's site by World Labs' Spark 2.4.0
  (MIT), hosted with it, in a demo and a tutorial (2026-12-18): a splat in
  PLY or SPZ stood on the floor, moved, turned and sized with `Gestures`
  (`take(object, box)`, given the box its splats give). This skill does not
  set up splat pages: `get-quar.mjs` fetches neither Spark nor a splat.
  Seen on an iPhone and an Android phone, by eye (2026-12-18). A splat of
  about 800,000 splats was drawn 13 times a second on an iPhone 13 Pro;
  on a phone the demo and the tutorial now draw one of more than 250,000
  lighter (Spark's level of detail, `createLodSplats` and `lodSplatCount`
  250,000, at 1.5 pixels to the page's): 37 to 41 times a second there
  (2026-12-20), coarser close up. The number of splats drawn costs a
  phone more than the pixels do. That number is now fitted to each phone
  as it draws (about 36 frames a second; `lodSplatCount` changed as the
  frames come), not yet tried on a phone.
- Faces and hands are optional modules, apart from the AR session, on
  Google's MediaPipe (0.10.35), which runs in the page. `quar-face.js` has
  a session of its own for the front camera (`FaceSession`) and A-Frame
  components (`registerFaceAFrame`); its demo has been seen working on an
  iPhone and an Android phone, and it has been measured only in a desktop
  browser with a drawn head. `quar-hands.js` looks for hands in the camera
  of the AR session or of a face session (`Hands`, `registerHandsAFrame`).
  On its first try on a phone a watch on the wrist sat off it and too
  small; how a hand is placed was redone the same day, and on a second
  try the strap sat on the wrist but narrower than it; on a third, the
  watch sat on the wrist but at times too large, and shook. A hand's pose
  is now filtered, the forearm measured once in the camera's picture with
  what goes round it sized to it, and the arm's own line followed where
  the wrist bends (`hand.forearm.position` and `rotation`, and
  `at: 'forearm'`), which a phone has not yet shown; the rest has been
  measured only in a desktop browser with drawn hands and on the emulated
  WebXR phone. Both are new (2026-12-15). On a fourth try (2026-12-16) the
  watch went when the phone was brought close to look at it, and often
  sat on the edge of the wrist: a hand lost while its arm is still in the
  picture can now be kept (`attach(…, { whenLost: 'stay' })`,
  `keptHand(side)`), and hands are placed by the palm as the model marks
  it (2.8% too far on drawn hands, against 7.1%). On a fifth try
  (2026-12-16) that was better, but the demo's watch strap was at times
  cut off just past its case: the hider (`HandOccluder`) had grown to the
  arm measured while the strap stayed round an average arm. Size what
  goes round the arm from the same `hand.forearm.radii` the hider takes,
  as the hands tutorial's band does. Not yet on a phone since.
- The sky is a third optional module (`quar-sky.js`, 2026-12-16), on the
  same MediaPipe with 8th Wall's sky model (MIT): it finds the sky in the
  AR session's back camera (`Sky`, `SkyMask`, `SkyLayer`,
  `registerSkyAFrame`), so that a new sky and things far off are drawn
  only where the real sky is. It has been seen on a phone once, at dusk
  (2026-12-16): found through bare trees, but with the branches blotchy,
  since the model looks at a small picture. On night panoramas a clear
  night sky is found well, and a cloudy city sky lit orange by street
  lamps hardly at all. Otherwise it has been measured only in a desktop
  browser on panoramas and on the emulated WebXR phone.
- Places on a map are a fourth optional module (`quar-geo.js`,
  2026-12-20): `Geo` lays the AR session's world on the map from the
  phone's GPS and compass (the World Magnetic Model inside it puts magnetic
  north right), and keeps things at a latitude and longitude on the ground
  the session has found (`geo.place`), or says where a place in the world
  is on the map (`geo.toPlace`). It is made before the tap and started from
  it beside `session.start()`, without waiting. Where a thing stands is as
  right as the GPS, a few metres out of doors; a compass near steel points
  wrong until the phone has walked a few metres. There is no visual
  positioning. Not yet tried on a phone or out of doors: only in a desktop
  browser with the GPS and compass emulated, on the engine, on the emulated
  WebXR phone and in the desktop preview. get-quar.mjs does not fetch it,
  so `--page` does not offer the tutorial's page (`places`): point the
  person to the tutorials' starter download, which holds it, to the
  tutorial "Things at places on a map", and to the SDK's README ("Places
  on a map: an optional module").
- get-quar.mjs fetches none of the three MediaPipe modules, nor MediaPipe
  or the models, and this skill has no starter page for them: point the person
  to the site's demos (`face-demo.html`, `hands-demo.html`,
  `sky-demo.html`), to the tutorials' downloads ("Download faces and
  hands", "Download the sky"), which hold each module with MediaPipe and
  its model, and to the SDK's README ("Faces: an optional module",
  "Hands: an optional module", "The sky: an optional module"). Do not
  write a face, hands or sky page from memory.
- Shoes on a person's feet are an optional module as well (`quar-shoes.js`,
  with Google's Objectron), tried on an iPhone by eye only and nowhere else:
  get-quar.mjs does not fetch it. Point the person to the demo
  (`lacelight.html`), to the tutorial "A slipper over your shoe" and to its
  download ("Download the shoes"), which holds all of it.
- QR codes: versions 1 to 6, digits, capitals and bytes. Image targets:
  register the picture at about the camera frame's size; a picture seen
  larger than it was registered is not found. A label round a bottle or cup
  must be told the object's shape.
- QUAR is not published on npm or a CDN; get-quar.mjs is the way to get it.
