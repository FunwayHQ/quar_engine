---
title: The engine by itself
summary: The QUAR engine without the session, for a page that draws with another library or wants every step in its own hands. And how to record a session on a phone to report a tracking problem.
page: engine.html
preview: no
---

The session does a lot for a page: it opens the camera, hands the engine its frames and the motion sensors' readings, turns the engine's world level, matches the view to the camera's picture, and runs Android's own AR where it can. A page that draws with another library than Three.js, or wants every step in its own hands, can drive the engine itself. This page does, and places boxes on floors, tables and walls the engine finds.

It runs the QUAR engine on every phone, never Android's own AR. Three.js is only what draws here: nothing below depends on it but the drawing.

## The page

The stage holds the camera's `<video>` and a canvas over it. The page draws the camera's picture on the canvas itself, with the scene over it (why, below):

<!-- code: engine.html#body -->

<!-- code: engine.html#stage-style -->

## The engine

The engine is a WebAssembly module with no dependencies. It is loaded before the tap, so that the tap can start the camera at once:

<!-- code: engine.html#imports -->

<!-- code: engine.html#settings -->

The field of view matters: assuming a lens narrower than the real one is what makes tracking shaky. Phones' main cameras are near 70 degrees along the longer side of the picture. (The SDK's session has the engine find the lens in the first seconds, with `set_finding_the_lens(0.05)`; a page that asks for that has to draw through `get_field_of_view()` as it is after each frame.)

## A tracker for the picture's shape

`Tracker6DoFHandle(width, height)` is a tracker for frames of that size. Frames are handed over at the camera's own shape, never stretched, about 640 pixels on the longer side. When the phone is turned between portrait and landscape the picture comes turned as well, and the same tracker goes on with it, in the same world. Only a picture of another shape altogether needs a new tracker, and starts a new world:

<!-- code: engine.html#tracker -->

## The motion sensors, as they come

The gyroscope makes tracking much steadier while the phone turns, the orientation sensor says which way is up, and with the accelerometer the engine measures distances in metres. They go to the engine exactly as the browser reports them. Browsers do not agree on how to name the gyroscope's axes, nor on the accelerometer's sign, and the engine works out which reading is which by weighing them against the picture. Converting them in the page would only get in its way:

<!-- code: engine.html#sensors -->

On an iPhone the motion sensors are granted only from inside a tap, after asking the person, so the page asks for them first thing in its Start handler, before anything is awaited:

<!-- code: engine.html#start -->

## Each frame

Each camera frame is read through a canvas and handed to the engine with the time it was captured, which lines the gyroscope's readings up with the picture. `requestVideoFrameCallback` says when each frame was captured, where the browser has it:

<!-- code: engine.html#frames -->

`process_frame_at` gives the camera's pose: where the camera is and which way it faces, in the world. The world is the first frame's camera, in the engine's axes: X right, Y down, Z ahead. Three.js has Y up and Z towards the viewer:

<!-- code: engine.html#axes -->

<!-- code: engine.html#track -->

## The picture, in step with the scene

A `<video>` shows each frame as soon as it comes. The scene for that frame can be drawn only once the engine has been through it, so it reaches the screen a frame or so after its picture. On an iPhone held still, that was seen as the scene shaking against the picture: the hand's tremor, a frame late.

So the page draws the camera's picture itself, from the frames it gives the engine. `keepForPicture`, called in `track` above, copies each into a canvas at the camera's own size, and Three.js draws that canvas behind the scene. The copy goes up at the next drawing, together with the pose the engine found in it:

<!-- code: engine.html#backdrop -->

<!-- code: engine.html#copy -->

The `<video>` stays on the stage, under the canvas: the frames still come from it.

The scene is drawn with a view that matches the part of the camera's picture the stage shows, and the picture behind is cropped to the same part:

<!-- code: engine.html#view -->

The session draws the picture in the same way unless it is told not to (`backdrop: 'video'`). A page that draws with another library can use `CameraBackdrop` from the SDK's bundle (`./quar/quar-sdk.js`), which draws the picture on a canvas of its own (its `canvas`, put on the stage between the video and the page's canvas): `take(video)` as each frame is read for the engine, `show()` with what that gave once the frame's pose is applied, and `draw()` before each drawing.

> Drawing the picture in step has not yet been tried on a phone.

## Hit tests and anchors

Still in the same function, `hit_test(x, y)` says what the line of sight through a pixel of the frame lands on: a floor, a table top or a wall, with its position and the way it faces, in the engine's axes, or `null`:

<!-- code: engine.html#land -->

`place_anchor(x, y, z)` keeps a place in the world and gives its number. The engine moves its anchors whenever it puts its map right, so the page reads each again every frame with `anchor_pose(id)`. Its `rotation` is how the world has been turned under the anchor since, and its `scale` how many times larger the world was made (when the engine put it in metres):

<!-- code: engine.html#anchors -->

<!-- code: engine.html#place -->

This is what the session did for the earlier tutorials, along with what this page leaves out: the world turned level, coaching, the outlines, photos and Android's own AR. Unlike the session's, this world is not level: its Y is the first frame's camera's down, and `tracker.get_up()` says which way up is.

## When tracking goes wrong

Tracking problems depend on the room, the phone and how it was held, and are hard to describe. The site's [record page](../record.html) saves a few seconds of what the camera and the motion sensors saw, as a zip. Replayed through the build of the engine the phone ran, it gives the poses the phone gave, digit for digit:

```sh
node tools/replay.mjs recording.zip
```

That runs in a copy of [QUAR's repository](https://github.com/FunwayHQ/quar_engine), with the engine built (its README says how). `--slide` measures how far a thing placed in the room would slide against the picture.

A recording holds the camera's pictures of your room: share it only where you are happy for others to see them. Attach it to an issue on GitHub, with the phone, the browser and what you saw.

## Try it

This page needs a real camera: the made-up room is the session's, and this page has no session. Open it on a phone, move it a little from side to side until the ring appears, and place a box.

<!-- page: engine.html -->

The two that are left are about having an assistant build the page: [Claude](with-claude.html), or [Codex and ChatGPT](with-codex.html). The [SDK's reference](https://github.com/FunwayHQ/quar_engine/blob/main/sdk/README.md) has the rest of what the session does, and the [demos](../#demos) show more of it.
