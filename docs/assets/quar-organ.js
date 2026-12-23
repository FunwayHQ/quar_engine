/**
 * What the heart and the lungs have in common: a model on a stand that grows
 * up when it is placed, can be seen through and cut open, and has a healthy
 * one beside it to compare with; and their light. The page hands its Three.js in.
 */

import { pictureTexture, repainted } from './quar-shared.js?v=66e4bd7ac0';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A soft dark ring on the table round the stand's foot, where little light reaches; `size` metres across. */
function contactShadow(THREE, size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  glow.addColorStop(0.5, 'rgba(0, 0, 0, 0.5)');
  glow.addColorStop(0.62, 'rgba(0, 0, 0, 0.22)');
  glow.addColorStop(0.8, 'rgba(0, 0, 0, 0.05)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const texture = pictureTexture(THREE, canvas);
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }),
  );
  blob.position.y = 0.0006;
  blob.renderOrder = -1;
  return blob;
}

/** A small sign that faces the viewer, `wide` metres across, for a model shown beside another. */
function makeLabel(THREE, text, wide) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(wide, wide / 5, 1);
  sprite.renderOrder = 3;
  sprite.userData.write = (words) => {
    if (sprite.userData.text === words) return;
    sprite.userData.text = words;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '600 108px system-ui, -apple-system, "Segoe UI", sans-serif';
    const width = Math.min(canvas.width - 16, ctx.measureText(words).width + 128);
    ctx.fillStyle = 'rgba(19, 12, 34, 0.78)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect((canvas.width - width) / 2, 28, width, 200, 100);
    else ctx.rect((canvas.width - width) / 2, 28, width, 200);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(words, canvas.width / 2, 132, canvas.width - 144);
    repainted(texture, canvas);
  };
  sprite.userData.write(text);
  return sprite;
}

/**
 * One model on its stand. `group` is what to place, the stand's foot its
 * origin; `model` holds the organ. What it says of itself: `heights()`, from
 * where to where it grows up; `drawSeeThrough()` and `drawCut()`, how it is
 * drawn at `seeThrough` and `cutAmount`, from 0 to 1.
 */
export class Organ {
  constructor(THREE, kit) {
    this.THREE = THREE;
    this.kit = kit;
    this.group = new THREE.Group();
    this.model = new THREE.Group();
    // When placed, it grows up from its stand: everything above a rising
    // height is left out (in the group's own frame, far above when it is
    // all shown).
    this.revealPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 100);
    this.groupPlane = new THREE.Plane();
    this.revealAt = 1;
    this.view = 'outside';
    this.seeThrough = this.seeThroughWanted = 0;
    this.cutAmount = this.cutWanted = 0;
    this.phase = 0;
  }

  /**
   * The stand: black lacquer, and steel (a metal shows little but the room
   * it reflects, at the scene's strength: its colour carries the 1.3 times as
   * much it is meant to reflect). `shade`: how wide the shadow round its foot
   * is, in metres.
   */
  makeStand(shade) {
    const { THREE, kit } = this;
    const lacquer = new THREE.MeshPhysicalMaterial({
      color: 0x16131b, roughness: 0.38, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08,
    });
    const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(0xc4c6ce).multiplyScalar(1.3), roughness: 0.3, metalness: 1 });
    this.growing(lacquer, steel);
    this.stand = new THREE.Group();
    const foot = new THREE.Mesh(kit.foot, lacquer);
    const rod = new THREE.Mesh(kit.steel, steel);
    foot.castShadow = rod.castShadow = true;
    foot.receiveShadow = true;
    this.contact = contactShadow(THREE, shade);
    this.foot = foot;
    this.stand.add(foot, rod, this.contact);
    this.group.add(this.stand);
  }

  /** Materials of what grows up with the stand. */
  growing(...materials) {
    for (const material of materials) {
      material.clippingPlanes = [this.revealPlane];
      material.clipShadows = true;
    }
  }

  makeLabel(text, height, wide) {
    this.label = text ? makeLabel(this.THREE, text, wide) : null;
    if (!this.label) return;
    this.label.position.set(0, height, 0);
    this.group.add(this.label);
  }

  /** A new title on the label, where there is one. */
  setLabel(text) {
    if (this.label) this.label.userData.write(text);
  }

  /** How it is shown: 'outside'; 'through', see-through; or 'cut', cut open. */
  setView(view) {
    this.view = view === 'through' || view === 'cut' ? view : 'outside';
    this.seeThroughWanted = this.view === 'through' ? 1 : 0;
    this.cutWanted = this.view === 'cut' ? 1 : 0;
  }

  /** Grow up from the stand (or from its own lowest point, without it), from now on. */
  reveal() {
    this.revealAt = 0;
    this.drawReveal();
  }

  drawReveal() {
    const t = this.revealAt;
    const [bottom, top] = this.heights();
    const height = t >= 1 ? 100 : bottom + (top - bottom) * (1 - (1 - t) ** 3);
    this.group.updateWorldMatrix(true, false);
    this.groupPlane.set(this.groupPlane.normal.set(0, -1, 0), height);
    this.revealPlane.copy(this.groupPlane).applyMatrix4(this.group.matrixWorld);
    this.contact.material.opacity = smooth(0, 0.35, t);
    if (this.label) this.label.material.opacity = smooth(0.75, 1, t);
  }

  growUp(delta) {
    this.revealAt = Math.min(1, this.revealAt + delta / 1.1);
    this.drawReveal();
  }

  /** Towards see-through or back: faster out of it on the way to the cut, which waits for it. */
  fade(delta) {
    const step = Math.min(1, delta * (this.cutWanted ? 8 : 4));
    const before = this.seeThrough;
    this.seeThrough += (this.seeThroughWanted - this.seeThrough) * step;
    if (Math.abs(this.seeThroughWanted - this.seeThrough) < 0.01) this.seeThrough = this.seeThroughWanted;
    if (this.seeThrough !== before || this.seeThrough !== this.drawnSeeThrough) this.drawSeeThrough();
  }

  /** The cut sweeps in over `there` seconds, and back out over `back`. */
  sweep(delta, there, back) {
    const cutting = this.cutWanted && this.seeThrough === 0;
    this.cutAmount = Math.min(1, Math.max(0, this.cutAmount + (cutting ? delta / there : -delta / back)));
    this.drawCut();
  }
}

/**
 * What the page places: the model for the story, a healthy one beside it when
 * asked to compare, their light, and the shadow they throw on the table.
 * `root` is what to hold in place; its origin is the stands' foot (or, without
 * the stands, that of the model). Of the demo's own: `apart`, from middle to
 * middle; `shade`, how wide and deep the ground that takes the shadow is; and
 * `reach`, how far from the middle anything throws one. All in metres.
 */
export class OrganDisplay {
  constructor(THREE, story, healthy, { apart, shade, reach }) {
    Object.assign(this, { THREE, story, healthy, apart, reach });
    this.root = new THREE.Group();
    this.healthy.group.visible = false;
    this.story.label.visible = false;
    this.root.add(this.story.group, this.healthy.group);

    // Its own light, so that it looks the same in any room: a warm key light
    // from above and in front that throws a shadow on the table, a cooler
    // light from behind that draws the outline, and light from all round,
    // warmer from below as off a table.
    this.root.add(new THREE.HemisphereLight(0xffffff, 0x9a7468, 0.6));
    this.light = new THREE.DirectionalLight(0xfff3e8, 1.7);
    this.light.position.set(0.25, 0.9, 0.55);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(1024, 1024);
    this.light.shadow.bias = -0.0005;
    this.light.shadow.normalBias = 0.01;
    this.rim = new THREE.DirectionalLight(0xe6ecff, 1.1);
    this.rim.position.set(-0.5, 0.55, -0.75);
    this.root.add(this.light, this.light.target, this.rim, this.rim.target);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(...shade).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.28 }),
    );
    this.shadow.position.y = 0.001;
    this.shadow.receiveShadow = true;
    this.root.add(this.shadow);
    this.comparing = false;
    this.detail = 'full';
    this.setStand(true);
  }

  /**
   * How much is drawn: 'full', or 'lite' for a slow phone (less detail in
   * the tissue, no shadow cast by the light). Nothing moves or changes size.
   */
  setDetail(detail) {
    this.detail = detail === 'lite' ? 'lite' : 'full';
    const lite = this.detail === 'lite';
    this.story.setLite(lite);
    this.healthy.setLite(lite);
    this.showShadow();
  }

  /** 'outside', 'through' (see-through) or 'cut' (cut open), for both. */
  setView(view) {
    this.story.setView(view);
    this.healthy.setView(view);
  }

  setStand(on) {
    this.onStand = on;
    this.story.setStand(on);
    this.healthy.setStand(on);
    this.showShadow();
  }

  /**
   * The shadow drawn or not. The light goes on counting as one that casts:
   * without that, every material here would be compiled again.
   */
  showShadow() {
    const drawn = this.detail === 'full';
    this.shadow.visible = this.onStand && drawn;
    this.light.shadow.autoUpdate = drawn;
    this.story.foot.receiveShadow = this.healthy.foot.receiveShadow = drawn;
  }

  /**
   * The other ways they may come to be drawn, for `makeReady`: see-through,
   * and with less detail, as a slow phone has them from a few seconds on.
   */
  ways() {
    const pair = [this.story, this.healthy];
    const through = () => {
      const were = pair.map((one) => one.seeThrough);
      const see = (amounts) => pair.forEach((one, i) => {
        one.seeThrough = amounts[i];
        one.drawSeeThrough();
      });
      see([1, 1]);
      return () => see(were);
    };
    const lighter = () => {
      const was = this.detail;
      this.setDetail('lite');
      return () => this.setDetail(was);
    };
    const both = () => {
      const [fuller, solid] = [lighter(), through()];
      return () => {
        solid();
        fuller();
      };
    };
    return this.detail === 'lite' ? [through] : [through, lighter, both];
  }

  /**
   * A healthy one to the left of the story's, each with its label: the
   * story's moves aside and the healthy one grows up beside it.
   */
  setCompare(on) {
    if (on === this.comparing) return;
    this.comparing = on;
    this.healthy.group.visible = on;
    this.story.label.visible = on;
    this.healthy.group.position.x = -this.apart / 2;
    if (on) {
      this.keepAlike();
      this.healthy.reveal();
    }
  }

  /** What the healthy one has of the story's while it is not shown, so that it comes in step with it. */
  keepAlike() {
    this.healthy.cutAmount = this.story.cutAmount;
  }

  /** The one shown (or both) grow up from the stand, from now on. */
  reveal() {
    this.story.group.position.x = this.comparing ? this.apart / 2 : 0;
    this.story.reveal();
    if (this.comparing) this.healthy.reveal();
  }

  /** Side by side, or the story's alone in the middle: there in half a second or so. */
  moveAside(delta) {
    const x = this.story.group.position;
    const wanted = this.comparing ? this.apart / 2 : 0;
    x.x += (wanted - x.x) * Math.min(1, delta * 7);
    if (Math.abs(wanted - x.x) < 0.0005) x.x = wanted;
  }

  /** The shadow's reach, and the relief drawn on the tissue, follow the size they are drawn at. */
  followSize() {
    const scale = this.root.getWorldScale(new this.THREE.Vector3()).x;
    this.story.modelScale.value = scale;
    this.healthy.modelScale.value = scale;
    const camera = this.light.shadow.camera;
    const reach = this.reach * scale;
    if (camera.right === reach) return;
    camera.left = -reach;
    camera.right = reach;
    camera.top = reach;
    camera.bottom = -reach;
    camera.near = 0.01 * scale;
    camera.far = 3 * scale;
    camera.updateProjectionMatrix();
  }
}
