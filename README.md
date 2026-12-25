<p align="center">
  <a href="https://engine.quar.pro/">
    <img src="docs/assets/quar-logo-card.svg" alt="QUAR Engine" width="420">
  </a>
</p>

# QUAR Engine

**An open-source WebAR SDK: markerless AR in the browser on iPhone and Android, with camera tracking in Rust and WebAssembly**

**Landing page, with a live tracker and all the demos: [engine.quar.pro](https://engine.quar.pro/)**

**New to AR? The [tutorials](https://engine.quar.pro/tutorials/) go from a first page to a 3D model of your own (glTF) and things on floors, walls, QR codes, pictures, things at places on a map, faces, hands, shoes and the sky, keeping a page fast on a slow phone and testing it without one, with a starter folder to download**

[![Rust](https://img.shields.io/badge/Rust-1.87+-orange.svg)](https://www.rust-lang.org/)
[![WASM](https://img.shields.io/badge/WebAssembly-Ready-blueviolet.svg)](https://webassembly.org/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![CI](https://github.com/FunwayHQ/quar_engine/actions/workflows/ci.yml/badge.svg)](https://github.com/FunwayHQ/quar_engine/actions/workflows/ci.yml)

<p align="center">
  <a href="https://engine.quar.pro/#demos">
    <img src=".github/quar-demos.gif" alt="Eight moments from QUAR's demos, four at a time: a toy rocket on a table, a door onto the sea, a kart race, mini golf on a felt course, a fish landed on the ice, a glass well of falling blocks." width="720">
  </a>
  <br>
  <sub>The demos as they run in their made-up room on a computer (<code>?tracking=preview</code>), not filmed on a phone.</sub>
</p>

QUAR Engine works out how a phone is moving from its camera picture, helped by its gyroscope where there is one: rotation and position (6DoF), with no markers and no app to install. It is written in Rust, compiled to WebAssembly (about 296 KB gzipped), and runs entirely on the device.

Its TypeScript SDK puts the engine and the browser's own AR (WebXR) behind one AR session. A page written on it runs on the engine on an iPhone, and on the browser's AR on an Android phone that has Google's ARCore.

Optional modules sit beside the core, each a file of its own that a page loads only if it needs it. The first is for faces: glasses, hats, masks and make-up on the front camera's picture. The second is for hands, with either camera: a watch on the wrist, a flame in the palm, sparks from the fingertips. The third is for the sky: a starry night, snow or balloons where the real sky is, behind roofs and trees. These three run on Google's MediaPipe in the page itself; the sky's model is 8th Wall's own. The fourth is for places on a map: things given a latitude and longitude, from the phone's GPS and compass lined up with the tracking. The fifth is for feet: the shoes a person is wearing are found by Google's Objectron, in the page itself, and other shoes drawn over them.

Coming from 8th Wall? [QUAR Engine and 8th Wall, compared](https://engine.quar.pro/compare/8th-wall.html) sets the two side by side, from each one's own pages, and [From 8th Wall to QUAR, part by part](https://engine.quar.pro/compare/from-8th-wall.html) says what each part of a page becomes. Using AR.js? [QUAR Engine and AR.js, compared](https://engine.quar.pro/compare/ar-js.html) does the same.

[How QUAR is built](https://engine.quar.pro/architecture/) draws the engine, the SDK and how a page uses them, in six drawings, the optional modules for faces, hands, the sky and places on a map among them.

## Features

Working, and checked against simulated scenes with known answers:

- **6DoF tracking** from the camera: FAST-9 corners, pyramidal Lucas-Kanade flow, five-point relative pose inside MSAC with nonlinear refinement, keyframe-relative pose
- **A map that holds the pose in place** - points seen from two places far enough apart are placed in the world, the pose is fitted to where they appear, and points that left the view are recognised when they come back. Going round the same path six times, the simulated room's cube stays within 3 px of where it belongs (it used to end 12 px off)
- **Gyroscope for rotation** - tells a turn from a step sideways, which a camera alone often cannot, and keeps the orientation going when the picture gives nothing to hold on to. Browsers disagree about the gyroscope's axes and timing, so the engine weighs every way of reading it against the picture (which of them explains how the tracked points moved, as a turn or as a turn and a step) before using one, and leaves the gyroscope out if none does. A page can hand back what was found last time (`set_gyro_reading`), and the gyroscope is then in use from the first frame
- **Checked on recordings from a phone** - a session can be recorded on the device and replayed bit for bit on a laptop, where a tool measures how far virtual objects would slide against the picture
- **QR codes** - found on light or dark backgrounds, turned or tilted; read up to version 6 (41 modules a side: digits, capitals, bytes, with error correction); located with their distance and tilt. Checked against codes written by an independent encoder
- **Distances in metres from the accelerometer** - one camera cannot measure distance, but the phone's accelerometer can say how far the phone moved. Given its readings raw (`push_acceleration`), the engine compares them with its own account of the motion over stretches of two seconds, and once four agree it puts its world in metres (`units()`), anchors and surfaces included. It takes a few seconds of moving the phone side to side. It goes on measuring: where the part of its map the camera is on later comes clearly away from metres (most likely a part mapped after the picture was lost, whose scale it could only guess), that part is measured again (in simulation only, so far). In two simulated rooms a metre of travel then comes out as 0.994 and 1.043; on the iPhone recordings in which the phone travelled, it measured after 6 seconds or so. Checked against something of known size three times, live on an iPhone: the tutorials' measuring tape read a bank card about 7% short (2026-12-16) and an A4 sheet 6.4% short (2026-12-17). The way each stretch is worked out was then changed (2026-12-17): it had taken the tracker's positions as exact, and their errors made distances short. The same sheet then read 11 to 13% long, and differently each time it was marked again. In simulation a phone turned as it is swayed made distances long (11% where it turns to keep one place in view; slid without turning, they came out right), and turning the phone from one end of a thing to the other could make the engine measure distances again between two markings. Since the evening of 2026-12-17 it measures again only from moments in which the phone travelled, and the tape asks for a slide without turning. Since 2026-12-19 the engine finds where the accelerometer sits from the camera (`metres_lever()`) and takes its swing out: in simulation the phone turned to keep one place in view then measures within 1%, and on the iPhone recordings the accelerometer is found 2.4 to 7.3 cm to one side of the camera, the same side every time. Not yet tried on a phone. The [distance check](https://engine.quar.pro/distance-check.html) demo sets the phone's distances against a printed QR code of known size as the phone moves (in a simulated room the engine's came out from 6% short to 4% long over four runs, on an emulated phone the browser's within 0.1%; not yet tried on a phone)
- **Scale from a known target** - a QR code or image target of known size, seen from two places, tells the tracker how many of its units make a metre
- **Image targets** - a known picture is found (ORB matching, RANSAC homography, planar pose), then followed from frame to frame: its points are carried on by optical flow and measured against the picture itself, which places it more exactly than finding it afresh (corners about 0.1 px out against 0.7 to 0.9) at less than half the cost. Several pictures can be registered; those not in view are looked for in turn. A picture wrapped round a bottle or a cup (a cylinder or a cone) is found and followed too, with the object's pose and the label's curved outline. Measured on drawn pictures, not yet on a phone
- **Floors, table tops and walls** - the engine finds the flat parts of the scene in its map, level ones and upright ones, each with an outline and a number that it keeps, and says what a line of sight lands on (`surfaces()`, `hit_test(x, y)`). Which way is up it learns from the phone's orientation sensor, given raw like the gyroscope. In a simulated room the floor, a table and two walls come out within 2 degrees of how they lie and 2% of where they are; on the recordings from a phone it finds the floors, a desk top, a shelf front and a monitor
- **What is placed stays where it was put** - a place handed to the engine as an anchor (`place_anchor`) is carried along whenever the tracker corrects its map. In simulated rooms a thing hung on a wall is within a pixel of its place after the phone has turned to another wall, been walked along it with footfalls that jolt it, and turned back; and after two swings of the arm fast enough to smear the picture, a thing stood on the floor and one hung on a wall are both within 2.5 px of theirs. When the tracker corrects itself, a thing in view glides to its place over half a second rather than jump there (seen only on recordings and in simulated rooms so far, not yet live on a phone)
- **Finding its place again** - after the picture is lost (a hand over the lens, a phone put down and picked up a step away), the tracker recognises what it mapped wherever the camera now is, and takes its place from it; what was placed goes back to its place. Every mapped point keeps a description of how it looks (ORB, turned upright by gravity, at four sizes), and the place comes from three recognised points at a time (P3P), checked against the gyroscope and against the rest of the map. In simulated rooms, after a hand covered the lens for three seconds while the holder walked a metre back and most of one aside, what was hung is within 0.2 px of its place, with or without the motion sensors; in another room made the same way the tracker is not fooled. Not yet tried on a phone
- **One AR session for iPhone and Android** - the SDK's `ARSession` runs on this engine, or on the browser's own AR (WebXR) where the phone has it, and reports the same thing on both: a level world with its origin where the phone started, floors, table tops and walls, what the middle of the screen lands on, and objects held in place. On WebXR the units are metres. The demos that place things are built on it. Checked with an emulated WebXR phone (IWER, Meta's emulator, standing in a furnished office)
- **Coaching** - the SDK's `Coaching` says what the person holding the phone should do next, one thing at a time: point at something with more detail, look back at what was placed, move a little to one side so the engine sees depth, find a floor or a wall, move side to side to measure distances. The demos show it beside a small phone making the motion asked for. How helpful its words are on a phone has not been judged
- **Photos and video** - the session takes a photo of what it shows, the camera's picture and the scene together, or records it as a video (MP4 where the browser makes it, else WebM). On the browser's own AR only where it hands its camera picture to the page; which way up that picture comes, the session learns from how it moves as the phone tilts. The demos that place things have a shutter and a record button. Checked in headless Chromium and on the emulated WebXR phone; tried on a Samsung Galaxy A51 on the browser's own AR, and on no iPhone yet
- **A-Frame** - the same session runs in an A-Frame scene, through seven components: among them one on the scene, one that keeps an entity where it was put, a ring that lands where the middle of the view does, the outlines of the surfaces found, and a headset's pointer and panel. A-Frame 1.8 is hosted with the site, and two demos are written in it (shapes put on surfaces, and a toy ship in a tank of water). Checked on the engine and on the emulated WebXR phone, and both demos seen working on an iPhone and on a Samsung Galaxy A51
- **React** - QUAR's npm package (`quar-engine`, not on npm yet) has a layer for React Three Fiber, `quar-engine/react`: the session runs in the `<Canvas>`, `<Held>` keeps what is placed where it was put, `<Reticle>` follows where the person aims, and hooks give how the session stands (`useAR`) and its advice (`useCoaching`). `quar-engine/load` loads the engine packed with it and makes the worker its tracker runs in, as Vite builds it. Two demos (sticky notes on walls, and a room planner with ten pieces of furniture) and a tutorial (a Vite project) are written with it. Checked in headless Chromium in the made-up room, on the engine and on the emulated WebXR phone and headset. Both demos work on an iPhone (on the engine); the tutorial's page and Android are not yet tried
- **Faces, an optional module** - `quar-face.js`, a file of its own, runs Google's MediaPipe (release 0.10.35, hosted with the site, as is its face model) on the front camera's picture in the page: each face's place and turn, its 478 points in metres and 52 expression weights; things kept on a face or on one of its points; the face's own surface to paint (a mask, make-up); and the head hiding what is behind it. Photos and video are saved as others see the face, while the view is shown as a mirror would. A-Frame components too. Checked in headless Chromium against a drawn head whose every point is known: its points lie on average 2.9 to 3.7% of the distance between the eyes from where they are drawn, and its distance is within 1 to 3.5%. Seen working on an iPhone and on Android
- **Hands, an optional module** - `quar-hands.js`, another file of its own, runs MediaPipe's hand model in the page on the camera of a session the page already has: the AR session's back camera (on the engine, and on the browser's AR where it hands its camera picture over) or the face session's front camera. For each hand: which hand it is, its 21 points in the session's world, the wrist and the palm with the hand's own axes, how open it is and how far apart thumb and finger are; things kept on a hand or on one of its points; the hand and forearm hiding what is behind them. A-Frame components too. Checked in headless Chromium against drawn hands whose every point is known: their points lie 5.4 to 6.8% of the palm's length from where they are drawn, and their distance within 10% of an average hand's (within 15% for hands lying tilted away, as on a table); on the emulated WebXR phone, 5.5%. Tried four times on a phone (see below). The forearm is measured in the camera's picture, and where it runs: the watch's strap and the hand's hider go round the arm as seen, along it where the wrist is bent; a hand keeps its side while the model wavers. On one person's phone video, run on a laptop, the arm measured 1.2 to 1.35 times an average one with the palm up, and the hand was called a left one throughout, where it had been called a right one for a moment twice. A hand lost from view while its arm is still in the picture can be kept, with what is on it (`whenLost: 'stay'`); that, and the hand placed by its palm as the model marks it (2.8% too far typically on the drawn hands, where it was 7.1%), were seen on a phone in the fifth try (see the limits below)
- **The sky, an optional module** - `quar-sky.js`, a third file of its own, runs 8th Wall's sky model (MIT licence; the model their sky effects ran) on MediaPipe's runtime, in the page, on the back camera of the AR session: on the engine, and on the browser's own AR where it hands its camera picture over. Each look is turned so that the sky is at the top whichever way the phone is held, steadied from look to look, and written into a map of the world's directions, so that the sky behind the person, or at the edge of the view, is still known. `SkyMask` hands Three.js where the sky is, so that a new sky (`SkyLayer`), or anything far off, is drawn only there, behind roofs and trees. A-Frame components too. Checked in headless Chromium on a real park's panorama (CC0) shown as the camera's picture: the share of the picture that is sky within 0.01 of the panorama's own, on the engine and on the emulated WebXR phone. Seen once on a phone, at dusk in a park
- **Places on a map, an optional module** - `quar-geo.js`, a fourth file of its own, lays the AR session's world on the map: the phone's GPS (`watchPosition`) and compass (`deviceorientationabsolute`, or Safari's `webkitCompassHeading`), magnetic north put right to true north with the World Magnetic Model, paired with the poses the session tracked at the same moments; things kept at places glide as the fit gets better, and a walk of some metres between fixes says which way north is better than a compass near steel can. `geo.place(thing, { latitude, longitude })` stands a thing at a place on the ground the engine has found (on the engine the world's size is fitted against the GPS as well, held to the session's own measure as far as that deserves: metres from the accelerometer, the phone's height, or a guess), `toPlace` gives a place's latitude and longitude, `distanceTo` and `bearingTo` how far and which way. A page that does not load it never asks for the location. Three demos (signposts to cities, notes left at a place, a treasure hunt) and a tutorial. Checked in headless Chromium with the GPS and the compass emulated, on the engine, on the emulated WebXR phone and in the desktop preview, where it stands in for both. Not yet tried on a phone or out of doors.
- **Feet, an optional module** - `quar-shoes.js`, a fifth file of its own, runs Google's Objectron (its model of sneakers, hosted with the site) in the page, in a worker where the browser allows it, on the back camera of the AR session. It finds the shoes a person is wearing, left and right, and sets each on the floor the session has found: where it is, how it is turned, how long it is, and when it comes down (`onStep`). `WornShoe` puts a model on a foot and hides what the leg and trousers hide. Tried four times on an iPhone, by eye, in earlier versions; what was put right after the last try has not been seen on a phone. Slippers are found only sometimes, socks and bare feet not at all; not tried on Android
- **Lighting estimation** - ambient and directional light, colour temperature
- **Feature detection and ORB descriptors** - 256-bit binary descriptors with Hamming distance matching

### Limits to know about

- **The field of view must be about right.** The tracker assumes 70 degrees along the longer side of the frame, which is what an iPhone's main camera measures. Assuming a lens 10 degrees too narrow makes the pose several times shakier (too wide costs little); set it with `set_field_of_view`. `tools/replay.mjs --fov-search` finds it from a recording.
- **Scale is relative until the accelerometer has measured it.** One camera cannot measure distance, so positions are scaled so that the typical scene point is `scale` units away (1.5 by default; `set_scale` changes it). Given the accelerometer, the engine puts its world in metres once the phone has been moved side to side for a few seconds; held still, or turned on the spot, it never does, and on a phone whose page is handed fewer than about ten readings a second it cannot. It goes on measuring, and a part of the map that comes clearly away from metres is measured again; that has been tried only in simulation, since the recordings end too soon after the first measure to show it (on one, a single later stretch said the scale had drifted 6%). Against something of known size it has been checked three times, on an iPhone: a bank card and an A4 sheet came out 6 to 7% short; the way each stretch was worked out took the tracker's positions as exact, which makes distances short, and once it was changed (2026-12-17) the sheet read 11 to 13% long. The accelerometer sits a few centimetres from the camera, and a phone turned as it is swayed moves the one more than the other: in simulation a phone turned to keep one place in view made distances 11% long. Since 2026-12-19 the engine works out where the accelerometer sits, from how its readings and the tracker's turning go together, and takes that out (within 1% in that simulation), holding it within a few millimetres of the camera along the line of sight, as a phone is thin. The tutorials' measuring tape asks for a slide that keeps the phone facing the same way; not yet tried on a phone. Before it measures, a page can say how high the phone is held above the floor (the SDK session's `phoneHeight`): once the floor is found, the world is sized by it, as right as that height (not yet tried on a phone).
- **Drift is held down, not removed.** The map keeps the error from growing while the camera stays near what it has mapped, and when the camera comes back to a part of the map it had looked away from, the drift picked up meanwhile is taken out again, wherever in the picture that part appears, provided it is seen from about the side and from a distance not too unlike the one it was mapped from. After the picture is lost, or while the pose rests on nothing it mapped, the map is recognised anywhere in the picture (see above), if it is seen from about the side and from between half and twice the distance it was mapped from. After a walk round a room, what was mapped at the start is found again wherever it appears in the picture, and the drift gathered on the way is taken out (its scale too, where that has drifted). The correction is spread along the way the phone walked, so what was mapped and placed early in the walk moves by little: in simulated walks round a room, a thing hung early came back within 2 px of its place, where moved with everything mapped since it was up to 95 px off. Where the walk was broken (the picture lost on the way, say), what was mapped since moves in one piece, and what was placed early in it can be off its place until its surroundings are seen again. Coming back from the other side, the map is not recognised, and tracking goes on from wherever it thinks it is. A rough walk, with footfalls that smear the picture, costs a few pixels while it lasts.
- **What is placed has to be put on an anchor.** A thing left at a fixed position stays there while the map around it is corrected, and ends up beside its place. Parts of the map that were never seen together (the floor before a fast swing of the arm, the wall after it) stay apart, and a thing anchored on one is drawn at a best guess while the tracker is in the other.
- **Anchors and the newest repairs of the map have been tried on a phone only by eye** (finding a part of the map again anywhere in the picture, putting slipped points back): on an iPhone the wall and rocket demos, which keep what they place on anchors, work. Taking out the drift of a walk round a room, and spreading it along the walk, have not been tried on a phone at all. They are measured in simulated rooms and on replays of the recordings.
- **A surface is mapped only while the camera travels,** and only where it has something on it to see. Turning or tilting on the spot gives no depth, so a floor seen only that way is not found, and the demos fall back on a set distance; a bare white wall gives the tracker nothing to hold on to. The lowest level surface found is taken for the floor, so a table top carries that mark until the real floor has been mapped.
- **Surfaces have been tried on a phone only by eye.** On an iPhone, hit testing, walls and the rocket work. They are measured in simulated rooms and on replays of the recordings.
- **Without a gyroscope, a flat scene is read wrongly.** A camera passing over a floor that fills the picture cannot tell travelling from turning by the picture alone; in simulation the orientation ends up to 22 degrees off. With the gyroscope the same path is tracked to within 0.3 degrees. A page that is refused the motion sensors tracks rooms with depth in them, not bare floors.
- **Real-phone evidence is thin.** Seven recordings from one iPhone, replayed on a laptop, and what was seen on two phones; besides that, simulated scenes and desktop Chrome. On Android (a Samsung Galaxy A51) the engine ran and tracked on the page at about 10 frames a second, with the gyroscope unchecked because the busy page was handed too few of its readings; the toy rocket and the wall demo work there on the browser's own AR. The AR session now runs the engine in a worker on such browsers, which reads the camera's frames itself and leaves the page free to be handed the readings. On the A51 (2026-12-16, one screenshot) that brought the motion readings to 60 a second and the gyroscope into use there for the first time, while the frames tracked fell to 5 a second of the camera's 9 (the engine and the reading of each frame take about 130 ms in the worker): too few, and what was placed drifted. The demos take `?video=` and `?frames=` with `?tracking=engine`, to try lighter frames there. Recordings from real devices are very welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).
- **Faces have been seen on two phones, by eye.** The face demo works on an iPhone and on an Android phone (2026-12-15); nothing was measured there. Everything measured is from headless Chromium on a laptop, on a drawn head, with MediaPipe on the processor. Sizes and distances are those of an average face (MediaPipe fits its mean face to what it sees), so a large face is taken to be nearer than it is. The module needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later), and a first visit downloads about 7 MB.
- **Hands have been tried five times on a phone.** First the watch on a hand lying back up stood off the wrist and too small. How a hand is placed was redone the same day (its tilt and distance from where the wrist and knuckles are seen); on the second try, on a hand held palm up, the watch's strap sat on the wrist but was drawn narrower than the wrist. The forearm was then measured in the picture and the watch sized to it; on the third try the watch sat on the wrist but was at times too large, and shook. A hand's pose was then filtered, the arm's width set once, the watch's case drawn at a real watch's size with its strap round the arm, and the arm's own line followed where the wrist bends; on the fourth try, with all of that, the watch went when the phone was brought close to look at it, and often sat on the edge of the wrist. A hand lost from view is now kept while its arm is still in the picture, with the watch on it, and a hand is placed by its palm as the model marks it; on the fifth try that was better, the watch staying on the wrist with the phone brought close, but its strap was at times cut off just past the case, which is now put right and has not yet been seen on a phone. A watch kept while the hand is out of view does not see the arm move along its length, so it can stay off the wrist for about a second. Finding the arm needs its skin seen just behind the wrist: with a sleeve down to the wrist the arm stays an average one, straight on from the hand. One camera cannot see a bend towards it or away from it, so the arm is taken to bend as little as the picture allows, and a new bend is followed about half a second late. The hands demo's "Points" view shows what the model finds, and the hand as it is placed from it. A palm facing the camera and turned to one side can still be read as turned to the other. Everything measured is from headless Chromium on a laptop, on drawn hands, with MediaPipe on the processor, where the model took 82 to 116 ms a frame. Every hand is taken to be an average one (9.8 cm from the wrist to the knuckles), so a child's hand is taken to be further off than it is. On the browser's own AR the hands need camera access, which only some phones grant, and the page has to learn which way up the browser hands its picture over, from a little turn of the phone, before the first hand is found. A first visit downloads about 11 MB.
- **The sky has been seen on a phone once, at dusk** (2026-12-16): in a park it was found through bare trees, but the model looks at a small picture, so thin branches were taken for sky and clumps of twigs for not-sky, and what was drawn there came out blotchy. On night panoramas a clear blue night sky is found well, while a cloudy city sky lit orange by street lamps is hardly found, and dark cloud overhead or a starry sky is often missed. Everything else measured is from headless Chromium on a laptop, on panoramas, with the model on the processor (about 28 ms a look there, three looks a second). The sky is found in the back camera's picture only: on the browser's own AR that needs camera access, which only some phones grant, and a little turn of the phone, so that the page learns which way up the picture comes. Everything drawn in the sky is far off, so it stands in the same directions as the phone moves; nothing is placed on the ground but the snow's cover. A first visit downloads about 16 MB with QUAR and Three.js (about 6.5 MB from a server that compresses what it sends).
- **Places on a map have not been tried on a phone or out of doors.** Where a thing stands is as right as the GPS: a few metres out of doors at best, tens of metres indoors. A compass near steel, a car or the phone's own magnet points wrong until the phone has walked a few metres between GPS readings. There is no visual positioning system: nothing is recognised from the place itself.
- **The browser's own AR has been tried on one phone.** On a Samsung Galaxy A51 the wall and rocket demos work on it. Beyond that it is tested against an emulator, which does not cover the page shown over the AR view, taps on the view, light estimation, or how well ARCore itself tracks. Where the browser grants camera access, the QR anchor demo reads codes in the browser's camera picture; that is tested with camera access emulated, and not yet tried on a phone. The image target demo does the same with pictures, tested the same way. The QR detection demo stays on the engine everywhere.

## Live Demos

Start at the **[landing page](https://engine.quar.pro/)**: it runs the tracker on a simulated room in your browser, no camera needed, and links to every demo. The demos themselves use the camera, so they are best opened on a phone:

| Demo | What it shows |
|------|---------------|
| [6DoF tracking](https://engine.quar.pro/6dof-demo.html) | The full tracker: a world-locked cube, position, heading and map points |
| [AR cube](https://engine.quar.pro/ar-demo.html) | A cube on a level grid |
| [Hit testing](https://engine.quar.pro/hit-testing.html) | The floors, table tops and walls the engine finds, outlined; markers placed on whichever the ring lands on (an assumed floor until one is found) |
| [Walls](https://engine.quar.pro/wall-demo.html) | Point at a wall with something on it, step sideways, and hang a picture on it |
| [Your own 3D model](https://engine.quar.pro/model-demo.html) | An armchair on the floor at its real size, in the fabric you choose, or a GLB or glTF model of your own, read on the phone and sent nowhere. Move it with a finger, turn it and pinch it larger or smaller with two, or do both with buttons; its size is said as a share of its real size. Works on an iPhone; not yet tried on Android |
| [Gaussian splats](https://engine.quar.pro/splat-demo.html) | A potted plant as a Gaussian splat, made on this project's own machine from a free (CC0) model, at its real size on your floor, or a splat of your own in PLY or SPZ, read on the phone and sent nowhere. Moved, turned and sized as the model is. Drawn by World Labs' Spark. Seen on an iPhone and an Android phone |
| [Roundkeep](https://engine.quar.pro/roundkeep.html) | A thing scanned into a Gaussian splat, all of it on the phone: put a ring round its foot and walk round it in small steps, after a phone drawn in the room that shows where to hold yours next, high and low; whenever it is held still, a picture is taken. QUAR's engine says where the camera was, and Splat.js (MIT) trains the splat on the phone's graphics chip, some minutes. Trim it, sharpen it, save it as .spz or .ply, make a video of it turning, keep it on a shelf on the phone, stand it in your room at its size. An example is made without a camera. Nothing is uploaded. Needs WebGPU (iOS 26, or Chrome on Android 12). An earlier version was tried on an iPhone; this one not yet |
| [Toy rocket](https://engine.quar.pro/rocket-demo.html) | Stand a rocket on the floor, launch it, follow it up; it lands by parachute |
| [A-Frame scene](https://engine.quar.pro/aframe-demo.html) | The same session in a scene written in A-Frame: put shapes on a floor, a table or a wall |
| [Toy ship](https://engine.quar.pro/ship-demo.html) | A small tank of water on a table or the floor, with a toy steamer sailing round an island in it; make waves and watch it rock. Written in A-Frame |
| [A hoop on your wall](https://engine.quar.pro/hoop-demo.html) | A mini basketball hoop hung on a wall of your room: swipe up to shoot, the ball bounces off the rim, your floor and your walls, and the board keeps the score. Written in A-Frame. Not yet tried on a phone; seen working on a Meta Quest 3 |
| [Sticky notes on walls](https://engine.quar.pro/sticky-notes.html) | Write a note, point at a wall and stick it there; a tap on a note chooses it, and your notes are listed beside the view, to write again, take down or stick somewhere else. Written in React with React Three Fiber. Works on an iPhone; not yet tried on Android |
| [Room planner](https://engine.quar.pro/room-planner.html) | Furniture at its real size on your floor (ten pieces, free models from Poly Haven): move and turn each piece, tap one to choose it, and see on a plan from above how far apart they stand. Written in React with React Three Fiber. Works on an iPhone; not yet tried on Android |
| [Glasswell](https://engine.quar.pro/glasswell.html) | A game of falling blocks in a glass well on your table, 20 cm square and 40 cm tall at its real size. A drag slides the piece the way your finger goes, wherever you stand round the table; a tap turns it, buttons tip it, and a swipe down drops it. A full layer clears. Written in React with React Three Fiber; the sounds are made in code. Not yet tried on a phone |
| [Skidway, a kart race](https://engine.quar.pro/kart-demo.html) | A toy race track on your floor, a circuit about 2.2 by 1.4 m or a figure of eight about 1.7 by 1.1 m that crosses itself on a bridge, and a closed toy kart you drive round it like a radio-controlled car, with two sticks: one to go and brake, one to steer. Race three rivals and the ghost of your best lap, with boost pads, pick-ups and drifts that end in a boost. On a Meta Quest, the controllers' thumbsticks drive it. Not yet tried on a phone or a headset |
| [Gyrolane, robots on one wheel](https://engine.quar.pro/gyrolane.html) | A race of one-wheeled robots on your floor, on one of four stunt tracks about 2 m long: a loop, a figure of eight that jumps over itself, a corkscrew, or a tower to leap off. The robots are worked out as weights balancing on a wheel, so they lean to speed up and to turn, wobble, fall over and get up. Two sticks and a jump button drive QUAR's robot against three others and the ghost of your best lap; a somersault landed gives a boost. Not yet tried on a phone or a headset |
| [TestoRace, monster trucks](https://engine.quar.pro/testorace.html) | An arena on your table, about 1.2 m across, or larger on your floor, its stands filled with some seven hundred little people. Race one of four trucks against the other three on four tracks, with two sticks, Stunt and Nitro: old cars crush under the wheels, a truck in the air turns flips, and hard knocks take parts off. By day or by night. The trucks are worked out as weights on springs; everything is built on the phone in code. Not yet tried on a phone or a headset |
| [TestoRace garage](https://engine.quar.pro/testorace-garage.html) | The four trucks at their real size, about 5.5 m long and 3.3 to 4.2 m high, to walk round: doors, bonnet and back open with a tap, the cabins and engine bays are fitted out, and there are lights, an engine to start and rev, and a horn each. Shrinks to a toy. Not yet tried on a phone or a headset |
| [Bangerdome](https://engine.quar.pro/bangerdome.html) | Eight cars in a dome on your table, about 1.2 m across, or larger on your floor: you, and seven that drive themselves. A derby without weapons, the last one running wins; a battle with rockets, mines, a boxing glove, fireworks and a trick of each car's own, from a pickle mortar to a net of knitting; or a cup of four. Nine vehicles, four arenas that break: a scrapyard with a crane, a car park's roof, a toy town, a volcano. Damage you can see, the last knock-out again in slow motion, by day or by night. Everything is built on the phone in code. Not yet tried on a phone or a headset |
| [Icewell, fishing through the ice](https://engine.quar.pro/icewell.html) | A hole cut in a sheet of ice on your floor and a lake under it, seen only through the hole: swipe the jig down, tap to strike when the float goes under, then wind the reel round with a finger, easing off before the line snaps. Twelve kinds of fish of its own to find, each catch's length and weight kept in a log on the device. Tried once on a phone, where cutting the hole stood the page still for a moment; that is put right since and not yet tried again |
| [Feltway, mini golf on your floor](https://engine.quar.pro/golf-demo.html) | Nine holes of mini golf of its own on your floor, one at a time: a ramp, sliding gates, a stream with a bridge, bumpers, a windmill and a loop. Pull back from the ball and let go to putt, or aim and putt with buttons; off the felt it rolls on your real floor and off your real walls. Your best scores are kept on the device. Not yet tried on a phone |
| [Tumbleline, a domino run](https://engine.quar.pro/domino-demo.html) | Draw a line across your floor with a finger and dominoes stand along it, at their real size. Fork it in two, carry it up a flight of steps and down, end it with a bell, a ball or a flag, then tip it over and watch it fall, then again at a quarter of the speed. Each domino clicks as it falls. Not yet tried on a phone |
| [Duskjar, catching fireflies](https://engine.quar.pro/duskjar.html) | Stand a glass jar on a table or the floor and dusk falls round it. Fireflies come out within reach: pinch one out of the air with your own hand (the hand model sees it in the camera's picture), carry it to the jar and let it go. Six kinds to find, kept in a log on the device, and a minute to fill the jar. Seen working on an iPhone, with a real hand |
| [A kite in the real sky](https://engine.quar.pro/kite-demo.html) | A kite flown in the real sky over your street or park: twist the phone like a steering wheel to steer it, let line out to climb or reel in to pull wind through it, and keep it up as long as you can through gusts, lulls and a wind that shifts. The sky module finds the sky in the camera's picture, the kite goes behind real trees and roofs, and flown into one it snags. A diamond, a delta and a box kite, each flying its own way; the longest flight and the highest climb kept on the device. Not yet tried on a phone |
| [Bees in your wall](https://engine.quar.pro/bee-hive.html) | A hole opened in a real wall, and behind the plaster a wild colony of honeybees on three combs of their own: the queen laying, workers nursing, building, fanning and dancing, drones, and cells of eggs, larvae, capped brood, pollen and honey. Tap a bee for a large close-up of her that turns, with what tells her kind apart and five facts, or a cell for what is in it; race to find the queen (the best time kept on the device); foragers fly out past you into the room and home with pollen, each buzzing where it is, over the colony's hum. The colony is drawn only through the hole (a stencil). Not yet tried on a phone |
| [Stillmere, a koi pond](https://engine.quar.pro/stillmere.html) | A koi pond sunk into your floor, edged with stones, with ten koi, water lilies, striders on the water and a leaf drifting. Tap the water and rings of ripples spread from under your finger (a wave field worked out on the page): the koi come up to look where it was touched, and one right under it darts away and comes back. Draw a finger through the water to leave a wake, or turn the rain on and watch the drops ring the pond. The water is drawn only through the opening in the floor (a stencil). Not yet tried on a phone |
| [Slowpour, liquids on your table](https://engine.quar.pro/slowpour.html) | Three glasses and six bottles on your table: honey, dish soap, water, sparkling water, vegetable oil and rubbing alcohol. Drag a bottle over a glass with one finger and slide down to pour. What stands in a glass sinks, rises and mixes by its real density and how thick it is: poured gently it stands in layers, poured hard it mixes where it can. Ice that floats on water and sinks in alcohol, fizz and foam, puddles that spread on the table, cards to match with your best scores kept on the device, and sounds. Seen working on a phone |
| [Waxglow, a glowing wax lamp](https://engine.quar.pro/waxglow.html) | A glass lamp 40 cm tall on your table, a column with a dome on a turned brass foot. Its wax is warmed at the bottom, rises, cools at the top and sinks, parting and melting together (soft shapes worked out for each pixel of the glass). Turn the heat, switch it off and watch it settle, hold a finger on the glass to warm the wax there, choose from six pairs of colours, and let dusk fall, with music made on the page that follows the wax. Seen working on a phone |
| [Quickgleam, liquid metal over your table](https://engine.quar.pro/quickgleam.html) | A blob of liquid metal floating over a dark dish on your table, worked out for each pixel, reflecting what the camera has seen of your room (the rest is guessed). Tap it and rings run over it, drag a strand out until it snaps and the piece climbs back, swipe across to slice it, hold a finger still and it rises in spikes. Five shapes, five metals, and it dances to music made on the page or to the microphone, which is only measured, never recorded or sent. Seen working on a phone |
| [Brookboard, a water puzzle on your table](https://engine.quar.pro/brookboard.html) | An upright wooden board on your table, half a metre tall, taps at its top and glasses at its foot. Set brass chutes, splitters and tipping buckets on its grid, open the tap, and the water runs down, turns wheels that open gates, and mixes blue and yellow to green. Ten levels, each tested to be solvable with three stars, with stars for spilling little. Seen working on an iPhone |
| [Hoverlea, a flying school for RC helicopters and quadcopters](https://engine.quar.pro/hoverlea.html) | Fly model helicopters and quadcopters at their real size in your own space, with two sticks as on a transmitter (any of the four stick modes), a game controller or a headset's thumbsticks. Two quadcopters and two helicopters flown by the forces on them, five hundred times a second: ground cushion, tail push, a rotor that slows under load and turns on without its motor. Eight lessons each with less help as you improve, wind, batteries, crashes. Seen working on an iPhone |
| [Mogsworth, a cat in your room](https://engine.quar.pro/mogsworth.html) | Let a lifelike cat into your room: his skin, fur, movements and voice are made on the phone as the page opens. He goes round the furniture the tracking finds, puts his paws up on it, jumps on to it and naps there, scratches walls and pushes a cup off the table. He eats, uses his tray (or the floor, when it is too full), hunts a feather, comes when he feels like it, and purrs when you stroke him with your own hand in front of the camera, a finger, or a headset's trigger. He remembers you between visits. Seen on one phone so far |
| [Quaylight, a canal city](https://engine.quar.pro/quaylight.html) | Put a small city built on water on your table or your floor, 1 m across: some 270 houses on eight canals, a domed church and a bell tower, people, pigeons and ten boats going about their day, all built on the phone from simple shapes. Its water carries the wave of every boat and mirrors the houses and the lamps. Two of its bridges rise, each in two leaves: tap one, or ring for it from your boat. Take the helm of any boat, from a rowing boat to a sailing ship, with two sticks, and carry people and goods from quay to quay for up to three stars. Turn day into night on a slider, and let the high water in over the squares. Seen working on an iPhone |
| [Highglass, a city of glass towers](https://engine.quar.pro/highglass.html) | Put a futuristic city on your table or your floor, 1 m across: 26 glass towers up to 65 cm tall, a ring of a hotel over its avenue, and some 200 flying cars in eleven lanes between them, all built on the phone from simple shapes. The glass mirrors your own room as the camera has seen it, and every window has a room behind it. Fly any car as a taxi with two sticks (keys, or a Quest's thumbsticks): fetch people who wave from the rooftops, take them where they ask, by way of the Ring or over the rooftops if they wish, and work a shift of three minutes. Tap a tower and its glass clears onto its floors, lifts and people; turn noon into neon night; let the rain wet the streets until they mirror the signs, or the fog lie between the towers. Not yet tried on a phone |
| [The solar system on your street](https://engine.quar.pro/solar-system.html) | The Sun put down where you stand and the eight planets on posts down the street, sizes and distances at one true scale (about 300 m, 1 km or 3 km to Neptune: at 1 km the Sun is 31 cm across and the Earth 2.8 mm, 33 m away). Walk to each for its facts, a close-up with its moons and a stamp in a passport kept on the device; light leaves the Sun at the same scale, and at a brisk walk you get to the Earth first. Beyond a few metres the planets stand by the phone's GPS and compass. Not yet tried on a phone |
| [A car at its full size](https://engine.quar.pro/car-demo.html) | A grand saloon of our own design parked on your floor at its real size, 5.04 m long, in chrome paint that reflects the place it stands in: tap a door, the bonnet or the boot to open it, choose one of seven paints, switch its lights on, and look into its cabin. Shrink it with two fingers where there is no room. Its first design was seen on a phone, this one not yet |
| [Toy railway](https://engine.quar.pro/railway-demo.html) | A wooden railway on the floor or a table: two trains run round their own loops, through a tunnel, past a station and over a level crossing whose barriers come down as the train comes. Not yet tried on a phone |
| [Moara Roșie, the Red Mill of Chișinău](https://engine.quar.pro/moara-rosie.html) | A steam mill in Chișinău, a ruin today, rebuilt as it stood about 1902. At the mill it is laid over the real walls, first by the phone's GPS and compass, then put right by aiming at three points of it; anywhere else it stands on a table at 1:40, beside a model of the ruin. Slide between today and 1902, open its front onto a steam engine, belts and millstones, tap a wall for its story, and let evening come. In Romanian, Russian and English. Not yet tried on a phone |
| [Signposts to cities](https://engine.quar.pro/signposts.html) | A signpost on your floor with an arrow to each of eight cities and how far it is, the Sun and a compass rose, from the phone's GPS and compass lined up with the tracking. Not yet tried on a phone |
| [Leave a note here](https://engine.quar.pro/notes-here.html) | Write a few words and leave them standing where you are; they stand there again when you come back, and an arrow shows the way. Not yet tried on a phone |
| [A treasure hunt](https://engine.quar.pro/treasure-hunt.html) | Five chests hidden in this room, a garden or a park: warmer or colder as you walk, a tap opens a chest, and a shared hunt is played at the same place. Not yet tried on a phone |
| [Door to the sea](https://engine.quar.pro/portal-demo.html) | A door on the floor opens onto the sea, drawn only where the doorway is seen: walk through it into the sea, turn round, and the room is behind you through the doorway. Seen on an iPhone; not yet on Android |
| [Lungs and smoking](https://engine.quar.pro/lungs-demo.html) | A pair of lungs on a table, through forty years of smoking and twenty after stopping, with the airways inside and a healthy pair beside them for comparison. A teaching sketch, not measured from anyone's lungs |
| [A beating heart](https://engine.quar.pro/heart-demo.html) | A heart on a table, beating with its valves and its sounds, through thirty years of smoking, a heart attack and the years after stopping; see through it, cut it open, or stand a healthy one beside it. A teaching sketch, not measured from anyone's heart |
| [Basic tracking](https://engine.quar.pro/basic-tracking.html) | The shortest complete example |
| [QR detection](https://engine.quar.pro/qr-target-demo.html) | Outline a QR code, read what it says and estimate its distance |
| [QR anchor](https://engine.quar.pro/qr-tracking-demo.html) | A 3D object that stands on a QR code, tilts with it, and stays in place when the code leaves the view or is taken away |
| [Image target](https://engine.quar.pro/image-target-demo.html) | Lay a frame on a picture you choose, flat or wrapped round a bottle, and keep it there when the picture leaves the view |
| [A picture that comes alive](https://engine.quar.pro/painting-demo.html) | Point the phone at a painting of a harbour at dusk, made for this demo: once its size is measured, the harbour deepens behind the frame like a window, the water moves, the lighthouse's beam sweeps out into the room and gulls fly out round you. Not yet tried on a phone |
| [Face effects](https://engine.quar.pro/face-demo.html) | Glasses and a top hat, a painted mask or make-up on your face, with the front camera; the hat lifts when you raise your eyebrows. Google's MediaPipe finds the face on the phone itself |
| [Hand effects](https://engine.quar.pro/hands-demo.html) | A watch that tells the time on your wrist, a little flame over an open palm, or sparks from your fingertips, with the back camera or the front one |
| [Lacelight, shoes to try on](https://engine.quar.pro/lacelight.html) | Point the phone at your own feet and see them in other shoes: a running sneaker, a high-top, leather boots, or a pair with small rockets, each made in code, in four colourings. Keep your shoes on: Google's Objectron finds them on the phone itself, and the new ones go over them and in under your trousers. A step leaves a print of light and a sound, and the pair can stand on a turning plinth beside you. Tried on an iPhone by eye, in earlier versions: what was put right or added since has not been seen on a phone yet |
| [Sky effects](https://engine.quar.pro/sky-demo.html) | The real sky turned into a starry night with the Moon, a snowfall, a storm or a rainbow, or filled with balloons, lanterns and an airship, behind roofs and trees. 8th Wall's sky model finds the sky, on the phone itself |
| [Lighting estimation](https://engine.quar.pro/lighting-estimation.html) | A sphere lit the way the camera sees the room |
| [Feature detection](https://engine.quar.pro/feature-demo.html) | FAST corners, drawn live |
| [Camera and gyroscope](https://engine.quar.pro/advanced-demo.html) | The tracker's turn rate against the gyroscope's |
| [Worker thread](https://engine.quar.pro/worker-demo.html) | The tracker in a Web Worker, compared with the main thread |
| [Distance check](https://engine.quar.pro/distance-check.html) | Point the phone at the printed sheet's QR code, of known size, and slide it side to side: the page says how wide the code comes out by the phone's own metres, and how far off its distances to it are, on QUAR's engine or on the browser's own AR. Not yet tried on a phone |
| [Record a session](https://engine.quar.pro/record.html) | Save a few seconds of frames and sensor readings to a file that `tools/replay.mjs` replays exactly |

On an Android phone whose browser has AR of its own (Chrome or Samsung Internet, with Google's ARCore), the AR cube, hit testing, walls, toy rocket, A-Frame scene, toy ship and toy railway run on that, in metres, and so do the QR anchor, the image target and the distance check where the browser hands the page its camera picture; each says under "More" what it runs on. Add `?tracking=engine` to the address to run this engine there instead. On a computer, `?tracking=preview` runs those that need no camera picture in a made-up room, to try a page without a phone (it shows nothing of how tracking does). Headsets' browsers run the same pages on their own AR, aimed with a controller, each page's hint, readings and buttons on a panel in the view (`XRPanel`, `quar-panel`, `<Panel>`), and a model or a splat dragged with the trigger held on it. A Meta Quest's room, from its room setup, hides what is placed behind a real wall or table (`RoomOccluder`), offers its room setup where none is set up, and keeps the hoop, the car and sticky notes for the next visit (`keep`, `bringBack`); tried only on an emulated Quest. On a real Meta Quest 3 the hoop has been seen working (hung and thrown with the trigger, the panel pressed, its sounds heard); every other demo has been tried on a headset only in an emulator. Where a headset's browser has VR and no AR of its own (Safari on Apple Vision Pro), the same demos start in VR, in the made-up room drawn all round, aimed by looking and placed with a pinch (`?tracking=vr` asks for it anywhere); never tried on a Vision Pro, only in an emulator. The other demos show the engine's insides and run on it everywhere.

For the QR demos, open the [demo QR code](https://engine.quar.pro/assets/demo-qr.svg) on another screen and point the phone at it; for the image target demo, the [demo picture](https://engine.quar.pro/assets/demo-target.jpg). Set the code's size under "More" to its size as shown.

## Tutorials

Twenty-seven [tutorials](https://engine.quar.pro/tutorials/), for web developers making their first AR page: a cube in the room; things on floors and tables; a model of your own (an armchair from a glTF file, on the floor at its real size, with its shadow); moving, turning and sizing it with the fingers (a pinch, with a stop at its real size and a way back to it); making it look as though it is in the room (a soft room it reflects, tone mapping, a soft shadow, and the room's own light where the browser measures it); a Gaussian splat of your own (a potted plant at its real size, or a PLY or SPZ file, drawn by World Labs' Spark, with a shadow painted under it); a photo hung on a wall; coaching and real sizes (a measuring tape); coaching of your own (a rug at its real size, with what coaching wants and shows in order, and the advice to slow down); a door to the sea (a portal: the stencil buffer, a clipping plane, the order things are drawn in, and stepping through); a hole of mini golf (a ball the page rolls itself, off rails and a block and into a cup, putted by pulling back from it, with buttons that do the same); a tower on a QR code; a frame on a picture, or a label round a bottle; things at places on a map (the phone's GPS and compass); photos and video; keeping a page fast on a slow phone (a meadow of thousands of blades of grass in three draws, swaying on the graphics chip, drawn lighter where frames take too long); testing a page without a phone (Playwright, in the made-up room, on an emulated phone and on the engine); glasses on a face; a light on a fingertip and a band round the wrist; a night sky over the roofs; a slipper over your own shoe; the same in A-Frame; sticky notes in React (a Vite project with React Three Fiber); a game on a table in React (a grid on a surface, a loop on the frame's time, controls that go by how the person sees the well, sound made in code, waiting while the tracking has lost it); and the engine by itself, its camera's picture drawn in step with the scene, with recording a session to report a tracking problem; and two on having Claude, or Codex and ChatGPT, build AR pages with QUAR's skill. Each ends in a finished page, with a QR code of its address to open it on a phone. The index's "Download the starter" puts a folder together in the browser from the site's own files: the SDK, the engine, Three.js with its glTF loader and its soft room, A-Frame, the armchair, every finished page but those of faces, hands, the sky, the shoes, the splat and the two in React, and tests of a page to run with Playwright, ready to serve. Faces and hands come in a zip of their own, laid out the same way ("Download faces and hands"): their two pages, the face and hands modules, MediaPipe 0.10.35 with its face and hand models, and Three.js, about 13 MB where the starter is about 1.9. The sky comes in a third ("Download the sky", about 6.4 MB): its page, the sky module, the AR session and the engine, MediaPipe 0.10.35 with 8th Wall's sky model, and Three.js. The shoes come in a fourth ("Download the shoes", about 16.6 MB): their page, the shoes module and its worker, the AR session and the engine, Google's Objectron, and Three.js. The splat comes in a fifth ("Download the splat", about 4.7 MB): its page, the AR session and the engine, World Labs' Spark 2.4.0, the plant's splat, and Three.js. The React tutorial's project comes in a sixth ("Download the React project", about 0.6 MB): its sources, and QUAR's npm package as a folder in it, which the project installs from there until the package is on npm; React, React Three Fiber, Three.js and Vite come from npm. The game tutorial's project comes in a zip of its own ("Download the game's project"), laid out the same way.

Every piece of code a tutorial shows is cut from its finished page when the site is built (`scripts/site_tutorials.py`, sources in `site/tutorials/`), and the site tests run each finished page in a made-up room and, where it places things, on an emulated phone; those of faces and hands before a drawn head and drawn hands, and the sky's in a park's panorama. The finished pages have not been tried on a phone.

## Quick Start

### Installation

```bash
# Install Rust (if needed)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Add WASM target
rustup target add wasm32-unknown-unknown

# Install wasm-pack
cargo install wasm-pack

# Build WASM module
wasm-pack build --target web --release
```

### JavaScript Usage

```javascript
import init, { Tracker6DoFHandle, version } from './pkg/quar_engine.js';

// Initialize WASM
await init();
console.log('QUAR Engine:', version());

// The tracker is made once the camera's video has a size, for pictures 640
// pixels along their longer side in the video's own shape: a phone held
// upright gives a tall picture, and one stretched into another shape is one
// through another lens.
await video.play();
const shrink = 640 / Math.max(video.videoWidth, video.videoHeight);
const width = Math.round(video.videoWidth * shrink);
const height = Math.round(video.videoHeight * shrink);
const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });

// Create 6DoF tracker
const tracker = new Tracker6DoFHandle(width, height);
tracker.set_scale(1.5);          // how far away the scene is, in metres (a camera cannot measure it; the accelerometer can, below)
tracker.set_field_of_view(70);   // the camera's field of view along the frame's longer side, in degrees (70 is the default)

// The gyroscope, exactly as the browser reports it. Nothing is converted:
// the engine works out the axes and the timing itself, and uses the
// readings only once one way of reading them explains how the picture
// moved (tracker.gyro_status()).
// On iOS, call DeviceMotionEvent.requestPermission() from a tap first.
window.addEventListener('devicemotion', (event) => {
  const r = event.rotationRate;
  if (r && r.alpha !== null) {
    tracker.push_rotation_rate(event.timeStamp, r.alpha, r.beta, r.gamma, screen.orientation.angle);
  }
  // The accelerometer, raw too. Once the phone has been moved side to side
  // for a few seconds, the engine puts its world in metres
  // (tracker.units() === 'metres').
  const a = event.acceleration;
  const g = event.accelerationIncludingGravity;
  tracker.push_acceleration(event.timeStamp, a?.x ?? NaN, a?.y ?? NaN, a?.z ?? NaN,
    g?.x ?? NaN, g?.y ?? NaN, g?.z ?? NaN, screen.orientation.angle);
});

// The orientation sensor, raw as well: the engine learns from it which way
// is up, which is what tells a floor from a wall.
// (On iOS: DeviceOrientationEvent.requestPermission(), from the same tap.)
window.addEventListener('deviceorientation', (event) => {
  if (event.beta !== null && event.gamma !== null) {
    tracker.push_orientation(event.timeStamp, event.alpha ?? NaN, event.beta, event.gamma, screen.orientation.angle);
  }
});

// The anchor of a thing that has been placed (see the button below).
let placed = null;

// For every camera frame, with the time it was captured
function onFrame(now, metadata) {
  ctx.drawImage(video, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const pose = tracker.process_frame_at(imageData.data, width, height, metadata.captureTime ?? now);

  if (pose) {
    // The pose is the camera's orientation and position in the world, in
    // computer vision axes (Y down, Z forward). Three.js is Y up, Z back,
    // so Y and Z are negated.
    const q = pose.rotation;    // [x, y, z, w]
    const t = pose.translation; // [x, y, z]
    camera.quaternion.set(q[0], -q[1], -q[2], q[3]);
    camera.position.set(t[0], -t[1], -t[2]);
  }

  // What the middle of the picture lands on: a floor, a table top or a wall
  // the engine has found in its map (null where it has found nothing yet).
  const landing = tracker.hit_test(width / 2, height / 2);
  if (landing) {
    const p = landing.position; // the same axes as the pose
    marker.position.set(p[0], -p[1], -p[2]);
  }

  // What has been placed is read from its anchor, every frame.
  const kept = placed === null ? null : tracker.anchor_pose(placed);
  if (kept) thing.position.set(kept.position[0], -kept.position[1], -kept.position[2]);

  video.requestVideoFrameCallback(onFrame);
}
video.requestVideoFrameCallback(onFrame);

// To leave a thing where the marker is: hand the place to the engine as an
// anchor. The engine corrects its map as it goes (after the phone has looked
// elsewhere, say), and moves its anchors with it.
button.addEventListener('click', () => {
  const landing = tracker.hit_test(width / 2, height / 2);
  if (landing) placed = tracker.place_anchor(...landing.position) ?? null;
});
```

`tracker.surfaces()` lists what has been found (level or upright, the floor
or not, an outline to draw), and `tracker.get_up()` says which way is up in
the tracker's world. `tracker.anchor_pose(id)` gives `{ position, rotation,
located }`: `rotation` is how the world has been turned under the anchor
since it was placed (none, as a rule), and `located` is false while the
tracker is in a part of its map that it has not yet tied to the anchor's.

The demos do the same through `watchMotion()`, `watchOrientation()` and
`trackFrame()` in
[`docs/assets/quar-demo.js`](docs/assets/quar-demo.js); the shortest complete
page is [`docs/basic-tracking.html`](docs/basic-tracking.html).

### TypeScript SDK

[sdk/README.md](sdk/README.md) describes the TypeScript SDK, the npm package `quar-engine`. At its top is one AR session with two back ends, the engine and the browser's own AR (WebXR). Below that are typed wrappers around the engine: the tracker with its gyroscope feed, surfaces, hit tests and anchors, the motion sensors, lighting, and a worker pipeline. Packed (`npm pack` in `sdk/`), it carries the engine too (`quar-engine/load`), and a layer for React Three Fiber (`quar-engine/react`). It is not on npm yet. Its idea of the engine's interface is held to the engine's own declarations at compile time, and its WebXR back end to the standard's.

```typescript
import * as THREE from 'three';
import { ARSession } from 'quar-engine';

// The browser's own AR where the phone has it, the engine everywhere else.
const session = await ARSession.create({ renderer, scene, camera, stage, engine: loadEngine });

session.onFrame(() => {
  const hit = session.hitTest(); // what the middle of the screen lands on
  reticle.visible = hit !== null;
  if (hit) reticle.position.fromArray(hit.position);
});

startButton.onclick = () => session.start(); // from a tap: AR, the camera and the sensors are granted only inside one
placeButton.onclick = () => session.hold(marker); // kept in place while the world is put right
```

The site's placing demos load the session as one file, `docs/assets/quar-sdk.js` (`npm run build:site` in `sdk/`).

In an A-Frame scene the session comes from components (`registerAFrame`, then `quar-ar` on the scene and `quar-hold` on what is placed); [sdk/README.md](sdk/README.md#a-frame) shows how.

In React, the session runs in React Three Fiber's `<Canvas>` (`createAR`, `<AR>`, `<Held>`, `<Reticle>`, `useAR`); [sdk/README.md](sdk/README.md#react-three-fiber-quar-enginereact) shows how. The site's React demos and the React tutorial's page are built from `site/react/` and `site/tutorials/projects/` by Vite (`npm run build:site`), with Three.js and the session left to the page's import map.

The face module is a second file, `docs/assets/quar-face.js` (with `quar-face.d.ts`), built the same way from `sdk/src/modules/face/`, with a session of its own (`FaceSession`) and A-Frame components (`registerFaceAFrame`); [sdk/README.md](sdk/README.md#faces-an-optional-module) shows how. Google's MediaPipe and its face model are hosted beside it, in `docs/assets/vendor/mediapipe/0.10.35/` and `docs/assets/models/` (Apache 2.0; `npm run vendor:mediapipe` copies them and checks each file's hash). Later releases of MediaPipe send Google metrics from the visitor's browser, so 0.10.35 is the one hosted.

The hands module is a third file, `docs/assets/quar-hands.js` (with `quar-hands.d.ts`), built from `sdk/src/modules/hands/`. It has no session of its own: `Hands` looks in the camera of the AR session or of a face session, and `registerHandsAFrame` adds its components; [sdk/README.md](sdk/README.md#hands-an-optional-module) shows how. Its model, MediaPipe's hand landmarker, is hosted in `docs/assets/models/` beside the face model.

The sky module is a fourth file, `docs/assets/quar-sky.js` (with `quar-sky.d.ts`), built from `sdk/src/modules/sky/`. It rides on the AR session (`Sky.create({ session, ... })`); `SkyMask` and `SkyLayer` draw with Three.js, and `registerSkyAFrame` adds its components; [sdk/README.md](sdk/README.md#the-sky-an-optional-module) shows how. Its model is 8th Wall's (MIT, `docs/assets/models/sky_segmenter-8thwall-float16-1.tflite`, with its licence and a note of where it came from). MediaPipe's image segmenter will not run a model whose metadata does not say how to scale the picture, and 8th Wall's has none: `npm run vendor:mediapipe` fetches it, checks its hash, writes that metadata into it (`sdk/tflite-metadata.mjs`) and checks the result's hash. Nothing else in the file is changed.

### Building AR pages with Claude, Codex and ChatGPT

This repository is also a plugin marketplace for [Claude Code](https://code.claude.com) and for OpenAI's Codex, with one plugin, `quar`. Its skill, `ar-pages`, teaches Claude to build AR pages with QUAR: it starts from tested starter pages (Three.js, A-Frame, or the engine by itself), copies QUAR's files into the site with a script (no CDN), and knows the rules that are easy to get wrong and what QUAR cannot do yet. In Claude Code:

```text
/plugin marketplace add FunwayHQ/quar_engine
/plugin install quar@quar-engine
```

On Claude Code 2.1.275 or later, `/plugin install quar --marketplace FunwayHQ/quar_engine` does both. From a shell, a checkout of only the plugin's folders:

```bash
claude plugin marketplace add FunwayHQ/quar_engine --sparse .claude-plugin plugins
claude plugin install quar@quar-engine
```

Then ask for an AR page in your own words ("a page where my phone stands a cube on the floor"), or call the skill by name: `/quar:ar-pages`. `claude plugin marketplace update quar-engine`, then `claude plugin update quar@quar-engine`, brings it up to date: it follows this repository's main branch. The plugin lives in [`plugins/quar/`](plugins/quar/).

In Codex (not tried yet), `codex plugin marketplace add FunwayHQ/quar_engine`, then `/plugins` in Codex to install it. Codex keeps commands off the network unless the person allows it, and the skill's script fetches QUAR's files from GitHub: Codex asks, or `codex -c sandbox_workspace_write.network_access=true` allows it for a session.

The Claude app and ChatGPT take the skill as a zip with its folder at the root: the tutorial [Build AR pages with Claude](https://engine.quar.pro/tutorials/with-claude.html) downloads it (`ar-pages.zip`, put together in the browser from the plugin's own files) and says where to upload it. In a sandbox that lets through `github.com` alone, as the Claude app's does on the Free, Pro and Max plans, the script fetches through git (`--via git`, and on its own where GitHub's other servers cannot be reached); where nothing can be fetched, the skill writes the page and points to the tutorials' starter download for QUAR's files. Neither has been tried yet.

## Architecture

Based on [ORB-SLAM3](https://github.com/UZ-SLAMLab/ORB_SLAM3) (Campos et al., IEEE T-RO 2021):

```
+-------------------------------------------------------------+
|                Browser (JavaScript, Three.js)               |
+-------------------------------------------------------------+
|                TypeScript SDK: one AR session               |
+------------------------------+------------------------------+
| Engine back end              | WebXR back end               |
| (iPhone, and anywhere the    | (Android with ARCore: the    |
| browser has no AR): camera,  | browser's own AR, hit tests, |
| motion sensors, the engine   | anchors, planes)             |
+------------------------------+------------------------------+
|               WASM Bindings (engine back end)               |
+-------------------------------------------------------------+
|                          Rust Core                          |
+-----------+-----------+-----------+-----------+-------------+
|  Corners  |  Optical  |   Motion  |    Map    |   Finding   |
|           |    flow   |           |           |  its place  |
+-----------+-----------+-----------+-----------+-------------+
|   FAST-9  |   Lucas-  |  5-point  |  points,  |   patches,  |
|  grid NMS |  Kanade,  |   MSAC,   | pose from |  ORB, P3P,  |
|           |  pyramids | turn only,|   them,   |  parts put  |
|           |           | gyroscope |  surfaces |   together  |
+-----------+-----------+-----------+-----------+-------------+
```

### Core Pipeline

1. **Frame Capture** - Camera frames via getUserMedia
2. **Feature Detection** - FAST-9 corners with NMS, ORB descriptors
3. **Optical Flow** - Pyramidal Lucas-Kanade tracking
4. **Pose Estimation** - Essential matrix via the five-point algorithm inside MSAC, refined on the inliers
5. **Map** - points seen from two places far enough apart are placed in the world; the pose is then fitted to where the mapped points appear, and floors, table tops and walls are found among them
6. **Finding its place again** - points that left the view are looked for anywhere in the picture by their appearance, and while the pose is adrift they are recognised by ORB descriptions and the camera is placed among them with P3P; what was mapped meanwhile is moved onto the older map (and rescaled, where its scale has drifted), which takes out the drift gathered on the way; the correction is spread along the walk, keyframe by keyframe, so what was mapped early moves by little

## Project Structure

```
quar_engine/
+-- src/                    # Rust source
|   +-- lib.rs              # WASM entry point
|   +-- features/           # FAST, NMS, ORB, grayscale
|   +-- tracker/            # The 6DoF tracker: optical flow, two-view geometry, map, gyroscope, which way is up, surfaces
|   +-- qr_target/          # QR codes: finding, reading, pose
|   +-- image_target/       # Image targets
|   +-- lighting/           # Luminance analysis, color temperature
+-- sdk/                    # TypeScript SDK
|   +-- src/
|       +-- session/        # ARSession: the engine back end and the WebXR back end, one world; A-Frame components
|       +-- react/          # quar-engine/react: the session in React Three Fiber's Canvas, components and hooks
|       +-- modules/face/   # The face module (quar-face.js): Google's MediaPipe behind a session of its own; A-Frame components
|       +-- modules/hands/  # The hands module (quar-hands.js): hands in the camera of either session; A-Frame components
|       +-- modules/sky/    # The sky module (quar-sky.js): the sky in the AR session's camera, kept all round; A-Frame components
|       +-- ar/             # Tracker6DoF: the engine's tracker wrapped
|       +-- lighting/       # LightingManager
|       +-- modules/geo/    # The location module (quar-geo.js): GPS and compass lined up with the tracking
+-- docs/                   # The site GitHub Pages serves: landing page, demos, the built engine
+-- site/                   # Sources of the demo pages (a shared layout and one file per demo) and of the tutorials
+-- scripts/build-site.py   # Builds docs/ from site/, the example copies and the version tags (the tutorials with site_tutorials.py)
+-- examples/               # Three of the demos, with paths that work from this folder
+-- tests/                  # Ground-truth tests (Rust), tests of the built engine (Node), of the site (Playwright) and of the plugin (Node)
+-- plugins/quar/           # The plugin for Claude Code and Codex: the ar-pages skill, its starter pages and get-quar.mjs
+-- .claude-plugin/         # This repository as a Claude Code plugin marketplace
+-- .agents/plugins/        # ... and as a Codex plugin marketplace
+-- tools/replay.mjs        # Replays a session recorded on a phone
+-- benches/                # Performance benchmarks
```

## Performance

| Metric | Target | Current |
|--------|--------|---------|
| Tracking loop | <16 ms (60 FPS) | typically 5.5 ms per frame in Node on a laptop at 480x360 (13 to 14 ms until 2026-12-23, when the following of points was made faster); typically 3-5 ms on an iPhone at 360x640 (three recordings made with version 0.4.0, before that) |
| WASM binary | <300 KB gzipped | 711.2 KB / 296.0 KB gzipped |
| JS bindings | - | 59 KB |
| Feature detection | <5 ms (640x480) | 2-3 ms on a laptop |
| Motion-to-photon | <30 ms | Not measured |

The landing page shows the tracking time on your own device, live.

## Build Commands

```bash
# Development build
wasm-pack build --target web --dev

# Release build (optimized)
wasm-pack build --target web --release

# Release build into docs/pkg, which is what the demos and GitHub Pages load,
# then the SDK's session bundle and the pages (all of it: make site)
sh scripts/build-engine.sh docs/pkg
cd sdk && npm run build:site && cd ..
python3 scripts/build-site.py

# Run Rust tests
cargo test

# Run SDK tests
cd sdk && npm test

# Check formatting
cargo fmt --check

# Run lints
cargo clippy -- -D warnings
```

## Testing

The project has comprehensive test coverage:

- **Rust**: unit tests, and ground-truth tests in `tests/` that run the geometry solvers and the whole tracker on simulated scenes where the camera's true motion is known, with and without a simulated gyroscope, with frames handed over unevenly as a busy page does, put the world in metres with a simulated accelerometer and keep it so while a sheet on a table is marked end to end again and again, look for the floor, table and walls of a simulated room, check that things hung on a wall or stood on a floor are in their places again after the camera has looked away, been swung about, been carried on a rough walk or round a room, or had its lens covered on a walk, check that a door stood on a floor stays put while its holder walks through it and turns round briskly inside, read QR codes written by an independent encoder, and find a picture where it is drawn and not in a QR code, follow it as it moves, find several in turn, and find and follow a label round a bottle or a cup
- **SDK**: TypeScript tests with Jest, and a compile-time check of its wrappers and its README's examples against the engine's declarations
- **Built engine and site**: the WebAssembly package itself in Node (`tests/wasm`), and the landing page and every demo in headless Chromium with a fake camera (`tests/site`, Playwright). The demos that place things run there on both of the AR session's back ends: on the engine with a camera in a made-up room, and on the browser's own AR with IWER as the phone (for the QR anchor, with the browser's camera access emulated: a code drawn where the phone's view sees it). The face demo and the face module's A-Frame components run there with a drawn head as the front camera, whose every point is known, and MediaPipe on the processor; the hands demo and the hands module's components with drawn hands, on both cameras, and on the emulated WebXR phone with a picture of a drawn hand as its camera's picture; the sky demo and the sky module's components with a real park's panorama (CC0) as the camera's picture, on the engine and on the emulated WebXR phone. The tutorials' finished pages run there the same way, and the starter is downloaded, unpacked and served by itself. Every page is also checked for what it says about itself (description, link preview, structured data, the sitemap and `llms.txt`), with axe for accessibility at a phone's width and a laptop's, and the landing page for how much it downloads
- **The plugin**: its starter pages, set up as a site would set them up, on both back ends in the same tests, and on the site as the tutorials on the skill show them, with the skill's zip downloaded; its manifests for Claude Code and Codex, the skill's code against those pages and against a compiled contract, and `get-quar.mjs` in Node, through git too (`tests/skill`)

```bash
# Run all Rust tests
cargo test

# Run with output
cargo test -- --nocapture

# Run SDK tests
cd sdk && npm test

# Test the plugin
node --test tests/skill/get-quar.test.mjs tests/skill/skill.test.mjs
```

## Requirements

- **Rust**: stable, 1.87 or later
- **wasm-pack**: For WASM compilation
- **Node.js**: 20.19 or later (to build the SDK and the site; the packed package itself runs from 18)
- **Browser**: Chrome 96+, Safari 16.4+, Firefox 114+ (the engine as built uses WebAssembly's reference types and bulk memory, and the pages use import maps and module workers); for the browser's own AR, Chrome or Samsung Internet on an Android phone with Google Play Services for AR; for the face, hands and sky modules, WebAssembly with SIMD (Chrome 91+, Safari 16.4+)
- **HTTPS**: Required for camera/sensor access

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setting up, testing and what a change needs; everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md). The most useful help right now is trying the demos on a real phone and reporting what happens.

## License

MIT License - see [LICENSE](LICENSE) for details.

## References

- [ORB-SLAM3](https://github.com/UZ-SLAMLab/ORB_SLAM3) - Campos et al., IEEE T-RO 2021
- [FAST Corner Detection](https://www.edwardrosten.com/work/fast.html) - Rosten & Drummond 2006
