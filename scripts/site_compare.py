"""Pages that set QUAR beside another engine, built from site/compare/ for scripts/build-site.py.

    site/compare/<name>.md        a comparison: its fields, then its text
    site/tutorials/layout.html    the reading layout, shared with the tutorials

What is written: docs/compare/<name>.html, with `?v=0` references (stamped
by build-site.py).

A comparison is fair, sourced and dated. Everything it says of the other
engine is taken from the pages it lists under its `## Sources` heading, as
they read on the day it was last checked; the site tests hold that every page
elsewhere it links to is listed there. Its text is the tutorials' subset of
Markdown (scripts/site_tutorials.py), tables included, and holds no code.
Its fields:

    title        the page's title: the browser's tab, search results, link previews
    heading      its one h1
    summary      the line under the heading
    description  for search results and link previews (at most 200 characters)
    published    the day it was first published, YYYY-MM-DD
    checked      the day what it says of the other engine was last checked against
                 its sources, YYYY-MM-DD: shown under the heading, and given in its
                 structured data
"""
import datetime

import site_found
from site_tutorials import TutorialError, inline, page_layout, plain, read_front, render

FIELDS = {"title", "heading", "summary", "description", "published", "checked"}
MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]


def day(name, fields, field):
    try:
        return datetime.date.fromisoformat(fields[field])
    except ValueError:
        raise TutorialError(f"{name}.md: `{field}:` should be a day as YYYY-MM-DD, not {fields[field]!r}") from None


def read(path):
    """A comparison's fields and the lines of its text. Raises TutorialError."""
    fields, body = read_front(path)
    missing = sorted(FIELDS - set(fields))
    if missing:
        raise TutorialError(f"{path.name}: no `{missing[0]}:` line")
    unknown = sorted(set(fields) - FIELDS)
    if unknown:
        raise TutorialError(f"{path.name}: unknown field(s) {', '.join(unknown)}")
    if day(path.stem, fields, "checked") < day(path.stem, fields, "published"):
        raise TutorialError(f"{path.name}: checked before it was published")
    if "## Sources" not in body:
        raise TutorialError(f"{path.name}: no `## Sources` heading over the pages what it says is taken from")
    return fields, body


def listing(root):
    """The comparisons: (name, title, description as plain words)."""
    out = []
    for path in sorted((root / "site" / "compare").glob("*.md")):
        fields, _ = read(path)
        out.append((path.stem, plain(fields["title"]), plain(fields["description"])))
    return out


def build(root):
    """Every page the comparisons make, by path: {path: text}. Raises TutorialError."""
    layout = (root / "site" / "tutorials" / "layout.html").read_text(encoding="utf-8")
    out = {}
    for path in sorted((root / "site" / "compare").glob("*.md")):
        name = path.stem
        fields, body = read(path)
        checked = day(name, fields, "checked")
        content = (
            '<article class="lesson compare">'
            '<header class="lesson-head">'
            f'<p class="lesson-place">Checked on <time datetime="{checked.isoformat()}">'
            f"{checked.day} {MONTHS[checked.month - 1]} {checked.year}</time></p>"
            f'<h1>{inline(fields["heading"])}</h1>'
            f'<p class="lesson-lede">{inline(fields["summary"])}</p>'
            "</header>"
            f'<div class="lesson-text">{render(name, body, {}, {})}</div>'
            "</article>"
        )
        found = site_found.comparison_tags(
            f"compare/{name}.html",
            plain(fields["title"]),
            plain(fields["heading"]),
            plain(fields["description"]),
            fields["published"],
            fields["checked"],
        )
        out[root / "docs" / "compare" / f"{name}.html"] = page_layout(
            layout, plain(fields["title"]), found, content, tutorials="../tutorials/"
        )
    return out
