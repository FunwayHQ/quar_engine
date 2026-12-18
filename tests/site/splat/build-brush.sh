#!/bin/sh
# Brush, the splat trainer (Apache 2.0, github.com/ArthurBrussee/brush), built
# from its release's source on this machine: version 0.3.0 has no build for
# an Intel Mac, and its main branch wants a newer Rust than 0.3.0 does.
#
#   sh tests/site/splat/build-brush.sh
#
# Fetches the source of release v0.3.0 (the release's source.tar.gz, checked
# by its SHA-256, which the release also gives), unpacks it
# into its own new folder, and builds brush_app in release with cargo, all
# under $QUAR_SPLAT_OUT/brush (quar-splat in the system's temporary folder
# unless set): about 2.8 GB with cargo's downloads, and half an hour or so on
# a 2019 MacBook Pro. Needs Rust 1.85 or later (built here with 1.91.1).
# The binary is $QUAR_SPLAT_OUT/brush/target/release/brush_app.
set -eu
out="${QUAR_SPLAT_OUT:-${TMPDIR:-/tmp}/quar-splat}"
brush="$out/brush"
tarball="$brush/source.tar.gz"
url="https://github.com/ArthurBrussee/brush/releases/download/v0.3.0/source.tar.gz"
want="55583dc214166158ca80cd1b259233f645432db0378fe2357ae908d6bf2742ee"
mkdir -p "$brush"
free=$(df -k "$brush" | tail -1 | awk '{print $4}')
if [ "$free" -lt 8388608 ]; then
  echo "Fewer than 8 GB free on the disk: not building (Brush takes about 3 GB)." >&2
  exit 1
fi
if [ ! -f "$tarball" ] || [ "$(shasum -a 256 "$tarball" | cut -d' ' -f1)" != "$want" ]; then
  curl -fL -o "$tarball" "$url"
fi
got=$(shasum -a 256 "$tarball" | cut -d' ' -f1)
if [ "$got" != "$want" ]; then
  echo "The source fetched has SHA-256 $got, not $want." >&2
  exit 1
fi
rm -rf "$brush/source"
mkdir "$brush/source"
tar -xzf "$tarball" -C "$brush/source" --strip-components 1
cd "$brush/source"
CARGO_HOME="$brush/cargo-home" CARGO_TARGET_DIR="$brush/target" cargo build --release --locked -p brush-app
echo "Built: $brush/target/release/brush_app"
