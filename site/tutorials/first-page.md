---
title: Your first AR page
summary: A page with a Start button and a cube that floats in the room, on an iPhone and on Android. Along the way, how to get a page onto a phone.
page: first-page.html
---

By the end of this tutorial you will have a page that opens the phone's camera and shows a violet cube floating a metre ahead, slowly turning. Walk round it and it stays where it is, as if it were in the room. That is the heart of AR: the page knows how the phone moves, and draws the scene from where the phone is.

## Get the starter

The starter is a folder with QUAR in it, and Three.js, and the finished pages of most of the tutorials.

<!-- starter -->

Unpack it. Beside `index.html` you will find:

- `quar/`, QUAR itself: `quar-sdk.js` is the AR session you will use, `pkg/` is the engine, compiled to WebAssembly;
- `vendor/`, Three.js and A-Frame;
- `first-page.html` and the other finished pages.

A page that uses the camera has to be served over HTTP, not opened as a file. In a terminal, in the starter's folder:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000/` in a browser. Any server of plain files will do: `npx serve` works as well.

## A page for the scene

Make a new file beside `first-page.html`, `my-page.html`, and start it as any page. Three.js is a JavaScript module; an import map tells the browser where to find it when the page imports `three`:

<!-- code: first-page.html#importmap -->

The page has two parts: the stage, which is what you see during AR, and a start screen over it with a button. The canvas in the stage is where Three.js draws.

<!-- code: first-page.html#body -->

The stage fills the screen, and so does the canvas in it. The start screen covers both until it is hidden; its style, and the label's, are in the whole page at the end.

<!-- code: first-page.html#stage-style -->

## The scene, made before the tap

The page's script is a module. It imports Three.js and three things from QUAR:

<!-- code: first-page.html#imports -->

Then the scene, as for any Three.js page, with one difference: the renderer is made with `alpha: true`. On the QUAR engine the session shows the camera's picture behind the canvas, and the canvas has to let it through wherever nothing is drawn.

<!-- code: first-page.html#scene -->

The camera's field of view is left to the session: it is set to match the camera's picture, which differs from phone to phone.

## The world, and a cube in it

Everything in the scene is placed in the session's world, which is laid out from where the phone was when the session started:

- the origin is where the phone was;
- Y points up, along gravity, whichever way the phone was held;
- minus Z is the way the phone faced, levelled.

So a cube at `(0, -0.3, -1)` floats a metre ahead of where the phone started, and 30 cm below it:

<!-- code: first-page.html#cube -->

> On Android's own AR the world is in metres. On the QUAR engine it is in the engine's own units until the phone has moved enough for the engine to measure distances; until then a unit is roughly a metre. The tutorial on [coaching and real sizes](coaching-and-measuring.html) is about this.

## The session

`ARSession.create` takes the renderer, the scene and the camera, and the stage, where it puts the camera's picture. It also says where QUAR's engine is, without loading it: the engine is loaded only on a phone where it is the one that runs.

<!-- code: first-page.html#session -->

The session runs the frame loop, because Android's AR insists on running it. Instead of calling `renderer.render` yourself, you hand the session what to do each frame, and it draws the scene afterwards:

<!-- code: first-page.html#spin -->

`delta` is the time since the last frame, in seconds, so the cube turns at the same speed whatever the phone's frame rate.

## Start from a tap

A phone hands over the camera and the motion sensors only from inside a tap, and an iPhone asks the person first. So everything is made before the tap, and the button's handler calls `session.start()` before it waits for anything else:

<!-- code: first-page.html#start -->

The session's errors are written for the person holding the phone ("Camera access is blocked. Allow the camera for this site in the browser settings, then reload."), so the page shows them as they are.

When the person leaves the AR view (Android's back button) the session ends, and the start screen comes back:

<!-- code: first-page.html#end -->

## On your phone

Try the page on the computer first: open `http://localhost:8000/my-page.html?tracking=preview`. The preview is a made-up room drawn where the camera's picture would be, for working at a desk: drag to look round, and walk with W A S D.

A phone gives the camera and the motion sensors only to a page served over HTTPS (or from `localhost`). Two ways to get there:

- **An HTTPS host.** GitHub Pages is free: put the starter's folder in a repository, and in the repository's settings turn on Pages for its branch. The page is then at `https://<you>.github.io/<repository>/my-page.html`.
- **Android, over a USB cable.** Plug the phone in, open `chrome://inspect/#devices` in Chrome on the computer, turn on port forwarding from port 8000 to `localhost:8000`, and open `http://localhost:8000/my-page.html` in Chrome on the phone.

Tap Start, allow the camera (and on an iPhone the motion sensors), and look around for the cube.

## What runs where

The label at the top says which of the two ways of tracking runs:

- **On an iPhone**, and on any phone whose browser has no AR of its own, the QUAR engine. It works out how the phone moves from the camera's picture and the motion sensors, in the page.
- **On an Android phone with Google's ARCore**, Chrome's own AR (WebXR). There the browser tracks, and draws the camera's picture itself.

The page is the same for both. To compare them on an Android phone, add `?tracking=engine` to the address: the page then runs on the QUAR engine there too.

<!-- page: first-page.html -->

Next, the cube comes down to the floor: the page finds floors and tables, and puts things on them where you tap.
