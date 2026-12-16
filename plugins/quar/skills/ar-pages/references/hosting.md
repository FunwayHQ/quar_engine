# Hosting a QUAR page, and trying it on phones

## The folder

```text
site/
  index.html     a starter page, made the person's own
  quar/          from get-quar.mjs: the session, the engine, the worker
  vendor/        from get-quar.mjs: Three.js r187, A-Frame 1.8 with --aframe
  models/ ...    the page's own files
```

Every path in the starter pages is relative (`./quar/...`, `./vendor/...`),
so the site can live in a sub-folder of a host, as GitHub Pages serves a
project. Keep the licences that come with the files (`quar/LICENSE.txt`,
`vendor/LICENSE-*.txt`).

Nothing is loaded from another server at run time, and nothing should be:
a page that reaches for a CDN pairs whatever that serves with the engine
it was not built with, and fails where the network does.

## Serving it

A phone gives a page its camera, its motion sensors and its AR only over
HTTPS. Any static host does: GitHub Pages, Netlify, Cloudflare Pages, or a
server with a certificate. There is no build step and nothing runs on the
server.

- `.wasm` should be served as `application/wasm` (most hosts do; otherwise
  the engine still loads, more slowly, with a warning in the console), and
  `.js` as JavaScript, which module scripts require.
- After an update, a host's cache can hand a phone the new session with the
  old engine for a while (ten minutes on GitHub Pages). Wait that long, or
  reload twice, before judging a change on a phone.

To bring QUAR up to date, run get-quar.mjs again into the same folder: it
replaces `quar/` and `vendor/` file by file. `quar/SOURCE.txt` says which
commit the files came from; `--ref <commit>` fetches that one again.

## On the computer

```bash
cd site && python3 -m http.server 8080
```

`http://localhost:8080/` counts as a secure page on the computer itself. A
laptop has no AR of its own and no motion sensors: the page runs the
engine with the webcam, which is enough to see that it loads, starts and
draws, not to judge tracking. Open the browser's console: there should be no
errors, and `window.ar.session` (the starters set `window.ar`) can be
looked at.

## On a phone

- **iPhone (Safari)**: the engine. Start asks for the camera, then for
  "motion and orientation" access; both are needed for good tracking. Move
  the phone a little to one side at first: one camera sees depth only once
  it has moved.
- **Android phone with ARCore (Chrome, Samsung Internet)**: the browser's
  own AR. Start opens it (the browser may ask first). `?tracking=engine`
  in the address runs the engine instead, to compare.
- **A headset's browser**: its own AR, as on an Android phone. Aim with a
  controller and pull its trigger to act; the page's buttons are not shown
  over the AR view. Tried only in an emulator.
- **Other phones and browsers**: the engine.
- **A computer, at a desk**: `?tracking=preview`, the made-up room (SKILL.md,
  "Try it at a desk"). It needs no HTTPS on `localhost`.

To reach a page on the computer from a phone, the phone needs an HTTPS
address: publish the folder to a host, or use a tunnel that gives the
computer's server an https address. `http://` on the local network is not
enough: the phone refuses the camera there.

To see the phone's console: on Android, USB debugging and `chrome://inspect`
in Chrome on the computer; on an iPhone, Web Inspector (Settings, Safari,
Advanced) and Safari's Develop menu on a Mac. `ar.session.backend`,
`ar.session.can` and `ar.session.details` (the engine's points, frame time,
gyroscope and sensor rates) say most of what goes wrong.

## The address switches

| Switch | Does |
|---|---|
| `?tracking=engine` | The engine, even where the browser has AR of its own. |
| `?tracking=webxr` | The browser's AR, without falling back to the engine if it fails to start (where the browser has no AR at all, the engine runs, with a warning in the console). |
| `?tracking=preview` | The made-up room, to try a page at a desk without a phone. It is not tracking: the room never loses its place. |
| `?thread=page` | The engine on the page's own thread rather than in the worker (Chromium's browsers use the worker otherwise). |
| `?thread=worker` | The engine in the worker wherever there is one. |
| `?backdrop=video` | On the engine, the camera's picture as the browser plays it, rather than drawn in step with the scene (only where the page passes `backdropFromAddress()` to the session; the starter pages do not). |

The starter pages pass these to the session (`preferenceFromAddress()`,
`threadFromAddress()`); keep that in a page made from them.

## Models

Three.js's glTF loader is not in `vendor/`. It has to come from the same
Three.js release as `vendor/three.module.min.js`, r187, with the two files
it imports, into `vendor/addons/`:

```bash
mkdir -p vendor/addons/loaders vendor/addons/utils
curl -fsSL -o vendor/addons/loaders/GLTFLoader.js https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/jsm/loaders/GLTFLoader.js
curl -fsSL -o vendor/addons/utils/BufferGeometryUtils.js https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/jsm/utils/BufferGeometryUtils.js
curl -fsSL -o vendor/addons/utils/SkeletonUtils.js https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/jsm/utils/SkeletonUtils.js
```

The page's import map then reads
`{ "imports": { "three": "./vendor/three.module.min.js", "three/addons/": "./vendor/addons/" } }`,
and `import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'` loads
it. A model compressed with Draco or KTX2 needs those decoders too, hosted
the same way; an uncompressed `.glb` does not. A-Frame has a loader built in
(`gltf-model`). Keep models small: they come over a phone's connection.
QUAR's own pages draw their things from Three.js shapes and load no models,
so this path is not in QUAR's tests.

Load a model before the tap, with the rest of the page, so that the tap can
start the session at once; put the loaded scene (`gltf.scene`) where the
ring is and hold it as the starters hold their box.
