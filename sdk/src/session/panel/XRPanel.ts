/**
 * The page's own controls on a panel inside a headset's view (`XRPanel`).
 *
 * A headset's browser shows nothing of the page over its AR view: the
 * buttons, the readout and the hint stay on the flat page, out of sight.
 * The panel reads them from the page (`readPanel`) several times a second,
 * draws them on a canvas laid on a plane in the room, and hands every press
 * back to the control it came from: a click, a choice, a slider moved. The
 * page needs no second set of controls, and the two never disagree.
 *
 * Where it stands: at arm's length ahead and a little below the eyes, facing
 * them. It follows lazily: it stays where it is while the person looks
 * about, and comes round once they have turned away from it (by
 * `FOLLOW_AFTER_DEG`) or walked off. "Pin here" leaves it where it is in the
 * room; "Follow me" lets it follow again. "Fold" leaves only its header and
 * the page's hint.
 *
 * How it is pressed: a controller's trigger or a hand's pinch along a ray
 * that meets it, the press offered to it before the page hears a select
 * (`ARSession.takePresses`), so that a press on the panel never places
 * anything behind it. A button acts when let go over it, as a click does;
 * a slider follows the ray while held. A dot shows where each ray meets it.
 *
 * Shown only where the person points at things in the room
 * (`can.worldSpace`: a headset in the browser's AR), and only while the
 * session runs. On a phone, the page's own controls are over the view.
 */

import type * as ThreeModule from 'three';
import type { ARCapabilities, ARPointer, ARPressTaker } from '../types';
import type { ARSightLine } from '../sight';
import { activate, choose, readPanel, signatureOf, slideEnd, slideTo, wordsOf, type PanelItem } from './read';
import { PANEL_COLOURS, PANEL_PX_PER_M, layOut, sameTarget, shareAlong, targetAt, type Measure, type PanelBox, type PanelDraw, type PanelLayout, type PanelTarget } from './layout';

type Three = typeof ThreeModule;

/** What the panel needs of the session (an `ARSession`). */
export interface PanelSession {
  readonly running: boolean;
  readonly can: ARCapabilities;
  readonly stage: HTMLElement;
  onFrame(callback: (frame: { time: number; delta: number }) => void): () => void;
  /** Called when the session ends (no frames come after it). */
  onEnd?(callback: () => void): () => void;
  pointers(): ARPointer[];
  takePresses(taker: ARPressTaker): () => void;
  lineOfSight(x: number, y: number): ARSightLine | null;
}

export interface XRPanelOptions {
  /**
   * What it is made from: elements, or a selector of the page's elements
   * (the page's controls, its hint, its readings), read in the order they
   * stand in the page. `[data-xr-panel]` unless given.
   */
  from?: string | Iterable<Element>;
  /** Its heading: the page's `h1` (else its title) unless given. */
  title?: string;
  /** How far ahead of the eyes it stands, in metres. */
  distance?: number;
  /** How far below the eyes, in metres. */
  below?: number;
  /** How often the page is read again, in milliseconds. */
  readEvery?: number;
}

/** Turned this far from it, the person has the panel come round. */
export const FOLLOW_AFTER_DEG = 40;
/** Coming round, it stops once within this of where it goes. */
const SETTLED_DEG = 3;
/** How quickly it comes round: most of the way in this many seconds. */
const FOLLOW_S = 0.3;
const DISTANCE = 0.55;
const BELOW = 0.22;
/** Nearer or further than this, in metres from the eyes across the floor, it comes round. */
const NEAREST = 0.3;
const FURTHEST = 0.9;
/** More than this above or below where it goes, it comes round. */
const HEIGHT_OFF = 0.3;
/** How many rays at once may show where they meet it. */
const DOTS = 3;

/** How wide text is, roughly, where there is no canvas to measure it with. */
function estimate(text: string, fontName: string): number {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(fontName)?.[1] ?? 20);
  return text.length * size * 0.55;
}

interface Press {
  id: number;
  target: PanelTarget;
}

export class XRPanel implements ARPressTaker {
  /** Add this to the scene (at its origin, unturned): the panel and the dots where rays meet it. */
  readonly object: ThreeModule.Group;
  private readonly THREE: Three;
  private readonly session: PanelSession;
  private readonly options: Required<Omit<XRPanelOptions, 'from' | 'title'>> & Pick<XRPanelOptions, 'from' | 'title'>;
  private readonly mesh: ThreeModule.Mesh<ThreeModule.PlaneGeometry, ThreeModule.MeshBasicMaterial>;
  private readonly dots: Array<ThreeModule.Mesh<ThreeModule.CircleGeometry, ThreeModule.MeshBasicMaterial>> = [];
  private readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private readonly context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  private texture: ThreeModule.CanvasTexture | null = null;
  private items: PanelItem[] = [];
  private layout: PanelLayout | null = null;
  private signature = '';
  private lastRead = -Infinity;
  private drawn = '';
  private placed = false;
  private following = false;
  private pinnedHere = false;
  private foldedUp = false;
  private hovered: PanelTarget[] = [];
  private presses: Press[] = [];
  private readonly stops: Array<() => void> = [];
  private readonly inverse: ThreeModule.Matrix4;
  private readonly local: ThreeModule.Vector3;
  private readonly temp: ThreeModule.Vector3;

  constructor(THREE: Three, session: PanelSession, options: XRPanelOptions = {}) {
    this.THREE = THREE;
    this.session = session;
    this.options = { distance: DISTANCE, below: BELOW, readEvery: 150, ...options };
    const doc = session.stage.ownerDocument;
    this.canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(16, 16) : doc.createElement('canvas');
    this.context = this.canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    const material = new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.mesh.name = 'quar-xr-panel';
    // For a look from the browser's console, and for tests: the panel from what it draws.
    this.mesh.userData.panel = this;
    this.mesh.renderOrder = 1e5;
    this.mesh.frustumCulled = false;
    this.object = new THREE.Group();
    this.object.add(this.mesh);
    for (let i = 0; i < DOTS; i++) {
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.004, 20), new THREE.MeshBasicMaterial({ color: PANEL_COLOURS.lilac, toneMapped: false, depthTest: false, transparent: true }));
      dot.renderOrder = 1e5 + 1;
      dot.visible = false;
      this.dots.push(dot);
      this.object.add(dot);
    }
    this.object.visible = false;
    this.inverse = new THREE.Matrix4();
    this.local = new THREE.Vector3();
    this.temp = new THREE.Vector3();
    this.stops.push(session.onFrame((frame) => this.update(frame.time, frame.delta)));
    this.stops.push(session.takePresses(this));
    if (session.onEnd) this.stops.push(session.onEnd(() => this.hide()));
    // Drawn again once the page's font has come.
    doc.fonts?.ready.then(() => (this.drawn = '')).catch(() => undefined);
  }

  /** Whether it is shown now. */
  get shown(): boolean {
    return this.object.visible;
  }

  /** Hidden, and placed afresh the next time it is shown; presses go with it. */
  private hide(): void {
    if (!this.object.visible) return;
    this.object.visible = false;
    this.placed = false;
    for (const press of this.presses) if (press.target.kind === 'slider') slideEnd(press.target.el);
    this.presses = [];
  }

  /** Whether it is left where it is in the room. */
  get pinned(): boolean {
    return this.pinnedHere;
  }

  set pinned(pinned: boolean) {
    this.pinnedHere = pinned;
    if (!pinned) this.following = true;
    this.drawn = '';
  }

  /** Whether it is folded down to its header and the page's hint. */
  get folded(): boolean {
    return this.foldedUp;
  }

  set folded(folded: boolean) {
    this.foldedUp = folded;
    this.drawn = '';
  }

  /** What it shows now, as read from the page. */
  get shows(): readonly PanelItem[] {
    return this.items;
  }

  /** Its size in metres, as drawn now: [width, height]. */
  get size(): [number, number] {
    return [this.mesh.scale.x, this.mesh.scale.y];
  }

  /** Bring it to where it goes ahead of the eyes now, at once (and let it follow again if pinned). */
  bringHere(): void {
    this.pinnedHere = false;
    this.placed = false;
    this.drawn = '';
  }

  /** Read the page again at the next frame, without waiting. */
  refresh(): void {
    this.lastRead = -Infinity;
  }

  /**
   * Where the middle of one of its controls is in the session's world, by
   * what it shows ("Pin here", a button's or an option's words), or by the
   * page's element (a slider at `share` along it, 0.5 unless given); null
   * where it shows none such. For a look from the console, and for tests.
   */
  placeOf(control: string | Element, share = 0.5): [number, number, number] | null {
    if (!this.layout) return null;
    for (const draw of this.layout.draws) {
      if (draw.kind !== 'button' && draw.kind !== 'switch' && draw.kind !== 'track') continue;
      const target = draw.target;
      const matches = typeof control === 'string'
        ? draw.kind === 'button' && draw.label === control
        : 'el' in target && target.el === control;
      if (!matches) continue;
      const x = draw.kind === 'track' ? draw.box.x + draw.box.w * Math.min(1, Math.max(0, share)) : draw.box.x + draw.box.w / 2;
      const y = draw.box.y + draw.box.h / 2;
      this.mesh.updateWorldMatrix(true, false);
      const at = this.temp.set(x / this.layout.width - 0.5, 0.5 - y / this.layout.height, 0).applyMatrix4(this.mesh.matrixWorld);
      return [at.x, at.y, at.z];
    }
    return null;
  }

  /**
   * Where a ray crosses its plane: the distance along the ray in the
   * session's units, and the point in its pixels (outside it too); null
   * where the ray runs along the plane or away from it.
   */
  private crossing(ray: ARPointer): { along: number; x: number; y: number } | null {
    if (!this.layout) return null;
    this.mesh.updateWorldMatrix(true, false);
    this.inverse.copy(this.mesh.matrixWorld).invert();
    const origin = this.local.set(ray.origin[0], ray.origin[1], ray.origin[2]).applyMatrix4(this.inverse);
    const ahead = this.temp.set(ray.origin[0] + ray.direction[0], ray.origin[1] + ray.direction[1], ray.origin[2] + ray.direction[2]).applyMatrix4(this.inverse).sub(origin);
    // The plane is z = 0 in its own (scaled) axes, from -0.5 to 0.5 each way.
    if (Math.abs(ahead.z) < 1e-9) return null;
    // `t` counts in lengths of the ray's direction, which is of unit length.
    const t = -origin.z / ahead.z;
    if (!(t > 0)) return null;
    return { along: t, x: (origin.x + ahead.x * t + 0.5) * this.layout.width, y: (0.5 - (origin.y + ahead.y * t)) * this.layout.height };
  }

  /** Where a ray meets it, as `crossing` says; null where it passes it by. */
  private meeting(ray: ARPointer): { along: number; x: number; y: number } | null {
    if (!this.object.visible || !this.layout) return null;
    const met = this.crossing(ray);
    if (!met || met.x < 0 || met.x > this.layout.width || met.y < 0 || met.y > this.layout.height) return null;
    return met;
  }

  meets(ray: ARPointer): number | null {
    return this.meeting(ray)?.along ?? null;
  }

  pressStart(ray: ARPointer): boolean {
    const met = this.meeting(ray);
    if (!met || !this.layout) return false;
    const target = targetAt(this.layout, met.x, met.y);
    if (target) {
      this.presses.push({ id: ray.id, target });
      if (target.kind === 'slider') slideTo(target.el, shareAlong(target.track, met.x));
      this.drawn = '';
      this.lastRead = -Infinity;
    }
    // A press on the panel's back is the panel's too: nothing behind it is placed.
    return true;
  }

  pressEnd(id: number, ray: ARPointer | null, completed: boolean): void {
    const index = this.presses.findIndex((press) => press.id === id);
    if (index < 0) return;
    const [press] = this.presses.splice(index, 1);
    this.drawn = '';
    this.lastRead = -Infinity;
    const { target } = press;
    if (target.kind === 'slider') {
      slideEnd(target.el);
      return;
    }
    if (!completed || !ray || !this.layout) return;
    const met = this.meeting(ray);
    // Let go over what it was pressed on, as a click is.
    if (!met || !sameTarget(targetAt(this.layout, met.x, met.y), target)) return;
    this.act(target);
  }

  private act(target: PanelTarget): void {
    switch (target.kind) {
      case 'pin':
        this.pinned = !this.pinnedHere;
        break;
      case 'fold':
        this.folded = !this.foldedUp;
        break;
      case 'button':
        activate(target.el);
        break;
      case 'option':
        if (target.value !== null && target.el instanceof HTMLSelectElement) choose(target.el, target.value);
        else activate(target.el);
        break;
      case 'slider':
        break;
    }
  }

  /** Each frame: shown or not, the page read again, the pointers followed, drawn, and brought round. */
  private update(time: number, delta: number): void {
    const show = this.session.running && this.session.can.worldSpace;
    if (!show) {
      this.hide();
      return;
    }
    this.object.visible = true;
    if (time - this.lastRead >= this.options.readEvery) {
      this.lastRead = time;
      this.items = readPanel(this.roots());
      this.signature = signatureOf(this.items);
    }
    // Sliders held follow their rays.
    const rays = this.session.pointers();
    for (const press of this.presses) {
      if (press.target.kind !== 'slider') continue;
      const ray = rays.find((one) => one.id === press.id);
      const met = ray ? this.crossing(ray) : null;
      if (met && slideTo(press.target.el, shareAlong(press.target.track, met.x))) this.lastRead = -Infinity;
    }
    this.draw();
    this.place(delta);
    this.follow(rays);
  }

  private roots(): Element[] {
    const from = this.options.from ?? '[data-xr-panel]';
    if (typeof from === 'string') return [...this.session.stage.ownerDocument.querySelectorAll(from)];
    return [...from];
  }

  private title(): string {
    if (this.options.title !== undefined) return this.options.title;
    const doc = this.session.stage.ownerDocument;
    const heading = doc.querySelector('h1');
    const words = wordsOf(heading?.textContent);
    return words || wordsOf(doc.title.split('|')[0]);
  }

  /** The dots where rays meet it, and which parts they are over. */
  private follow(rays: ARPointer[]): void {
    const hovered: PanelTarget[] = [];
    let used = 0;
    for (const ray of rays) {
      const met = this.meeting(ray);
      if (!met || !this.layout) continue;
      const target = targetAt(this.layout, met.x, met.y);
      if (target) hovered.push(target);
      if (used < DOTS) {
        const dot = this.dots[used++];
        dot.position.set(ray.origin[0] + ray.direction[0] * met.along, ray.origin[1] + ray.direction[1] * met.along, ray.origin[2] + ray.direction[2] * met.along);
        dot.quaternion.copy(this.mesh.quaternion);
        dot.visible = true;
      }
    }
    for (let i = used; i < DOTS; i++) this.dots[i].visible = false;
    const same = hovered.length === this.hovered.length && hovered.every((one, i) => sameTarget(one, this.hovered[i]));
    if (!same) {
      this.hovered = hovered;
      this.drawn = '';
    }
  }

  /** Stood ahead of the eyes, at once the first time, then lazily (or not at all, pinned). */
  private place(delta: number): void {
    const sight = this.session.lineOfSight(0.5, 0.5);
    if (!sight) return;
    const [ex, ey, ez] = sight.origin;
    let [hx, , hz] = sight.direction;
    const level = Math.hypot(hx, hz);
    // Looking straight up or down says nothing of a heading: keep the one it stands at.
    if (level < 0.2) {
      if (this.placed) return;
      hx = 0;
      hz = -1;
    } else {
      hx /= level;
      hz /= level;
    }
    const goal = this.temp.set(ex + hx * this.options.distance, ey - this.options.below, ez + hz * this.options.distance);
    const position = this.mesh.position;
    if (!this.placed) {
      position.copy(goal);
      this.placed = true;
      this.following = false;
    } else if (!this.pinnedHere) {
      // Where it stands as seen from the eyes, across the floor.
      const ox = position.x - ex;
      const oz = position.z - ez;
      const across = Math.hypot(ox, oz);
      const angle = across > 1e-6 ? (Math.acos(Math.max(-1, Math.min(1, (ox * hx + oz * hz) / across))) * 180) / Math.PI : 180;
      if (!this.following && (angle > FOLLOW_AFTER_DEG || across < NEAREST || across > FURTHEST || Math.abs(position.y - goal.y) > HEIGHT_OFF)) this.following = true;
      if (this.following) {
        const share = 1 - Math.exp(-Math.max(0, delta) / FOLLOW_S);
        position.lerp(goal, share);
        if (angle < SETTLED_DEG && position.distanceTo(goal) < 0.01) this.following = false;
      }
    }
    if (!this.pinnedHere || !this.placed) {
      // Facing the eyes, leaning back as they look down at it.
      this.mesh.lookAt(ex, ey, ez);
    }
  }

  /** Draw the panel again where anything it shows has changed. */
  private draw(): void {
    const key = `${this.signature}|${this.pinnedHere}|${this.foldedUp}|${this.title()}|${this.stateKey()}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const context = this.context;
    const measure: Measure = context
      ? (text, fontName) => {
          context.font = fontName;
          return context.measureText(text).width;
        }
      : estimate;
    const layout = layOut(this.items, measure, { title: this.title(), pinned: this.pinnedHere, folded: this.foldedUp });
    const resized = !this.layout || this.layout.width !== layout.width || this.layout.height !== layout.height;
    this.layout = layout;
    this.mesh.scale.set(layout.width / PANEL_PX_PER_M, layout.height / PANEL_PX_PER_M, 1);
    // Without a canvas to draw on, it is laid out (and can be pressed) but not drawn.
    if (!context) return;
    if (resized) {
      this.canvas.width = layout.width;
      this.canvas.height = layout.height;
    }
    context.clearRect(0, 0, layout.width, layout.height);
    context.textBaseline = 'middle';
    for (const draw of layout.draws) this.paint(context, draw);
    if (resized || !this.texture) {
      // A texture keeps the size it was first given (Three.js r187): a new one for a new size.
      this.texture?.dispose();
      const texture = new this.THREE.CanvasTexture(this.canvas as HTMLCanvasElement);
      texture.colorSpace = this.THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      this.texture = texture;
      this.mesh.material.map = texture;
      this.mesh.material.needsUpdate = true;
    } else this.texture.needsUpdate = true;
  }

  /** What the pointers do to its look: what is pressed and what is pointed at. */
  private stateKey(): string {
    const describe = (target: PanelTarget) => (target.kind === 'pin' || target.kind === 'fold' ? target.kind : `${target.kind}:${this.indexOf(target)}`);
    return `${this.hovered.map(describe).join(',')}/${this.presses.map((press) => describe(press.target)).join(',')}`;
  }

  private indexOf(target: PanelTarget): number {
    return this.layout ? this.layout.hits.findIndex((hit) => sameTarget(hit.target, target)) : -1;
  }

  private paint(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, draw: PanelDraw): void {
    const round = (box: PanelBox, radius: number) => {
      context.beginPath();
      if (typeof context.roundRect === 'function') context.roundRect(box.x, box.y, box.w, box.h, radius);
      else context.rect(box.x, box.y, box.w, box.h);
    };
    const pressed = (target: PanelTarget) => this.presses.some((press) => sameTarget(press.target, target));
    const hovered = (target: PanelTarget) => this.hovered.some((one) => sameTarget(one, target));
    switch (draw.kind) {
      case 'back':
        round(draw.box, 28);
        context.fillStyle = 'rgba(19, 12, 34, 0.94)';
        context.fill();
        context.lineWidth = 3;
        context.strokeStyle = PANEL_COLOURS.line;
        context.stroke();
        break;
      case 'rule':
        context.fillStyle = PANEL_COLOURS.line;
        context.fillRect(draw.box.x, draw.box.y, draw.box.w, draw.box.h);
        break;
      case 'bar':
        round(draw.box, 3);
        context.fillStyle = draw.colour;
        context.fill();
        break;
      case 'text':
        context.font = draw.font;
        context.fillStyle = draw.colour;
        context.textAlign = draw.align;
        context.fillText(draw.text, draw.x, draw.y);
        break;
      case 'button': {
        const down = pressed(draw.target);
        const over = hovered(draw.target);
        round(draw.box, draw.box.h / 2);
        if (draw.disabled) context.fillStyle = 'rgba(37, 26, 64, 0.5)';
        else if (draw.primary || draw.on) context.fillStyle = down ? PANEL_COLOURS.lilac : over ? PANEL_COLOURS.violetHi : PANEL_COLOURS.violet;
        else context.fillStyle = down ? PANEL_COLOURS.violet : over ? '#33255a' : PANEL_COLOURS.raised;
        context.fill();
        if (over && !draw.disabled) {
          context.lineWidth = 3;
          context.strokeStyle = PANEL_COLOURS.lilac;
          context.stroke();
        }
        context.font = draw.font;
        context.textAlign = 'center';
        context.fillStyle = draw.disabled ? PANEL_COLOURS.muted : down && (draw.primary || draw.on) ? PANEL_COLOURS.ink : PANEL_COLOURS.frame;
        context.fillText(draw.label, draw.box.x + draw.box.w / 2, draw.box.y + draw.box.h / 2);
        break;
      }
      case 'switch': {
        const over = hovered(draw.target) || pressed(draw.target);
        round(draw.box, draw.box.h / 2);
        context.fillStyle = draw.disabled ? 'rgba(37, 26, 64, 0.5)' : draw.on ? PANEL_COLOURS.violet : PANEL_COLOURS.raised;
        context.fill();
        context.lineWidth = 3;
        context.strokeStyle = over ? PANEL_COLOURS.lilac : PANEL_COLOURS.line;
        context.stroke();
        const r = draw.box.h / 2 - 6;
        const cx = draw.on ? draw.box.x + draw.box.w - r - 6 : draw.box.x + r + 6;
        context.beginPath();
        context.arc(cx, draw.box.y + draw.box.h / 2, r, 0, Math.PI * 2);
        context.fillStyle = draw.disabled ? PANEL_COLOURS.muted : PANEL_COLOURS.frame;
        context.fill();
        break;
      }
      case 'track': {
        const over = hovered(draw.target) || pressed(draw.target);
        round(draw.box, draw.box.h / 2);
        context.fillStyle = PANEL_COLOURS.raised;
        context.fill();
        round({ ...draw.box, w: draw.box.w * draw.share }, draw.box.h / 2);
        context.fillStyle = draw.disabled ? PANEL_COLOURS.muted : PANEL_COLOURS.violet;
        context.fill();
        context.beginPath();
        context.arc(draw.box.x + draw.box.w * draw.share, draw.box.y + draw.box.h / 2, over ? 22 : 18, 0, Math.PI * 2);
        context.fillStyle = draw.disabled ? PANEL_COLOURS.muted : PANEL_COLOURS.frame;
        context.fill();
        break;
      }
    }
  }

  /** Stop taking presses and following frames, and let go of what it drew with. */
  dispose(): void {
    for (const stop of this.stops) stop();
    this.stops.length = 0;
    this.object.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture?.dispose();
    for (const dot of this.dots) {
      dot.geometry.dispose();
      dot.material.dispose();
    }
  }
}
