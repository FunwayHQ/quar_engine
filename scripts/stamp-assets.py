#!/usr/bin/env python3
"""Stamp the site's references to its scripts, styles and the engine with a version tag.

GitHub Pages lets browsers reuse a file for ten minutes without asking again.
After an update, a visitor can therefore get a new page together with the old
copy of a script or of the engine that it loads, and the two do not fit: a
button that does nothing, or "set_smoothing is not a function".

To rule that out, every reference carries a tag (`quar-demo.js?v=1a2b3c4d`).
The tag is a hash of the files that are referenced, so it changes exactly when
one of them does, and a page can only ever be paired with the files it was
published with.

The pages under examples/ are copies of three of the demos with paths that
work from that folder. They are written out again here from the demos, so
that a copy cannot fall behind the page it was made from.

Run this after rebuilding docs/pkg or changing anything in docs/:

    python3 scripts/stamp-assets.py           # rewrite the copies and the tags
    python3 scripts/stamp-assets.py --check   # exit 1 if they are out of date (CI)
"""
import hashlib
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"

# A reference to a script, a stylesheet or the engine, with its tag.
TAGGED = re.compile(r"(\.(?:js|css|wasm))\?v=[0-9a-f]*")

# The demos that are also kept under examples/.
EXAMPLES = ["basic-tracking.html", "hit-testing.html", "lighting-estimation.html"]


def example_copy(name):
    """The demo `name` as it reads from the examples folder."""
    text = (DOCS / name).read_text(encoding="utf-8")
    note = (
        f"<!-- Same page as docs/{name}, with paths that work from the examples folder. "
        f"Serve the repository root and open /examples/{name} -->"
    )
    text = text.replace('<html lang="en">\n', f'<html lang="en">\n{note}\n', 1)
    # Files of the site, and the way back to the list of demos.
    text = re.sub(r"""(["'])(?:\./)?assets/""", r"\1../docs/assets/", text)
    text = text.replace('href="index.html"', 'href="../docs/index.html"')
    return text


def hashed_files():
    """The files whose content the tag stands for."""
    files = [DOCS / "pkg" / "quar_engine.js", DOCS / "pkg" / "quar_engine_bg.wasm"]
    files += sorted((DOCS / "assets").glob("*.js"))
    files += sorted((DOCS / "assets").glob("*.css"))
    return files


def stamped_files():
    """The files that contain references to stamp."""
    files = sorted(DOCS.glob("*.html"))
    files += sorted((DOCS / "assets").glob("*.js"))
    files += sorted((ROOT / "examples").glob("*.html"))
    return files


def current_tag():
    digest = hashlib.sha256()
    for path in hashed_files():
        data = path.read_bytes()
        if path.suffix in (".js", ".css"):
            # The scripts carry tags themselves; leave those out of the hash,
            # or stamping would change what is being hashed.
            data = TAGGED.sub(lambda m: m.group(1) + "?v=", data.decode("utf-8")).encode("utf-8")
        digest.update(path.name.encode("utf-8"))
        digest.update(data)
    return digest.hexdigest()[:10]


def main():
    check_only = "--check" in sys.argv[1:]
    tag = current_tag()
    stale = []
    references = 0
    copies = {ROOT / "examples" / name: example_copy(name) for name in EXAMPLES}
    for path in stamped_files():
        # An example is whatever its demo says now, not what was last written.
        text = copies[path] if path in copies else path.read_text(encoding="utf-8")
        stamped, count = TAGGED.subn(lambda m: f"{m.group(1)}?v={tag}", text)
        if path in copies:
            text = path.read_text(encoding="utf-8") if path.exists() else ""
        references += count
        if stamped != text:
            stale.append(path.relative_to(ROOT))
            if not check_only:
                path.write_text(stamped, encoding="utf-8")

    if check_only:
        if stale:
            print(f"Version tags or example copies are out of date (expected tag {tag}) in:")
            for path in stale:
                print(f"  {path}")
            print("Run: python3 scripts/stamp-assets.py")
            return 1
        print(f"Version tags are up to date: {tag} ({references} references)")
        return 0

    print(f"Tag {tag}: {references} references, {len(stale)} files updated")
    return 0


if __name__ == "__main__":
    sys.exit(main())
