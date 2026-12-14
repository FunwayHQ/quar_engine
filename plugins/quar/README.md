# QUAR for Claude Code

A Claude Code plugin with one skill, `ar-pages`, for building augmented
reality web pages with [QUAR](https://github.com/FunwayHQ/quar_engine): a
cube on the floor, a picture on a wall, a scene in A-Frame, or a page that
drives QUAR's tracker itself. QUAR runs on the browser's own AR where an
Android phone has it, and on its own engine (Rust compiled to WebAssembly)
everywhere else, the iPhone included.

## Install

In Claude Code:

```text
/plugin marketplace add FunwayHQ/quar_engine
/plugin install quar@quar-engine
```

From a shell, checking out only the plugin's folders:

```bash
claude plugin marketplace add FunwayHQ/quar_engine --sparse .claude-plugin plugins
claude plugin install quar@quar-engine
```

## Use

Ask for what you want in your own words ("a page where my phone stands a
cube on the floor and keeps it there"), or call the skill by name:
`/quar:ar-pages`. Claude starts from one of the skill's starter pages, which
QUAR's own tests run on both back ends, copies QUAR's files into your site
with `scripts/get-quar.mjs` (QUAR is not on npm or a CDN), and tells you how
to serve the page over HTTPS and open it on a phone.

## What is in it

- `skills/ar-pages/SKILL.md`: how to build a page, and the rules that are
  easy to break, each with its reason.
- `skills/ar-pages/references/`: the AR session in full, A-Frame, the engine
  by itself, hosting and trying pages on phones, and what QUAR does not do
  yet.
- `skills/ar-pages/assets/`: the starter pages (Three.js, A-Frame, the
  engine by itself).
- `skills/ar-pages/scripts/get-quar.mjs`: copies QUAR into a site, from
  GitHub at one commit, or from a checkout (`--from`).
- `evals/`: cases for `claude plugin eval`, outside the skill's folder so that the skill under test cannot read its graders.

The plugin has no version of its own: it follows the main branch of the
repository, as get-quar.mjs does. MIT licence, as QUAR.
