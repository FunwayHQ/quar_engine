---
title: Build AR pages with Claude
summary: Ask Claude for an AR page in your own words. QUAR's skill tells it how to write one that works on an iPhone and on Android, in Claude Code or in the Claude app.
page: three-page.html
download: skill
---

QUAR has a skill for AI assistants: instructions, three starter pages and a script that copies QUAR's files into your site. With it, Claude starts from a page that QUAR's own tests run, keeps the rules that are easy to break (everything made before the tap, the session drawing the frames, what is placed held), and tells you how to serve the page and open it on a phone. It also says plainly what QUAR does not do yet, rather than write a page that pretends.

The finished page beside this text is the page Claude starts from: a ring where the middle of the view lands, and a Place button that stands a box there and keeps it in place. Claude makes it yours: your model, your buttons, your words.

<!-- page: three-page.html -->

## In Claude Code

The skill comes in a plugin, from QUAR's repository on GitHub. In Claude Code, add the repository as a marketplace and install the plugin:

```text
/plugin marketplace add FunwayHQ/quar_engine
/plugin install quar@quar-engine
```

Then, in the folder of your site, ask for what you want in your own words:

```prompt
Make an AR page where my phone stands chair.glb on the floor
at its real size, and I can turn it with two fingers. It has
to work on my iPhone and on an Android phone.
```

Claude uses the skill when the request is about AR in the browser. To call it by name, type `/quar:ar-pages` and the request after it.

It copies a starter page into your folder, or a tutorial's finished page where one fits (a model on the floor, fingers that move it, a picture on a wall, a QR code), and makes it yours. Then it runs the skill's script, which puts QUAR's files beside the page from GitHub, every one from the same commit: `quar/` (the AR session and the engine) and `vendor/` (Three.js, and A-Frame for an A-Frame page). The skill lets that one command run without asking you.

## Try it at a desk

A page needs no phone to start with. Serve the folder:

```sh
python3 -m http.server 8000
```

Then open the page with `?tracking=preview` at the end of its address, `http://localhost:8000/index.html?tracking=preview`: it runs in a made-up room instead of the camera's picture. Drag to look round, walk with W, A, S and D, and see that the ring lands and that what you place stays put. You can ask Claude to do this for you in a headless browser, where it has one.

The made-up room says how the page behaves, never how tracking does. Try it on the phones it is for before you hand it over.

## Put it online

A phone gives a page its camera and motion sensors only over HTTPS. Put the folder on any host of plain files (GitHub Pages, Netlify, Cloudflare Pages) and open its address on the phone. [Your first AR page](first-page.html) says more about getting a page onto a phone, and [Testing without a phone](testing.html) how to keep it working with tests.

## In the Claude app

The Claude app takes a skill as a zip. Download QUAR's:

<!-- starter: skill -->

Upload it as it is, without unpacking it: in the Claude app, **Customize**, then **Skills**, the **+** button, **Create skill**, then **Upload a skill**. Skills need code execution, which is under **Settings**, **Capabilities**. That is how Anthropic's help pages put it on 18 December 2026; the names may have moved since.

Then ask in a chat the same way. Claude writes the page in its sandbox and hands it to you to download. Whether QUAR's files come with it depends on what the sandbox may reach:

- On the Free, Pro and Max plans, its network reaches a list of sources that GitHub is on, though not every server of GitHub's. The skill's script then fetches QUAR's files through git from `github.com` alone, and Claude hands you the page with `quar/` and `vendor/` beside it, in one zip.
- On Team and Enterprise plans, what it may reach is your organisation's choice. Where it cannot reach GitHub, Claude hands you the page alone and says how to have QUAR's files: download the starter from the [tutorials' index](./), unpack it, and put the page beside its `index.html`.

> The skill has not yet been tried in the Claude app. Its route through git has been tried on a computer, not in the app's sandbox.

## What to ask for

The skill knows what QUAR's demos and tutorials do, and teaches Claude the session's options and the engine's. Ask for:

- a 3D model of yours on a floor or a table, at its real size, lit like the room where the browser measures the light;
- something hung on a wall, or stood on a QR code or a picture you print;
- moving, turning and sizing it with the fingers, and photos and video of what the phone sees;
- an A-Frame scene, a React page, or the engine driven by itself.

Faces, hands and the sky are optional modules the skill does not set up: their tutorials come with zips of their own, on the [tutorials' index](./).
