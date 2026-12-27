---
title: Photos and video
summary: A photo or a video of what the person sees, the room and the scene together, and a sheet to share or save it.
page: photos-and-video.html
---

People want to keep what they made, or send it to someone. A screenshot catches the page's buttons as well. The session puts the camera's picture and the scene together itself: a photo is one frame, a video every frame until it is stopped.

This page is the first tutorial's cube with two buttons, Photo and Record, and a sheet that shows what was taken.

## Asking for it

The session is asked for photos and video when it is made:

<!-- code: photos-and-video.html#session -->

On the QUAR engine the page has the camera's picture anyway. On Android's own AR, the browser draws the camera's picture itself, out of the page's reach, and hands it over only with camera access, which `capture: true` asks for. Chrome grants it on some phones, and may ask the person first. `session.can` says what this session can take, once it has started:

<!-- code: photos-and-video.html#can -->

## The buttons and the sheet

The buttons sit in the stage, which on Android's AR is shown over the AR view. So does the sheet:

<!-- code: photos-and-video.html#body -->

<!-- code: photos-and-video.html#capture-style -->

## A photo

`session.photo()` takes the next frame drawn and gives it as a JPEG, at most 1920 pixels on its longer side. On the QUAR engine that is the camera's picture as the page shows it, with the scene drawn over it. On Android's AR it is the camera's own picture, and the session draws the scene over it again from the camera's view:

<!-- code: photos-and-video.html#photo -->

## A video

`session.record()` starts a recording of every frame drawn, up to 30 a second, at most 1280 pixels on its longer side. It gives back a recording, whose `seconds` say how long it is so far, and whose `stop()` gives the video once the browser has finished writing it. It is an MP4 where the browser can make one, since phones play and keep those, and a WebM elsewhere. There is one recording at a time:

<!-- code: photos-and-video.html#record -->

## Sharing and saving

What was taken is a `Blob`. An object URL shows it in an `<img>` or a `<video>`, and makes the Save link. On a phone the share sheet is the better way: the Web Share API takes files where the browser can share them, and `navigator.canShare` says whether it can:

<!-- code: photos-and-video.html#sheet -->

When the session ends, a recording stops by itself. This page lets it go:

<!-- code: photos-and-video.html#end -->

## Which way up

On Android's AR the browser does not say which way up it hands over the camera's picture. The session learns it from how the picture moves as the phone turns, and keeps it on the phone. Until then a photo may come out upside down. Turn the phone a little before the first photo.

## Try it

In the made-up room (`?tracking=preview`), a photo has the room in it. On a phone, take a photo and a short video, and share them.

What has been tried: on one Android phone, on its own AR, a photo taken after turning the phone a little came out the right way up with the room and the cube, and a video played. On the QUAR engine on an iPhone, videos have been recorded in one demo, Lacelight, and play on a computer; a photo has been tried there only in a desktop browser. Whether a video plays in each phone's gallery is not known yet.

<!-- page: photos-and-video.html -->

Next: keeping a page fast on a slow phone, with a meadow of thousands of blades of grass.
