/**
 * The mill's materials, painted by the graphics chip in a moment as the page
 * opens: each a square that repeats without a seam, its colour, its relief and
 * how rough it is. No picture is loaded.
 */

/** How wide each square is on the building, in metres, and how deep its relief goes. */
export const SKINS = {
  brick: { size: [3.336, 3.3044], pixels: 2048, depth: 0.0075 }, lime: { size: [4.2, 4.2], pixels: 2048, depth: 0.017 },
  stone: { size: [1.4, 1.4], pixels: 1024, depth: 0.005 }, roof: { size: [2.4, 2.4], pixels: 1024, depth: 0.004 }, wood: { size: [1.2, 1.2], pixels: 512, depth: 0.0022 },
};

const TOOLS = `precision highp float; precision highp int;
in vec2 vAt; out vec4 oColor; uniform vec2 uSize; uniform float uPixel; uniform float uDepth; uniform int uKind;
float hash(ivec3 p) { uvec3 q = uvec3(p) * uvec3(1597334673u, 3812015801u, 2798796415u); uint n = (q.x ^ q.y ^ q.z) * 1597334673u; n = (n ^ (n >> 15)) * 2246822519u; n ^= n >> 13; return float(n >> 8) / 16777216.0; }
float rnd(float a, float b, float c) { return hash(ivec3(int(a), int(b), int(c))); }
int wrap(int v, int p) { v = v % p; return v < 0 ? v + p : v; }
float noise(vec2 x, float period, int s) { int p = int(period); vec2 f = floor(x); ivec2 i = ivec2(f); vec2 t = x - f; t = t * t * (3.0 - 2.0 * t); ivec2 a = ivec2(wrap(i.x, p), wrap(i.y, p)); ivec2 b = ivec2(wrap(i.x + 1, p), wrap(i.y + 1, p));
  return mix(mix(hash(ivec3(a.x, a.y, s)), hash(ivec3(b.x, a.y, s)), t.x), mix(hash(ivec3(a.x, b.y, s)), hash(ivec3(b.x, b.y, s)), t.x), t.y); }
float fbm(vec2 u, float p, int s, int n) { float a = 0.0; float w = 0.5; float t = 0.0; for (int i = 0; i < n; i += 1) { a += w * noise(u * p, p, s + i); t += w; w *= 0.5; p *= 2.0; } return a / t; }
vec3 rgb(float r, float g, float b) { return vec3(r, g, b) / 255.0; }
`;
const PAINT = {
  // Bricks 26.7 by 6.7 cm, a long one and a short one in turn, 44 courses, each its own colour from the kiln, in lime mortar.
  brick: `vec4 paint(vec2 u, out float rough) {
    const float C = 44.0; const float U = 8.0; const float J = 0.0052; float each = uSize.x / U; float tall = uSize.y / C; float len = 0.277;
    float wob = 0.0024 * (noise(u * 160.0, 160.0, 3) - 0.5) + 0.0018 * (noise(u * 420.0, 420.0, 4) - 0.5); float cy = u.y * C; float row = floor(cy); float fy = (cy - row) * tall;
    float ux = u.x * U + mod(row, 2.0) * ((len / 2.0 + 0.07) / each) + 0.016 * (rnd(row, 5.0, 0.0) - 0.5); ux = mod(ux, U); float k = floor(ux); float fx = (ux - k) * each; bool head = fx > len; float bx = head ? fx - len : fx; float bw = head ? each - len : len; float id = k * 2.0 + (head ? 1.0 : 0.0);
    float lie = 0.0018 * (rnd(id, row, 8.0) - 0.5) + (bx / bw - 0.5) * 0.0028 * (rnd(id, row, 9.0) - 0.5); float edge = min(min(bx, bw - bx), min(fy + lie, tall - fy - lie)) + wob; float inside = smoothstep(J - 0.0014, J + 0.0016, edge); float worn = smoothstep(J - 0.001, J + 0.007, edge);
    float r = rnd(id, row, 1.0); float q = rnd(id, row, 2.0); float s = rnd(id, row, 6.0);
    vec3 c = r < 0.58 ? mix(rgb(152.0, 86.0, 68.0), rgb(167.0, 99.0, 78.0), q) : r < 0.82 ? mix(rgb(140.0, 75.0, 60.0), rgb(154.0, 84.0, 65.0), q) : r < 0.94 ? mix(rgb(172.0, 110.0, 86.0), rgb(180.0, 122.0, 95.0), q) : r < 0.98 ? mix(rgb(122.0, 68.0, 58.0), rgb(110.0, 64.0, 57.0), q) : mix(rgb(184.0, 136.0, 106.0), rgb(190.0, 144.0, 114.0), q);
    float grain = fbm(u, 128.0, 11, 3); float speck = noise(u * 620.0, 620.0, 12); float patchy = fbm(u, 24.0, 13, 3); c = c * (0.87 + 0.22 * grain + 0.1 * (speck - 0.5)) + vec3(8.0, 3.0, 3.0) / 255.0 * (s - 0.5) + 14.0 / 255.0 * (patchy - 0.5);
    float pit = smoothstep(0.8, 0.94, noise(u * 300.0, 300.0, 14)) * smoothstep(0.45, 0.7, grain); c *= 1.0 - 0.3 * pit; c = mix(c, rgb(206.0, 190.0, 172.0), smoothstep(0.60, 0.86, fbm(u, 10.0, 15, 4)) * 0.2);
    float m = 0.9 + 0.2 * noise(u * 380.0, 380.0, 16); vec3 mortar = rgb(178.0, 165.0, 146.0) * m * (0.82 + 0.3 * fbm(u, 20.0, 17, 3)); rough = mix(0.97, 0.9, inside);
    return vec4(mix(mortar, c, inside), 0.27 * inside + 0.45 * worn + 0.1 * grain * inside - 0.22 * pit + 0.08 * m + 0.09 * (rnd(id, row, 7.0) - 0.5) * inside); }`,
  // Limestone roughly squared, in uneven courses, under many coats of limewash: its joints soft hollows. The nearest and the second nearest stone say where they run.
  lime: `vec4 paint(vec2 u, out float rough) {
    vec2 G = vec2(9.0, 15.0); vec2 w = u + 0.0075 * (vec2(fbm(u, 14.0, 31, 3), fbm(u, 14.0, 32, 3)) - 0.5); vec2 x = w * G; float row = floor(x.y); float near = 9.0; float next = 9.0; vec2 who = vec2(0.0);
    for (int j = -1; j <= 1; j += 1) for (int i = -2; i <= 2; i += 1) { float r = row + float(j); float rr = mod(r, G.y); float X = x.x + 0.5 * mod(rr, 2.0); float c = floor(X) + float(i); float cc = mod(c, G.x); vec2 o = vec2(rnd(cc, rr, 33.0), rnd(cc, rr, 34.0)); vec2 d = vec2(X - c - 0.22 - 0.56 * o.x, x.y - r - 0.39 - 0.22 * o.y); d = abs(d) * vec2(1.0, 1.06); float e = pow(pow(d.x, 9.0) + pow(d.y, 9.0), 1.0 / 9.0); if (e < near) { next = near; near = e; who = vec2(cc, rr); } else if (e < next) next = e; }
    float edge = next - near; float joint = 1.0 - smoothstep(0.015, 0.13, edge); float rgh = fbm(u, 40.0, 35, 4); float fine = fbm(u, 180.0, 36, 3); float own = rnd(who.x, who.y, 37.0); float puff = smoothstep(0.0, 0.5, edge);
    vec3 wash = mix(rgb(238.0, 232.0, 217.0), rgb(226.0, 217.0, 197.0), fbm(u, 14.0, 38, 4)) * (0.95 + 0.07 * fine) * (0.965 + 0.05 * own); vec3 c = mix(wash, rgb(186.0, 172.0, 146.0), joint * 0.34); c *= 1.0 - 0.06 * smoothstep(0.55, 0.9, noise(u * vec2(90.0, 5.0), 90.0, 39)); rough = 0.94;
    return vec4(c, 0.42 - 0.26 * joint + 0.22 * puff + 0.24 * (rgh - 0.5) + 0.1 * (fine - 0.5) + 0.16 * (own - 0.5)); }`,
  // The pale shell limestone quarried round the city: fine grain, small pits, the marks of the comb.
  stone: `vec4 paint(vec2 u, out float rough) {
    float g = fbm(u, 48.0, 51, 4); float f = noise(u * 420.0, 420.0, 52); float pit = smoothstep(0.70, 0.9, noise(u * 260.0, 260.0, 53)) * smoothstep(0.45, 0.7, noise(u * 34.0, 34.0, 54)); float tool = sin((u.x * 60.0 + u.y * 22.0 + 0.9 * noise(u * 18.0, 18.0, 55)) * 6.2831853) * 0.5 + 0.5;
    vec3 c = mix(rgb(224.0, 216.0, 196.0), rgb(207.0, 195.0, 168.0), fbm(u, 8.0, 56, 4)) * (0.9 + 0.13 * g + 0.07 * (f - 0.5)); c *= 1.0 - 0.18 * pit; c = mix(c, rgb(150.0, 141.0, 123.0), smoothstep(0.62, 0.86, fbm(u, 12.0, 57, 4)) * 0.3); rough = 0.92;
    return vec4(c, 0.55 + 0.24 * (g - 0.5) + 0.1 * (f - 0.5) - 0.26 * pit + 0.07 * tool); }`,
  // Sheet iron under oil paint the colour of oxblood, weathered in streaks.
  roof: `vec4 paint(vec2 u, out float rough) {
    float a = fbm(u, 8.0, 61, 5); float run = noise(u * vec2(96.0, 8.0), 96.0, 62); float f = noise(u * 300.0, 300.0, 63); vec3 c = mix(rgb(126.0, 60.0, 48.0), rgb(104.0, 48.0, 40.0), a) * (0.9 + 0.16 * run + 0.05 * (f - 0.5)); c = mix(c, rgb(148.0, 94.0, 70.0), smoothstep(0.62, 0.82, fbm(u, 20.0, 64, 4)) * 0.35); rough = 0.5 + 0.25 * a;
    return vec4(c, 0.5 + 0.3 * (fbm(u, 6.0, 65, 3) - 0.5) + 0.05 * (f - 0.5)); }`,
  // Sawn timber, its grain along v.
  wood: `vec4 paint(vec2 u, out float rough) {
    float bend = 0.05 * fbm(u, 4.0, 81, 3); float ring = noise(vec2((u.x + bend) * 32.0, u.y * 2.0), 32.0, 82) * 0.6 + noise(vec2((u.x + bend) * 64.0, u.y * 4.0), 64.0, 83) * 0.4; float line = noise(vec2((u.x + bend) * 200.0, u.y * 6.0), 200.0, 84); rough = 0.85;
    return vec4(mix(rgb(190.0, 170.0, 146.0), rgb(138.0, 116.0, 94.0), ring) * (0.86 + 0.24 * line), 0.5 + 0.35 * (line - 0.5) + 0.3 * (ring - 0.5)); }`,
};
const MAIN = `
vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main() { float r; if (uKind == 0) { vec4 c = paint(vAt, r); oColor = vec4(linear(clamp(c.rgb, 0.0, 1.0)), r); return; }
  float e = uPixel; float a; vec2 g = uDepth * vec2(paint(vAt + vec2(e, 0.0), a).a - paint(vAt - vec2(e, 0.0), a).a, paint(vAt + vec2(0.0, e), a).a - paint(vAt - vec2(0.0, e), a).a) / (2.0 * e * uSize); vec4 h = paint(vAt, r);
  oColor = vec4(normalize(vec3(-g, 1.0)) * 0.5 + 0.5, clamp(h.a, 0.0, 1.0)); }`;

/** The brushes: one material for each skin, on a mesh of its own, so that all can be compiled at once. */
export function skinBrushes(THREE, { scale = 1 } = {}) {
  const scene = new THREE.Scene(); const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  for (const [id, { size, pixels, depth }] of Object.entries(SKINS)) { const n = Math.max(256, pixels * scale); const m = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { uSize: { value: new THREE.Vector2(...size) }, uPixel: { value: 1 / n }, uDepth: { value: depth }, uKind: { value: 0 } }, vertexShader: 'in vec3 position; out vec2 vAt; void main() { vAt = position.xy * 0.5 + 0.5; gl_Position = vec4(position, 1.0); }', fragmentShader: TOOLS + PAINT[id] + MAIN })); m.name = id; m.userData.pixels = n; m.frustumCulled = false; scene.add(m); }
  return scene;
}

/** Every material painted: `{ brick: { map, normalMap }, ... }`. The normals' alpha is the relief's height. */
export function paintSkins(THREE, renderer, { scale = 1, anisotropy = 8, brushes = skinBrushes(THREE, { scale }) } = {}) {
  const camera = new THREE.Camera(); const out = {}; const before = { target: renderer.getRenderTarget(), xr: renderer.xr.enabled }; renderer.xr.enabled = false;
  for (const m of brushes.children) m.visible = false;
  for (const m of brushes.children) {
    m.visible = true; const n = m.userData.pixels; const { size } = SKINS[m.name]; const target = (kind) => { const t = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy, colorSpace: kind ? THREE.NoColorSpace : THREE.SRGBColorSpace }); t.texture.repeat.set(1 / size[0], 1 / size[1]); m.material.uniforms.uKind.value = kind; renderer.setRenderTarget(t); renderer.render(brushes, camera); return t.texture; };
    out[m.name] = { map: target(0), normalMap: target(1) }; m.visible = false;
  }
  for (const m of brushes.children) m.material.dispose(); brushes.children[0].geometry.dispose(); renderer.setRenderTarget(before.target); renderer.xr.enabled = before.xr; return out;
}
