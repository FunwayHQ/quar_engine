"""The tutorials, built from site/tutorials/ for scripts/build-site.py.

    site/tutorials/index.md        the index's own words, and the tutorials' order
    site/tutorials/<name>.md       a tutorial's text
    site/tutorials/pages/<file>    its finished page, as a reader writes it
    site/tutorials/pages/tests/    the starter's tests of a finished page, which
                                   the testing tutorial shows and the starter holds
    site/tutorials/projects/<name>/  a tutorial's project of its own (React, built
                                   by Vite): its files, cut from as a page is
    site/tutorials/layout.html     the reading layout every page of text shares
    site/tutorials/starter/        the zips' own files (their READMEs, the starter's index)

What is written (each with `?v=0` references, stamped by build-site.py):

    docs/tutorials/index.html, docs/tutorials/<name>.html   the texts
    docs/tutorials/try/<file>                               the finished pages with the site's paths
    docs/assets/quar-starter-files.js                       what the zips hold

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
its zip as it is (markers taken out of both).

There are eight zips (DOWNLOADS), all put together in the reader's browser
by docs/assets/quar-starter.js: the starter; faces and hands, whose
MediaPipe and models (23 MB) the other tutorials do not need; the sky,
with MediaPipe again, the sky model, and QUAR's session and engine;
shoes, with QUAR's session and engine and Google's Objectron (22 MB);
splats, with QUAR's session and engine, World Labs' Spark and the
tutorial's splat; the React tutorial's project and the game's; and QUAR's
skill for AI assistants. A tutorial says which holds its page
(`download:`, the starter unless given), and `<!-- starter -->` or
`<!-- starter: <name> -->` offers one. The first five are laid out alike:
a file two hold is at the same path, the same bytes, so any can be
unpacked over another.

A project (site/tutorials/projects/<name>/, `project: <name>` in its
tutorial) is a folder a reader builds: the React tutorial's is a Vite
project. Its files are cut from by `<!-- code: <name>/src/App.tsx#part -->`,
and its zip holds them as they are (markers taken out) with QUAR's npm
package as a folder beside them, `quar-engine/`, which the project installs
from there (QUAR is not on npm yet). On the site its finished page,
`try/<name>.html`, is its index.html with its entry, `/src/main.tsx`,
turned into the script that sdk/build-react-demos.mjs builds from the same
sources (docs/assets/quar-tutorial-<name>.js), with the site's own Three.js
and QUAR given by an import map.
"""
import html
import json
import pathlib
import re
import zlib

import site_found
from qr_svg import qr_svg

# Where the site is published: the finished pages' addresses in their QR codes.
SITE_URL = "https://engine.quar.pro/"

# The zips a reader can download, by name: the folder each unpacks into,
# its README (a name of its own, so that one can be unpacked over the
# other), the variable that lists it in quar-starter-files.js, and its
# button. The starter's index lists the starter's pages.
DOWNLOADS = {
    "starter": {
        "folder": "quar-starter",
        "readme": "README.txt",
        "export": "STARTER_FILES",
        "button": "Download the starter",
        "says": "A zip of about {size}, put together in your browser from this site's own files.",
    },
    "faces-and-hands": {
        "folder": "quar-faces-and-hands",
        "readme": "README-faces-and-hands.txt",
        "export": "FACES_AND_HANDS_FILES",
        "button": "Download faces and hands",
        "says": "A zip of about {size}, put together in your browser from this site's own files.",
    },
    "sky": {
        "folder": "quar-sky",
        "readme": "README-sky.txt",
        "export": "SKY_FILES",
        "button": "Download the sky",
        "says": "A zip of about {size}, put together in your browser from this site's own files.",
    },
    "shoes": {
        "folder": "quar-shoes",
        "readme": "README-shoes.txt",
        "export": "SHOES_FILES",
        "button": "Download the shoes",
        "says": "A zip of about {size}, put together in your browser from this site's own files.",
    },
    "splat": {
        "folder": "quar-splat",
        "readme": "README-splat.txt",
        "export": "SPLAT_FILES",
        "button": "Download the splat",
        "says": "A zip of about {size}, put together in your browser from this site's own files.",
    },
    # A project of its own, not laid out as the others: its README is the
    # project's (README.md in the zip, README-react.md in starter/).
    "react": {
        "folder": "quar-sticky-notes",
        "readme": "README.md",
        "readme_from": "README-react.md",
        "export": "REACT_FILES",
        "button": "Download the React project",
        "says": "A zip of about {size}, put together in your browser from this site's own files. Then npm install.",
    },
    # The game tutorial's project, laid out as the React one.
    "game": {
        "folder": "quar-table-game",
        "readme": "README.md",
        "readme_from": "README-game.md",
        "export": "GAME_FILES",
        "button": "Download the game's project",
        "says": "A zip of about {size}, put together in your browser from this site's own files. Then npm install.",
    },
    # QUAR's skill for AI assistants, the folder as the plugin in the
    # repository has it (plugins/quar/skills/ar-pages), for the Claude app
    # and ChatGPT, which take a skill as a zip with its folder at the root.
    "skill": {
        "folder": "ar-pages",
        "readme": "SKILL.md",
        "export": "SKILL_FILES",
        "button": "Download the skill",
        "says": "A zip of about {size}: the skill as QUAR's plugin for Claude Code has it, to upload as it is.",
        "skill": True,
    },
}
STARTER = ("starter",)
FACES_AND_HANDS = ("faces-and-hands",)
SKY = ("sky",)
SHOES = ("shoes",)
SPLAT = ("splat",)
# The projects: Vite projects with QUAR's npm package as a folder.
REACT = ("react", "game")
# The skill's own folder, and the pages of it a tutorial shows: the starter
# page the skill begins from, served on the site as a finished page is.
SKILL_FOLDER = ("plugins", "quar", "skills", "ar-pages")
SKILL_PAGES = ("three-page.html",)
# QUAR's session and engine: the starter's, the sky's, the shoes' and the splat's.
SESSION = ("starter", "sky", "shoes", "splat")
# MediaPipe: faces and hands, and the sky.
MEDIAPIPE_ZIPS = ("faces-and-hands", "sky")
# The zips of pages that load Three.js from beside them: the projects have
# it from npm, and the skill fetches it.
ALL = tuple(name for name in DOWNLOADS if name not in (*REACT, "skill"))

# MediaPipe's runtime as the face and hands modules use it (named by its
# version, untagged: a new version is a new folder).
MEDIAPIPE = "vendor/mediapipe/0.10.35/"
# Google's Objectron, which finds shoes: an older package of MediaPipe's, named the same way.
OBJECTRON = "vendor/mediapipe/objectron/0.4.1675468480/"
# World Labs' Spark, which draws splats: named by its version the same way.
SPARK = "vendor/spark/2.4.0/"

# Folders a page names as a whole (with a slash at the end), at the same place on
# the site under assets/: what is in them is in READER_FILES.
READER_FOLDERS = (OBJECTRON,)

# A reader's path, and the site's file it stands for. Each zip named holds
# the file at the reader's path; a finished page on the site loads the
# site's file instead.
READER_FILES = [
    # reader's path, the site's path (from docs/), whether the site tags it, the zips that hold it
    ("quar/quar-sdk.js", "assets/quar-sdk.js", True, SESSION),
    ("quar/quar-sdk.d.ts", "assets/quar-sdk.d.ts", False, SESSION),
    ("quar/pkg/quar_engine.js", "pkg/quar_engine.js", True, SESSION),
    ("quar/pkg/quar_engine_bg.wasm", "pkg/quar_engine_bg.wasm", True, SESSION),
    ("quar/pkg/quar_engine.d.ts", "pkg/quar_engine.d.ts", False, SESSION),
    ("quar/quar-engine-worker.js", "assets/quar-engine-worker.js", True, SESSION),
    ("vendor/three.module.min.js", "assets/vendor/three.module.min.js", True, ALL),
    ("vendor/LICENSE-three.txt", "assets/vendor/LICENSE-three.txt", False, ALL),
    ("vendor/aframe.min.js", "assets/vendor/aframe.min.js", True, STARTER),
    ("vendor/LICENSE-aframe.txt", "assets/vendor/LICENSE-aframe.txt", False, STARTER),
    ("vendor/GLTFLoader.min.js", "assets/vendor/GLTFLoader.min.js", True, STARTER),
    ("vendor/RoomEnvironment.min.js", "assets/vendor/RoomEnvironment.min.js", True, STARTER),
    ("picture.jpg", "assets/demo-target.jpg", False, STARTER),
    ("qr-code.svg", "assets/demo-qr.svg", False, STARTER),
    ("model.glb", "assets/models/arm_chair_01-1k-1.glb", False, STARTER),
    ("model.txt", "assets/models/arm_chair_01-1k-1.txt", False, STARTER),
    ("quar/quar-geo.js", "assets/quar-geo.js", True, STARTER),
    ("quar/quar-geo.d.ts", "assets/quar-geo.d.ts", False, STARTER),
    ("quar/quar-face.js", "assets/quar-face.js", True, FACES_AND_HANDS),
    ("quar/quar-face.d.ts", "assets/quar-face.d.ts", False, FACES_AND_HANDS),
    ("quar/quar-hands.js", "assets/quar-hands.js", True, FACES_AND_HANDS),
    ("quar/quar-hands.d.ts", "assets/quar-hands.d.ts", False, FACES_AND_HANDS),
    ("quar/quar-sky.js", "assets/quar-sky.js", True, SKY),
    ("quar/quar-sky.d.ts", "assets/quar-sky.d.ts", False, SKY),
    ("quar/quar-shoes.js", "assets/quar-shoes.js", True, SHOES),
    ("quar/quar-shoes.d.ts", "assets/quar-shoes.d.ts", False, SHOES),
    ("quar/quar-shoes-worker.js", "assets/quar-shoes-worker.js", True, SHOES),
    *(
        (OBJECTRON + name, "assets/" + OBJECTRON + name, False, SHOES)
        for name in (
            "objectron.js", "objectron.binarypb", "object_detection_3d_sneakers.tflite",
            "objectron_solution_packed_assets_loader.js", "objectron_solution_packed_assets.data",
            "objectron_solution_simd_wasm_bin.js", "objectron_solution_simd_wasm_bin.wasm", "LICENSE.txt",
        )
    ),
    *(
        (MEDIAPIPE + name, "assets/" + MEDIAPIPE + name, False, MEDIAPIPE_ZIPS)
        for name in ("vision_bundle.js", "vision_wasm_internal.js", "vision_wasm_internal.wasm", "LICENSE.txt")
    ),
    *(
        ("models/" + name, "assets/models/" + name, False, FACES_AND_HANDS)
        for name in (
            "face_landmarker-float16-1.task", "face_landmarker-float16-1.txt",
            "hand_landmarker-float16-1.task", "hand_landmarker-float16-1.txt",
            "LICENSE-Apache-2.0.txt",
        )
    ),
    *(
        ("models/" + name, "assets/models/" + name, False, SKY)
        for name in ("sky_segmenter-8thwall-float16-1.tflite", "sky_segmenter-8thwall-float16-1.txt", "LICENSE-8thwall.txt")
    ),
    # Spark imports Three.js's Pass, which the site builds as one file.
    ("vendor/Pass.min.js", "assets/vendor/Pass.min.js", True, SPLAT),
    *((SPARK + name, "assets/" + SPARK + name, False, SPLAT) for name in ("spark.module.min.js", "LICENSE.txt")),
    ("splat.spz", "assets/models/potted_plant_02-1.spz", False, SPLAT),
    ("splat.txt", "assets/models/potted_plant_02-1.txt", False, SPLAT),
    # QUAR's npm package as a folder, for the React project, as
    # sdk/site-package.mjs copies it (ES modules only), with the site's engine.
    ("quar-engine/package.json", "assets/quar-engine/package.json", False, REACT),
    ("quar-engine/README.md", "assets/quar-engine/README.txt", False, REACT),
    *(
        ("quar-engine/" + name, "assets/quar-engine/" + name, True, REACT)
        for name in ("load.js", "load.d.ts", "worker.js")
    ),
    *(
        ("quar-engine/dist/" + name, "assets/quar-engine/" + name, True, REACT)
        for name in ("quar-sdk.esm.js", "quar-sdk.d.ts", "quar-react.js", "quar-react.d.ts")
    ),
    *(
        ("quar-engine/engine/" + name, "pkg/" + name, True, REACT)
        for name in ("quar_engine.js", "quar_engine.d.ts", "quar_engine_bg.wasm", "quar_engine_bg.wasm.d.ts")
    ),
]

# A project's entry, in its index.html, and what the site serves in its place:
# the script built from the same sources, with the site's own Three.js and
# QUAR (the session as the demos load it, and the site's engine and worker
# for `quar-engine/load`).
PROJECT_ENTRY = '<script type="module" src="/src/main.tsx"></script>'
PROJECT_ON_THE_SITE = """<script type="importmap">
    {{
      "imports": {{
        "three": "../../assets/vendor/three.module.min.js?v=0",
        "quar-engine": "../../assets/quar-sdk.js?v=0",
        "quar-engine/load": "../../assets/quar-engine-load.js?v=0"
      }}
    }}
  </script>
  <script type="module" src="../../assets/quar-tutorial-{name}.js?v=0"></script>"""
# The files of a project not shown nor zipped.
PROJECT_LEFT_OUT = {"node_modules", "dist"}

# The longest line of code a tutorial shows: what the text column holds on a
# laptop without scrolling sideways (40rem at 14 px monospace, less padding).
LONGEST_LINE = 70

# A marker line in a finished page: `// [name]`, `<!-- [/name] -->`, `/* [name] */`,
# and in JSX `{/* [name] */}`.
MARKER = re.compile(r"^\s*\{?\s*(?://|<!--|/\*)\s*\[(/?)([a-z0-9-]+)\]\s*(?:-->|\*/)?\s*\}?\s*$")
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
    """A finished page: its text without markers, and its marked parts.

    Or a file of the starter's tests (`served` false): shown and cut from as a
    page is, put in the starter as it is, never served on the site.
    """

    # The project a file belongs to (site/tutorials/projects/<name>/), or None.
    project = None

    def __init__(self, path, name=None, served=True):
        self.name = name or path.name
        self.served = served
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
        known = {reader for reader, _, _, _ in READER_FILES} | set(READER_FOLDERS)
        self.names = sorted({found.group(1)[2:] for found in READER_PATH.finditer(self.text)}) if served else []
        for name in self.names:
            if name not in known:
                raise TutorialError(
                    f"pages/{self.name} names ./{name}, which no zip holds "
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
        for reader, site, tagged, _ in READER_FILES:
            target = f"../../{site}" + ("?v=0" if tagged else "")
            text = re.sub(rf"""(["'])\./{re.escape(reader)}(["'])""", rf"\g<1>{target}\g<2>", text)
        for folder in READER_FOLDERS:
            text = re.sub(rf"""(["'])\./{re.escape(folder)}(["'])""", rf"\g<1>../../assets/{folder}\g<2>", text)
        left = re.search(r"""["']\./(quar|vendor|models)/""", text)
        if left:
            raise TutorialError(f"pages/{self.name}: a path into ./{left.group(1)}/ the site does not have")
        return text


class ProjectPage(FinishedPage):
    """A project's index.html as the site serves it (try/<project>.html): its
    entry turned into the script built from the project's sources."""

    def __init__(self, path, project):
        super().__init__(path, f"{project}.html")
        self.project = project

    def on_the_site(self):
        if "<head>\n" not in self.text:
            raise TutorialError(f"projects/{self.project}/index.html: no <head> line to mark the page not to be indexed")
        if self.text.count(PROJECT_ENTRY) != 1:
            raise TutorialError(f"projects/{self.project}/index.html: no {PROJECT_ENTRY} to serve the built script in place of")
        text = self.text.replace("<head>\n", "<head>\n" + site_found.NOT_INDEXED, 1)
        return text.replace(PROJECT_ENTRY, PROJECT_ON_THE_SITE.format(name=self.project), 1)


def read_projects(source, pages):
    """Each project's files into `pages` (by `<project>/<path>`), and its page
    on the site (`<project>.html`); returns {project: [its files' names]}."""
    projects = {}
    folder = source / "projects"
    for project in sorted(path for path in folder.glob("*") if path.is_dir()) if folder.is_dir() else []:
        names = []
        for path in sorted(project.rglob("*")):
            inside = path.relative_to(project)
            if path.is_dir() or PROJECT_LEFT_OUT & set(inside.parts):
                continue
            name = f"{project.name}/{inside.as_posix()}"
            page = FinishedPage(path, name, served=False)
            page.project = project.name
            pages[name] = page
            names.append(name)
        if not (project / "index.html").is_file():
            raise TutorialError(f"projects/{project.name}: no index.html")
        pages[f"{project.name}.html"] = ProjectPage(project / "index.html", project.name)
        projects[project.name] = names
    return projects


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
            kind, held = fence
            if line == "```":
                if kind == "sh" and len(held) != 1:
                    raise TutorialError(f"{where}: a shell block holds one command, not {len(held)} lines")
                if not held:
                    raise TutorialError(f"{where}: an empty ```{kind} block")
                if kind == "prompt":
                    # Words typed to an assistant: lines joined into paragraphs, which wrap.
                    paragraphs = " ".join(line.strip() or "\n\n" for line in held).replace(" \n\n ", "\n\n")
                    out.append(f'<pre class="code prompt"><code>{escape(paragraphs)}</code></pre>')
                else:
                    out.append(f'<pre class="code {"shell" if kind == "sh" else "text"}" tabindex="0"><code>{escape(chr(10).join(held))}</code></pre>')
                fence = None
            else:
                if len(line) > LONGEST_LINE:
                    raise TutorialError(f"{where}: a line of {len(line)} characters, over {LONGEST_LINE}: {line[:60]}...")
                held.append(line)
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
            if line not in ("```sh", "```text", "```prompt"):
                raise TutorialError(
                    f"{where}: code is cut from a finished page (<!-- code: page.html#part -->); only a ```sh command, "
                    "```text for what is typed into an assistant, or ```prompt for what is asked of it, is written in the text"
                )
            fence = (line[3:], [])
            continue
        if not line.strip():
            flush()
            continue
        directive = re.fullmatch(r"<!-- (\w+)(?:: (.+?))? -->", line.strip())
        if directive:
            flush()
            kind, value = directive.group(1), directive.group(2)
            if kind == "code":
                cut = re.fullmatch(r"([\w./-]+\.(?:html|mjs|json|js|ts|tsx))#([a-z0-9-]+)", value or "")
                if not cut or cut.group(1) not in pages:
                    raise TutorialError(f"{where}: no finished page for {value!r}")
                page = pages[cut.group(1)]
                out.append(code_block(page, page.part(cut.group(2), where), page.name))
            elif kind == "page":
                if value not in pages:
                    raise TutorialError(f"{where}: no finished page {value!r}")
                page = pages[value]
                page.used.add("*")
                whole = "The whole page" if page.served else "The whole file"
                out.append(
                    f'<details class="whole-page"><summary>{whole}, <code>{escape(page.name)}</code></summary>'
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
        raise TutorialError(f"{name}.md: a ```{fence[0]} block is not closed")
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


def download_panel(name, size):
    """The button that downloads zip `name` (its id `<name>-btn`), and what it says beside it."""
    download = DOWNLOADS[name]
    return (
        '<div class="starter">\n'
        f'<p><button class="btn btn-primary" type="button" id="{name}-btn" disabled>{escape(download["button"])}</button></p>\n'
        f'<p class="starter-status" id="{name}-status" role="status" aria-live="polite">'
        f'{escape(download["says"].replace("{size}", size))}</p>\n'
        "</div>"
    )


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
    for path in sorted((source / "pages" / "tests").glob("*")):
        if path.is_file():
            name = f"tests/{path.name}"
            pages[name] = FinishedPage(path, name, served=False)
    for name in SKILL_PAGES:
        if name in pages:
            raise TutorialError(f"pages/{name}: the skill's page of that name is served at try/{name}")
        pages[name] = FinishedPage(root.joinpath(*SKILL_FOLDER, "assets", name))
    projects = read_projects(source, pages)

    tutorials = []
    for number, name in enumerate(order, 1):
        fields, body = read_front(source / f"{name}.md")
        for field in ("title", "summary", "page"):
            if field not in fields:
                raise TutorialError(f"{name}.md: no `{field}:` line")
        unknown = set(fields) - {"title", "summary", "page", "preview", "download", "project"}
        if unknown:
            raise TutorialError(f"{name}.md: unknown field(s) {', '.join(sorted(unknown))}")
        if fields["page"] not in pages or not pages[fields["page"]].served:
            raise TutorialError(f"{name}.md: no finished page pages/{fields['page']}")
        if fields.setdefault("download", "starter") not in DOWNLOADS:
            raise TutorialError(f"{name}.md: `download: {fields['download']}`, where the zips are {', '.join(DOWNLOADS)}")
        if (fields["page"] in SKILL_PAGES) != (fields["download"] == "skill"):
            raise TutorialError(f"{name}.md: a tutorial on the skill shows a page of the skill ({', '.join(SKILL_PAGES)}) with `download: skill`, and only it")
        if "project" in fields and (fields["project"] not in projects or fields["page"] != f"{fields['project']}.html"):
            raise TutorialError(f"{name}.md: `project: {fields['project']}` should name a folder of projects/, and `page:` its page, <project>.html")
        tutorials.append({"name": name, "number": number, "fields": fields, "body": body})

    out = {}
    starter_used = False
    named = {t["fields"].get("project") for t in tutorials}
    for project in projects:
        if project not in named:
            raise TutorialError(f"projects/{project} is the project of no tutorial (`project: {project}`)")
    starter_module, sizes = download_files(root, source, tutorials, pages, projects)

    def tutorial_list(_):
        rows = "".join(
            f'<li><a class="lesson-row" href="{t["name"]}.html">'
            f'<span class="lesson-row-title">{inline(t["fields"]["title"])}</span>'
            f'<span class="lesson-row-about">{inline(t["fields"]["summary"])}</span></a></li>'
            for t in tutorials
        )
        return f'<ol class="lesson-list">{rows}</ol>'

    def starter(value):
        nonlocal starter_used
        name = value or "starter"
        if name not in DOWNLOADS:
            raise TutorialError(f"<!-- starter: {name} -->: the zips are {', '.join(DOWNLOADS)}")
        starter_used = True
        return download_panel(name, sizes[name])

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
        # A project's files are zipped whole, shown or not.
        if not page.used and page.project is None:
            raise TutorialError(f"pages/{page.name} is shown by no tutorial")
        if page.served:
            out[docs / "tutorials" / "try" / page.name] = page.on_the_site()

    out[docs / "assets" / "quar-starter-files.js"] = starter_module
    return out


def zipped_size(contents, folder):
    """About how large a zip of `contents` ({path: bytes}) in `folder` comes out, each file deflated as a browser does."""
    total = 22
    for path, data in contents.items():
        name = len(f"{folder}/{path}".encode("utf-8"))
        packed = len(zlib.compress(data, 6)) - 6  # raw deflate: no zlib header or check
        total += 30 + 46 + 2 * name + min(packed, len(data))
    return f"{total / 1e6:.1f} MB"


def download_files(root, source, tutorials, pages, projects):
    """The module that lists what each zip holds (texts in it, other files by their address
    on the site), and about how large each comes out: (module, {name: size})."""
    worker = re.search(r"const WORKER = `(.*?)`;", (root / "plugins" / "quar" / "skills" / "ar-pages" / "scripts" / "get-quar.mjs").read_text(encoding="utf-8"), re.S)
    if not worker:
        raise TutorialError("get-quar.mjs: no `const WORKER = `...`;` to take the starter's worker from")
    worker_text = worker.group(1).replace("\\`", "`")
    lists = []
    sizes = {}
    for name, download in DOWNLOADS.items():
        if download.get("skill"):
            # The skill's folder as it is (its pages included), and its licence.
            folder = root.joinpath(*SKILL_FOLDER)
            files = [
                {"path": path.relative_to(folder).as_posix(), "text": path.read_text(encoding="utf-8")}
                for path in sorted(folder.rglob("*"))
                if path.is_file() and not any(part.startswith(".") for part in path.relative_to(folder).parts)
            ]
            files.append({"path": "LICENSE.txt", "text": (root / "LICENSE").read_text(encoding="utf-8")})
            sizes[name] = zipped_size({file["path"]: file["text"].encode("utf-8") for file in files}, download["folder"])
            lists.append(f"export const {download['export']} = {json.dumps(files, indent=1, ensure_ascii=False)};\n")
            continue
        holds = []
        for t in tutorials:
            # Each page once: a tutorial may show another's page (the
            # testing tutorial tests the floors tutorial's).
            if t["fields"]["download"] == name and all(t["fields"]["page"] != h["fields"]["page"] for h in holds):
                holds.append(t)
        files = []
        if name == "starter":
            index = (source / "starter" / "index.html").read_text(encoding="utf-8")
            rows = "\n".join(
                f'      <li><a href="{attribute(t["fields"]["page"])}">{escape(t["fields"]["title"])}</a></li>'
                for t in holds
            )
            files.append({"path": "index.html", "text": index.replace("{{pages}}", rows)})
        for t in holds:
            project = t["fields"].get("project")
            if project:
                # The project's files at their own paths, and nothing of the site's page.
                files += [{"path": name.split("/", 1)[1], "text": pages[name].text} for name in projects[project]]
            else:
                files.append({"path": t["fields"]["page"], "text": pages[t["fields"]["page"]].text})
        if name == "starter":
            # The starter's tests, which `npm install` and `npx playwright test` run.
            files += [{"path": page.name, "text": page.text} for page in pages.values() if not page.served and not page.project]
        readme = source / "starter" / download.get("readme_from", download["readme"])
        files.append({"path": download["readme"], "text": readme.read_text(encoding="utf-8")})
        licence = "quar-engine/LICENSE" if name in REACT else "quar/LICENSE.txt"
        files.append({"path": licence, "text": (root / "LICENSE").read_text(encoding="utf-8")})
        if name in SESSION:
            files.append({"path": "quar/quar-engine-worker.js", "text": worker_text})
        for reader, site, tagged, zips in READER_FILES:
            if name not in zips or reader == "quar/quar-engine-worker.js":
                continue  # the worker is written above: the site's is laid out for the site's folders
            files.append({"path": reader, "url": f"../{site}" + ("?v=0" if tagged else "")})
        held = {file["path"] for file in files}
        for t in holds:
            page = pages[t["fields"]["page"]]
            for named in [] if page.project else page.names:
                if named not in held and not (named in READER_FOLDERS and any(path.startswith(named) for path in held)):
                    raise TutorialError(f"pages/{page.name} names ./{named}, which its zip ({name}) does not hold")
        contents = {}
        for file in files:
            if "text" in file:
                contents[file["path"]] = file["text"].encode("utf-8")
            else:
                site = file["url"].split("?")[0].removeprefix("../")
                contents[file["path"]] = (root / "docs" / site).read_bytes()
        sizes[name] = zipped_size(contents, download["folder"])
        lists.append(f"export const {download['export']} = {json.dumps(files, indent=1, ensure_ascii=False)};\n")
    module = (
        "// Written by scripts/build-site.py from site/tutorials/: what the zips of\n"
        "// the tutorials hold, the starter, faces and hands, the sky, shoes, the splat,\n"
        "// the React project and the skill. A file with `text` is put in as it is; one with `url` is fetched\n"
        "// from the site (relative to this module). Do not edit: run the script.\n"
        + "".join(lists)
    )
    return module, sizes
