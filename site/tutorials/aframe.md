---
title: The same in A-Frame
summary: Tutorials 1 and 2 as an A-Frame scene, written in HTML: QUAR's components start the session, follow the aim, outline the surfaces and hold what is placed.
page: aframe.html
---

A-Frame describes a 3D scene in HTML, and many people start with it. QUAR comes with A-Frame components that do what the first two tutorials did in code: run the session in the scene, lay a ring where the middle of the view lands, outline the surfaces found, and hold what is placed. A-Frame draws with Three.js, so everything the session does is the same underneath.

The starter has A-Frame 1.8, in `vendor/aframe.min.js`. Only that version has been tried.

## A-Frame on the page

A-Frame is loaded with a plain script tag, which sets `window.AFRAME`:

<!-- code: aframe.html#head -->

<!-- code: aframe.html#scene-style -->

## Registering QUAR's components

`registerAFrame` registers QUAR's components and takes the session's options, as `ARSession.create` did. It must run before anything is awaited in the page's script: A-Frame starts its scene as soon as the page has loaded, and a component registered after that is too late.

<!-- code: aframe.html#register -->

## The scene

The components are attributes in the scene:

- `quar-ar`, on the scene, makes the session from A-Frame's renderer, scene and camera, and lets A-Frame keep drawing. It frees A-Frame's camera of its mouse and keyboard controls and moves it itself.
- `quar-surfaces` outlines the floors, table tops and walls found.
- `quar-reticle` puts its entity where the middle of the view lands, turned to the surface. With `on: level` it lands only on level surfaces; `upright` is walls only, and `any` (the default) is both.
- `quar-pointer` draws a headset controller's aim, and nothing on a phone.

A-Frame's own button into VR and its question about the motion sensors are switched off, since the session asks for what it needs when Start is tapped:

<!-- code: aframe.html#scene -->

The page gets the session once A-Frame has started the scene. From there it is the same session as in the other tutorials:

<!-- code: aframe.html#session -->

## Coaching and the ring

The ring's component keeps the hit it lies on (`hit`, or `null`), so the page asks it rather than the session:

<!-- code: aframe.html#aim -->

## Placing a box

A box is an `a-box` element, added to the scene. A-Frame takes its turn in degrees. `quar-hold` holds it, as `session.hold` did in tutorial 2:

<!-- code: aframe.html#place -->

`quar-hold` lets go when its entity is removed, so clearing is removing:

<!-- code: aframe.html#clear -->

`quar-hold` also keeps `located`, whether the tracking knows where the box is: `box.components['quar-hold'].located`.

## Try it

In the made-up room (`?tracking=preview`), drag the view down to the table, and Place. On a phone, point at the floor and move the phone slowly from side to side until the ring appears.

The site's tests run A-Frame pages in a desktop browser on the QUAR engine and on an emulated phone and headset, and QUAR's two A-Frame demos (shapes on surfaces, and a toy ship) have been seen working on an iPhone and an Android phone.

<!-- page: aframe.html -->

Next, the last one: the QUAR engine by itself, without the session, and recording a session to report a tracking problem.
