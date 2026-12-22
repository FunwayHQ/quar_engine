#!/bin/sh
# Hoverlea's own video (upright, 30 s): its music, its shots in the made-up
# room with the two of QUAR's demos it closes on, the cut put together, and
# its contact sheet.
#
#   sh tests/site/video/make-hoverlea.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# Hoverlea's theme, synthesised in headless Chromium and mastered (music/hoverlea-theme-30s.wav).
node "$here/music/render.mjs" --theme hoverlea
# Hoverlea's shots and QUAR's two, on a faked clock, at 1080 by 2400. The
# aircraft fly by their own physics: the shots note when the flip, the crash
# and the cut motor came, and the cut is lined up by them (hoverleaIns).
node "$here/shots-room.mjs" fly-place fly-sticks fly-flip fly-wall fly-cut portal rocket
node "$here/render.mjs" hoverlea
node "$here/sheet.mjs" hoverlea
