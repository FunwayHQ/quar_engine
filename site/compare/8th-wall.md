---
title: An 8th Wall alternative? QUAR Engine and 8th Wall compared
heading: QUAR Engine and 8th Wall, compared
summary: 8th Wall's hosted platform closed in February 2026, and its world tracking is now a closed binary. QUAR Engine is open source throughout, world tracking included, and much younger. Here are the two side by side.
description: 8th Wall's hosted platform closed in February 2026 and its world tracking is now a closed binary. How QUAR Engine, open source throughout, compares, from each one's own pages.
published: 2026-12-14
checked: 2026-12-20
---

QUAR's makers wrote this page. What it says of 8th Wall is taken from 8th Wall's own pages and one news article, listed under [Sources](#sources) as they read on the day shown above. If something here is out of date, or unfair to 8th Wall, please [open an issue](https://github.com/FunwayHQ/quar_engine/issues).

## Side by side

| | QUAR Engine | 8th Wall |
|---|---|---|
| Licence | MIT, all of it, world tracking included | MIT, except world tracking (SLAM): a closed binary under a licence of its own, released in January 2026 |
| History | Young: version 0.7.0, December 2026 | Previously a paid service; Niantic bought it in 2022 |
| Image targets | Flat, and wrapped round cylinders and cones | Flat, cylindrical and conical |
| Faces | New in December 2026, as an optional module on Google's MediaPipe; seen working on an iPhone and an Android phone | Face effects |
| The sky | New in December 2026, as an optional module that runs 8th Wall's own sky model on Google's MediaPipe; seen on a phone once, at dusk, where bare branches came out blotchy | Sky effects |
| Hands | New in December 2026, as an optional module on Google's MediaPipe, with either camera. On a phone a watch first sat off the wrist, then on it, though often not squarely; on the latest try it sat better and stayed when the phone came close, but its strap was at times cut short, which has been put right since and not yet tried on a phone | Not included |
| Gaussian splats | New in December 2026, drawn by World Labs' Spark (MIT), which is hosted with the site: PLY or SPZ, from any trainer. A potted plant made here from a free (CC0) model stands on the floor at its real size, a shadow painted under it. Seen on an iPhone and an Android phone | In 8th Wall Studio: `.SPZ` splats exported from Niantic's Scaniverse app, up to 100 MB. They are not lit and cast no shadows |
| AR tied to places on a map | New in December 2026, an optional module: things at a latitude and longitude from the GPS and the compass, lined up with the room the engine follows, to a few metres; no visual positioning (VPS). Not yet tried on a phone | Not included (VPS and Maps) |
| Distances in metres | On the browser's own AR. On QUAR's engine, measured with the accelerometer: 2 to 7% long on replays of two iPhone recordings with a printed code of known size (version 0.7.0, not yet tried live on a phone; three live checks of the version before came out 7% short to 13% long). Before it has measured, a page can size the world roughly, by how high the phone is held, once the floor is found (not yet tried on a phone) | With its scale set to `absolute`, once the scale has been estimated; the default is `responsive` |
| Hosted platform and editor | None: a page is plain files on any HTTPS host | The hosted platform, its cloud editor and the web Studio closed on 28 February 2026. There is a desktop app |

8th Wall's README says it "is now community-driven".

## 8th Wall's world tracking

8th Wall's open-source release leaves out SLAM, the part that follows the phone through the room. Its licence page says SLAM "is not included in the open source package directly", and that the closed-source module can be added to the open-source engine. That module comes in the Distributed Engine Binary, released in January 2026 under the XR Engine License Agreement.

Under that licence you may not reverse engineer, decompile or disassemble the engine, modify it or make derivative works, or redistribute altered versions. Commercial use is allowed "as long as the value of your product does not derive entirely or substantially from the engine itself", and the engine itself, or a toolkit built on it, may not be sold. A compiled or packaged app has to show the engine's copyright notice and a link to its licence; in a web page the notice can already be seen.

QUAR's world tracking is in its repository with everything else, under the same MIT licence: it can be read, changed and shipped, in a product built on it too. How it is tested, against simulated rooms with known answers and on recordings from a phone, is in the [README](https://github.com/FunwayHQ/quar_engine#readme).

## Where 8th Wall is ahead

- **The sky and faces, with a record.** Sky effects and face effects are in its open-source engine. QUAR's face module, new in December 2026, has been seen working on two phones and measured on none; its sky module, newer still, has been seen on a phone once, at dusk.
- **A long record.** 8th Wall was a paid service before it was opened up, and Niantic bought it in 2022. QUAR is young: version 0.7.0 came out in December 2026, and its demos have been tried by eye on one iPhone and one Android phone.
- **An app to build in.** 8th Wall has a desktop app. QUAR has no editor: a page is HTML and JavaScript, written in whatever editor you use.

## What QUAR brings

- **All of it is open source.** The engine, world tracking included, and the SDK are under the MIT licence.
- **One page, two ways of tracking.** On an iPhone a page runs on QUAR's own engine. On an Android phone with Google's ARCore it runs on the browser's own AR (WebXR), in real metres, and on other phones on QUAR's engine again. The page is written once.
- **Small.** The engine is about {{size: engine}} of WebAssembly, gzipped. A page that places things also loads QUAR's AR session (about {{size: session}}) and Three.js (about {{size: three}}).
- **QR codes and pictures.** A QR code is read and located, so that something can stand on it at its real size; a picture is found and followed, flat or wrapped round a bottle or a cup.
- **Places on a map.** An optional module stands things at a latitude and longitude on the ground the engine has found, and keeps them there as the person walks: new, and not yet tried on a phone.
- **Three.js and A-Frame**, or the engine by itself, driven by any page: it takes camera frames and gives back the camera's pose.
- **Nothing leaves the phone.** The camera's picture is worked on in the page and sent nowhere.

## What QUAR does not have

- Time on phones for its modules. Faces have been seen working on an iPhone and an Android phone. On a phone a watch first sat off the wrist, then on it, though often not squarely, and better on the latest try; the fix that followed it has not been tried there, and the sky has been seen there once, at dusk; places on a map not yet.
- A visual positioning system (VPS). Things at places on a map are where the GPS says, to a few metres.
- An editor, a hosted platform or a package on npm. The [tutorials' starter](../tutorials/) is a download with everything a page needs.
- Much time on phones. As of December 2026 its demos have been tried by eye on one iPhone and one Android phone; most of what it does has been measured in simulated rooms and on recordings from a phone. [What works, and what does not yet](../#status) has the details.

## Coming from 8th Wall

QUAR's interface is its own, so a page is rewritten rather than converted: [From 8th Wall to QUAR, part by part](from-8th-wall.html) says what each part of a page becomes. If it is a Three.js or A-Frame scene, what it shows can stay; the AR around it changes. The tutorials begin with [Your first AR page](../tutorials/first-page.html) and go on to floors and tables, walls, [a tower on a QR code](../tutorials/qr-code.html) and [a label round a bottle](../tutorials/picture.html); [The same in A-Frame](../tutorials/aframe.html) builds the first two again as an A-Frame scene. QUAR finds the sky with the model 8th Wall's own sky effects ran; [A night sky over the roofs](../tutorials/sky.html) shows how a page uses it. Every [demo](../#demos) runs in the phone's browser.

## Sources

Each was read on the day this page was checked.

- [8th Wall's licence page](https://8thwall.org/docs/engine/license): what is under the MIT licence, and the engine binary: what it holds, what it leaves out, its licence.
- [8th Wall's blog post of 2 March 2026](https://8thwall.org/blog/8th-wall-open-source): the hosted platform closed on 28 February 2026; SLAM only in the binary.
- [8th Wall's repository](https://github.com/8thwall/8thwall), its README: "now community-driven", the MIT licence, the desktop app.
- [8th Wall's guide to image targets](https://8thwall.org/docs/engine/guides/image-targets): flat, cylindrical and conical targets.
- [8th Wall's guide to splats](https://8thwall.org/docs/studio/guides/splats): Studio imports `.SPZ` splats exported from Scaniverse, up to 100 MB; they are not lit and cast no shadows.
- [8th Wall's reference for configuring its tracking](https://8thwall.org/docs/api/engine/xrcontroller/configure): the `absolute` and `responsive` scales.
- [Road to VR, 10 March 2026](https://www.roadtovr.com/niantic-webar-platform-8th-wall-open-source/): the hosted services shut down; 8th Wall previously a paid service; Niantic bought it in 2022.
- For QUAR: [What works, and what does not yet](../#status) on the landing page, the [README](https://github.com/FunwayHQ/quar_engine#readme) and the [changelog](https://github.com/FunwayHQ/quar_engine/blob/main/CHANGELOG.md).
