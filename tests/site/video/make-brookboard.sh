#!/bin/sh
# Brookboard's own video (upright, 30 s): its music, its shots in the made-up
# room with the two of QUAR's demos it closes on, the cut put together, and
# its contact sheet.
#
#   sh tests/site/video/make-brookboard.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# Brookboard's theme, synthesised in headless Chromium and mastered (music/brookboard-theme-30s.wav).
node "$here/music/render.mjs" --theme brookboard
# Brookboard's shots and QUAR's two, on a faked clock, at 1080 by 2400. The
# play shot says when the glass was at its mark (6 s, the downbeat at 10 s)
# and the gate shot when its gate opened (2 s, the downbeat at 14 s).
node "$here/shots-room.mjs" brook-place brook-play brook-gate brook-green portal rocket
node "$here/render.mjs" brookboard
node "$here/sheet.mjs" brookboard
