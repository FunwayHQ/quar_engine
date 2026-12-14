---
title: Tutorials
summary: AR pages for the browser, one small step at a time: from a cube in the room to things on floors, walls, QR codes and pictures. For web developers who have not made AR before.
order: first-page, floors-and-tables, walls, coaching-and-measuring, qr-code, picture, photos-and-video, aframe, engine
---

Each tutorial ends in a finished page, written for an iPhone and an Android phone alike. You need a phone, a computer with a text editor, and some JavaScript. A little [Three.js](https://threejs.org/) helps, but the tutorials explain what they use of it.

Every piece of code in them is cut from its finished page when the site is built, and the site's tests run each finished page in a made-up room and in an emulated phone. If you copy what a tutorial shows, it is what runs. The finished pages themselves have not yet been tried on a phone; the demos they are made from have, as far as the landing page says.

## The starter

QUAR is not on npm. The starter is a folder with everything in it: QUAR's AR session and engine, Three.js and A-Frame, and the finished page of every tutorial. Your browser puts it together from this site's files when you press the button.

<!-- starter -->

Unpack it anywhere. The first tutorial says how to serve it and open it on a phone.

## In order

<!-- tutorials -->

## What runs where

On an iPhone, and on any phone whose browser has no AR of its own, a page runs on the QUAR engine: it works out how the phone moves from the camera's picture and the motion sensors, in the page. On an Android phone with Google's ARCore, Chrome has AR of its own (WebXR), and the same page runs on that instead. Every tutorial is written once for both.

What has been tried on a phone, and what not yet, is listed on the [landing page](../#status).
