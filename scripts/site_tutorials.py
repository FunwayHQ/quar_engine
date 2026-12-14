"""The tutorials, built from site/tutorials/ for scripts/build-site.py.

    site/tutorials/index.md        the index's own words, and the tutorials' order
    site/tutorials/<name>.md       a tutorial's text
    site/tutorials/pages/<file>    its finished page, as a reader writes it
    site/tutorials/layout.html     the reading layout every page of text shares
    site/tutorials/starter/        the starter's own files (its README, its index)

What is written (each with `?v=0` references, stamped by build-site.py):

    docs/tutorials/index.html, docs/tutorials/<name>.html   the texts
    docs/tutorials/try/<file>                               the finished pages with the site's paths
    docs/assets/quar-starter-files.js                       what the starter zip holds

A tutorial's text is a small subset of Markdown: `##` and `###` headings,
paragraphs, `-` and `1.` lists, `>` notes, tables (`| a | b |` lines: a
header, a `|---|---|` line, then rows each named by its first cell), inline
code, `**bold**`, `*emphasis*` and `[links](...)`. Code is never written in
the text: a line
`<!-- code: page.html#name -->` shows the part of a finished page between
the markers `[name]` and `[/name]` (in a `//`, `<!-- -->` or `/* */`
comment of a line of their own; nested parts may overlap), and
`<!-- page: page.html -->` the whole page. The one exception is a shell
command, one line in a ```sh fence. So the code a tutorial shows is always
the code its finished page runs, and the site tests run every finished page.

A finished page is written for the starter's folder: QUAR in ./quar/,
Three.js and A-Frame in ./vendor/. On the site it is served from
docs/tutorials/try/ with those paths turned into the site's own, and in
the starter zip as it is (markers taken out of both).
"""
import html
import json
import pathlib
import re
import zlib

import site_found
from qr_svg import qr_svg

# Where the site is published: the finished pages' addresses in their QR codes.
SITE_URL = "https://funwayhq.github.io/quar_engine/"

# A reader's path, and the site's file it stands for. The starter zip holds
# each of these at the reader's path; a finished page on the site loads the
# site's file instead.
READER_FILES = [
    # reader's path, the site's path (from docs/), whether the site tags it
    ("quar/quar-sdk.js", "assets/quar-sdk.js", True),
    ("quar/quar-sdk.d.ts", "assets/quar-sdk.d.ts", False),
    ("quar/pkg/quar_engine.js", "pkg/quar_engine.js", True),
    ("quar/pkg/quar_engine_bg.wasm", "pkg/quar_engine_bg.wasm", True),
    ("quar/pkg/quar_engine.d.ts", "pkg/quar_engine.d.ts", False),
    ("quar/quar-engine-worker.js", "assets/quar-engine-worker.js", True),
    ("vendor/three.module.min.js", "assets/vendor/three.module.min.js", True),
    ("vendor/LICENSE-three.txt", "assets/vendor/LICENSE-three.txt", False),
    ("vendor/aframe.min.js", "assets/vendor/aframe.min.js", True),
    ("vendor/LICENSE-aframe.txt", "assets/vendor/LICENSE-aframe.txt", False),
    ("picture.jpg", "assets/demo-target.jpg", False),
    ("qr-code.svg", "assets/demo-qr.svg", False),
]

# The longest line of code a tutorial shows: what the text column holds on a
# laptop without scrolling sideways (40rem at 14 px monospace, less padding).
LONGEST_LINE = 70

# A marker line in a finished page: `// [name]`, `<!-- [/name] -->`, `/* [name] */`.
MARKER = re.compile(r"^\s*(?://|<!--|/\*)\s*\[(/?)([a-z0-9-]+)\]\s*(?:-->|\*/)?\s*$")
# A path a finished page names, in quotes: what the starter must hold.
READER_PATH = re.compile(r"""["'](\./[^"'?#\s]+)["']""")
# Inline Markdown: code, links, bold, emphasis.
INLINE = re.compile(r"`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])")


class TutorialError(Exception):
    pass


def escape(text):
    return html.escape(text, quote=False)


def attribute(text):
    return html.escape(text, quote=True)


def inline(text):
    """A line of Markdown text as HTML."""
    out = []
    at = 0
    for m in INLINE.finditer(text):
        out.append(escape(text[at:m.start()]))
        if m.group(1) is not None:
            out.append(f"<code>{escape(m.group(1))}</code>")
        elif m.group(2) is not None:
            out.append(f'<a href="{attribute(m.group(3))}">{inline(m.group(2))}</a>')
        elif m.group(4) is not None:
            out.append(f"<strong>{inline(m.group(4))}</strong>")
        else:
            out.append(f"<em>{inline(m.group(5))}</em>")
        at = m.end()
    out.append(escape(text[at:]))
    return "".join(out)


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def read_front(path):
    """A Markdown file's fields (between `---` lines at the top) and its body's lines."""
    lines = path.read_text(encoding="utf-8").split("\n")
    if not lines or lines[0] != "---":
        raise TutorialError(f"{path.name}: should open with a `---` line, then `name: value` lines, then `---`")
    fields = {}
    for number, line in enumerate(lines[1:], 2):
        if line == "---":
            return fields, lines[number:]
        field = re.fullmatch(r"(\w+): (.+)", line)
        if not field:
            raise TutorialError(f"{path.name}:{number}: expected `name: value`, got {line!r}")
        fields[field.group(1)] = field.group(2)
    raise TutorialError(f"{path.name}: the fields are not closed with a `---` line")


def dedent(lines):
    while lines and not lines[0].strip():
        lines = lines[1:]
    while lines and not lines[-1].strip():
        lines = lines[:-1]
    margin = min((len(line) - len(line.lstrip(" ")) for line in lines if line.strip()), default=0)
    return [line[margin:] for line in lines]


class FinishedPage:
    """A finished page: its text without markers, and its marked parts."""

    def __init__(self, path):
        self.name = path.name
        self.parts = {}
        clean = []
        opened = {}
        for number, line in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
            marker = MARKER.match(line)
            if not marker:
                clean.append(line)
                continue
            closing, name = marker.group(1) == "/", marker.group(2)
            if closing:
                if name not in opened:
                    raise TutorialError(f"pages/{self.name}:{number}: [/{name}] closes nothing")
                self.parts[name] = dedent(clean[opened.pop(name):])
            else:
                if name in opened or name in self.parts:
                    raise TutorialError(f"pages/{self.name}:{number}: a second [{name}]")
                opened[name] = len(clean)
        if opened:
            raise TutorialError(f"pages/{self.name}: [{', '.join(opened)}] not closed")
        self.text = "\n".join(clean)
        self.used = set()
        known = {reader for reader, _, _ in READER_FILES}
        for found in READER_PATH.finditer(self.text):
            if found.group(1)[2:] not in known:
                raise TutorialError(
                    f"pages/{self.name} names {found.group(1)}, which the starter does not hold "
                    f"(add it to READER_FILES in scripts/site_tutorials.py)"
                )

    def part(self, name, where):
        if name not in self.parts:
            raise TutorialError(f"{where}: pages/{self.name} has no part [{name}]")
        for line in self.parts[name]:
            if len(line) > LONGEST_LINE:
                raise TutorialError(
                    f"{where}: a line of pages/{self.name}#{name} is {len(line)} characters, "
                    f"over {LONGEST_LINE}: {line.strip()[:60]}..."
                )
        self.used.add(name)
        return self.parts[name]

    def on_the_site(self):
        """The page as the site serves it, from docs/tutorials/try/: kept out of
        search results (the tutorial is the page to find), with the site's paths."""
        if "<head>\n" not in self.text:
            raise TutorialError(f"pages/{self.name}: no <head> line to mark the page not to be indexed")
        text = self.text.replace("<head>\n", "<head>\n" + site_found.NOT_INDEXED, 1)
        for reader, site, tagged in READER_FILES:
            target = f"../../{site}" + ("?v=0" if tagged else "")
            text = re.sub(rf"""(["'])\./{re.escape(reader)}(["'])""", rf"\g<1>{target}\g<2>", text)
        left = re.search(r"""["']\./(quar|vendor)/""", text)
        if left:
            raise TutorialError(f"pages/{self.name}: a path into ./{left.group(1)}/ the site does not have")
        return text


def plain(text):
    """Text of the Markdown subset as plain words, for a description."""
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return re.sub(r"`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*", lambda m: next(g for g in m.groups() if g), text)


def highlight(code):
    """Code for a <pre>: escaped, with its comments set apart."""
    text = escape(code)
    comment = re.compile(r"(&lt;!--.*?--&gt;)|(/\*.*?\*/)|((?:^|(?<=\s))//[^\n]*)", re.S | re.M)
    return comment.sub(lambda m: f'<span class="note">{m.group(0)}</span>', text)


def code_block(page, lines, label):
    return (
        f'<figure class="cut"><figcaption>{escape(label)}</figcaption>'
        f'<pre class="code" tabindex="0"><code>{highlight(chr(10).join(lines))}</code></pre></figure>'
    )


def table(name, rows):
    """A table as HTML: a header row, a `|---|---|` line, then the rows, each named by its first cell.

    `rows` are (line number, line). An empty header cell (the corner) is a
    plain cell; every other header cell heads its column.
    """
    def cells(line):
        text = line.strip()
        text = text[1:] if text.startswith("|") else text
        text = text[:-1] if text.endswith("|") else text
        return [cell.strip() for cell in text.split("|")]

    where = f"{name}.md, line {rows[0][0]} of the text"
    if len(rows) < 3 or not re.fullmatch(r"\|(\s*:?-{3,}:?\s*\|)+", rows[1][1].strip()):
        raise TutorialError(f"{where}: a table is a header row, a `|---|---|` line, then its rows")
    head = cells(rows[0][1])
    if len(cells(rows[1][1])) != len(head):
        raise TutorialError(f"{where}: the `|---|` line has {len(cells(rows[1][1]))} cells where the header has {len(head)}")
    body = []
    for number, line in rows[2:]:
        row = cells(line)
        if len(row) != len(head):
            raise TutorialError(f"{name}.md, line {number} of the text: {len(row)} cells where the header has {len(head)}")
        if not row[0]:
            raise TutorialError(f"{name}.md, line {number} of the text: a row's first cell names it, and is empty")
        body.append(row)
    header = "".join(f'<th scope="col">{inline(cell)}</th>' if cell else "<td></td>" for cell in head)
    rows_html = "".join(
        f'<tr><th scope="row">{inline(row[0])}</th>' + "".join(f"<td>{inline(cell)}</td>" for cell in row[1:]) + "</tr>"
        for row in body
    )
    return f"<table><thead><tr>{header}</tr></thead><tbody>{rows_html}</tbody></table>"


def render(name, lines, pages, directives):
    """A body of Markdown as HTML. `directives` turns `<!-- name -->` lines into HTML."""
    out = []
    paragraph = []
    items = None  # (kind, [item lines])
    note = None  # [paragraphs of lines]
    rows = None  # a table's [(line number, line)]

    def flush():
        nonlocal paragraph, items, note, rows
        if rows:
            out.append(table(name, rows))
            rows = None
        if paragraph:
            out.append(f"<p>{inline(' '.join(paragraph))}</p>")
            paragraph = []
        if items:
            kind, entries = items
            out.append(f"<{kind}>" + "".join(f"<li>{inline(' '.join(entry))}</li>" for entry in entries) + f"</{kind}>")
            items = None
        if note is not None:
            paras = [" ".join(p) for p in note if p]
            out.append('<aside class="lesson-note">' + "".join(f"<p>{inline(p)}</p>" for p in paras) + "</aside>")
            note = None

    number = 0
    fence = None
    for number, line in enumerate(lines, 1):
        where = f"{name}.md, line {number} of the text"
        if fence is not None:
            if line == "```":
                if len(fence) != 1:
                    raise TutorialError(f"{where}: a shell block holds one command, not {len(fence)} lines")
                out.append(f'<pre class="code shell" tabindex="0"><code>{escape(fence[0])}</code></pre>')
                fence = None
            else:
                fence.append(line)
            continue
        # A table runs while its lines begin with `|`.
        if line.startswith("|"):
            if rows is None:
                flush()
                rows = []
            rows.append((number, line))
            continue
        if rows is not None:
            flush()
        if line.startswith("```"):
            flush()
            if line != "```sh":
                raise TutorialError(f"{where}: code is cut from a finished page (<!-- code: page.html#part -->); only a ```sh command is written in the text")
            fence = []
            continue
        if not line.strip():
            flush()
            continue
        directive = re.fullmatch(r"<!-- (\w+)(?:: (.+?))? -->", line.strip())
        if directive:
            flush()
            kind, value = directive.group(1), directive.group(2)
            if kind == "code":
                cut = re.fullmatch(r"([\w.-]+\.html)#([a-z0-9-]+)", value or "")
                if not cut or cut.group(1) not in pages:
                    raise TutorialError(f"{where}: no finished page for {value!r}")
                page = pages[cut.group(1)]
                out.append(code_block(page, page.part(cut.group(2), where), page.name))
            elif kind == "page":
                if value not in pages:
                    raise TutorialError(f"{where}: no finished page {value!r}")
                page = pages[value]
                page.used.add("*")
                out.append(
                    f'<details class="whole-page"><summary>The whole page, <code>{escape(page.name)}</code></summary>'
                    f'<pre class="code" tabindex="0"><code>{highlight(page.text.strip())}</code></pre></details>'
                )
            elif kind in directives:
                out.append(directives[kind](value))
            else:
                raise TutorialError(f"{where}: unknown <!-- {kind} -->")
            continue
        heading = re.fullmatch(r"(#{2,3}) (.+)", line)
        if heading:
            flush()
            level = len(heading.group(1))
            out.append(f'<h{level} id="{slug(heading.group(2))}">{inline(heading.group(2))}</h{level}>')
            continue
        if line.startswith("#"):
            raise TutorialError(f"{where}: only ## and ### headings (the title is the page's one h1)")
        if line.startswith("> ") or line == ">":
            if items or paragraph:
                flush()
            if note is None:
                note = [[]]
            text = line[2:] if line.startswith("> ") else ""
            if text:
                note[-1].append(text)
            elif note[-1]:
                note.append([])
            continue
        if note is not None:
            flush()
        listed = re.fullmatch(r"(- |\d+\. )(.+)", line)
        if listed:
            kind = "ul" if listed.group(1) == "- " else "ol"
            if paragraph:
                flush()
            if items and items[0] != kind:
                flush()
            if not items:
                items = (kind, [])
            items[1].append([listed.group(2)])
            continue
        if items and line.startswith("  "):
            items[1][-1].append(line.strip())
            continue
        if items:
            flush()
        paragraph.append(line.strip())
    if fence is not None:
        raise TutorialError(f"{name}.md: a ```sh block is not closed")
    flush()
    return "\n".join(out)


def page_layout(layout, title, found, content, scripts="", tutorials="./"):
    """The reading layout filled in. `tutorials`: the tutorials' index, from the page's folder."""
    parts = {"title": escape(title), "found": found, "content": content, "scripts": scripts, "tutorials": tutorials}
    return re.sub(r"\{\{(\w+)\}\}", lambda m: parts[m.group(1)], layout)


def try_panel(tutorial, page):
    """The finished page, to open: a QR code of its address for a phone, and links."""
    address = f"{SITE_URL}tutorials/try/{page}"
    shown = address.split("://", 1)[1]
    code = qr_svg(address, f"QR code of the finished page's address, {shown}")
    preview = ""
    if tutorial.get("preview", "yes") == "yes":
        preview = (
            f'<p class="try-room try-far">No phone to hand? <a href="try/{attribute(page)}?tracking=preview">'
            f"Try it in a made-up room</a> on this computer.</p>"
        )
    # On a computer (a mouse, `.try-far`): the code for a phone to read, the
    # made-up room, and the address. On a phone: the page, to open.
    return (
        '<aside class="try" aria-labelledby="try-title">'
        f'<div class="try-code try-far">{code}<span class="viewfinder" aria-hidden="true"><i></i><i></i><i></i><i></i></span></div>'
        '<div class="try-text">'
        '<h2 class="try-title" id="try-title">The finished page</h2>'
        "<p class=\"try-far\">Point your phone's camera at the code to open the page there.</p>"
        f'<p><a class="btn btn-primary" href="try/{attribute(page)}">Open the finished page</a></p>'
        f"{preview}"
        f'<p class="try-address try-far">{escape(shown)}</p>'
        "</div></aside>"
    )


STARTER_PANEL = """<div class="starter">
<p><button class="btn btn-primary" type="button" id="starter-btn" disabled>Download the starter</button></p>
<p class="starter-status" id="starter-status" role="status" aria-live="polite">A zip of about {size}, put together in your browser from this site's own files.</p>
</div>"""

STARTER_SCRIPT = '  <script type="module" src="../assets/quar-starter.js?v=0"></script>\n'


def listing(root):
    """The tutorials in order: (name, title, summary as plain words)."""
    source = root / "site" / "tutorials"
    index_fields, _ = read_front(source / "index.md")
    out = []
    for name in (part.strip() for part in index_fields.get("order", "").split(",")):
        fields, _ = read_front(source / f"{name}.md")
        out.append((name, plain(fields["title"]), plain(fields["summary"])))
    return out


def build(root):
    """Every file the tutorials make, by path: {path: text}. Raises TutorialError."""
    source = root / "site" / "tutorials"
    docs = root / "docs"
    layout = (source / "layout.html").read_text(encoding="utf-8")
    index_fields, index_body = read_front(source / "index.md")
    for field in ("title", "summary", "order"):
        if field not in index_fields:
            raise TutorialError(f"index.md: no `{field}:` line")
    order = [name.strip() for name in index_fields["order"].split(",")]
    texts = sorted(path.stem for path in source.glob("*.md") if path.stem != "index")
    if sorted(order) != texts:
        raise TutorialError(
            f"index.md's order ({', '.join(order)}) should name each tutorial once: {', '.join(texts)}"
        )
    pages = {path.name: FinishedPage(path) for path in sorted((source / "pages").glob("*.html"))}

    tutorials = []
    for number, name in enumerate(order, 1):
        fields, body = read_front(source / f"{name}.md")
        for field in ("title", "summary", "page"):
            if field not in fields:
                raise TutorialError(f"{name}.md: no `{field}:` line")
        unknown = set(fields) - {"title", "summary", "page", "preview"}
        if unknown:
            raise TutorialError(f"{name}.md: unknown field(s) {', '.join(sorted(unknown))}")
        if fields["page"] not in pages:
            raise TutorialError(f"{name}.md: no finished page pages/{fields['page']}")
        tutorials.append({"name": name, "number": number, "fields": fields, "body": body})

    out = {}
    starter_used = False
    starter_module, starter_size = starter_files(root, source, tutorials, pages)
    panel = STARTER_PANEL.replace("{size}", starter_size)

    def tutorial_list(_):
        rows = "".join(
            f'<li><a class="lesson-row" href="{t["name"]}.html">'
            f'<span class="lesson-row-title">{inline(t["fields"]["title"])}</span>'
            f'<span class="lesson-row-about">{inline(t["fields"]["summary"])}</span></a></li>'
            for t in tutorials
        )
        return f'<ol class="lesson-list">{rows}</ol>'

    def starter(_):
        nonlocal starter_used
        starter_used = True
        return panel

    directives = {"tutorials": tutorial_list, "starter": starter}

    for t in tutorials:
        fields = t["fields"]
        starter_used = False
        body = render(t["name"], t["body"], pages, {"starter": starter})
        neighbours = []
        if t["number"] > 1:
            before = tutorials[t["number"] - 2]
            neighbours.append(
                f'<a class="lesson-step-link before" href="{before["name"]}.html" rel="prev">'
                f'<span>Before</span>{inline(before["fields"]["title"])}</a>'
            )
        if t["number"] < len(tutorials):
            after = tutorials[t["number"]]
            neighbours.append(
                f'<a class="lesson-step-link after" href="{after["name"]}.html" rel="next">'
                f'<span>Next</span>{inline(after["fields"]["title"])}</a>'
            )
        content = (
            '<article class="lesson">'
            '<header class="lesson-head">'
            f'<p class="lesson-place"><a href="./">Tutorials</a>, {t["number"]} of {len(tutorials)}</p>'
            f'<h1>{inline(fields["title"])}</h1>'
            f'<p class="lesson-lede">{inline(fields["summary"])}</p>'
            "</header>"
            f'{try_panel(fields, fields["page"])}'
            f'<div class="lesson-text">{body}</div>'
            f'<nav class="lesson-steps" aria-label="Tutorials before and after">{"".join(neighbours)}</nav>'
            "</article>"
        )
        title = f"{fields['title']}: QUAR tutorials"
        found = site_found.tutorial_tags(
            f"{t['name']}.html", title, plain(fields["title"]), plain(fields["summary"]), t["number"]
        )
        out[docs / "tutorials" / f"{t['name']}.html"] = page_layout(
            layout, title, found, content,
            STARTER_SCRIPT if starter_used else "",
        )

    starter_used = False
    body = render("index", index_body, pages, directives)
    content = (
        '<article class="lesson index">'
        '<header class="lesson-head">'
        f'<h1>{inline(index_fields["title"])}</h1>'
        f'<p class="lesson-lede">{inline(index_fields["summary"])}</p>'
        "</header>"
        f'<div class="lesson-text">{body}</div>'
        "</article>"
    )
    title = "QUAR tutorials: AR pages in the browser, step by step"
    found = site_found.tutorials_index_tags(
        title, plain(index_fields["summary"]),
        [(f"{t['name']}.html", plain(t["fields"]["title"])) for t in tutorials],
    )
    out[docs / "tutorials" / "index.html"] = page_layout(
        layout, title, found, content,
        STARTER_SCRIPT if starter_used else "",
    )
    if not starter_used:
        raise TutorialError("index.md: no <!-- starter --> for the starter's download")

    for page in pages.values():
        if not page.used:
            raise TutorialError(f"pages/{page.name} is shown by no tutorial")
        out[docs / "tutorials" / "try" / page.name] = page.on_the_site()

    out[docs / "assets" / "quar-starter-files.js"] = starter_module
    return out


def zipped_size(contents):
    """About how large a zip of `contents` ({path: bytes}) comes out, each file deflated as a browser does."""
    total = 22
    for path, data in contents.items():
        name = len(f"quar-starter/{path}".encode("utf-8"))
        packed = len(zlib.compress(data, 6)) - 6  # raw deflate: no zlib header or check
        total += 30 + 46 + 2 * name + min(packed, len(data))
    return f"{total / 1e6:.1f} MB"


def starter_files(root, source, tutorials, pages):
    """The module that lists what the starter zip holds (texts in it, other files by their
    address on the site), and about how large the zip comes out."""
    worker = re.search(r"const WORKER = `(.*?)`;", (root / "plugins" / "quar" / "skills" / "ar-pages" / "scripts" / "get-quar.mjs").read_text(encoding="utf-8"), re.S)
    if not worker:
        raise TutorialError("get-quar.mjs: no `const WORKER = `...`;` to take the starter's worker from")
    worker_text = worker.group(1).replace("\\`", "`")
    index = (source / "starter" / "index.html").read_text(encoding="utf-8")
    rows = "\n".join(
        f'      <li><a href="{attribute(t["fields"]["page"])}">{escape(t["fields"]["title"])}</a></li>'
        for t in tutorials
    )
    index = index.replace("{{pages}}", rows)
    files = [{"path": "index.html", "text": index}]
    files += [{"path": t["fields"]["page"], "text": pages[t["fields"]["page"]].text} for t in tutorials]
    files.append({"path": "README.txt", "text": (source / "starter" / "README.txt").read_text(encoding="utf-8")})
    files.append({"path": "quar/LICENSE.txt", "text": (root / "LICENSE").read_text(encoding="utf-8")})
    files.append({"path": "quar/quar-engine-worker.js", "text": worker_text})
    for reader, site, tagged in READER_FILES:
        if reader == "quar/quar-engine-worker.js":
            continue  # written above: the site's worker is laid out for the site's folders
        files.append({"path": reader, "url": f"../{site}" + ("?v=0" if tagged else "")})
    contents = {}
    for file in files:
        if "text" in file:
            contents[file["path"]] = file["text"].encode("utf-8")
        else:
            site = file["url"].split("?")[0].removeprefix("../")
            contents[file["path"]] = (root / "docs" / site).read_bytes()
    data = json.dumps(files, indent=1, ensure_ascii=False)
    module = (
        "// Written by scripts/build-site.py from site/tutorials/: what the QUAR starter\n"
        "// zip holds. A file with `text` is put in as it is; one with `url` is fetched\n"
        "// from the site (relative to this module). Do not edit: run the script.\n"
        f"export const STARTER_FILES = {data};\n"
    )
    return module, zipped_size(contents)
