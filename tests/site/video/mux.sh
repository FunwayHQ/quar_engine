#!/bin/sh
# Put the music on the two cuts again, without touching their pictures: for
# when the music changes after the video was rendered. render.mjs adds it
# itself when the music is there.
#
#   sh tests/site/video/mux.sh
#
# Reads music/quar-theme-60s.wav and music/quar-theme-30s.wav from the
# outputs folder, and rewrites quar-engine-wide.mp4, quar-engine-wide-master.mov,
# quar-engine-vertical.mp4 and quar-engine-vertical-master.mov there.
set -eu
base="${TMPDIR:-/tmp}"
OUT="${QUAR_VIDEO_OUT:-${base%/}/quar-video}"
for pair in wide:60 vertical:30; do
  cut="${pair%%:*}"
  seconds="${pair##*:}"
  music="$OUT/music/quar-theme-${seconds}s.wav"
  if [ ! -f "$music" ]; then
    echo "no music for the $cut cut ($music): left as it is"
    continue
  fi
  base="$OUT/quar-engine-$cut"
  ffmpeg -v error -y -i "$base.mp4" -i "$music" -map 0:v -map 1:a -c:v copy \
    -c:a aac -b:a 256k -ar 48000 -t "$seconds" -movflags +faststart "$base.muxing.mp4"
  mv "$base.muxing.mp4" "$base.mp4"
  ffmpeg -v error -y -i "$base-master.mov" -i "$music" -map 0:v -map 1:a -c:v copy \
    -c:a pcm_s24le -t "$seconds" "$base-master.muxing.mov"
  mv "$base-master.muxing.mov" "$base-master.mov"
  echo "$cut: music put on $base.mp4 and $base-master.mov"
done
