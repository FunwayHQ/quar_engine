---
title: A tower on a QR code
summary: The camera's picture, the engine's QR code reader, and a tower standing on the code at its real size, which stays when the code is gone.
page: qr-code.html
preview: no
---

Surfaces put things where the phone points. A QR code puts them somewhere chosen in advance, a poster, a page of a book, a product box, and it has a known size, so the page knows how big things are from the first sight of it. This page stands a small tower on a code, and leaves it standing when the code is taken away.

QUAR reads the code in the camera's picture itself: a code needs no server and no app.

## The code's size

The page has to know how wide the code is, from the outer edge of one black corner square to the other, not counting the white margin. Measure yours. The page takes 10 cm unless the address says otherwise, `?size=6` for 6 cm:

<!-- code: qr-code.html#size -->

The starter has a code to try, `qr-code.svg` (the address of this site). Open [it](../assets/demo-qr.svg) on a computer's screen and measure it there, or print it.

## The camera's picture

The page looks at the camera's picture, so it asks the session for it. On the QUAR engine the page has the camera anyway. On Android's own AR it needs camera access, which Chrome grants on some phones and not others. With `'needed'`, a phone that refuses it runs the QUAR engine instead, so the page works either way:

<!-- code: qr-code.html#session -->

The QR code reader is part of the engine. The page loads the engine once and hands the same loader to the session, which tracks with it:

<!-- code: qr-code.html#engine -->

<!-- code: qr-code.html#reader -->

`session.cameraPicture()` gives the picture of the frame being drawn, or `null` in frames without one. It comes with what a reader needs: the pixels, the camera's focal length and middle in those pixels, and where the camera was in the world when it was taken.

## Reading the code

`reader.detect` finds the codes in a picture and gives, for each, what it says (`text`, where `decoded` is true) and where it is from the camera, in metres, in the engine's axes (`pose_tx`, `pose_ty`, `pose_tz` and the turn `pose_qx` to `pose_qw`).

Android's AR does not say which way up its picture comes. `PictureWay` from QUAR looks at it one way and the other in turn until a code reads, keeps the way that read on the phone, and from then on looks that way:

<!-- code: qr-code.html#look -->

## A place in the world

The code is now known from the camera, in metres. The tower belongs in the world, which on the QUAR engine is in units of its own until it has measured distances. `TargetAnchor` from QUAR ties the two together.

One sighting gives the code's direction from the camera, but not how many of the world's units its distance is. Two sightings from places a few centimetres apart give that too: the camera moved so many metres by the code's account and so many units by the tracking's. Until then the page guesses, from how far away the engine takes the scene to be. A tower placed by a guess looks right from where the code was seen, and slides as the phone moves, until the measure is made.

On Android's own AR the world is in metres already, and the anchor is told so (`knowScale(1)`). Each new session, and each new world, starts afresh:

<!-- code: qr-code.html#state -->

<!-- code: qr-code.html#afresh -->

Each tracked frame the page looks at the picture, ten times a second on Android's AR, where reading the picture back costs a few milliseconds:

<!-- code: qr-code.html#frame -->

The engine's axes have Y down and Z forward; the session's world has Y up and Z back, like Three.js. The code's position and turn are turned over by negating their Y and Z before they go to the anchor:

<!-- code: qr-code.html#see -->

## The tower

The tower is built one unit wide, standing on its X and Y and rising along Z, which is how the code lies in the anchor's axes. Scaled to the code's size in the world's units, it stands on the code:

<!-- code: qr-code.html#tower -->

<!-- code: qr-code.html#place -->

Lit from the camera, it is lit from wherever the person stands:

<!-- code: qr-code.html#light -->

## When the code is gone

A code not seen for 400 ms is out of view, or gone. The tower is then held where the code was last seen, like the boxes of tutorial 2, so that it stays put as the tracking corrects itself. When the code is seen again, the tower is let go and follows it.

On the QUAR engine the tracking can only hold the tower if the room around the code has some detail. Coaching says when it has too little to go on, and asks for the camera to be pointed back at the code when the tracking is unsure:

<!-- code: qr-code.html#hint -->

## When the world is put in metres

On the QUAR engine the world is put in metres once the phone has been moved side to side for a few seconds (see [coaching and measuring](coaching-and-measuring.html)). The anchor and the page's guess go with it. A held tower is moved and scaled by the session:

<!-- code: qr-code.html#rescale -->

## Try it

The made-up room has no camera picture, so this page needs a phone. Show the code on a computer's screen, measure it, and open the page with its size: for a code 12 cm wide, add `?size=12` to the address. Point the phone at the code until the tower stands on it, take a step to one side, then look away and back.

This page follows the site's QR anchor demo, which has been tried on an iPhone and an Android phone. The engine reads codes of up to 41 squares a side (versions 1 to 6), enough for a web address of a hundred characters or so.

<!-- page: qr-code.html -->

Next: a picture instead of a code, flat or wrapped round a bottle.
