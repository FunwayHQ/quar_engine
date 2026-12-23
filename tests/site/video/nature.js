/**
 * A photograph of every direction to stand a thing in, for the videos: its
 * lower half laid on the ground, as seen by a camera 1.6 m up, so that one
 * can walk round what stands there; its light on the thing, and the thing's
 * bright paint reflecting it. A page hands its Three.js in.
 */
const PI = Math.PI;

const LOOK = /* glsl */ `
  uniform sampler2D photo;
  uniform float turn;
  vec2 onPhoto(vec3 d) { return vec2(atan(d.x, -d.z) / 6.2831853 + 0.5 + turn, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.14159265); }
`;

export class Nature {
  /** `image` the photograph, twice as wide as high; `turn` it by so many degrees; `up` how high its camera stood, `far` how far off its horizon is drawn, metres; `sun` how strong, and `lift` how high at least. */
  constructor(THREE, renderer, scene, image, { turn = 0, up = 1.6, far = 70, light = 1, sun = 2.4, lift = 28, soft = 2, dark = 0.4 } = {}) {
    this.THREE = THREE;
    this.sun = { strength: sun, soft, dark };
    const photo = new THREE.Texture(image);
    Object.assign(photo, { wrapS: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace, anisotropy: 16, minFilter: THREE.LinearMipmapLinearFilter, needsUpdate: true });
    const shared = { photo: { value: photo }, turn: { value: turn / 360 } };

    // The ground out to the horizon, and the sky over it: each point shows what the photograph's camera saw in its direction.
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(far, 96, 24, 0, 2 * PI, 0, PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { ...shared, up: { value: up } }, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
        vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `${LOOK}
          uniform float up; varying vec3 at;
          void main() {
            vec2 uv = onPhoto(normalize(at - vec3(0.0, up, 0.0)));
            vec2 dx = dFdx(uv), dy = dFdy(uv);
            dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
            gl_FragColor = textureGrad(photo, uv, dx, dy);
            #include <colorspace_fragment>
          }`,
      }),
    );
    dome.renderOrder = -10;
    const ground = new THREE.Mesh(new THREE.CircleGeometry(far, 96).rotateX(-PI / 2), dome.material);
    ground.renderOrder = -10;
    scene.add(dome, ground);

    // What bright paint reflects, laid out as `CarRoom`'s picture is, its brightest places brighter, as they were.
    const target = new THREE.WebGLRenderTarget(2048, 1024, { type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: shared, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `${LOOK}
        varying vec2 at;
        void main() {
          float a = (at.x - 0.5) * 6.2831853, b = (at.y - 0.5) * 3.14159265;
          vec3 c = textureLod(photo, onPhoto(vec3(cos(a) * cos(b), sin(b), sin(a) * cos(b))), 1.5).rgb;
          float l = max(c.r, max(c.g, c.b));
          gl_FragColor = vec4(c * (1.0 + 3.5 * smoothstep(0.7, 1.0, l)), 1.0);
        }`,
    }));
    sheet.frustumCulled = false;
    const flat = new THREE.Scene();
    flat.add(sheet);
    renderer.setRenderTarget(target);
    renderer.render(flat, new THREE.Camera());
    renderer.setRenderTarget(null);
    this.picture = target.texture;

    // Its light from all round, on what does not shine.
    const all = new THREE.Scene();
    all.add(new THREE.Mesh(new THREE.SphereGeometry(5, 64, 32), new THREE.ShaderMaterial({
      uniforms: shared, side: THREE.BackSide, toneMapped: false,
      vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${LOOK} varying vec3 at; void main() { gl_FragColor = vec4(textureLod(photo, onPhoto(normalize(at)), 3.0).rgb, 1.0); }`,
    })));
    const soften = new THREE.PMREMGenerator(renderer);
    scene.environment = soften.fromScene(all, 0.02).texture;
    scene.environmentIntensity = light;
    soften.dispose();
    this.towards = this.brightest(image, turn, lift);
  }

  /** The way to the sun: the middle of the photograph's brightest places above the horizon. */
  brightest(image, turn, lift) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 360, height: 180 });
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0, 360, 180);
    const { data } = g.getImageData(0, 0, 360, 88);
    const way = [0, 0, 0];
    for (let j = 0; j < 88; j += 1) {
      for (let i = 0; i < 360; i += 1) {
        const at = (j * 360 + i) * 4;
        const much = Math.max(0, (data[at] + data[at + 1] + data[at + 2]) / 765 - 0.93) ** 2 * Math.cos(((89.5 - j) * PI) / 180);
        const [round, high] = [((i + 0.5 - 180 - turn) * PI) / 180, ((89.5 - j) * PI) / 180];
        way[0] += much * Math.sin(round) * Math.cos(high);
        way[1] += much * Math.sin(high);
        way[2] -= much * Math.cos(round) * Math.cos(high);
      }
    }
    const v = new this.THREE.Vector3(...way);
    if (v.lengthSq() < 1e-12) v.set(0.4, 1, 0.5);
    v.normalize();
    const least = Math.sin((lift * PI) / 180);
    if (v.y < least) { const flat = Math.hypot(v.x, v.z) || 1; const c = Math.sqrt(1 - least * least); v.set((v.x / flat) * c, least, (v.z / flat) * c); }
    return v;
  }

  /** A `Standing` lit by this place's sun, however it is turned. */
  shine(thing) {
    thing.sun.position.copy(this.towards).applyQuaternion(thing.root.quaternion.clone().invert()).multiplyScalar(9);
    thing.sun.intensity = this.sun.strength;
    thing.sun.shadow.radius = this.sun.soft;
    thing.ground.material.opacity = this.sun.dark;
  }
}
