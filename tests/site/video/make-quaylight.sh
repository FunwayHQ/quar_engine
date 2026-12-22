#!/bin/sh
# Quaylight's own video (upright, 30 s): its music, a waltz,
# its shots in the made-up room with the one of QUAR's demos it closes on,
# the cut put together, and its contact sheet.
#
#   sh tests/site/video/make-quaylight.sh
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each script waits
# while a Playwright test run is going.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
# Quaylight's waltz, synthesised in headless Chromium and mastered (music/quaylight-theme-30s.wav).
node "$here/music/render.mjs" --theme quaylight
# Quaylight's shots and QUAR's one, on a faked clock, at 1080 by 2400. The
# bridge's shot notes when its leaves began to rise, and the cut is lined up
# by it (quayIns).
node "$here/shots-room.mjs" quay-place quay-life quay-flood quay-bridge quay-ship quay-helm quay-night portal
node "$here/render.mjs" quaylight
node "$here/sheet.mjs" quaylight
