#!/bin/sh
# Mogsworth's own video (upright, 30 s): its music with his own voice in it,
# its shots in the made-up room with the one of QUAR's demos it closes on,
# the cut put together, and its contact sheet.
#
#   sh tests/site/video/make-mogsworth.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# Mogsworth's theme, synthesised in headless Chromium and mastered (music/mogsworth-theme-30s.wav).
node "$here/music/render.mjs" --theme mogsworth
# Mogsworth's shots and QUAR's one, on a faked clock, at 1080 by 2400. The
# shots note when the cup went over the edge and when he caught the feather,
# and the cut is lined up by them (mogsworthIns).
node "$here/shots-room.mjs" cat-in cat-stroke cat-cup cat-feather cat-bowl cat-floor portal
node "$here/render.mjs" mogsworth
node "$here/sheet.mjs" mogsworth
