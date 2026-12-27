---
title: Move, turn and size with your fingers
summary: Pinch the armchair larger or smaller, stopping at its real size; turn it with two fingers, or with buttons; drag it with one. QUAR's gesture helper, on a phone and at a desk.
page: gestures.html
---

[A model of your own](model.html) stands an armchair on the floor at its real size. Someone looking at it wants more than that: to see it larger or smaller, turned towards the window, a step to the left. This page hands it to their fingers with QUAR's gesture helper, `Gestures`:

- two fingers pinched apart or together make it larger or smaller, about its base;
- two fingers turned turn it about the vertical;
- one finger on it drags it along the floor, or onto a table.

In the made-up room, at a desk, a mouse does the same, and buttons do what two fingers do for anyone who cannot pinch or twist. Most of this tutorial is about the first: how large it is, what "real size" means while the tracking is still finding out, and how a person gets back to it.

## Handing it to the fingers

The helper comes with the session:

<!-- code: gestures.html#import -->

Make one for the session, once, and say what should happen when it changes something:

<!-- code: gestures.html#gestures -->

It listens to the stage, the element the session was given, and to nothing else. It tells the browser neither to scroll nor to zoom the page for fingers on the view (`touch-action: none`), and leaves the page's own controls alone: buttons, links, fields, and anything marked `data-xr-ui`. A press on Place is a press on Place, whatever is behind it.

It moves, turns and sizes one thing at a time: the one it is given with `take`. The page gives it the holder as it places it, and takes it back with `drop`:

<!-- code: gestures.html#place -->

The holder is the one [A model of your own](model.html) made: a group whose origin is the middle of the model's base. The helper moves that point along what the model stands on, turns the model about it and sizes the model about it, so that the armchair stays standing on the floor whatever the fingers do. `drop` leaves it where it is, held by the session. Taken up with Move and placed again, it comes back at the size chosen for it (`kept`), and Real size, below, is the way back to its real size.

## Larger or smaller, with a pinch

Two fingers on the view, anywhere, pinched apart: the armchair grows. Pinched together: it shrinks. It grows up from its base, so it never sinks into the floor or lifts off it.

How large it is, the helper says as a share of its real size, `gestures.share`: 1 is its real size, 0.5 half of it. What "real size" goes by is `gestures.sizeFrom`:

- `'metres'`: the world is in metres. On the browser's own AR (Android) and in the made-up room it always is, and on the QUAR engine once it has measured distances from the phone's motion.
- `'height'`: on the QUAR engine, once the floor is found, the world is sized by the phone taken to be held 1.4 m above it (`phoneHeight`, as in [A model of your own](model.html)).
- `'guess'`: on the QUAR engine before either. The size the model was placed at is taken for its real size, and the page says it is a guess.

The page shows it at the top of the view, in words:

<!-- code: gestures.html#size -->

<!-- code: gestures.html#size-style -->

### A stop at its real size

A pinch that passes the model's real size stops there. The fingers go on 7% further apart or closer together (`SIZE_CATCH`) before the size moves on, from its real size, without a jump: enough to feel, and to stop at on purpose, and too little to hold up a pinch that means to go further. `gestures.caught` is true while it is there, and the page then says "Real size" and rings the words.

### And a way back to it

The Real size button shows whenever it is not at its real size, and puts it back, about its base:

<!-- code: gestures.html#real -->

`setShare` takes any share: `gestures.setShare(0.5)` makes it half its real size.

### How small and how large

A pinch makes it no smaller than a tenth of its real size and no larger than ten times (`SIZE_LEAST`, `SIZE_MOST`). At a tenth the armchair is 8.5 cm wide: from a couple of metres it is smaller on the screen than a fingertip, and hard to see or to take hold of again. At ten times it is over 10 m tall, larger than any room, and the phone ends up inside it. A page can choose its own: `new Gestures(session, { least: 0.5, most: 2 })` for a sofa that should stay sofa-sized.

### When the world changes its size

On the QUAR engine the world is made larger or smaller as the tracking learns more: once the floor is found (by the phone's height), and once distances are measured from the phone's motion (in metres). Each time, the session makes what it holds as much larger, so that it keeps its size against the room. [A model of your own](model.html) then put its armchair back to its real size. Here the person may have chosen another size, and the helper keeps it: an armchair pinched to half its guessed size is half its real size once sizes are known, at the place it stands. It grows or shrinks into that size over 0.8 seconds rather than jumping (`GROW_MS`; `new Gestures(session, { grow: 0 })` makes it at once, as it is where the person asks for less motion). The page only says so:

<!-- code: gestures.html#rescale -->

The helper was made before this was registered, so its own `onRescale` comes first, and the page reads the share and `sizeFrom` as they now are.

> Sized by the phone's height, "real size" is as right as that height: held at 1.2 m, not 1.4, the armchair comes out a seventh too small. On the QUAR engine, distances in metres come once the phone has been slid side to side for a few seconds, and are right to a few percent at best: with version 0.7.2 an iPhone read a printed code of 14.5 cm as 14.9, 15.2 and once 22.8 (three live readings; what caused the last has been mended since), and on replays close to that code lengths came out typically 5% off, once 42%.

## Without two fingers

Not everyone can pinch or twist: a hand that shakes, a stylus, a switch, a screen reader. The Web Content Accessibility Guidelines ask that what two fingers do can also be done with one pointer and no path to trace (WCAG 2.1, 2.5.1 Pointer Gestures, level A). Four buttons under the size do it, a press at a time:

<!-- code: gestures.html#buttons-html -->

<!-- code: gestures.html#buttons -->

`turnBy(degrees)` turns it about the vertical, about its base: anticlockwise as seen from above for a positive angle. `sizeBy(ratio)` makes it that many times larger. A step that would pass its real size stops there, as a pinch does, and the next press goes on from it, within the pinch's limits. Both go the way a pinch goes: `share`, `caught` and the words at the top follow, `onGesture` hears of each press (`kind` 'turn' or 'size'), and the armchair is held where it now is.

The glyphs say nothing to a screen reader, so each button has a name (`aria-label`), and the size's words are a status (`role="status"`) that is read out as it changes. `showSize`, above, writes them only when they change, so that the same words are not said again, and shows the buttons (`#adjust`) only while there is an armchair to act on. They stand in a row under the size:

<!-- code: gestures.html#buttons-style -->

A drag has its way without a path too: Move, then Place where the ring is. Placed again, the armchair keeps the size chosen for it.

## Turning it

Two fingers turned, as if turning a key, turn the armchair about the vertical, the way the fingers go: clockwise on the screen is clockwise seen from above.

A pinch seldom keeps its fingers at one angle, nor a turn at one distance. So the helper turns nothing until the fingers have turned 5 degrees (`TWIST_DEAD_DEG`), and sizes nothing until their distance has changed by 4% (`PINCH_DEAD`). Past those, one gesture can do both.

## Moving it

One finger on the armchair drags it. "On it" is on the box round it, or within about 24 pixels of it (`GRAB_MARGIN_PX`): a finger is wide, and an armchair from across a room is small. The armchair goes where the line of sight beside the finger meets level ground, keeping the place under the finger that the finger first took: the session's hit test there, a surface it has found, or failing both the plane the armchair stood on, carried on. Over places found a little higher or lower than the floor it stands on (no more than a tenth of their distance: what the QUAR engine finds level lies a little off the floor), it slides on at the floor's height rather than stepping up and down with them. A table top is clearly another level, so it can be dragged from the floor onto a table, and back down.

A finger that goes down beside it does nothing to it: it may be a tap.

While fingers have it, the session does not hold it. When they let go, it is held where it was left: on a new anchor on the QUAR engine, on one of the browser's own anchors on its AR.

## A tap is still a tap

<!-- code: gestures.html#select -->

`onSelect` is called for a tap on the view on the browser's own AR, and for a click in the made-up room: a press that moves less than 6 pixels and lifts within half a second. (On the QUAR engine there is no select: Place does it.) A press that became a drag or a pinch never reaches `onSelect`, and neither does one in the 0.4 s after a gesture ends (`GESTURE_QUIET_MS`): on the browser's AR, its own word that a finger was lifted can come just after the page hears it lift. A tap on the armchair itself is a tap like any other.

## With a mouse, at a desk

In the made-up room (`?tracking=preview`) a drag already turns the view and the wheel walks. So the helper takes only what starts on the armchair:

- a drag that starts on it moves it; one that starts elsewhere turns the view, as before;
- Shift and a drag on it turn it: a drag across the whole view is a whole turn;
- the wheel over it makes it larger or smaller (a mouse's notch by about a fifth), with the same stop at its real size; a trackpad's pinch, which the browser hands the page as the wheel with Ctrl held, does so anywhere on the view.

Nothing of the helper's listens to the keyboard: the buttons are how a keyboard turns and sizes it (Tab to one, then Enter or Space).

## A thing on a wall

`new Gestures(session, { on: 'upright' })` is for a picture hung on a wall, its origin at its back and its +z out of the wall, as in [Walls](walls.html). One finger drags it along walls, onto another wall too, turned to face out of it and still plumb; two fingers turn it about the wall's normal and size it about its back.

## What it tells the page

`onGesture` is called when fingers take the thing (`phase` 'start'), each time they change it ('change') and when they let go ('end'), with what they did (`kind`: 'move', 'pinch', 'turn' for Shift and a drag or `turnBy`, or 'size' for the wheel, `setShare` and `sizeBy`), the share, `caught` and `sizeFrom`, and for a move what it found to stand on (`along`: 'surface', or 'plane' where it went on along the plane it stood on). `gestures.active` says which gesture is under way, if any, for a page that should hold something back meanwhile. `gestures.detach()` gives the stage back.

## Try it

In the made-up room (`?tracking=preview`), walk back with S, drag the view down to the floor in front of the table, and click the view to place the armchair. Turn the wheel over it: it grows and shrinks, stopping at its real size on the way. Shrink it to a doll's chair and drag it onto the table. Hold Shift and drag it to turn it towards you, then press Real size. Press Larger twice and Turn left, then Move and place it again: it keeps the size you gave it.

On a phone, point at the floor and move the phone slowly from side to side until the ring appears, and Place. Pinch the armchair smaller and larger, turn it with two fingers, and drag it with one; then do the same with the buttons. On the QUAR engine its size is a guess until the floor is found, and the words at the top say so; then they say what its size goes by.

> This page has not yet been tried on a phone. The same gestures have, in the demo "Your own 3D model": on an iPhone a pinch, a twist, a drag and the buttons work. How the browser's AR on Android hands taps and fingers to the page is not known yet.

<!-- page: gestures.html -->

Next, making the armchair look as though it is in the room: its light, its colours and its shadow.
