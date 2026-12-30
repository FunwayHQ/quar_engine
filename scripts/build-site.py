#!/usr/bin/env python3
"""Build the site's pages: the demos from their sources, the example copies, the version tags.

    python3 scripts/build-site.py           # write whatever is out of date
    python3 scripts/build-site.py --check   # exit 1 if anything is out of date (CI)

Five things are kept in step here, in this order.

1. The demo pages. Every demo in docs/ has the same shell: the head, the
   message for a page that did not load completely, the start screen, the
   way Three.js is brought in. The shell is site/layout.html; what is a
   demo's own (its readout, its settings panel, its script) is one file in
   site/demos/. docs/<name>.html is written from the two. Edit the source,
   not the page in docs/. (The landing page, docs/index.html, is written by
   hand.) What several demos have word for word is one file in site/parts/,
   put in where a line of a source says `{{part: engine.html}}`.

2. The pages under examples/: copies of three of the demos with paths that
   work from that folder.

3. The tutorials (site/tutorials/, built by scripts/site_tutorials.py): their
   texts, their finished pages as the site serves them, and the list of what
   the starter zip holds (docs/assets/quar-starter-files.js). With them, in
   the same reading layout, the comparisons with other engines (site/compare/,
   built by scripts/site_compare.py), and the page on how QUAR is built, its
   drawings with it (site/architecture.html, built by
   scripts/site_architecture.py into docs/architecture/index.html), and the
   notes on how it works (site/notes/, built by scripts/site_notes.py).

4. What the pages say about themselves (scripts/site_found.py): each page's
   description, its address, its link preview and its structured data;
   docs/sitemap.xml; docs/llms.txt, from site/llms.md; docs/robots.txt; and
   docs/CNAME, the site's host for GitHub Pages. The landing page's
   share is written between its `<!-- [found] -->` lines, and its questions
   (site/questions.md) between its `<!-- [questions] -->` lines; the version
   under its buttons, between its `<!-- [version] -->` lines, is the newest
   release in CHANGELOG.md. With them,
   the sheet to print for checking distances, a QR code of the site's
   address of known size (docs/assets/quar-measuring-sheet.svg, drawn by
   scripts/measuring_sheet.py).

5. Sizes. Where a text says how much a page downloads, its source says
   `{{size: engine}}` (or `session`, `three`), and the build writes the size
   of the file itself, gzipped, to the nearest 5 KB.

6. Version tags. GitHub Pages lets browsers reuse a file for ten minutes
   without asking again. After an update, a visitor can therefore get a new
   page together with the old copy of a script or of the engine that it
   loads, and the two do not fit: a button that does nothing, or
   "set_smoothing is not a function". To rule that out, every reference
   carries a tag (`quar-demo.js?v=1a2b3c4d`): a hash of the file and of all
   the files it brings in, so it changes exactly when one of them does. A
   page can only ever be paired with the files it was published with, and a
   visitor who comes back downloads only what has changed. In the
   sources a reference is written with `?v=0`.

Run this after rebuilding docs/pkg or changing anything in docs/ or site/
(`make site` does both).
"""
import datetime
import gzip
import hashlib
import html
import pathlib
import re
import sys

import engine_sources
import measuring_sheet
import site_architecture
import site_compare
import site_found
import site_notes
import site_tutorials

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SITE = ROOT / "site"

# Where a text says what a part weighs, and a reference to a file with its tag.
SIZE = re.compile(r"\{\{size: ([a-z]+)\}\}")
TAGGED = re.compile(r"([\w.-]+\.(?:js|css|wasm|d\.ts))\?v=[0-9a-f]*")

# The demos that are also kept under examples/.
EXAMPLES = ["basic-tracking.html", "hit-testing.html", "lighting-estimation.html"]

# How a demo that draws with Three.js brings it in: a copy hosted with the site.
IMPORT_MAP = (
    '  <script type="importmap">\n'
    '  { "imports": { "three": "./assets/vendor/three.module.min.js?v=0" } }\n'
    "  </script>\n"
    "\n"
)

# How a demo that reads glTF models brings in Three.js's loader for them as
# well (`gltf: yes`): one file, made from the same release as Three.js.
GLTF_IMPORT_MAP = (
    '  <script type="importmap">\n'
    "  {\n"
    '    "imports": {\n'
    '      "three": "./assets/vendor/three.module.min.js?v=0",\n'
    '      "three/addons/loaders/GLTFLoader.js": "./assets/vendor/GLTFLoader.min.js?v=0"\n'
    "    }\n"
    "  }\n"
    "  </script>\n"
    "\n"
)

# How a demo that draws Gaussian splats brings in Spark, World Labs' renderer
# of them (`splat: yes`): hosted under its version, untagged like MediaPipe
# (sdk/vendor-spark.mjs), with the piece of Three.js's examples it imports
# (Pass.min.js, built with Three.js itself), so that the page and Spark share
# one Three.js.
SPLAT_IMPORT_MAP = (
    '  <script type="importmap">\n'
    "  {\n"
    '    "imports": {\n'
    '      "three": "./assets/vendor/three.module.min.js?v=0",\n'
    '      "three/addons/postprocessing/Pass.js": "./assets/vendor/Pass.min.js?v=0",\n'
    '      "@sparkjsdev/spark": "./assets/vendor/spark/2.4.0/spark.module.min.js"\n'
    "    }\n"
    "  }\n"
    "  </script>\n"
    "\n"
)

# How a demo written with React brings in what its script leaves out
# (`react: yes`): its script (docs/assets/quar-<name>.js, built by Vite from
# site/react, sdk/build-react-demos.mjs) holds React, React Three Fiber and
# QUAR's React layer, and imports Three.js and the session by the names a
# reader's project would use, which this map turns into the site's own
# copies: the very modules quar-demo.js and the rest of the page use, and
# the two pieces of Three.js's examples a demo may load (models read with
# its glTF loader, lit by its soft room), built with Three.js itself.
REACT_IMPORT_MAP = (
    '  <script type="importmap">\n'
    "  {\n"
    '    "imports": {\n'
    '      "three": "./assets/vendor/three.module.min.js?v=0",\n'
    '      "three/addons/loaders/GLTFLoader.js": "./assets/vendor/GLTFLoader.min.js?v=0",\n'
    '      "three/addons/environments/RoomEnvironment.js": "./assets/vendor/RoomEnvironment.min.js?v=0",\n'
    '      "quar-engine": "./assets/quar-sdk.js?v=0"\n'
    "    }\n"
    "  }\n"
    "  </script>\n"
    "\n"
)

# How a demo written in A-Frame brings it in: a copy hosted with the site,
# loaded in the head, so that A-Frame knows its elements before the page's
# scene is read.
AFRAME_SCRIPT = '  <script src="assets/vendor/aframe.min.js?v=0"></script>\n'

# The parts of a demo's source, in the order they are written.
BLOCKS = ["style", "stage", "start", "script"]


class SourceError(Exception):
    pass


PART = re.compile(r"( *)\{\{part: ([\w.-]+)\}\}")


def with_parts(line, where):
    """The lines a source's line stands for: a part's, as far in as the line is, or itself."""
    match = PART.fullmatch(line)
    if not match:
        return [line]
    part = SITE / "parts" / match.group(2)
    if not part.exists():
        raise SourceError(f"{where}: there is no site/parts/{match.group(2)}")
    lines = part.read_text(encoding="utf-8").rstrip("\n").split("\n")
    return [match.group(1) + one if one else one for one in lines]


def read_demo(path):
    """A demo's source: its fields, and its blocks of markup as they stand.

    The file opens with `name: value` lines (title, lede, note; optionally
    heading, button, description, three, gltf, splat, aframe, and `unlisted: yes` for a page that is on the
    site but in none of its lists, and that search engines are asked to leave out), then has blocks, each between a line `<name>`
    and a line `</name>` at the left margin: `stage` (what is on the stage:
    canvas, viewfinder, readout, panels), `script` (the page's module),
    and optionally `style` and `start` (something more on the start screen).
    """
    fields = {}
    blocks = {}
    block = None
    for number, line in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
        if block is not None:
            if line == f"</{block}>":
                block = None
            else:
                blocks[block].extend(with_parts(line, f"{path.name}:{number}"))
            continue
        opening = re.fullmatch(r"<(\w+)>", line)
        if opening and opening.group(1) in BLOCKS:
            block = opening.group(1)
            if block in blocks:
                raise SourceError(f"{path.name}:{number}: a second <{block}> block")
            blocks[block] = []
            continue
        if not line.strip():
            continue
        field = re.fullmatch(r"(\w+): (.*)", line)
        if not field or blocks:
            raise SourceError(f"{path.name}:{number}: expected a `name: value` line or a block, got {line!r}")
        fields[field.group(1)] = field.group(2)
    if block is not None:
        raise SourceError(f"{path.name}: <{block}> is not closed")
    for name in ("title", "lede", "note"):
        if name not in fields:
            raise SourceError(f"{path.name}: no `{name}:` line")
    for name in ("stage", "script"):
        if name not in blocks:
            raise SourceError(f"{path.name}: no <{name}> block")
    unknown = set(fields) - {"title", "heading", "lede", "description", "note", "button", "three", "gltf", "splat", "aframe", "react", "unlisted"}
    if unknown:
        raise SourceError(f"{path.name}: unknown field(s) {', '.join(sorted(unknown))}")
    return fields, {name: "".join(line + "\n" for line in lines) for name, lines in blocks.items()}


def unlisted(fields):
    """Whether a demo is on the site without being in its lists (`unlisted: yes`)."""
    return fields.get("unlisted", "no") == "yes"


def demo_page(layout, name, fields, blocks):
    """The demo page `name`: the layout with the demo's own parts put in."""
    parts = {
        "file": name,
        "title": fields["title"],
        "heading": fields.get("heading", fields["title"]),
        "lede": fields["lede"],
        "note": fields["note"],
        "button": fields.get("button", "Start camera"),
        "style": "  <style>\n" + blocks["style"] + "  </style>\n" if "style" in blocks else "",
        "stage": blocks["stage"],
        "start": blocks.get("start", ""),
        "importmap": (
            REACT_IMPORT_MAP if fields.get("react", "no") == "yes"
            else SPLAT_IMPORT_MAP if fields.get("splat", "no") == "yes"
            else GLTF_IMPORT_MAP if fields.get("gltf", "no") == "yes"
            else IMPORT_MAP if fields.get("three", "no") == "yes"
            else ""
        ),
        "head": AFRAME_SCRIPT if fields.get("aframe", "no") == "yes" else "",
        "script": blocks["script"],
        "found": (
            (site_found.NOT_INDEXED if unlisted(fields) else "")
            + site_found.demo_tags(name, fields["title"], fields.get("description", fields["lede"]))
        ),
    }
    page = re.sub(r"\{\{(\w+)\}\}", lambda m: parts[m.group(1)], layout)
    return page


def demo_pages():
    """Every demo page as its source says it should be, by path."""
    layout = (SITE / "layout.html").read_text(encoding="utf-8")
    return {
        DOCS / source.name: demo_page(layout, source.name, *read_demo(source))
        for source in sorted((SITE / "demos").glob("*.html"))
    }


def example_copy(text, name):
    """The demo `name` (its page being `text`) as it reads from the examples folder."""
    note = (
        f"<!-- Same page as docs/{name}, with paths that work from the examples folder. "
        f"Serve the repository root and open /examples/{name} -->"
    )
    if '<html lang="en">\n' not in text:
        raise SourceError(f"{name}: no <html lang=\"en\"> line to put the examples note after")
    text = text.replace('<html lang="en">\n', f'<html lang="en">\n{note}\n', 1)
    # Files of the site, and the way back to the list of demos.
    text = re.sub(r"""(["'])(?:\./)?assets/""", r"\1../docs/assets/", text)
    text = text.replace('href="index.html"', 'href="../docs/index.html"')
    return text


def tagged_files(wanted):
    """What each file the pages reference holds, by its name (`wanted`: files about to be written)."""
    found = {}
    for pattern in ("pkg/*.js", "pkg/*.wasm", "pkg/*.d.ts", "assets/*.js", "assets/*.css", "assets/*.d.ts",
                    "assets/vendor/*.js", "assets/quar-engine/*.js", "assets/quar-engine/*.d.ts"):
        for path in DOCS.glob(pattern):
            found[path] = path.read_bytes()
    for path, text in wanted.items():
        if path.parent == DOCS / "assets" and path.suffix in (".js", ".css"):
            found[path] = text.encode("utf-8")
    by_name = {}
    for path, data in sorted(found.items()):
        # Two of one name (the engine's, in docs/pkg and in the npm package's folder) share a tag.
        by_name.setdefault(path.name, []).append(data)
    return by_name


def current_tags(wanted):
    """
    A tag for each file, by its name: a hash of what it holds and of what every
    file it brings in holds, however far down, since those carry their tags
    inside it. A change to one demo's script leaves the engine, Three.js and
    the rest where they are in a returning visitor's browser. Every reference
    to a file has the same tag, so that no module is ever loaded twice.
    """
    holds = tagged_files(wanted)
    brings = {}
    own = {}
    for name, contents in holds.items():
        digest = hashlib.sha256()
        brings[name] = set()
        for data in contents:
            if name.endswith((".js", ".css", ".d.ts")):
                text = data.decode("utf-8")
                brings[name] |= {match.group(1) for match in TAGGED.finditer(text)}
                # (Its references' tags are left out, or stamping would change what is hashed.)
                data = TAGGED.sub(lambda m: m.group(1) + "?v=", text).encode("utf-8")
            digest.update(data)
        own[name] = digest.hexdigest()

    def tag(name):
        reached, waiting = set(), [name]
        while waiting:
            one = waiting.pop()
            if one in reached:
                continue
            if one not in own:
                raise SourceError(f"{one}: tagged with ?v= in {name}, but there is no such file in docs/")
            reached.add(one)
            waiting.extend(brings[one])
        return hashlib.sha256("".join(f"{one}:{own[one]};" for one in sorted(reached)).encode("utf-8")).hexdigest()[:10]

    return {name: tag(name) for name in own}


def download_sizes():
    """What each part of a page weighs as the site sends it, gzipped, in KB to the nearest 5."""
    parts = {
        "engine": DOCS / "pkg" / "quar_engine_bg.wasm",
        "session": DOCS / "assets" / "quar-sdk.js",
        "three": DOCS / "assets" / "vendor" / "three.module.min.js",
    }
    return {name: 5 * round(len(gzip.compress(path.read_bytes(), 9)) / 5000) for name, path in parts.items()}


def with_sizes(text, sizes):
    """`text` with each `{{size: part}}` in it filled in."""
    def fill(match):
        if match.group(1) not in sizes:
            raise SourceError(f"{match.group(0)}: no such part (there are {', '.join(sorted(sizes))})")
        return f"{sizes[match.group(1)]} KB"
    return SIZE.sub(fill, text)


def marked(text, name, content):
    """`text` (the landing page) with `content` between its lines `<!-- [name] -->` and `<!-- [/name] -->`."""
    block = re.compile(rf"(^[ \t]*<!-- \[{name}\][^\n]*-->\n).*?(^[ \t]*<!-- \[/{name}\] -->\n)", re.S | re.M)
    if not block.search(text):
        raise SourceError(f"docs/index.html: no <!-- [{name}] --> ... <!-- [/{name}] --> lines")
    return block.sub(lambda m: m.group(1) + content + m.group(2), text, count=1)


def read_questions():
    """site/questions.md: each `### ` line a question, the paragraphs under it its answer."""
    questions = []
    paragraph = []

    def close():
        if paragraph:
            if not questions:
                raise SourceError("site/questions.md: text before the first `### ` question")
            questions[-1][1].append(" ".join(paragraph))
            paragraph.clear()

    for number, line in enumerate((SITE / "questions.md").read_text(encoding="utf-8").split("\n"), 1):
        if line.startswith("### "):
            close()
            questions.append((line[4:].strip(), []))
        elif line.startswith("#"):
            raise SourceError(f"site/questions.md:{number}: only `### ` headings, one to a question")
        elif not line.strip():
            close()
        else:
            paragraph.append(line.strip())
    close()
    for question, answer in questions:
        if not answer:
            raise SourceError(f"site/questions.md: {question!r} has no answer")
    return questions


def released():
    """The newest release, (version, day), from CHANGELOG.md; the crate and the SDK have to be of that version."""
    said = re.search(r"^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$", (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.M)
    if not said:
        raise SourceError("CHANGELOG.md: no `## [version] - day`")
    version, day = said.group(1), datetime.date.fromisoformat(said.group(2))
    for path, pattern in (("Cargo.toml", r'^version = "([^"]+)"'), ("sdk/package.json", r'^  "version": "([^"]+)"')):
        theirs = re.search(pattern, (ROOT / path).read_text(encoding="utf-8"), re.M).group(1)
        if theirs != version:
            raise SourceError(f"{path} is of version {theirs}, and CHANGELOG.md's newest is {version}")
    return version, day


def landing_page(text):
    """The landing page with what it says about itself, and its questions, written between its markers."""
    title = re.search(r"<title>(.*?)</title>", text)
    if not title:
        raise SourceError("docs/index.html: no <title>")
    questions = read_questions()
    version, day = released()
    plain = [
        (site_tutorials.plain(question), " ".join(site_tutorials.plain(part) for part in answer))
        for question, answer in questions
    ]
    shown = "".join(
        f'          <div class="question"><h3 class="question-title">{site_tutorials.inline(question)}</h3>'
        + "".join(f"<p>{site_tutorials.inline(part)}</p>" for part in answer)
        + "</div>\n"
        for question, answer in questions
    )
    text = marked(text, "found", site_found.landing_tags(html.unescape(title.group(1)), plain, version))
    when = f'<time datetime="{day}">{day.day} {day:%B %Y}</time>'
    text = marked(text, "version", f'        <p class="hero-version">Version {version}, {when}. <a href="{site_found.REPOSITORY}/releases/tag/v{version}">What changed</a></p>\n')
    return marked(text, "questions", '        <div class="questions">\n' + shown + "        </div>\n")


def found_files():
    """docs/sitemap.xml, docs/llms.txt, docs/robots.txt, docs/CNAME and the measuring sheet, by path."""
    demos = []
    for source in sorted((SITE / "demos").glob("*.html")):
        fields, _ = read_demo(source)
        if unlisted(fields):
            continue
        demos.append((source.name, fields["title"], fields.get("description", fields["lede"])))
    demos.sort(key=lambda demo: demo[1].lower())
    tutorials = [(f"tutorials/{name}.html", title, summary) for name, title, summary in site_tutorials.listing(ROOT)]
    compared = [(f"compare/{name}.html", title, about) for name, title, about in site_compare.listing(ROOT)]
    built = site_architecture.listing(ROOT) + site_notes.listing(ROOT)
    paths = ["", "tutorials/"] + [path for path, _, _ in tutorials + compared + built] + [name for name, _, _ in demos]
    intro = (SITE / "llms.md").read_text(encoding="utf-8")
    return {
        DOCS / "sitemap.xml": site_found.sitemap(paths),
        DOCS / "llms.txt": site_found.llms_txt(intro, tutorials, compared, demos, built),
        DOCS / "robots.txt": site_found.robots_txt(),
        DOCS / "CNAME": site_found.cname(),
        DOCS / "assets" / "quar-measuring-sheet.svg": measuring_sheet.sheet_svg(site_found.SITE_URL),
    }


def count_texts(tutorials):
    """How many tutorials there are: their texts, the index aside."""
    return sum(1 for path in tutorials if path.parent == DOCS / "tutorials" and path.name != "index.html")


def main():
    check_only = "--check" in sys.argv[1:]
    behind = engine_sources.problem()
    if behind:
        print(behind)
        if check_only:
            return 1
    try:
        generated = demo_pages()
    except (SourceError, site_found.FoundError) as error:
        print(f"site/demos: {error}")
        return 1
    if not generated:
        print("No demo sources found in site/demos.")
        return 1
    try:
        tutorials = site_tutorials.build(ROOT)
    except site_tutorials.TutorialError as error:
        print(f"site/tutorials: {error}")
        return 1
    except site_found.FoundError as error:
        print(f"site: {error}")
        return 1
    try:
        compared = site_compare.build(ROOT)
    except (site_tutorials.TutorialError, site_found.FoundError) as error:
        print(f"site/compare: {error}")
        return 1
    try:
        built = site_architecture.build(ROOT)
    except (site_tutorials.TutorialError, site_found.FoundError) as error:
        print(f"site/architecture.html: {error}")
        return 1
    try:
        noted = site_notes.build(ROOT)
    except (site_tutorials.TutorialError, site_found.FoundError) as error:
        print(f"site/notes: {error}")
        return 1

    # A page in docs/ with the demos' shell but no source would quietly stay
    # as it is for ever.
    for path in sorted(DOCS.glob("*.html")):
        if path.name != "index.html" and path not in generated:
            print(f"docs/{path.name} has no source in site/demos. Add one, or remove the page.")
            return 1
    for folder, made, source in (
        ("tutorials", tutorials, "site/tutorials"),
        ("compare", compared, "site/compare"),
        ("architecture", built, "site/architecture.html"),
        ("notes", noted, "site/notes"),
    ):
        for path in sorted((DOCS / folder).rglob("*.html")):
            if path not in made:
                print(f"docs/{path.relative_to(DOCS)} has no source in {source}. Add one, or remove the page.")
                return 1

    # What each file should hold before its tags are stamped: a demo is what
    # its source says, an example what its demo says, anything else what it
    # holds now.
    wanted = dict(generated)
    for name in EXAMPLES:
        wanted[ROOT / "examples" / name] = example_copy(generated[DOCS / name], name)
    for path in sorted((DOCS / "assets").glob("*.js")):
        wanted[path] = path.read_text(encoding="utf-8")
    try:
        wanted[DOCS / "index.html"] = landing_page((DOCS / "index.html").read_text(encoding="utf-8"))
        wanted.update(found_files())
    except (SourceError, site_found.FoundError) as error:
        print(error)
        return 1
    wanted.update(tutorials)
    wanted.update(compared)
    wanted.update(built)
    wanted.update(noted)

    sizes = download_sizes()
    try:
        wanted = {path: with_sizes(text, sizes) for path, text in wanted.items()}
    except SourceError as error:
        print(error)
        return 1

    try:
        tags = current_tags(wanted)
        missing = {m.group(1) for text in wanted.values() for m in TAGGED.finditer(text)} - set(tags)
        if missing:
            raise SourceError(f"tagged with ?v=, but not in docs/: {', '.join(sorted(missing))}")
    except SourceError as error:
        print(error)
        return 1
    stale = []
    references = 0
    for path, text in wanted.items():
        stamped, count = TAGGED.subn(lambda m: f"{m.group(1)}?v={tags[m.group(1)]}", text)
        references += count
        if not path.exists() or path.read_text(encoding="utf-8") != stamped:
            stale.append(path.relative_to(ROOT))
            if not check_only:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(stamped, encoding="utf-8")

    if check_only:
        if stale:
            print("Out of date:")
            for path in stale:
                print(f"  {path}")
            print("Run: python3 scripts/build-site.py")
            return 1
        print(
            f"The site is up to date: {len(generated)} demos, {count_texts(tutorials)} tutorials, "
            f"{len(compared)} comparison{'' if len(compared) == 1 else 's'}, {references} references to {len(tags)} files"
        )
        return 0

    print(
        f"{len(generated)} demos, {count_texts(tutorials)} tutorials, {len(compared)} comparison{'' if len(compared) == 1 else 's'}, "
        f"{references} references to {len(tags)} files, {len(stale)} files written"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
