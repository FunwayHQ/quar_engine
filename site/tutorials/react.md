---
title: Sticky notes in React
summary: A Vite project in React and React Three Fiber: notes written in a form, stuck on the walls of a room, listed beside the view and chosen with a tap. QUAR's React layer runs the session.
page: sticky-notes.html
project: sticky-notes
download: react
---

The tutorials before this one write plain JavaScript, or A-Frame's HTML. Many web developers write React, and draw 3D in it with [React Three Fiber](https://r3f.docs.pmnd.rs/), which describes a Three.js scene as React components. QUAR comes with a layer for it, `quar-engine/react`: the AR session runs inside React Three Fiber's `<Canvas>`, and the rest of the page reads how it stands through hooks.

This page lets you write short notes and stick them on the walls of a room. The notes are React state. The form, the list beside the view and the notes on the walls are all made from that state, as anything else in React is.

## The project

This tutorial is a Vite project, not a page in the starter: React and React Three Fiber come from npm, and Vite builds the page. The zip holds the project, and QUAR's npm package as a folder in it.

<!-- starter: react -->

Unpack it, and in its folder:

```sh
npm install
```

```sh
npm run dev
```

You need Node.js 20.19 or later. Vite prints the page's address. Open it with `?tracking=preview` at its end, and a made-up room stands in for a phone's camera: drag to look round, and walk with W, A, S and D.

QUAR is not on npm yet, so the project installs it from its own folder, `quar-engine/`: in `package.json`, `"quar-engine": "file:./quar-engine"`. Once it is on npm, `npm install quar-engine` puts the version from npm in its place, and the folder can go. Nothing else in the project changes.

<!-- page: sticky-notes/package.json -->

The package has three parts a page imports. `quar-engine` is the AR session, as `quar-sdk.js` was in the other tutorials. `quar-engine/react` is the React layer. `quar-engine/load` loads the engine, compiled to WebAssembly, and makes the worker its tracker runs in.

## Vite's settings

The engine's WebAssembly and the worker's script are files beside the package's own. The package finds them with `new URL(..., import.meta.url)`, which Vite sees, and copies each file into the built page. That only works if Vite serves the package as it is: by default it bundles each dependency into one file beforehand, and the files beside it are lost. So:

<!-- code: sticky-notes/vite.config.js#config -->

## One session for the page

`createAR` makes a store for one AR session. It is made once, outside any component, because the session belongs to the page, not to a render:

<!-- code: sticky-notes/src/ar.ts#store -->

The store takes the session's options, as `ARSession.create` did, except the renderer, the scene and the camera: those are the `<Canvas>`'s own. Nothing is made yet. The session is made when the canvas is there, and nothing starts until a tap.

`preferenceFromAddress` reads `?tracking=` from the address: `preview` for the made-up room, and `engine` or `webxr` to choose the tracking on a phone that offers both.

## The stage and the canvas

React Three Fiber's `<Canvas>` makes the renderer, the scene and the camera. `<AR>` goes inside it and makes the session from them:

<!-- code: sticky-notes/src/App.tsx#stage -->

The stage is the element that holds the canvas and the page's own controls, given to the store as a ref (`ref={ar.stage}`). On the QUAR engine the session puts the camera's picture in it, behind the canvas. On Android's own AR it is shown over the AR view, so the buttons in it keep working there. It fills the screen:

<!-- code: sticky-notes/index.html#stage-style -->

Three things on the `<Canvas>`:

- `flat` turns off tone mapping, so a note's yellow is drawn the yellow it is;
- `style={{ pointerEvents: 'none' }}` lets presses through the canvas to the stage, which the made-up room and the session listen on;
- the camera's near plane at a centimetre: the session sets the camera's view itself, and keeps what is given.

Inside `<AR>`, `<Surfaces />` outlines the floors, table tops and walls found, and `<Pointer />` draws a headset's pointer (nothing on a phone).

`<AR>` runs the session from React Three Fiber's own frame loop. In every frame it puts the camera and everything held where they are first, then calls React Three Fiber's `useFrame` callbacks, then draws.

## How the session stands, in React

`useAR(ar)` is a hook that gives how the session stands, and the component renders again whenever that changes:

<!-- code: sticky-notes/src/App.tsx#state -->

- `session` is the session, once the canvas has made it; `null` until then.
- `running` is true from the start to the end of the AR view, and `starting` while it starts.
- `error` is why it could not start or keep going, with a message written for the person holding the phone.
- `aiming` says whether a `<Reticle>` lands on something now.

The notes are plain React state, and so are the words being written, the colour chosen and the note chosen.

## Starting

A phone hands over the camera and the motion sensors only from inside a tap, so `ar.start()` is called in the button's click handler itself, with nothing awaited before it:

<!-- code: sticky-notes/src/App.tsx#start -->

The button stays disabled until the session is made. `start()` rejects when the session cannot start, and the reason is kept in `error` too: the page shows it from there.

## Where a note would go

A note is 15 cm square, as large as a big sticky note:

<!-- code: sticky-notes/src/Note.tsx#size -->

`<Reticle>` is a group that the session puts where the person aims: the middle of the view on a phone, a controller's ray on a headset. `on="upright"` keeps it to walls. Its +Y is the surface's normal, so a square laid flat in it lies on the wall:

<!-- code: sticky-notes/src/Note.tsx#outline -->

Where the reticle lands is `ar.aim`, an `ARHit` (its position and normal in the session's world), and `useAR(ar).aiming` says whether it lands at all. The reticle hides itself where nothing is hit.

## A note on the wall

A note in the list knows its words and colour, and where it hangs, if it hangs anywhere:

<!-- code: sticky-notes/src/notes.ts#note -->

Stick it reads where the reticle is, and turns it into a place for a note: on the wall, facing out of it, and upright. `wallAxes` gives the wall's axes from the hit's normal and the room's up, so that a note stuck with the phone tilted still hangs straight:

<!-- code: sticky-notes/src/notes.ts#on-the-wall -->

<!-- code: sticky-notes/src/App.tsx#stick -->

`ar.aim` is read when the button is pressed, not kept in state: it changes every frame, and the page needs it only then.

Each note with a place is drawn by `StuckNote`, inside a `<Held>`:

<!-- code: sticky-notes/src/Note.tsx#stuck -->

`<Held>` is a group that the session keeps where it is in the world. The engine puts its own estimate of the room right as it goes (it finds a wall again, it measures distances), and something left at a fixed position would end up beside the wall it was stuck on. Held, it stays on the wall. It must sit straight inside `<AR>`, not in a group that moves. Given a new `position` or `quaternion`, it is let go and held again there.

The words are drawn on a canvas, and the canvas is the note's texture. React draws it again whenever the words or the colour change:

<!-- code: sticky-notes/src/Note.tsx#texture -->

<!-- code: sticky-notes/src/Note.tsx#draw -->

> On the QUAR engine the world is in the engine's own units until it has measured distances (tutorial 8). Until then a note's 15 cm is a guess, and a note can come out larger or smaller than a real one. On Android's own AR, the world is in metres from the start.

## The form and the list

The form is an ordinary React form: Enter in the field sticks the note, as the button does. The button is disabled while the reticle lands nowhere:

<!-- code: sticky-notes/src/App.tsx#write -->

The list is a `<details>` element: a row for each note, with its words, and buttons to take it down, stick it again where the reticle is, or throw it away. A note's words are a button that chooses it, and the note chosen stands out from its wall:

<!-- code: sticky-notes/src/App.tsx#list -->

Taking a note down, sticking it again and throwing it away are each a new array of notes:

<!-- code: sticky-notes/src/App.tsx#change -->

A note taken down leaves the scene, because `StuckNote` is rendered only for notes with a place. `<Held>` lets go of its group when React removes it.

## Kept on the device

The notes' words and colours are kept in the browser's `localStorage`, and come back on the next visit:

<!-- code: sticky-notes/src/notes.ts#kept -->

<!-- code: sticky-notes/src/App.tsx#keep -->

Where the notes hang is not kept. Each session is a world of its own, laid out from where the phone was when it started, so a place in one means nothing in the next. When the AR view ends, or the tracking begins afresh, every note comes off its wall and stays in the list, ready to be stuck again:

<!-- code: sticky-notes/src/App.tsx#new-world -->

## Choosing a note with a tap

A tap on a note in the view chooses it, as its words in the list do. The canvas lets presses through, so the page listens on the stage. A tap is a press that hardly moves and lifts quickly (`isTap`), and a press on the page's own buttons and fields is theirs (`isThePages`):

<!-- code: sticky-notes/src/tap.ts#tap -->

`session.lineOfSight` gives the line from the camera through a point of the view, in the session's world, whichever way the session tracks. A Three.js raycaster along it finds the nearest note hit:

<!-- code: sticky-notes/src/tap.ts#note-at -->

<!-- code: sticky-notes/src/App.tsx#choose -->

React Three Fiber has pointer events of its own on meshes (`onClick`), but they work from the canvas, which lets presses through here, and they do not know how the session draws the view. The line of sight does.

## What to do next

`useCoaching` gives the session's advice, as `Coaching` did in tutorial 8: to slow down, to point at something with more detail, to move the phone a little to the side so that a wall can be found. Where it has nothing to say, the page says what to do here:

<!-- code: sticky-notes/src/App.tsx#hint -->

## On a phone

`npm run build` type-checks the project and writes the page to `dist/`: the page, one script with React, React Three Fiber, Three.js and QUAR in it, the engine's WebAssembly and the tracker's worker. Put `dist/` on any HTTPS host, as in the first tutorial: a phone gives the camera only to a page served over HTTPS. The paths in it are relative, so it works from any folder of a site.

On Android, over a USB cable, Chrome's port forwarding serves `npm run dev` to the phone as `localhost`: forward port 5173 to `localhost:5173`, and open `http://localhost:5173/` in Chrome on the phone.

The site's tests build this project from the zip, as you would, and run it in the made-up room and on the QUAR engine. They run the finished page on the site, built from the same files, in the made-up room, on the QUAR engine and on an emulated phone with Android's AR. QUAR's own React demos, sticky notes and a room planner, are written the same way. None of them has been tried on a phone yet.

Next, the last one: the QUAR engine by itself, without the session, and recording a session to report a tracking problem.
