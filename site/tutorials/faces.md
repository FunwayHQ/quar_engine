---
title: Glasses on a face
summary: The front camera, Google's MediaPipe looking for a face in its picture, and glasses and a red nose kept on the face, with the head hiding what goes behind it.
page: faces.html
download: faces-and-hands
preview: no
---

This page shows the front camera's picture, as a mirror would, with glasses on your face and a red nose on its tip. Turn your head and they turn with it; turn it far enough and the arms of the glasses go behind your head.

It is not AR in a room, as the other tutorials are. Nothing here follows how the phone moves: the scene stays where the camera is, and a face is found again in every picture. QUAR's face module does it with Google's MediaPipe, which runs in the page. The camera's picture is looked at on the phone and goes nowhere.

## Get the files

Faces and hands need MediaPipe and a model of a face or a hand, about 23 MB together, so they come in a zip of their own:

<!-- starter: faces-and-hands -->

Unpack it, and serve its folder as the first tutorial serves the starter:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000/faces.html`. A laptop's camera looks at you, as a phone's front camera does, so this page works on a laptop as well.

The zip is laid out as the starter is: QUAR's face and hands modules in `quar/`, Three.js and MediaPipe in `vendor/`, the models in `models/`. Every file the two share is the same, so you can copy one folder's contents into the other's.

## The page

The page imports Three.js and two things from QUAR's face module, `quar-face.js`. Neither the engine nor the AR session is needed:

<!-- code: faces.html#imports -->

The renderer, the scene, the camera and two lights are as in the first tutorial, and the renderer is made with `alpha: true` for the same reason: the session shows the camera's picture behind the canvas.

## The session, made before the tap

`FaceSession.create` takes what `ARSession.create` takes, and where MediaPipe and the face model are:

<!-- code: faces.html#session -->

The session stands the camera at the origin and gives it the front camera's view. Its world is the camera's, in metres: minus Z is the way the camera looks, Y is up the picture, X to its right as the camera takes it.

MediaPipe and the model begin to load as soon as the session is made: about 15 MB the first time, or 7 MB from a server that compresses what it sends. The zip holds MediaPipe 0.10.35, not a later one. From 1.0 on, MediaPipe's tasks send Google usage metrics from the visitor's browser, and Google asks pages to get their visitors' consent; 0.10.35 is the last release that sends none.

## While the model comes

`onLoading` is called at once with how loading stands, then whenever that changes. `share` goes from 0 to 1 as the files come; it is null where the total is not known. Its `stage` is `fetching`, then `starting`, then `ready`, or `failed` where the model cannot run:

<!-- code: faces.html#loading -->

The start screen has the words and a bar for it:

<!-- code: faces.html#loading-html -->

The person can start the camera before the model has come. The page then shows the camera's picture and says it is loading.

## Glasses on a point of the face

MediaPipe finds 478 points on a face. `session.attach` keeps an object on one of them, turned as the face is turned, and shows it only while the face is found:

<!-- code: faces.html#glasses -->

The object has to be a child of the scene itself. Its children are in the face's own axes, in metres, from the point: X towards the face's left, Y up, Z out of the face. Without `point`, an object is kept at the face's own origin, inside the head about level with the tip of the nose and some 7.6 cm behind it.

The points keep their numbers from face to face: 168 is between the eyes, 4 the tip of the nose, 10 the top of the forehead, 152 the chin. `canonicalPoint(i)` in the face module says where point `i` lies on an average face, in metres, to find the one you want.

The nose is a red ball on point 4, set a little out of the face:

<!-- code: faces.html#nose -->

## The head hides what is behind it

Seen from the side, the far arm of the glasses lies behind the head, and should not show through it. `FaceOccluder` draws the face's surface and an average head into the depth only, before anything else, so that what lies behind them is not drawn. It is laid on the face in each frame:

<!-- code: faces.html#hider -->

## The glasses themselves

The glasses are made of Three.js shapes: two rims with tinted lenses, a bridge, and arms that run back past the temples. The numbers are where these lie on an average face, from point 168:

<!-- code: faces.html#glasses-made -->

## Saying what is going on

`session.state` is `loading` while the camera runs and the model is on its way, `searching` while no face is found, and `found` once one is. The page says the first two, and nothing while a face is found:

<!-- code: faces.html#state -->

## Starting

The camera is asked for in the tap, as in the first tutorial: `start()` asks for it before anything else.

<!-- code: faces.html#start -->

## Which way round

The front camera's picture is shown as a mirror would show it, because that is how people expect to see themselves. The session's world is not mirrored: a face to the camera's right in the picture is at plus X. With `capture: true` the session also takes photos and videos (`photo()`, `record()`, as in the photos tutorial), and those are saved as others see the face, not mirrored.

## What it knows of a face

One camera cannot tell a small face nearby from a large one further off. The module takes every face to be the size of an average face. What is drawn on a face still fits it in the picture, but the face's distance in metres is an average face's, and so is its size. A face's `expressions` give 52 weights, from MediaPipe, such as `jawOpen` and `eyeBlinkLeft`, for things that move with the face.

The model needs WebAssembly with SIMD: Safari 16.4 or later, Chrome 91 or later. It runs on the graphics chip where the browser has WebGL 2, and on the processor otherwise.

## In A-Frame

The face module has A-Frame components as well: `registerFaceAFrame(AFRAME, options)` registers `quar-face` for the scene, and `quar-face-anchor`, `quar-face-occluder` and `quar-face-paint` for what goes on a face. A scene has `quar-face` or the AR session's `quar-ar`, not both.

## Try it

Open the page on a phone, or on a laptop with a camera, and look at the camera. Turn your head to one side until the far arm of the glasses goes behind it.

What has been tried: QUAR's face demo, built on the same module, has been seen working on an iPhone and on an Android phone. This finished page has not yet been tried on a phone. The site's tests run it in a desktop browser, before a drawn head whose points are known, and check that the nose is drawn on the point the model found.

<!-- page: faces.html -->

Next: hands, with the same module and its neighbour.
