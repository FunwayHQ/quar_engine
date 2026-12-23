---
title: A splat of your own
summary: A Gaussian splat stood on the floor at its real size: a potted plant, or a splat of your own in PLY or SPZ, turned upright, sized, with a soft shadow painted under it, and in photos.
page: splat.html
download: splat
---

A Gaussian splat draws a thing as many small, soft, coloured blobs, each with its own place, size, shape, colour and opacity. Drawn together, from the furthest to the nearest, they look like a photograph of the thing from wherever you stand: thin leaves, fur and gloss that a model of triangles draws poorly. A splat is made from photographs: a trainer finds the blobs that, drawn from where each photograph was taken, look like it.

This page stands a splat on the floor where the ring lands, at its real size, facing you, with a soft shadow under it, and takes photos of it. The splat in the zip is a potted plant, made for this tutorial. A splat of your own, from a file, works the same way.

Its files come in a zip of their own, laid out as the starter is: the finished page, the plant, QUAR's AR session and engine, Three.js, and World Labs' Spark, which draws the splat.

<!-- starter: splat -->

## Spark

QUAR does not draw splats itself. Spark does: World Labs' open renderer for splats in Three.js, under the MIT licence. It reads a splat from a file and draws it in a Three.js scene, sorted for the camera, with everything else the scene holds. QUAR's site hosts Spark 2.4.0, and the zip has it as `vendor/spark/2.4.0/spark.module.min.js`, beside its licence.

Spark imports Three.js itself, by the name `three`, and one file of Three.js's examples, `Pass.js`. The import map gives both names, and makes `three` the page's own copy (Spark needs Three.js 180 or later; the zip's is 187):

<!-- code: splat.html#importmap -->

<!-- code: splat.html#import -->

## A renderer for splats

A `SparkRenderer` in the scene draws every splat in it. Make Three.js's renderer without smoothing the edges of what it draws (`antialias: false`): splats lie many deep, one over another, and on a laptop's Intel graphics chip, smoothing made them two to five times as long to draw. And draw at most one and a half of the screen's pixels to each of the page's, where the other pages of this site draw two: a splat that fills the view costs by the pixel.

<!-- code: splat.html#renderer -->

Then the `SparkRenderer`, told how to draw large splats lightly. Each splat is a soft blob whose colour fades from its middle outwards; Spark draws it out to √8 times its spread unless told, where it is under 2% as opaque as at its middle. Out to √5 it stops at 8%: no difference can be seen, and three eighths of the pixels each splat covers are left out. The other two settings are for a splat drawn lighter, below.

<!-- code: splat.html#spark -->

## Loading a splat

A `SplatMesh` is a splat: give it the address of its file. Its `initialized` promise settles once it is read and ready to draw, or fails with what went wrong. The page starts loading the plant as it opens, before the person taps Start. Someone may choose a splat of their own before the plant has come, so the page counts what it has asked for, and shows only the latest.

<!-- code: splat.html#load -->

Spark reads splats as PLY, the layout of the paper that began Gaussian splatting, which most trainers write; as SPZ, Niantic's compressed layout, about a tenth of the size of the same splat as PLY; and in a few other layouts. `dispose()` lets the old one go, with the memory it took on the graphics chip.

## Standing it on its base

A splat's numbers say where each of its splats is, in the axes and units of whatever made it, and nothing says where it stands. Its origin can be anywhere: where the first photograph was taken, or the middle of the room it was in. A trained splat often has strays as well, a few faint blobs far from the thing, where the trainer tried to explain a reflection or the sky.

So the page measures it from the middles of its splats. Faint ones, less than a fifth opaque, are left out; of the rest, the middle 98% each way make a box, and the box is grown to take in every middle near it, so that the tips of the leaves count and a stray metres off does not:

<!-- code: splat.html#measure -->

The base is the middle of the bottom of that box. As in [A model of your own](model.html), the splat goes into a holder whose origin is its base, and the page deals with the holder only: put where the ring is, the splat stands on the floor; sized, it grows about its base.

<!-- code: splat.html#holder -->

## Up, and units

Apps do not agree which way is up. Three.js has +y up, as glTF does. Many trainers keep the axes of the cameras of their photographs, whose +y points down; some apps write +z up, as Blender has it. Splats come in all three, and a page that does not ask stands some on their heads or on their sides. Nor do apps agree on units: a splat captured with a phone's depth sensor, or trained from photographs whose places were measured, is in metres; one trained from photographs alone has no units, and is as large as the trainer's first guess made it.

The page turns the splat upright by a turn chosen for its file, finds its base, and makes it a metre across its longest side where it has no units:

<!-- code: splat.html#stand -->

Which way is up, and the units, are chosen at the foot of the view, with the file:

<!-- code: splat.html#own-html -->

A file chosen is read on the device, with `arrayBuffer()`, and handed to Spark as bytes, with its name, which says what kind of splat it is. Nothing is uploaded.

<!-- code: splat.html#own -->

## A shadow, painted

A model of triangles is lit by the page's lights, and casts a shadow where a light is told to cast one. A splat is not lit at all: the light it was photographed in is in its colours, and it casts no shadow. Without one it looks as if it floats above the floor. So the page paints one: a disc of shade, darkest in its middle and fading to nothing at its edge, flat on the floor under the splat and a third larger than its footprint. It writes nothing to the depth buffer, and is drawn before the splat.

<!-- code: splat.html#shadow -->

The plant was made under a light from above, a little in front of it and to its right, and its pot is lit that way, whatever the room's light. A room lit from the other side shows that.

## Placing it, and your fingers

Placing it and sizing it are as in [Move, turn and size with your fingers](gestures.html): the ring on level ground, the holder put there facing the phone and held, and `Gestures` given the holder. The helper takes a thing by its box as seen, which it measures from its meshes; a splat is not drawn as meshes, so the page gives it the box its splats give, the strays left out:

<!-- code: splat.html#place -->

With the box, the helper knows how large the splat is: a pinch stops at its real size as it passes, the turn and size buttons work as they do for a model, and a finger on the splat drags it along the floor.

## Photos

Spark draws the splat with the rest of the scene, so the session's photo takes it as it takes anything else drawn, over the camera's picture: on the QUAR engine, in the made-up room and on the browser's own AR. On the browser's AR on Android a photo needs the camera's picture, which the browser hands over on some phones only, so the Photo button shows only where the session can take one.

<!-- code: splat.html#photo -->

## The plant

The plant is "Potted Plant 02" by Rico Cilliers, a model of triangles from Poly Haven, free for anyone to use (CC0), 84 cm high. For this tutorial it was drawn from 240 places round it in headless Chromium, lit as in a room, and trained into a splat on a laptop's graphics chip with Brush, an open trainer (Apache 2.0 licence). `splat.txt`, beside it, says how; the scripts that made it are in QUAR's repository, in `tests/site/splat/`.

## Size and speed

A splat's file and its drawing grow with its number of splats. The plant has 128,411. As Brush wrote it, a PLY file, it was 30 MB; as SPZ, which stores each splat in fewer bits and compresses the lot, it is 3.0 MB, and looks the same. Put your splats on the web as SPZ.

Drawing costs most where splats lie many deep across much of the screen. On a laptop's graphics chip (Intel UHD 630), at a phone's size and two pixels to the point, a frame of the plant took 12.8 ms from 1.5 m away and 22.8 ms from 0.7 m, where it fills the view; an empty frame took 3.5. A phone's chip is slower than that. So:

- Crop what you do not need before you put a splat on a page: the floor it was scanned on, the room behind it, the haze round it. Most splat apps and trainers can.
- Keep the number of splats down: a few hundred thousand is plenty for one thing on a floor. Scans of whole rooms run to millions.
- Draw without smoothed edges, at most one and a half pixels to the page's, and without each splat's faint rim, as this page does (above).

### Drawing a large splat lighter

Two splats captured from real things, a statue and a corner of an office lounge, of 788,946 and 850,939 splats, were drawn 13 times a second on an iPhone 13 Pro, where 30 is smooth. Spark can draw such a splat lighter: it makes a second version of it, a tree in which neighbouring small splats are merged into larger ones, and draws no more than `lodSplatCount` of them for each view, choosing finer ones near the camera and coarser ones far off or where they are tiny on the screen, none under `lodRenderScale` pixels across. Spark calls this level of detail.

On a phone, this page draws a splat of more than 250,000 splats that way. The lighter version is made after the splat has loaded, in a worker, while every splat is drawn; once it is made, a few seconds later, Spark draws it by itself:

<!-- code: splat.html#lighter -->

On the iPhone 13 Pro the statue was then drawn 17 times a second in full at one and a half pixels, 20 or 21 times drawn lighter to 500,000 splats, and 37 to 41 times to 250,000: the number of splats drawn is what costs a phone its time, more than the pixels. Fewer is coarser close up: a woven fabric turns blotchy and fine carving soft.

### Fitting it to the phone

Phones differ: one draws 500,000 splats as smoothly as another draws 150,000. So once the splat is placed and drawn lighter, this page counts its frames a second at a time and changes `lodSplatCount` as it goes. Slower than 35 frames a second for two seconds running, it draws fewer, in proportion to how much slower; faster than 40, and drawing as many as it may, a few more. Spark reads the number afresh every frame, so the change costs nothing:

<!-- code: splat.html#fit -->

Between 35 and 40 nothing changes. That span is wider than a step up, so the number settles rather than going up and down. One slow second alone can be a hiccup, and a gap of more than a quarter of a second between frames is a pause (the page held up, or hidden), not slow drawing: the count begins again. Some phones hold their frames back whatever is drawn: an iPhone saving its battery draws 30 a second at most. There, fewer splats make nothing faster, so the page puts the number back and stops fitting. The demo goes further: it leaves a second's slowest frames out of its count, keeps the number on the device for the next visit, raises it only while the splat is in view, and tries fewer again a while after a phone held its frames back. On a computer the page draws every splat; to draw lighter there too, leave out `onAPhone`. `SplatMesh`'s option `lod: true` makes the lighter version while the file is read instead, which keeps the splat off the screen a few seconds longer.

## Try it

In the made-up room (`?tracking=preview`) the world is in metres from the start. Walk back with S, drag the view down to the floor in front of the table, and click the view, or Place: the plant stands there at its real size. Walk round it with A and D, and drag the view to keep it in sight. Turn the wheel over it to size it, take a photo, then choose a splat of your own, and change which way is up until it stands.

On a phone, point at the floor and move the phone slowly from side to side until the ring appears, and Place. On the QUAR engine its size is a guess until the floor is found, and the words at the top say so.

> The demo "Gaussian splats", which shows the same plant, has been seen on an iPhone and an Android phone, by eye; this page has not yet been tried on a phone, and how fast a phone draws a splat drawn lighter has not been measured.

<!-- page: splat.html -->

Next, walls: they are found the same way as floors, but a picture hangs on a wall rather than standing on it.
