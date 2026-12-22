---
title: A hole of mini golf
summary: One hole of mini golf on the floor: felt with a cup cut in it, wooden rails and a block to bank round. A ball the page rolls itself, putted by pulling back from it, with buttons that do the same.
page: golf.html
---

This page puts one hole of mini golf on the floor and lets you play it: a green 50 cm wide and 1.6 m long, with a cup at its far end, wooden rails round it, and a block across the middle that you have to bank the ball round. You putt by pressing the ball and pulling back, away from where it should go, as you would draw a catapult.

The tracking is the same as in [Floors and tables](floors-and-tables.html): a ring on the floor, a hole placed there and held. What is new is that the page runs a little game of its own on the hole: the ball rolls, slows, bounces off the rails and drops into the cup, all worked out by the page in the hole's own axes. [Feltway](../golf-demo.html), the demo, does the same over nine holes, with ramps, a windmill and a loop.

## The hole

Everything of the hole is in one group, in metres. Its tee is at the group's origin, and the cup is 1.3 m ahead of it, along -z. Placed, the group is turned so that -z points away from you.

The felt is a shape with a hole cut in it for the cup. Three.js draws a `Shape` in x and y; `ExtrudeGeometry` gives it thickness, and turned a quarter turn about x it lies flat, its y running along -z and its thickness up:

<!-- code: golf.html#hole -->

The cup goes 10 cm down, below the floor, which a real cup could not. The page is drawn over the camera's picture, and the felt round the cup hides all of it but what is seen through its hole, so the cup looks as though it goes down into the floor. The inside of a tube is its back side:

<!-- code: golf.html#cup -->

The rails and the block are boxes, each given by its corners on the floor. The same list draws them and, below, bounces the ball off them:

<!-- code: golf.html#boxes -->

And a pennant behind the cup:

<!-- code: golf.html#flag -->

## Its light and its shadow

The hole brings its own light, a sun that casts shadows, as a child of the group: the light and its shadows go where the hole goes. Under it lies a plane with a `ShadowMaterial`, which draws nothing but the shadows that fall on it, so the hole and the ball cast them on the real floor:

<!-- code: golf.html#sun -->

The renderer has to have its shadows switched on:

<!-- code: golf.html#shadows -->

## The ball rolls

The ball is a child of the hole too. Where it is and how fast it rolls are kept apart from the mesh, in the hole's own axes, as two numbers each: x and z on the felt.

<!-- code: golf.html#ball -->

Rolling, it slows by the same amount each second, as a ball on felt does. The page works it out in steps of 1/240 of a second, whatever the frame rate: at its fastest the ball goes 1 cm in a step, less than its own radius, so it cannot pass through a rail between two looks. A ball slower than 1.3 m/s over the cup drops in; a faster one rolls over it.

<!-- code: golf.html#roll -->

## Off the rails and the block

Every box is met the same way: the point of the box nearest the ball's middle is found by holding the ball's x and z inside the box's sides. If that point is nearer than the ball's radius, the ball has run into the box. It is put back out along the line from that point, and its speed into the box is turned back with 70% of it kept, while its speed along the box is left as it was. That one rule covers a rail met square on, a rail met at a slant, and the corner of the block.

<!-- code: golf.html#bounce -->

Each frame the ball is rolled on by the time since the last frame, and drawn where it is. In the cup it goes to the middle and drops 10 cm:

<!-- code: golf.html#show -->

## Aiming and putting

The aim is a way and a strength. It is drawn as a line from the ball, longer and redder the harder the putt; the Putt button says the strength too.

<!-- code: golf.html#aim -->

A putt sets the ball rolling the way aimed, from 0.1 m/s for the softest to 2.5 m/s for the hardest, which would roll 5.7 m on open felt:

<!-- code: golf.html#putt -->

## Pulling back from the ball

To aim by pulling, the page needs two things from the session. `session.lineOfSight(x, y)` gives the line from the camera through a point of the view (`x` and `y` as shares of the stage, 0 to 1); carried into the hole's own axes, it meets the felt where the ball rolls. `session.seenAt(position)` goes the other way: where a point of the world is seen on the stage.

<!-- code: golf.html#on-the-felt -->

A pull begins with a press within 60 px of the ball. Its length on the screen is the strength, full at 40% of the screen's shorter side; its way is from where the finger is to where it began, both on the felt, so that the ball goes away from the pull, however the phone is held and wherever you stand. Letting go putts.

<!-- code: golf.html#pull -->

`takeEvent(event)` marks the press as the page's own. In the made-up room at a desk, a drag with the mouse turns the view; a press taken by the page does not, so a pull from the ball putts, and a drag anywhere else still looks round the room.

The stage has `touch-action: none` in the page's styles. Without it, a phone's browser takes a finger's drag for a scroll after a few pixels and cancels it, and the pull is lost. With a mouse it never shows, so try drags with a finger, or with your browser's device mode.

## Buttons that do the same

A pull is a gesture along a path, and not everyone can make one: a person with a tremor, or one who uses a switch or a keyboard. WCAG 2.1 asks that anything done by such a gesture can be done with single presses too (its success criterion 2.5.1). So the page has buttons: aim left and right, softer and harder, and Putt.

<!-- code: golf.html#buttons-html -->

Left and right are as seen from where you stand. From behind the tee, looking along the hole, aiming left turns the aim towards -x; from beyond the ball, looking back at the tee, the same button would turn it the other way on the screen, so the page turns it the other way in the hole's axes:

<!-- code: golf.html#buttons -->

## Placing it

The ring is the one of [Floors and tables](floors-and-tables.html), on level ground. Placed, the hole's tee goes where the ring is, turned about the vertical so that the cup is away from you, and the hole is held. As for [the door to the sea](portal.html), which way is away comes from where the camera looks and where the top of the screen points, taken together.

<!-- code: golf.html#place -->

Each frame, before the hole is placed, the page asks where the middle of the view lands; afterwards, it rolls the ball on and draws the aim while the ball rests:

<!-- code: golf.html#frame -->

<!-- code: golf.html#hint -->

> The hole is made in metres. On Android's own AR the world is in metres. On the QUAR engine it is not, until the engine has measured distances from the phone's motion; meanwhile `phoneHeight` sizes the world by the phone held 1.4 m above the floor, once the floor is found. The hole is then its real size as nearly as that height is right.

<!-- code: golf.html#height -->

Each time the world is made larger or smaller, the session makes what it holds as much larger, to keep its size against the room. A hole of mini golf has a real size, so the page puts it back to it:

<!-- code: golf.html#rescale -->

The ball's rolling is worked out in the hole's own axes and metres, so none of it changes when the world does.

## Try it

In the made-up room (`?tracking=preview`), drag the view down to the floor beside the table, place the hole, and look along it from behind the tee. Press the ball with the mouse and pull back towards you. A straight putt meets the block and comes back; aim at a rail beside the block, and the ball banks round it to the cup.

On a phone, find the floor first: point at it and move the phone slowly from side to side until the ring appears. Place the hole on open floor, a step or two in front of you, and stand behind the tee to putt.

> This page has not yet been tried on a phone. From where you stand, the ball, 4.3 cm across, is only a few pixels across on the screen, far smaller than a fingertip: that is why a press anywhere within 60 px of it begins a pull.

<!-- page: golf.html -->

Next: something of known size, a QR code, which gives a page metres without waiting.
