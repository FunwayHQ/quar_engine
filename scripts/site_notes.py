"""Notes on how QUAR works, built from site/notes/ for scripts/build-site.py.

    site/notes/<name>.md          a note: its fields, then its text
    site/tutorials/layout.html    the reading layout, shared with the tutorials

What is written: docs/notes/<name>.html, with `?v=0` references (stamped by
build-site.py).

A note tells how one part of QUAR works and why it is so, as the engine stood
on the day it was last checked against the code. Where it gives a figure, it
says what the figure was measured on: a simulated room with a known answer, a
recording from a phone, or a phone in someone's hand. Its text is the
tutorials' subset of Markdown (scripts/site_tutorials.py) and holds no code
blocks. It has a `## Sources` heading, and the site tests hold that every page
elsewhere it links to is listed there, the project's own repository aside.
Its fields are a comparison's (scripts/site_compare.py), `checked` being the
day what it says was last checked against the code.
"""
import site_found
from site_compare import MONTHS, day, read
from site_tutorials import inline, page_layout, plain, render


def listing(root):
    """The notes: (path, title, description as plain words)."""
    out = []
    for path in sorted((root / "site" / "notes").glob("*.md")):
        fields, _ = read(path)
        out.append((f"notes/{path.stem}.html", plain(fields["title"]), plain(fields["description"])))
    return out


def build(root):
    """Every page the notes make, by path: {path: text}. Raises TutorialError."""
    layout = (root / "site" / "tutorials" / "layout.html").read_text(encoding="utf-8")
    out = {}
    for path in sorted((root / "site" / "notes").glob("*.md")):
        name = path.stem
        fields, body = read(path)
        checked = day(name, fields, "checked")
        content = (
            '<article class="lesson note">'
            '<header class="lesson-head">'
            f'<p class="lesson-place">How it works. Checked against the code on '
            f'<time datetime="{checked.isoformat()}">'
            f"{checked.day} {MONTHS[checked.month - 1]} {checked.year}</time></p>"
            f'<h1>{inline(fields["heading"])}</h1>'
            f'<p class="lesson-lede">{inline(fields["summary"])}</p>'
            "</header>"
            f'<div class="lesson-text">{render(name, body, {}, {})}</div>'
            "</article>"
        )
        found = site_found.technical_tags(
            f"notes/{name}.html",
            plain(fields["title"]),
            plain(fields["heading"]),
            plain(fields["description"]),
            fields["published"],
            fields["checked"],
        )
        out[root / "docs" / "notes" / f"{name}.html"] = page_layout(
            layout, plain(fields["title"]), found, content, tutorials="../tutorials/"
        )
    return out
