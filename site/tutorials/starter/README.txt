QUAR starter
============

A folder to build AR pages in, with QUAR in it. It is a web site of its
own: serve it as it is, and open its pages in a browser.

What is in it

  index.html             a list of the pages below
  first-page.html ...    the finished page of each tutorial
  quar/                  QUAR: the AR session (quar-sdk.js), the engine
                         (pkg/), the worker that runs the engine off the
                         page's main thread, the location module
                         (quar-geo.js), and the licence
  vendor/                Three.js with its glTF loader, and A-Frame, with
                         their licences
  model.glb              the armchair the model and gestures tutorials
                         load (CC0), and
  model.txt              where it came from
  picture.jpg            the picture the picture tutorial looks for
  qr-code.svg            a QR code for the QR code tutorial
  tests/                 tests of floors-and-tables.html that run without
                         a phone (the tutorial "Testing without a phone")

The tutorials on faces and hands are not in it: their pages, QUAR's face
and hands modules and Google's MediaPipe come in a zip of their own
(quar-faces-and-hands.zip), laid out as this one is.

Trying a page on this computer

  In a terminal, in this folder:

    python3 -m http.server 8000

  (or `npx serve`, or any server of static files), then open
  http://localhost:8000/ in Chrome, Edge, Firefox or Safari.

  A browser lets a page use the camera on localhost. A laptop's camera
  faces you, not the room, so add ?tracking=preview to a page's address to
  try it in a made-up room instead: drag to look round, W A S D to walk.

Testing a page without a phone

  With Node.js 20 or later, in a terminal, in the folder tests/:

    npm install
    npx playwright install chromium
    npx playwright test

  Playwright serves this folder, opens floors-and-tables.html in a
  Chromium the size of a phone, and runs it in the made-up room, on an
  emulated phone's own AR (Meta's IWER) and on QUAR's engine. Copy
  floors-and-tables.spec.mjs to test a page of your own.

Trying a page on a phone

  A phone gives the camera and the motion sensors only to a page served
  over HTTPS. Two ways:

  - Put the folder on an HTTPS host. GitHub Pages is free: push the folder
    to a repository, and in its settings choose Pages, then the branch.
  - Android, with Chrome, over a USB cable: on the computer open
    chrome://inspect/#devices, choose "Port forwarding", forward port 8000
    to localhost:8000, then open http://localhost:8000/ on the phone.

On an iPhone a page runs on the QUAR engine. On an Android phone with
Google's ARCore, Chrome runs it on its own AR, and ?tracking=engine runs it
on the engine instead, to compare the two.

The tutorials: https://engine.quar.pro/tutorials/
QUAR: https://github.com/FunwayHQ/quar_engine (MIT licence, quar/LICENSE.txt)
