/**
 * The paint everything solid in TestoRace wears, trucks and arena: one
 * program on the graphics chip. Every point says its colour and its coat (how
 * metal, how rough, how much it shines by itself, how thick the clear lacquer
 * over it), and bright things reflect the room above and the arena round
 * them. A page hands its Three.js in.
 */

/** What the paint reads: the room (`CarRoom.picture`), the arena's earth, how bright the room is, whether an arena is round it, how strong its lamps, and how much what shines by itself is lit. */
export const seen = (THREE, room = null) => ({
  room: { value: room }, dirt: { value: new THREE.Color(0.62, 0.42, 0.29) }, bright: { value: 1 }, inArena: { value: 1 }, floods: { value: 0.6 }, lit: { value: 1 },
});

/** How many dents a body shows at once. */
const DENTS = 6;
/** What `paint` reads of a body's dents: `[x, y, z, deep]` in its own metres and which way in, and how charred it is, 0 to 1. */
export const dented = (THREE) => ({ dents: { value: Array.from({ length: DENTS }, () => new THREE.Vector4()) }, dentWays: { value: Array.from({ length: DENTS }, () => new THREE.Vector3()) }, charred: { value: 0 } });

const SEES = /* glsl */ `
  uniform sampler2D room;
  uniform vec3 dirt;
  uniform float bright;
  uniform float inArena;
  uniform float floods;
  uniform float lit;
  varying vec3 vTint;
  varying vec4 vCoat;
  varying vec3 vBody;
  // What lies in a direction: the room above, the arena's lights, its rows of people, its earth below; the truck's own shadow under it.
  vec3 sees(vec3 d, float rough) {
    vec2 at = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
    vec3 light = textureLod(room, at, 7.0 * sqrt(rough) * smoothstep(0.0, 0.12, rough)).rgb * bright;
    float soft = 0.02 + rough * 0.5;
    float turn = atan(d.z, d.x);
    float rows = 0.5 + 0.5 * sin(d.y * 150.0), heads = 0.5 + 0.5 * sin(turn * 46.0 + 3.0 * sin(d.y * 60.0));
    vec3 people = mix(vec3(0.3, 0.26, 0.4), vec3(1.0, 0.85, 0.95), rows * heads * (1.0 - smoothstep(0.0, 0.3, rough))) * (0.75 + 0.25 * sin(turn * 3.0 + 1.0));
    float board = exp(-pow((d.y - 0.045) / (0.018 + 0.2 * rough), 2.0)) * (1.0 - 0.6 * rough);
    people += board * mix(vec3(0.75, 0.35, 1.9), vec3(0.25, 1.4, 1.35), 0.5 + 0.5 * sin(turn * 2.0));
    vec3 ground = dirt * mix(1.0, 0.55, smoothstep(0.0, 0.9, -d.y)) * (0.9 + 0.2 * sin(turn * 9.0) * smoothstep(0.35, 0.05, -d.y));
    float run = max(vBody.y, 0.05) / max(0.03, -d.y) * length(d.xz);
    ground *= mix(0.16, 1.0, smoothstep(0.35, 2.4, run + max(abs(vBody.x) - 0.7, 0.0)));
    vec3 bowl = mix(ground, people, smoothstep(-soft, soft, d.y));
    light = mix(light, bowl, inArena * (1.0 - smoothstep(0.16 - soft, 0.24 + soft, d.y)));
    // Four masts of lamps.
    vec2 q = abs(normalize(d.xz + 1e-5));
    float mast = max(0.0, dot(d, normalize(vec3(sign(d.x) * 0.76, 0.5, sign(d.z) * 0.62))));
    light += floods * vec3(1.0, 0.97, 0.9) * pow(mast, mix(900.0, 14.0, sqrt(rough))) * mix(9.0, 0.6, sqrt(rough));
    return light;
  }
`;

/**
 * The paint itself. `sheet` drawings laid over it by the points' `uv`,
 * `drawnMetal` how metal they are; `gone` which parts are not shown
 * (`PARTS`); `pane`: glass one sees through; `crushed`: each one of many is driven flat by as much as its own
 * `crush` says; `dents`: where a body has been hit and how charred it is
 * (`dented`).
 */
export function paint(THREE, shared, { sheet = null, gone = null, drawnMetal = 0, crushed = false, pane = false, dents = null } = {}) {
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, ...(pane ? { transparent: true, depthWrite: false, side: THREE.DoubleSide } : {}) });
  const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment;
  const was = 'vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );';
  const reflects = chunk.includes(was);
  if (!reflects) console.warn('The trucks reflect the soft room only: this Three.js lights its surfaces another way.');
  if (sheet) material.defines = { SHEET: 1 };
  if (crushed) material.defines = { CRUSHED: 1 };
  if (pane) material.defines = { PANE: 1 };
  if (gone) material.defines = { ...material.defines, PARTS_GONE: 1 };
  if (dents) material.defines = { ...material.defines, DENTED: DENTS };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, dents, { sheet: { value: sheet }, drawnMetal: { value: drawnMetal }, gone: gone ?? { value: [0, 0, 0, 0, 0, 0] } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        attribute vec3 tint;
        attribute vec4 coat;
        attribute float part;
        varying vec3 vTint;
        varying vec4 vCoat;
        varying vec3 vBody;
        varying vec2 vSheet;
        #ifdef PARTS_GONE
          uniform float gone[6];
        #endif
        #ifdef CRUSHED
          attribute float crush;
          varying float vCrush;
        #endif
        #ifdef DENTED
          uniform vec4 dents[DENTED];
          uniform vec3 dentWays[DENTED];
          varying float vWorn;
        #endif`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vTint = tint; vCoat = coat; vBody = position; vSheet = uv;
        #ifdef PARTS_GONE
          transformed *= 1.0 - gone[int(part + 0.5)];
        #endif
        #ifdef CRUSHED
          // Down as \`carTop\` has it, buckled, and out at its sides.
          float cabin = smoothstep(-0.78, -0.42, position.z / 1.745) * (1.0 - smoothstep(0.16, 0.5, position.z / 1.745));
          float dent = sin(position.z * 4.6 + position.x * 2.0) * sin(position.x * 4.4 + position.z * 1.7 + 0.6);
          transformed.y *= 1.0 - 0.6 * crush * (0.7 + 0.3 * cabin) * (1.0 + 0.2 * dent);
          transformed.xz *= 1.0 + crush * vec2(0.13, 0.05) * smoothstep(0.1, 0.6, position.y);
          transformed.x += crush * 0.05 * dent;
          vCrush = crush;
        #endif
        #ifdef DENTED
          // Pushed in where it was hit, and buckled round about.
          vWorn = 0.0;
          for (int k = 0; k < DENTED; k += 1) {
            if (dents[k].w <= 0.0) continue;
            float near = 1.0 - smoothstep(0.1, 1.15, length(position - dents[k].xyz));
            float buckle = sin(position.x * 9.0 + position.y * 7.0) * sin(position.z * 8.0 - position.y * 5.0);
            transformed += dentWays[k] * dents[k].w * near * (0.8 + 0.45 * buckle);
            vWorn = max(vWorn, near * min(1.0, dents[k].w * 2.6));
          }
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SEES}\nvarying vec2 vSheet;\n#ifdef CRUSHED\nvarying float vCrush;\n#endif\n#ifdef DENTED\nvarying float vWorn;\nuniform float charred;\n#endif\nuniform sampler2D sheet;\nuniform float drawnMetal;`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec4 drawn = vec4(0.0);
        #ifdef SHEET
          drawn = texture2D(sheet, vSheet);
        #endif
        vec3 own = mix(vTint, drawn.rgb / max(drawn.a, 0.001), drawn.a);
        #ifdef DENTED
          // Scraped to the bare metal where it was hit; and when it has burnt, soot.
          float scrape = vWorn * smoothstep(0.35, 0.75, 0.5 + 0.5 * sin(vBody.y * 61.0 + 5.0 * sin(vBody.z * 9.0) + 7.0 * sin(vBody.x * 6.0 + vBody.y * 3.0)));
          own = mix(own, vec3(0.3, 0.29, 0.28), 0.5 * scrape * step(vCoat.z, 0.1));
          float soot = charred * (0.94 + 0.06 * sin(vBody.x * 7.0 + 3.0 * sin(vBody.z * 5.0)));
          own = mix(own, vec3(0.022, 0.019, 0.018), soot);
        #endif
        diffuseColor.rgb = own;`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `float roughnessFactor = mix(vCoat.y, mix(0.4, 0.14, drawnMetal), drawn.a);
        #ifdef DENTED
          roughnessFactor = mix(max(roughnessFactor, 0.3 * scrape), 0.9, charred);
        #endif`)
      .replace('#include <metalnessmap_fragment>', /* glsl */ `float metalnessFactor = mix(vCoat.x, drawnMetal, drawn.a);
        #ifdef DENTED
          metalnessFactor *= 1.0 - charred;
        #endif`)
      // Driven flat, its metal is creased: half of the way to each piece's own flat side.
      .replace('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
        #ifdef CRUSHED
          normal = normalize(mix(normal, normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), 0.6 * vCrush));
        #endif
        #ifdef DENTED
          normal = normalize(mix(normal, normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), 0.55 * vWorn));
        #endif`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `totalEmissiveRadiance = vTint * vCoat.z * lit;
        #ifdef DENTED
          // Burnt out: its lamps are dead, and there are embers in its seams.
          totalEmissiveRadiance *= 1.0 - charred;
          totalEmissiveRadiance += vec3(1.0, 0.22, 0.03) * charred * smoothstep(0.93, 1.0, sin(vBody.x * 13.0 + 4.0 * sin(vBody.z * 6.0)) * sin(vBody.y * 11.0)) * 0.8;
        #endif`)
      .replace('#include <envmap_physical_pars_fragment>', reflects ? chunk.replace(was, 'vec4 envMapColor = vec4(sees(reflectVec, roughness), 1.0);') : chunk)
      .replace('#include <opaque_fragment>', /* glsl */ `
        #ifdef PANE
          // Glass: as clear as what it reflects is dark.
          vec3 onGlass = sees(inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix), 0.012);
          onGlass *= 0.06 + 0.8 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
          diffuseColor.a = clamp(0.3 + max(onGlass.r, max(onGlass.g, onGlass.b)), 0.0, 1.0);
          outgoingLight = (vTint * 0.3 + onGlass) / diffuseColor.a;
        #else
        // The clear lacquer over it.
        if (vCoat.w > 0.0) {
          float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float share = vCoat.w * (0.045 + 0.7 * pow(1.0 - facing, 5.0));
          #ifdef DENTED
            share *= 1.0 - charred;
          #endif
          vec3 away = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
          outgoingLight = outgoingLight * (1.0 - 0.6 * share) + sees(away, 0.015) * share;
        }
        #endif
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `TestoRace's paint ${sheet ? 'drawn on' : ''} ${gone ? 'in parts' : ''} ${crushed ? 'crushed' : ''} ${pane ? 'glass' : ''} ${dents ? 'dented' : ''}`;
  return material;
}

/** A packed piece (`quar-testorace-bodies.js`) as a geometry. */
export function geometryOf(THREE, piece) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['tint', 3], ['coat', 4], ['part', 1], ['uv', 2]]) geometry.setAttribute(name, new THREE.BufferAttribute(piece[name], size));
  geometry.setIndex(new THREE.BufferAttribute(piece.index, 1));
  return geometry;
}
