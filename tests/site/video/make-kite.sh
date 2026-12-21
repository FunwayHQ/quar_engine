#!/bin/sh
# The kite's own video (upright, 30 s): its music, its shots in the park's
# panorama (the made-up room has no sky) with the two of QUAR's demos it
# closes on, the cut put together, and its contact sheet.
#
#   sh tests/site/video/make-kite.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# The kite's theme, synthesised in headless Chromium and mastered (music/kite-theme-30s.wav).
node "$here/music/render.mjs" --theme kite
# The kite's two shots in the park, filmed in real time at 1080 by 2400 and
# slowed (shots-camera.mjs --hd). The flight's shot notes when the kite was
# launched and when it snagged (shots/kite-flight-hd.json), which the cut
# reads to put the launch on 1 s and the snag on the downbeat at 10 s.
node "$here/shots-camera.mjs" --hd kite-flight kite-delta
# QUAR's two, on a faked clock (as for the other games' videos).
node "$here/shots-room.mjs" portal rocket
node "$here/render.mjs" kite
node "$here/sheet.mjs" kite
