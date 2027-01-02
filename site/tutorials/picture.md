---
title: A picture, or a label round a bottle
summary: The engine finds a picture of your choice in the camera's picture and follows it. A frame is laid on it, or a band round a bottle it is wrapped round.
page: picture.html
preview: no
---

A QR code is made to be found. Any picture with enough detail in it can be found too: a poster, a book's cover, a label on a bottle. The page registers the picture with the engine, and the engine finds it in the camera's picture, follows it from frame to frame, and says where it is.

This page is the QR code page with the reader swapped for a picture finder. Everything about the picture's place in the world is the same: `TargetAnchor`, `PictureWay`, the hint, holding what is laid on it when the picture is gone. Below are the parts that differ.

## The picture and its size

The picture is the starter's `picture.jpg`. Put your own in its place to find yours. Like a QR code, it has a real size, its width in metres. The page takes 15 cm unless the address says otherwise. With `?round=` it is wrapped round a bottle of that many centimetres across:

<!-- code: picture.html#size -->

The engine wants the picture's pixels, at most 640 on its longer side. It finds the picture from about a fifth of the camera's picture up to filling it, but never larger than it was registered, so registering it larger gains nothing:

<!-- code: picture.html#pixels -->

## Registering it

`ImageTargetDetectorHandle` is the engine's picture finder. `add_template` registers a flat picture under a name, with a width of your choice. Registered one unit wide, everything the finder says about it is in widths of the picture, and multiplied by the real width it is in metres. A new width then needs no new registration.

A label round a bottle is registered with `add_curved_template`, in the same units: the bottle's radius at the label's top edge and at its bottom edge (two different radii make a cup), and the label's length down the side:

<!-- code: picture.html#register -->

The engine refuses a picture with too little detail, and a label that would go round its bottle more than once:

<!-- code: picture.html#refused -->

## Finding and following it

The picture is looked for with `finder.track` rather than `detect`. Once found, it is followed from one look to the next, which is cheaper and more exact than finding it afresh: followed, the corners of a made-up picture come out about 0.1 px from where they are, against nearly 1 px found afresh. A picture that moves more than about 45 px between two looks is lost, and found afresh.

What it follows belongs to the pictures it was given, so a new world, or the camera's picture looked at the other way up, starts it afresh with `finder.forget()`:

<!-- code: picture.html#look -->

A find comes with `num_inliers`, how many points of the picture were matched. On 20 or more it also tells `PictureWay` which way up the camera's picture comes, since a picture seen mirrored matches on next to none.

The rest of the page keeps its state and starts afresh as the QR page does:

<!-- code: picture.html#state -->

<!-- code: picture.html#afresh -->

## A frame laid on it

What is found is in widths of the picture: multiplied by `WIDTH` it is in metres, and goes to the anchor as the code's place did. The frame is built one unit wide, in the picture's own axes, and scaled by the width in the world's units:

<!-- code: picture.html#see -->

The frame lies in its X and Y, facing along Z, like the tower's code. A ball on the top left corner shows how the picture is turned:

<!-- code: picture.html#marker -->

Round a bottle, the marker's axes are the bottle's: Y along its axis, and Z out from the axis through the label's middle. A label one unit wide goes `1 / radius` radians round, so the band is a slice of an open cylinder that wide. The bottle itself is drawn into the depth buffer only, with no colour, so that it hides the part of the band that goes round its far side, as the real bottle would:

<!-- code: picture.html#bottle -->

## The session

As large a camera picture as the registered picture is all the finder needs:

<!-- code: picture.html#session -->

## Try it

The made-up room has no camera picture, so this page needs a phone. Show `picture.jpg` on a computer's screen, or print it, and measure its width. Open the page with it, `?width=20` for 20 cm, and point the phone at it. To try a label, print the picture, wrap it round a bottle, and give the bottle's width across as well: `?width=20&round=8`.

What has been measured: made-up pictures and made-up labels round a bottle and a cup, drawn as a camera would see them, are found and followed in the engine's tests. The site's own photograph is found less well than those: in drawings of it 130 to 330 px wide, tilted and swung up to 50 degrees, it was found in 87 of 144, rarely at the smallest once swung 30 degrees. On a phone, printed pictures work in the site's image target demo, on an iPhone and on a Galaxy A51, seen by eye; nothing has been measured there, this page itself has not been tried on one, and nor has a label.

<!-- page: picture.html -->

Next: things at places on a map.
