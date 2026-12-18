QUAR splat
==========

The finished page of QUAR's tutorial on Gaussian splats, with what it
needs. It is a web site of its own: serve it as it is, and open its page in
a browser.

What is in it

  splat.html             a potted plant as a Gaussian splat, stood on the
                         floor at its real size, or a splat of your own
  splat.spz              the plant's splat, and splat.txt, a note on what
                         it was made from (a CC0 model) and how
  quar/                  QUAR's AR session (quar-sdk.js) and engine (pkg/),
                         the engine's worker, their types (.d.ts), and
                         QUAR's licence
  vendor/                Three.js with the one part of its examples Spark
                         needs (Pass.min.js), and World Labs' Spark 2.4.0
                         (spark/), which draws the splat, each with its
                         licence

It is laid out as the QUAR starter is, and every file the two share is the
same file: copy this folder's contents into the starter's folder to have
them all in one. The same goes for the other zips.

Trying the page on this computer

  In a terminal, in this folder:

    python3 -m http.server 8000

  (or `npx serve`, or any server of static files), then open
  http://localhost:8000/splat.html?tracking=preview in Chrome, Edge,
  Firefox or Safari: a made-up room to try it in, at a desk. Walk with
  W, A, S and D, and drag the view to look about.

Trying the page on a phone

  A phone gives the camera and the motion sensors only to a page served
  over HTTPS. Two ways:

  - Put the folder on an HTTPS host. GitHub Pages is free: push the folder
    to a repository, and in its settings choose Pages, then the branch.
  - Android, with Chrome, over a USB cable: on the computer open
    chrome://inspect/#devices, choose "Port forwarding", forward port 8000
    to localhost:8000, then open http://localhost:8000/splat.html on the
    phone.

What runs where

  On an iPhone, and on any phone whose browser has no AR of its own, the
  page runs on the QUAR engine. On an Android phone with Google's ARCore,
  Chrome has AR of its own, and the page runs on that instead.

  A splat of your own (.ply or .spz) is read on the device: nothing is
  uploaded. A first visit downloads about 4.7 MB where the server
  compresses what it sends, 8 MB where it does not: Spark is 2.9 MB (1 MB
  compressed), and the plant's splat 3 MB, compressed already. This page
  has not yet been tried on a phone, and how fast a phone draws a splat
  has not been measured.

The tutorials: https://engine.quar.pro/tutorials/
QUAR: https://github.com/FunwayHQ/quar_engine (MIT licence, quar/LICENSE.txt)
Spark: World Labs', MIT (vendor/spark/2.4.0/LICENSE.txt)
Three.js: MIT (vendor/LICENSE-three.txt)
