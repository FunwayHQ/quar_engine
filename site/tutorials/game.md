---
title: A game on your table
summary: A small game in React Three Fiber: cubes fall into a glass well on your table, steered by controls that go by how you see the well, with sounds made in code. It waits while tracking is lost.
page: table-game.html
project: table-game
download: game
---

A game in AR is a game whose board stands in the room. This one is small: a glass well 18 cm square on a table, and cubes falling into it. Slide and turn each piece as it falls; fill a layer of the well, and it clears.

Most of it is what any game needs: rules, a loop, controls and sound. What AR changes is where each of them comes from. The board stands on a surface the tracking found. The loop runs on the frames the session draws, so the game waits when they stop. Left and right are wherever you are standing, because you can walk round the board. This tutorial is about those changes.

It follows [Sticky notes in React](react.html), which says how QUAR's React layer runs a session. [Glasswell](../glasswell.html) is the same game grown larger: tipped pieces, a well twice as deep, layers by colour, and its own sounds.

## The project

Like the React tutorial, this one is a Vite project, with QUAR's npm package as a folder in it.

<!-- starter: game -->

Unpack it, and in its folder:

```sh
npm install
```

```sh
npm run dev
```

Open the address Vite prints with `?tracking=preview` at its end, and a made-up room stands in for a phone's camera: drag to look round, walk with W, A, S and D, and look down at the table.

<!-- page: table-game/package.json -->

The session is made as in the React tutorial, in `src/ar.ts`, and so are Vite's settings.

## A grid on a surface

The game knows nothing of metres or of the room. Its well is cells: three across, three deep and six layers high, each counted from 0.

<!-- code: table-game/src/rules.ts#grid -->

Its pieces are cells too: flat ones, of one to three cubes.

<!-- code: table-game/src/rules.ts#shapes -->

The well goes where an outline of its floor lands on level ground. `placeAt` turns what the outline landed on into a place: a side towards the phone, and a size. Towards the phone is back along the view and down the screen, laid flat on the table: looking straight down at the table, the view has no way back that is level, and the bottom of the screen is where the person is. Where the session knows real sizes (the browser's own AR, or the engine once it has measured distances from the phone's motion), the well is its real size. Before that, it is drawn as large as the real well would look from 70 cm: the engine's units are not metres yet.

<!-- code: table-game/src/Well.tsx#place -->

<!-- code: table-game/src/Well.tsx#outline -->

Once it is put down, `<Held>` keeps it there while the tracking puts its picture of the room right. Inside it is a group in which one unit is one cell, so everything drawn in the well is drawn in cells, and the controls can turn the view's directions into cells.

<!-- code: table-game/src/Well.tsx#well -->

<!-- code: table-game/src/Well.tsx#cells -->

<!-- code: table-game/src/Well.tsx#glass -->

## The rules, apart

The rules are a class with nothing in it about drawing or phones: which cells are filled, the falling piece, the score. That keeps them easy to test, and the 3D only reads them.

<!-- code: table-game/src/rules.ts#well -->

A move is a try: the piece goes only where every one of its cells fits.

<!-- code: table-game/src/rules.ts#fits -->

<!-- code: table-game/src/rules.ts#moves -->

When a piece cannot fall any further, it settles. Every full layer goes, and what lies above it comes down. Then a new piece comes in at the top, and if there is no room for it, the game is over.

<!-- code: table-game/src/rules.ts#settle -->

The cubes are drawn from the rules in every frame: one `InstancedMesh` for all of them, each layer in its own colour, so how high a cube lies is easy to read. A faint copy of the piece shows where it would land.

<!-- code: table-game/src/rules.ts#landing -->

<!-- code: table-game/src/Well.tsx#cubes -->

React holds the one game for the page, and reads its score as it changes.

<!-- code: table-game/src/App.tsx#game -->

<!-- code: table-game/src/App.tsx#score -->

<!-- code: table-game/src/App.tsx#state -->

<!-- code: table-game/src/App.tsx#put-down -->

## A loop on the frame's own time

A game usually runs on a timer. Here it runs in `useARFrame`, on the session's frames, and `frame.delta` is the time since the frame before, in seconds. Where the frames stop, the game stops with them: when the AR view ends, or when the page is put away.

<!-- code: table-game/src/rules.ts#time -->

A step longer than half a second is counted as half a second. A phone that stops drawing for a moment (a call, a notification pulled down) does not then drop the piece several layers at once.

## Waiting while the tracking has lost it

When the tracking loses the well, the person cannot see it, and nothing should fall meanwhile. That happens when the camera's picture is lost (`session.tracking` is `'lost'`), or when the engine does not know where the well is just now: it is on a part of the map the engine is not standing on, and `<Held>` says so through `onLocated`. The loop steps only while neither is the case, so the game goes on by itself once the camera finds the well again.

<!-- code: table-game/src/App.tsx#loop -->

A page out of sight waits as well, but does not go on by itself: the person may not be looking yet. "Go on" does that.

<!-- code: table-game/src/App.tsx#hidden -->

The coaching says what the tracking needs, the well's own words included.

<!-- code: table-game/src/App.tsx#hint -->

A new world (the AR view ended, or the tracking began again from nothing) has no well in it.

<!-- code: table-game/src/App.tsx#new-world -->

## Controls that go by the view

On a screen, left is left. Around a board in the room it is not: walk round to the far side of the well, and the side that was on your right is on your left. So the controls do not move the piece along the well's own axes. They move it the way you see it: right is whichever side of the well lies nearest the view's right, and away is the side nearest the way up the screen.

<!-- code: table-game/src/controls.ts#sides -->

The buttons and the fingers both say left, right, away and nearer, and `moves` turns those into the well's cells at the moment of the press.

<!-- code: table-game/src/App.tsx#moves -->

<!-- code: table-game/src/App.tsx#buttons -->

<!-- code: table-game/index.html#pad-style -->

## Fingers

A finger on the view does three things. A drag slides the piece, a cell for every 40 pixels. A tap turns it. A quick swipe down drops it.

The press is listened for in the capture phase, before anything else on the page hears it, and `takeEvent` marks it taken. In the made-up room a drag would otherwise turn the view at the same time. Presses on the page's own buttons are left to them (`isThePages`), and so is the mouse, which looks round the made-up room.

<!-- code: table-game/src/controls.ts#fingers -->

<!-- code: table-game/src/controls.ts#drag -->

<!-- code: table-game/src/controls.ts#lift -->

A slow drag down moves the piece nearer, and a quick one drops it: the time since the press tells them apart.

## Sound made in code

The sounds are made as they play, from a tone and how loud it is over time. Nothing is recorded or downloaded. A browser lets a page make sound only after a tap, so the sound is woken by the start button's tap and by putting the well down.

<!-- code: table-game/src/sound.ts#sound -->

<!-- code: table-game/src/App.tsx#sounds -->

Each tone rises from almost nothing in 5 ms and dies away exponentially. A tone that starts or stops at full volume clicks.

## What React costs

React, React DOM and React Three Fiber come to 121 KB, compressed as a web server sends them; QUAR's React layer adds 2 KB, and this game's own code 4 KB. The page loads Three.js ({{size: three}}) and QUAR's session ({{size: session}}) as well, as any page made with QUAR does, and the engine ({{size: engine}}) where it does the tracking. Written with Three.js alone, the same game would download about a fifth less.

## On a phone

`npm run build` writes the page to `dist/`. Put it on any HTTPS host, and open it on the phone. The README in the zip says how to serve `npm run dev` to an Android phone over a cable.

On an Android phone with ARCore, the browser's own AR does the tracking, and the well is its real size from the start. Elsewhere, the QUAR engine does. It finds a table top once the phone has moved a step sideways while looking at it, and only where there is something on the table to see. Move the phone side to side for a few seconds and it measures distances; a well put down before that keeps the size it was given against the room.

This finished page has not yet been tried on a phone; neither has Glasswell. In the made-up room, on the engine and in an emulated phone, the site's tests put the well down, play it, and turn a drag seen from the far side into a move the other way.
