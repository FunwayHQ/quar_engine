---
title: Fast on a slow phone
summary: A meadow of thousands of blades of grass on the floor, drawn fast: one draw for many copies, the wind on the graphics chip, fewer pixels, and a lighter drawing where frames take too long.
page: meadow.html
---

On a recent iPhone almost anything a page draws keeps up. On a phone a few years old, the same page can fall to a few frames a second, and an AR page that stutters feels broken: what is placed seems to lag behind the room. This page puts a meadow on the floor, 3,000 blades of grass and 400 flowers, swaying in the wind, and draws it in a way a slow phone can keep up with.

What it does, in the order this page goes:

- one draw for every copy of a thing, however many (`InstancedMesh`);
- the wind worked out on the graphics chip, not in JavaScript;
- fewer pixels, and no smoothed edges;
- the time frames take, measured;
- a lighter drawing where they take too long, chosen once and remembered on the phone.

Placing, the ring and the start are as in [Floors and tables](floors-and-tables.html), and are not explained again here.

## Why a phone is slow at it

A frame is two kinds of work. The processor tells the graphics chip what to draw: each mesh is a **draw call**, and on a phone each costs time whatever its size. The graphics chip then fills the pixels: the more pixels, and the more work in each, the longer it takes. A meadow made of 3,400 meshes would be 3,400 draw calls, and slow before a single pixel was filled. On a slow phone the processor also runs the tracking: on QUAR's engine, the camera's every frame.

## One blade, drawn many times

Every blade of grass is the same seven points, a tapering strip:

<!-- code: meadow.html#blade -->

and every flower's head is the same eight petals:

<!-- code: meadow.html#flower -->

Three.js's `InstancedMesh` draws one shape many times in one draw call. Each copy gets its own place, turn and size (`setMatrixAt`), and its own colour (`setColorAt`); the shape is sent to the graphics chip once. The whole meadow is three of them: the grass, the flowers' stems (blades again, thinner and taller), and their heads. Three draw calls, whatever the number of blades:

<!-- code: meadow.html#meadow -->

The shapes stay small: a blade is 7 points, a head 17. A large mesh of many points costs memory and upload time once, and its buffers have to fit what the graphics chip handles well: past 65,535 points a mesh needs 32-bit indices, and one laptop's graphics chip this site was built on drew meshes with large buffers wrongly (the beating heart's surface is drawn in pieces of at most 16,384 points for that reason). Copies of a small shape avoid both.

## The wind on the graphics chip

Moving 3,400 copies in JavaScript would mean 3,400 new matrices every frame, sent to the graphics chip every frame. Instead, the material's vertex shader bends every point of every copy itself: the higher it is above the ground, the further it sways, each copy at a phase of its own worked out from where it stands. JavaScript only moves the clock on:

<!-- code: meadow.html#sway -->

`onBeforeCompile` changes Three.js's own shader just before it is compiled: here, the step that places each point (`project_vertex`) places it as the copy stands (`instanceMatrix`) and then bends it. Since it bends the copies and not the meadow, the meadow is always drawn (`frustumCulled = false`): its edge sways past where Three.js would think it ends.

`MeshLambertMaterial` is lit more simply than `MeshStandardMaterial` (no reflections, no roughness), which is all grass needs, and the light is one hemisphere light: no shadows. A shadow means drawing the scene again from the light, every frame.

## Fewer pixels

A phone's screen has two or three pixels to each of the page's (`devicePixelRatio`). Drawing all of them takes up to nine times the work of drawing one, for a difference a thin blade of grass does not show. The renderer draws at most 1.5, and the lighter drawing 1. Smoothed edges (`antialias`) take several samples for each pixel at the edges of things, and a meadow is almost all edges: they are off.

<!-- code: meadow.html#renderer -->

On Android, on the browser's own AR, the browser draws the AR view at a size of its own choosing, and the pixel ratio makes no difference there.

## How long frames take

The session calls `onFrame` before every frame it draws, with its time. The time from one to the next is how long a frame took, and the middle of the last sixty says it better than any one: a single slow frame (the browser tidying its memory) says little.

<!-- code: meadow.html#measure -->

The page shows it in the corner, and, on QUAR's engine, how many of the camera's frames the engine tracked a second (`session.trackingRate`). The two are not the same: on the engine, the page draws at the screen's rate while the engine tracks the camera's frames, about 30 a second, as fast as it can.

<!-- code: meadow.html#show -->

The rest of a frame is kept as small: the wind's clock moved on, where the middle of the view lands, the ring put there, and the page's words changed only when they change. One vector is made once and used again, where `new THREE.Vector3()` in every frame would leave the browser one more object to tidy away each time, and its tidying is a pause, longest on a slow phone:

<!-- code: meadow.html#frame -->

## A lighter drawing, chosen once

Two ways to draw the meadow, full and lighter:

<!-- code: meadow.html#detail -->

Lighter draws only the first 1,000 blades and 150 flowers. Since every copy was scattered at random, the first thousand cover the whole meadow as the 3,000 do, only more thinly. `count` changes how many copies an `InstancedMesh` draws without making anything again:

<!-- code: meadow.html#draw-as -->

The page decides once, after the meadow is placed. From 0.6 to 3.6 seconds after, it notes how long frames take (the first moments are busy with what placing set going); if the middle of them is over 45 ms, fewer than about 22 frames a second, it draws lighter from then on, and remembers it in `localStorage`, so that this phone starts lighter next time:

<!-- code: meadow.html#choose -->

It never goes back by itself: switching back and forth as the frame time crosses a line would make it flicker. The person can choose, with a button, and their choice is kept as well:

<!-- code: meadow.html#switch -->

## The engine off the page's thread

Where QUAR's engine runs in Chrome (on an Android phone without ARCore, on one with it given `?tracking=engine`, and on a computer), it runs in a worker, off the page's main thread, when the page names one:

<!-- code: meadow.html#worker -->

Drawing the meadow then does not hold up the tracking, and the tracking does not hold up the drawing. On a Samsung Galaxy A51, a phone of 2019, the engine took 55 to 58 ms a frame on the page, 8 or 9 of the camera's frames were tracked a second, and the page was so busy that it was handed the gyroscope's readings only 5 or 6 times a second, too seldom to use. In a worker, all 60 readings a second came, and the gyroscope was used. The A51 tracked only 5 of the camera's 9 frames a second in the worker, though: on such a phone everything else on the page has to be light. Safari on an iPhone has the engine on the page, where it takes 3 to 5 ms a frame on the iPhone it was measured on.

## What it costs

On this site's Mac, with Chromium drawing at a phone's size, a frame took 7.6 ms on its Intel graphics chip with the full meadow, 6.9 ms with the lighter one (at fewer pixels), and 7.0 ms with nothing placed, each timed until its pixels could be read back. On a chip like that the meadow costs next to nothing. How long it takes on a slow phone has not been measured: try it, and read the corner.

> This page has not yet been tried on a phone. The 45 ms line and the lighter drawing's numbers are this page's guesses, as they are those of the lungs, the heart and the door to the sea, the demos that choose a lighter drawing the same way. Measure on the slowest phone you mean to support, and move them.

## Try it

In the made-up room (`?tracking=preview`), drag the view down to the floor and Place. The corner shows how long frames take on your computer. Press Lighter and see the difference in the meadow and in the time. To start in full again, press Full detail: the choice is kept.

<!-- page: meadow.html -->

Next, how to test a page like this one without a phone.
