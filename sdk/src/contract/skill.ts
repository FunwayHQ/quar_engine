/**
 * The code that the QUAR skill for Claude Code shows (plugins/quar/skills/
 * ar-pages), where it is not cut from one of the skill's starter pages.
 *
 * The skill's pieces of page code are JavaScript; each piece marked
 * "compiled in sdk/src/contract/skill.ts" there stands here exactly as it
 * stands in the skill (tests/skill/skill.test.mjs holds the two together),
 * so that `npm run typecheck` fails when the skill would teach a call the
 * session or the engine does not have. Nothing in this file runs, and
 * nothing imports it.
 */

import * as THREE from 'three';
import type * as Engine from '../../../docs/pkg/quar_engine';
import { ARSession, SurfaceOutlines, Coaching, Gestures, SizeGauge } from '../index';

declare const renderer: THREE.WebGLRenderer;
declare const scene: THREE.Scene;
declare const camera: THREE.PerspectiveCamera;
declare const stage: HTMLElement;
declare const marker: THREE.Object3D;
declare const shutter: HTMLButtonElement;
declare const recordButton: HTMLButtonElement;
declare const loadEngine: () => Promise<typeof Engine>;
declare const chair: THREE.Object3D;
declare const sizeLabel: HTMLElement;
declare const realSizeButton: HTMLButtonElement;

export function surfaceOutlines(session: ARSession): void {
  const outlines = new SurfaceOutlines(THREE); // floors and table tops green, walls amber
  scene.add(outlines.group);
  session.onFrame(({ tracked }) => {
    if (tracked) outlines.update(session.surfaces);
  });
}

export function surfacesOfAKind(session: ARSession): void {
  const tables = session.surfaces.filter((surface) => !surface.upright && !surface.floor);
  const height = session.floor && tables.length ? session.aboveFloor(tables[0].centre) : null;
  void height;
}

export function coachingForAPage(session: ARSession, hint: HTMLElement): Coaching {
  // A page that stands things on floors and tables, at their real size.
  const coaching = new Coaching(session, { surfaces: 'level', metres: true });
  session.onFrame(() => {
    const advice = coaching.update();
    hint.hidden = !advice;
    if (advice) hint.textContent = advice.words;
  });
  return coaching;
}

export function gaugeOfRealSizes(session: ARSession, hint: HTMLElement, placeButton: HTMLButtonElement): void {
  const gauge = new SizeGauge();
  hint.before(gauge.element);
  session.onFrame(() => {
    const state = gauge.update(session); // 'measuring', 'measured' (about a second), or null
    hint.hidden = state !== 'measuring';
    hint.textContent = 'Slide the phone from shoulder to shoulder and back.';
    placeButton.disabled = gauge.holdOn || !session.hitTest();
  });
}

export function lengthsKept(session: ARSession): void {
  // A length the page keeps in the world's units, other than what is held.
  let orbit = 0.5;
  session.onRescale((factor) => {
    orbit *= factor; // held things are carried over by the session
  });
  const sizes = session.units === 'metres' ? 'real sizes' : 'sizes roughly right';
  void [orbit, sizes];
}

export function sizedByHeight(session: ARSession): void {
  // How high the phone is held above the floor, in metres: on the engine,
  // once it has found the floor, sizes go by it until they are measured.
  session.phoneHeight = 1.4;
  const roughly = session.scaleFrom !== 'metres'; // 'height' or 'scene'
  void roughly;
}

export function fingers(session: ARSession): Gestures {
  // One finger drags what was placed over level ground, two turn it, and a
  // pinch makes it larger or smaller about its base, stopping at its real
  // size on the way (a mouse does the same in the made-up room).
  const gestures = new Gestures(session, { on: 'level' });
  gestures.take(chair); // once it stands where it should, at its real size
  gestures.onGesture(({ share, caught, sizeFrom }) => {
    const of = sizeFrom === 'guess' ? 'its guessed size' : 'its real size';
    sizeLabel.textContent = caught ? 'Real size' : `${Math.round(share * 100)}% of ${of}`;
  });
  realSizeButton.addEventListener('click', () => gestures.setShare(1));
  return gestures;
}

export function photosAndVideo(session: ARSession): void {
  // After session.start(): what the back end can do is known for certain then.
  shutter.hidden = !session.can.photo;
  recordButton.hidden = !session.can.video;

  shutter.addEventListener('click', async () => {
    const photo = await session.photo(); // a JPEG of the view as the person sees it
    const file = new File([photo], 'ar-photo.jpg', { type: photo.type });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else Object.assign(document.createElement('a'), { href: URL.createObjectURL(photo), download: file.name }).click();
  });

  recordButton.addEventListener('click', async () => {
    if (!session.recording) {
      session.record(); // until it is stopped, or the session ends
      return;
    }
    const video = await session.recording.stop(); // MP4 where the browser can make it, else WebM
    const file = new File([video], video.type.includes('mp4') ? 'ar-video.mp4' : 'ar-video.webm', { type: video.type });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else Object.assign(document.createElement('a'), { href: URL.createObjectURL(video), download: file.name }).click();
  });
}

export async function photosAsked(): Promise<void> {
  const session = await ARSession.create({ renderer, scene, camera, stage, engine: loadEngine, capture: true });
  void session;
}

export async function codesInThePicture(): Promise<void> {
  const session = await ARSession.create({ renderer, scene, camera, stage, engine: loadEngine, cameraPicture: 'needed' });
  const engine = await loadEngine(); // the detector is the engine's, on both back ends
  const detector = new engine.QrDetectorHandle();
  detector.set_qr_size(0.05); // the code is printed 5 cm across

  session.onFrame(({ tracked }) => {
    const picture = tracked ? session.cameraPicture() : null;
    if (!picture) return;
    detector.set_intrinsics(picture.fx, picture.fy, picture.cx, picture.cy);
    for (const code of detector.detect(picture.data, picture.width, picture.height) ?? []) {
      if (!code.decoded || !code.has_pose) continue; // code.text is what it says
      // The code as the camera sees it, in metres: the engine's camera axes
      // (Y down, Z ahead) turned to a Three.js camera's, then into the world.
      const seen = new THREE.Vector3(code.pose_tx, -code.pose_ty, -code.pose_tz);
      seen.applyQuaternion(new THREE.Quaternion().fromArray(picture.rotation));
      marker.position.fromArray(picture.position).add(seen);
      break;
    }
  });
}

export function lightOfTheRoom(session: ARSession): void {
  const probe = new THREE.LightProbe();
  scene.add(probe);
  session.onFrame(() => {
    const light = session.light; // WebXR, where the browser estimates it; null on the engine
    if (light?.harmonics) probe.sh.fromArray(light.harmonics);
  });
}

export function readout(session: ARSession, readings: HTMLElement): void {
  session.onFrame(({ tracked }) => {
    const details = session.details; // the engine's readings; null on WebXR
    if (!tracked || !details) return;
    readings.textContent = `${details.points} points, ${details.engineMs.toFixed(1)} ms, gyroscope: ${details.gyro}`;
  });
}
