---
title: Build AR pages with Codex and ChatGPT
summary: The same skill in OpenAI's Codex, installed from QUAR's repository, and what ChatGPT can do with it so far. For any other assistant, the pages QUAR keeps for them.
page: three-page.html
download: skill
---

QUAR's skill for AI assistants is written to the open standard for skills that Codex and ChatGPT read as well as Claude: a folder with a `SKILL.md`, three starter pages and a script that copies QUAR's files into your site. [Build AR pages with Claude](with-claude.html) says what it does. The finished page beside this text is the page it starts from.

## In Codex

QUAR's repository is a marketplace for Codex too. Add it from a terminal:

```sh
codex plugin marketplace add FunwayHQ/quar_engine
```

Then, in Codex, type `/plugins`, choose QUAR and install it, and start a new session in the folder of your site. Ask for what you want in your own words:

```prompt
Make an AR page where my phone stands chair.glb on the floor
at its real size. It has to work on my iPhone and on an
Android phone.
```

Codex runs commands in a sandbox that keeps them off the network, and the skill's script fetches QUAR's files from GitHub. When it tries, Codex asks you to let it reach the network. To let every command of a session reach it, start Codex this way instead:

```sh
codex -c sandbox_workspace_write.network_access=true
```

Without the network, the skill writes the page all the same and tells you how to have QUAR's files: download the starter from the [tutorials' index](./), unpack it, and put the page beside its `index.html`.

To try the page at a desk, serve the folder and open it with `?tracking=preview`, as [the tutorial on Claude](with-claude.html#try-it-at-a-desk) shows.

> The plugin has not yet been tried in Codex. Its manifest follows OpenAI's documentation as it stood on 18 December 2026, and QUAR's tests check it against that, not against Codex itself.

## In ChatGPT

ChatGPT takes a skill as a zip, where it offers skills. Download QUAR's:

<!-- starter: skill -->

OpenAI's help pages (18 December 2026) put the upload under **Skills**, **Add**, then **Upload from your computer**, for Business, Enterprise, Healthcare and Edu workspaces, as the workspace allows; they do not name other plans. They do not say whether a skill may run its script there, nor what its sandbox may reach. Expect the page, and the starter for QUAR's files.

QUAR is not in ChatGPT's directory of apps and plugins, and has not been offered to it.

> The skill has not yet been tried in ChatGPT.

## Any other assistant

QUAR's site keeps a page for language models, [llms.txt](../llms.txt): what QUAR is, what has been tried where, and every tutorial, demo and comparison, each with its address. Point an assistant at it, then at the tutorial nearest what you want; every piece of code in the tutorials is cut from a finished page the site's tests run. The skill's own folder is in QUAR's repository, under `plugins/quar/skills/ar-pages/`, and the zip above holds the same files.
