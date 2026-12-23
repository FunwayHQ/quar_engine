/**
 * The page's controls on a panel in a headset's view (`XRPanel`): what is
 * read from the page, how it is laid out, and what a ray's press does.
 *
 * The session here is a stand-in that says where the eyes are and where
 * the rays point. The panel on the browser's AR, with a headset's
 * controllers, is tested in the site's tests on IWER.
 */

import * as THREE from 'three';
import { FOLLOW_AFTER_DEG, XRPanel, type PanelSession } from '../../session/panel/XRPanel';
import { readPanel, signatureOf, slideTo } from '../../session/panel/read';
import { layOut, targetAt, wrap, type Measure } from '../../session/panel/layout';
import type { ARCapabilities, ARPointer, ARPressTaker } from '../../session/types';
import type { ARSightLine } from '../../session/sight';

// No canvas to draw on here (jsdom has none): the panel is laid out but not drawn.
beforeAll(() => {
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

const measure: Measure = (text, font) => text.length * Number(/(\d+)px/.exec(font)?.[1] ?? 20) * 0.55;

function page(html: string): HTMLElement {
  document.body.innerHTML = `<main id="stage">${html}</main>`;
  return document.getElementById('stage') as HTMLElement;
}

describe('reading the page', () => {
  it('shows whether a switch is on, as a button or a box, and is drawn again when it changes', () => {
    page(`<footer data-xr-panel><button role="switch" aria-checked="true" id="rain">Rain</button><button id="place">Place</button></footer>
      <div data-xr-panel><label><input type="checkbox" role="switch" checked> Sound</label></div>`);
    const read = () => readPanel(document.querySelectorAll('[data-xr-panel]'));
    const [row, box] = read();
    if (row.kind !== 'buttons') throw new Error('not buttons');
    expect(row.buttons.map((b) => [b.label, b.pressed])).toEqual([['Rain', true], ['Place', null]]);
    expect(box).toMatchObject({ kind: 'toggle', label: 'Sound', on: true });
    const before = signatureOf(read());
    document.getElementById('rain')?.setAttribute('aria-checked', 'false');
    expect(signatureOf(read())).not.toBe(before);
  });

  it('reads buttons, switches, choices, sliders, readings and words, in the order they stand, and only what is shown', () => {
    page(`
      <p class="hint" data-xr-panel>Aim at the floor.</p>
      <dl data-xr-panel><div><dt>State</dt><dd>Tracking</dd></div><div hidden><dt>Points</dt><dd>40</dd></div><div><dt>Height</dt><dd>1.2 m</dd></div></dl>
      <footer data-xr-panel>
        <button class="btn btn-primary" id="place">Place it</button>
        <button id="move" hidden>Move</button>
        <button id="turn" aria-label="Turn left">⟲</button>
        <button id="off" disabled>Launch</button>
        <a href="index.html">All demos</a>
      </footer>
      <div data-xr-panel>
        <label><input type="checkbox" id="sound" checked> Sound</label>
        <fieldset><legend>Colours</legend>
          <label><input type="radio" name="c" value="a" checked> Red</label>
          <label><input type="radio" name="c" value="b"> Green</label>
        </fieldset>
        <label for="floor">Floor below</label><input type="range" id="floor" min="0.4" max="2" step="0.1" value="1.2"><output for="floor">1.2 m</output>
        <label for="size">Size</label><select id="size"><option value="s">Small</option><option value="l" selected>Large</option></select>
        <input type="text" value="typed">
        <div data-xr-panel="skip"><button>Not on the panel</button></div>
      </div>
    `);
    const items = readPanel(document.querySelectorAll('[data-xr-panel]'));
    expect(items.map((item) => item.kind)).toEqual(['text', 'readings', 'buttons', 'toggle', 'choice', 'slider', 'choice']);
    expect(items[0]).toMatchObject({ text: 'Aim at the floor.', note: true });
    expect(items[1]).toMatchObject({ pairs: [['State', 'Tracking'], ['Height', '1.2 m']] });
    const buttons = items[2];
    if (buttons.kind !== 'buttons') throw new Error('not buttons');
    expect(buttons.buttons.map((b) => [b.label, b.primary, b.disabled])).toEqual([
      ['Place it', true, false],
      ['Turn left', false, false],
      ['Launch', false, true],
    ]);
    expect(items[3]).toMatchObject({ label: 'Sound', on: true });
    expect(items[4]).toMatchObject({ caption: 'Colours' });
    if (items[4].kind !== 'choice') throw new Error('not a choice');
    expect(items[4].options.map((o) => [o.label, o.on])).toEqual([['Red', true], ['Green', false]]);
    expect(items[5]).toMatchObject({ label: 'Floor below', text: '1.2 m' });
    expect(items[5].kind === 'slider' && items[5].share).toBeCloseTo(0.5, 6);
    expect(items[6]).toMatchObject({ caption: 'Size' });
    if (items[6].kind !== 'choice') throw new Error('not a choice');
    expect(items[6].options.map((o) => [o.label, o.value, o.on])).toEqual([['Small', 's', false], ['Large', 'l', true]]);
  });

  it('reads a root inside another once, and changes its signature when the page does', () => {
    page('<footer id="f"><button id="b">Go</button></footer>');
    const footer = document.getElementById('f') as HTMLElement;
    const button = document.getElementById('b') as HTMLButtonElement;
    const before = readPanel([button, footer]);
    expect(before).toHaveLength(1);
    const signature = signatureOf(before);
    button.textContent = 'Stop';
    expect(signatureOf(readPanel([footer]))).not.toBe(signature);
    button.textContent = 'Go';
    expect(signatureOf(readPanel([footer]))).toBe(signature);
    button.disabled = true;
    expect(signatureOf(readPanel([footer]))).not.toBe(signature);
  });

  it('reads words with a space where the page lays their parts apart, and leaves out parts not shown', () => {
    // jsdom has no browser's own style sheet: strong and span are inline only when told.
    page(`<style>.row { display: flex } strong, span { display: inline } .gone { display: none }</style>
      <div id="t" class="row"><span>Smoking, 40 years</span><span>Stopped, 20 years</span></div>
      <p id="u">Pinch it to <strong>size</strong>, then <span class="gone">never</span>place it.</p>`);
    const items = readPanel([document.getElementById('t') as HTMLElement, document.getElementById('u') as HTMLElement]);
    expect(items.map((item) => (item.kind === 'text' ? item.text : item.kind))).toEqual([
      'Smoking, 40 years Stopped, 20 years',
      'Pinch it to size, then place it.',
    ]);
  });

  it('moves a slider to its step and tells the page, as a drag would', () => {
    page('<input type="range" id="r" min="0.4" max="2" step="0.1" value="1.2">');
    const slider = document.getElementById('r') as HTMLInputElement;
    const heard: string[] = [];
    slider.addEventListener('input', () => heard.push(slider.value));
    expect(slideTo(slider, 0.26)).toBe(true);
    expect(slider.value).toBe('0.8');
    expect(slideTo(slider, 0.25)).toBe(false);
    expect(slideTo(slider, 2)).toBe(true);
    expect(heard).toEqual(['0.8', '2']);
  });
});

describe('laying it out', () => {
  it('wraps words to the width, and cuts the last line short with an ellipsis', () => {
    const lines = wrap('one two three four five six seven', '20px x', 100, measure, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
    for (const line of lines) expect(measure(line, '20px x')).toBeLessThanOrEqual(100);
  });

  it('puts buttons side by side, flows them onto a new line, and leaves disabled ones unpressable', () => {
    page('<footer id="f"><button>Place the pad</button><button>Launch</button><button>Move the pad</button><button>A much longer name for a button</button><button disabled>Off</button></footer>');
    const items = readPanel([document.getElementById('f') as HTMLElement]);
    const layout = layOut(items, measure, { title: 'Toy rocket', pinned: false, folded: false });
    const buttons = layout.draws.filter((draw) => draw.kind === 'button' && draw.target.kind === 'button');
    expect(buttons).toHaveLength(5);
    const tops = new Set(buttons.map((draw) => (draw.kind === 'button' ? draw.box.y : 0)));
    expect(tops.size).toBeGreaterThan(1);
    for (const draw of buttons) if (draw.kind === 'button') expect(draw.box.x + draw.box.w).toBeLessThanOrEqual(layout.width);
    // Pin and fold, and the four buttons that can be pressed.
    expect(layout.hits).toHaveLength(6);
    const first = buttons[0];
    if (first.kind !== 'button') throw new Error('not a button');
    const pressed = targetAt(layout, first.box.x + 5, first.box.y + 5);
    expect(pressed?.kind).toBe('button');
    expect(pressed?.kind === 'button' && first.target.kind === 'button' && pressed.el === first.target.el).toBe(true);
    expect(targetAt(layout, 2, layout.height - 2)).toBeNull();
  });

  it('folds down to its header and the page\'s hint', () => {
    page('<p class="hint" id="h">Aim at a wall.</p><footer id="f"><button>Hang it</button></footer>');
    const items = readPanel([document.getElementById('h') as HTMLElement, document.getElementById('f') as HTMLElement]);
    const open = layOut(items, measure, { title: 'Walls', pinned: false, folded: false });
    const folded = layOut(items, measure, { title: 'Walls', pinned: false, folded: true });
    expect(folded.height).toBeLessThan(open.height);
    expect(folded.draws.some((draw) => draw.kind === 'text' && draw.text === 'Aim at a wall.')).toBe(true);
    expect(folded.draws.some((draw) => draw.kind === 'button' && draw.label === 'Hang it')).toBe(false);
    expect(folded.draws.some((draw) => draw.kind === 'button' && draw.label === 'Open')).toBe(true);
  });
});

/** A session that stands in for one on a headset: the eyes at `eye`, looking along `look`. */
class HeadsetStandIn implements PanelSession {
  running = true;
  can: ARCapabilities = { surfaces: true, anchors: true, light: false, cameraPicture: false, overlay: false, worldSpace: true, photo: false, video: false, meshes: false, roomSetup: false, keep: false };
  stage: HTMLElement;
  eye: [number, number, number] = [0, 1.6, 0];
  look: [number, number, number] = [0, 0, -1];
  rays: ARPointer[] = [];
  takers: ARPressTaker[] = [];
  private frames: Array<(frame: { time: number; delta: number }) => void> = [];
  private ends: Array<() => void> = [];
  private time = 0;

  constructor(stage: HTMLElement) {
    this.stage = stage;
  }

  onFrame(callback: (frame: { time: number; delta: number }) => void): () => void {
    this.frames.push(callback);
    return () => (this.frames = this.frames.filter((one) => one !== callback));
  }

  onEnd(callback: () => void): () => void {
    this.ends.push(callback);
    return () => (this.ends = this.ends.filter((one) => one !== callback));
  }

  /** The session ends: no frames after it. */
  end(): void {
    this.running = false;
    for (const callback of this.ends) callback();
  }

  pointers(): ARPointer[] {
    return this.rays;
  }

  takePresses(taker: ARPressTaker): () => void {
    this.takers.push(taker);
    return () => (this.takers = this.takers.filter((one) => one !== taker));
  }

  lineOfSight(): ARSightLine {
    const length = Math.hypot(...this.look);
    return { origin: this.eye, direction: [this.look[0] / length, this.look[1] / length, this.look[2] / length] };
  }

  frame(seconds = 1 / 60): void {
    this.time += seconds * 1000;
    for (const callback of this.frames) callback({ time: this.time, delta: seconds });
  }

  /** A ray from the eyes to `point`. */
  rayTo(point: THREE.Vector3, id = 1): ARPointer {
    const way = point.clone().sub(new THREE.Vector3(...this.eye)).normalize();
    return { origin: [...this.eye], direction: [way.x, way.y, way.z], hand: 'right', id };
  }
}

/** Where the middle of a pressable part of the panel is, in the world. */
function whereIs(panel: XRPanel, label: string): THREE.Vector3 {
  const layout = (panel as unknown as { layout: ReturnType<typeof layOut> }).layout;
  const draw = layout.draws.find((one) => one.kind === 'button' && one.label === label);
  if (!draw || draw.kind !== 'button') throw new Error(`no ${label} on the panel`);
  const u = (draw.box.x + draw.box.w / 2) / layout.width - 0.5;
  const v = 0.5 - (draw.box.y + draw.box.h / 2) / layout.height;
  const mesh = panel.object.children[0];
  mesh.updateWorldMatrix(true, false);
  return new THREE.Vector3(u, v, 0).applyMatrix4(mesh.matrixWorld);
}

describe('the panel in a headset\'s view', () => {
  it('shows only on a headset, while the session runs, ahead of the eyes and a little below them, facing them', () => {
    const stage = page('<h1>Toy rocket</h1><footer data-xr-panel><button id="b">Launch</button></footer>');
    const session = new HeadsetStandIn(stage);
    const panel = new XRPanel(THREE, session);
    session.frame();
    expect(panel.shown).toBe(true);
    const mesh = panel.object.children[0];
    expect(mesh.position.x).toBeCloseTo(0, 6);
    expect(mesh.position.y).toBeCloseTo(1.6 - 0.22, 6);
    expect(mesh.position.z).toBeCloseTo(-0.55, 6);
    // Its face (+Z) towards the eyes.
    const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion);
    const toEyes = new THREE.Vector3(...session.eye).sub(mesh.position).normalize();
    expect(facing.dot(toEyes)).toBeCloseTo(1, 6);
    expect(panel.size[0]).toBeCloseTo(0.4, 6);
    expect(panel.shows).toHaveLength(1);
    session.can = { ...session.can, worldSpace: false };
    session.frame();
    expect(panel.shown).toBe(false);
    // Shown again, then hidden as the session ends, though no frame follows;
    // and its control's place said in the world meanwhile.
    session.can = { ...session.can, worldSpace: true };
    session.frame();
    expect(panel.shown).toBe(true);
    expect(new THREE.Vector3(...(panel.placeOf('Launch') as [number, number, number])).distanceTo(whereIs(panel, 'Launch'))).toBeLessThan(1e-9);
    expect(panel.placeOf('Nothing of the kind')).toBeNull();
    session.end();
    expect(panel.shown).toBe(false);
    panel.dispose();
  });

  it('acts on a press let go over a button, takes presses on its back, and leaves presses that miss it to the page', () => {
    const stage = page('<footer data-xr-panel><button id="b">Launch</button><button id="other">Move</button></footer>');
    const button = document.getElementById('b') as HTMLButtonElement;
    const clicks: string[] = [];
    button.addEventListener('click', () => clicks.push('launch'));
    const session = new HeadsetStandIn(stage);
    const panel = new XRPanel(THREE, session);
    session.frame();
    const at = whereIs(panel, 'Launch');
    const ray = session.rayTo(at);
    session.rays = [ray];
    expect(panel.meets(ray)).toBeCloseTo(at.distanceTo(new THREE.Vector3(...session.eye)), 6);
    expect(panel.pressStart(ray)).toBe(true);
    panel.pressEnd(ray.id, ray, true);
    expect(clicks).toEqual(['launch']);
    // Pressed on it, let go over another: no click, as on a page.
    expect(panel.pressStart(ray)).toBe(true);
    panel.pressEnd(ray.id, session.rayTo(whereIs(panel, 'Move')), true);
    // Broken off (the controller lost): no click.
    expect(panel.pressStart(ray)).toBe(true);
    panel.pressEnd(ray.id, null, false);
    expect(clicks).toEqual(['launch']);
    // The panel's back, between its parts: taken, nothing done.
    const mesh = panel.object.children[0];
    const back = session.rayTo(new THREE.Vector3(-0.19, -0.5 * panel.size[1] + 0.005, 0).applyMatrix4(mesh.matrixWorld));
    expect(panel.pressStart(back)).toBe(true);
    panel.pressEnd(back.id, back, true);
    // Past the panel: left to the page.
    const past = session.rayTo(new THREE.Vector3(1, 1.6, -0.55));
    expect(panel.meets(past)).toBeNull();
    expect(panel.pressStart(past)).toBe(false);
    expect(clicks).toEqual(['launch']);
    panel.dispose();
  });

  it('pins where it is, follows the eyes once they have turned well away, and folds', () => {
    const stage = page('<p class="hint" data-xr-panel>Aim at the floor.</p><footer data-xr-panel><button>Place it</button></footer>');
    const session = new HeadsetStandIn(stage);
    const panel = new XRPanel(THREE, session);
    session.frame();
    const mesh = panel.object.children[0];
    const first = mesh.position.clone();
    // A glance aside, less than the turn it follows after: it stays.
    const glance = ((FOLLOW_AFTER_DEG - 10) * Math.PI) / 180;
    session.look = [Math.sin(glance), 0, -Math.cos(glance)];
    for (let i = 0; i < 60; i++) session.frame();
    expect(mesh.position.distanceTo(first)).toBeLessThan(1e-9);
    // Turned right round: it comes round ahead of the eyes, in a second or so.
    session.look = [1, 0, 0];
    for (let i = 0; i < 90; i++) session.frame();
    expect(mesh.position.x).toBeCloseTo(0.55, 1);
    expect(mesh.position.z).toBeCloseTo(0, 1);
    // Pinned: it stays when they turn back.
    const press = (label: string) => {
      const ray = session.rayTo(whereIs(panel, label));
      expect(panel.pressStart(ray)).toBe(true);
      panel.pressEnd(ray.id, ray, true);
      session.frame();
    };
    press('Pin here');
    expect(panel.pinned).toBe(true);
    const pinned = mesh.position.clone();
    session.look = [0, 0, -1];
    for (let i = 0; i < 90; i++) session.frame();
    expect(mesh.position.distanceTo(pinned)).toBeLessThan(1e-9);
    // Let follow again, from where it stands: it comes back ahead.
    session.look = [1, 0, 0];
    session.frame();
    press('Follow me');
    session.look = [0, 0, -1];
    for (let i = 0; i < 90; i++) session.frame();
    expect(mesh.position.z).toBeCloseTo(-0.55, 1);
    // Folded: only its header and the hint.
    const open = panel.size[1];
    press('Fold');
    expect(panel.folded).toBe(true);
    expect(panel.size[1]).toBeLessThan(open);
    press('Open');
    expect(panel.size[1]).toBeCloseTo(open, 6);
    panel.dispose();
  });

  it('slides a slider while the press is held, and tells the page once it is let go', () => {
    const stage = page('<div data-xr-panel><label for="r">Floor</label><input type="range" id="r" min="0" max="10" step="1" value="5"></div>');
    const slider = document.getElementById('r') as HTMLInputElement;
    const heard: string[] = [];
    slider.addEventListener('input', () => heard.push(`input ${slider.value}`));
    slider.addEventListener('change', () => heard.push(`change ${slider.value}`));
    const session = new HeadsetStandIn(stage);
    const panel = new XRPanel(THREE, session);
    session.frame();
    const layout = (panel as unknown as { layout: ReturnType<typeof layOut> }).layout;
    const track = layout.draws.find((draw) => draw.kind === 'track');
    if (!track || track.kind !== 'track') throw new Error('no track');
    const mesh = panel.object.children[0];
    const onTrack = (share: number) =>
      new THREE.Vector3((track.box.x + share * track.box.w) / layout.width - 0.5, 0.5 - (track.box.y + track.box.h / 2) / layout.height, 0).applyMatrix4(mesh.matrixWorld);
    const ray = session.rayTo(onTrack(0.2));
    session.rays = [ray];
    expect(panel.pressStart(ray)).toBe(true);
    expect(slider.value).toBe('2');
    session.rays = [session.rayTo(onTrack(0.9))];
    session.frame();
    expect(slider.value).toBe('9');
    panel.pressEnd(ray.id, session.rays[0], true);
    expect(heard).toEqual(['input 2', 'input 9', 'change 9']);
    panel.dispose();
  });
});
