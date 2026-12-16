QUAR sky
========

The finished page of QUAR's tutorial on the sky, with what it needs. It is
a web site of its own: serve it as it is, and open its page in a browser.

What is in it

  sky.html               a night sky over the roofs, with the Moon behind
                         them
  quar/                  QUAR's AR session (quar-sdk.js) and engine (pkg/),
                         the engine's worker, the sky module (quar-sky.js),
                         their types (.d.ts), and QUAR's licence
  vendor/                Three.js, and Google's MediaPipe 0.10.35
                         (mediapipe/), each with its licence
  models/                8th Wall's sky model, a note on where it came from
                         and what was changed in it, and its licence (MIT)

It is laid out as the QUAR starter is, and every file the two share is the
same file: copy this folder's contents into the starter's folder to have
them all in one. The same goes for the faces and hands zip.

Trying the page on this computer

  In a terminal, in this folder:

    python3 -m http.server 8000

  (or `npx serve`, or any server of static files), then open
  http://localhost:8000/sky.html in Chrome, Edge, Firefox or Safari. A
  browser lets a page use the camera on localhost, but a laptop's camera
  seldom sees the sky: the page is for a phone's back camera.

Trying the page on a phone

  A phone gives the camera and the motion sensors only to a page served
  over HTTPS. Two ways:

  - Put the folder on an HTTPS host. GitHub Pages is free: push the folder
    to a repository, and in its settings choose Pages, then the branch.
  - Android, with Chrome, over a USB cable: on the computer open
    chrome://inspect/#devices, choose "Port forwarding", forward port 8000
    to localhost:8000, then open http://localhost:8000/sky.html on the
    phone.

What runs where

  On an iPhone, and on any phone whose browser has no AR of its own, the
  page runs on the QUAR engine. On an Android phone with Google's ARCore,
  Chrome has AR of its own, and the page runs on that instead, where the
  browser grants the page its camera's picture (only some phones do);
  elsewhere it runs on the engine.

  The camera's picture is looked at by MediaPipe, in the page: it goes
  nowhere. A first visit downloads about 16 MB (MediaPipe's WebAssembly,
  11 MB, the sky model, 2.5 MB, and QUAR), or about 6.5 MB where the server
  compresses what it sends. The browser needs WebAssembly with SIMD:
  Safari 16.4, Chrome 91, or later.

  This is MediaPipe 0.10.35, not a later one: from 1.0 on, MediaPipe's
  tasks send Google usage metrics from the visitor's browser, and Google
  asks pages to get their visitors' consent. 0.10.35 sends none.

The tutorials: https://engine.quar.pro/tutorials/
QUAR: https://github.com/FunwayHQ/quar_engine (MIT licence, quar/LICENSE.txt)
MediaPipe: Google's, Apache 2.0 (vendor/mediapipe/0.10.35/LICENSE.txt)
The sky model: 8th Wall's, MIT (models/LICENSE-8thwall.txt)
