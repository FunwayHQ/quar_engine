#!/bin/sh
# The site's splat (docs/assets/models/potted_plant_02-1.spz), made again from
# the start: Poly Haven's "Potted Plant 02" (CC0) fetched and checked, drawn
# from 240 places round it in headless Chromium, trained into a splat by
# Brush on this machine's graphics chip, its strays left out, and written as
# SPZ by Spark. Everything goes to $QUAR_SPLAT_OUT (quar-splat in the
# system's temporary folder unless set); nothing is written into the
# repository. Copy the .spz it names into docs/assets/models/ by hand, and
# write its note (potted_plant_02-1.txt) again from what it printed.
#
#   sh tests/site/splat/make-splat.sh [<folder the model was downloaded into>]
#
# Wants about 4 GB free (Brush's build 2.8 GB, the views 0.2 GB), Rust 1.85
# or later, and the site tests' Playwright (cd tests/site && npm install).
# On a 2019 MacBook Pro (Radeon Pro 5300M): Brush's build half an hour or so,
# the views half a minute, the training about 50 minutes.
#
# Steps can be run alone, in this order:
#   node tests/site/splat/fetch-model.mjs [<folder>]
#   node tests/site/splat/render-views.mjs --count 240 --size 1024 --points 60000
#   sh tests/site/splat/build-brush.sh
#   brush_app <dataset> ... (below)
#   node tests/site/splat/to-spz.mjs <trained.ply> --sh 3 --name potted_plant_02-1
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out="${QUAR_SPLAT_OUT:-${TMPDIR:-/tmp}/quar-splat}"
export QUAR_SPLAT_OUT="$out"
mkdir -p "$out"

node "$here/fetch-model.mjs" "$@"
node "$here/render-views.mjs" --count 240 --size 1024 --points 60000
sh "$here/build-brush.sh"
brush="$out/brush/target/release/brush_app"

# Training: 24,000 steps, splats added until step 12,000 (300,000 at most),
# one view in 20 kept out of training to judge it by, every 4,000 steps.
# Training takes about 45 minutes on the Radeon Pro 5300M and about 1 GB
# of memory. The first run on that Mac froze it 45 minutes in (2026-12-18):
# other apps had taken the rest of the memory and it swapped until the
# watchdog gave up. Quit what you can first, and watch the free memory
# (`memory_pressure`); keep $QUAR_SPLAT_OUT outside /tmp, which a restart
# clears. Brush writes its views of the held-out cameras (eval_<step>/), not
# scores: compare them with the dataset's own pictures of those cameras.
trained="$out/trained"
rm -rf "$trained"
mkdir -p "$trained"
(
  cd "$trained"
  "$brush" "$out/dataset" \
    --total-steps 24000 --growth-stop-iter 12000 --max-splats 300000 \
    --eval-split-every 20 --eval-every 4000 --eval-save-to-disk \
    --export-every 4000 --export-path "$trained"
) > "$trained/log.txt" 2>&1

node "$here/to-spz.mjs" "$trained/export_24000.ply" --sh 3 --name potted_plant_02-1
echo "Copy $out/spz/potted_plant_02-1.spz to docs/assets/models/, and write its note again."
