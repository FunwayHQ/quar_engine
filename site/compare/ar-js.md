---
title: An AR.js alternative? QUAR Engine and AR.js compared
heading: QUAR Engine and AR.js, compared
summary: AR.js finds printed markers, pictures and places on a map. QUAR Engine follows the room itself, so that things stand on a floor, a table or a wall with no marker. Both are open source and run in the phone's browser. Here are the two side by side.
description: AR.js finds printed markers, pictures and places on a map; QUAR Engine follows the room itself, with no marker. How the two compare, from each one's own pages.
published: 2026-12-20
checked: 2026-12-20
---

QUAR's makers wrote this page. What it says of AR.js is taken from AR.js's own pages, listed under [Sources](#sources) as they read on the day shown above. Where a row says a thing is not mentioned, those pages say nothing of it, which does not prove AR.js cannot do it. If something here is out of date, or unfair to AR.js, please [open an issue](https://github.com/FunwayHQ/quar_engine/issues).

## Side by side

| | QUAR Engine | AR.js |
|---|---|---|
| Licence | MIT, all of it | MIT for its own code. Its README says the ARToolKit library it tracks with, artoolkit5-js, is under the LGPL version 3 with an additional permission |
| History | Young: version 0.7.6, December 2026 | Created by Jerome Etienne, and now maintained by the AR.js organisation on GitHub and its community. Version 3.4.8, March 2026 |
| Things on a floor, a table or a wall, with no marker | Yes: the engine follows the room, finds floors, table tops and walls, and keeps what is placed where it was put | Not mentioned |
| Markers | QR codes, read and located, so that something stands on one at its real size | ARToolKit's markers: Hiro, barcodes and patterns of your own |
| Pictures | Found and followed, flat or wrapped round a bottle or a cup, from the picture itself | Image tracking (natural feature tracking), from files describing the picture, made beforehand with a separate tool, the NFT Marker Creator |
| Places on a map | New in December 2026, an optional module: things at a latitude and longitude, from the GPS and the compass lined up with the room the engine follows; not yet tried on a phone | Location-based AR, from GPS, the accelerometer and the compass. Its pages recommend its newer project, LocAR.js, for it |
| The browser's own AR (WebXR) | On Android phones with Google's ARCore a page runs on it, in real metres; elsewhere on QUAR's engine | Not mentioned |
| Distances in metres | On the browser's own AR. On QUAR's engine, measured with the accelerometer once the phone has been slid side to side: a printed code of 14.5 cm read 14.9, 15.2 and once 22.8 on an iPhone (version 0.7.2, live; what caused the last has been mended since); on replays close to that code typically 5% off, once 42% | Not mentioned |
| 3D libraries | Three.js, A-Frame 1.8 and React Three Fiber | A-Frame and three.js; its 3.4.7 needs A-Frame 1.6.0 |
| Faces, hands, feet and Gaussian splats | New in December 2026, as optional modules (faces and hands on Google's MediaPipe, feet on Google's Objectron; splats drawn by World Labs' Spark) | Not mentioned |
| Photos and video of the AR view | Built into its AR session | Not mentioned |
| On phones | Its demos tried by eye on one iPhone and one Android phone | In its words, "It works on every phone with webgl and webrtc" and "runs efficiently even on phones" |

## What each is for

AR.js finds things it has been told to look for: a printed marker, a picture it has descriptor files for, or a place given by its latitude and longitude. Its pages say markers "are very stable but limited in shape, color and size", and that marker tracking "is very lightweight, while Image Tracking is more CPU consuming".

QUAR follows the room. Its engine works out how the phone moves from the camera's picture, helped by the gyroscope, maps what it sees, and finds the floors, table tops and walls in that map, so that a page can stand a thing on the floor where the person points and keep it there as they walk round it. It also finds QR codes and pictures, but nothing has to be printed for it to work.

## Where AR.js is ahead

- **Printed markers.** Hiro, barcode and pattern markers, light to track by AR.js's own account. QUAR reads QR codes, but not ARToolKit's markers.
- **Places on a map, for longer.** AR.js puts things at places given by latitude and longitude, from the phone's GPS and compass, and has a newer project for it, LocAR.js. QUAR's module for it is new (December 2026) and has not yet been tried on a phone.
- **A longer record, and on npm.** AR.js is maintained by an organisation and its community, and is published on npm as `@ar-js-org/ar.js`. QUAR is young, its demos have been tried by eye on one iPhone and one Android phone, and it is not on npm yet.

## What QUAR brings

- **No marker.** Things stand on floors and table tops and hang on walls, found by the engine as the phone moves; what is placed is kept on anchors, which move with the map when the engine puts it right.
- **One page, two ways of tracking.** On an Android phone with Google's ARCore a page runs on the browser's own AR (WebXR); on an iPhone, and on other phones, on QUAR's engine. The page is written once.
- **Pictures from the picture itself.** A picture is registered in the page from the image, with no files to make beforehand, and can be a label round a bottle or a cup.
- **Distances in metres**, from the accelerometer on QUAR's engine, and from the browser on its own AR.
- **Places on a map, in the room.** QUAR's location module lines the GPS and the compass up with the tracking, so a thing at a latitude and longitude stands on the ground the engine has found, and stays put to a centimetre or two as the person walks round it, while the GPS says where it is to a few metres.
- **More around it.** Photos and video of the AR view, a React layer, the page's controls in a headset's view, and optional modules for faces, hands, feet, places on a map and Gaussian splats.

## What QUAR does not have

- ARToolKit's printed markers.
- A package on npm. The [tutorials' starter](../tutorials/) is a download with everything a page needs.
- Much time on phones. As of December 2026 its demos have been tried by eye on one iPhone and one Android phone; most of what it does has been measured in simulated rooms and on recordings from a phone. [What works, and what does not yet](../#status) has the details.

## Choosing, or using both

A page whose AR hangs on a printed marker is AR.js's ground, and for places on a map AR.js has the longer record. A page that puts things in the room with no marker, on a floor, a table or a wall, is QUAR's, and so is one that stands things at places on a map on the ground it finds there. QUAR's interface is its own, so a page moves over by being rewritten; if it is an A-Frame or three.js scene, what it shows can stay. The tutorials begin with [Your first AR page](../tutorials/first-page.html), and go on to [A-Frame](../tutorials/aframe.html), [QR codes](../tutorials/qr-code.html), [pictures](../tutorials/picture.html) and [things at places on a map](../tutorials/places.html).

## Sources

Each was read on the day this page was checked.

- [AR.js's repository](https://github.com/AR-js-org/AR.js), its README: the licences, who created it and who maintains it, the builds and the npm package.
- [AR.js's licence](https://github.com/AR-js-org/AR.js/blob/master/LICENSE): the MIT licence.
- [AR.js's releases](https://github.com/AR-js-org/AR.js/releases): version 3.4.8, 16 March 2026.
- [AR.js's documentation](https://ar-js-org.github.io/AR.js-Docs/): the three kinds of AR, markers "very stable but limited", every phone with WebGL and WebRTC, the A-Frame version, LocAR.js.
- [Its page on image tracking](https://ar-js-org.github.io/AR.js-Docs/image-tracking/): natural feature tracking, and the NFT Marker Creator.
- [Its page on markers](https://ar-js-org.github.io/AR.js-Docs/marker-based/): Hiro, barcode and pattern markers.
- [Its page on location-based AR](https://ar-js-org.github.io/AR.js-Docs/location-based/): GPS, the accelerometer and the magnetometer, and LocAR.js.
- [Its page about the project](https://ar-js-org.github.io/AR.js-Docs/about/): who maintains it.
- For QUAR: [What works, and what does not yet](../#status) on the landing page, the [README](https://github.com/FunwayHQ/quar_engine#readme) and the [changelog](https://github.com/FunwayHQ/quar_engine/blob/main/CHANGELOG.md).
