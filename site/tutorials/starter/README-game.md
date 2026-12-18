# A game on your table

The finished project of QUAR's tutorial "A game on your table"
(https://engine.quar.pro/tutorials/game.html): cubes falling into a glass
well on a table, steered by fingers and buttons that go by how you see the
well, with sounds made in code. React, React Three Fiber and QUAR.

## Running it

You need Node.js 20.19 or later (Vite 8 asks for it). In this folder:

    npm install
    npm run dev

Then open the address Vite gives, with `?tracking=preview` at its end, on
this computer: a made-up room stands in for a phone's camera. Drag to look
round, and walk with W, A, S and D.

## On a phone

A phone gives the camera and the motion sensors only to a page served over
HTTPS (or from localhost). `npm run build` writes the page to `dist/`; put
that folder on any HTTPS host (GitHub Pages will do). On Android, over a USB
cable, Chrome's port forwarding (chrome://inspect/#devices) from port 5173
to localhost:5173 serves `npm run dev` to the phone as localhost.

## QUAR

QUAR is not on npm yet. Its package is here, in `quar-engine/`, and
package.json installs it from that folder:

    "quar-engine": "file:./quar-engine"

Once it is on npm, run `npm install quar-engine`, which puts the version from
npm in package.json in its place, then delete `quar-engine/`.

`quar-engine/` is the package as QUAR's site carries it: ES modules only (the
CommonJS build is left out, and so are the package.json's `main` and
`require` that name it), with the engine in `engine/`. SOURCE.txt says where
and when these files were put together.

## Licences

QUAR is MIT (quar-engine/LICENSE). React, React Three Fiber, Three.js and
Vite come from npm under their own licences (all MIT).
