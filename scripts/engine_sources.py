#!/usr/bin/env python3
"""What the engine the site serves was built from.

    python3 scripts/engine_sources.py            # the hash of the sources, as they stand
    python3 scripts/engine_sources.py --write    # ... written into docs/pkg (scripts/build-engine.sh does)

The WebAssembly in docs/pkg is committed, and a build on another machine is
not the same to the byte, so it cannot be compared with a fresh one. Instead
the build notes a hash of what it was built from, and
`scripts/build-site.py --check` (in CI) compares that with the sources
committed beside it: an engine changed in src/ and not built again for the
site is found out.
"""
import hashlib
import pathlib
import sys

REPO = pathlib.Path(__file__).resolve().parent.parent
NOTE = REPO / "docs" / "pkg" / "BUILT_FROM.txt"


def sources_hash():
    """The hash of everything the engine is compiled from."""
    digest = hashlib.sha256()
    files = [REPO / "Cargo.toml", REPO / "Cargo.lock", REPO / ".cargo" / "config.toml"]
    files += sorted((REPO / "src").rglob("*.rs"))
    for file in files:
        digest.update(file.relative_to(REPO).as_posix().encode())
        digest.update(b"\0")
        digest.update(file.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()


def problem():
    """What is wrong with the engine in docs/pkg, in words, or None."""
    noted = NOTE.read_text().split()[-1] if NOTE.exists() else None
    if noted == sources_hash():
        return None
    return "docs/pkg was not built from src/ as it stands: run scripts/build-engine.sh"


if __name__ == "__main__":
    if "--write" in sys.argv[1:]:
        NOTE.write_text(f"Built by scripts/build-engine.sh from src/, Cargo.toml and Cargo.lock with this hash:\n{sources_hash()}\n")
    else:
        print(sources_hash())
