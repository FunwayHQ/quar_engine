#!/bin/sh
# The landing page's reel of the demos, from the README's GIF
# (.github/quar-demos.gif): the same six seconds as a looping MP4 for the
# page's Demos section, about 300 KB where the GIF is 5 MB, and its poster.
# The page loads neither until the Demos section comes into view.
#
#   sh tests/site/video/landing-reel.sh
#
# Writes docs/assets/quar-demos.mp4 and docs/assets/quar-demos.jpg. Make
# them again whenever the GIF changes. Needs ffmpeg with libx264.
set -eu

ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
GIF="$ROOT/.github/quar-demos.gif"
OUT="$ROOT/docs/assets"

# H.264 wants an even height: the GIF is 720 by 403, the reel 720 by 402.
# Twelve frames a second, as the GIF has them; no sound.
ffmpeg -v error -y -i "$GIF" \
  -vf "crop=720:402:0:0,format=yuv420p" \
  -c:v libx264 -preset veryslow -crf 28 -tune animation \
  -movflags +faststart -an \
  "$OUT/quar-demos.mp4"

# The poster: frame 16, the rocket lifting off, the door, the kart race and
# the mini golf, with no cross-fade in it.
ffmpeg -v error -y -i "$GIF" \
  -vf "select=eq(n\,16),crop=720:402:0:0" -frames:v 1 -q:v 6 \
  "$OUT/quar-demos.jpg"

echo "quar-demos.mp4: $(wc -c < "$OUT/quar-demos.mp4") bytes, quar-demos.jpg: $(wc -c < "$OUT/quar-demos.jpg") bytes"
