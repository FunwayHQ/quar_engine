---
title: A light on a fingertip
summary: Hands found in the front camera's picture: a light on the tip of the index finger that changes colour at a pinch, and a band round the wrist sized to the arm.
page: hands.html
download: faces-and-hands
preview: no
---

Hold your hand up to the camera, and a small light sits on the tip of your index finger, with a gold band round your wrist. Pinch your thumb and finger together and the light turns gold. Turn your hand over and the band's far side goes behind your arm.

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

`hands.attach` keeps an object on a hand, turned as the hand is, and shows it only while that hand is found. `at` is `'wrist'`, `'forearm'` (the arm as it runs from the wrist, below), `'palm'` (the middle of the palm, the default) or one of the hand's 21 points, by name or by number: `thumbTip`, `indexTip`, `middleKnuckle` and so on, in MediaPipe's order, which `HAND_JOINT_NAMES` lists. `hand` is `'left'`, `'right'` or `'any'` (the default: the hand followed longest):

<!-- code: hands.html#tip -->

The object's children are in the hand's own axes, in metres: Y along the hand towards the fingers, Z out of the palm, X across.

## A band round the wrist

`at: 'forearm'` keeps the band on the arm as it runs, not on the hand: where the arm's middle passes the wrist, turned so that Y runs along the arm towards the hand and Z out on the palm's side. The arm runs the other way, down minus Y. The band is a cylinder 3 cm down it:

<!-- code: hands.html#band -->

How wide is the arm? `hand.forearm.radii` is half its width across the hand and half its thickness out of the palm, in metres. It begins as an average arm's, 29 and 21 mm. Once the hand has been held still for a moment, the module measures the arm where it shows in the picture behind the wrist, sets `forearm.measured`, and keeps that width for as long as it follows the hand.

What goes round the arm takes that measure: the band is made as wide and as deep as the arm in each frame, 2 mm more so that it sits on the skin. What sits on the arm keeps its own size: the stone stays 11 mm across. A watch is the same: its strap goes round the arm, and its case stays a watch's size.

## The arm and the hand hide what is behind them

`HandOccluder` draws the hand and its forearm into the depth only, before anything else, as the face's hider does. The band's far side lies behind the arm, and is not drawn:

<!-- code: hands.html#hider -->

## Each frame

`hands.onFrame` is called in every frame drawn, once the hands of that frame are known. `hands.hand()` gives the hand followed longest, the one `attach` uses here, or null. The hider is laid on it, and the band and the stone are fitted to its arm:

<!-- code: hands.html#each-frame -->

## The pinch

`hand.pinch` is how far apart the tips of the thumb and the index finger are, in metres. A second callback turns the light gold when they meet, and back only once they are well apart again, so that it does not flicker between the two colours while they are nearly touching:

<!-- code: hands.html#pinch -->

`hand.openness` goes from 0 for a fist to 1 for an open hand, for things that come out of an open palm.

## What it knows of a hand

Like a face, every hand is taken to be an average hand's size, so a child's hand is put further off than it is. What is drawn on it still fits it in the picture.

Which hand it is, left or right, is the model's word, weighed over a second and a half, so the other hand put where the first one was a moment ago is called by the first one's side for about a second.

Where the arm runs is found in the picture as well, and followed: where the wrist is bent, the band goes round the arm, not along the hand. Until the arm has been seen, and from two seconds after it was last seen, it is taken to go straight on from the hand. One picture does not show a bend towards the camera or away from it, so the arm is taken to bend no more than the picture says. A sleeve down to the wrist, or a background the colour of skin, leaves the arm an average one, straight on from the hand.

The model needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later), and about 19 MB the first time, or 11 MB from a server that compresses what it sends.

## In A-Frame

`registerHandsAFrame(AFRAME, options)` registers `quar-hands`, which goes on a scene beside `quar-face` or the AR session's `quar-ar` and looks in that session's pictures, `quar-hand` for what goes on a hand, and `quar-hand-occluder`.

## Try it

Open the page on a phone, or on a laptop with a camera. Hold your hand up with its palm to the camera, a little way off, then turn it over, and pinch.

What has been tried: QUAR's hands demo, on the same module, has been tried on a phone three times. The third time its watch sat on the wrist, but at times it grew too large, and it shook. What was changed after that, the hand's pose held steadier, the arm measured once and followed where the wrist bends, has not yet been tried on a phone, and nor has this finished page. The site's tests run it in a desktop browser, before drawn hands whose points are known, and check that the light is drawn on the point the model found.

<!-- page: hands.html -->

Next: a night sky over the roofs, where the back camera sees the sky.
