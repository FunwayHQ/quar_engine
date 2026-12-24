---
title: Tutorials
summary: AR pages for the browser, a step at a time, in JavaScript, A-Frame or React: your own 3D model, a splat, things on floors, walls, codes, pictures, faces, hands, shoes, the sky. For anyone new to AR.
order: first-page, floors-and-tables, model, gestures, looking-real, splat, walls, coaching-and-measuring, coaching-of-your-own, portal, golf, qr-code, picture, places, photos-and-video, fast, testing, faces, hands, sky, shoes, aframe, react, game, engine, with-claude, with-codex
---

Each tutorial ends in a finished page, written for an iPhone and an Android phone alike. You need a phone, a computer with a text editor, and some JavaScript. A little [Three.js](https://threejs.org/) helps, but the tutorials explain what they use of it.

Every piece of code in them is cut from its finished page when the site is built, and the site's tests run each finished page: in a made-up room and in an emulated phone, before a drawn face or drawn hands, or in a park's panorama (the shoes' page only as far as asking for shoes: no test shows it any). If you copy what a tutorial shows, it is what runs. The finished pages themselves have not yet been tried on a phone; the demos they are made from have, as far as the landing page says.

## The starter

QUAR is not on npm. The starter is a folder with everything in it: QUAR's AR session and engine, Three.js and A-Frame, and the finished pages, but for those on faces, hands, the sky, shoes, splats and React, whose files are downloaded from their own tutorials. Your browser puts it together from this site's files when you press the button.

<!-- starter -->

Unpack it anywhere. The first tutorial says how to serve it and open it on a phone.

Faces and hands come in a zip of their own, laid out as the starter is: their two finished pages, QUAR's face and hands modules, Google's MediaPipe and its models of a face and a hand, and Three.js. MediaPipe and the models make it larger than the starter.

<!-- starter: faces-and-hands -->

The sky comes in a zip of its own as well, laid out the same way: its finished page, QUAR's AR session and engine, the sky module, MediaPipe and 8th Wall's sky model, and Three.js.

<!-- starter: sky -->

Shoes come in a fourth, laid out the same way: the finished page of [A slipper over your shoe](shoes.html), QUAR's AR session and engine, the shoes module, Google's Objectron, which finds shoes in a picture, and Three.js.

<!-- starter: shoes -->

Splats come in a fifth, laid out the same way: the finished page of [A splat of your own](splat.html), QUAR's AR session and engine, World Labs' Spark, which draws splats, the tutorial's splat, and Three.js.

<!-- starter: splat -->

For React, the sixth is a project of its own: the Vite project of [Sticky notes in React](react.html), with QUAR's npm package as a folder in it, which the project installs from there until QUAR is on npm. Run `npm install` in it.

<!-- starter: react -->

The game tutorial, [A game on your table](game.html), is a Vite project as well, laid out the same way.

<!-- starter: game -->

To have an AI assistant write a page for you, QUAR has a skill for them: [Build AR pages with Claude](with-claude.html), and [with Codex and ChatGPT](with-codex.html).

## In order

<!-- tutorials -->

## What runs where

On an iPhone, and on any phone whose browser has no AR of its own, a page runs on the QUAR engine: it works out how the phone moves from the camera's picture and the motion sensors, in the page. On an Android phone with Google's ARCore, Chrome has AR of its own (WebXR), and the same page runs on that instead. Every tutorial is written once for both.

The tutorials on faces and hands use neither: they look at the front camera's picture with MediaPipe, in the page, on any phone and on a laptop. The sky tutorial uses both: the back camera through QUAR's session, and MediaPipe to find the sky in its picture. The shoes tutorial uses the engine on every phone, since the shoes module has been tried only with the pictures the engine takes.

What has been tried on a phone, and what not yet, is listed on the [landing page](../#status).
