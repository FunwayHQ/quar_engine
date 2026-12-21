#!/bin/sh
# The bees' own video (upright, 30 s): its music, its shots in the made-up
# room with the two of QUAR's demos it closes on, the cut put together, and
# its contact sheet.
#
#   sh tests/site/video/make-bees.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# The bees' theme, synthesised in headless Chromium and mastered (music/bees-theme-30s.wav).
node "$here/music/render.mjs" --theme bees
# The bees' shots and QUAR's two, on a faked clock, at 1080 by 2400. The
# life shot notes when its forager passed nearest the camera
# (shots/bees-life.json) and the queen's when she was found
# (shots/bees-queen.json), which the cut reads to put them on 6.2 s and on
# the downbeat at 10 s.
node "$here/shots-room.mjs" bees-open bees-life bees-queen bees-drone bees-out portal rocket
node "$here/render.mjs" bees
node "$here/sheet.mjs" bees
