---
title: Moving from 8th Wall to QUAR Engine, part by part
heading: From 8th Wall to QUAR, part by part
summary: A page built on 8th Wall's engine is rewritten rather than converted, but most of its parts have a counterpart. Here is what each becomes, from starting the camera to image targets and faces, and what has none yet.
description: Moving an AR page from 8th Wall to QUAR Engine: xrweb, hit tests, scale, image targets, xrface, xrlayers and capture, each with what it becomes in QUAR, and what has no counterpart yet.
published: 2026-12-20
checked: 2026-12-20
---

QUAR's makers wrote this page. Every name it gives from 8th Wall is taken from 8th Wall's own documentation, listed under [Sources](#sources) as it read on the day shown above. If something here is out of date, or unfair to 8th Wall, please [open an issue](https://github.com/FunwayHQ/quar_engine/issues). How the two compare as a whole, their licences included, is in [QUAR Engine and 8th Wall, compared](8th-wall.html).

## Before you start

**Have your files.** Projects that 8th Wall still hosts stop after 28 February 2027, and can no longer be exported. [What happens when, and how to ask for the files](8th-wall-hosting-ends.html).

**What stays.** The scene: its Three.js or A-Frame objects, models, materials and animations. QUAR draws with the page's own Three.js, or with A-Frame's.

**What changes.** How AR starts, how things are placed and kept in their place, and how pictures and faces are found. QUAR's interface is its own, and it is read frame by frame: where 8th Wall sends an event when an image target is found, a QUAR page asks in each frame what was found.

**Two ways of tracking behind one session.** 8th Wall runs its own world tracking on every phone. QUAR runs the browser's own AR (WebXR) on an Android phone with Google's ARCore, and its own engine elsewhere, an iPhone among them; the page is written once, and `session.backend` says which runs. On the browser's AR, distances are in metres from the start. On QUAR's engine they are in its own units until the phone has been slid side to side for a few seconds and the accelerometer has put them in metres.

## Part by part

| | 8th Wall | QUAR |
|---|---|---|
| World tracking in A-Frame | `xrweb` and `xrconfig` on the scene: `<a-scene xrconfig xrweb>` | `quar-ar` on the scene, `<a-scene embedded quar-ar>`, with `registerAFrame(AFRAME, options)` called before the page awaits anything |
| World tracking in Three.js | `XR8.Threejs.pipelineModule()` added with `XR8.addCameraPipelineModules`, then `XR8.run({ canvas })`; the scene, camera and renderer from `XR8.Threejs.xrScene()` | `ARSession.create({ renderer, scene, camera, stage, engine })` with the page's own renderer, scene and camera, then `session.start()` from a tap |
| Loading and errors | XRExtras' `xrextras-loading` for the loading screen and the camera prompt; the `realityready` and `realityerror` events | The page's own start screen: `start()` asks for the camera and the motion sensors from the tap, and rejects with an `ARSessionError` whose message is written for people |
| Placing on a surface | `XR8.XrController.hitTest(x, y, includedTypes)`, `x` and `y` from 0 to 1, with types such as `FEATURE_POINT` and `DETECTED_SURFACE` | `session.hitTest(x, y)`, also from 0 to 1, or with no arguments where the person aims (the middle of the view, or a headset's controller); a hit gives its `kind`, the surface it lies on and its normal. `quar-reticle` in A-Frame |
| Keeping a thing in its place | Nothing to match it in the pages read | `session.hold(object)` puts it on an anchor, which moves with the engine as it puts its map right; `quar-hold` in A-Frame |
| Starting again | `XR8.XrController.recenter()` | End the session and start it again, `end()` then `start()` from a tap: the world begins afresh where the phone is |
| Distances in metres | `scale: 'absolute'`, which returns positions "in meters"; the default is `responsive` | Always on the browser's AR. On QUAR's engine `units` reads `assumed` until the accelerometer has measured the world, then `metres`, and `onRescale(factor)` says when; `phoneHeight` sizes the world by how high the phone is held, once the floor is found |
| Image targets | Made with `npx @8thwall/image-target-cli@latest` and given as `imageTargetData`, of type `PLANAR`, `CYLINDER` or `CONICAL`, up to 32 tracked at once; `xrimagefound`, `xrimageupdated` and `xrimagelost` give each one's name, position, rotation and scale | The picture itself, registered in the page with the engine's `ImageTargetDetectorHandle` (`add_template`, or `add_curved_template` for a label round a cylinder or a cone), followed frame by frame with `track`, and placed in the world with `TargetAnchor`; several at once. On the browser's AR it needs camera access, which only some phones grant |
| Faces | `xrface` on the scene, with `meshGeometry`, `maxDetections` (up to 3) and `enableEars`; content attached at named points such as `noseTip` and `forehead`; `xrfacefound` and events for the mouth, eyes and brows | The optional module `quar-face.js`: a `FaceSession` of its own for the front camera; `attach(object, { point })` at one of MediaPipe's 478 points by number (4 is the tip of the nose, 168 between the eyes); `FaceMesh` to paint the face, `FaceOccluder` to hide what is behind the head; 52 expression weights read in each frame. `quar-face`, `quar-face-anchor`, `quar-face-paint` and `quar-face-occluder` in A-Frame |
| The sky | `xrlayers` on the scene with `xrweb` and `xrconfig`; `xrlayerscene="name: sky"` on what goes in the sky, with `invertLayerMask` and `edgeSmoothness`; `XR8.LayersController` | Nothing to match it: QUAR does not find the sky |
| Hands | Listed as not included in 8th Wall's engine binary | The optional module `quar-hands.js`, with either camera: `attach(object, { at })` at the wrist, the palm or a finger's point; `HandOccluder`; `quar-hands`, `quar-hand` and `quar-hand-occluder` in A-Frame |
| Photos and video | XRExtras' `xrextras-capture-button` and `xrextras-capture-config`; `XR8.MediaRecorder` records MP4; `mediarecorder-photocomplete` and `mediarecorder-recordcomplete` give what was taken | `capture: true` when the session is made, then `session.photo()` and `session.record()`, the scene and the camera's picture together. On the browser's AR they need camera access |
| A badge on the page | The guide to the loading screen says "All projects must display the Powered by 8th Wall badge" | Nothing to show. QUAR's MIT licence asks only that its notice stays with its code |

## A few things to know

- **Face points have numbers, not names.** MediaPipe's face model gives 478 points, and QUAR keeps its numbering. The [faces tutorial](../tutorials/faces.html) puts glasses at 168, between the eyes, and a red nose at 4.
- **Nothing is sent as an event.** In each frame, a QUAR page reads what it needs: the session's `onFrame` gives the frame, a hit test is asked for, an image target's result is read from `track`. A page that listened for `xrimagefound` keeps a flag of its own instead.
- **The units can change once.** On QUAR's engine a page that keeps its own lengths in world units multiplies them by the factor `onRescale` gives; things held with `session.hold` are rescaled for it. On the browser's AR this never happens.
- **QR codes are read and located.** QUAR finds a QR code in the picture, reads it and places it at its real size, so that something can stand on it. The [QR code tutorial](../tutorials/qr-code.html) builds one.
- **Places on a map.** QUAR's location module (`quar-geo.js`) lays the session's world on the map from the GPS and the compass: `geo.place(thing, { latitude, longitude })` keeps a thing at a place, `geo.toPlace(position)` gives a place's latitude and longitude, and `geo.distanceTo` and `geo.bearingTo` how far and which way.
- **Headsets.** A page on the session also runs on a headset's own browser, through WebXR, with its controllers' rays. QUAR has seen one demo working on a Meta Quest 3.

## What has no counterpart yet

- **The sky.** Nothing in QUAR finds the sky in the camera's picture, so what a page puts in 8th Wall's sky scene has nowhere to go.
- **An editor or a desktop app.** A QUAR page is plain HTML and JavaScript, written in whatever editor you use, and served from any HTTPS host.
- **A visual positioning system (VPS) and maps.** 8th Wall lists its VPS and Maps as not included in its engine binary, and QUAR has neither. QUAR's location module, new in December 2026 and not yet tried on a phone, puts things at a latitude and longitude from the GPS and the compass, which say where the phone is to a few metres, not to a centimetre as recognising the place would; [Things at places on a map](../tutorials/places.html) builds a page with it.
- **Named face points and ear points.** QUAR gives MediaPipe's numbered points; there are no ears.
- **Image targets made ahead.** QUAR registers the picture in the page as it loads; there is nothing to prepare, but a page with many pictures describes each of them every time it loads.
- **Much time on phones.** QUAR is young: its demos have been tried by eye on one iPhone and one Android phone, and most of what it does has been measured in simulated rooms and on recordings from a phone. [What works, and what does not yet](../#status) has the details.

## Where to begin

The [tutorials](../tutorials/) begin with [Your first AR page](../tutorials/first-page.html), and [The same in A-Frame](../tutorials/aframe.html) builds it again as an A-Frame scene. Then [a picture, flat or round a bottle](../tutorials/picture.html), [glasses on a face](../tutorials/faces.html) and [photos and video](../tutorials/photos-and-video.html). Every [demo](../#demos) runs in the phone's browser, and [How QUAR is built](../architecture/) draws how its parts fit together.

## Sources

Each was read on the day this page was checked.

- [8th Wall's A-Frame components](https://8thwall.org/docs/api/engine/aframe): `xrconfig`, `xrweb`, `xrface` and `xrlayers` on the scene.
- [The `xrweb` component](https://8thwall.org/docs/api/engine/aframe/xrweb): its `scale` and `disableWorldTracking`.
- [The `xrface` component](https://8thwall.org/docs/api/engine/aframe/xrface): `meshGeometry`, `maxDetections`, `uvType`, `enableEars`.
- [The `xrlayers` component](https://8thwall.org/docs/api/engine/aframe/xrlayers): `xrlayers`, and `xrlayerscene` with `name`, `invertLayerMask` and `edgeSmoothness`.
- [8th Wall's A-Frame events](https://8thwall.org/docs/api/engine/aframeevents): `realityready`, `realityerror`, the image target events and the face events.
- [The `xrimagefound` event](https://8thwall.org/docs/api/engine/aframeevents/xrimagefound): what it gives.
- [`XR8.run`](https://8thwall.org/docs/api/engine/xr8/run) and [`XR8.addCameraPipelineModules`](https://8thwall.org/docs/api/engine/xr8/addcamerapipelinemodules): starting the camera's run loop and its modules.
- [`XR8.Threejs`](https://8thwall.org/docs/api/engine/threejs) and [`XR8.Threejs.xrScene`](https://8thwall.org/docs/api/engine/threejs/xrscene): a Three.js scene, camera and renderer.
- [`XR8.XrController.hitTest`](https://8thwall.org/docs/api/engine/xrcontroller/hittest), [`recenter`](https://8thwall.org/docs/api/engine/xrcontroller/recenter) and [`configure`](https://8thwall.org/docs/api/engine/xrcontroller/configure): hit tests, starting again, `scale` and `imageTargetData`.
- [8th Wall's guide to image targets](https://8thwall.org/docs/engine/guides/image-targets): the three kinds, the command that makes them, 32 at once.
- [`XR8.FaceController.AttachmentPoints`](https://8thwall.org/docs/api/engine/facecontroller/attachmentpoints): the face's named points.
- [`XR8.LayersController`](https://8thwall.org/docs/api/engine/layerscontroller): the sky as a layer.
- [`XR8.MediaRecorder`](https://8thwall.org/docs/api/engine/mediarecorder) and [the guide to video recording](https://8thwall.org/docs/engine/guides/video-recording): recording, and XRExtras' capture components and events.
- [The guide to the loading screen](https://8thwall.org/docs/engine/guides/load-screen): XRExtras' loading screen, and the badge.
- [8th Wall's licence page](https://8thwall.org/docs/engine/license): what its engine binary leaves out, hand tracking, VPS and Maps among them.
- For QUAR: the [tutorials](../tutorials/), the [SDK's README](https://github.com/FunwayHQ/quar_engine/blob/main/sdk/README.md) and [What works, and what does not yet](../#status) on the landing page.
