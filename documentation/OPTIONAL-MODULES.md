# Phase 9: faces, hands and the sky, as optional modules

Decided on 2026-12-14, in answers to questions. Faces were built on 2026-12-15 ("Faces, as built", below), with two more decisions taken on the way, and seen working on an iPhone the same day. Hands were built the same day and reworked after three reports from a phone ("Hands, as built"). The sky was built on 2026-12-16 ("The sky, as built") and seen on a phone once the same evening, at dusk.

The user's instruction: phase 9 is made of optional modules, not part of the core. The core is the engine (`quar_engine`, the WebAssembly tracker) and the SDK's AR session (`quar-sdk.js`). A page that uses no module downloads nothing more than it does today.

## What was decided

| Question | Answer |
| --- | --- |
| Which modules | Faces, hands and the sky: all three |
| What runs the models | Google's MediaPipe (`@mediapipe/tasks-vision`, Apache 2.0), hosted with the site |
| How a page takes a module up | A file per module: `quar-face.js`, `quar-hands.js`, `quar-sky.js`, each fetching its own model when a page starts it |
| How a face page starts | A face session in the face module, shaped like the AR session, so the core stays as it is |
| Order | Faces, then hands, then the sky |
| Where the sky model comes from | 8th Wall's open release (MIT) |
| Which camera hands use | Both: the back camera inside the AR session, and the front camera beside the face session |
| A-Frame | Components for each module from the start, alongside Three.js |
| The face demo | Glasses and a hat, a mask that moves with the face's expressions, and make-up, with a switch between them |
| The hands demo | A watch on the wrist, something held in the palm, and sparks from the fingertips |
| The sky demo | A night sky, something flying in the sky, and weather |
| Tutorials | One per module, written once that module has been tried on the user's phones. Faces and hands were written on 2026-12-15 at the user's word ("let's add tutorials for face effects and hands effects to the roster"), after faces were seen working on two phones but before the hands' latest changes (the pose held steady, the arm set once) were tried on one. Their finished pages come in a zip of their own, with MediaPipe and the models ("Maybe hands and faces in a separate zip?"), so the starter stays 1.2 MB |

Decided on 2026-12-15, while faces were built:

| Question | Answer |
| --- | --- |
| Which release of MediaPipe | 0.10.35, the last that sends nothing to Google. From 1.0.0 on, MediaPipe's tasks send Google metrics from the visitor's browser (to `odml.pa.googleapis.com`, every minute and when a task closes), and Google's notice asks pages to get their visitors' consent first. On the drawn head 0.10.35 found the same points and pose as 1.4.0, to every digit compared. `sdk/vendor-mediapipe.mjs` refuses a runtime that names that address. |
| Photos and videos from the front camera | Saved as others see the face, the right way round, while the view is shown as a mirror would show it |

## The options that were weighed

What runs the models:

- **Google's MediaPipe** (chosen). Google's runtime and models, Apache 2.0, using the GPU where it can. It is the quickest way to a working page, and it is heavy:
  - the runtime is 14.8 MB of WebAssembly (4.2 MB gzipped) at 1.4.0; 0.10.35's, the one hosted, is 11.2 MB (3.3 MB gzipped);
  - the face model is 3.8 MB: 478 points, 52 expression weights, and the face's place and turn;
  - the hand model is 7.8 MB: 21 points a hand, and which hand it is;
  - it has no sky model;
  - all of it is hosted with the site, which adds about 30 MB to the repository.
- **A runtime of our own, in Rust.** Only the layers these models use, in a WebAssembly file of a few hundred KB (an estimate, never measured), replayable exactly. It would take weeks, run on the processor only, and its speed on the Galaxy A51 was the risk.
- **8th Wall's engine.** MIT, and made for face and sky effects (ears too). But it is a large C++ engine with a build of its own (Bazel, C++ compiled to WebAssembly, TensorFlow Lite), and it has no hands: hand tracking was not released.

The sky model:

- **8th Wall's** (chosen): 5.0 MB, MIT as their repository is (whether the file carries terms of its own is to be checked before it is hosted). It is `semantics_fp32.tflite`, a TensorFlow Lite model in 32-bit floats, kept with Git LFS among their repository's test data (`reality/engine/deepnets/testdata/`); the code of their sky effects is in `reality/engine/semantics/`. That it is the model their sky effects shipped with is likely, not yet checked. Whether MediaPipe's segmenter runs it as it is has not been tried.
- **U²-Net**, a sky segmenter shared on Hugging Face (MIT): about 176 MB as ONNX; a community conversion of its small variant is about 2.5 MB, and its author calls it not the best sky segmenter. It would need converting.
- **No model**: smooth blue or grey regions above the horizon that the motion sensor gives. Tiny, but fooled by white walls and blue cars.

## What the decisions mean in practice

These follow from the answers. Each can still be changed.

Files and hosting:

- The modules are written in TypeScript in `sdk/src/modules/face/`, `hands/` and `sky/`. Each is built into `docs/assets/quar-<name>.js` with its declarations, as `quar-sdk.js` is.
- MediaPipe's runtime is hosted once, in `docs/assets/vendor/mediapipe/`: its WebAssembly, its loader and its licence, pinned to one version: 0.10.35 (decided on 2026-12-15, above), in a folder named by it.
- The models go in `docs/assets/models/`, each pinned, with its licence and terms.
- No page loads anything from another server, as now.

What a module loads, and when:

- A module loads the runtime and its model only when a page starts it.
- The runtime is shared: a page with faces and hands downloads it once.
- Where the AR session already reads camera frames in a worker, a module runs there too, if MediaPipe allows it. Otherwise it runs on the page.
- The core changes only to export pieces the modules share that it does not export yet, such as the camera, frame reading, photos and video, and coaching. It gains no tracking of its own.

The face session (`FaceSession`, in `quar-face.js`):

- It is made before the tap and started from it, like `ARSession`, with the front camera's picture shown mirrored.
- It has `onFrame` and `end()`, and photos and video (`photo()`, `record()`).
- For each face found it gives the face's place and turn, its 478 points, its 52 expression weights, and a mesh of the face to paint on.
- It runs the same on every phone, since the browser's own AR has no faces on phones.
- Sizes come from MediaPipe's model of an average face, and the pages say so.
- The face page says that the camera's picture is looked at on the phone and sent nowhere, which the site tests already hold (they fail on any request to another server).
- On a laptop it uses the laptop's camera, so a face page can be worked on at a desk.

The hands module:

- It follows hands in either session.
- In the AR session it uses the back camera. On the QUAR engine it reads the frames the session already reads. On the browser's own AR it reads the camera's picture, which needs camera access.
- In the face session it uses the front camera.
- The joints are placed in the session's world, the hand's distance worked out from how large it looks (an average hand).
- On headsets the browser already gives the session hands, and the module is for phones.

The sky module:

- It makes a mask of the sky from the camera's picture, in every frame or every few.
- The new sky is drawn as a layer between the camera's picture and the scene, so roofs and trees stay in front.
- Things in the sky are placed in the session's world, so they stay put as the phone turns.
- It works on the QUAR engine and on the browser's own AR (with camera access).

A-Frame components, the names to be settled as each is built:

- for faces, as built: the scene's face session (`quar-face`), an entity held on the face or a point of it (`quar-face-anchor`), the face's mesh to paint (`quar-face-paint`), and the head hiding what is behind it (`quar-face-occluder`);
- for hands, as built: the scene's hands (`quar-hands`, beside `quar-ar` or `quar-face`), an entity held on a hand, at its wrist, palm or one of its points (`quar-hand`), and the hand hiding what is behind it (`quar-hand-occluder`);
- for the sky, `quar-sky`.

They are tested as the session's components are.

Demos:

- One demo per module, with the looks chosen above.
- Each has photos and video, and a "More" panel that says how long the model takes a frame and how many frames a second it keeps up with.
- Each is linked from the landing page, in `DEMOS`, and in the site tests.

## Checks

- Each module's demo and its A-Frame components run in the site tests in headless Chromium. MediaPipe runs on the processor there, since headless Chromium has only a software GPU.
- The pictures the tests show are drawn or freely licensed, never taken with the user's phones: a face and hands drawn from CC0 3D models, a sky from a CC0 photograph or drawn, shown through the fake camera. Each test checks that:
  - the model loads from the site only;
  - what it looks for is found;
  - where it is placed lies within a stated tolerance of where it is drawn;
  - the frame times are reported.
- How a module looks and how fast it runs on a phone is for the user's eye: each demo is opened on the iPhone and the Galaxy A51. As in the rest of the plan, the next module does not wait for that look, and what it shows goes back into the module.
- Each module ends like every phase: its checks, the changelog, the README, CLAUDE.md, the landing page and the Claude Code skill brought up to date, then a commit and a push.

## Risks, to be measured early

- **MediaPipe in Safari on the iPhone**: its GPU path needs WebGL 2, and its behaviour in Safari has not been tried here.
- **The Galaxy A51's speed**: the QUAR engine already takes 55 to 58 ms a frame there. A face model on the processor may take as long again.
- **8th Wall's sky model in MediaPipe's segmenter**: it is untried. If the segmenter does not take the model as it is, the model has to be run another way or converted. (It did not take it as it was, for want of metadata, which is now written into the file: see "The sky, as built".)
- **The repository grows by about 28 MB** (the runtime as hosted at 0.10.35, 11.6 MB; faces, 3.8; hands, 7.8; the sky, 5.0), and again with each new MediaPipe version kept. Faces have added 15.4 MB, hands 7.8 more, and the sky 2.5 more (a smaller file than the one weighed above).
- **Test pictures**: faces and hands drawn from 3D models may not be found as real ones are, and the licences of what is used have to be checked.

## Faces, as built (2026-12-15)

Files:

- The module: `sdk/src/modules/face/`, built into `docs/assets/quar-face.js` (108 KB, 33 KB gzipped) with `quar-face.d.ts` by `npm run build:site`. CI checks that both are the build of their sources.
- MediaPipe 0.10.35 in `docs/assets/vendor/mediapipe/0.10.35/`: `vision_wasm_internal.wasm` (11,153,617 bytes, 3,273,990 gzipped), its loader (322 KB), the module (`vision_bundle.js`, 137 KB) and the licence.
- The model: `docs/assets/models/face_landmarker-float16-1.task` (3,758,596 bytes), its licence and a note of its terms (made for AR entertainment; not for identifying anyone).
- `npm run vendor:mediapipe` copies the runtime from `@mediapipe/tasks-vision` 0.10.35 and fetches the model, checking each file's SHA-256. These files are named by their version and carry no version tag, so a browser keeps them between publications of the site.
- MediaPipe's mean face (`sdk/src/modules/face/canonical.ts`, written by `scripts/canonical_face.py` from MediaPipe's own files at 0.10.35): its points in centimetres, its texture coordinates, its triangles and the outlines MediaPipe names.

What it does, and how it differs from the plan above:

- `FaceSession` is as planned. It also has `attach(object, { face, point })`, and `loop: 'page'` with `beforeDraw` / `afterDraw` for A-Frame. Its world is the camera's: metres, the camera at the origin looking down -Z.
- `FaceMesh` is the face's surface to paint, laid out as MediaPipe's mean face's texture, its eyes and mouth open unless closed. `FaceOccluder` draws the face and an ellipsoid the size of an average head into the depth only (`HEAD_SHAPE`, kept at least 4.8 mm behind every point of the mean face).
- The model runs on the page, not in a worker: the face session reads no frames in a worker that it could share. On 'auto' it runs on the graphics chip where the browser has WebGL 2, and falls back to the processor if that fails.
- It needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later). MediaPipe's build without SIMD is not hosted, and the session says so to the person holding the phone.
- The demo (`docs/face-demo.html`, with `docs/assets/quar-face-looks.js`) has the three looks decided above: glasses and a top hat that lifts with the eyebrows; a gold mask painted in the face's texture layout, with feathers; make-up multiplied into the picture, in three sets of colours. It has photos and video and a "More" panel, as planned.
- The core changed only where the session's A-Frame helpers became shared (`sdk/src/session/aframeScene.ts`) and where the demos' start button serves the face session as well (`quar-demo.js`). The engine and `quar-sdk.js` gain no tracking.

The checks, as done:

- The test picture is not a CC0 model, as planned, but MediaPipe's own mean face, with eyes, brows and lips painted in its texture layout, drawn by WebGL on a head as a camera of known lens sees it. Every point is therefore known in the picture and in space.
- At five poses (facing, turned 25 degrees, nodding and tilted, near and aside, further off), the points found lie on average 2.9 to 3.7% of the distance between the eyes from where they are drawn, the distance is within 1 to 3.5%, and the turn within 0.4 to 6.5 degrees (tolerances 8%, 8%, 10% and 10 degrees).
- In A-Frame, a ball held on the tip of the nose is drawn exactly where MediaPipe found the tip, which lies 7% of the distance between the eyes from the drawn tip (tolerance 15%).
- A photo shows the face on the side the camera saw it, where the page shows it on the other.
- MediaPipe takes 27 to 29 ms a frame on the processor in headless Chromium.

Seen on a phone: on an iPhone the demo works, by the user's eye (2026-12-15: "it works now", once MediaPipe's WebAssembly, left out of the first commit by `.gitignore`, was in place). Later the same day, on Android: "face demo working on Android" (which phone and browser were not said). Which looks were tried, where the model ran and its time a frame were not said. Not yet seen: anything measured on a phone.

Asked for then: "Would be good if the face demo would have a preloader. It's boring to wait with a static page." The session says how far loading has come (`loading`, `onLoading`), fetching the WebAssembly itself beside the model and handing it to MediaPipe from memory. The demo shows it on the start screen and over the view, beside MediaPipe's mean face in dots that light from the brow down.

## Hands, as built (2026-12-15)

Begun at the user's word, "continue to the next topic". Asked before building: what the palm holds ("A little flame") and which camera the demo opens with ("The back camera").

Files:

- The module: `sdk/src/modules/hands/`, built into `docs/assets/quar-hands.js` (57 KB, 17 KB gzipped) with `quar-hands.d.ts`. CI checks that both are the build of their sources. What faces and hands share (loading MediaPipe and a model, counting the bytes, making the model on the graphics chip or the processor) moved to `sdk/src/modules/mediapipe.ts` and `util.ts`, and each bundle carries its own copy.
- The model: `docs/assets/models/hand_landmarker-float16-1.task` (7,819,105 bytes), its licence and a note of where it came from, fetched and checked by `npm run vendor:mediapipe`. The runtime is the one faces use.

What it does, and how it differs from the plan above:

- **No session of its own.** `Hands` rides on a session the page already has, as planned: the AR session for the back camera, a face session for the front one, or both (it looks in whichever runs). For that, every session now has `cameraFrame()`: the camera's new frame in the frame being drawn, with its lens and where the camera was. The face session can run without faces (`faces: 0`), loading no face model.
- **Where it looks.** On the QUAR engine, in the camera's video itself, every camera frame, through the lens the tracker assumes; not in the frames the session reads for the tracker, which are grey and small. On the browser's own AR, in the camera's picture, which needs camera access, and only once the session has learned which way up the browser hands it over: a hand found in a picture turned over would be a mirrored hand, upside down. The demo asks for a little turn of the phone until then.
- **Where a hand is.** MediaPipe gives each hand's points in the picture and in metres about the hand. The second set is made the size of an average hand (9.8 cm from the wrist to each knuckle, `HAND_SIZE`): the model's own size changes with the view, and the drawn hand seen from the back came out half its size, so at half its distance. At first that shape was moved until it fell where the points were seen, and each point put on its own line of sight at the depth found.
  - **Redone the same day, after the first try on a phone** (which phone and browser were not said): a photo of the watch on a left hand lying back up, seen at a slant, and the words "Watches are not on the wrist and the size is inadequate". The model sees a tilted hand as more nearly facing the camera than it is, and flatter; moved but never turned, a drawn hand lying tilted away came out turned 25 degrees towards the camera typically (48 at worst) and up to 58% too far, so the watch stood off the wrist and was drawn small.
  - Now: the model's shape is turned and moved onto the lines of sight, for a first distance. An average palm (the generic WebXR hands' wrist and knuckles, `PALM_SHAPE`) is then fitted to where the wrist and knuckles are seen, held a little to the model's own turn of its palm. The picture says how far the palm is tilted and how far off it is, and the model which way, which a nearly flat palm leaves open. The fingers hang from the palm as the model has them lying against it.
  - On drawn hands lying tilted, the palm's facing is now typically 9 degrees off (20 at worst) and the distance 6% (15% at worst). A palm facing the camera and turned to one side can still be read as turned to the other (81 degrees at worst, 66 before): the model decides there. The pinch is measured across from the picture and in depth from the model's shape.
- **On the page, not in a worker**, as for faces. The engine's worker reads its frames grey and small, for the tracker; the hands are looked for in the video at its own size and colour.
- **The engine reads the camera's picture only while the page asks for it** (it used to read one with every tracked frame for any page that asked for pictures at all; about 41 ms a read on the Galaxy A51). The hands demo asks for pictures on the AR session, which only the browser's AR needs.
- **The demo** (`docs/hands-demo.html`, with `docs/assets/quar-hands-looks.js`) has the three looks decided above: a watch on the wrist (made more high end at the user's request: "Let's make the watch more high end for this demo"), a little flame over an open palm that goes out with a puff when the hand closes or turns, and sparks from the fingertips with a burst at a pinch. The back camera comes first, and at a computer the front one. Photos and video, "More", and the model's progress on the start screen, as for faces.
- **A fourth look, "Points"** (added 2026-12-15 at the user's request, "I want to see what it detects"): the model's 21 points and the lines between them; an arrow out of the palm; the forearm as placed, with a band where the watch goes. The hint gives each hand's distance and facing. On the user's palm-up photo, run on this machine, the forearm as placed came out about two thirds as wide as the arm in the picture, on a wrist the user says is of ordinary size.
- **The forearm measured in the picture** (2026-12-15; the user chose "Fit it to the wrist seen" over leaving the average arm or a slider). The arm's two edges are looked for along seven lines across it, 1.5 to 4.5 cm behind the wrist: each edge straight through at least four lines, the two nearly side by side, skin the colour of the palm between them. Where they are clear, the arm is made as many times wider as it is seen wider than an average arm would be where the hand is placed (`Hand.forearm`), which makes up for a hand placed too far as much as for the arm itself. The hider's forearm follows it. Since the evening of the same day the width is set once, when four readings over half a second agree, and kept between 0.8 and 1.25 times an average arm. The user had written "Once it is set, it's scale should not change". The demo's watch keeps its case a real watch's size and builds its strap round the arm as set. Scaling the whole watch by the measure, as first done, put a case 1.33 times too large on the sleeve in one frame of the user's video.
- **The forearm followed where the wrist bends** (2026-12-15, evening; the user: "you've told something about wrist bend as the next step"). The arm is looked for straight on from the hand and turned 35 degrees either way in the picture: on lines across each guess, the run of the palm's colour an arm wide nearest the line's middle; the straight line through the middles that most agree; then, in space, the least bend from straight on that puts the arm on that line (one camera cannot see a bend towards it or away from it). The width is measured along that line, and again along the middle of the edges found. The line is followed in the hand's own axes: a reading is taken only where one of the two before it agrees with it (10 degrees, 1 cm), and the arm goes over to it in a quarter of a second; it goes back to straight on 2 s after the last. `Hand.forearm` gains `position`, `rotation` and `seen`, `attach` the place `'forearm'`, and the hider, the demo's watch and Points follow the arm. On the user's video, run through the module on this machine: followed in 330 of 400 frames with a hand, within 2.4 degrees of a fresh find typically, its largest change between two frames 4.8 degrees, a new bend followed about half a second late.
- **A followed hand kept steady** (2026-12-15, evening; the user: "It shouldn't also shake so much, maybe a Calman filter?", and "When we placed watch and are moving the phone closer to the wrist, the watch should stay "immovable" if the wrist doesn't move"). It is part of the hands module (`steady.ts`), not the core.
  - A nearly flat palm's picture can be read two ways, tilted one way or the other about the line of sight, and the model went over to the other way for up to half a second, five times in the video. The reading the hand's turn so far expects is now kept, until the picture plainly says the other or the model has said it for two seconds.
  - The wrist's place, its distance and the hand's turn are Kalman filtered in the world's axes.
  - On the video, the median shake fell for each of these:

    | What shook | Before | After |
    |---|---|---|
    | The wrist across the picture | 2.5 px | 0.9 px |
    | Its distance | 1.1% | 0.11% |
    | The palm's tilt | 1.5 degrees | 0.3 degrees |

  - Steps of 12 degrees or more in the palm's facing fell from 11 to 1 in 403 frames.
  - The user then sent a video (an iPhone 13 Pro, the left hand palm up, turned over and back) and a photo of the left hand beside a card of standard size (85.6 mm wide), both looked at on this machine only and not kept. The card said the wrist is about 6.1 cm across (the average arm's 5.8) and the hand 6% nearer than placed. In the video the arm measured 1.21 to 1.35 times an average one palm up, and 1.46 to 1.66 back up, its edges on the arm's outline when drawn over the frames.
- **The watch kept on the wrist, and placed better** (2026-12-16, after a video and two photos from the phone: "When I want to have a look at the watch details, the watch disappears. Can we make it stay even if the hand is lost? Also in many cases it puts the watch in a wrong manner"; the user chose all of: stay on the wrist; judge the wrist's turn better; keep the case on the arm as seen; move the case nearer the hand).
  - A hand lost while its arm is still in the picture is kept as it was last placed (`keptHand`, `attach(…, { whenLost: 'stay' })`, `hands/kept.ts`): twelve patches of the arm behind the wrist compared by hue with how they looked while the hand was followed, every quarter of a second; two misses running let it go. The demo's watch and its hider stay, and the hint says so. A stall of the camera's frames lets it go only after two seconds (the same day: at half a second, as for followed hands, the site's test lost the watch while two such tests ran at once, their frames coming 0.6 to 0.7 s apart).
  - The palm the placing fits is the palm as the model marks it, read off 770 looks at the site tests' drawn hands (`PALM_SHAPE`): the model puts the wrist 1.7 cm along the hand from the joint. Drawn hands now come out 2.8% too far typically, against 7.1%, and the palm's facing a degree nearer the truth typically (worse at one pose: a right hand turned 50 degrees aside, now read turned the other way as the left one already was).
  - The demo's case sits 2 cm behind the wrist (2.7 before; on a phone it sat on a jacket's cuff), and is turned about the arm, with its hider, where the placing has it more than about 40 degrees round from facing the camera (`roundTheArm`), so that it is seen on the arm as placed.
  - What is not known: on the user's two photos the placing had the back of the wrist 20 degrees round from facing the camera and MediaPipe's own shape 40. Replayed afresh on a laptop the first photo puts the case on the arm's middle, where on the phone it sat a half-width higher, so what put it there came from the frames before it. The turn about the arm does nothing on those photos.
- **A hand's side kept steady** (the same day): in the video the model called the left hand a right one twice. The model's word is now weighed over a second and a half, a hand changes side only when the balance is clearly the other way, and a hand found again within 3 s near where one was lost keeps its side. Played through the demo at its own speed, the video had its hand called right in 12 of 96 samples before, none after.

The checks, as done:

- The test picture is not a CC0 model, as planned, but the generic hands of the WebXR input profiles (`@webxr-input-profiles/assets` 1.0.20, MIT), with forearms, drawn by WebGL as a camera of known lens sees them, before a speckled wall that stands still (with nothing behind the hands, the engine took a hand that turned for the camera going round it, and the hand was put wrongly).
- At six poses of one hand and with two hands, on the back camera and the front one: the points found lie on average 5.4 to 6.8% of the palm's length from where they are drawn, in space 3.3 to 8.6% of the distance, the distance within 6% and the palm's turn within 3 to 20 degrees (tolerances 12%, 15%, 12% and 30 degrees). Since the hands were placed afresh: in space 3.2 to 8.5%, the distance within 10%, the turn within 0.5 to 24 degrees.
- Hands lying tilted away, as on a table or a bed (added after the phone's photo): the palm's tilt 0.5 to 11 degrees off, the distance 5 to 12% long, the watch on the wrist within 0.04 to 0.09 of the palm's length, drawn at 0.86 to 0.96 of its size (0.93 to 1.03 once it followed the forearm measured; with the case its own size again, it is seen 0.86 to 0.95 as large as it would be where it belongs).
- The forearm measured on the drawn hands, against how wide the drawn arm is seen: 1.00 to 1.11 over three runs, then 0.99 to 1.14, on hands held up, lying tilted away with their backs up and on the browser's AR. Where it runs, on the three hands lying tilted away with their backs up: within 5 degrees of the drawn arm in the picture, and within 0.053 of the palm's length of its middle line. The hand lying palm up still has no arm found. It was put down to its bent wrist until the arm's own line was looked for; it is not that (straight on runs within 4.5 degrees of the drawn arm in the picture), and why is not known. MediaPipe reads the drawn wrist about 2 cm further along the hand than the drawn joint, so a drawn palm looks a tenth shorter to it than it is.
- In A-Frame, a ball held on the tip of the index finger is drawn within 0.02 px of where MediaPipe found the tip, which lies 6% of the palm's length from the drawn tip.
- On the browser's own AR, emulated by IWER with a picture of the drawn hand as the camera's picture: nothing is looked for until the way up is learned; then the points lie 5.5% of the palm's length from the lines of sight through the picture.
- MediaPipe takes 82 to 116 ms a frame on the processor in headless Chromium.

Seen on a phone: once (2026-12-15), the watch off the wrist and too small; placed afresh the same day. A second photo followed, on a hand held palm up, taken with the new placing (where the strap was drawn says so): the strap was on the wrist, but narrower than the wrist. The forearm measured in the picture and the steady side followed from the user's video. A third report followed too: "the watch is on the wrist now, but sometimes it gets too big", and shaking. It led to the filtered pose, the arm set once, and the case at its real size, and the forearm followed where the wrist bends came after. A fourth report (2026-12-16, a video and two photos, with all of those): the watch went when the phone was brought close to look at it, and often sat on the edge of the wrist or a jacket's cuff ("in many cases it puts the watch in a wrong manner"); nothing was said of shaking or of its size. What followed (above) was seen on a fifth try (2026-12-16 afternoon, a photo and a video): "It's better, but still crops the model sometimes too much". The watch stayed on the wrist with the phone brought close; its strap was at times cut off just past the case, where the watch had been shown round an average arm before the arm was measured and the hider then grew to the arm measured. The strap is now fitted round the arm once it is measured, and the hider goes round the arm the strap was made for; not yet seen on a phone. The video also showed a kept watch staying off the wrist for about 0.9 s when the arm moved along its length: the check that keeps it compares colours, which are the same all along an arm.

## The sky, as built (2026-12-16)

Begun at the user's word, "continue to the sky effects". Asked before building, with every option taken: which looks (for the night "Stars and the Moon, Northern lights, Shooting stars, A giant planet"; for the weather "Snow that settles, Rain and a thunderstorm, A rainbow after rain"; flying "Hot-air balloons, Paper lanterns, An airship"), how they are offered ("Three groups") and how the tutorial's files come ("A zip of its own").

Files:

- The module: `sdk/src/modules/sky/`, built into `docs/assets/quar-sky.js` (85 KB, 24 KB gzipped) with `quar-sky.d.ts`. CI checks that both are the build of their sources. It shares `mediapipe.ts` and `util.ts` with the other two, and carries its own copy.
- The model: not the file weighed above (`semantics_fp32.tflite`, 5.0 MB, among their test data), but `reality/engine/semantics/data/semantics_mobilenetv3_separable_quarter_fp16.tflite`, the one their engine embeds for its sky effects ("semanticsnetportrait"): a MobileNetV3 network at a quarter of its width, in 16-bit floats, 2.5 MB. It carries no terms of its own; their README puts the repository under the MIT licence, SLAM aside. Hosted as `docs/assets/models/sky_segmenter-8thwall-float16-1.tflite`, with their licence and a note of where it came from and what was changed.

What it does, and how it differs from the plan above:

- **MediaPipe's segmenter would not take the model as it was.** It refuses a model with float input unless the model's metadata says how to scale the picture's values, and 8th Wall's has none: their engine scales the picture itself, to 0..1. `sdk/tflite-metadata.mjs` writes that metadata (TFLite Support's, `TFLITE_METADATA`) into the file, in front of the original, whose bytes are kept. `npm run vendor:mediapipe` checks the hash as fetched and as hosted.
- **A copy of the model for wide pictures.** The model looks at upright pictures 144 wide and 256 high. On 213 views of three real panoramas (CC0, Poly Haven), a wide frame turned on its side for it agreed with the model's own upright reading of the same directions at 0.49 to 0.55 (the sky's intersection over union), some views at 0. The network is all convolutions, so swapping the sizes written into the file gives the same network looking at 256 by 144 (`landscapeModel`, made in memory the first time a wide picture is wanted): 0.97. A frame of another shape is squeezed up to 1.35 times (3:4 at 0.98, 9:20 at 0.99), and its middle cut out beyond that.
- **Upright whichever way the phone is held**: the frame is turned by quarter turns by which way is up in the world, so a phone on its side with its screen locked still shows the model the sky at the top.
- **The sky kept all round**, not only in the frame: each look is steadied against the last, carried over by the camera's turn, and written into a map of the world's directions, a degree each, whose trust halves every 10 s out of view. What is drawn in the sky can then be masked where the last look did not reach: at the edge of the view while the phone turns, and behind the person.
- **The layer between the picture and the scene**, as planned. But the camera's picture lies under the page's canvas (a video on the engine; the browser's own drawing on its AR), so the layer can darken the rest of the picture evenly and add colour to it, no more.
- **Things in the sky are far off**, kept round the camera wherever it goes, so they stand in the same directions as the phone moves, whatever the world's units. They are not placed in the session's world at a distance.
- **On the page, not in a worker**, as for faces and hands, and never for more than a third of the time unless the page says otherwise.
- **The demo** (`docs/sky-demo.html`, with `docs/assets/quar-sky-looks.js`): the three groups and ten looks chosen, new things where the phone points and "Bring here". The new skies are one shader, each look weighed by a uniform so that one passes into the next without the real sky showing between them; its noise comes from a picture of random numbers (a fetch is cheaper on a phone than hashing whole numbers) and the Milky Way is drawn once into a picture of its own. The page draws at most one and a half pixels to each of its own, where the other demos draw two. On this Mac's Intel graphics chip the layer then took 2.2 to 3.5 ms a draw at 390 by 780 pixels (3.0 to 5.7 before); not measured on a phone.
- **The tutorial** ("A night sky over the roofs") and its zip of its own: about 6.4 MB. Before building it I had told the user about 14 MB; MediaPipe's WebAssembly compresses to about a third of its size in the zip.

The checks, as done:

- The test picture is a real photograph, not a drawing: Greg Zaal's "Rooitou Park" from Poly Haven (CC0), a panorama of a park with a clear sky, trees and houses round it, shown as a phone's back camera would see it. How much of each view is sky is counted from the panorama's own blue pixels.
- On the engine, with the model on the processor in headless Chromium: the share of the view that is sky within 0.1 of the panorama's (0.629 against 0.626), the sky high ahead and none on the grass, in the world as in the view; every look drawn and measured against the park's own picture; a photo; things brought where the phone turned. The model took 27.8 ms a look there, three looks a second.
- On the browser's own AR, emulated by IWER with camera access: 0.337 against 0.336. The emulated camera draws the picture by its two corners, which is exact only while the phone is level, so the page could not learn the way up from motion there, and the test hands it over as remembered on the device. The learning stays tested by the hands and the photo tests.
- In A-Frame: the layer's colours where the park's sky is, and a ball drawn only in the sky.
- 8th Wall's own test photographs were looked at on this machine only (their terms are their repository's), and are not kept.

Seen on a phone: once (2026-12-16, at dusk, in a park with bare trees; a photo from the user, analysed here only). The sky was found through the trees, and the night, the northern lights and the planet were drawn only there. Thin branches were taken for sky and clumps of twigs for not-sky, so the planet had soft dark holes and its ring was smeared: the model sees the picture at 144 by 256.

At night, on panoramas (the same day, a scratch harness, not kept). On ten night panoramas (CC0, Poly Haven), each seen as a phone held upright sees it, exposed brighter and darker: a blue night sky over a lit city square, a modern quarter at dusk or a suburban street is found well (looking 40 to 60 degrees up, 65 to 91% of the view taken for sky, with clean edges round buildings and leafy trees); bare trees are taken whole for not-sky; an overcast city sky lit orange by street lamps is hardly found (2 to 14% looking up), and a purple-grey cloudy one only in patches; dark cloud straight overhead is missed when the picture is dark (19% against 79% exposed brighter), and a starry sky looking up (0 to 7%), while the same skies are found near the horizon. Two things could help, neither built: refining the sky's edge with the camera's own picture, at its own resolution, for branches; and taking a colour cast out of the picture before the model sees it, for skies lit orange, which would have to be measured on these panoramas first.

## Sources (as read on 2026-12-14)

- 8th Wall's open release:
  - [8thwall.org: open source](https://8thwall.org/docs/open-source)
  - [its licence](https://8thwall.org/docs/engine/license): SLAM is in a binary-only release; hand tracking was not released
  - [the repository](https://github.com/8thwall/8thwall) (MIT)
  - [the announcement](https://8thwall.org/blog/8th-wall-open-source)
  - [Road to VR's report](https://roadtovr.com/niantic-webar-platform-8th-wall-open-source/)
- Google's MediaPipe:
  - `@mediapipe/tasks-vision` 1.4.0 on npm (Apache 2.0). Sizes were measured from the package: `vision_wasm_internal.wasm` is 14,754,812 bytes, 4,168,565 gzipped.
  - The models' sizes were read from Google's model storage: `face_landmarker.task` (float16) is 3,758,596 bytes and `hand_landmarker.task` (float16) 7,819,105.
- The sky model alternative: [U²-Net sky segmentation on Hugging Face](https://huggingface.co/JianyuanWang/skyseg) (MIT).
