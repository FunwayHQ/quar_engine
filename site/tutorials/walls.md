---
title: Walls
summary: The surfaces found, outlined as they are found, and a photo hung on a wall where the phone points, plumb whichever way the phone is held.
page: walls.html
---

Walls are found as floors are, from the same hit test. What changes is how a thing sits on one: a picture hangs flat against the wall, faces out of it, and stays upright however the phone was tilted when you pressed Hang.

This page is the floors page with three changes: it outlines the surfaces it finds, keeps the hits that are upright, and hangs a photo instead of standing a box.

## Outlining what is found

`session.surfaces` lists the surfaces found so far: floors, table tops and walls, each with a number that stays, an outline, and whether it is upright. `SurfaceOutlines` from QUAR draws them: level ones in green, upright ones in amber.

<!-- code: walls.html#imports -->

<!-- code: walls.html#outlines -->

The ring stands on the wall rather than lying on it, so it is made facing out of the screen (+Z), and each frame it is turned to face out of the wall, half a centimetre in front of it:

<!-- code: walls.html#ring -->

The outlines are drawn again a few times a second rather than every frame, since a surface grows slowly. On the QUAR engine the screen is drawn more often than camera frames are tracked, and `tracked` says which frames were:

<!-- code: walls.html#aim -->

> The QUAR engine finds a wall by the points it maps on it, so a bare white wall is not found. A wall with pictures, shelves or a poster on it is, once you have taken a step or two sideways in front of it.

## Hanging the photo

The photo is the starter's `picture.jpg`, loaded once as a texture:

<!-- code: walls.html#photo -->

A picture must face out of the wall and hang plumb. The wall's normal gives "out", and the world's up gives "plumb", but only once it is laid along the wall: a wall that leans a little would otherwise tip the picture into it. `wallAxes(normal, up)` from QUAR works out the three directions, along the wall, plumb and out. `Matrix4.makeBasis` turns them into the picture's orientation:

<!-- code: walls.html#hang -->

`session.up` is the world's up, which is +Y once the world is levelled. The picture is held like the boxes on the floor, so that it moves with the tracking's corrections and stays on its wall.

When the session starts a new world, the pictures and the outlines go:

<!-- code: walls.html#reset -->

## Try it

In the made-up room (`?tracking=preview`), the wall ahead is 4.5 m away and the side walls 3 m: look at one for a moment and it is outlined, then Hang. On a phone, stand a couple of metres from a wall with things on it, point at it, and take a step or two sideways.

<!-- page: walls.html -->

Next: telling people how to move the phone, and how big things really are.
