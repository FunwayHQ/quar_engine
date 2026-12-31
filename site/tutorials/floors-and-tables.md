---
title: Floors and tables
summary: A ring that lies on the floor or a table where the phone points, and a button that leaves a box standing there. The box stays put while you walk round it.
page: floors-and-tables.html
---

The cube of the first tutorial floated where the phone happened to be. This page finds real surfaces: point the phone at the floor or a table, a ring lies on it, and Place leaves a box standing there. Walk round the box and it stays on the table.

Start from your page of the first tutorial, or from `first-page.html` in the starter: the renderer, the scene, the camera and the session are made exactly as there. What is new is below.

## A ring, a hint and two buttons

The stage gets a line of advice and two buttons. They are in the stage because on Android's own AR the stage is shown over the AR view, so they stay on screen and keep working:

<!-- code: floors-and-tables.html#body -->

<!-- code: floors-and-tables.html#hint-style -->

The ring is made before the session, like the rest of the scene. Three.js makes a ring standing up, facing you; turned a quarter round, it lies flat and faces up:

<!-- code: floors-and-tables.html#ring -->

## Where the middle of the view lands

`session.hitTest()` asks what the middle of the view lands on, along the line of sight. It answers with a hit, or `null` where it lands on nothing known yet:

- `position`, the place in the world;
- `normal`, which way the surface faces (up, for a floor);
- `upright`, true for a wall;
- `distance`, how far away it is;
- `surface`, the number of the surface it lies on, where it lies on one.

On Android's own AR the browser answers. On the QUAR engine, the engine answers from its own map of the room: it maps points as the phone moves, and finds floors, table tops and walls among them. It cannot map anything until the phone has moved a little to one side, which is what the hint asks for.

Each frame the page asks, keeps the hit if it is level, and lays the ring on it. A table top that is not quite level is still level enough, and the ring is tilted to it:

<!-- code: floors-and-tables.html#aim -->

The hint says what to do when there is nothing to stand a box on:

<!-- code: floors-and-tables.html#hint -->

## Leaving a box there

A box 12 cm high stands with its middle 6 cm above the surface. Then two lines matter: the box goes into the scene itself, and the session is asked to hold it.

<!-- code: floors-and-tables.html#place -->

Why hold it? The tracking keeps correcting itself. On the QUAR engine, when the camera comes back to a part of the room it has seen before and recognises it, it takes out the drift that built up meanwhile; on Android, ARCore keeps anchors. A box at a fixed position would stay where the tracking first thought the table was, which can end up a few centimetres beside it. A held box moves with the correction, and stays on the table.

The session holds an object by its own position, so it must sit in the scene itself, not in a group that is moved or turned.

> On the QUAR engine the world is in the engine's own units until it has measured distances, and a unit is only roughly a metre: the box can come out larger or smaller than 12 cm. The tutorial on [coaching and measuring](coaching-and-measuring.html) is about real sizes.

## When the tracking is unsure

`session.located(box)` says whether the tracking knows where the box is. On the QUAR engine it is false for a while after a fast swing of the phone smears the picture: the engine then cannot tell how far the phone moved, and maps what it sees next as a separate part. When it sees the box's surroundings again it ties the two together and puts the box right. Meanwhile the page fades the box:

<!-- code: floors-and-tables.html#located -->

## Clearing up

Clear releases each box and takes it out of the scene. The same happens when the session starts a new world: on the QUAR engine, when the camera's pictures come in another shape. Turning the phone between portrait and landscape keeps the world, and the boxes in it.

<!-- code: floors-and-tables.html#clear -->

On a headset the browser does not show the page over its AR view, so the buttons cannot be pressed. A tap on the view, or a pull of a controller's trigger, comes to `onSelect`, and there it places a box. `session.can.overlay` is false where the page is not shown over the view:

<!-- code: floors-and-tables.html#select -->

## Try it

In the made-up room (`?tracking=preview`) there is a table 75 cm high ahead of you: drag the view down to it, and Place. On a phone, point at the floor first and move the phone slowly from side to side until the ring appears. Then put a box on a table, walk round it, and look away and back.

<!-- page: floors-and-tables.html -->

Next: a model of your own, loaded from a glTF file, standing on the floor at its real size.
