QUAR faces and hands
====================

The finished pages of QUAR's tutorials on faces and hands, with what they
need. It is a web site of its own: serve it as it is, and open its pages
in a browser.

What is in it

  faces.html             glasses and a red nose on a face
  hands.html             a light on a fingertip, and a moon that goes round it
  quar/                  QUAR's face module (quar-face.js) and hands module
                         (quar-hands.js), their types (.d.ts), and QUAR's
                         licence
  vendor/                Three.js, and Google's MediaPipe 0.10.35
                         (mediapipe/), each with its licence
  models/                MediaPipe's face and hand models, a note on where
                         each came from and what it is for, and their
                         licence (Apache 2.0)

It is laid out as the QUAR starter is, and every file the two share is the
same file: copy this folder's contents into the starter's folder to have
them all in one.

Trying a page on this computer

  In a terminal, in this folder:

    python3 -m http.server 8000

  (or `npx serve`, or any server of static files), then open
  http://localhost:8000/faces.html or http://localhost:8000/hands.html in
  Chrome, Edge, Firefox or Safari. A browser lets a page use the camera on
  localhost. A laptop's camera looks at you, as a phone's front camera
  does, and both pages use that camera.

Trying a page on a phone

  A phone gives the camera only to a page served over HTTPS. Two ways:

  - Put the folder on an HTTPS host. GitHub Pages is free: push the folder
    to a repository, and in its settings choose Pages, then the branch.
  - Android, with Chrome, over a USB cable: on the computer open
    chrome://inspect/#devices, choose "Port forwarding", forward port 8000
    to localhost:8000, then open http://localhost:8000/faces.html on the
    phone.

What runs where

  The camera's picture is looked at by MediaPipe, in the page: it goes
  nowhere. A first visit downloads about 15 MB for faces and 19 MB for
  hands (MediaPipe's WebAssembly, 11 MB, and a model), or about a third of
  the WebAssembly where the server compresses it. The browser needs
  WebAssembly with SIMD: Safari 16.4, Chrome 91, or later.

  This is MediaPipe 0.10.35, not a later one: from 1.0 on, MediaPipe's
  tasks send Google usage metrics from the visitor's browser, and Google
  asks pages to get their visitors' consent. 0.10.35 sends none.

  The models' makers say what they are for: AR entertainment, not telling
  who anyone is (see the notes in models/).

The tutorials: https://engine.quar.pro/tutorials/
QUAR: https://github.com/FunwayHQ/quar_engine (MIT licence, quar/LICENSE.txt)
MediaPipe: Google's, Apache 2.0 (vendor/mediapipe/0.10.35/LICENSE.txt)
