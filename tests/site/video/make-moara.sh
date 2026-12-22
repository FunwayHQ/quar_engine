#!/bin/sh
# The Red Mill's own video (upright, 30 s): its music, a hora with the mill's
# engine in it, its shots in the made-up room, the cut put together, and its
# contact sheet.
#
#   sh tests/site/video/make-moara.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# The hora, synthesised in headless Chromium and mastered (music/moara-theme-30s.wav).
node "$here/music/render.mjs" --theme moara
# Its shots, on a faked clock, at 1080 by 2400.
node "$here/shots-room.mjs" mill-place mill-slide mill-open mill-floors mill-tap mill-evening mill-real
node "$here/render.mjs" moara
node "$here/sheet.mjs" moara
