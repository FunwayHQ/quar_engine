"""What the site's pages say about themselves to search engines, to apps
that show a preview of a shared link, and to AI assistants.

Called by scripts/build-site.py. It writes, for every page:

- a description, the page's address on the site (canonical), and a link
  preview (Open Graph, with Twitter's card type): title, description and
  a picture;
- structured data (JSON-LD): the landing page as source code, with its
  questions and answers (site/questions.md, also shown on the page), a demo
  as a web application, a tutorial as a technical article, the tutorials'
  index as a collection;

and for the site:

    docs/sitemap.xml   every page worth finding (not the tutorials' finished
                       pages, which are marked not to be indexed)
    docs/llms.txt      what QUAR is, for AI assistants (llmstxt.org): the
                       text of site/llms.md, then the tutorials and demos

The site's address is SITE_URL, in this one place. A sitemap has no dates:
a page's last change would be the commit that holds the sitemap, which the
sitemap cannot name, and a date that is not right is worse than none.

robots.txt is not written: crawlers read it only at the root of a host,
and on funwayhq.github.io that root is not this site's.
"""
import html
import json

SITE_URL = "https://funwayhq.github.io/quar_engine/"
REPOSITORY = "https://github.com/FunwayHQ/quar_engine"
SITE_NAME = "QUAR Engine"

# The link preview's picture: one for the whole site, 1200 x 630 as link
# previews show them, made by tests/site/make-preview.mjs (its words are
# described here: change both together).
PREVIEW = "assets/quar-preview.jpg"
PREVIEW_ALT = (
    "A toy rocket standing on a table in a drawn room, beside the QUAR logo and the words: "
    "markerless AR in the phone's browser."
)

LANDING_DESCRIPTION = (
    "Markerless AR in the phone's browser, with no app: QUAR Engine follows the camera "
    "from its picture and motion sensors, in Rust compiled to WebAssembly (about 300 KB)."
)


class FoundError(Exception):
    pass


def attribute(text):
    return html.escape(text, quote=True)


def json_ld(data):
    """A JSON-LD block. `</` is escaped so that no text can close the script."""
    text = json.dumps({"@context": "https://schema.org", **data}, ensure_ascii=False, indent=None)
    return '  <script type="application/ld+json">' + text.replace("</", "<\\/") + "</script>\n"


def site():
    return {"@type": "WebSite", "name": SITE_NAME, "url": SITE_URL}


def head_tags(path, title, description, kind, data):
    """The tags for the page at `path` (from the site's root, "" for the landing page).

    `kind` is Open Graph's type (website or article), `data` the page's
    structured data.
    """
    if not description or len(description) > 200:
        raise FoundError(f"{path or 'index.html'}: a description of 1 to 200 characters is wanted, not {len(description)}")
    url = SITE_URL + path
    image = SITE_URL + PREVIEW
    lines = [
        f'  <meta name="description" content="{attribute(description)}">',
        f'  <link rel="canonical" href="{attribute(url)}">',
        f'  <meta property="og:type" content="{kind}">',
        f'  <meta property="og:site_name" content="{SITE_NAME}">',
        f'  <meta property="og:title" content="{attribute(title)}">',
        f'  <meta property="og:description" content="{attribute(description)}">',
        f'  <meta property="og:url" content="{attribute(url)}">',
        f'  <meta property="og:image" content="{attribute(image)}">',
        '  <meta property="og:image:width" content="1200">',
        '  <meta property="og:image:height" content="630">',
        f'  <meta property="og:image:alt" content="{attribute(PREVIEW_ALT)}">',
        '  <meta name="twitter:card" content="summary_large_image">',
    ]
    return "\n".join(lines) + "\n" + json_ld(data)


def landing_tags(title, questions):
    """The landing page's tags: `title` its own, `questions` (question, answer) in plain words."""
    data = {
        "@type": "SoftwareSourceCode",
        "name": SITE_NAME,
        "description": LANDING_DESCRIPTION,
        "url": SITE_URL,
        "codeRepository": REPOSITORY,
        "programmingLanguage": ["Rust", "TypeScript", "JavaScript"],
        "runtimePlatform": "Web browsers, through WebAssembly",
        "license": "https://opensource.org/licenses/MIT",
        "copyrightHolder": {"@type": "Organization", "name": "Funway Interactive SRL"},
        "isAccessibleForFree": True,
    }
    tags = head_tags("", title, LANDING_DESCRIPTION, "website", data)
    if questions:
        tags += json_ld({
            "@type": "FAQPage",
            "mainEntity": [
                {"@type": "Question", "name": question, "acceptedAnswer": {"@type": "Answer", "text": answer}}
                for question, answer in questions
            ],
        })
    return tags


def demo_tags(name, title, description):
    """`title`: the demo's own; its page's <title> is `title | QUAR Engine`."""
    data = {
        "@type": "WebApplication",
        "name": title,
        "description": description,
        "url": SITE_URL + name,
        "applicationCategory": "MultimediaApplication",
        "browserRequirements": "A browser with WebAssembly and access to a camera",
        "isAccessibleForFree": True,
        "isPartOf": site(),
    }
    return head_tags(name, f"{title} | {SITE_NAME}", description, "website", data)


def tutorial_tags(name, page_title, headline, description, position):
    """`page_title`: the page's <title>; `headline`: the tutorial's own title."""
    path = f"tutorials/{name}"
    data = {
        "@type": "TechArticle",
        "headline": headline,
        "description": description,
        "url": SITE_URL + path,
        "inLanguage": "en",
        "proficiencyLevel": "Beginner",
        "position": position,
        "isPartOf": {"@type": "CollectionPage", "name": "Tutorials", "url": SITE_URL + "tutorials/"},
    }
    return head_tags(path, page_title, description, "article", data)


def tutorials_index_tags(page_title, description, tutorials):
    """`page_title`: the index's <title>; `tutorials`: (name, title) in order."""
    data = {
        "@type": "CollectionPage",
        "name": page_title,
        "description": description,
        "url": SITE_URL + "tutorials/",
        "isPartOf": site(),
        "hasPart": [
            {"@type": "TechArticle", "headline": heading, "url": SITE_URL + f"tutorials/{name}"}
            for name, heading in tutorials
        ],
    }
    return head_tags("tutorials/", page_title, description, "website", data)


NOT_INDEXED = '  <meta name="robots" content="noindex">\n'


def sitemap(paths):
    """The sitemap of the pages at `paths` (from the site's root)."""
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    lines += [f"  <url><loc>{html.escape(SITE_URL + path)}</loc></url>" for path in paths]
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


def llms_txt(intro, tutorials, demos):
    """`intro`: site/llms.md as it stands; `tutorials` and `demos`: (path, title, description)."""
    if not intro.startswith("# "):
        raise FoundError("site/llms.md: it should open with `# ` and the site's name")
    parts = [intro.rstrip("\n"), "", "## Tutorials", ""]
    parts += [f"- [{title}]({SITE_URL}{path}): {description}" for path, title, description in tutorials]
    parts += ["", "## Demos", ""]
    parts += [f"- [{title}]({SITE_URL}{path}): {description}" for path, title, description in demos]
    return "\n".join(parts) + "\n"
