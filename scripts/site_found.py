"""What the site's pages say about themselves to search engines, to apps
that show a preview of a shared link, and to AI assistants.

Called by scripts/build-site.py. It writes, for every page:

- a description, the page's address on the site (canonical), and a link
  preview (Open Graph, with Twitter's card type): title, description and
  a picture;
- structured data (JSON-LD): the landing page as source code, with its
  questions and answers (site/questions.md, also shown on the page), a demo
  as a web application, a tutorial as a technical article, the tutorials'
  index as a collection, a comparison with another engine as an article
  with the day it was checked;

and for the site:

    docs/sitemap.xml   every page worth finding (not the tutorials' finished
                       pages, which are marked not to be indexed)
    docs/llms.txt      what QUAR is, for AI assistants (llmstxt.org): the
                       text of site/llms.md, then the tutorials, the
                       comparisons and the demos
    docs/robots.txt    every page open to crawlers, and where the sitemap is
                       (the tutorials' finished pages say for themselves that
                       they are not to be indexed, which a crawler barred
                       from them could not read)
    docs/CNAME         the site's host, which GitHub Pages serves it at

The site's address is SITE_URL, in this one place. A sitemap has no dates:
a page's last change would be the commit that holds the sitemap, which the
sitemap cannot name, and a date that is not right is worse than none.

The site is the whole of its host (engine.quar.pro, since 2026-12-15), so
robots.txt and llms.txt are at the host's root, where crawlers and
assistants look for them. Until then it lived at funwayhq.github.io/quar_engine/,
where the root is not this site's, and there was no robots.txt.
"""
import html
import json

SITE_URL = "https://engine.quar.pro/"
REPOSITORY = "https://github.com/FunwayHQ/quar_engine"
SITE_NAME = "QUAR Engine"
# Who holds the copyright (LICENSE), and so who speaks on the site's pages.
HOLDER = {"@type": "Organization", "name": "Funway Interactive SRL"}

# The link preview's picture: one for the whole site, 1200 x 630 as link
# previews show them, made by tests/site/make-preview.mjs (its words are
# described here: change both together).
PREVIEW = "assets/quar-preview.jpg"
PREVIEW_ALT = (
    "A toy rocket standing on a table in a drawn room, beside the QUAR logo and the words: "
    "markerless AR in the phone's browser."
)

LANDING_DESCRIPTION = (
    "An open-source WebAR SDK for markerless AR in the phone's browser, on iPhone and Android, "
    "with no app. Its engine is Rust compiled to WebAssembly, under 300 KB."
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


def landing_tags(title, questions, version):
    """The landing page's tags: `title` its own, `questions` (question, answer) in plain words, `version` the newest release."""
    data = {
        "@type": "SoftwareSourceCode",
        "name": SITE_NAME,
        "description": LANDING_DESCRIPTION,
        "url": SITE_URL,
        "codeRepository": REPOSITORY,
        "version": version,
        "programmingLanguage": ["Rust", "TypeScript", "JavaScript"],
        "runtimePlatform": "Web browsers, through WebAssembly",
        "license": "https://opensource.org/licenses/MIT",
        "copyrightHolder": HOLDER,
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


def comparison_tags(path, page_title, headline, description, published, checked):
    """A comparison with another engine. `page_title`: its <title>; `headline`: its h1;
    `published` and `checked`: days as YYYY-MM-DD, the second when what it says of the
    other was last checked against its sources."""
    data = {
        "@type": "Article",
        "headline": headline,
        "description": description,
        "url": SITE_URL + path,
        "inLanguage": "en",
        "datePublished": published,
        "dateModified": checked,
        "author": HOLDER,
        "isPartOf": site(),
    }
    return head_tags(path, page_title, description, "article", data)


def technical_tags(path, page_title, headline, description, published, checked):
    """The page on how QUAR is built, and each note on how it works. `page_title`: its <title>; `headline`: its h1;
    `published` and `checked`: days as YYYY-MM-DD, the second when what it says was
    last checked against the code."""
    data = {
        "@type": "TechArticle",
        "headline": headline,
        "description": description,
        "url": SITE_URL + path,
        "inLanguage": "en",
        "datePublished": published,
        "dateModified": checked,
        "author": HOLDER,
        "about": {"@type": "SoftwareSourceCode", "name": SITE_NAME, "codeRepository": REPOSITORY},
        "isPartOf": site(),
    }
    return head_tags(path, page_title, description, "article", data)


NOT_INDEXED = '  <meta name="robots" content="noindex">\n'


def sitemap(paths):
    """The sitemap of the pages at `paths` (from the site's root)."""
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    lines += [f"  <url><loc>{html.escape(SITE_URL + path)}</loc></url>" for path in paths]
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


def robots_txt():
    """Every page may be crawled; the sitemap is named in full, as robots.txt wants it."""
    return f"User-agent: *\nAllow: /\n\nSitemap: {SITE_URL}sitemap.xml\n"


def cname():
    """The host of SITE_URL, as GitHub Pages reads it from the site's root (a site at a path of a host cannot have one).

    Written as GitHub writes it when the domain is set in the repository's
    settings (without a line's end), so that the two never differ.
    """
    host = SITE_URL.split("://", 1)[1]
    if not host.endswith("/") or "/" in host[:-1]:
        raise FoundError(f"SITE_URL {SITE_URL}: a site with a CNAME is the whole of its host")
    return host[:-1]


def llms_txt(intro, tutorials, compared, demos, built=()):
    """`intro`: site/llms.md as it stands; the rest: (path, title, description), listed under their headings
    (`built`: the page on how QUAR is built, then the notes on how it works, first)."""
    if not intro.startswith("# "):
        raise FoundError("site/llms.md: it should open with `# ` and the site's name")
    parts = [intro.rstrip("\n")]
    for heading, pages in (("How it is built", built), ("Tutorials", tutorials), ("Comparisons", compared), ("Demos", demos)):
        if pages:
            parts += ["", f"## {heading}", ""]
            parts += [f"- [{title}]({SITE_URL}{path}): {description}" for path, title, description in pages]
    return "\n".join(parts) + "\n"
