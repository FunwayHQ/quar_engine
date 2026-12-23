#!/bin/sh
# Build the engine as the site and the npm package carry it:
#
#   sh scripts/build-engine.sh [folder]        (docs/pkg unless given)
#
# The release build, wasm-pack's own. The compiler writes where each source
# file lay into the WebAssembly (for a panic's message): the paths of the
# machine it was built on, with its user's name in them, which are nobody's
# business. They are cut short here, and a file that still holds one is not
# handed over.
set -e
cd "$(dirname "$0")/.."
out="${1:-docs/pkg}"
cargo_home="${CARGO_HOME:-$HOME/.cargo}"
rustup_home="${RUSTUP_HOME:-$HOME/.rustup}"
# (The later of two that fit a path is the one taken: the home folder first.)
export CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="--remap-path-prefix=$HOME=~ --remap-path-prefix=$cargo_home=cargo --remap-path-prefix=$rustup_home=rustup --remap-path-prefix=$(pwd)=quar"
wasm-pack build --target web --release --out-dir "$out"
# (wasm-pack takes a relative folder against the crate.)
case "$out" in /*) built="$out" ;; *) built="$(pwd)/$out" ;; esac
if LC_ALL=C grep -a -q -F "$HOME" "$built/quar_engine_bg.wasm"; then
  echo "The WebAssembly still holds paths under $HOME: not to be published." >&2
  exit 1
fi
gzip -9 -c "$built/quar_engine_bg.wasm" > "$built/quar_engine_bg.wasm.gz"
if [ "$out" = docs/pkg ]; then
  # What the site serves is committed: with a note of what it was built from,
  # which CI compares with the sources, and without wasm-pack's copy of the
  # README and its .gitignore.
  python3 scripts/engine_sources.py --write
  rm -f docs/pkg/README.md docs/pkg/.gitignore
fi
ls -l "$built/quar_engine_bg.wasm" "$built/quar_engine_bg.wasm.gz"
