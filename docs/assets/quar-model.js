/**
 * Your own 3D model (model-demo.html): the armchair the tutorials use, or a
 * glTF model the visitor chooses, read on this device and sent nowhere.
 *
 * - `readModel` reads a model from an address, or from the files chosen: a
 *   GLB, or a glTF with the files it names, each through an object URL.
 * - `Showpiece` stands it on its base in a holder (what is placed, held,
 *   turned and sized), with a light of its own that casts its shadow on the
 *   real floor, plays its own animations, makes it larger or smaller for a
 *   model made in other units than metres, and dyes the armchair's
 *   upholstery in a choice of fabrics.
 *
 * Handed the page's Three.js and its GLTFLoader; imports neither.
 */

/** The armchair: "Arm Chair 01" by Kirill Sannikov, from Poly Haven (CC0), its pictures 1024 across. */
export const ARMCHAIR = {
  address: 'assets/models/arm_chair_01-1k-1.glb',
  name: 'Armchair',
};

/**
 * Fabrics for the armchair's seat, back and arm pads. Its picture has the
 * upholstery grey and the carved wood a dark brown: what is grey is dyed,
 * its weave and its shading kept, and the wood is left as it is. `colour`
 * null is the fabric as the model was made.
 */
export const FABRICS = [
  { id: 'linen', name: 'Linen', colour: null, swatch: '#c3bfb8' },
  { id: 'sage', name: 'Sage', colour: '#8b9c7c' },
  { id: 'ochre', name: 'Ochre', colour: '#c4933a' },
  { id: 'rose', name: 'Dusty rose', colour: '#c48a86' },
  { id: 'teal', name: 'Teal', colour: '#2f6a6c' },
  { id: 'oxblood', name: 'Oxblood', colour: '#6e2b2c' },
];

/**
 * What a model's file may have been made in, as a factor to metres. glTF's
 * unit is the metre, but a model exported from a program that works in
 * centimetres, millimetres or inches can keep those numbers and come out
 * 100, 1000 or 39 times too large; one made at some other scale can come out
 * far too small.
 */
export const MADE_IN = [
  { id: 'm', words: 'Metres, as glTF says', factor: 1 },
  { id: 'cm', words: 'Centimetres: 100 times smaller', factor: 0.01 },
  { id: 'mm', words: 'Millimetres: 1000 times smaller', factor: 0.001 },
  { id: 'in', words: 'Inches: 39 times smaller', factor: 0.0254 },
  { id: 'x10', words: 'Something 10 times larger', factor: 10 },
  { id: 'x100', words: 'Something 100 times larger', factor: 100 },
];

/**
 * Sizes that look like a mistake of units, in metres: a model whose longest
 * side is beyond the first is larger than a room, and one under the second
 * smaller than a fingernail. The page asks, and changes nothing by itself.
 */
export const TOO_LARGE = 10;
export const TOO_SMALL = 0.01;

/**
 * The upholstery's lightness in the armchair's picture, typically (linear
 * light, the middle of what is grey there): dyed, it takes the fabric's own
 * colour there, darker in the creases and lighter where it is worn.
 */
const FABRIC_LIGHT = 0.33;

/**
 * Read a model. `from` is an address, or the files the visitor chose: a
 * GLB, or a glTF with the files it names (its binary file and pictures),
 * all chosen together. Each file is read through an object URL on this
 * device; nothing is sent anywhere, and nothing it names is fetched from
 * anywhere. `progress(share)` is told how far it has come where the length
 * is known. Resolves to `{ gltf, name, missing }`, `missing` the files it
 * names that were not chosen with it (pictures it is shown without), or
 * rejects with an error whose message is for people.
 */
export async function readModel(THREE, GLTFLoader, from, progress = () => {}) {
  const manager = new THREE.LoadingManager();
  const loader = new GLTFLoader(manager);
  const onProgress = (event) => {
    // The length the server gave may be the compressed one, shorter than
    // what arrives: the share stops at 99%.
    if (event.lengthComputable && event.total > 0) progress(Math.min(event.loaded / event.total, 0.99));
  };
  if (typeof from === 'string') {
    try {
      return { gltf: await loader.loadAsync(from, onProgress), name: nameOf(readable(from)), missing: [] };
    } catch (err) {
      throw new Error(readableError(err));
    }
  }
  const files = [...from];
  const main = files.find((file) => /\.glb$/i.test(file.name)) ?? files.find((file) => /\.gltf$/i.test(file.name));
  if (!main) throw new Error('Choose a .glb file, or a .gltf file together with the files it names.');
  const addresses = new Map(files.map((file) => [file.name, URL.createObjectURL(file)]));
  const missing = new Set();
  // The loader asks for what the glTF names beside it: answered from the
  // files chosen with it, by name (a picture in a folder of its own is
  // chosen without its folder).
  // What it names elsewhere (`https:` and the like) is never asked for: a
  // server would learn who opened the model, and the page says it goes
  // nowhere.
  manager.setURLModifier((url) => {
    if (url.startsWith('data:') || url === addresses.get(main.name)) return url;
    const last = url.split(/[/\\]/).pop();
    const address = addresses.get(last) ?? addresses.get(readable(last.split(/[?#]/)[0]));
    if (address) return address;
    // (A picture inside the file has an object URL of the loader's own.)
    if (/^blob:.*[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(url)) return url;
    missing.add(readable(last.split(/[?#]/)[0]));
    return 'data:,';
  });
  try {
    const gltf = await loader.loadAsync(addresses.get(main.name), onProgress);
    return { gltf, name: nameOf(main.name), missing: [...missing] };
  } catch (err) {
    if (missing.size > 0) throw new Error(`${missingWords([...missing])} Choose the .gltf file together with the files beside it`);
    throw new Error(readableError(err));
  } finally {
    // Everything the model needs has been read by now.
    for (const address of addresses.values()) URL.revokeObjectURL(address);
  }
}

/** Which files a model names that were not chosen with it, in words. */
export function missingWords(names) {
  const some = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  return `it names ${some}, which ${names.length === 1 ? 'was' : 'were'} not chosen with it.`;
}

/** Part of an address as a person would write it; as it is where it was never an address (`50% scale`). */
function readable(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** A file's name without its folder and its extension. */
function nameOf(file) {
  return file.split(/[/\\]/).pop().replace(/\.(glb|gltf)$/i, '') || 'Model';
}

/** What went wrong in reading a model, in words. */
function readableError(err) {
  const message = (err && err.message) || String(err);
  if (/DRACOLoader|MeshoptDecoder|KTX2Loader/.test(message)) {
    return 'it is compressed (Draco, meshoptimizer or KTX2), which this page cannot read';
  }
  if (/Unexpected token|JSON|Unsupported asset|magic/i.test(message)) return 'it is not a glTF model this page can read';
  return message;
}

/** A length in metres, in words: millimetres under a centimetre, centimetres under a metre, metres above. */
export function lengthWords(metres) {
  if (metres < 0.01) return `${(metres * 1000).toFixed(1)} mm`;
  if (metres < 1) return `${Math.round(metres * 100)} cm`;
  if (metres < 10) return `${metres.toFixed(2)} m`;
  return `${Math.round(metres)} m`;
}

/** A size in metres, width by height by depth, in words. */
export function sizeWords(size) {
  return `${lengthWords(size.x)} wide, ${lengthWords(size.y)} high, ${lengthWords(size.z)} deep`;
}

export class Showpiece {
  constructor(THREE) {
    this.THREE = THREE;
    /** What is placed, held, turned and sized: its origin the middle of the model's base. */
    this.root = new THREE.Group();
    this.root.name = 'showpiece';
    /** Made larger or smaller where the model was made in other units than metres. */
    this.inner = new THREE.Group();
    this.root.add(this.inner);
    this.model = null;
    this.name = '';
    this.clips = [];
    this.mixer = null;
    /** The factor from the model's units to metres (`MADE_IN`). */
    this.made = 1;
    /** Its size at its real size, in metres: width, height, depth. */
    this.size = new THREE.Vector3();
    this.own = new THREE.Vector3();
    /** The armchair's material, whose upholstery is dyed. */
    this.upholstery = null;
    this.fabric = FABRICS[0].id;
    this.dye = { colour: { value: new THREE.Color() }, on: { value: 0 } };
    this.sun = null;
    this.ground = null;
    this.shadowScale = 0;
    /** Models kept to be shown again (the armchair): not let go of when another is shown. */
    this.kept = new Set();
  }

  /** Whether the upholstery can be dyed: the armchair is shown. */
  get dyeable() {
    return this.upholstery !== null;
  }

  /**
   * Show `gltf`'s model, named `name`, at its own units (`made` 1); the one
   * shown before is let go (and its memory freed, unless it was kept).
   * `fabrics` dyes it as the armchair's upholstery; `keep` keeps it to be
   * shown again.
   */
  show(gltf, name, { fabrics = false, keep = false } = {}) {
    const THREE = this.THREE;
    const model = gltf.scene;
    if (!model.userData.quarBase) {
      // The box round the model's own vertices (true: not round the boxes of
      // its parts, which can be larger), and its base, the middle of the
      // bottom of that box, put at the holder's origin.
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model, true);
      if (box.isEmpty()) {
        freeModel(model);
        throw new Error('it has nothing to draw'); // what was shown before stays
      }
      const base = box.getCenter(new THREE.Vector3());
      base.y = box.min.y;
      model.position.sub(base);
      model.userData.quarBase = { size: box.getSize(new THREE.Vector3()) };
      model.traverse((part) => {
        if (part.isMesh) part.castShadow = true;
      });
    }
    this.hideModel();
    this.own.copy(model.userData.quarBase.size);
    this.model = model;
    this.name = name;
    this.clips = gltf.animations || [];
    if (keep) this.kept.add(model);
    this.inner.add(model);
    // Its own animations, all at once, from the start.
    if (this.clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);
      for (const clip of this.clips) this.mixer.clipAction(clip).play();
    }
    this.upholstery = fabrics ? this.dyeIn(model) : null;
    if (this.upholstery) this.setFabric(this.fabric);
    this.setMadeIn(1);
  }

  /** Let go of the model shown. */
  hideModel() {
    const model = this.model;
    if (!model) return;
    this.inner.remove(model);
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(model);
      this.mixer = null;
    }
    if (!this.kept.has(model)) freeModel(model);
    this.model = null;
    this.upholstery = null;
    this.clips = [];
  }

  /** How the model's units come to metres: the factor of `MADE_IN`. */
  setMadeIn(factor) {
    this.made = factor;
    this.inner.scale.setScalar(factor);
    this.size.copy(this.own).multiplyScalar(factor);
    this.makeShadow();
  }

  /** Dye the upholstery (`FABRICS`' id); the fabric as made for the first. */
  setFabric(id) {
    const fabric = FABRICS.find((each) => each.id === id) ?? FABRICS[0];
    this.fabric = fabric.id;
    this.dye.on.value = fabric.colour ? 1 : 0;
    if (fabric.colour) this.dye.colour.value.setStyle(fabric.colour);
  }

  /** Each frame: its animations moved on, and its shadow kept to its size. */
  update(delta) {
    if (this.mixer) this.mixer.update(delta);
    const scale = this.root.scale.x;
    if (scale !== this.shadowScale && this.sun) this.fitShadow(scale);
  }

  /**
   * The armchair's material, made to dye what is grey in its picture (the
   * upholstery) with the fabric's colour. Three.js's own shader, with a few
   * lines added after it reads the picture.
   */
  dyeIn(model) {
    let material = null;
    model.traverse((part) => {
      if (!material && part.isMesh && part.material && part.material.map) material = part.material;
    });
    if (!material) return null;
    if (!material.userData.quarDyed) {
      material.userData.quarDyed = true;
      const dye = this.dye;
      material.onBeforeCompile = (shader) => {
        shader.uniforms.quarFabric = dye.colour;
        shader.uniforms.quarDyed = dye.on;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 quarFabric;\nuniform float quarDyed;')
          .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
  {
    // The upholstery is the picture's grey, the carved wood its dark
    // brown, which is far more colourful: what is grey and not too dark
    // takes the fabric's colour, as light or as dark as the picture is
    // there, so that its weave and its creases stay.
    vec3 seen = sampledDiffuseColor.rgb;
    float most = max(seen.r, max(seen.g, seen.b));
    float colourful = most > 1e-4 ? (most - min(seen.r, min(seen.g, seen.b))) / most : 0.0;
    float light = dot(seen, vec3(0.2126, 0.7152, 0.0722));
    float upholstery = smoothstep(0.06, 0.14, light) * (1.0 - smoothstep(0.18, 0.32, colourful)) * quarDyed;
    diffuseColor.rgb = mix(diffuseColor.rgb, quarFabric * (light / ${FABRIC_LIGHT.toFixed(2)}), upholstery);
  }
#endif`);
      };
      material.customProgramCacheKey = () => 'quar-upholstery';
      material.needsUpdate = true;
    }
    return material;
  }

  /**
   * A light from above that casts the model's shadow, and a floor that
   * shows nothing but that shadow, in the holder: placed, held and sized
   * with the model.
   */
  makeShadow() {
    const THREE = this.THREE;
    if (this.sun) {
      this.root.remove(this.sun, this.sun.target, this.ground);
      this.sun.dispose();
      this.ground.geometry.dispose();
      this.ground.material.dispose();
    }
    const reach = Math.max(this.size.x, this.size.y, this.size.z, 1e-3);
    // From above, in front of the model and to its right.
    const sun = new THREE.DirectionalLight(0xfff4e6, 1.6);
    sun.position.set(0.5, 2, 1).setLength(2 * reach);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 3;
    this.root.add(sun, sun.target); // it shines at the holder's origin
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(4 * reach, 4 * reach).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.32 }),
    );
    ground.receiveShadow = true;
    // Under the model's own floor: the shadow, not the model's feet, is drawn on it.
    ground.position.y = -1e-4 * reach;
    this.root.add(ground);
    this.sun = sun;
    this.ground = ground;
    this.reach = reach;
    this.fitShadow(this.root.scale.x);
  }

  /**
   * The light's own camera, which says where the shadow is worked out, kept
   * round the model as it is made larger or smaller: it is in the world's
   * units, not the holder's.
   */
  fitShadow(scale) {
    const view = this.sun.shadow.camera;
    const reach = this.reach * Math.max(scale, 1e-6);
    view.left = view.bottom = -reach;
    view.right = view.top = reach;
    view.near = 0.01 * reach;
    view.far = 4 * reach;
    view.updateProjectionMatrix();
    this.shadowScale = scale;
  }
}

/** Free a model's memory on the graphics chip: its shapes, materials and pictures. */
function freeModel(model) {
  model.traverse((part) => {
    if (part.geometry) part.geometry.dispose();
    const materials = Array.isArray(part.material) ? part.material : part.material ? [part.material] : [];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value && value.isTexture) value.dispose();
      }
      material.dispose();
    }
  });
}
