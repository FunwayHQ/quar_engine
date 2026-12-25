---
title: A light on a fingertip
summary: Hands found in the front camera's picture: a light on the tip of the index finger that changes colour at a pinch, and a small moon that goes round the finger and behind it.
page: hands.html
download: faces-and-hands
preview: no
---

Hold your hand up to the camera, and a small light sits on the tip of your index finger, with a moon the size of a pea going round it. Pinch your thumb and finger together and the light turns gold. On the far side of its way round, the moon goes behind your finger.

QUAR's hands module finds hands with Google's MediaPipe, in the page, as the face module finds faces. If you have not read the tutorial on faces, read its first two parts: what the files are, and why it is MediaPipe 0.10.35.

## Get the files

The page is in the same zip as the face tutorial's:

<!-- starter: faces-and-hands -->

Serve the folder, and open `http://localhost:8000/hands.html`.

## Which camera

The hands module has no camera of its own. It looks in the pictures of a session the page already has: the AR session's, for the back camera, or a face session's, for the front one.

This page uses the front camera, which works the same way on every phone and on a laptop. A face session made with `faces: 0` loads no face model: it is the front camera alone, shown as a mirror would, with photos and video if asked for. The page imports it, and two things from the hands module, `quar-hands.js`:

<!-- code: hands.html#imports -->

<!-- code: hands.html#session -->

With the back camera, the hands are in the room, and what is placed in the room can meet them. On the QUAR engine (an iPhone, say) the hands module looks at the camera's frames as the engine tracks them. On Android's own AR the browser hands the page its camera's picture only with camera access, which only some phones grant, and the session has to learn which way up that picture comes from a little turn of the phone before the first hand is found. QUAR's hands demo does it with both cameras and a button between them.

## The hands, on the session

`Hands.create` takes the session to look in, and where MediaPipe and the hand model are. MediaPipe is the same as for faces; the hand model is 7.8 MB:

<!-- code: hands.html#hands -->

The model begins to load at once, like the face model: `hands.onLoading` says how far it has come, in the same terms as the face session's `onLoading`. Whenever the session runs and the model is ready, each new camera frame is looked at, before the scene is drawn. Up to two hands are followed unless `hands` says otherwise.

## A light on the index finger

`hands.attach` keeps an object on a hand, turned as the hand is, and shows it only while that hand is found. `at` is `'wrist'`, `'palm'` (the middle of the palm, the default) or one of the hand's 21 points, by name or by number: `thumbTip`, `indexTip`, `middleKnuckle` and so on, in MediaPipe's order, which `HAND_JOINT_NAMES` lists. `hand` is `'left'`, `'right'` or `'any'` (the default: the hand followed longest):

<!-- code: hands.html#tip -->

The object's children are in the hand's own axes, in metres: Y along the hand towards the fingers, Z out of the palm, X across.

## A moon round the finger

The moon is a second child of the same group, so it goes wherever the light goes:

<!-- code: hands.html#moon -->

It has no place yet: it is put on its way round in each frame, below.

## The hand hides what is behind it

`HandOccluder` draws the hand into the depth only, before anything else, as the face's hider does, with an average forearm behind it. What lies behind the finger is then not drawn:

<!-- code: hands.html#hider -->

## Each frame

`hands.onFrame` is called in every frame drawn, once the hands of that frame are known. `hands.hand()` gives the hand followed longest, the one `attach` uses here, or null. The hider is laid on it, and the moon is moved a little further round:

<!-- code: hands.html#each-frame -->

## The pinch

`hand.pinch` is how far apart the tips of the thumb and the index finger are, in metres. A second callback turns the light gold when they meet, and back only once they are well apart again, so that it does not flicker between the two colours while they are nearly touching:

<!-- code: hands.html#pinch -->

`hand.openness` goes from 0 for a fist to 1 for an open hand, for things that come out of an open palm.

## What it knows of a hand

Like a face, every hand is taken to be an average hand's size, so a child's hand is put further off than it is. What is drawn on it still fits it in the picture.

Which hand it is, left or right, is the model's word, weighed over a second and a half, so the other hand put where the first one was a moment ago is called by the first one's side for about a second.

The model needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later), and about 19 MB the first time, or 11 MB from a server that compresses what it sends.

## In A-Frame

`registerHandsAFrame(AFRAME, options)` registers `quar-hands`, which goes on a scene beside `quar-face` or the AR session's `quar-ar` and looks in that session's pictures, `quar-hand` for what goes on a hand, and `quar-hand-occluder`.

## Try it

Open the page on a phone, or on a laptop with a camera. Hold your hand up with its palm to the camera, a little way off, then turn it over, and pinch.

What has been tried: QUAR's hands demo, on the same module, has been tried on a phone five times, and Duskjar, a game in which a pinch catches fireflies, works on an iPhone. This finished page has not yet been tried on a phone. The site's tests run it in a desktop browser, before drawn hands whose points are known, and check that the light is drawn on the point the model found.

<!-- page: hands.html -->

Next: a slipper over your shoe, where the back camera sees your feet.
