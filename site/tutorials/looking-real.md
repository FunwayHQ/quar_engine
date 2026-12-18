---
title: Looking like it's there
summary: Make a model look as though it stands in the room: a soft room for it to reflect, tone mapping, a soft shadow on the real floor, and the room's own light where the browser measures it.
page: looking-real.html
---

[A model of your own](model.html) stands an armchair on the floor at its real size. It looks placed, but not quite there: it is lit the same in a dark room as in a bright one, its wood and fabric reflect nothing, and its shadow is a crisp grey patch. This page takes the same armchair and works on four things that make the difference:

- the colours on the screen, which tone mapping keeps from burning out;
- light from all round, from a soft room the model can reflect;
- a shadow on the real floor, soft at its edge and as dark as the room's light makes it;
- the room's own light, where the browser measures it: on Android, on the browser's own AR.

Everything else, from loading the model to placing it, is as in [A model of your own](model.html), and is not explained again here.

## The soft room, hosted

Three.js makes the light from all round out of a small scene of its own, `RoomEnvironment`: a box of a room with a few bright panels in it, like a photographer's studio. It comes with Three.js's examples, not in `three.module.min.js`, so QUAR's site hosts it as one small file made from the same release (2 KB), and the starter has it as `vendor/RoomEnvironment.min.js`. The import map gives it Three.js's own name for it:

<!-- code: looking-real.html#importmap -->

<!-- code: looking-real.html#import -->

## Colours on the screen

The renderer works out light in linear units, which can be brighter than a screen can show. Without tone mapping, anything brighter than white is cut off at white: a lit armrest burns out to a flat patch. Tone mapping rolls the bright end off gently. Three.js offers several curves; `NeutralToneMapping` was made for showing products as they are, keeping their colours where other curves shift them:

<!-- code: looking-real.html#renderer -->

`toneMappingExposure` makes the whole drawing brighter or darker before the curve. The camera's picture is not tone mapped: on the QUAR engine it is a video under the page's canvas, and on the browser's AR the browser draws it itself. Only the model is.

## Light from all round

A real armchair is lit from everywhere: the ceiling, the walls, the floor. Its varnished wood reflects whatever is bright about it. The hemisphere light of [A model of your own](model.html) gives the first, roughly, and nothing of the second. An environment gives both. `PMREMGenerator` draws the soft room once from every side and blurs it for every roughness, and the scene's `environment` lights and is reflected by every material that takes light (`MeshStandardMaterial`, which glTF's materials become):

<!-- code: looking-real.html#room -->

The soft room is made up: the model reflects a studio, not the room it stands in. Reflecting the real room would take a picture of it all round, which no phone's browser hands a page. A soft, blurred room reflects nothing that could be recognised as wrong. `environmentIntensity` says how strongly it lights the model; the page turns it down once the room's own light is measured (below).

## A soft shadow

The shadow is cast by a light of the page's own, on a floor that draws nothing but shadow (`ShadowMaterial`), as in [A model of your own](model.html). Here the light comes from the model's right and only a little from in front: from behind the person holding the phone, as in [A model of your own](model.html), the shadow falls behind the model, which hides most of it. Three things make it look less drawn on:

- **Its box.** A shadow is worked out in a box round what casts it, as the light sees it (`sun.shadow.camera`), drawn into a picture of 1024 by 1024 pixels. The tighter the box round the model, the more of those pixels fall on the shadow, and the cleaner its edge.
- **Its edge.** `shadow.radius` blurs the shadow's edge over a few of those pixels, as a shadow in a room is soft. Three.js's `PCFShadowMap`, the renderer's default, takes it.
- **No stripes.** A surface can shade itself in stripes where the shadow picture's pixels are coarser than the surface; `normalBias` pushes the test a little off each surface, by a share of the model's size.

The model also takes shadow on itself (`receiveShadow`), so that its arms shade its seat:

<!-- code: looking-real.html#shadow -->

How dark the shadow is (`opacity`) is the share of the floor's light that the model blocks: where light comes mostly from one lamp, a deep shadow; where it comes from all round, as under a grey sky, a faint one. The page's own guess is 0.4.

Where a thing touches the floor, it also blocks the light from all round, whichever way the strongest light comes from: under a chair, between its legs, the floor is darker even under a grey sky. A soft round shade under its footprint does that, drawn once on a canvas and stretched to the model's width and depth:

<!-- code: looking-real.html#contact -->

It is drawn first (`renderOrder` -1) and writes no depth, so that the model is drawn over it, and a hair above the floor the other shadow falls on, so that the two do not flicker through each other. [A splat of your own](splat.html) stands its splat on the same kind of shade, since a splat casts no shadow at all.

## The room's own light

On Android, the browser's own AR (WebXR) can measure the light in the room from the camera's picture: where the strongest light comes from, its colour and strength, and the light from everywhere else. QUAR's AR session asks for it, and hands it to the page as `session.light`, or null where there is none. `session.can.light` says whether the session has it at all. On the QUAR engine (an iPhone) and in the made-up room there is none, and the page keeps its own light.

`session.light` has three parts, in the session's world (Y up):

- `direction`, a unit vector towards the strongest light, or null where none stands out;
- `intensity`, its colour and strength, as red, green and blue in linear units;
- `harmonics`, the light from everywhere else, as 27 numbers: nine spherical harmonics for each of red, green and blue, in the order Three.js's `LightProbe` takes them.

The light from everywhere else goes into a `LightProbe`, which lights everything as the scene's environment does, but from the room. It starts dark, at intensity 0, until there is something to put in it:

<!-- code: looking-real.html#probe -->

Each frame, the page moves its own lights towards the room's, eased by the time since the frame before (`frame.delta`): most of the way in a second, at thirty frames a second or sixty, so that the light does not flicker as the estimate changes:

<!-- code: looking-real.html#estimate -->

What it does, step by step:

1. The probe takes the room's light from all round.
2. The soft room is turned down to three tenths: it stays for the model to reflect, while the probe lights it.
3. The page's own light takes the room's main light's colour and strength. Three.js's own estimated light does the same: the strength is the largest of red, green and blue, at least 1, and the colour is the three over it.
4. It moves to where the room's light comes from, but never lower than 30 degrees above the floor. A shadow from a light near the floor runs off the floor it falls on, and a light from below casts no shadow on a floor at all.
5. The shadow is made as dark as the share of the floor's light that comes straight from the main light, worked out from the light's strength and height and the probe's light on a floor facing up, and kept between 0.1 and 0.7.

The page says which light it uses:

<!-- code: looking-real.html#hint -->

## Growing into its size

On the QUAR engine the world changes size as the tracking learns real distances, and the page grows the armchair back into its real size over 0.8 seconds, as [A model of your own](model.html) does:

<!-- code: looking-real.html#rescale -->

## What it cannot do

- **Nothing of the room hides it.** A chair leg in front of it, a table, the person's hand: the model is drawn over all of them.
- **Its shadow falls on one floor.** It is drawn on a plane at the model's base. It does not climb a wall behind it or fall on a rug's edge, and nothing real casts its shadow on the model.
- **The light estimate is the browser's.** It is ARCore's guess from the camera's picture, which the camera's own exposure has already evened out. How close it comes in a real room has not been measured here, and Safari on an iPhone gives none.

## Try it

In the made-up room (`?tracking=preview`), walk back with S, drag the view down to the floor in front of the table, and Place. Compare it with [A model of your own](model.html)'s armchair: the wood has a sheen, the fabric is lit from the side as well as from above, and the shadow is soft. The made-up room has no light estimate, so the hint says the page's own light is used.

On an Android phone with ARCore, the browser's own AR runs: Place the armchair, then turn on a lamp or step to a window. The light on the armchair and its shadow follow over a second or so. On an iPhone, the QUAR engine runs, and the page's own light is used.

> This page has not yet been tried on a phone, and the light estimate has been tried only with a made-up one in an emulated phone: the emulated phone the site's tests use has none.

<!-- page: looking-real.html -->

Next, a Gaussian splat: a model drawn quite unlike one of triangles, whose light is in its colours.
