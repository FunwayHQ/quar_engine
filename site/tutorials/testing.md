---
title: Testing without a phone
summary: Test an AR page on a computer, as often as you change it: Playwright drives Chromium through the page in a made-up room, on an emulated phone's own AR (Meta's IWER), and on QUAR's engine.
page: floors-and-tables.html
---

An AR page is tried on a phone at last, but not after every change: walking round a room to see whether a button still works is slow, and a phone in hand gives no record of what went wrong. This page tests [Floors and tables](floors-and-tables.html)'s page on a computer, three ways, with [Playwright](https://playwright.dev/), which opens a browser, presses its buttons and reads what it shows:

- **in a made-up room**: QUAR's desktop preview, a room drawn behind the page, walked with the keyboard;
- **on the browser's own AR**, as an Android phone with ARCore runs it: Meta's [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) plays the phone, in a furnished office of its own;
- **on QUAR's engine**, as an iPhone runs it: the browser's fake camera, to see the page start and run.

This site tests every tutorial's page and every demo these ways. None of it says how a page fares on a real phone (the light, the camera, the hand that holds it), only that it works as it should.

## What is in the starter

The starter has a folder `tests/` beside its pages:

- `package.json`, which names what the tests need from npm: Playwright, IWER and IWER's rooms;
- `playwright.config.mjs`, how Playwright runs;
- `serve.mjs`, a small web server for the starter's folder;
- `floors-and-tables.spec.mjs`, the tests.

To run them, you need [Node.js](https://nodejs.org/) 20 or later. In a terminal, in `tests/`, once:

```sh
npm install
```

```sh
npx playwright install chromium
```

and then, as often as you like:

```sh
npx playwright test
```

Playwright starts the server, opens a Chromium for each test, and says which passed. `npx playwright test --headed` shows the browser as it goes.

## The setup

What the tests need from npm, at the versions this site tests with:

<!-- page: tests/package.json -->

Playwright opens the page in a Chromium the size of a phone (390 by 844, as an iPhone 13 is), with touch, the camera allowed, and two switches: a camera of the browser's own, which shows a moving test pattern, and WebGL drawn by the processor where there is no graphics chip, as on a server. It starts the web server first, for the folder above `tests/`:

<!-- code: tests/playwright.config.mjs#config -->

The server is any server of static files; this one is a few lines of Node, so that nothing else is needed. The one thing it must get right is what each file is: a browser compiles QUAR's engine (`.wasm`) as it downloads only if the server says it is WebAssembly.

<!-- code: tests/serve.mjs#types -->

<!-- page: tests/serve.mjs -->

## Reading the page

A test reads the page in the page, with `page.evaluate`. Every finished page of these tutorials puts its session on `window.ar`, for this and for a look from the browser's console, and the session knows what it holds (`session.held`):

<!-- code: tests/floors-and-tables.spec.mjs#read -->

A page that fails says so in its console, often without anything on the screen changing. Each test collects the page's errors and fails if there are any:

<!-- code: tests/floors-and-tables.spec.mjs#watch -->

The start button is pressed as a person presses it, and the start screen goes:

<!-- code: tests/floors-and-tables.spec.mjs#start -->

## In the made-up room

`?tracking=preview` in the address runs the page in QUAR's made-up room (see [Your first AR page](first-page.html)): a room with a floor 1.5 m below where the phone starts, a table 75 cm high ahead, and walls. A drag turns the view, and W A S D walk. The room finds its floor, its table and its walls as a phone would, once they have been in view a moment, and its hit tests land on them. The test looks down at the table, places a box, walks a step aside and checks that the box has not moved:

<!-- code: tests/floors-and-tables.spec.mjs#room -->

Since the room is made up, its sizes are known exactly, and the test can ask for them to the millimetre.

## On an emulated phone

IWER stands in for the browser's own AR: a page that asks for an AR session gets one, with hit tests, anchors and planes, from a phone that is not there. Its environment module (`@iwer/sem`) gives it rooms to stand in, with floors, walls and furniture for its hit tests to meet: here a small office, whose floor lies 1.55 m below the phone. IWER is put into the page before the page's own code runs (`addInitScript`), and told what kind of device to be:

<!-- code: tests/floors-and-tables.spec.mjs#phone -->

The phone is moved by setting where it is and how it is turned (`window.xrDevice`), and the page follows as it would follow a phone in a hand. IWER draws its view over the page, where a phone shows the page over its view, so buttons are pressed in the page itself:

<!-- code: tests/floors-and-tables.spec.mjs#webxr -->

IWER does not show the camera's picture (the office is drawn plainly), and it plays ARCore's interface, not ARCore: whether the real thing finds the same floor is for a phone to say.

## On QUAR's engine

`?tracking=engine` runs the page on QUAR's engine, on the browser's fake camera. Its moving pattern gives the engine nothing to map, so this test only says that the page starts on the engine, in a worker as on a phone with Chrome, and runs without an error:

<!-- code: tests/floors-and-tables.spec.mjs#engine -->

This site goes further: its tests draw a made-up room with a little renderer of their own and hand it to the page in place of the camera, so that the engine tracks it, finds its floor and its walls, and things placed stay put. That renderer is part of this site's own tests, not of the starter.

## Your own page

To test a page of your own, copy `floors-and-tables.spec.mjs`, change the address, and say what your page should do: where things go, what the hint says, what a button changes. Keep each test to one way of running, so that a failure says which.

When a test fails, Playwright says which line and why; `npx playwright show-report` shows each test step by step, with the page as it was.

> These tests run on this site's own computers with every change. The finished page they test has not yet been tried on a phone; the demos it is made from have.

<!-- page: tests/floors-and-tables.spec.mjs -->

Next: glasses on a face, through the front camera.
