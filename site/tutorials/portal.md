---
title: A door to the sea
summary: A doorway on the floor with the sea behind it, seen only through the opening. Walk into the sea and back out. The stencil buffer, a clipping plane, draw order and stepping through.
page: portal.html
---

A portal is a doorway into somewhere else. This page stands one on the floor: through the opening you see the sea, and round it the room as it is. Walk through the doorway and you are in the sea, with the room behind you through the doorway. Walk back through it and you are in the room again.

Nothing here is new to the tracking: the doorway is placed and held as the boxes of [Floors and tables](floors-and-tables.html) were. What is new is how it is drawn. Three things do it: the stencil buffer, the order things are drawn in, and a clipping plane.

## A stencil buffer

Besides its colours and depths, a canvas can keep a stencil buffer: a small number for every pixel, which drawing can write and test. Three.js asks for none unless told to, so the renderer is made with `stencil: true`:

<!-- code: portal.html#renderer -->

`localClippingEnabled` lets a material be cut off by planes of its own, which the sea is, below.

## The doorway and its mask

The doorway is a frame of three boxes, 80 cm wide and 2 m high inside, in a group whose origin is at its foot:

<!-- code: portal.html#door -->

Behind the opening stands its mask: a box the size of the opening and 10 cm deep, drawn from the inside only (`BackSide`). It draws no colour and no depth. Where its inside is seen, it writes a 1 into the stencil buffer: `stencilFunc: AlwaysStencilFunc` lets every pixel pass, and `stencilZPass: ReplaceStencilOp` writes `stencilRef` into the pixels that also pass the depth test. Seen from in front, the inside of the box shows exactly through the opening.

<!-- code: portal.html#mask -->

Why a box, and not a flat rectangle in the opening? As you walk through, a flat rectangle comes nearer than the camera's near plane before you pass it, and for a frame or two nothing would be drawn: the room would flash through. The back of a box 10 cm deep is still 10 cm ahead of you as you pass the opening.

## The sea, by the stencil

Everything of the sea is drawn after the mask, and tested against the stencil: `stencilFunc: EqualStencilFunc` with `stencilRef: 1` draws a pixel only where the stencil holds a 1, which is only where the doorway is seen. In Three.js, `stencilWrite: true` is what turns the stencil test on, for reading as well as writing; the operations are left as they are, which keep the stencil unchanged.

Each material of the sea goes through one function, which also gives it the clipping plane:

<!-- code: portal.html#sea -->

The order things are drawn in is Three.js's `renderOrder`: lower first. The frame has 0, the mask 1, and the sea's group 2. A group's `renderOrder` counts for everything inside it, so all the sea is drawn after the mask, whatever is in it. Without that, Three.js draws opaque things nearest first, and the sea could be drawn before the mask had written anything.

The sea itself is a ball of water seen from inside, sand, rocks and kelp:

<!-- code: portal.html#water -->

and fish swimming round behind the doorway:

<!-- code: portal.html#fish -->

A group inside the sea's group would start an order of its own, at 0, and what is in it would be drawn before the mask. So each fish is a mesh, with its tail a mesh inside it.

The sea is hazy, and far things in it fade into the water's colour. Fog in Three.js is the scene's, so what stands in the room, the frame and the ring, is made with `fog: false`:

<!-- code: portal.html#fog -->

## Cut off at the door

The stencil keeps the sea within the doorway as seen. It does not keep the sea behind the door: the sand and the rocks reach all round, and what of them lies in front of the door's plane would show in the doorway as if it stood in the room, between you and the opening.

A clipping plane cuts the sea off there. Three.js keeps what lies on the side of a plane its normal points to, so the plane passes through the door's foot with its normal pointing behind the door, into the sea. It is set each frame, from where the doorway is held.

## Stepping through

Each frame the camera's position is taken into the door's own coordinates. In front of the door `z` is more than 0, behind it less. When `z` changes sign between two frames, the page works out where the camera passed the door's plane, and if that was within the opening, the camera has stepped through: from the front, into the sea; from behind, back into the room. Passing the plane anywhere else, round the frame, changes nothing.

<!-- code: portal.html#cross -->

In the sea, three things turn over:

- the mask is mirrored to the front of the door's plane (`scale.z = -1`), so that from the sea's side its inside shows through the opening;
- the sea is drawn where the stencil does not hold a 1 (`NotEqualStencilFunc`): everywhere but the doorway, where the room shows through;
- nothing of the sea is cut off. The plane is moved far below rather than taken away: a material with another number of clipping planes needs its shader made again, which takes a moment on a phone.

From behind the door, in the room, there is no doorway: the mask and the sea are hidden, and the doorway is only a frame.

<!-- code: portal.html#sides -->

The frame itself is drawn on both sides: from the sea, it stands in the water round the doorway.

## Placing it

The ring is the one of [Floors and tables](floors-and-tables.html), on level ground. Placed, the doorway goes where the ring is, turned about the vertical so that its front faces the person holding the phone, and is held. Which way that is comes from where the camera looks and where the top of the screen points, taken together: the first alone would leave a doorway placed from straight above facing any way at all.

<!-- code: portal.html#place -->

Each frame, before the doorway is placed, the page asks where the middle of the view lands; afterwards it works out the side of the door the camera is on, and sets the sea for it:

<!-- code: portal.html#frame -->

<!-- code: portal.html#hint -->

> The doorway is made in metres. On Android's own AR the world is in metres. On the QUAR engine it is not, until the engine has measured distances from the phone's motion; meanwhile `phoneHeight` sizes the world by the phone held 1.4 m above the floor, once the floor is found. The doorway is then its real size as nearly as that height is right.

<!-- code: portal.html#height -->

## Try it

In the made-up room (`?tracking=preview`), drag the view down to the floor beside the table, place the doorway and walk through it with W. Turn round with a drag to see the room through it, and walk back out.

On a phone, find the floor first: point at it and move the phone slowly from side to side until the ring appears. Place the doorway two or three steps away, with room behind it to walk into, and walk through the opening holding the phone in front of you.

> This page has not yet been tried on a phone. Once you are through the doorway, the sea is drawn at every pixel the doorway does not cover, and a phone's graphics chip may find that slower than the room alone.

<!-- page: portal.html -->

Next: a hole of mini golf on the floor, with a ball the page rolls itself, putted by pulling back from it.
