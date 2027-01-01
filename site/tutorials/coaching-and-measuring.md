---
title: Coaching, and real sizes
summary: A measuring tape. QUAR's coaching tells the person how to move the phone, the page learns when its world is in metres, and it says what each end landed on.
page: coaching-and-measuring.html
---

People new to AR hold the phone still and wait. The tracking needs the opposite: on the QUAR engine the phone has to move a little before anything can be mapped, and a few seconds of moving it side to side before distances are known in metres. This page is a measuring tape: mark two places, and it says how far apart they are. To get there, it coaches the person through what the tracking needs.

## Coaching

`Coaching` from QUAR looks at how the session stands each frame and says what the person should do next, one thing at a time, in the order the tracking needs it:

1. to slow down, while the phone turns faster than the picture can be followed (on the engine, 3 degrees or more between two frames it tracks, which is 90 degrees a second at 30 frames a second, and sooner on a phone that tracks fewer; on Android's own AR, 90 degrees a second: the picture moves too far between frames, and smears);
2. more detail to look at, or better light (the engine sees too few points, or Android's AR says its tracking is limited);
3. to move slowly (Android's own AR has lost its place);
4. to look back at what was placed, when the tracking is unsure where it is;
5. to move the phone a little to one side, so the engine can start its map;
6. to find a surface of the kind the page wants;
7. to move the phone side to side until distances are measured, when the page wants metres.

The page says which surfaces it wants and that it wants metres, and gives words of its own for that last piece of advice:

<!-- code: coaching-and-measuring.html#imports -->

<!-- code: coaching-and-measuring.html#coaching -->

The words ask for a slide, the phone kept facing the same way. The phone's accelerometer sits a few centimetres from its camera, and a phone turned as it moves carries the one further or less than the other. The engine works out where the accelerometer sits from how its readings and the phone's turning go together, and takes that out. In simulation, a phone that turned to keep looking at the same place as it swayed made distances about 11% long before it did (2026-12-19), and comes within 1% since, as one that slides without turning does. A slide is still the surer way: with no turning, there is nothing to take out.

`coaching.update()` gives the advice for this moment, `{ topic, words, progress }`, or `null` when there is nothing to say. It is settled in time: a topic must be wanted for a moment (a second, for most; the advice to slow down comes at once) before it is shown, and stays at least two seconds, so it does not flicker as the tracking's state wavers. `progress` runs from 0 to 1 while distances are being measured, and is `null` otherwise.

The page's own hint comes after coaching's: only when the tracking needs nothing does the page say what to aim at. Words of its own for a moment (`told`, below) come before the aiming:

<!-- code: coaching-and-measuring.html#told -->

<!-- code: coaching-and-measuring.html#frame -->

`advice.topic` says which advice it is (`tooFast`, `detail`, `slowly`, `lookBack`, `depth`, `surfaces` or `metres`). The page shows the advice to slow down in a warning colour, since a phone swung too fast is the one thing that keeps every other piece of advice from helping.

Any topic's words can be changed the same way: `words: { depth: '...' }`, and so on.

## The tape

The two ends are small spheres, held like the boxes of tutorial 2. The tape is a line between them:

<!-- code: coaching-and-measuring.html#tape -->

<!-- code: coaching-and-measuring.html#mark -->

The page asks the person to hold the phone over each end as they mark it, so that the line of sight comes down steeply. Where the tracking puts the table a little too high or too low, a mark slides along its line of sight, and the steeper the line, the less that moves it along the table: a surface a centimetre too high moves a mark about 4 mm where the line comes down at 70 degrees, and 14 mm where it comes down at 35.

Each frame the page reads where the ends are, rather than remembering where it put them: the tracking may have moved them since, as it corrects itself. Under a metre the length is given to a tenth of a centimetre, so that the tape can be checked against something of known size, such as a bank card (8.56 cm long).

<!-- code: coaching-and-measuring.html#length -->

## What each end landed on

A hit says what it landed on. `hit.kind` is `'surface'` where the line of sight meets a surface the tracking has found, and `hit.surface` is that surface's number; on the QUAR engine it may also be `'points'`, where no surface has been found there but the engine has mapped a level patch of points, or `'beyond'`, a surface's plane continued past its edge. The page keeps each end's hit, and says what the two landed on, for instance "From surface 2 to surface 2." or "From surface 2 to mapped points: not one surface, so the length may be out.":

<!-- code: coaching-and-measuring.html#landed -->

A patch of points is what the engine makes of the things lying where the line of sight comes down: on a busy table, the top of a book or of a keyboard. It is not the table, and an end put there can sit a few centimetres along the line from where it seems. Two ends on one surface make the steadiest length. On Android's own AR every hit is on a surface, numbered where the browser reports its planes.

## Units

`session.units` says what a unit of the world is:

- `'metres'` on Android's own AR, where ARCore measures distances, and in the made-up room;
- `'assumed'` on the QUAR engine at first. One camera cannot see how far away things are, so the engine assumes the scene it sees is about one and a half units away. A unit is then only roughly a metre: a lot less in a small room, more outdoors.

The engine measures real distances with the phone's accelerometer: it compares how the phone moved, as the camera saw it, with how it accelerated. That takes a few seconds of sliding the phone from shoulder to shoulder and back, which coaching asks for. (`SizeGauge`, in the SDK, draws how far that has come, and says whether a page had better wait with its first thing: [in the SDK's README](https://github.com/FunwayHQ/quar_engine/blob/main/sdk/README.md#the-gauge-of-real-sizes-sizegauge).) On recordings from an iPhone in which the phone moved, the world was put in metres after 6 seconds or so. Then `session.units` becomes `'metres'`, once.

> Since version 0.7.2 (2026-12-27) the engine works the motion sensors out together with the camera, and holds the size of its world all the time. An iPhone read a printed code of 14.5 cm as 14.9, 15.2 and once 22.8 (three live readings, with the distance check; what caused the last has been mended since). On replays of that phone's recordings close to the code, lengths came out typically 4% off and twice by about 40% (version 0.7.3), and in about half of them no metres came within 20 seconds, because the phone was held almost still: slide it by a hand's width each way. Three checks with this page on an iPhone, of how it was worked out before, read a bank card about 7% short, an A4 sheet 6.4% short, and then the same sheet 11 to 13% long. Until more has been measured, take a length measured on the QUAR engine as an estimate. On Android's own AR the length is ARCore's.

## When the world is put in metres

The engine puts its world in metres by making it larger (or smaller) about its origin, all at once: every position is multiplied by a factor. The session calls `onRescale(factor)` in that frame, before `onFrame`.

The engine goes on measuring afterwards. Where the part of its map the camera is on has clearly come away from metres, for instance a part it mapped after the picture was lost, whose scale it could only guess, it makes that part larger or smaller (about the place where the camera walked onto it from another part, where it did so without a break, so that the two stay joined), and the session calls `onRescale(factor)` again. It measures again only from moments in which the phone travelled: turned from one end of a thing to the other, as to measure it, a phone's accelerometer swings about the camera while the camera hardly moves, and until 2026-12-17 that could make the engine measure distances again between two markings. Measuring again has been tried only in simulation.

What the session holds is moved and scaled for you. What the page keeps itself in world units (a length, a position, a path) it must multiply by `factor`, each time. That is right for a length; a position on a part made larger about where it joins another comes out off by as much as the change times the distance from the origin to where the two join, and the session does not say where that is, so hold what has a place. This page keeps none, since it reads the ends each frame. It tells the person, and keeps saying it until the next mark, since a length read before now reads differently; and it counts the times, so that a length that changed between two markings says why:

<!-- code: coaching-and-measuring.html#rescale -->

## Try it

In the made-up room (`?tracking=preview`) the world is in metres from the start: the table is 80 cm deep. On an iPhone, mark two corners of a table, then slide the phone side to side until the tape's length turns from units to centimetres, and see how close it comes to a tape measure. Mark the same two places again a few times: in simulation, with both ends on one surface, the lengths agree within a few millimetres.

<!-- page: coaching-and-measuring.html -->

Next: coaching of your own: how coaching chooses what to say and when, and how a page puts its own words among it.
