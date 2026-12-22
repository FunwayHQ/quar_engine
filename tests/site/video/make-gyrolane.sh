#!/bin/sh
# Gyrolane's own video (upright, 30 s): its music, its shots in the made-up
# room, the cut put together, and its contact sheet.
#
#   sh tests/site/video/make-gyrolane.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# The robot funk, synthesised in headless Chromium and mastered (music/gyrolane-theme-30s.wav).
node "$here/music/render.mjs" --theme gyrolane
# Its shots, on a faked clock, at 1080 by 2400; they note when things happen, for the cut.
node "$here/shots-room.mjs" gyro-place gyro-lights gyro-loop gyro-cross gyro-roll gyro-tower gyro-fall gyro-sticks gyro-round
node "$here/render.mjs" gyrolane
node "$here/sheet.mjs" gyrolane
