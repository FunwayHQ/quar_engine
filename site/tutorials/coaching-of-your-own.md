---
title: Coaching of your own
summary: A rug at its real size. How QUAR's coaching chooses one hint at a time and when it shows it, how a page puts its own words among coaching's, and the hint to slow down.
page: coaching-of-your-own.html
---

In [Coaching, and real sizes](coaching-and-measuring.html) the page told coaching what it needed and showed what it said. This one looks inside: what coaching goes by, why its advice comes in the order it does, and how long each piece waits before it is shown. With that, a page can change what it asks for as it goes, use its own words, and put hints of its own among coaching's.

The finished page puts a rug of 120 by 170 cm on the floor at its real size, and shows above the view what coaching wants at each moment.

## What coaching goes by

Each frame, `Coaching` reads how the session stands, as `coachingState(session)` gives it:

- which back end runs, and how its tracking stands;
- how many points the engine's map has;
- how many held things are not located at the moment;
- which surfaces have been found;
- the world's units, and how far the measuring of distances has come;
- how fast the phone turns, and on the engine how many frames a second it tracks.

`adviceFor(state, options)` turns that into the most pressing advice, or `null`. It is a plain function of the moment, and settles nothing.

## In this order

Advice comes in the order of what depends on what. A picture smeared by a fast turn shows nothing, so nothing else helps until the phone slows down. Without something to hold on to, the tracking can find nothing again, placed things included. The engine finds surfaces in its map, so it needs a map first. And a page needs somewhere to put things before their size matters: measuring distances takes seconds of moving the phone side to side, and can go on once they are down.

1. `tooFast`: the phone has turned too fast for a fifth of a second: on the engine 3 degrees or more for each frame it tracks a second (90 degrees a second at 30 frames, 45 at 15), on Android's own AR 90 degrees a second or more.
2. `detail`: on the engine, the tracking follows fewer than 40 points (a plain wall, the dark, a hand over the lens); on Android's own AR, its tracking is limited.
3. `slowly`: Android's own AR has not found its place yet, or has lost it.
4. `lookBack`: something held is not located at the moment. On the engine that follows a picture lost, or smeared by a swing; on Android's own AR, an anchor the browser has lost.
5. `depth`: the engine has no map yet. One camera sees depth only once it has moved, so a little travel begins one. `depth: false` leaves this out.
6. `surfaces`: the page wants a kind of surface (`'level'`, `'upright'` or `'any'`) and none of that kind has been found. Not asked for where the back end reports no surfaces at all: the browser's AR may not hand them out while its hit tests land on them.
7. `metres`: on the engine, the page wants metres, they are not known yet, and the engine waits for the side-to-side motion or is measuring. Where the motion sensors give the engine no readings, coaching says nothing: no motion would help.

The finished page shows the seven above the view, in that order, once the AR view has started:

<!-- code: coaching-of-your-own.html#topics -->

## Wanted, then shown

Advice that came and went with the frames would be unreadable: as the phone moves, the engine's count of points crosses 40 many times a second. So `coaching.update()` shows a topic only once it has been wanted for a while without a break:

- the advice to slow down at once: the turn has already lasted a fifth of a second, and a swing is over in half a second;
- `lookBack` after 0.8 seconds, `detail` and `metres` after a second, `slowly` after 1.5, `depth` after 2 and `surfaces` after 2.5 (`COACHING_SETTLE_MS`).

Once shown, advice stays at least two seconds, and until it has not been wanted for 0.7 seconds. Other advice that has been wanted long enough takes its place at once.

The page lights a topic while `adviceFor` wants it, fills it as its settling time goes by, and rings the one `coaching.update()` shows:

<!-- code: coaching-of-your-own.html#show-topics -->

<!-- code: coaching-of-your-own.html#topics-style -->

On the engine, before its map begins, Depth lights up and is ringed two seconds later. A fast swing lights Too fast and rings it in the same frame.

## What the page asks for

The page tells coaching what it needs besides the tracking, in its own words where it wants them:

<!-- code: coaching-of-your-own.html#imports -->

<!-- code: coaching-of-your-own.html#coaching -->

`words` replaces the usual words of any topic. A page in another language can give all seven.

The options can change at any time. Once the rug is down, this page no longer needs level ground found:

<!-- code: coaching-of-your-own.html#place -->

## The page's own words among coaching's

Coaching speaks for the tracking. The page has things of its own to say: where to aim, and what it has done. It puts them among coaching's:

1. coaching's advice, unless it is about distances: until the tracking holds and the floor is found, the person cannot do what the page asks;
2. where to aim, until the rug is down;
3. coaching's advice to measure distances, with how far it has come. The rug can go down at a guessed size meanwhile, and measuring takes seconds of moving the phone side to side: asked for first, it would keep the person from the point of the page;
4. the page's last word.

<!-- code: coaching-of-your-own.html#frame -->

<!-- code: coaching-of-your-own.html#hint -->

The demos on this site put their hints in the same order.

The rug itself is a box a centimetre thick with a pattern drawn on a canvas:

<!-- code: coaching-of-your-own.html#rug -->

Once distances are measured, the session makes the rug as much larger as the world, so that it keeps its size against the room. This page wants it at its real size instead:

<!-- code: coaching-of-your-own.html#rescale -->

## Slowing down

`session.turnRate` is how fast the phone has turned over the last fifth of a second, in degrees a second: the least rate in that time, so that one reading alone says nothing.

- On the engine it comes from the gyroscope: how fast, whichever way. Browsers do not agree on which axis is which, and the size of a turn does not depend on it. Without a gyroscope, it comes from the turn between the tracker's poses.
- On Android's own AR it comes from the turn between the browser's poses.
- It is `null` where nothing has said how the phone turns for a moment, and in the made-up room.

Too fast is a turn of 3 degrees between two frames the tracker is given (`TOO_FAST_DEG_PER_FRAME`). In frames 640 pixels long, with a lens of 70 degrees across them, that moves the picture 24 pixels from one frame to the next, and the corners the tracker follows are lost: its optical flow loses half of them from about 18 to 20 pixels. At 30 frames a second it is 90 degrees a second (`TOO_FAST_DEG_PER_S`), which also smears the picture 12 pixels within an exposure of a sixtieth of a second, and the advice never waits for a faster turn than that.

On the engine, `session.trackingRate` says how many frames a second its tracker keeps up with lately, counted over about a second and a half. A phone that tracks fewer gets the advice sooner: from 60 degrees a second at 20 frames, 45 at 15 (`tooFastFor(rate)` gives it). Android's own AR does not say how many frames it tracks, and goes by 90.

On ten recordings from two phones, a hand looking about never kept to more than 50 degrees a second for a fifth of a second; on the slower phone, which tracked about 8.5 frames a second, at most 28. The swings of the arm that smear the picture in the engine's simulated rooms, 80 degrees in under half a second, keep to about 210 for a fifth of a second.

The advice to slow down comes before everything else, is shown at once and kept at least two seconds. This page shows it in a warning colour.

A page that drives the engine itself, as in [The engine by itself](engine.html), can give the same advice. `TurnMeter`, from the SDK's bundle, takes the gyroscope's rates as a `devicemotion` event gives them (`addRates(time, alpha, beta, gamma)`) and says how fast the phone has turned (`held()`). A `FrameRate` counts the frames the page has the engine track (`add(time)` with each, then `perSecond()`). `slowDownAdvice(rate, { framesPerSecond })` gives the advice or `null` (without the frame rate, from 90 degrees a second), and a `SettledAdvice` settles it as coaching does (`settle(advice, performance.now())`).

> Neither the advice to slow down nor this page has yet been tried on a phone.

## Try it

In the made-up room (`?tracking=preview`) the world is in metres from the start, and coaching has nothing to ask for: drag the view down to the floor or the table, and place the rug at its real size.

On an iPhone, watch the topics as you start. Depth lights up and is ringed, then Surfaces as you move. Place the rug, then move the phone side to side until the rug is shown at its real size. Swing the phone quickly to see the advice to slow down.

<!-- page: coaching-of-your-own.html -->

Next: a doorway on the floor with the sea behind it, drawn only where the doorway is seen.
