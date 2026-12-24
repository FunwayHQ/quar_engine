QUAR shoes
==========

The finished page of QUAR's tutorial on shoes, with what it needs. It is
a web site of its own: serve it as it is, and open its page in a browser.

What is in it

  shoes.html             a red slipper with a pompom over each shoe, and a
                         ring of light at every step
  quar/                  QUAR's AR session (quar-sdk.js) and engine (pkg/),
                         the engine's worker, the shoes module
                         (quar-shoes.js) and its worker, their types
                         (.d.ts), and QUAR's licence
  vendor/                Three.js, and Google's Objectron, one of
                         MediaPipe's first web packages
                         (mediapipe/objectron/), each with its licence

It is laid out as the QUAR starter is, and every file the two share is the
same file: copy this folder's contents into the starter's folder to have
them all in one. The same goes for the other zips laid out like it.

Trying the page on this computer

  In a terminal, in this folder:

    python3 -m http.server 8000

  (or `npx serve`, or any server of static files), then open
  http://localhost:8000/shoes.html in Chrome, Edge, Firefox or Safari. A
  browser lets a page use the camera on localhost, but a laptop's camera
  seldom sees feet: the page is for a phone's back camera.

Trying the page on a phone

  A phone gives the camera and the motion sensors only to a page served
  over HTTPS. Two ways:

  - Put the folder on an HTTPS host. GitHub Pages is free: push the folder
    to a repository, and in its settings choose Pages, then the branch.
  - Android, with Chrome, over a USB cable: on the computer open
    chrome://inspect/#devices, choose "Port forwarding", forward port 8000
    to localhost:8000, then open http://localhost:8000/shoes.html on the
    phone.

What runs where

  The page runs on the QUAR engine on every phone, Android phones with an AR
  of their own included: the shoes module has been tried only with the
  pictures the engine takes.

  The camera's picture is looked at by Objectron, in the page: it goes
  nowhere. A first visit downloads about 22 MB for it (a runtime in
  WebAssembly, 6.5 MB, and its models, 15 MB), and QUAR. The browser needs
  WebAssembly with SIMD: Safari 16.4, Chrome 91, or later.

  It finds most closed shoes. It does not find bare feet, and fluffy
  slippers seldom.

The tutorials: https://engine.quar.pro/tutorials/
QUAR: https://github.com/FunwayHQ/quar_engine (MIT licence, quar/LICENSE.txt)
Objectron: Google's, Apache 2.0
  (vendor/mediapipe/objectron/0.4.1675468480/LICENSE.txt)
