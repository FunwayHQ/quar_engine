#!/bin/sh
# Icewell's own video (upright, 30 s): its music, its shots in the made-up
# room with the two of QUAR's demos it closes on, the cut put together, and
# its contact sheet.
#
#   sh tests/site/video/make-icewell.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# Icewell's theme, synthesised in headless Chromium and mastered (music/icewell-theme-30s.wav).
node "$here/music/render.mjs" --theme icewell
# The game's shots and QUAR's two, on a faked clock, at 1080 by 2400. The
# strike's shot notes when its fish was struck (shots/ice-strike.json), which
# the cut reads to put the strike on the downbeat at 10 s.
node "$here/shots-room.mjs" ice-cut ice-drop ice-strike ice-reel ice-landed portal rocket
node "$here/render.mjs" icewell
node "$here/sheet.mjs" icewell
