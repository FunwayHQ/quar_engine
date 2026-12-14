# Phase 9: faces, hands and the sky, as optional modules

Decided on 2026-12-14, in answers to questions. Nothing is built yet: the work paused after the decisions were recorded, as asked.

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
| Tutorials | One per module, written once that module has been tried on the user's phones |

## The options that were weighed

What runs the models:

- **Google's MediaPipe** (chosen). Google's runtime and models, Apache 2.0, using the GPU where it can. It is the quickest way to a working page, and it is heavy:
  - the runtime is 14.8 MB of WebAssembly (4.2 MB gzipped);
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
- MediaPipe's runtime is hosted once, in `docs/assets/vendor/mediapipe/`: its WebAssembly, its loader and its licence, pinned to one version (1.4.0 when this was written).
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

- for faces, the scene's face session (`quar-face`), an entity held on the face or a point of it (`quar-face-anchor`), and the face's mesh to paint (`quar-face-paint`);
- for hands, `quar-hand` and `quar-hand-joint`;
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
- **8th Wall's sky model in MediaPipe's segmenter**: it is untried. If the segmenter does not take the model as it is, the model has to be run another way or converted.
- **The repository grows by about 30 MB** (the runtime, 14.8 MB; faces, 3.8; hands, 7.8; the sky, 5.0), and again with each new MediaPipe version kept.
- **Test pictures**: faces and hands drawn from 3D models may not be found as real ones are, and the licences of what is used have to be checked.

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
