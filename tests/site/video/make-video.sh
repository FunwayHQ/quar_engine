#!/bin/sh
# The whole video from the site as it stands: every shot filmed, then both
# cuts put together with the music, then a contact sheet of each.
#
#   sh tests/site/video/make-video.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits while a Playwright test run is going.
# One shot again: node tests/site/video/shots-room.mjs railway (or
# shots-camera.mjs qr, shots-camera.mjs --hd qr, shot-engine.mjs), then
# render.mjs and sheet.mjs.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# The music, synthesised in headless Chromium and mastered (music/quar-theme-60s.wav and -30s.wav).
node "$here/music/render.mjs"
# The made-up room's shots, on a faked clock, at 1080 by 2400.
node "$here/shots-room.mjs"
# The simulated cameras' shots, in real time: at 432 by 960 for the wide
# cut's drawn phone, and at 1080 by 2400 (slowed and put back together) for
# the vertical cut's full frame.
node "$here/shots-camera.mjs"
node "$here/shots-camera.mjs" --hd qr sky watch
# The landing page's live engine, frame by frame.
node "$here/shot-engine.mjs"
node "$here/render.mjs" wide vertical
node "$here/sheet.mjs" wide vertical
