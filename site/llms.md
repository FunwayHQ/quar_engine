# QUAR Engine

> An open-source WebAR SDK: markerless AR in the browser, with no app. A camera tracker written in Rust and compiled to WebAssembly (about 300 KB gzipped), and a TypeScript SDK whose AR session runs a page on that engine on an iPhone, and on the browser's own AR (WebXR) on Android phones that have Google's ARCore. Open source under the MIT licence. Everything runs on the device: nothing is uploaded.

What it does, as of 2026-12-16:

- Follows the camera in six degrees of freedom (turning and moving) from the camera's picture, helped by the gyroscope where the browser gives it. No markers are needed.
- Finds floors, table tops and walls, answers hit tests on them, and keeps placed things on anchors that move with the map when it is put right.
- Measures distances in metres from the accelerometer once the phone has been moved side to side for a few seconds, and measures them again as its map grows (that only in simulation so far). Until then, a page can say how high the phone is held above the floor, and the engine's world is sized by the floor once it is found (which takes a step or so): as right as that height (in the SDK session since 2026-12-16; not yet tried on a phone).
- Reads QR codes (versions 1 to 6) and places things on them; finds and follows registered pictures, and labels round bottles and cups.
- Coaches the person holding the phone, takes photos and videos of what is shown, and runs in A-Frame scenes (seen working on an iPhone and an Android phone) and on headsets' browsers (tried only in an emulator).
- Finds faces in the front camera's picture, as an optional module (2026-12-15) that a page loads only if it shows faces: glasses, hats, masks and make-up follow the face as it turns and changes expression. Google's MediaPipe (release 0.10.35, hosted with the site) runs in the page; the picture is sent nowhere.
- Finds hands, as a second optional module (2026-12-15), in the camera of either session (the back camera, on the engine or on the browser's own AR where it hands its picture over, or the front camera): each hand's 21 points in the same world as everything else, which hand it is, how open it is, and things kept on it. MediaPipe's hand model runs in the page.
- Finds the sky in the back camera's picture, as a third optional module (2026-12-16), and keeps it in the session's world all round: a new sky (a starry night, snow, a storm, a rainbow) is drawn where the real one is, and things far off (the Moon, balloons, an airship) go behind roofs and trees. The model is 8th Wall's own (MIT licence), run by MediaPipe in the page.

Where it has been tried, as of 2026-12-16:

- On an iPhone in Safari: hit testing, walls, the toy rocket, the QR anchor, and the face demo (2026-12-15). Seven recordings from that iPhone have been replayed through the engine on a laptop, to measure it.
- On a Samsung Galaxy A51 in Chrome, on the browser's own AR: the rocket, walls, hit testing, and photos and video.
- On the same Galaxy A51 in Chrome, on the QUAR engine run in a worker (2026-12-16, hit testing): the gyroscope came into use there for the first time (60 motion readings a second reached the engine, against 5 or 6 when it ran on the page), but only 5 of the camera's 9 frames a second were tracked, what was placed drifted, and the floor was read as something 26 cm up.
- On an Android phone (which, and in which browser, was not said): the face demo (2026-12-15).
- On both of those phones, the iPhone and the Galaxy A51 (the browsers not said): the A-Frame scene and the toy ship, both written in A-Frame (2026-12-15).
- On a phone (which, and in which browser, was not said): the hands demo five times (2026-12-15 and 16). First a watch sat off the wrist and too small. How a hand is placed was then redone (how far it is tilted and how far off it is now come from where the wrist and knuckles are seen, on an average palm); on the second try, on a hand held palm up, the watch's strap sat on the wrist but was drawn narrower than the wrist. The forearm was then measured in the camera's picture and the watch sized by it; on the third try the watch sat on the wrist but was at times too large, and shook. A hand's pose was then filtered, the arm's width set once (between 0.8 and 1.25 times an average arm), the watch's case drawn at a real watch's size with its strap round the arm, and the forearm's own line found in the picture and followed where the wrist bends (as little bend as the picture allows: one camera cannot see a bend towards it). On the fourth try (2026-12-16), with all of that, the watch went when the phone was brought close to look at it, and often sat on the edge of the wrist or on a jacket's cuff. Since then a hand lost from view is kept while its arm is still in the picture, with the watch on it, and a hand is placed by its palm as the model marks it (on drawn hands 2.8% too far typically, where it was 7.1%). On the fifth try (2026-12-16) the user found it better, the watch staying on the wrist with the phone brought close, but its strap was at times cut off just past the case: put right since, not yet tried on a phone.
- On an iPhone, in Safari, on the QUAR engine (2026-12-16): distances in metres from the accelerometer, checked once against something of known size. Across a bank card (85.6 mm long), the tutorials' measuring tape read 8 cm between marks 8.7 cm apart; by the size of its own marks, the engine took the card for about 80 mm, about 7% short. One measurement of one small object.
- Everything else, including finding its place again after the picture is lost, image targets, faces (which have only been seen working on phones), and hands (above), has been measured in simulated rooms, on replays of the recordings, and in headless browsers, not yet on a phone. The sky has been seen on a phone once, at dusk (2026-12-16): found through bare trees, with the branches blotchy. On night panoramas shown to a headless browser, a clear night sky is found well and a cloudy city sky lit orange by street lamps hardly at all.

What it does not do yet: AR tied to places on a map; it is not published on npm (the tutorials' starter download has everything; faces and hands, and the sky, come in downloads of their own with MediaPipe and their models).

## Docs

- [Questions](https://engine.quar.pro/#questions): does it need an app, does it work on an iPhone and on Android, how large is it, what it does not do yet
- [README](https://github.com/FunwayHQ/quar_engine#readme): what QUAR is, how to build it, its limits
- [SDK reference](https://github.com/FunwayHQ/quar_engine/blob/main/sdk/README.md): the AR session and the engine's wrappers
- [Changelog](https://github.com/FunwayHQ/quar_engine/blob/main/CHANGELOG.md): what changed, with measurements
- [Claude Code plugin](https://github.com/FunwayHQ/quar_engine/tree/main/plugins/quar): a skill for building AR pages with QUAR
