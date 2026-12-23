/**
 * What the grand saloon's bright paint reflects: the camera's own pictures,
 * laid round it as it is walked round (`RoomMap`), and where the camera has
 * not looked, a room made up to fit: a pale sky with long lights in it, a
 * dark line of things along the horizon, the ground falling away. The long
 * lights and a line of light over the horizon stay in what has been seen
 * too: chrome in a plain grey room is plain grey. Drawn
 * onto one picture of every direction, its smaller copies being what a
 * duller surface sees. A page hands its Three.js in.
 *
 * Read straight from that picture, not from Three's prefiltered room: that
 * one takes a slow phone's chip too long to make again every second.
 */
const WIDE = 512;
const HIGH = 256;
/** What is newly seen comes in over about this long, in seconds. */
const EASE_S = 0.5;

const DRAW = /* glsl */ `
  precision highp float;
  uniform sampler2D seen;
  uniform vec3 mean;
  uniform float known;
  varying vec2 at;
  const float PI = 3.14159265;
  vec4 look(vec3 d) {
    return texture2D(seen, vec2(atan(d.x, -d.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI));
  }
  float bar(float v, float from, float to, float soft) { return smoothstep(from - soft, from + soft, v) * (1.0 - smoothstep(to - soft, to + soft, v)); }
  void main() {
    float a = (at.x - 0.5) * 2.0 * PI, b = (at.y - 0.5) * PI;
    vec3 d = vec3(cos(a) * cos(b), sin(b), sin(a) * cos(b));
    float h = d.y;
    // Made up: the sky, the horizon's things, the ground, and lights overhead.
    vec3 sky = mix(vec3(1.05, 1.04, 1.02), vec3(0.24, 0.27, 0.34), smoothstep(0.02, 0.62, h));
    float roofs = 0.075 + 0.03 * sin(a * 3.0 + 0.7) + 0.022 * sin(a * 7.0 + 2.0);
    vec3 things = mix(vec3(0.05, 0.05, 0.06), vec3(0.16, 0.15, 0.15), 0.5 + 0.5 * sin(a * 5.0 + 1.0));
    vec3 ground = mix(vec3(0.36, 0.35, 0.34), vec3(0.1, 0.1, 0.105), smoothstep(0.0, 0.75, -h));
    vec3 made = mix(ground, mix(things, sky, smoothstep(roofs - 0.02, roofs + 0.02, h)), smoothstep(-0.012, 0.012, h));
    float lamps = 0.0;
    if (h > 0.05) {
      vec2 up = d.xz / h;
      lamps = (bar(up.x, 0.32, 0.66, 0.03) + bar(up.x, -0.86, -0.6, 0.03)) * bar(up.y, -2.4, 2.4, 0.2);
    }
    // A bright line above the horizon and a dark one under it, as a car is lit to be photographed.
    float glint = exp(-pow((h - 0.2) / 0.075, 2.0)), shade = exp(-pow((h + 0.03) / 0.07, 2.0));
    // As light, and as warm or cold, as what has been seen of the real room.
    vec3 tint = mean / max(0.02, dot(mean, vec3(0.3, 0.5, 0.2)));
    float level = clamp(dot(mean, vec3(0.3, 0.5, 0.2)) * 3.0, 0.3, 1.25);
    made *= mix(vec3(1.0), mix(vec3(1.0), tint, 0.55) * level, known);
    made += 4.2 * lamps * mix(1.0, level, known);
    // Seen: smoothed a little, for the camera's picture is small here, and its bright places brighter, as they are.
    vec3 right = normalize(cross(d, abs(d.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), over = cross(right, d);
    vec4 sum = look(d) * 2.0;
    float all = 2.0;
    for (int k = 0; k < 12; k += 1) {
      float t = float(k) * 2.39996, r = 0.016 * sqrt(float(k) + 1.0);
      sum += look(normalize(d + (right * cos(t) + over * sin(t)) * r));
      all += 1.0;
    }
    float share = sum.a / all;
    vec3 real = share > 0.001 ? sum.rgb / sum.a : vec3(0.0);
    float light = max(real.r, max(real.g, real.b));
    real *= 1.15 + 3.2 * smoothstep(0.55, 1.0, light);
    // A plain wall in chrome is a plain grey: more is made of what differs from the room's middling light, and the lights stay in it.
    float middling = max(0.02, dot(mean, vec3(0.3, 0.5, 0.2)));
    real *= clamp(pow(max(0.02, dot(real, vec3(0.3, 0.5, 0.2))) / middling, 0.45), 0.45, 1.7);
    real = real * (1.0 - 0.6 * shade) * (1.0 - 0.35 * smoothstep(0.35, 0.9, h)) + tint * level * (0.75 * glint + 2.6 * lamps);
    gl_FragColor = vec4(mix(made, real, smoothstep(0.12, 0.8, share)), 1.0);
  }
`;

export class CarRoom {
  /** `map` a `RoomMap`: what the camera has seen. */
  constructor(THREE, map) {
    this.THREE = THREE;
    this.map = map;
    const n = map.width * map.height;
    /** What is shown, as light (not as the picture's numbers), times how surely it is seen; and that. */
    this.shown = new Float32Array(n * 4);
    this.bytes = new Uint16Array(n * 4);
    this.seen = new THREE.DataTexture(this.bytes, map.width, map.height, THREE.RGBAFormat, THREE.HalfFloatType);
    Object.assign(this.seen, { wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.target = new THREE.WebGLRenderTarget(WIDE, HIGH, {
      type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false,
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: { seen: { value: this.seen }, mean: { value: new THREE.Vector3(0.3, 0.3, 0.3) }, known: { value: 0 } },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: DRAW, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.scene = new THREE.Scene();
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    sheet.frustumCulled = false;
    this.scene.add(sheet);
    this.camera = new THREE.Camera();
    /** What a surface needs to reflect it (`GrandSaloon.reflect`). */
    this.picture = this.target.texture;
    this.changed = -1;
    this.left = 0;
    this.drawn = false;
  }

  /** The browser has taken the page's graphics and given them back: to be drawn again. */
  lost() { this.drawn = false; this.seen.needsUpdate = true; }

  /** In each frame, before the scene is drawn: what has been seen since comes in, softly. */
  update(renderer, dt = 1) {
    if (this.map.changed !== this.changed) {
      this.changed = this.map.changed;
      this.left = 5 * EASE_S;
    }
    if (this.left > 0) {
      this.left -= dt;
      this.ease(this.left <= 0 ? 1 : 1 - Math.exp(-dt / EASE_S));
      this.drawn = false;
    }
    if (this.drawn) return false;
    this.drawn = true;
    const { xr } = renderer;
    const [into, was, tone] = [renderer.getRenderTarget(), xr.enabled, renderer.toneMapping];
    xr.enabled = false;
    renderer.toneMapping = this.THREE.NoToneMapping;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(into);
    renderer.toneMapping = tone;
    xr.enabled = was;
    return true;
  }

  ease(share) {
    const { map, shown, bytes } = this;
    const { DataUtils } = this.THREE;
    const sum = [0, 0, 0];
    let n = 0;
    for (let c = 0; c < map.seen.length; c += 1) {
      const at = c * 4, sure = map.seen[c];
      const now = shown[at + 3] + (sure - shown[at + 3]) * share;
      for (let k = 0; k < 3; k += 1) {
        const light = LIGHT[Math.round(map.colour[c * 3 + k])] ?? 0;
        // Times how surely: a place just seen fades in from the made-up room, and never from black.
        const before = shown[at + 3] > 1e-3 ? shown[at + k] / shown[at + 3] : light;
        shown[at + k] = (before + (light - before) * share) * now;
        if (sure) sum[k] += light;
      }
      shown[at + 3] = now;
      if (sure) n += 1;
      if (now > 0 || bytes[at + 3]) for (let k = 0; k < 4; k += 1) bytes[at + k] = DataUtils.toHalfFloat(shown[at + k]);
    }
    this.seen.needsUpdate = true;
    const { mean, known } = this.material.uniforms;
    if (n) mean.value.set(...sum.map((v) => v / n));
    known.value += ((n ? 1 : 0) - known.value) * share;
  }

  dispose() {
    this.target.dispose();
    this.seen.dispose();
    this.material.dispose();
  }
}

/** A picture's number as light. */
const LIGHT = Float32Array.from({ length: 256 }, (_, v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });

/**
 * A material made to reflect `room.picture` rather than the scene's soft
 * room, the floor under the car dark in it: a low flank shows its own
 * shadow. `shared` holds what they all read: `carRoom`, `carTurn` (from the
 * world's axes to the car's) and `carBright`. A `pane` hides what is behind it
 * by as much as it throws back, and otherwise only by its tint.
 */
export function reflecting(THREE, material, shared, { pane = false } = {}) {
  const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment;
  const was = 'vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );';
  if (!chunk.includes(was)) {
    console.warn('The car reflects the soft room only: this Three.js lights its surfaces another way.');
    return material;
  }
  const own = /* glsl */ `
    uniform sampler2D carRoom;
    uniform mat3 carTurn;
    uniform float carBright;
    varying vec3 vCar;
    vec4 carSees(vec3 d, float roughness) {
      vec2 at = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
      vec3 light = textureLod(carRoom, at, 7.0 * sqrt(roughness) * smoothstep(0.0, 0.12, roughness)).rgb;
      if (d.y < -0.01) {
        vec3 way = carTurn * d;
        vec2 floorAt = vCar.xz + way.xz * (max(vCar.y, 0.0) / max(0.01, -way.y));
        vec2 from = abs(floorAt) - vec2(0.62, 2.1);
        float far = length(max(from, 0.0)) + min(max(from.x, from.y), 0.0) - 0.34;
        light *= mix(0.1, 1.0, smoothstep(-0.12, 0.5, far));
      }
      return vec4(light * carBright, 1.0);
    }
  `;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCar;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', own + chunk.replace(was, 'vec4 envMapColor = carSees( reflectVec, roughness );'));
    if (pane) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
        float back = clamp(max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)), 0.0, 1.0);
        float hides = diffuseColor.a + (1.0 - diffuseColor.a) * back;
        gl_FragColor = vec4(outgoingLight / max(hides, 0.001), hides);
      `);
    }
  };
  material.customProgramCacheKey = () => (pane ? 'a pane that reflects the room of the car' : 'the car reflects its room');
  return material;
}
