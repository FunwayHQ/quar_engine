---
title: Coaching, and real sizes
summary: A measuring tape. QUAR's coaching tells the person how to move the phone, and the page learns when its world is in metres.
page: coaching-and-measuring.html
---

People new to AR hold the phone still and wait. The tracking needs the opposite: on the QUAR engine the phone has to move a little before anything can be mapped, and a few seconds of moving it side to side before distances are known in metres. This page is a measuring tape: mark two places, and it says how far apart they are. To get there, it coaches the person through what the tracking needs.

## Coaching

`Coaching` from QUAR looks at how the session stands each frame and says what the person should do next, one thing at a time, in the order the tracking needs it:

1. to slow down, while the phone turns faster than the picture can be followed (90 degrees a second or more: the picture smears);
2. more detail to look at, or better light (the engine sees too few points, or Android's AR says its tracking is limited);
3. to move slowly (Android's own AR has lost its place);
4. to look back at what was placed, when the tracking is unsure where it is;
5. to move the phone a little to one side, so the engine can start its map;
6. to find a surface of the kind the page wants;
7. to move the phone side to side until distances are measured, when the page wants metres.

The page says which surfaces it wants and that it wants metres:

<!-- code: coaching-and-measuring.html#imports -->

<!-- code: coaching-and-measuring.html#coaching -->

`coaching.update()` gives the advice for this moment, `{ topic, words, progress }`, or `null` when there is nothing to say. It is settled in time: a topic must be wanted for a moment (a second, for most; the advice to slow down comes at once) before it is shown, and stays at least two seconds, so it does not flicker as the tracking's state wavers. `progress` runs from 0 to 1 while distances are being measured, and is `null` otherwise.

The page's own hint comes after coaching's: only when the tracking needs nothing does the page say what to aim at. Words of its own for a moment (`told`, below) come before the aiming:

<!-- code: coaching-and-measuring.html#told -->

<!-- code: coaching-and-measuring.html#frame -->

`advice.topic` says which advice it is (`tooFast`, `detail`, `slowly`, `lookBack`, `depth`, `surfaces` or `metres`). The page shows the advice to slow down in a warning colour, since a phone swung too fast is the one thing that keeps every other piece of advice from helping.

To use your own words for a topic, pass `words: { depth: '...' }` to `Coaching`.

## The tape

The two ends are small spheres, held like the boxes of tutorial 2. The tape is a line between them:

<!-- code: coaching-and-measuring.html#tape -->

<!-- code: coaching-and-measuring.html#mark -->

Each frame the page reads where the ends are, rather than remembering where it put them: the tracking may have moved them since, as it corrects itself. Under a metre the length is given to a tenth of a centimetre, so that the tape can be checked against something of known size, such as a bank card (8.56 cm long).

<!-- code: coaching-and-measuring.html#length -->

## Units

`session.units` says what a unit of the world is:

- `'metres'` on Android's own AR, where ARCore measures distances, and in the made-up room;
- `'assumed'` on the QUAR engine at first. One camera cannot see how far away things are, so the engine assumes the scene it sees is about one and a half units away. A unit is then only roughly a metre: a lot less in a small room, more outdoors.

The engine measures real distances with the phone's accelerometer: it compares how the phone moved, as the camera saw it, with how it accelerated. That takes a few seconds of moving the phone side to side, which coaching asks for. On recordings from an iPhone in which the phone moved, the world was put in metres after 6 seconds or so. Then `session.units` becomes `'metres'`, once.

> Metres from the accelerometer have been checked in simulation, on recordings from one iPhone, and twice against something of known size: on an iPhone, this page measured a bank card about 7% short and an A4 sheet 6.4% short. The engine has worked the measure out differently since (2026-12-17; on those recordings it comes out 0.2 to 6% larger), which has not yet been tried on a phone. Until more has been measured, take a length measured on the QUAR engine as an estimate. On Android's own AR the length is ARCore's.

## When the world is put in metres

The engine puts its world in metres by making it larger (or smaller) about its origin, all at once: every position is multiplied by a factor. The session calls `onRescale(factor)` in that frame, before `onFrame`.

The engine goes on measuring afterwards. Where the part of its map the camera is on has clearly come away from metres, for instance a part it mapped after the picture was lost, whose scale it could only guess, it makes that part larger or smaller in the same way, and the session calls `onRescale(factor)` again. Measuring again has been tried only in simulation.

What the session holds is moved and scaled for you. What the page keeps itself in world units (a length, a position, a path) it must multiply by `factor`, each time. This page keeps none, since it reads the ends each frame, so it only tells the person:

<!-- code: coaching-and-measuring.html#rescale -->

## Try it

In the made-up room (`?tracking=preview`) the world is in metres from the start: the table is 80 cm deep. On an iPhone, mark two corners of a table, then move the phone side to side until the tape's length turns from units to centimetres, and see how close it comes to a tape measure.

<!-- page: coaching-and-measuring.html -->

Next: coaching of your own: how coaching chooses what to say and when, and how a page puts its own words among it.
