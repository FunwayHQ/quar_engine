---
title: Things at places on a map
summary: Out of doors, pins left on the ground by latitude and longitude, found again on another visit, and an arrow that points north, with QUAR's location module.
page: places.html
---

Everything so far has been placed in the session's world, which begins where the phone is when the session starts and is gone when it ends. A thing at a place on a map is placed by its latitude and longitude instead: it can be found again on another day, by another phone, or shared.

QUAR's location module, `quar-geo.js`, lays the session's world on the map. The GPS says where the phone is, give or take a few metres, and the compass which way it faces, give or take a few degrees; the module puts these together with the tracking, which knows to a centimetre or two how the phone has moved. A page that shows nothing at places never loads it, and never asks the person where they are.

This page is the floors page with an arrow in its ring that points north, and pins in place of boxes. A pin dropped is kept by its place on the map, and stood there again on the next visit.

> GPS is a thing of the open sky. Indoors it may be tens of metres out, or have nothing to say, and a compass is pulled about by steel and wiring. Try this page out of doors.

## The module

It comes in the starter as `quar/quar-geo.js`, beside the session:

<!-- code: places.html#imports -->

It is made from the session before the tap, like the session itself:

<!-- code: places.html#geo -->

The made-up room has no GPS and no compass, so a page can give a stand-in: a place to pretend to be at, and which way the room's view faces at the start. The module uses it only there.

## Asked for from the tap

The browser asks the person whether the page may know where they are, and only a tap can bring the question up. So both are begun in the tap: the session first, then the module, before anything is awaited.

<!-- code: places.html#start -->

`geo.state` says how far it has got: `asking` while the browser asks, `waiting` for the first GPS fix and the compass, `ready` once it knows where the world is on the map and which way north is, `refused` or `unavailable` if it never will. The hint says so:

<!-- code: places.html#hint -->

On an iPhone the compass comes with the motion sensors that the session asks for in the same tap. On an Android phone Chrome gives it without asking.

## North

`geo.north` is which way north is in the session's world: a level direction, or null until it is known. The arrow lies in the ring and is turned about up to point there:

<!-- code: places.html#arrow -->

<!-- code: places.html#north -->

The arrow is sized by `geo.metresPerUnit`, the metres in one of the world's units. On the browser's own AR the world is in metres already. On the QUAR engine it is in metres once the engine has measured them, and until then the module measures the world's size itself against the GPS as the person walks.

The page aims as the floors page does:

<!-- code: places.html#aim -->

## Dropping a pin

A pin stands on its foot, like the boxes:

<!-- code: places.html#pin -->

`geo.toPlace(position)` gives the latitude and longitude of a place in the world. The pin is held where the ring is, as a box would be: right now the ring is right to a centimetre or two, where the GPS is a few metres out. Its place on the map is kept on the phone:

<!-- code: places.html#drop -->

## On another visit

`geo.place(thing, place)` keeps a thing at a place on the map: the module moves it there every frame, on the ground, and hides it while it cannot say where that is. The pins kept are stood up again as the session starts:

<!-- code: places.html#again -->

A pin found again this way is as far out as the GPS was each time, a few metres, so it may stand a little apart from where it was dropped. The more the person walks, the more fixes the module has, and the better it knows where the world is.

`geo.distanceTo(place)` and `geo.bearingTo(place)` give how far a place is, in metres, and which way, in degrees from north, which the hint puts in words:

<!-- code: places.html#nearest -->

When the engine begins its world afresh, the held pins mean nothing there, but their places on the map still do:

<!-- code: places.html#reset -->

## Try it

In the made-up room (`?tracking=preview`) the page stands in for Greenwich: drop a pin on the floor, reload, start again, and it stands where it was. On a phone, go outside, allow the page to know where you are, and wait for the arrow. Drop a pin, walk away, and come back to it on another day.

<!-- page: places.html -->

The demos go further: [signposts](../signposts.html) to the world's cities from where you stand, [notes](../notes-here.html) left at places for the next visit, and [a treasure hunt](../treasure-hunt.html) round a room, a garden or a park.

Next: photos and video of what the person sees.
